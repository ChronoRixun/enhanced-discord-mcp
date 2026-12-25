import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ChannelType, Collection } from 'discord.js';
import ts from 'typescript';
import { toolClasses } from '../build/access.js';
import { connect, withAccess } from './helpers.mjs';

const channel = (id, type, archived) => [id, { id, type, archived, isThread: () => type === ChannelType.PublicThread }];
const guild = {
  id: '1', name: 'Community', ownerId: '9', memberCount: 63, premiumTier: 0, roles: { cache: new Collection() },
  createdAt: new Date('2026-12-02T00:00:00Z'), verificationLevel: 1, features: [],
  channels: { cache: new Collection([
    channel('a', ChannelType.GuildCategory), channel('b', ChannelType.GuildText), channel('c', ChannelType.GuildForum), channel('d', ChannelType.GuildVoice),
    channel('e', ChannelType.PublicThread, false), channel('f', ChannelType.PublicThread, true),
  ]) },
};
const client = await connect({ findGuild: async () => guild });
after(() => client.close());

test('every advertised tool is unique, has a dispatch case and is classified', async () => {
  const advertised = await withAccess('full', async () => (await client.listTools()).tools.map(t => t.name));
  const file = ts.createSourceFile('server.ts', readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const handled = [];
  (function visit(node) {
    if (ts.isCaseClause(node) && ts.isStringLiteral(node.expression)) handled.push(node.expression.text);
    ts.forEachChild(node, visit);
  })(file);
  assert.equal(advertised.length, 68);
  assert.equal(new Set(advertised).size, advertised.length);
  assert.deepEqual([...advertised].sort(), [...handled].sort());
  assert.deepEqual([...advertised].sort(), Object.keys(toolClasses).sort());
});

test('the README states the real tool count and lists every tool', async () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const names = Object.keys(toolClasses);
  const counts = Array.from(readme.matchAll(/\*\*(\d+) tools\*\*/g), m => Number(m[1]));
  assert.ok(counts.length > 0);
  for (const count of counts) assert.equal(count, names.length);
  const table = Array.from(readme.matchAll(/^\| `([a-z-]+)` \|/gm), m => m[1]).filter(name => name.includes('-'));
  assert.deepEqual(table.sort(), [...names].sort());
});

test('get-server-info counts channels, categories and active threads separately', async () => {
  const result = await client.callTool({ name: 'get-server-info', arguments: {} });
  assert.match(result.content[0].text, /Channels: 3\nCategories: 1\nActive threads: 1\n/);
});
