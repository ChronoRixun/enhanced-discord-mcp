import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { server, useBots } from '../build/server.js';

/** A real MCP client talking to the real server in memory. `pool` stands in for the logged-in bots. */
export async function connect(pool) {
  useBots(pool);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

/** Runs fn with DISCORD_MCP_ACCESS set (undefined unsets it), then restores it. */
export async function withAccess(value, fn) {
  const before = process.env.DISCORD_MCP_ACCESS;
  const set = v => { if (v === undefined) delete process.env.DISCORD_MCP_ACCESS; else process.env.DISCORD_MCP_ACCESS = v; };
  set(value);
  try { return await fn(); } finally { set(before); }
}
