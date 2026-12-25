import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Collection, GuildEmojiManager } from 'discord.js';
import { createEmoji, deleteEmoji, editEmoji, imageType, listEmojis, readUpload, tagEmoji } from '../build/emoji.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const base = await mkdtemp(join(tmpdir(), 'emoji-'));
const uploads = join(base, 'uploads');
await mkdir(join(uploads, 'games'), { recursive: true });
await mkdir(join(base, 'private'));
await Promise.all([
  writeFile(join(uploads, 'show23.png'), PNG),
  writeFile(join(uploads, 'games', 'show24.png'), PNG),
  writeFile(join(uploads, 'fake.png'), 'DISCORD_TOKEN=secret'),
  writeFile(join(uploads, 'big.png'), Buffer.concat([PNG, Buffer.alloc(256 * 1024)])),
  writeFile(join(base, 'private', 'photo.png'), PNG),
  symlink(join(base, 'private'), join(uploads, 'link'), 'junction'),
]);
const before = process.env.DISCORD_MCP_UPLOAD_DIR;
beforeEach(() => { process.env.DISCORD_MCP_UPLOAD_DIR = uploads; });
after(async () => {
  if (before === undefined) delete process.env.DISCORD_MCP_UPLOAD_DIR; else process.env.DISCORD_MCP_UPLOAD_DIR = before;
  await rm(base, { recursive: true, force: true });
});

const A = '300000000000000001', B = '300000000000000002';
function fixture() {
  const calls = [];
  const emojis = new Collection([
    [A, { id: A, name: 'show23', animated: false, author: { tag: 'owner' } }],
    [B, { id: B, name: 'party', animated: true, author: null }],
  ]);
  const guild = { name: 'Community', premiumTier: 0, emojis: {
    fetch: async () => emojis,
    create: async data => { calls.push(['create', data]); return { id: '9', name: data.name, animated: false }; },
    edit: async (id, data) => { calls.push(['edit', id, data]); },
    delete: async (id, why) => { calls.push(['delete', id, why]); },
  } };
  return { calls, r: { findGuild: async () => guild } };
}

test('list-emojis shows how to use each emoji and the slots left', async () => {
  const data = JSON.parse((await listEmojis({}, fixture().r)).content[0].text);
  assert.deepEqual([data.still, data.animated], [{ used: 1, limit: 50 }, { used: 1, limit: 50 }]);
  assert.deepEqual(data.emojis[0], { id: A, name: 'show23', use: `<:show23:${A}>`, animated: false, addedBy: 'owner' });
  assert.equal(data.emojis[1].use, `<a:party:${B}>`);
});

test('create-emoji uploads an image from the folder, subfolders included', async () => {
  const f = fixture();
  const result = await createEmoji({ name: 'show24', file: 'games/show24.png', reason: 'icons' }, f.r);
  const image = `data:image/png;base64,${PNG.toString('base64')}`;
  assert.deepEqual(f.calls, [['create', { attachment: image, name: 'show24', reason: 'icons' }]]);
  assert.match(result.content[0].text, /<:show24:9>/);

  // discord.js must send those bytes as they are, with nothing left for it to open.
  let sent;
  const manager = { guild: { id: '1' }, client: { rest: { post: async (_, o) => { sent = o.body; return {}; } }, actions: { GuildEmojiCreate: { handle: () => ({ emoji: {} }) } } } };
  await GuildEmojiManager.prototype.create.call(manager, f.calls[0][1]);
  assert.deepEqual(sent, { image, name: 'show24' });
});

test('nothing outside the upload folder can be read', async () => {
  const outside = join(base, 'private', 'photo.png');
  for (const file of ['../private/photo.png', '..\\private\\photo.png', 'games/../../private/photo.png', 'link/photo.png', '..', '.', outside,
    'https://example.com/a.png', 'show23.png:hidden', 'C:photo.png']) {
    await assert.rejects(readUpload(file), /not in the upload folder|not a full path or a link/, file);
  }
  const f = fixture();
  await assert.rejects(createEmoji({ name: 'x1', file: 'link/photo.png' }, f.r), /not in the upload folder/);
  assert.deepEqual(f.calls, []);
});

test('only real images within the size limit are accepted, whatever the name says', async () => {
  await assert.rejects(readUpload('fake.png'), error => /is not a PNG/.test(error.message) && !error.message.includes('secret'));
  await assert.rejects(readUpload('big.png'), /at most 256 KB/);
  await assert.rejects(readUpload('games'), /not in the upload folder/);
  await assert.rejects(readUpload('nope.png'), /Images there: .*show23\.png/);
  assert.equal(imageType(Buffer.from('GIF89a...')), 'image/gif');
  assert.equal(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(imageType(Buffer.from('RIFF1234WEBPVP8 ')), 'image/webp');
  assert.equal(imageType(Buffer.from('<svg/>')), null);
  assert.equal(imageType(Buffer.alloc(0)), null);
});

test('uploads are off until a folder is set', async () => {
  await assert.rejects(readUpload('show23.png', {}), /Uploads are off/);
  await assert.rejects(readUpload('show23.png', { DISCORD_MCP_UPLOAD_DIR: 'uploads' }), /must be a full path/);
  await assert.rejects(readUpload('show23.png', { DISCORD_MCP_UPLOAD_DIR: join(base, 'gone') }), /does not exist/);
});

test('a taken or invalid name is refused before anything is uploaded', async () => {
  const f = fixture();
  await assert.rejects(createEmoji({ name: 'SHOW23', file: 'show23.png' }, f.r), /already has an emoji named "show23"/);
  for (const name of ['a', 'has space', 'x'.repeat(33), ':show:']) await assert.rejects(createEmoji({ name, file: 'show23.png' }, f.r), /2 to 32/);
  assert.deepEqual(f.calls, []);
});

test('edit-emoji and delete-emoji find an emoji in every notation', async () => {
  for (const emoji of ['show23', ':show23:', `<:show23:${A}>`, A]) {
    const f = fixture();
    await editEmoji({ emoji, name: 'mlb23' }, f.r);
    await deleteEmoji({ emoji, reason: 'old' }, f.r);
    assert.deepEqual(f.calls, [['edit', A, { name: 'mlb23' }], ['delete', A, 'old']]);
  }
  await assert.rejects(deleteEmoji({ emoji: 'nope' }, fixture().r), /not found in Community. Emoji there: show23, party/);
});

test('tag emoji are sent as an ID or a character, never both', () => {
  assert.deepEqual(tagEmoji(`<:show23:${A}>`), { id: A, name: null });
  for (const value of ['✅', '❤️', '🇪🇸', '1️⃣', '👨‍👩‍👧', '👍🏽', '🏴󠁧󠁢󠁥󠁮󠁧󠁿']) assert.deepEqual(tagEmoji(value), { id: null, name: value });
  for (const value of ['show23', ':show23:', '5', '', '✅ Fixed', '✅✅', '✅ ', `<:show23:${A}> x`]) assert.throws(() => tagEmoji(value), /is not a single emoji/, value);
});
