import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { toolClasses } from '../build/access.js';
import { connect, withAccess } from './helpers.mjs';

const client = await connect({});
after(() => client.close());

test('every advertised tool is unique, has a dispatch case and is classified', async () => {
  const advertised = await withAccess('full', async () => (await client.listTools()).tools.map(t => t.name));
  const file = ts.createSourceFile('server.ts', readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const handled = [];
  (function visit(node) {
    if (ts.isCaseClause(node) && ts.isStringLiteral(node.expression)) handled.push(node.expression.text);
    ts.forEachChild(node, visit);
  })(file);
  assert.equal(advertised.length, 56);
  assert.equal(new Set(advertised).size, advertised.length);
  assert.deepEqual([...advertised].sort(), [...handled].sort());
  assert.deepEqual([...advertised].sort(), Object.keys(toolClasses).sort());
});
