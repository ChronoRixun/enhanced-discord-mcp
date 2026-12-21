import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { AuditLogEvent, SnowflakeUtil, type GuildAuditLogsEntry } from 'discord.js';
import { z } from 'zod';
import { fetchAuthors, GetMessageSchema, matchesAuthor, newestFirst, parseMessageUrl, snowflake } from './read-messages.js';
import { json, UNTRUSTED, type Resolvers } from './shared.js';

const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : null);

export const GetMemberSchema = z.object({ server: z.string().optional(), user: z.string().min(1) }).strict();

export async function getMember(args: unknown, r: Pick<Resolvers, 'findGuild' | 'findMember'>) {
  const p = GetMemberSchema.parse(args);
  const guild = await r.findGuild(p.server);
  const member = await r.findMember(guild, p.user);
  const timeoutEnd = member.communicationDisabledUntilTimestamp;
  return json({
    id: member.id,
    tag: member.user.tag,
    displayName: member.displayName,
    bot: member.user.bot,
    isOwner: member.id === guild.ownerId,
    accountCreatedAt: iso(member.user.createdTimestamp),
    joinedAt: iso(member.joinedTimestamp),
    pending: member.pending ?? false, // has not accepted the rules yet
    timeoutUntil: timeoutEnd && timeoutEnd > Date.now() ? iso(timeoutEnd) : null, // Discord keeps the date after it has passed
    boostingSince: iso(member.premiumSinceTimestamp),
    roles: Array.from(member.roles.cache.values()).filter(role => role.id !== guild.id)
      .sort((a, b) => b.position - a.position).map(role => ({ id: role.id, name: role.name })),
    botCanModerate: member.moderatable,
  });
}

export const ListBansSchema = z.object({
  server: z.string().optional(),
  limit: z.number().int().min(1).max(1000).default(100),
  after: snowflake.optional(),
}).strict();

export async function listBans(args: unknown, r: Pick<Resolvers, 'findGuild'>) {
  const p = ListBansSchema.parse(args);
  const guild = await r.findGuild(p.server);
  const bans = Array.from((await guild.bans.fetch({ limit: p.limit, ...(p.after && { after: p.after }) })).values());
  return json({
    bans: bans.map(ban => ({ userId: ban.user.id, tag: ban.user.tag, bot: ban.user.bot, reason: ban.reason ?? null })),
    // Discord pages bans by user ID, not by date.
    nextAfter: bans.length === p.limit ? bans.map(ban => ban.user).sort(newestFirst)[0].id : null,
  });
}

const actionNames = Object.keys(AuditLogEvent).filter(key => Number.isNaN(Number(key)));

export const GetAuditLogSchema = z.object({
  server: z.string().optional(),
  action: z.string().min(1).optional(),
  user: z.string().min(1).optional(),
  before: snowflake.optional(),
  limit: z.number().int().min(1).max(100).default(25),
}).strict();

/** Names of the things an entry points at; never whole objects, which can hold webhook tokens or the client. */
function named(value: unknown): { id: string | null; name: string | null } | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as { id?: string; tag?: string; name?: string; user?: { tag?: string } };
  return { id: item.id ?? null, name: item.tag ?? item.user?.tag ?? item.name ?? null };
}

function details(extra: unknown) {
  if (!extra || typeof extra !== 'object') return null;
  if ('id' in extra) return named(extra); // a permission overwrite's role or member
  return Object.fromEntries(Object.entries(extra).map(([key, value]) => [key, value && typeof value === 'object' ? named(value) : value]));
}

export function serializeAuditEntry(entry: GuildAuditLogsEntry) {
  return {
    id: entry.id,
    action: AuditLogEvent[entry.action] ?? entry.action,
    at: iso(entry.createdTimestamp),
    by: entry.executorId ? { id: entry.executorId, tag: entry.executor?.tag ?? null } : null,
    target: entry.targetId ? { type: entry.targetType, id: entry.targetId, name: named(entry.target)?.name ?? null } : null,
    reason: entry.reason,
    changes: entry.changes.filter(change => !/token|url/i.test(String(change.key))),
    details: details(entry.extra),
  };
}

