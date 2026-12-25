import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { Guild, GuildEmoji } from 'discord.js';
import { open, readdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { z } from 'zod';
import { json, reason, selectUnique, text, type Resolvers } from './shared.js';

const MAX_BYTES = 256 * 1024; // Discord's limit for an emoji
/** Emoji slots per boost level, counted separately for still and animated. */
const SLOTS = [50, 100, 150, 250];

const emojiName = z.string().regex(/^\w{2,32}$/, 'Emoji names are 2 to 32 letters, digits or underscores');
const server = z.string().optional();

export const ListEmojisSchema = z.object({ server }).strict();
export const CreateEmojiSchema = z.object({ server, name: emojiName, file: z.string().min(1).max(260), reason }).strict();
export const EditEmojiSchema = z.object({ server, emoji: z.string().min(1), name: emojiName, reason }).strict();
export const DeleteEmojiSchema = z.object({ server, emoji: z.string().min(1), reason }).strict();

/** The image type from the file's own first bytes; the extension proves nothing. */
export function imageType(data: Buffer): string | null {
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(data.toString('latin1', 0, 6))) return 'image/gif';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * Reads an image from DISCORD_MCP_UPLOAD_DIR as a data URI. Uploading publishes the file, so nothing outside
 * that folder may be read, whether by an absolute path, "..", or a link that leads out of it. discord.js would
 * open any path or web address itself when handed a string; a data URI leaves it nothing to open.
 */
export async function readUpload(file: string, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const setting = env.DISCORD_MCP_UPLOAD_DIR?.trim();
  if (!setting) throw new Error('Uploads are off. To allow them, the person running the server sets DISCORD_MCP_UPLOAD_DIR to a folder of images.');
  if (!isAbsolute(setting)) throw new Error('DISCORD_MCP_UPLOAD_DIR must be a full path');
  let root: string;
  try {
    root = await realpath(setting);
  } catch {
    throw new Error('The DISCORD_MCP_UPLOAD_DIR folder does not exist');
  }
  // A colon would be a drive, a web address or a Windows alternate data stream.
  if (isAbsolute(file) || file.includes(':')) throw new Error('file is a name inside the upload folder, such as show23.png, not a full path or a link');

  const missing = async () => {
    const images = (await readdir(root)).filter(name => /\.(png|jpe?g|gif|webp)$/i.test(name)).slice(0, 50);
    return new Error(`"${file}" is not in the upload folder. Images there: ${images.join(', ') || 'none'}`);
  };
  let target: string;
  try {
    target = await realpath(join(root, file));
  } catch {
    throw await missing();
  }
  const inside = relative(root, target);
  if (!inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) throw await missing();

  const handle = await open(target, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw await missing();
    if (info.size > MAX_BYTES) throw new Error(`"${file}" is ${Math.ceil(info.size / 1024)} KB; Discord allows at most 256 KB for an emoji`);
    const data = await handle.readFile();
    const type = imageType(data);
    if (!type) throw new Error(`"${file}" is not a PNG, JPEG, GIF or WebP image`);
    return `data:${type};base64,${data.toString('base64')}`;
  } finally {
    await handle.close();
  }
}

/** How to write the emoji in messages, reactions, onboarding options and forum tags. */
const usage = (emoji: Pick<GuildEmoji, 'id' | 'name' | 'animated'>) => `<${emoji.animated ? 'a' : ''}:${emoji.name}:${emoji.id}>`;

/** By <:name:id>, :name:, name or ID. */
async function findEmoji(guild: Guild, identifier: string): Promise<GuildEmoji> {
  const emojis = Array.from((await guild.emojis.fetch()).values());
  const wanted = /^<a?:\w+:(\d{17,20})>$/.exec(identifier)?.[1] ?? identifier.replace(/^:(\w+):$/, '$1');
  const found = selectUnique(emojis as (GuildEmoji & { name: string })[], wanted, 'emoji');
  if (!found) throw new Error(`Emoji "${identifier}" not found in ${guild.name}. Emoji there: ${emojis.map(emoji => emoji.name).join(', ') || 'none'}`);
  return found;
}

export async function listEmojis(args: unknown, r: Pick<Resolvers, 'findGuild'>) {
  const guild = await r.findGuild(ListEmojisSchema.parse(args).server);
  const emojis = Array.from((await guild.emojis.fetch()).values());
  const limit = SLOTS[guild.premiumTier] ?? SLOTS[0];
  const slots = (animated: boolean) => ({ used: emojis.filter(emoji => Boolean(emoji.animated) === animated).length, limit });
  return json({
    still: slots(false),
    animated: slots(true),
    emojis: emojis.map(emoji => ({
      id: emoji.id, name: emoji.name, use: usage(emoji), animated: Boolean(emoji.animated), addedBy: emoji.author?.tag ?? null,
    })),
  });
}

export async function createEmoji(args: unknown, r: Pick<Resolvers, 'findGuild'>) {
  const p = CreateEmojiSchema.parse(args);
  const attachment = await readUpload(p.file);
  const guild = await r.findGuild(p.server);
  const taken = (await guild.emojis.fetch()).find(emoji => emoji.name?.toLowerCase() === p.name.toLowerCase());
  if (taken) throw new Error(`${guild.name} already has an emoji named "${taken.name}" (${taken.id}). Pick another name, or delete that one first.`);
  const emoji = await guild.emojis.create({ attachment, name: p.name, ...(p.reason !== undefined && { reason: p.reason }) });
  return text(`Emoji :${emoji.name}: added to ${guild.name} from ${p.file}. Use it as ${usage(emoji)}`);
}

export async function editEmoji(args: unknown, r: Pick<Resolvers, 'findGuild'>) {
  const p = EditEmojiSchema.parse(args);
  const guild = await r.findGuild(p.server);
  const emoji = await findEmoji(guild, p.emoji);
  const before = emoji.name;
  await guild.emojis.edit(emoji.id, { name: p.name, ...(p.reason !== undefined && { reason: p.reason }) });
  return text(`Emoji :${before}: renamed to :${p.name}: in ${guild.name}. Messages that already use it keep working.`);
}

export async function deleteEmoji(args: unknown, r: Pick<Resolvers, 'findGuild'>) {
  const p = DeleteEmojiSchema.parse(args);
  const guild = await r.findGuild(p.server);
  const emoji = await findEmoji(guild, p.emoji);
  await guild.emojis.delete(emoji.id, p.reason);
  return text(`Emoji :${emoji.name}: (${emoji.id}) deleted from ${guild.name}.`);
}

/** An emoji for a forum tag: Discord takes either the ID of a custom one or the character itself. */
export function tagEmoji(value: string): { id: string | null; name: string | null } {
  const id = /^<a?:\w+:(\d{17,20})>$/.exec(value)?.[1];
  if (id) return { id, name: null };
  // One visible character: joined emoji such as flags and families count as one, "✅ Fixed" does not.
  const single = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(value)).length === 1;
  if (single && /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)/u.test(value)) return { id: null, name: value };
  throw new Error(`"${value}" is not a single emoji. Use the character itself, or a custom one as <:name:id> (the "use" value in list-emojis)`);
}

