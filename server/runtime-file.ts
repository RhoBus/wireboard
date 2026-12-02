import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const WIREBOARD_DIR = join(homedir(), '.wireboard');
export const RUNTIME_FILE = join(WIREBOARD_DIR, 'runtime.json');

export interface RuntimeEntry { port: number; pid: number; root: string; updatedAt: number }
export interface Health { app: 'wireboard'; ok: boolean; version: string; root: string; pid: number; port: number; nodes: number; clients: number }

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };

export function readRuntime(): Record<string, RuntimeEntry> {
  try { return JSON.parse(readFileSync(RUNTIME_FILE, 'utf8')); } catch { return {}; }
}

function save(data: Record<string, RuntimeEntry>) {
  mkdirSync(WIREBOARD_DIR, { recursive: true });
  const tmp = `${RUNTIME_FILE}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2));
  renameSync(tmp, RUNTIME_FILE);
}

/** One entry per project root, so hooks from different projects each find their own port. Dead PIDs are pruned. */
export function writeEntry(e: Omit<RuntimeEntry, 'updatedAt'>) {
  const data = Object.fromEntries(Object.entries(readRuntime()).filter(([, v]) => alive(v.pid)));
  data[e.root] = { ...e, updatedAt: Date.now() };
  try { save(data); } catch (err) { console.error('[wireboard] could not write runtime.json:', (err as Error).message); }
}

export function removeEntry(root: string, pid: number) {
  const data = readRuntime();
  if (data[root]?.pid === pid) { delete data[root]; try { save(data); } catch { /* ignore */ } }
}

export async function probe(port: number, timeoutMs = 600): Promise<Health | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(timeoutMs) });
    const j = (await r.json()) as Health;
    return j?.app === 'wireboard' && j.ok ? j : null;
  } catch { return null; }
}