export async function getAuditLog(args: unknown, r: Pick<Resolvers, 'findGuild' | 'findMember'>) {
  const p = GetAuditLogSchema.parse(args);
  const action = p.action && actionNames.find(name => name.toLowerCase() === p.action!.toLowerCase());
  if (p.action && !action) throw new Error(`Unknown action "${p.action}". Use one of: ${actionNames.join(', ')}`);
  const guild = await r.findGuild(p.server);
  // An ID works even for someone who has left; a name needs a current member.
  const user = p.user && (/^\d{17,20}$/.test(p.user) ? p.user : (await r.findMember(guild, p.user)).id);
  const log = await guild.fetchAuditLogs({
    limit: p.limit,
    ...(action && { type: AuditLogEvent[action as keyof typeof AuditLogEvent] }),
    ...(user && { user }),
    ...(p.before && { before: p.before }),
  });
  const entries = Array.from(log.entries.values()).sort(newestFirst);
  return json({
    entries: entries.map(entry => serializeAuditEntry(entry as GuildAuditLogsEntry)),
    nextBefore: entries.length === p.limit ? entries[entries.length - 1].id : null,
  });
}

const BULK_MAX_AGE_MS = 14 * 86_400_000 - 60_000; // Discord's 14 days, less a minute for the request itself

export const BulkDeleteSchema = z.object({
  server: z.string().optional(),
  channel: z.string().min(1),
  messageIds: z.array(snowflake).min(2).max(100).optional(),
  author: z.string().min(1).optional(),
  withinLast: z.number().int().min(1).max(100).optional(),
}).strict()
  .refine(value => (value.messageIds === undefined) !== (value.author === undefined), 'Provide either messageIds or author')
  .refine(value => (value.author === undefined) === (value.withinLast === undefined), 'author needs withinLast (how many recent messages to search), and withinLast needs author');

/** Deletion cannot be undone, so anything doubtful (too old, or a name two people share) stops it first. */
export async function bulkDeleteMessages(args: unknown, r: Pick<Resolvers, 'findChannel'>) {
  const p = BulkDeleteSchema.parse(args);
  const channel = await r.findChannel(p.channel, p.server);
  const tooOld = (id: string) => Date.now() - SnowflakeUtil.timestampFrom(id) > BULK_MAX_AGE_MS;

  if (p.messageIds) {
    const ids = Array.from(new Set(p.messageIds));
    const old = ids.filter(tooOld);
    if (old.length) throw new Error(`Nothing deleted: Discord cannot bulk-delete messages older than 14 days (${old.join(', ')}). Use delete-message for those.`);
    await channel.bulkDelete(ids);
    return json({ channel: `#${channel.name}`, deleted: ids.length, messageIds: ids });
  }

  const recent = Array.from((await channel.messages.fetch({ limit: p.withinLast!, cache: false })).values()).sort(newestFirst);
  await fetchAuthors(channel.guild, recent); // puts display names in the cache for the match below
  const matching = recent.filter(message => matchesAuthor(message, p.author));
  const authors = new Map(matching.map(message => [message.author.id, message.author.tag]));
  if (authors.size > 1) {
    throw new Error(`Nothing deleted: "${p.author}" matches ${Array.from(authors, ([id, tag]) => `${tag} (${id})`).join(' and ')}. Use the user ID.`);
  }
  const ids = matching.map(message => message.id).filter(id => !tooOld(id));
  if (ids.length) await channel.bulkDelete(ids);
  const [author] = Array.from(authors, ([id, tag]) => ({ id, tag }));
  return json({
    channel: `#${channel.name}`, author: author ?? null, searched: recent.length,
    deleted: ids.length, messageIds: ids, skippedOlderThan14Days: matching.length - ids.length,
  });
}

export const ListReactionUsersSchema = z.intersection(GetMessageSchema, z.object({
  emoji: z.string().min(1),
  limit: z.number().int().min(1).max(100).default(100),
  after: snowflake.optional(),
}));