const string = { type: 'string' };
const which = { type: 'string', description: 'Emoji name, ID or <:name:id>' };
const newName = { type: 'string', pattern: '^\\w{2,32}$', description: '2 to 32 letters, digits or underscores' };

export const emojiTools: Tool[] = [
  {
    name: 'list-emojis',
    description: "The server's custom emoji, who added them, and how many slots are used. Each has a `use` value to paste into messages, reactions, onboarding options and forum tags.",
    inputSchema: { type: 'object', additionalProperties: false, properties: { server: string } },
  },
  {
    name: 'create-emoji',
    description: 'Add a custom emoji from a PNG, JPEG, GIF or WebP image (at most 256 KB, 128x128 works best) in the folder set by DISCORD_MCP_UPLOAD_DIR. Never reads anything outside that folder, and takes no links.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      server: string, name: newName, file: { type: 'string', description: 'File name inside the upload folder, e.g. show23.png' }, reason: string,
    }, required: ['name', 'file'] },
  },
  {
    name: 'edit-emoji',
    description: 'Rename a custom emoji. To change its picture, delete it and create a new one.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { server: string, emoji: which, name: newName, reason: string }, required: ['emoji', 'name'] },
  },
  {
    name: 'delete-emoji',
    description: 'Permanently delete a custom emoji. Messages that use it then show only its name.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { server: string, emoji: which, reason: string }, required: ['emoji'] },
  },
];
