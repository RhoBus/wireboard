import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { ExplanationFlow, ToastLevel } from './schema';

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });

/** The MCP tools talk to a backend: the local instance, or a remote one when we run as a proxy. */
export interface Backend {
  open(focus?: string): Promise<string>;
  flow(flow: ExplanationFlow): Promise<string>;
  toast(message: string, level?: ToastLevel): Promise<void>;
}

export function remoteBackend(port: number): Backend {
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`WireBoard instance on :${port} answered ${r.status}`);
    return r.json() as Promise<any>;
  };
  return {
    open: async (focus) => (await post('/api/open', { focus })).text,
    flow: async (flow) => { await post('/api/flow', flow); return `Rendered "${flow.title}" (via instance on :${port}).`; },
    toast: async (message, level) => { await post('/api/toast', { message, level }); },
  };
}

/** Exactly three tools, with terse descriptions, to keep the context footprint minimal. */
export async function startMcp(backend: Backend, onClose: () => void) {
  const server = new McpServer({ name: 'wireboard', version: '0.3.1' });

  server.registerTool('open_blueprint_canvas', {
    description: 'Open the WireBoard canvas in the browser. Optional focus = class name to center.',
    inputSchema: { focus: z.string().optional() },
  }, async ({ focus }) => text(await backend.open(focus)));

  server.registerTool('render_explanation_flow', {
    description: 'Draw an explanatory flow over the canvas. Edge from/to = flow node id or an existing class name.',
    inputSchema: {
      title: z.string().max(80),
      nodes: z.array(z.object({
        id: z.string(), label: z.string().max(60),
        kind: z.enum(['EXTERNAL_SERVICE', 'WEBHOOK', 'SERVICE']).default('EXTERNAL_SERVICE'),
        description: z.string().max(200).optional(),
      })).max(30),
      edges: z.array(z.object({
        from: z.string(), to: z.string(), label: z.string().max(40).optional(),
        kind: z.enum(['calls', 'uses', 'provides', 'injects']).optional(),
      })).max(60),
    },
  }, async ({ title, nodes, edges }) => text(await backend.flow({ id: randomUUID(), title, nodes, edges })));

  server.registerTool('send_agent_toast', {
    description: 'Show a short toast (max ~120 chars) in the canvas corner.',
    inputSchema: { message: z.string().max(240), level: z.enum(['info', 'success', 'warning', 'error']).optional() },
  }, async ({ message, level }) => { await backend.toast(message, level); return text('ok'); });

  const transport = new StdioServerTransport();
  transport.onclose = onClose;
  await server.connect(transport);
}
