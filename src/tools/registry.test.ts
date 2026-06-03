import { describe, expect, test } from 'bun:test';
import type { LSPClient } from '../lsp-client.js';
import { type ToolDefinition, registerTools } from './registry.js';

type Handler = (args: Record<string, unknown>) => Promise<unknown>;

type RegisteredTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: Handler;
};

type ToolConfig = {
  description?: string;
  inputSchema?: Record<string, unknown>;
};

class MockServer {
  tools = new Map<string, RegisteredTool>();

  registerTool(
    name: string,
    config: ToolConfig,
    handler: Handler
  ): void {
    this.tools.set(name, {
      name,
      description: config.description ?? '',
      inputSchema: config.inputSchema ?? {},
      handler,
    });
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

function getToolHandler(server: MockServer, name: string): Handler {
  const tool = server.tools.get(name);
  if (!tool) throw new Error(`${name} tool was not registered`);
  return tool.handler;
}

describe('registerTools', () => {
  test('registers tools', async () => {
    const server = new MockServer();
    const client = createMockClient({
      success: false,
      restarted: [],
      failed: [],
      message: 'No LSP servers are currently running',
    });

    registerTools(server as never, [createTool()], client);

    expect(server.tools.get('find_definition')).toMatchObject({
      name: 'find_definition',
      description: 'Test tool',
      inputSchema: { type: 'object' },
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

    await getToolHandler(server, 'find_definition')({});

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

    await getToolHandler(server, 'restart_server')({});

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

    const result = await getToolHandler(server, 'find_definition')({});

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

    const result = await getToolHandler(server, 'find_definition')({});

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

  test('passes arguments to the tool handler', async () => {
    const server = new MockServer();
    const client = createMockClient({
      success: false,
      restarted: [],
      failed: [],
      message: 'No LSP servers are currently running',
    });
    let receivedArgs: Record<string, unknown> | undefined;
    const tool: ToolDefinition = {
      name: 'find_definition',
      description: 'Test tool',
      inputSchema: { type: 'object' },
      handler: async (args) => {
        receivedArgs = args;
        return { content: [{ type: 'text', text: 'ok' }] };
      },
    };

    registerTools(server as never, [tool], client);

    const result = await getToolHandler(server, 'find_definition')({ line: 10 });

    expect(result).toEqual({ content: [{ type: 'text', text: 'ok' }] });
    expect(receivedArgs).toEqual({ line: 10 });
  });
});
