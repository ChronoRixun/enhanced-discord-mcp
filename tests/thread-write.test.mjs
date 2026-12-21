import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelFlags, ChannelFlagsBitField, ChannelType, Collection } from 'discord.js';
import { createThread, editThread } from '../build/thread-write.js';

const MESSAGE = '1551098866785587201';

function forum(overrides = {}) {
  const created = [];
  const channel = {
    id: 'f1', name: 'show23-bugs', type: ChannelType.GuildForum, flags: new ChannelFlagsBitField(0),
    availableTags: ['Open', 'Fixed', 'Crash', 'UI', 'Audio', 'Online'].map((name, i) => ({ id: `t${i + 1}`, name, moderated: false, emoji: null })),
    threads: { create: async data => { created.push(data); return thread(channel, { name: data.name, appliedTags: data.appliedTags ?? [] }); } },
    ...overrides,
  };
  return { channel, created };
}

function thread(parent, overrides = {}) {
  const edits = [], sent = [];
  const self = {
    id: MESSAGE, type: ChannelType.PublicThread, name: 'Crash on load', url: 'https://discord.com/x', parent,
    guild: { members: { cache: new Collection() } }, ownerId: null, createdAt: null, messageCount: 1,
    archived: false, locked: false, appliedTags: [], flags: new ChannelFlagsBitField(0), rateLimitPerUser: 0,
    edits, sent,
    send: async data => { sent.push(data); },
    edit: async data => {
      edits.push(data);
      if (self.fail && !('archived' in data && Object.keys(data).length === 1)) throw new Error(self.fail);
      const { flags, ...rest } = data;
      Object.assign(self, rest, flags !== undefined && { flags: new ChannelFlagsBitField(flags) });
      return self;
    },
    ...overrides,
  };
  return self;
}
const parse = result => JSON.parse(result.content[0].text);
const edit = (t, args) => editThread({ thread: 'x', ...args }, { findChannel: async () => t });
const create = (channel, args) => createThread({ channel: 'x', name: 'Post', ...args }, { findChannelOrForum: async () => channel });

test('create-thread opens a forum post with tags by name', async () => {
  const f = forum();
  const data = parse(await create(f.channel, { message: 'It crashes', tags: ['open', 'CRASH', 'Open'], reason: 'triage' }));
  assert.deepEqual(f.created, [{ name: 'Post', reason: 'triage', message: { content: 'It crashes' }, appliedTags: ['t1', 't3'] }]);
  assert.deepEqual(data.tags, ['Open', 'Crash']);
});

test('create-thread refuses what a forum cannot do before creating anything', async () => {
  const f = forum();
  await assert.rejects(create(f.channel, {}), /message is required/);
  await assert.rejects(create(f.channel, { message: 'x', tags: ['Nope'] }), /Tag "Nope" does not exist in #show23-bugs. Available tags: "Open", "Fixed"/);
  await assert.rejects(create(f.channel, { message: 'x', fromMessageId: MESSAGE }), /only works in a text/);
  f.channel.flags = new ChannelFlagsBitField(ChannelFlags.RequireTag);
  await assert.rejects(create(f.channel, { message: 'x' }), /requires a tag/);
  await assert.rejects(create(thread(f.channel), { message: 'x' }), /already a thread/);
  assert.deepEqual(f.created, []);
});

test('create-thread in a text channel works standalone, from a message, and with a first message', async () => {
  const f = forum({ type: ChannelType.GuildText, name: 'general', availableTags: undefined });
  await create(f.channel, {});
  await create(f.channel, { fromMessageId: MESSAGE, autoArchiveMinutes: 1440 });
  assert.deepEqual(f.created, [{ name: 'Post' }, { name: 'Post', autoArchiveDuration: 1440, startMessage: MESSAGE }]);
  const t = thread(f.channel);
  f.channel.threads.create = async () => t;
  await create(f.channel, { message: 'First' });
  assert.deepEqual(t.sent, [{ content: 'First' }]);
  t.send = async () => { throw new Error('Missing Permissions'); };
  await assert.rejects(create(f.channel, { message: 'First' }), /was created, but its first message failed: Missing Permissions/);
  await assert.rejects(create(f.channel, { tags: ['Open'] }), /not a forum/);
});

test('edit-thread retags, locks and archives in one request, all by name', async () => {
  const t = thread(forum().channel, { appliedTags: ['t1', 't3'] });
  const data = parse(await edit(t, { addTags: ['fixed'], removeTags: ['Open'], locked: true, archived: true }));
  assert.deepEqual(t.edits, [{ locked: true, appliedTags: ['t3', 't2'], archived: true }]);
  assert.deepEqual([data.tags, data.locked, data.archived], [['Crash', 'Fixed'], true, true]);
});

test('an archived thread is opened for the edit and archived again', async () => {
  const t = thread(forum().channel, { archived: true });
  await edit(t, { tags: ['Fixed'] });
  assert.deepEqual(t.edits, [{ archived: false }, { appliedTags: ['t2'], archived: true }]);
  const reopened = thread(forum().channel, { archived: true });
  await edit(reopened, { name: 'New', archived: false });
  assert.deepEqual(reopened.edits, [{ archived: false }, { name: 'New', archived: false }]);
  const plain = thread(forum().channel, { archived: true });
  await edit(plain, { archived: false });
  assert.deepEqual(plain.edits, [{ archived: false }]);
});

test('a failed edit on an archived thread archives it again and reports the failure', async () => {
  const t = thread(forum().channel, { archived: true, fail: 'Missing Permissions' });
  await assert.rejects(edit(t, { name: 'New' }), /Missing Permissions/);
  assert.deepEqual(t.edits.at(-1), { archived: true });
  assert.equal(t.archived, true);
});

test('pinning keeps other flags and does not touch the cached thread first', async () => {
  const flags = new ChannelFlagsBitField(ChannelFlags.RequireTag);
  const t = thread(forum().channel, { flags });
  assert.equal(parse(await edit(t, { pinned: true })).pinned, true);
  assert.deepEqual(t.edits, [{ flags: ChannelFlags.RequireTag | ChannelFlags.Pinned }]);
  assert.equal(flags.has(ChannelFlags.Pinned), false);
  await edit(t, { pinned: false });
  assert.deepEqual(t.edits[1], { flags: ChannelFlags.RequireTag });
});

test('tag limits, unknown tags and non-forum threads are refused before any edit', async () => {
  const f = forum().channel;
  const t = thread(f, { appliedTags: ['t1', 't2', 't3', 't4', 't5'] });
  await assert.rejects(edit(t, { addTags: ['Online'] }), /at most 5 tags/);
  await assert.rejects(edit(t, { removeTags: ['Nope'] }), /Available tags/);
  f.flags = new ChannelFlagsBitField(ChannelFlags.RequireTag);
  await assert.rejects(edit(t, { tags: [] }), /requires a tag/);
  assert.deepEqual(t.edits, []);
  const inText = thread({ name: 'general', type: ChannelType.GuildText });
  await assert.rejects(edit(inText, { addTags: ['Open'] }), /only work on forum posts/);
  await assert.rejects(edit({ name: 'general', type: ChannelType.GuildText }, { name: 'x' }), /use edit-channel/);
  const never = { findChannel: async () => assert.fail('must validate first') };
  for (const args of [{ thread: 'x' }, { thread: 'x', tags: [], addTags: ['a'] }, { thread: 'x', tags: ['1', '2', '3', '4', '5', '6'] }, { thread: 'x', autoArchiveMinutes: 5 }]) {
    await assert.rejects(editThread(args, never));
  }
});
