import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

// Text-level scan (no AST): declaration names and capitalized identifiers per file.
const DEF = /(?:^|[\s;{}(])(?:class|interface|struct|trait|enum|protocol|object|record|actor|type|impl|defmodule|module)\s+([A-Z]\w*)|\b(?:fun|fn|func|function|def)\s+([A-Z]\w*)\s*[(<]|\b(?:const|let|var|val)\s+([A-Z]\w*)\s*[:=]/g;
const MAX_BYTES = 512 * 1024;
const COMMON = 300;

interface Entry { defs: string[]; refs: string[] }

/** Built lazily, the first time someone searches or focuses a file. Reads text, never builds an AST. */
export class SymbolIndex {
  defs = new Map<string, Set<string>>();
  refs = new Map<string, Set<string>>();
  private per = new Map<string, Entry>();
  state: 'idle' | 'building' | 'ready' = 'idle';
  private job: Promise<void> | null = null;

  private scan(text: string): Entry {
    const defs = new Set<string>();
    for (const m of text.matchAll(DEF)) defs.add(m[1] ?? m[2] ?? m[3]);
    const refs = new Set((text.match(/\b[A-Z][A-Za-z0-9_]{2,}\b/g) ?? []).slice(0, 4000));
    return { defs: [...defs], refs: [...refs] };
  }
  private put(file: string, e: Entry) {
    this.drop(file);
    this.per.set(file, e);
    for (const n of e.defs) (this.defs.get(n) ?? this.defs.set(n, new Set()).get(n)!).add(file);
    for (const n of e.refs) (this.refs.get(n) ?? this.refs.set(n, new Set()).get(n)!).add(file);
  }
  private drop(file: string) {
    const e = this.per.get(file);
    if (!e) return;
    for (const n of e.defs) { const s = this.defs.get(n); s?.delete(file); if (s && !s.size) this.defs.delete(n); }
    for (const n of e.refs) { const s = this.refs.get(n); s?.delete(file); if (s && !s.size) this.refs.delete(n); }
    this.per.delete(file);
  }

  build(root: string, files: string[], onTick?: () => void): Promise<void> {
    if (this.state === 'ready') return Promise.resolve();
    if (this.job) return this.job;
    this.state = 'building'; onTick?.();
    this.job = (async () => {
      for (let i = 0; i < files.length; i += 64) {
        await Promise.all(files.slice(i, i + 64).map(async (f) => {
          try {
            const p = join(root, f);
            if ((await stat(p)).size > MAX_BYTES) return;
            this.put(f, this.scan(await readFile(p, 'utf8')));
          } catch { /* unreadable */ }
        }));
        await new Promise((r) => setImmediate(r));    // keep the event loop (MCP, WebSocket) responsive
      }
      this.state = 'ready'; this.job = null; onTick?.();
    })();
    return this.job;
  }

  async update(root: string, file: string) {
    if (this.state !== 'ready') return;
    try { this.put(file, this.scan(await readFile(join(root, file), 'utf8'))); } catch { this.drop(file); }
  }
  remove(file: string) { this.drop(file); }
  reset() { this.defs.clear(); this.refs.clear(); this.per.clear(); this.state = 'idle'; this.job = null; }

  /** Files that mention any type declared in `file` (candidates only: the AST confirms real edges). */
  dependentsOf(file: string): string[] {
    const out = new Set<string>();
    for (const n of this.per.get(file)?.defs ?? []) {
      const r = this.refs.get(n);
      if (!r || r.size > COMMON) continue;
      for (const f of r) if (f !== file) out.add(f);
    }
    return [...out];
  }

  search(q: string, limit = 25): { file: string; name: string }[] {
    const ql = q.toLowerCase(), hits: { file: string; name: string; score: number }[] = [];
    for (const [name, files] of this.defs) {
      const nl = name.toLowerCase();
      if (!nl.includes(ql)) continue;
      const score = nl === ql ? 0 : nl.startsWith(ql) ? 1 : 2;
      for (const file of files) hits.push({ file, name, score });
    }
    return hits.sort((a, b) => a.score - b.score || a.name.length - b.name.length).slice(0, limit).map(({ file, name }) => ({ file, name }));
  }
}
