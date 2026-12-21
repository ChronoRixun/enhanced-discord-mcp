import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { ChannelFlags, type ForumChannel, type GuildForumTag, type NewsChannel, type TextChannel, type ThreadChannel } from 'discord.js';
import { z } from 'zod';
import { mentionLimits } from './access.js';
import { snowflake } from './read-messages.js';
import { json, reason, type Resolvers } from './shared.js';
import { isForumChannelType, isThreadChannelType, serializeThread } from './threads.js';

const MAX_APPLIED_TAGS = 5;
const autoArchive = z.union([z.literal(60), z.literal(1440), z.literal(4320), z.literal(10080)]).optional();
const tagList = z.array(z.string().min(1)).max(20);

export const CreateThreadSchema = z.object({
  server: z.string().optional(),
  channel: z.string().min(1),
  name: z.string().trim().min(1).max(100),
  message: z.string().min(1).max(2000).optional(),
  fromMessageId: snowflake.optional(),
  tags: tagList.max(MAX_APPLIED_TAGS).optional(),
  slowmodeSeconds: z.number().int().min(0).max(21600).optional(),
  autoArchiveMinutes: autoArchive,
  reason,
}).strict();

const changes = ['name', 'tags', 'addTags', 'removeTags', 'archived', 'locked', 'pinned', 'slowmodeSeconds', 'autoArchiveMinutes'] as const;
export const EditThreadSchema = z.object({
  server: z.string().optional(),
  thread: z.string().min(1),
  name: z.string().trim().min(1).max(100).optional(),
  tags: tagList.max(MAX_APPLIED_TAGS).optional(),
  addTags: tagList.optional(),
  removeTags: tagList.optional(),
  archived: z.boolean().optional(),
  locked: z.boolean().optional(),
  pinned: z.boolean().optional(),
  slowmodeSeconds: z.number().int().min(0).max(21600).optional(),
  autoArchiveMinutes: autoArchive,
  reason,
}).strict()
  .refine(value => changes.some(key => value[key] !== undefined), 'Provide at least one thread property to change')
  .refine(value => value.tags === undefined || (value.addTags === undefined && value.removeTags === undefined),
    'Use tags to set the whole list, or addTags/removeTags to change it, not both');

type TagParent = Pick<ForumChannel, 'name' | 'availableTags' | 'flags'>;

/** Tag IDs for names (case-insensitive) or IDs. An unknown one fails with the tags the forum does offer. */
export function resolveTags(forum: TagParent, wanted: string[]): string[] {
  const ids = wanted.map(value => {
    const tag = forum.availableTags.find(t => t.id === value)
      ?? forum.availableTags.find(t => t.name.toLowerCase() === value.trim().toLowerCase());
    if (!tag) {
      const available = forum.availableTags.map(t => `"${t.name}"`).join(', ');
      throw new Error(`Tag "${value}" does not exist in #${forum.name}. Available tags: ${available || 'none'}`);
    }
    return tag.id;
  });
  return Array.from(new Set(ids));
}

function checkTagCount(forum: TagParent, ids: string[]) {
  if (ids.length > MAX_APPLIED_TAGS) throw new Error(`A post can have at most ${MAX_APPLIED_TAGS} tags; this would make ${ids.length}`);
  if (ids.length === 0 && forum.flags?.has(ChannelFlags.RequireTag)) {
    throw new Error(`#${forum.name} requires a tag on every post. Available tags: ${forum.availableTags.map(t => `"${t.name}"`).join(', ')}`);
  }
}

