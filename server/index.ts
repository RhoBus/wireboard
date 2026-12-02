import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { Hub } from './hub';
import { emitFocus, startHttp, type HttpContext } from './http';
import { openBrowser } from './ide-bridge';
import { remoteBackend, startMcp, type Backend } from './mcp';
import { ProjectIndex } from './project';
import { probe, readRuntime, removeEntry, writeEntry } from './runtime-file';
import { SessionService } from './sessions';

const VERSION = '0.3.0';
// IMPORTANT: in --mcp mode stdout belongs to the protocol. Log to stderr only.
const log = (...a: unknown[]) => console.error('[wireboard]', ...a);

const args = process.argv.slice(2);
const mcpMode = args.includes('--mcp');
const preferred = Number(process.env.WIREBOARD_PORT ?? 4317);
const root = resolve(process.env.WIREBOARD_ROOT ?? process.env.CLAUDE_PROJECT_DIR ?? args.find((a) => !a.startsWith('--')) ?? process.cwd());

let server: http.Server | null = null;
let closing = false;
let cleanup: () => void = () => {};

/** Closes WebSockets, the HTTP server and children, then exits so a reconnecting /mcp never finds a zombie. */
function gracefulShutdown(reason: string) {
  if (closing) return;
  closing = true;
  log(`shutting down (${reason})`);
  setTimeout(() => process.exit(0), 2000).unref();
  try { cleanup(); } catch (e) { log('cleanup error:', (e as Error).message); }
  if (server) {
    server.closeAllConnections?.();
    server.close(() => process.exit(0));
  } else process.exit(0);
}
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
if (mcpMode) {
  // The MCP client owns our lifetime: when its pipe closes, we go away.
  process.stdin.on('close', () => gracefulShutdown('stdin close'));
  process.stdin.on('end', () => gracefulShutdown('stdin end'));
}

/** A healthy WireBoard already serving this very project (port from runtime.json first, then the default). */
async function findInstanceForRoot(): Promise<number | null> {
  const ports = [...new Set([readRuntime()[root]?.port, preferred].filter((p): p is number => !!p))];
  for (const port of ports) { const h = await probe(port); if (h && h.root === root) return port; }
  return null;
}

async function main() {
  const existing = await findInstanceForRoot();
  if (existing) {
    log(`healthy instance for this project on :${existing}`);
    if (mcpMode) {
      log('proxy mode: forwarding MCP calls to it');
      await startMcp(remoteBackend(existing), () => gracefulShutdown('mcp transport closed'));
    } else {
      log(`already running at http://127.0.0.1:${existing}`);
      if (args.includes('--open')) openBrowser(`http://127.0.0.1:${existing}`);
      process.exit(0);
    }
    return;
  }

  const project = new ProjectIndex(root);
  const hub = new Hub();
  hub.getGraph = () => project.graph;
  hub.getStatus = () => project.status();
  project.on('graph', (graph) => hub.broadcast({ type: 'graph', graph }));
  project.on('status', (status) => hub.broadcast({ type: 'index', status }));

  let port = preferred;
  const ctx: HttpContext = {
    project, hub, version: VERSION, port: () => port,
    sessions: null as unknown as SessionService,
    open: (focus) => {
      const url = `http://127.0.0.1:${port}`;
      const target = focus ? `${url}/?focus=${encodeURIComponent(focus)}` : url;
      if (hub.clientCount === 0) openBrowser(target);
      else if (focus) hub.broadcast({ type: 'focus', file: '', nodeIds: project.graph.nodes.filter((n) => n.name === focus).map((n) => n.id), mode: 'user', ts: Date.now() });
      return `${target} (${project.idx.paths.size} files, ${project.parsed.size} parsed)`;
    },
  };
  ctx.sessions = new SessionService(root, hub, (file, mode) => emitFocus(ctx, file, mode));

  // Preferred port busy (healthy instance of another project, a dead process, or something else)? Walk upward.
  for (const candidate of [preferred, ...Array.from({ length: 20 }, (_, i) => preferred + 1 + i), 0]) {
    server = await startHttp(candidate, ctx);
    if (server) { port = (server.address() as AddressInfo).port; break; }
    if (candidate === preferred) log(`port ${preferred} is busy, looking for a free one…`);
  }
  if (!server) throw new Error('Could not open any port');
  writeEntry({ port, pid: process.pid, root });
  log(`http://127.0.0.1:${port}  (project: ${root})`);

  let watcher: { close(): Promise<void> } | undefined;
  cleanup = () => {
    ctx.sessions.shutdown();
    void watcher?.close();
    hub.closeAll();
    removeEntry(root, process.pid);
  };

  // Lazy: list file paths only (nothing is read or parsed until a file is searched, focused or expanded).
  project.listPaths()
    .then(() => { log(`listed ${project.idx.paths.size} files (0 parsed, lazy)`); watcher = project.watch(); ctx.sessions.startTail(); })
    .catch((e) => log('listing failed:', e));

  if (mcpMode) {
    const local: Backend = {
      open: async (f) => ctx.open(f),
      flow: async (flow) => { hub.flow(flow); return `Rendered "${flow.title}": ${flow.nodes.length} nodes, ${flow.edges.length} edges.`; },
      toast: async (m, l) => { hub.toast(m, l); },
    };
    await startMcp(local, () => gracefulShutdown('mcp transport closed'));
  } else if (args.includes('--open')) openBrowser(`http://127.0.0.1:${port}`);
}

main().catch((e) => { console.error('[wireboard] fatal:', e); process.exit(1); });
