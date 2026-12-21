import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { ChannelType, PermissionFlagsBits, type Guild, type GuildBasedChannel, type Message, type ThreadChannel } from 'discord.js';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { fetchAuthors, serializeInBatch, snowflake } from './read-messages.js';
import { json, UNTRUSTED, type PostableChannel, type Resolvers } from './shared.js';
import { isThreadChannelType, serializeThread } from './threads.js';

const DISCORD_EPOCH = 1420070400000n;
/**
 * Messages this fresh are left for the next call. Channels hear about new messages at slightly different
 * times, so a cursor taken from the newest one could otherwise step over one still on its way.
 */
const SETTLE_MS = 2_000;

/** The lowest ID Discord could give anything created at this time. */
export const idAt = (ms: number) => (BigInt(Math.max(ms, Number(DISCORD_EPOCH))) - DISCORD_EPOCH) << 22n;
const later = (a: bigint, b: bigint) => (a > b ? a : b);

export const GetActivitySchema = z.object({
  server: z.string().optional(),
  since: z.union([snowflake, z.string().datetime({ offset: true })], {
    errorMap: () => ({ message: 'Expected a message ID or an ISO time with a UTC offset, such as 2026-12-21T09:00:00Z' }),
  }).optional(),
  cursor: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Use letters, digits, - and _').optional(),
  channels: z.array(z.string().min(1)).min(1).max(50).optional(),
  limit: z.number().int().min(1).max(200).default(50),
  includeBots: z.boolean().default(false),
}).strict().refine(value => value.since || value.cursor, 'Provide since (a message ID or ISO time) or cursor (a saved name)');

/** Named cursors live in one small file each, so sessions running side by side do not overwrite each other. */
function cursorFile(guildId: string, name: string, env: NodeJS.ProcessEnv = process.env): string {
  const directory = env.DISCORD_MCP_STATE_DIR?.trim();
  if (!directory) throw new Error('cursor needs DISCORD_MCP_STATE_DIR, a folder where the server may keep its position; without it, pass since');
  return join(directory, `activity-${guildId}-${name}.txt`);
}

async function loadCursor(file: string): Promise<bigint | null> {
  let saved: string;
  try {
    saved = (await readFile(file, 'utf8')).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  if (!/^\d{1,20}$/.test(saved)) throw new Error(`The saved cursor in ${file} is damaged; pass since to start again from a known point`);
  return BigInt(saved);
}

async function saveCursor(file: string, value: bigint) {
  await mkdir(join(file, '..'), { recursive: true });
  const partial = `${file}.${randomUUID()}.tmp`; // unique per save: two calls may save the same cursor at once
  try {
    await writeFile(partial, String(value));
    for (let attempt = 1; ; attempt++) {
      try {
        await rename(partial, file); // Never leaves a half-written cursor behind.
        return;
      } catch (error) {
        // Windows refuses to replace a file another call is replacing or reading at that moment.
        if (attempt === 10 || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
        await sleep(attempt * 10 + Math.random() * 20);
      }
    }
  } finally {
    await rm(partial, { force: true });
  }
}

const isFeed = (channel: GuildBasedChannel) =>
  channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement || isThreadChannelType(channel.type);

function readable(channel: GuildBasedChannel, guild: Guild): boolean {
  const permissions = guild.members.me ? channel.permissionsFor(guild.members.me) : null;
  return permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]) ?? false;
}

/** Missing Access, Missing Permissions or a channel deleted meanwhile: nothing more will ever be read there. */
const isClosedToUs = (error: unknown) => [10003, 50001, 50013].includes(Number((error as { code?: unknown })?.code));

/**
 * New messages across the server since a point in time, oldest first, with one cursor for all channels.
 *
 * The gateway keeps every channel's and active thread's lastMessageId current, and message IDs are ordered by
 * time, so comparing the two tells which channels have news without asking Discord. Only those are fetched.
 *
 * nextCursor never passes a message that was not returned: when a channel has more than one page, or more
 * messages turn up than `limit`, the result is cut at a point up to which every channel is complete.
 */