/** A forum post, or a thread in a text or announcement channel (standalone or from a message). */
export async function createThread(args: unknown, r: Pick<Resolvers, 'findChannelOrForum'>) {
  const p = CreateThreadSchema.parse(args);
  const channel = await r.findChannelOrForum(p.channel, p.server);
  if (isThreadChannelType(channel.type)) throw new Error(`"${channel.name}" is already a thread; pass its parent channel or forum instead`);
  const options = {
    name: p.name,
    ...(p.slowmodeSeconds !== undefined && { rateLimitPerUser: p.slowmodeSeconds }),
    ...(p.autoArchiveMinutes !== undefined && { autoArchiveDuration: p.autoArchiveMinutes }),
    ...(p.reason !== undefined && { reason: p.reason }),
  };
  if (isForumChannelType(channel.type)) {
    const forum = channel as ForumChannel;
    if (p.fromMessageId) throw new Error('fromMessageId only works in a text or announcement channel, not a forum');
    if (!p.message) throw new Error(`#${forum.name} is a forum: message is required and becomes the first post`);
    const appliedTags = resolveTags(forum, p.tags ?? []);
    checkTagCount(forum, appliedTags);
    const post = await forum.threads.create({ ...options, message: { content: p.message, ...mentionLimits() }, ...(appliedTags.length && { appliedTags }) });
    return json(serializeThread(post));
  }
  if (p.tags) throw new Error(`Tags only exist on forum posts; #${channel.name} is not a forum`);
  const parent = channel as TextChannel | NewsChannel;
  const thread = await parent.threads.create({ ...options, ...(p.fromMessageId && { startMessage: p.fromMessageId }) }) as ThreadChannel;
  if (p.message) {
    try {
      await thread.send({ content: p.message, ...mentionLimits() });
    } catch (error) {
      // The thread exists by now: say so, or a retry would open a second one.
      throw new Error(`Thread "${thread.name}" (${thread.id}) was created, but its first message failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return json(serializeThread(thread));
}

/**
 * Changes only what is given. Discord refuses edits to an archived thread, so one is opened first and,
 * unless `archived: false` was asked for, archived again with the edit.
 */
export async function editThread(args: unknown, r: Pick<Resolvers, 'findChannel'>) {
  const p = EditThreadSchema.parse(args);
  const found = await r.findChannel(p.thread, p.server);
  if (!isThreadChannelType(found.type)) throw new Error(`#${found.name} is a channel, not a thread; use edit-channel`);
  const thread = found as ThreadChannel;
  const forum = thread.parent && isForumChannelType(thread.parent.type) ? thread.parent as ForumChannel : null;
  const editsTags = p.tags !== undefined || p.addTags !== undefined || p.removeTags !== undefined;
  if (!forum && (editsTags || p.pinned !== undefined)) {
    throw new Error(`Tags and pinning only work on forum posts; "${thread.name}" is a thread in #${thread.parent?.name ?? '?'}`);
  }

  const data: Parameters<ThreadChannel['edit']>[0] = {};
  if (p.name !== undefined) data.name = p.name;
  if (p.locked !== undefined) data.locked = p.locked;
  if (p.slowmodeSeconds !== undefined) data.rateLimitPerUser = p.slowmodeSeconds;
  if (p.autoArchiveMinutes !== undefined) data.autoArchiveDuration = p.autoArchiveMinutes;
  if (forum && editsTags) {
    const removed = new Set(resolveTags(forum, p.removeTags ?? []));
    const base = p.tags !== undefined ? resolveTags(forum, p.tags) : thread.appliedTags;
    const appliedTags = Array.from(new Set([...base, ...resolveTags(forum, p.addTags ?? [])])).filter(id => !removed.has(id));
    checkTagCount(forum, appliedTags);
    data.appliedTags = appliedTags;
  }
  if (p.pinned !== undefined) {
    // A copy: changing thread.flags itself would alter the cached thread even if Discord refuses.
    data.flags = p.pinned ? thread.flags.bitfield | ChannelFlags.Pinned : thread.flags.bitfield & ~ChannelFlags.Pinned;
  }
  const why = p.reason !== undefined ? { reason: p.reason } : {};

  let updated: ThreadChannel | undefined;
  const wasArchived = thread.archived === true;
  if (wasArchived && Object.keys(data).length > 0) {
    await thread.edit({ archived: false, ...why });
    try {
      updated = await thread.edit({ ...data, archived: p.archived ?? true, ...why });
    } catch (error) {
      if (p.archived !== false) {
        await thread.edit({ archived: true, ...why }).catch(() => {
          throw new Error(`Edit failed and "${thread.name}" could not be archived again, so it is now open: ${error instanceof Error ? error.message : String(error)}`);
        });
      }
      throw error;
    }
  } else {
    updated = await thread.edit({ ...data, ...(p.archived !== undefined && { archived: p.archived }), ...why });
  }
  const now = updated ?? thread;
  return json({
    ...serializeThread(now),
    pinned: now.flags?.has(ChannelFlags.Pinned) ?? false,
    slowmodeSeconds: now.rateLimitPerUser ?? 0,
  });
}

/**
 * The forum's tag list with the wanted names. Existing tags are passed back as they are, IDs included:
 * a tag sent without its ID is a new tag, and Discord would strip the old one from every post using it.
 */
export function planForumTags(existing: readonly GuildForumTag[], wanted: string[]) {
  const key = (name: string) => name.trim().toLowerCase();
  const names = wanted.map(key);
  const duplicate = wanted.find((_, i) => names.indexOf(names[i]) !== i);
  if (duplicate !== undefined) throw new Error(`Tag "${duplicate}" is listed more than once`);
  const availableTags = wanted.map(name => existing.find(tag => key(tag.name) === key(name)) ?? { name: name.trim() });
  return {
    availableTags,
    added: availableTags.filter(tag => !('id' in tag)).map(tag => tag.name),
    removed: existing.filter(tag => !names.includes(key(tag.name))).map(tag => tag.name),
  };
}

const text = { type: 'string' };
const tags = { type: 'array', items: { type: 'string' } };
const archiveAfter = { type: 'integer', enum: [60, 1440, 4320, 10080], description: 'Archive after this many minutes without activity' };

export const threadWriteTools: Tool[] = [
  {
    name: 'create-thread',
    description: 'Open a forum post (message required, optional tags by name) or start a thread in a text or announcement channel, standalone or from an existing message',
    inputSchema: {
      type: 'object', additionalProperties: false, properties: {
        server: text, channel: { type: 'string', description: 'Forum, text or announcement channel: name, ID or link' },
        name: { type: 'string', minLength: 1, maxLength: 100, description: 'Post or thread title' },
        message: { type: 'string', minLength: 1, maxLength: 2000, description: 'First message; required in a forum' },
        fromMessageId: { type: 'string', description: 'Text and announcement channels only: start the thread from this message' },
        tags: { ...tags, maxItems: 5, description: 'Forum only: tag names or IDs' },
        slowmodeSeconds: { type: 'integer', minimum: 0, maximum: 21600 }, autoArchiveMinutes: archiveAfter, reason: text,
      }, required: ['channel', 'name'],
    },
  },
  {
    name: 'edit-thread',
    description: 'Rename a thread or forum post, set, add or remove its tags, archive (close) or reopen it, lock, pin, or set slowmode. Omitted properties are kept; an archived thread stays archived unless archived is false.',
    inputSchema: {
      type: 'object', additionalProperties: false, properties: {
        server: text, thread: { type: 'string', description: 'Thread or post name, ID or link' },
        name: { type: 'string', minLength: 1, maxLength: 100 },
        tags: { ...tags, maxItems: 5, description: 'Replace all tags (names or IDs); [] clears' },
        addTags: { ...tags, description: 'Add these tags, keeping the rest (5 in total)' },
        removeTags: { ...tags, description: 'Take these tags off' },
        archived: { type: 'boolean', description: 'true closes the thread, false reopens it' },
        locked: { type: 'boolean', description: 'true: only moderators can post or reopen it' },
        pinned: { type: 'boolean', description: 'Forum posts only' },
        slowmodeSeconds: { type: 'integer', minimum: 0, maximum: 21600 }, autoArchiveMinutes: archiveAfter, reason: text,
      }, required: ['thread'],
    },
  },
];
