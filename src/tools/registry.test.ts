import { describe, expect, test } from 'bun:test';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { LSPClient } from '../lsp-client.js';
import { type ToolDefinition, registerTools } from './registry.js';

type Handler = (request: { params: Record<string, unknown> }) => Promise<unknown>;

class MockServer {
  handlers = new Map<unknown, Handler>();

  setRequestHandler(schema: unknown, handler: Handler): void {
    this.handlers.set(schema, handler);
  }
}

function createMockClient(result: Awaited<ReturnType<LSPClient['restartServers']>>): LSPClient {
  return {
    restartServers: async () => result,
  } as unknown as LSPClient;
}

function createMockClientWithRestart(
  restartServers: () => Promise<Awaited<ReturnType<LSPClient['restartServers']>>>
): LSPClient {
  return { restartServers } as unknown as LSPClient;
}

function createTool(name = 'find_definition', calls: string[] = []): ToolDefinition {
  return {
    name,
    description: 'Test tool',
    inputSchema: { type: 'object' },
    handler: async () => {
      calls.push('handler');
      return { content: [{ type: 'text', text: 'ok' }] };
    },
  };
}

function getCallHandler(server: MockServer): Handler {
  const handler = server.handlers.get(CallToolRequestSchema);
  if (!handler) throw new Error('Call tool handler was not registered');
  return handler;
}

describe('registerTools', () => {
  test('lists registered tools', async () => {
    const server = new MockServer();
    const client = createMockClient({
      success: false,
      restarted: [],
      failed: [],
      message: 'No LSP servers are currently running',
    });

    registerTools(server as never, [createTool()], client);

    const handler = server.handlers.get(ListToolsRequestSchema);
    if (!handler) throw new Error('List tools handler was not registered');

    const result = await handler({ params: {} });
    expect(result).toEqual({
      tools: [
        {
          name: 'find_definition',
          description: 'Test tool',
          inputSchema: { type: 'object' },
        },
      ],
    });
  });

  test('restarts LSP servers before calling a normal tool', async () => {
    const server = new MockServer();
    const calls: string[] = [];
    const client = createMockClientWithRestart(async () => {
      calls.push('restart');
      return {
        success: true,
        restarted: ['typescript-language-server (ts)'],
        failed: [],
        message: 'Successfully restarted 1 LSP server(s)',
      };
    });

    registerTools(server as never, [createTool('find_definition', calls)], client);

    await getCallHandler(server)({ params: { name: 'find_definition', arguments: {} } });

    expect(calls).toEqual(['restart', 'handler']);
  });

  test('does not auto-restart before restart_server tool', async () => {
    const server = new MockServer();
    const calls: string[] = [];
    const client = createMockClientWithRestart(async () => {
      calls.push('restart');
      return {
        success: true,
        restarted: ['typescript-language-server (ts)'],
        failed: [],
        message: 'Successfully restarted 1 LSP server(s)',
      };
    });

    registerTools(server as never, [createTool('restart_server', calls)], client);

    await getCallHandler(server)({ params: { name: 'restart_server', arguments: {} } });

    expect(calls).toEqual(['handler']);
  });

  test('continues when no LSP servers are running', async () => {
    const server = new MockServer();
    const calls: string[] = [];
    const client = createMockClient({
      success: false,
      restarted: [],
      failed: [],
      message: 'No LSP servers are currently running',
    });

    registerTools(server as never, [createTool('find_definition', calls)], client);

    const result = await getCallHandler(server)({
      params: { name: 'find_definition', arguments: {} },
    });

    expect(result).toEqual({ content: [{ type: 'text', text: 'ok' }] });
    expect(calls).toEqual(['handler']);
  });

  test('blocks the tool call when LSP restart fails', async () => {
    const server = new MockServer();
    const calls: string[] = [];
    const client = createMockClient({
      success: false,
      restarted: [],
      failed: ['typescript-language-server (ts): failed'],
      message: 'Failed to restart all 1 server(s)',
    });

    registerTools(server as never, [createTool('find_definition', calls)], client);

    const result = await getCallHandler(server)({
      params: { name: 'find_definition', arguments: {} },
    });

    expect(result).toEqual({
      content: [
        {
          type: 'text',
          text: 'Error: Failed to restart LSP servers before tool call: Failed to restart all 1 server(s)',
        },
      ],
      isError: true,
    });
    expect(calls).toEqual([]);
  });

  test('returns an error for unknown tools', async () => {
    const server = new MockServer();
    const client = createMockClient({
      success: true,
      restarted: [],
      failed: [],
      message: 'Successfully restarted 0 LSP server(s)',
    });

    registerTools(server as never, [createTool()], client);

    const result = await getCallHandler(server)({
      params: { name: 'missing_tool', arguments: {} },
    });

    expect(result).toEqual({
      content: [{ type: 'text', text: 'Error: Unknown tool: missing_tool' }],
      isError: true,
    });
  });
});
