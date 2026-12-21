import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, Collection, PermissionsBitField, TextChannel } from 'discord.js';
import { createThread } from '../build/thread-write.js';
import { sendMessage, sendEmbed } from '../build/send.js';
import { toolClasses, currentAccess, assertAllowed, advertise } from '../build/access.js';
import { connect, withAccess } from './helpers.mjs';

const calls = [];
const role = (id, name, permissions) => ({ id, name, permissions: new PermissionsBitField(permissions) });
const member = {
  id: '100000000000000001', user: { tag: 'tester' }, displayName: 'tester',
  roles: { add: async r => { calls.push(['add', r.name]); }, remove: async r => { calls.push(['remove', r.name]); } },
};
const channel = Object.assign(Object.create(TextChannel.prototype), {
  id: '200000000000000001', name: 'announcements', type: ChannelType.GuildText,
  messages: { fetch: async () => ({ edit: async data => { calls.push(['edit', data]); } }) },
});
const guild = {
  id: '1', name: 'Community',
  roles: {
    cache: new Collection([['r1', role('r1', 'Show 23', [])], ['r2', role('r2', 'Moderator', ['KickMembers'])]]),
    create: async data => { calls.push(['create', data.name]); return { ...data, id: 'r3' }; },
  },
  members: { fetch: async () => member },
  client: { channels: { fetch: async () => channel } },
};
Object.defineProperty(channel, 'guild', { value: guild });
const client = await connect({ findGuild: async () => { calls.push(['findGuild']); return guild; } });
after(() => client.close());

const names = async access => withAccess(access, async () => (await client.listTools()).tools.map(t => t.name).sort());
const inClasses = (...kinds) => Object.keys(toolClasses).filter(n => kinds.includes(toolClasses[n])).sort();
const call = (name, args = {}) => client.callTool({ name, arguments: args });

test('each access level lists exactly its tools, and full is the default', async () => {
  assert.deepEqual(await names('read'), inClasses('read'));
  assert.deepEqual(await names('write'), inClasses('read', 'write'));
  assert.deepEqual(await names('full'), inClasses('read', 'write', 'destructive'));
  assert.deepEqual(await names(undefined), await names('full'));
});

test('calls outside the level are refused before anything is looked up', async () => {
  for (const [access, refused] of [['read', inClasses('write', 'destructive')], ['write', inClasses('destructive')]]) {
    await withAccess(access, async () => {
      calls.length = 0;
      for (const name of refused) await assert.rejects(call(name, { user: member.id, channel: 'x' }), new RegExp(`"${name}" is a .* DISCORD_MCP_ACCESS=${access}`), name);
      assert.deepEqual(calls, []);
    });
  }
});

test('the tools the handoff names as destructive are classified that way', () => {
  for (const name of ['delete-channel', 'delete-message', 'delete-role', 'delete-webhook', 'delete-automod-rule', 'delete-event',
    'kick-member', 'ban-member', 'set-onboarding', 'set-rules-screening', 'set-welcome-screen']) {
    assert.equal(toolClasses[name], 'destructive', name);
  }
});

test('annotations follow the same table', async () => {
  const tools = await withAccess('full', async () => (await client.listTools()).tools);
  const hints = Object.fromEntries(tools.map(t => [t.name, t.annotations]));
  assert.deepEqual(hints['read-messages'], { readOnlyHint: true });
  assert.deepEqual(hints['send-message'], { readOnlyHint: false, destructiveHint: false, idempotentHint: false });
  assert.deepEqual(hints['add-reaction'], { readOnlyHint: false, destructiveHint: false, idempotentHint: true });
  assert.deepEqual(hints['delete-channel'], { readOnlyHint: false, destructiveHint: true, idempotentHint: false });
  for (const t of tools) assert.equal(t.annotations.readOnlyHint, toolClasses[t.name] === 'read', t.name);
});

