import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, relative, isAbsolute, sep } from 'node:path';
import type { FocusMode, SessionEvent, SessionInfo } from './schema';
import type { Hub } from './hub';

const PROJECTS = join(homedir(), '.claude', 'projects');
export const encodeCwd = (p: string) => p.replace(/[^a-zA-Z0-9]/g, '-');
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDIT = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const NOISE = /^(<command-|<local-command|<system-reminder|Caveat:)/;
const ACTIVE_MS = 90_000;

export interface RunOptions { runId: string; prompt: string; sessionId?: string; permission?: 'default' | 'acceptEdits' }

/** Shared by JSONL transcripts (~/.claude/projects) and `--output-format stream-json`: both use the same record shape. */
export function toEvents(rec: any, rel: (f: string) => string): SessionEvent[] {
  const out: SessionEvent[] = [];
  if (!rec || rec.isSidechain) return out;
  const content = rec.message?.content;
  if (rec.type === 'user') {
    const texts = typeof content === 'string' ? [content] : Array.isArray(content) ? content.filter((b: any) => b?.type === 'text').map((b: any) => b.text) : [];
    for (const t of texts) { const c = String(t ?? '').trim(); if (c && !NOISE.test(c)) out.push({ kind: 'user', text: c.slice(0, 4000) }); }
  } else if (rec.type === 'assistant' && Array.isArray(content)) {
    for (const b of content) {
      if (b?.type === 'text' && b.text?.trim()) out.push({ kind: 'text', text: String(b.text).slice(0, 8000) });
      else if (b?.type === 'tool_use') {
        const name = String(b.name ?? 'tool'), input = b.input ?? {};
        const mode = name === 'Read' ? 'read' : EDIT.has(name) ? 'edit' : 'other';
        const file = mode !== 'other' ? input.file_path ?? input.notebook_path : undefined;
        const detail = mode !== 'other' ? undefined : String(input.command ?? input.pattern ?? input.description ?? input.url ?? '').slice(0, 80) || undefined;
        out.push({ kind: 'tool', name, mode, file: typeof file === 'string' ? rel(file) : undefined, detail });
      }
    }
  }
  return out;
}

export class SessionService {
  private runs = new Map<string, ChildProcess>();
  private offsets = new Map<string, number>();
  private rest = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;
  private tailReady = false;

  constructor(
    private root: string, private hub: Hub,
    private onFile: (file: string, mode: FocusMode) => void,
  ) {}

  private rel = (f: string) => {
    if (!isAbsolute(f)) return f;
    const r = relative(this.root, f);
    return r.startsWith('..') ? f : r.split(sep).join('/');
  };

  private dirs(): string[] {
    const c = new Set([encodeCwd(this.root)]);
    try { c.add(encodeCwd(realpathSync(this.root))); } catch { /* ignore */ }
    return [...c].map((d) => join(PROJECTS, d)).filter(existsSync);
  }

  async list(): Promise<SessionInfo[]> {
    const rows: SessionInfo[] = [];
    for (const dir of this.dirs()) {
      for (const f of await readdir(dir).catch(() => [])) {
        if (!f.endsWith('.jsonl') || !ID.test(f.slice(0, -6))) continue;
        const st = await stat(join(dir, f)).catch(() => null);
        if (st) rows.push({ id: f.slice(0, -6), title: '', mtime: st.mtimeMs, active: Date.now() - st.mtimeMs < ACTIVE_MS });
      }
    }
    rows.sort((a, b) => b.mtime - a.mtime);
    const top = rows.slice(0, 15);
    await Promise.all(top.map(async (r) => {
      const head = await this.readRange(r.id, 0, 96 * 1024);
      for (const line of head.split('\n')) {
        try { const ev = toEvents(JSON.parse(line), this.rel).find((e) => e.kind === 'user'); if (ev && ev.kind === 'user') { r.title = ev.text.replace(/\s+/g, ' ').slice(0, 80); break; } } catch { /* partial line */ }
      }
      r.title ||= 'Untitled session';
    }));
    return top;
  }

  private file(id: string) { return this.dirs().map((d) => join(d, `${id}.jsonl`)).find(existsSync); }

  private async readRange(id: string, start: number, len: number): Promise<string> {
    const f = this.file(id);
    if (!f) return '';
    const fh = await open(f, 'r');
    try { const buf = Buffer.alloc(len); const { bytesRead } = await fh.read(buf, 0, len, start); return buf.subarray(0, bytesRead).toString('utf8'); }
    finally { await fh.close(); }
  }

  async history(id: string): Promise<SessionEvent[]> {
    if (!ID.test(id)) throw new Error('Invalid session id');
    const f = this.file(id);
    if (!f) return [];
    const size = (await stat(f)).size, CAP = 1_500_000;
    const text = await this.readRange(id, Math.max(0, size - CAP), CAP);
    const lines = text.split('\n');
    if (size > CAP) lines.shift(); // first line is probably cut
    const out: SessionEvent[] = [];
    for (const l of lines) { try { out.push(...toEvents(JSON.parse(l), this.rel)); } catch { /* skip */ } }
    return out.slice(-150);
  }

