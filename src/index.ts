import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import dotenv from 'dotenv';
import { currentAccess } from './access.js';
import { BotPool, tokensFromEnv } from './bots.js';
import { server, useBots } from './server.js';

// Load environment variables
dotenv.config();

async function main() {
  const access = currentAccess(); // A misspelt DISCORD_MCP_ACCESS stops here instead of falling back to full.
  const tokens = tokensFromEnv();
  if (tokens.length === 0) {
    throw new Error('No Discord bot token: set DISCORD_TOKEN, DISCORD_TOKENS (comma-separated) or DISCORD_TOKEN_<name>');
  }

  try {
    // Log every bot in (one bad token is reported and skipped)
    useBots(await BotPool.login(tokens));

    // Start MCP server
    await server.connect(new StdioServerTransport());
    console.error(`Discord MCP Server running on stdio (access: ${access})`);
  } catch (error) {
    console.error('Fatal error in main():', error);
    process.exit(1);
  }
}

main();
