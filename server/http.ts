import express from 'express';
import http from 'node:http';
import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { openInIde } from './ide-bridge';
import type { ExplanationFlow, FocusMode } from './schema';
import type { Hub } from './hub';
import type { ProjectIndex } from './project';
import type { SessionService } from './sessions';

const here = dirname(fileURLToPath(import.meta.url));
const LOCAL = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const hostOf = (v?: string) => { try { return new URL(v!.includes('://') ? v! : `http://${v}`).hostname; } catch { return ''; } };

export interface HttpContext {
  project: ProjectIndex; hub: Hub; sessions: SessionService; version: string;
  open: (focus?: string) => string;
  port: () => number;
}

/** Highlights the nodes of `file` on every connected canvas. The file is parsed on demand (lazy index). */
export async function emitFocus(ctx: Pick<HttpContext, 'project' | 'hub'>, file: string, mode: FocusMode, cwd?: string) {
  const abs = ctx.project.resolveInside(file, cwd) ?? ctx.project.resolveInside(file);
  if (!abs) return 0;
  const rel = ctx.project.toRel(abs);
  if (!ctx.project.has(rel)) return 0;
  await ctx.project.parseMany([rel]);
  const nodeIds = ctx.project.unitIds([rel]);
  if (nodeIds.length) ctx.hub.broadcast({ type: 'focus', file: rel, nodeIds, mode, ts: Date.now() });
  return nodeIds.length;
}

