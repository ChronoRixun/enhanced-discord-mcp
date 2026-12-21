import test from 'node:test';
import assert from 'node:assert/strict';
import { AuditLogEvent, Collection } from 'discord.js';
import { idAt } from '../build/activity.js';
import { bulkDeleteMessages, getAuditLog, getMember, listBans, listReactionUsers } from '../build/moderation-context.js';

const parse = result => JSON.parse(result.content[0].text);
const DAY = 86_400_000;
const id = (ageMs, n = 0) => String(idAt(Date.now() - ageMs) + BigInt(n));
const USER = '100000000000000001', OTHER = '100000000000000002';
const users = (...ids) => new Collection(ids.map(i => [i, { id: i, tag: `u${i.at(-1)}`, bot: false }]));

test('get-member reports context, and a timeout only while it runs', async () => {
  const member = {
    id: USER, displayName: 'Reader', user: { tag: 'reader', bot: false, createdTimestamp: Date.parse('2026-12-01T00:00:00Z') },
    joinedTimestamp: Date.parse('2026-12-05T00:00:00Z'), premiumSinceTimestamp: null, pending: true, moderatable: true,
    communicationDisabledUntilTimestamp: Date.now() - 1000,
    roles: { cache: new Collection([['g', { id: 'g', name: '@everyone', position: 0 }], ['a', { id: 'a', name: 'Show 23', position: 1 }], ['b', { id: 'b', name: 'Moderator', position: 4 }]]) },
  };
  const r = { findGuild: async () => ({ id: 'g', ownerId: USER }), findMember: async () => member };
  const data = parse(await getMember({ user: 'reader' }, r));
  assert.deepEqual(data, {
    id: USER, tag: 'reader', displayName: 'Reader', bot: false, isOwner: true, accountCreatedAt: '2026-12-01T00:00:00.000Z',
    joinedAt: '2026-12-05T00:00:00.000Z', pending: true, timeoutUntil: null, boostingSince: null,
    roles: [{ id: 'b', name: 'Moderator' }, { id: 'a', name: 'Show 23' }], botCanModerate: true,
  });
  member.communicationDisabledUntilTimestamp = Date.now() + DAY;
  assert.ok(parse(await getMember({ user: 'reader' }, r)).timeoutUntil);
});

test('list-bans pages by user ID', async () => {
  const requests = [];
  const bans = new Collection([OTHER, USER].map(i => [i, { user: { id: i, tag: 'x', bot: false }, reason: i === USER ? 'spam' : null }]));
  const r = { findGuild: async () => ({ bans: { fetch: async o => { requests.push(o); return bans; } } }) };
  const data = parse(await listBans({ limit: 2, after: USER }, r));
  assert.deepEqual(requests, [{ limit: 2, after: USER }]);
  assert.deepEqual([data.bans[1].reason, data.nextAfter], ['spam', OTHER]);
  assert.equal(parse(await listBans({}, r)).nextAfter, null);
});

test('get-audit-log filters by action name and user, and never returns secrets or whole objects', async () => {
  const requests = [];
  const circular = { id: 'w1', name: 'Releases', token: 'SECRET' };
  circular.client = circular;
  const entry = {
    id: USER, action: AuditLogEvent.WebhookCreate, createdTimestamp: 1, executorId: OTHER, executor: { tag: 'mod' }, targetType: 'Webhook', targetId: 'w1',
    target: circular, reason: null, changes: [{ key: 'name', new: 'Releases' }, { key: 'token', new: 'SECRET' }], extra: { channel: circular, count: 3 },
  };
  const guild = { fetchAuditLogs: async o => { requests.push(o); return { entries: new Collection([[entry.id, entry]]) }; } };
  const r = { findGuild: async () => guild, findMember: async () => ({ id: OTHER }) };
  const result = await getAuditLog({ action: 'webhookcreate', user: 'mod', limit: 1 }, r);
  assert.deepEqual(requests, [{ limit: 1, type: AuditLogEvent.WebhookCreate, user: OTHER }]);
  assert.ok(!result.content[0].text.includes('SECRET'));
  assert.deepEqual(parse(result), { nextBefore: USER, entries: [{
    id: USER, action: 'WebhookCreate', at: '1970-01-01T00:00:00.001Z', by: { id: OTHER, tag: 'mod' }, target: { type: 'Webhook', id: 'w1', name: 'Releases' },
    reason: null, changes: [{ key: 'name', new: 'Releases' }], details: { channel: { id: 'w1', name: 'Releases' }, count: 3 },
  }] });
  await getAuditLog({ user: USER }, { ...r, findMember: async () => assert.fail('an ID needs no lookup: the person may have left') });
  await assert.rejects(getAuditLog({ action: 'Nope' }, { findGuild: async () => assert.fail('must validate first') }), /Unknown action "Nope".*MemberBanAdd/);
});

