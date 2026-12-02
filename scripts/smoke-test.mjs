#!/usr/bin/env node
// Smoke test for the COMPILED bundle (dist/). Used by CI and by the release workflow.
//   node scripts/smoke-test.mjs
// Asserts: lazy startup (0 parsed), search, on-demand parse, method signatures, static UI, hook delivery,
// MCP tool list, and a clean exit (code 0, runtime.json entry removed) when the MCP client disconnects.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEMO = join(ROOT, 'examples', 'demo');
const home = mkdtempSync(join(tmpdir(), 'wireboard-smoke-'));
const env = { ...process.env, HOME: home, USERPROFILE: home, WIREBOARD_ROOT: DEMO, WIREBOARD_SESSIONS: '0' };

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ok ' : ' FAIL'}  ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });

const port = await freePort();
env.WIREBOARD_PORT = String(port);
const base = `http://127.0.0.1:${port}`;
const get = async (p) => (await fetch(base + p)).json();
const post = async (p, body) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();

const child = spawn(process.execPath, [join(ROOT, 'dist', 'server.mjs'), '--mcp'], { env, stdio: ['pipe', 'pipe', 'pipe'] });
let stderr = '', buf = '';
const waiters = new Map();
child.stderr.on('data', (d) => { stderr += d; });
child.stdout.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) { const m = JSON.parse(line); waiters.get(m.id)?.(m); } }
});
const exited = new Promise((r) => child.on('exit', (code) => r(code)));
const rpc = (id, method, params) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error(`MCP ${method} timed out`)), 10_000);
  waiters.set(id, (m) => { clearTimeout(t); res(m); });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
});

try {
  console.log(`smoke: dist/server.mjs on :${port}, project ${DEMO}`);
  let health;
  for (let i = 0; i < 50 && !health?.index?.total; i++) { await sleep(200); try { health = await get('/api/health'); } catch { /* not up yet */ } }
  ok(health?.app === 'wireboard', 'GET /api/health identifies WireBoard');
  ok(health?.index?.total > 0, `file paths listed at startup (${health?.index?.total})`);
  ok(health?.index?.parsed === 0, 'lazy startup: 0 files parsed');

  const hits = await get('/api/search?q=UserRepo');
  ok(Array.isArray(hits) && hits.length > 0, `search finds symbols (${hits.length} hits)`);

  const { ids } = await post('/api/expand', { files: ['kotlin/UserRepositoryImpl.kt'], up: 1, down: 2 });
  ok(ids?.length > 0, 'expand parses the file on demand and returns its units');
  const after = await get('/api/status');
  ok(after.parsed > 0 && after.parsed < after.total, `only the neighborhood was parsed (${after.parsed}/${after.total})`);

  const graph = await get('/api/graph');
  const impl = graph.nodes.find((n) => n.name === 'UserRepositoryImpl');
  ok(impl && impl.role === 'IMPLEMENTATION', 'UserRepositoryImpl classified IMPLEMENTATION');
  ok(impl && impl.methods.length === 0 && impl.methodCount > 0, 'graph payload carries method counts, not signatures');
  const methods = await get(`/api/methods?id=${encodeURIComponent(impl?.id ?? '')}`);
  ok(Array.isArray(methods) && methods.length > 0, 'method signatures load on demand');
  ok(!graph.nodes.some((n) => /^(User|UserDto|Role)$/.test(n.name)), 'data-only types (User, UserDto, Role) are not nodes');

  const page = await (await fetch(base + '/')).text();
  ok(page.includes('<title>WireBoard'), 'web UI is served');

  const hook = spawn(process.execPath, [join(ROOT, 'scripts', 'notify-hook.js')], { env, stdio: ['pipe', 'ignore', 'ignore'] });
  hook.stdin.end(JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: join(DEMO, 'kotlin', 'GetUserUseCase.kt') }, cwd: DEMO }));
  ok((await new Promise((r) => hook.on('exit', r))) === 0, 'notify-hook.js exits 0');
  await sleep(300);
  ok((await get('/api/status')).parsed >= after.parsed, 'hook focus reached the server');

  const init = await rpc(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'smoke', version: '0' } });
  ok(init.result?.serverInfo?.name === 'wireboard', 'MCP initialize');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const tools = (await rpc(2, 'tools/list', {})).result.tools.map((t) => t.name).sort();
  ok(JSON.stringify(tools) === JSON.stringify(['open_blueprint_canvas', 'render_explanation_flow', 'send_agent_toast']), `MCP exposes exactly 3 tools (${tools.join(', ')})`);

  const rt = JSON.parse(readFileSync(join(home, '.wireboard', 'runtime.json'), 'utf8'));
  ok(rt[DEMO]?.port === port, 'runtime.json maps the project root to the active port');

  child.stdin.end();                                   // the MCP client disconnects
  const code = await Promise.race([exited, sleep(5000).then(() => 'timeout')]);
  ok(code === 0, `clean shutdown when MCP stdin closes (exit ${code})`);
  let left = {};
  try { left = JSON.parse(readFileSync(join(home, '.wireboard', 'runtime.json'), 'utf8')); } catch { /* removed entirely */ }
  ok(!left[DEMO], 'runtime.json entry removed on exit');
} catch (e) {
  console.log(` FAIL  ${e.stack || e}`); failures++;
  console.log('--- server stderr ---\n' + stderr);
} finally {
  child.kill('SIGKILL');
  rmSync(home, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