  // ---------- run: claude -p --resume <id> --output-format stream-json ----------
  run(o: RunOptions) {
    if (o.sessionId && !ID.test(o.sessionId)) throw new Error('Invalid session id');
    if (!o.prompt.trim() || o.prompt.length > 20_000) throw new Error('Prompt must be 1-20000 characters');
    if (this.runs.has(o.runId)) throw new Error('Run already exists');
    const args = ['-p', '--output-format', 'stream-json', '--verbose'];
    if (o.sessionId) args.push('--resume', o.sessionId);
    if (o.permission === 'acceptEdits') args.push('--permission-mode', 'acceptEdits');

    const win = process.platform === 'win32';
    // The prompt goes through stdin (never argv/shell), so quoting and length limits cannot bite.
    const child = spawn(process.env.WIREBOARD_CLAUDE_BIN || 'claude', args, { cwd: this.root, stdio: ['pipe', 'pipe', 'pipe'], shell: win });
    this.runs.set(o.runId, child);
    let sessionId = o.sessionId, buf = '', err = '', gotResult = false;
    const emit = (event: SessionEvent) => this.hub.broadcast({ type: 'session', source: 'run', runId: o.runId, sessionId, event });

    const handle = (line: string) => {
      let rec: any;
      try { rec = JSON.parse(line); } catch { return; }
      if (rec.session_id) sessionId = rec.session_id;
      if (rec.type === 'system' && rec.subtype === 'init') return emit({ kind: 'init' });
      if (rec.type === 'result') {
        gotResult = true;
        return emit({ kind: 'result', text: String(rec.result ?? ''), isError: !!rec.is_error, costUsd: rec.total_cost_usd });
      }
      for (const ev of toEvents(rec, this.rel)) {
        if (ev.kind === 'user') continue; // we echo the prompt locally
        if (ev.kind === 'tool' && ev.file && ev.mode !== 'other') this.onFile(ev.file, ev.mode === 'edit' ? 'edit' : 'read');
        emit(ev);
      }
    };
    child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) handle(l); } });
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    child.on('error', (e: NodeJS.ErrnoException) => {
      emit({ kind: 'error', message: e.code === 'ENOENT' ? 'Claude CLI not found. Install it or set WIREBOARD_CLAUDE_BIN.' : e.message });
      this.runs.delete(o.runId); emit({ kind: 'done' });
    });
    child.on('close', (code) => {
      if (buf.trim()) handle(buf.trim());
      if (code && !gotResult) emit({ kind: 'error', message: err.trim() || `claude exited with code ${code}` });
      if (this.runs.delete(o.runId)) emit({ kind: 'done' });
    });
    child.stdin.on('error', () => { /* process died early */ });
    child.stdin.end(o.prompt);
  }

  stop(runId: string) { const c = this.runs.get(runId); if (c) c.kill('SIGTERM'); return !!c; }

  // ---------- tail: see activity from sessions running in a terminal ----------
  startTail() {
    if (this.timer) return;
    void this.poll().then(() => { this.tailReady = true; });
    this.timer = setInterval(() => void this.poll(), 800);
    this.timer.unref();
  }

  private async poll() {
    if (this.runs.size || (this.tailReady && !this.hub.clientCount)) return;
    for (const dir of this.dirs()) {
      for (const f of await readdir(dir).catch(() => [])) {
        if (!f.endsWith('.jsonl')) continue;
        const path = join(dir, f);
        const size = (await stat(path).catch(() => null))?.size;
        if (size === undefined) continue;
        const prev = this.offsets.get(path);
        if (prev === undefined) { this.offsets.set(path, this.tailReady ? 0 : size); if (!this.tailReady) continue; }
        const from = this.offsets.get(path)!;
        if (size < from) { this.offsets.set(path, size); continue; }
        if (size === from) continue;
        const fh = await open(path, 'r');
        let chunk = '';
        try { const b = Buffer.alloc(Math.min(size - from, 2_000_000)); const { bytesRead } = await fh.read(b, 0, b.length, from); chunk = b.subarray(0, bytesRead).toString('utf8'); this.offsets.set(path, from + bytesRead); }
        finally { await fh.close(); }
        const text = (this.rest.get(path) ?? '') + chunk;
        const lines = text.split('\n');
        this.rest.set(path, lines.pop() ?? '');
        const sessionId = basename(f, '.jsonl');
        for (const l of lines) {
          try {
            for (const ev of toEvents(JSON.parse(l), this.rel)) {
              if (ev.kind === 'tool' && ev.file && ev.mode !== 'other') this.onFile(ev.file, ev.mode === 'edit' ? 'edit' : 'read');
              this.hub.broadcast({ type: 'session', source: 'terminal', sessionId, event: ev });
            }
          } catch { /* skip */ }
        }
      }
    }
  }

  shutdown() {
    if (this.timer) clearInterval(this.timer);
    for (const c of this.runs.values()) c.kill('SIGTERM');
    this.runs.clear();
  }
}
