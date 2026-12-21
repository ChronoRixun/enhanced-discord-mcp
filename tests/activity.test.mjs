import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChannelType, Collection } from 'discord.js';
import { getActivity, idAt } from '../build/activity.js';

const NOW = Date.parse('2026-12-21T12:00:00Z');
/** An ID for a moment `seconds` before NOW; n separates messages of the same moment. */
const ago = (seconds, n = 0) => String(idAt(NOW - seconds * 1000) + BigInt(n));
const HOUR_AGO = ago(3600);

/** A server where every channel answers `after` the way Discord does: the oldest matches first in line. */
function community(spec) {
  const fetches = [];
  const guild = { id: '1', name: 'Community', ownerId: '9', channels: { cache: new Collection() }, members: { me: { id: 'bot' }, cache: new Collection(), fetch: async () => new Collection() } };
  for (const [name, { type = ChannelType.GuildText, ids = [], bots = [], last, parentId = null, access = true, created, error }] of Object.entries(spec)) {
    const id = spec[name].id ?? (type === ChannelType.PublicThread ? String(1000 + guild.channels.cache.size) : `c-${name}`);
    const all = [...ids, ...bots].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
    guild.channels.cache.set(id, {
      id, name, type, guild, parentId, parent: null, url: '', appliedTags: [], createdTimestamp: created ?? null, createdAt: null,
      lastMessageId: last !== undefined ? last : all.at(-1) ?? null,
      permissionsFor: () => ({ has: () => access }),
      messages: { fetch: async options => {
        fetches.push(name);
        if (error) throw error;
        const page = all.filter(i => BigInt(i) > BigInt(options.after)).slice(0, options.limit).reverse();
        return new Collection(page.map(i => [i, {
          id: i, url: '', author: { id: bots.includes(i) ? 'b' : 'u', tag: 'someone', bot: bots.includes(i) }, content: `${name}:${i}`,
          createdAt: new Date(0), editedAt: null, type: 0, pinned: false, embeds: [], attachments: new Collection(),
          reactions: { cache: new Collection() }, reference: null, thread: null, webhookId: null,
        }]));
      } },
    });
  }
  const run = async (args, now = NOW) => JSON.parse((await getActivity(args, {
    findGuild: async () => guild,
    findChannelOrForum: async wanted => guild.channels.cache.find(c => c.name === wanted) ?? { id: `forum-${wanted}` },
  }, now)).content[0].text);
  return { guild, fetches, run };
}
const contents = data => data.messages.map(m => m.content);

test('a quiet period makes no message fetches and leaves the cursor alone', async () => {
  const c = community({ general: { ids: [ago(7200)] }, empty: {}, voice: { type: ChannelType.GuildVoice, ids: [ago(5)] } });
  assert.deepEqual(await c.run({ since: HOUR_AGO }), { messages: [], newThreads: [], nextCursor: HOUR_AGO, truncated: false });
  assert.deepEqual(c.fetches, []);
});

test('activity in three channels fetches exactly those three, oldest first', async () => {
  const c = community({
    general: { ids: [ago(7200), ago(30)] }, news: { type: ChannelType.GuildAnnouncement, ids: [ago(60)] },
    bug: { type: ChannelType.PublicThread, ids: [ago(90)] }, quiet: { ids: [ago(7200)] },
  });
  const data = await c.run({ since: '2026-12-21T11:00:00Z' });
  assert.deepEqual([...c.fetches].sort(), ['bug', 'general', 'news']);
  assert.deepEqual(contents(data), [`bug:${ago(90)}`, `news:${ago(60)}`, `general:${ago(30)}`]);
  assert.equal(data.nextCursor, ago(30));
  assert.deepEqual((await c.run({ since: data.nextCursor })).messages, []);
  assert.equal(c.fetches.length, 3);
});

test('paging with nextCursor returns every message exactly once, busy channels included', async () => {
  const busy = Array.from({ length: 130 }, (_, i) => ago(3000 - i * 10));
  const slow = [ago(2995), ago(1500), ago(20)];
  const c = community({ busy: { ids: busy }, slow: { ids: slow } });
  const seen = [];
  let since = HOUR_AGO, pages = 0, data;
  do {
    data = await c.run({ since, limit: 40 });
    if (data.truncated) assert.ok(data.moreIn.length > 0);
    seen.push(...contents(data));
    since = data.nextCursor;
  } while (data.truncated && ++pages < 20);
  const expected = [...busy.map(i => ['busy', i]), ...slow.map(i => ['slow', i])].sort((a, b) => (BigInt(a[1]) < BigInt(b[1]) ? -1 : 1)).map(x => x.join(':'));
  assert.deepEqual(seen, expected);
});

test('bots are left out by default, but the cursor still moves past them', async () => {
  const c = community({ releases: { bots: [ago(50)] } });
  const data = await c.run({ since: HOUR_AGO });
  assert.deepEqual([data.messages, data.nextCursor], [[], ago(50)]);
  assert.equal((await c.run({ since: HOUR_AGO, includeBots: true })).messages.length, 1);
});