export async function getActivity(args: unknown, r: Pick<Resolvers, 'findGuild' | 'findChannelOrForum'>, now = Date.now()) {
  const p = GetActivitySchema.parse(args);
  const guild = await r.findGuild(p.server);
  const ceiling = idAt(now - SETTLE_MS);
  const file = p.cursor ? cursorFile(guild.id, p.cursor) : null;
  const since = p.since
    ? (/^\d+$/.test(p.since) ? BigInt(p.since) : idAt(Date.parse(p.since)))
    : await loadCursor(file!);
  if (since === null) {
    await saveCursor(file!, ceiling);
    return json({ messages: [], newThreads: [], nextCursor: String(ceiling), truncated: false, note: `Cursor "${p.cursor}" is new and starts now` });
  }

  const wanted = p.channels && new Set(await Promise.all(p.channels.map(async name => (await r.findChannelOrForum(name, p.server)).id)));
  const inScope = Array.from(guild.channels.cache.values()).filter(channel => isFeed(channel)
    && (!wanted || wanted.has(channel.id) || (channel.parentId !== null && isThreadChannelType(channel.type) && wanted.has(channel.parentId))));
  const lastId = (channel: GuildBasedChannel) => BigInt((channel as PostableChannel).lastMessageId ?? 0);
  const label = (channel: { id: string; name: string }) => ({ id: channel.id, name: channel.name });

  const unreadable: GuildBasedChannel[] = [];
  const pages: { channel: PostableChannel; messages: Map<string, Message>; ids: bigint[]; end: bigint; last: bigint }[] = [];
  const pageSize = Math.min(100, Math.max(p.limit, 25));
  await Promise.all(inScope.filter(channel => lastId(channel) > since).map(async channel => {
    if (!readable(channel, guild)) { unreadable.push(channel); return; }
    const last = lastId(channel);
    let messages: Map<string, Message>;
    try {
      // `after` returns the messages closest to the cursor, so a full page is the oldest part of the news.
      messages = await (channel as PostableChannel).messages.fetch({ after: String(since), limit: pageSize, cache: false });
    } catch (error) {
      if (isClosedToUs(error)) { unreadable.push(channel); return; }
      throw new Error(`Reading #${channel.name} failed, so nothing was reported and the cursor was not moved: ${error instanceof Error ? error.message : String(error)}`);
    }
    const ids = Array.from(messages.keys(), BigInt).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    // A short page is the whole channel; a full one is only known to be complete up to its newest message.
    pages.push({ channel: channel as PostableChannel, messages, ids, last, end: ids.length < pageSize ? ceiling : ids[ids.length - 1] });
  }));

  let end = pages.reduce((lowest, page) => (page.end < lowest ? page.end : lowest), ceiling);
  let truncated = end < ceiling;
  let found = pages.flatMap(page => Array.from(page.messages.values(), message => ({ page, message, id: BigInt(message.id) })))
    .filter(item => item.id <= end && (p.includeBots || !item.message.author.bot))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  if (found.length > p.limit) {
    found = found.slice(0, p.limit);
    end = found[found.length - 1].id;
    truncated = true;
  }

  // A thread started from a message shares that message's ID, so its creation time decides whether it is new.
  const born = (thread: ThreadChannel) => later(BigInt(thread.id), idAt(thread.createdTimestamp ?? 0));
  const threads = (inScope.filter(channel => isThreadChannelType(channel.type)) as ThreadChannel[])
    .filter(thread => born(thread) > since && born(thread) <= end);

  // Not simply `end`: if the gateway is behind, a cursor at "now" would skip what it has yet to deliver.
  const nextCursor = truncated ? end : [
    ...pages.flatMap(page => [...page.ids, page.last]), ...threads.map(born),
  ].filter(id => id <= ceiling).reduce(later, since);

  const authors = await fetchAuthors(guild, found.map(item => item.message));
  const result = {
    messages: found.map(({ page, message }) => serializeInBatch(message, page.channel, page.messages, authors)),
    newThreads: threads.sort((a, b) => (born(a) < born(b) ? -1 : 1)).map(serializeThread),
    nextCursor: String(nextCursor),
    truncated,
    ...(truncated && {
      moreIn: pages.filter(page => page.last > end || page.ids.some(id => id > end)).map(page => label(page.channel)),
    }),
    ...(unreadable.length && { unreadable: unreadable.map(label) }),
  };
  if (file) await saveCursor(file, nextCursor);
  return json(result);
}

export const activityTools: Tool[] = [{
  name: 'get-activity',
  description: 'What is new across the whole server since a point in time: messages from text channels, announcement channels and active threads (oldest first, same shape as read-messages), plus threads created since. Only channels with news are read. Pass nextCursor back as since, and call again while truncated is true. Edits and deletions are not reported.' + UNTRUSTED,
  inputSchema: {
    type: 'object', additionalProperties: false, properties: {
      server: { type: 'string', description: 'Server name or ID' },
      since: { type: 'string', description: 'A message ID, a previous nextCursor, or an ISO time with offset (2026-12-21T09:00:00Z)' },
      cursor: { type: 'string', description: 'Instead of since: a name under which the server remembers the position between calls. The first use starts from now. Needs DISCORD_MCP_STATE_DIR' },
      channels: { type: 'array', maxItems: 50, items: { type: 'string' }, description: 'Only these channels (name, ID or link); a forum or channel includes its threads' },
      limit: { type: 'integer', minimum: 1, maximum: 200, default: 50, description: 'Most messages to return' },
      includeBots: { type: 'boolean', default: false, description: 'Include bot and webhook messages' },
    },
  },
}];
