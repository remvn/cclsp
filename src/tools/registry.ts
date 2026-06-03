import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AnySchema, ZodRawShapeCompat } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { logger } from '../logger.js';
import type { LSPClient } from '../lsp-client.js';

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>, client: LSPClient) => Promise<ToolResult>;
}

export type ToolResult = {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
};

export function registerTools(server: McpServer, tools: ToolDefinition[], client: LSPClient): void {
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.inputSchema as ZodRawShapeCompat | AnySchema,
      },
      async (args: Record<string, unknown>) => {
        try {
          if (tool.name !== 'restart_server') {
            const restartStartTime = performance.now();
            const restartResult = await client.restartServers();
            const restartDurationMs = Math.round(performance.now() - restartStartTime);
            if (!restartResult.success && restartResult.failed.length > 0) {
              throw new Error(
                `Failed to restart LSP servers before tool call: ${restartResult.message}`
              );
            }
            logger.info(`LSP servers restarted in ${restartDurationMs}ms.`);
          }

          return await tool.handler(args as Record<string, unknown>, client);
        } catch (error) {
          return {
            content: [
              {
                type: 'text' as const,
                text: `Error: ${error instanceof Error ? error.message : String(error)}`,
              },
            ],
            isError: true,
          };
        }
      }
    );
  }
}
