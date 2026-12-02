#!/usr/bin/env node
// Zero-token hook: runs outside the LLM context, never prints to stdout, never fails the tool call.
// The WireBoard server may sit on any port: ~/.wireboard/runtime.json maps each project root to its port.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { if (raw.length < 1_000_000) raw += c; });
process.stdin.on('end', () => {
  let ev;
  try { ev = JSON.parse(raw); } catch { return process.exit(0); }
  const input = ev.tool_input || {};
  const file = input.file_path || input.notebook_path || input.path;
  if (!file) return process.exit(0);
  const cwd = ev.cwd || process.cwd();

  let port = Number(process.env.WIREBOARD_PORT || 4317);
  try {
    const rt = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.wireboard', 'runtime.json'), 'utf8'));
    const hit = Object.entries(rt)
      .filter(([root]) => cwd === root || cwd.startsWith(root + path.sep) || path.resolve(String(file)).startsWith(root + path.sep))
      .sort((a, b) => b[0].length - a[0].length)[0];
    if (hit) port = hit[1].port;
  } catch { /* no runtime file: fall back to the default port */ }

  const body = JSON.stringify({ file, tool: ev.tool_name, cwd });
  const req = http.request(
    { host: '127.0.0.1', port, path: '/api/focus', method: 'POST', timeout: 400,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } },
    (res) => { res.resume(); res.on('end', () => process.exit(0)); }
  );
  req.on('error', () => process.exit(0));
  req.on('timeout', () => { req.destroy(); process.exit(0); });
  req.end(body);
});
setTimeout(() => process.exit(0), 1500).unref();
