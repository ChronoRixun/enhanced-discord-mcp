import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Collection, PermissionsBitField } from 'discord.js';
import { toolClasses, currentAccess, assertAllowed, advertise } from '../build/access.js';
import { connect, withAccess } from './helpers.mjs';

const calls = [];
const role = (id, name, permissions) => ({ id, name, permissions: new PermissionsBitField(permissions) });
const member = {
  id: '100000000000000001', user: { tag: 'tester' }, displayName: 'tester',
  roles: { add: async r => { calls.push(['add', r.name]); }, remove: async r => { calls.push(['remove', r.name]); } },
};
const guild = {
  id: '1', name: 'Community',
  roles: {
    cache: new Collection([['r1', role('r1', 'Show 23', [])], ['r2', role('r2', 'Moderator', ['KickMembers'])]]),
    create: async data => { calls.push(['create', data.name]); return { ...data, id: 'r3' }; },
  },
  members: { fetch: async () => member },
};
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
