#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { logger } from '../logger.js';
import { LSPClient } from '../lsp-client.js';
import { diagnosticsTools } from '../tools/diagnostics.js';
import { hoverTools } from '../tools/hover.js';
import { navigationTools } from '../tools/navigation.js';
import { refactoringTools } from '../tools/refactoring.js';
import { registerTools } from '../tools/registry.js';
import { serverTools } from '../tools/server.js';
import { symbolTools } from '../tools/symbols.js';
import { VERSION } from '../version.js';
import { main as setupMain } from './setup.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp';

// Handle subcommands
const args = process.argv.slice(2);
if (args.length > 0) {
  const subcommand = args[0];

  if (subcommand === 'setup') {
    await setupMain();
    process.exit(0);
  } else {
    console.error(`Unknown subcommand: ${subcommand}`);
    console.error('Available subcommands:');
    console.error('  setup    Configure cclsp for your project');
    console.error('');
    console.error('Run without arguments to start the MCP server.');
    process.exit(1);
  }
}

const lspClient = new LSPClient();

const server = new Server(
  {
    name: 'cclsp',
    version: VERSION,
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

const mcpServer = new McpServer(
  {
    name: 'cclsp',
    version: VERSION,
  },
  {
    capabilities: { tools: {} },
  }
);

const allTools = [
  ...navigationTools,
  ...refactoringTools,
  ...diagnosticsTools,
  ...hoverTools,
  ...symbolTools,
  ...serverTools,
];

registerTools(server, allTools, lspClient);

process.on('SIGINT', () => {
  lspClient.dispose();
  process.exit(0);
});

process.on('SIGTERM', () => {
  lspClient.dispose();
  process.exit(0);
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  logger.info('CCLSP Server running on stdio\n');

  // Preload LSP servers for file types found in the project
  try {
    await lspClient.preloadServers();
  } catch (error) {
    logger.error(`Failed to preload LSP servers: ${error}\n`);
  }
}

main().catch((error) => {
  logger.error(`Server error: ${error}\n`);
  lspClient.dispose();
  process.exit(1);
});