test('messages from the last two seconds wait for the next call instead of being lost', async () => {
  const c = community({ a: { ids: [ago(10), ago(1)] }, b: { ids: [ago(5)] } });
  const first = await c.run({ since: HOUR_AGO });
  assert.deepEqual([contents(first), first.nextCursor], [[`a:${ago(10)}`, `b:${ago(5)}`], ago(5)]);
  assert.deepEqual(contents(await c.run({ since: first.nextCursor }, NOW + 5000)), [`a:${ago(1)}`]);
});

test('a deleted newest message is not looked for twice', async () => {
  const c = community({ general: { ids: [], last: ago(40) } });
  const data = await c.run({ since: HOUR_AGO });
  assert.equal(data.nextCursor, ago(40));
  await c.run({ since: data.nextCursor });
  assert.deepEqual(c.fetches, ['general']);
});

test('new threads are reported once, by creation time even when they share an old message ID', async () => {
  const c = community({
    post: { type: ChannelType.PublicThread, id: ago(100), ids: [ago(100)], created: NOW - 100_000 },
    spun: { type: ChannelType.PublicThread, id: ago(9000), created: NOW - 60_000 },
    old: { type: ChannelType.PublicThread, id: ago(8000), ids: [ago(50)], created: NOW - 8_000_000 },
  });
  const data = await c.run({ since: HOUR_AGO });
  assert.deepEqual(data.newThreads.map(t => t.name), ['post', 'spun']);
  assert.deepEqual((await c.run({ since: data.nextCursor })).newThreads, []);
});

test('unreadable channels are named, never fetched, and do not hold up the rest', async () => {
  const c = community({
    staff: { ids: [ago(30)], access: false }, general: { ids: [ago(40)] },
    gone: { ids: [ago(20)], error: Object.assign(new Error('Missing Access'), { code: 50001 }) },
  });
  const data = await c.run({ since: HOUR_AGO });
  assert.deepEqual(contents(data), [`general:${ago(40)}`]);
  assert.deepEqual(data.unreadable.map(u => u.name).sort(), ['gone', 'staff']);
  assert.ok(!c.fetches.includes('staff'));
});

test('the channels filter covers a channel and the threads under it', async () => {
  const c = community({
    general: { ids: [ago(30)] }, other: { ids: [ago(30)] },
    side: { type: ChannelType.PublicThread, parentId: 'c-general', ids: [ago(20)] },
    bug: { type: ChannelType.PublicThread, parentId: 'forum-bugs', ids: [ago(10)] },
  });
  await c.run({ since: HOUR_AGO, channels: ['general', 'bugs'] });
  assert.deepEqual([...c.fetches].sort(), ['bug', 'general', 'side']);
});

test('a saved cursor starts now, carries on, and does not move when a read fails', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'activity-'));
  const before = process.env.DISCORD_MCP_STATE_DIR;
  process.env.DISCORD_MCP_STATE_DIR = join(directory, 'state');
  t.after(async () => {
    if (before === undefined) delete process.env.DISCORD_MCP_STATE_DIR; else process.env.DISCORD_MCP_STATE_DIR = before;
    await rm(directory, { recursive: true, force: true });
  });
  const first = await community({ general: { ids: [ago(30)] } }).run({ cursor: 'watch' });
  assert.deepEqual(first.messages, []);
  assert.match(first.note, /starts now/);
  const later = NOW + 60_000, message = String(idAt(NOW + 10_000));
  await assert.rejects(community({ general: { ids: [message], error: new Error('503') } }).run({ cursor: 'watch' }, later), /#general failed, so nothing was reported and the cursor was not moved: 503/);
  const c = community({ general: { ids: [message] } });
  assert.deepEqual(contents(await c.run({ cursor: 'watch' }, later)), [`general:${message}`]);
  assert.deepEqual((await c.run({ cursor: 'watch' }, later)).messages, []);
  await Promise.all(Array.from({ length: 5 }, () => c.run({ cursor: 'watch', since: message }, later))); // same cursor, same process
  assert.deepEqual(await readdir(join(directory, 'state')), ['activity-1-watch.txt']);
  await writeFile(join(directory, 'state', 'activity-1-watch.txt'), 'nonsense');
  await assert.rejects(c.run({ cursor: 'watch' }, later), /is damaged/);
});

test('bad input fails before the server is looked up', async () => {
  delete process.env.DISCORD_MCP_STATE_DIR;
  const never = { findGuild: async () => assert.fail('must validate first') };
  for (const args of [{}, { since: 'yesterday' }, { since: '2026-12-21T09:00:00' }, { cursor: '../evil' }, { since: HOUR_AGO, limit: 0 }]) {
    await assert.rejects(getActivity(args, never), undefined, JSON.stringify(args));
  }
  await assert.rejects(community({}).run({ cursor: 'watch' }), /needs DISCORD_MCP_STATE_DIR/);
});