/** Resolves with the server, or null when the port is taken (caller picks another one). */
export function startHttp(port: number, ctx: HttpContext): Promise<http.Server | null> {
  const { project, hub, sessions } = ctx;
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // DNS-rebinding / CSRF guard: only loopback hosts and loopback origins may talk to us.
  app.use((req, res, next) => {
    if (!LOCAL.has(hostOf(req.headers.host)) || (req.headers.origin && !LOCAL.has(hostOf(req.headers.origin)))) {
      res.status(403).json({ error: 'forbidden' });
      return;
    }
    next();
  });
  // State-changing session endpoints additionally need a custom header (forces a CORS preflight we never grant).
  const needsHeader: express.RequestHandler = (req, res, next) => {
    if (req.headers['x-wireboard'] !== '1') { res.status(403).json({ error: 'missing x-wireboard header' }); return; }
    next();
  };

  app.get('/api/health', (_q, r) => r.json({
    app: 'wireboard', ok: true, version: ctx.version, root: project.root, pid: process.pid,
    port: ctx.port(), nodes: project.graph.nodes.length, clients: hub.clientCount, index: project.status(),
  }));
  app.get('/api/graph', (_q, r) => r.json(project.publicGraph()));
  app.get('/api/status', (_q, r) => r.json(project.status()));
  app.get('/api/recent', async (_q, r) => r.json(await project.recents()));
  app.get('/api/search', async (q, r) => r.json(await project.search(String(q.query.q ?? '').slice(0, 80))));
  app.get('/api/methods', (q, r) => r.json(project.methodsOf(String(q.query.id ?? ''))));
  // Parses the files (and their ego neighborhood) on demand and answers with the unit ids found in them.
  app.post('/api/expand', async (req, res) => {
    const { files, up, down, name } = req.body ?? {};
    if (!Array.isArray(files) || files.some((f) => typeof f !== 'string') || files.length > 50) { res.status(400).json({ error: 'files required' }); return; }
    const clamp = (n: unknown) => Math.max(0, Math.min(6, Number(n) || 0));
    res.json({ ids: await project.ensureEgo(files, clamp(up), clamp(down), typeof name === 'string' ? name : undefined) });
  });
  app.post('/api/rescan', async (_q, r) => { await project.rescan(); r.json({ ok: true, files: project.idx.paths.size }); });

  // Zero-token live focus. Called by hooks/scripts/notify-hook.js and by the UI.
  app.post('/api/focus', async (req, res) => {
    const { file, tool, cwd, mode } = req.body ?? {};
    if (typeof file !== 'string') { res.status(400).json({ error: 'file required' }); return; }
    const m: FocusMode = mode ?? (tool === 'Read' ? 'read' : tool ? 'edit' : 'user');
    res.json({ ok: true, matched: await emitFocus(ctx, file, m, typeof cwd === 'string' ? cwd : undefined) });
  });

  // Used by MCP proxy instances to reach the instance that owns the port.
  app.post('/api/toast', (req, res) => { hub.toast(String(req.body?.message ?? ''), req.body?.level); res.json({ ok: true }); });
  app.post('/api/open', (req, res) => res.json({ ok: true, text: ctx.open(typeof req.body?.focus === 'string' ? req.body.focus : undefined) }));
  app.post('/api/flow', (req, res) => {
    const f = req.body as ExplanationFlow;
    if (!f || typeof f.title !== 'string' || !Array.isArray(f.nodes) || !Array.isArray(f.edges) || typeof f.id !== 'string') { res.status(400).json({ error: 'invalid flow' }); return; }
    hub.flow(f);
    res.json({ ok: true });
  });

  app.post('/api/open-file', async (req, res) => {
    const abs = typeof req.body?.file === 'string' ? project.resolveInside(req.body.file) : null;
    if (!abs || !existsSync(abs) || !statSync(abs).isFile()) { res.status(400).json({ error: 'File not found inside the project.' }); return; }
    try { res.json({ ok: true, ...(await openInIde(abs, Math.max(1, Number(req.body.line) || 1))) }); }
    catch (e) { res.status(501).json({ error: (e as Error).message }); }
  });

  // ---- Claude sessions ----
  const sessionsOn = process.env.WIREBOARD_SESSIONS !== '0';
  app.use('/api/sessions', (_q, r, n) => (sessionsOn ? n() : void r.status(404).json({ error: 'Sessions are disabled (WIREBOARD_SESSIONS=0).' })));
  app.get('/api/sessions', async (_q, r) => r.json(await sessions.list()));
  app.get('/api/sessions/:id', async (q, r) => { try { r.json(await sessions.history(q.params.id)); } catch (e) { r.status(400).json({ error: (e as Error).message }); } });
  app.post('/api/sessions/run', needsHeader, (req, res) => {
    const { runId, prompt, sessionId, permission } = req.body ?? {};
    if (typeof runId !== 'string' || typeof prompt !== 'string') { res.status(400).json({ error: 'runId and prompt required' }); return; }
    try { sessions.run({ runId, prompt, sessionId: typeof sessionId === 'string' ? sessionId : undefined, permission: permission === 'acceptEdits' ? 'acceptEdits' : 'default' }); res.json({ ok: true }); }
    catch (e) { res.status(400).json({ error: (e as Error).message }); }
  });
  app.post('/api/sessions/stop', needsHeader, (req, res) => res.json({ ok: sessions.stop(String(req.body?.runId ?? '')) }));

  const webDir = [join(here, 'web'), join(here, '..', 'dist', 'web'), join(here, '..', '..', 'dist', 'web')].find((d) => existsSync(join(d, 'index.html')));
  if (webDir) {
    app.use(express.static(webDir));
    app.get('*', (_q, r) => r.sendFile(join(webDir, 'index.html')));
  } else {
    app.get('/', (_q, r) => r.type('text/plain').send('Web UI not built. Run "npm run build" (or "npm run dev" and open http://localhost:5173).'));
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server, path: '/ws',
    verifyClient: ({ origin, req }: { origin: string; req: http.IncomingMessage }) =>
      LOCAL.has(hostOf(req.headers.host)) && (!origin || LOCAL.has(hostOf(origin))),
  });
  wss.on('error', () => { /* ws re-emits server errors (e.g. EADDRINUSE); startHttp reports them */ });
  hub.attach(wss);

  return new Promise((resolve) => {
    server.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code !== 'EADDRINUSE') console.error(`[wireboard] HTTP error on :${port}: ${err.message}`);
      wss.close();
      resolve(null);
    });
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