function channelWith(messages) {
  const deleted = [];
  const channel = {
    name: 'general', guild: { members: { cache: new Collection(), fetch: async () => new Collection() } },
    messages: { fetch: async () => new Collection(messages.map(m => [m.id, m])) },
    bulkDelete: async ids => { deleted.push(ids); },
  };
  return { deleted, r: { findChannel: async () => channel } };
}
const from = (messageId, authorId, displayName) => ({ id: messageId, author: { id: authorId, tag: `u${authorId.at(-1)}`, username: 'x' }, member: { displayName } });

test('bulk-delete-messages by ID refuses everything when one message is too old', async () => {
  const c = channelWith([]);
  const fresh = [id(DAY), id(2 * DAY)];
  await assert.rejects(bulkDeleteMessages({ channel: 'x', messageIds: [...fresh, id(15 * DAY)] }, c.r), /Nothing deleted: .*14 days/);
  assert.deepEqual(c.deleted, []);
  assert.equal(parse(await bulkDeleteMessages({ channel: 'x', messageIds: [...fresh, fresh[0]] }, c.r)).deleted, 2);
  assert.deepEqual(c.deleted, [fresh]);
});

test('bulk-delete-messages by author deletes only that author, and skips old messages', async () => {
  const mine = id(DAY), theirs = id(DAY, 1), old = id(20 * DAY);
  const c = channelWith([from(mine, USER, 'Spammer'), from(theirs, OTHER, 'Friend'), from(old, USER, 'Spammer')]);
  const data = parse(await bulkDeleteMessages({ channel: 'x', author: 'spammer', withinLast: 50 }, c.r));
  assert.deepEqual(c.deleted, [[mine]]);
  assert.deepEqual(data, { channel: '#general', author: { id: USER, tag: 'u1' }, searched: 3, deleted: 1, messageIds: [mine], skippedOlderThan14Days: 1 });
  const none = parse(await bulkDeleteMessages({ channel: 'x', author: 'nobody', withinLast: 50 }, c.r));
  assert.deepEqual([none.author, none.deleted, c.deleted.length], [null, 0, 1]);
});

test('bulk-delete-messages stops when two people share the name', async () => {
  const c = channelWith([from(id(DAY), USER, 'Owen'), from(id(DAY, 1), OTHER, 'Owen')]);
  await assert.rejects(bulkDeleteMessages({ channel: 'x', author: 'owen', withinLast: 50 }, c.r), /Nothing deleted: "owen" matches/);
  assert.deepEqual(c.deleted, []);
  const never = { findChannel: async () => assert.fail('must validate first') };
  for (const args of [{}, { messageIds: [id(1)] }, { author: 'x' }, { withinLast: 5 }, { author: 'x', withinLast: 5, messageIds: [id(1), id(2)] }]) {
    await assert.rejects(bulkDeleteMessages({ channel: 'x', ...args }, never), undefined, JSON.stringify(args));
  }
});

test('list-reaction-users finds unicode and custom emoji in every notation', async () => {
  const CUSTOM = '300000000000000001';
  const reaction = (emoji, ...ids) => ({ emoji: { ...emoji, toString: () => (emoji.id ? `<:${emoji.name}:${emoji.id}>` : emoji.name) }, count: ids.length, users: { fetch: async () => users(...ids) } });
  const message = { reactions: { cache: new Collection([['h', reaction({ id: null, name: '❤️' }, USER)], ['c', reaction({ id: CUSTOM, name: 'bat' }, USER, OTHER)]]) } };
  const r = { findChannel: async () => ({ messages: { fetch: async () => message } }) };
  const at = { channel: 'general', messageId: '400000000000000001' };
  assert.deepEqual(parse(await listReactionUsers({ ...at, emoji: '❤' }, r)).users.map(u => u.id), [USER]);
  for (const emoji of [`<:bat:${CUSTOM}>`, `<a:bat:${CUSTOM}>`, `bat:${CUSTOM}`, CUSTOM, 'bat', ':bat:']) {
    assert.equal(parse(await listReactionUsers({ ...at, emoji }, r)).count, 2, emoji);
  }
  assert.equal(parse(await listReactionUsers({ ...at, emoji: 'bat', limit: 2 }, r)).nextAfter, OTHER);
  await assert.rejects(listReactionUsers({ ...at, emoji: '👍' }, r), /Nobody has reacted with 👍. Reactions on this message: ❤️ <:bat:/);
  await assert.rejects(listReactionUsers({ emoji: '👍' }, r), /Provide a message url/);
});