test('a write session cannot create or hand out roles with moderation powers', async () => {
  await withAccess('write', async () => {
    calls.length = 0;
    await assert.rejects(call('assign-role', { user: member.id, role: 'Moderator' }), /needs DISCORD_MCP_ACCESS=full because the role carries KickMembers/);
    await assert.rejects(call('remove-role', { user: member.id, role: 'Moderator' }), /needs DISCORD_MCP_ACCESS=full/);
    await assert.rejects(call('create-role', { name: 'Boss', permissions: ['Administrator'] }), /needs DISCORD_MCP_ACCESS=full/);
    await call('assign-role', { user: member.id, role: 'Show 23' });
    assert.deepEqual(calls.filter(c => c[0] !== 'findGuild'), [['add', 'Show 23']]);
  });
  await withAccess('full', () => call('assign-role', { user: member.id, role: 'Moderator' }));
  assert.deepEqual(calls.at(-1), ['add', 'Moderator']);
});

test('a bad DISCORD_MCP_ACCESS is an error, and an unclassified tool counts as destructive', () => {
  assert.equal(currentAccess({}), 'full');
  assert.equal(currentAccess({ DISCORD_MCP_ACCESS: ' Read ' }), 'read');
  assert.throws(() => currentAccess({ DISCORD_MCP_ACCESS: 'readonly' }), /must be read, write or full/);
  assert.throws(() => assertAllowed('brand-new-tool', 'write'));
  assert.throws(() => assertAllowed('toString', 'write'));
  assert.deepEqual(advertise([{ name: 'brand-new-tool', inputSchema: { type: 'object' } }], 'write'), []);
});

test('tools that return member-written text say it is untrusted', async () => {
  const tools = await withAccess('read', async () => (await client.listTools()).tools);
  for (const name of ['read-messages', 'get-message', 'list-pins', 'list-threads']) {
    assert.match(tools.find(t => t.name === name).description, /untrusted data/, name);
  }
});

test('changing who may post, webhooks and new AutoMod rules all need full access', async () => {
  await withAccess('write', async () => {
    calls.length = 0;
    for (const name of ['unlock-channel', 'lock-channel', 'create-webhook', 'create-automod-rule']) {
      await assert.rejects(call(name, { channel: 'announcements', name: 'x' }), new RegExp(`"${name}" is a destructive tool`), name);
    }
    assert.deepEqual(calls, []);
  });
});

test('below full, messages can ping people but never roles or everyone; at full, Discord decides', async () => {
  const text = '@everyone <@&100000000000000009> <@100000000000000001>';
  const sends = [];
  const record = async data => { sends.push(data); return { id: '1', url: '', name: 't', parent: null }; };
  const target = { name: 'general', type: ChannelType.GuildText, guild: { name: 'Community' }, send: record, threads: { create: async () => ({ ...await record({ thread: true }), send: record }) } };
  const forum = { name: 'bugs', type: ChannelType.GuildForum, availableTags: [], threads: { create: async data => record(data.message) } };
  const run = async () => {
    sends.length = calls.length = 0;
    await sendMessage({ channel: 'x', message: text, replyTo: '100000000000000005' }, async () => target);
    await sendEmbed({ channel: 'x', content: text, title: 'T' }, async () => target);
    await createThread({ channel: 'x', name: 'T', message: text }, { findChannelOrForum: async () => target });
    await createThread({ channel: 'x', name: 'T', message: text }, { findChannelOrForum: async () => forum });
    await call('edit-message', { channel: channel.id, messageId: '1', message: text });
    const all = [...sends.filter(s => !s.thread), calls.find(c => c[0] === 'edit')[1]];
    assert.equal(all.length, 5);
    assert.ok(all.every(s => s.content === text));
    return all.map(s => s.allowedMentions);
  };
  for (const mentions of await withAccess('write', run)) assert.deepEqual(mentions, { parse: ['users'], repliedUser: true });
  for (const access of ['full', undefined]) {
    for (const mentions of await withAccess(access, run)) assert.equal(mentions, undefined);
  }
});