export async function listReactionUsers(args: unknown, r: Pick<Resolvers, 'findChannel'>) {
  const p = ListReactionUsersSchema.parse(args);
  const target = p.url ? parseMessageUrl(p.url) : { serverId: p.server, channelId: p.channel!, messageId: p.messageId! };
  const channel = await r.findChannel(target.channelId, target.serverId);
  const message = await channel.messages.fetch({ message: target.messageId, force: true });
  // Discord may or may not send the emoji variation selector, so compare without it.
  const plain = (value: string | null) => value?.replace(/\uFE0F/g, '').toLowerCase();
  const wanted = /^(?:<?a?:?\w+:)?(\d{17,20})>?$/.exec(p.emoji)?.[1] ?? plain(p.emoji.replace(/^:(\w+):$/, '$1'));
  const reactions = Array.from(message.reactions.cache.values());
  const reaction = reactions.find(item => item.emoji.id === wanted) ?? reactions.find(item => plain(item.emoji.name) === wanted);
  if (!reaction) {
    throw new Error(`Nobody has reacted with ${p.emoji}. Reactions on this message: ${reactions.map(item => item.emoji.toString()).join(' ') || 'none'}`);
  }
  const users = Array.from((await reaction.users.fetch({ limit: p.limit, ...(p.after && { after: p.after }) })).values());
  return json({
    emoji: reaction.emoji.toString(),
    count: reaction.count,
    superReactions: reaction.countDetails?.burst ?? 0,
    users: users.map(user => ({ id: user.id, tag: user.tag, bot: user.bot })),
    nextAfter: users.length === p.limit ? users.sort(newestFirst)[0].id : null,
  });
}

const text = { type: 'string' };

export const moderationContextTools: Tool[] = [
  {
    name: 'get-member',
    description: 'One member: roles, join date, account creation date, timeout end, whether they still have to accept the rules, and whether the bot can moderate them.' + UNTRUSTED,
    inputSchema: { type: 'object', additionalProperties: false, properties: { server: text, user: { type: 'string', description: 'User ID, username or display name' } }, required: ['user'] },
  },
  {
    name: 'list-bans',
    description: 'Banned users with the reason given, ordered by user ID. Needs the Ban Members permission.' + UNTRUSTED,
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      server: text, limit: { type: 'integer', minimum: 1, maximum: 1000, default: 100 }, after: { type: 'string', description: 'nextAfter from the previous page' },
    } },
  },
  {
    name: 'get-audit-log',
    description: 'Who changed what on the server, newest first: kicks, bans, deletions, role, channel and settings changes. Filter by action or by the user who did it. Needs the View Audit Log permission.' + UNTRUSTED,
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      server: text, action: { type: 'string', description: 'e.g. MemberBanAdd, MemberKick, MemberUpdate (timeouts), MemberRoleUpdate, MessageDelete, ChannelDelete, WebhookCreate; an unknown name lists them all' },
      user: { type: 'string', description: 'Who did it: user ID, or the name of a current member' },
      before: { type: 'string', description: 'nextBefore from the previous page' }, limit: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
    } },
  },
  {
    name: 'bulk-delete-messages',
    description: 'Permanently delete several messages under 14 days old from one channel: either 2 to 100 messageIds, or everything by one author within the last N messages',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      server: text, channel: { type: 'string', description: 'Channel or thread name, ID or link' },
      messageIds: { type: 'array', minItems: 2, maxItems: 100, items: text },
      author: { type: 'string', description: 'User ID (preferred), tag, username or display name' },
      withinLast: { type: 'integer', minimum: 1, maximum: 100, description: 'With author: how many of the newest messages to search' },
    }, required: ['channel'] },
  },
  {
    name: 'list-reaction-users',
    description: 'Who reacted to a message with a given emoji. Super reactions are counted but their users are not listed.' + UNTRUSTED,
    inputSchema: { type: 'object', properties: {
      server: text, url: { type: 'string', description: 'Message link; or pass channel and messageId' }, channel: text, messageId: text,
      emoji: { type: 'string', description: 'Unicode emoji, or a custom emoji as <:name:id>, its name or its ID' },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 100 }, after: { type: 'string', description: 'nextAfter from the previous page' },
    }, required: ['emoji'] },
  },
];
