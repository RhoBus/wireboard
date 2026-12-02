import { EventEmitter } from 'node:events';
import { readFile, stat } from 'node:fs/promises';
import { basename, relative, resolve, sep } from 'node:path';
import chokidar from 'chokidar';
import fg from 'fast-glob';
import picomatch from 'picomatch';
import { CONFIG_FILE, defaultConfig, loadConfig, type WireboardConfig } from './config';
import { gitRecent } from './git';
import { buildGraph } from './graph';
import { parseSource, supportedExtensions } from './parser';
import { initParser } from './parser/runtime';
import { PathIndex, expandBarrel, isBarrelPath, resolveImport } from './resolve';
import type { Graph, IndexStatus, ParsedFile, RecentFile, SearchHit } from './schema';
import { SymbolIndex } from './symbols';

// Matched against project-relative paths only, so folders above the project root never cause false positives.
const IGNORED = /(^|[\\/])(node_modules|\.git|dist|build|out|\.gradle|\.idea|\.vscode|__pycache__|\.venv|venv|target|coverage|\.next|__tests__|tests?|androidTest|testFixtures)([\\/]|$)/;
const SKIP_FILE = /(\.d\.ts|\.min\.js|\.(test|spec)s?\.\w+|[A-Za-z0-9]Tests?\.\w+|(^|[\\/])test_[^\\/]*\.py|_test\.(py|go))$/;
const MAX_BYTES = 512 * 1024;
const LEVEL_CAP = 80;

/**
 * Lazy project index. Startup lists file PATHS only. A file is read and parsed (AST) the first time it is
 * searched, focused by a hook, or pulled in by an ego-graph expansion; the result is cached until chokidar
 * reports a change to that very file.
 */
export class ProjectIndex extends EventEmitter {
  cfg: WireboardConfig = defaultConfig();
  idx = new PathIndex();
  parsed = new Map<string, ParsedFile>();
  symbols = new SymbolIndex();
  graph: Graph;
  private busy = 0;
  private statusTimer: NodeJS.Timeout | null = null;
  private rebuildTimer: NodeJS.Timeout | null = null;
  private ignoreMatch: ((p: string) => boolean) | null = null;
  private accept = (rel: string) => !SKIP_FILE.test(rel) && !IGNORED.test(rel) && !(this.ignoreMatch?.(rel)) && this.exts.some((e) => rel.toLowerCase().endsWith(e));
  private exts: string[] = [];

  constructor(public readonly root: string) {
    super();
    this.graph = { root, nodes: [], edges: [], generatedAt: Date.now() };
  }

  toRel(abs: string) { return relative(this.root, abs).split(sep).join('/'); }
  resolveInside(p: string, base = this.root): string | null {
    const abs = resolve(base, p);
    return abs === this.root || abs.startsWith(this.root + sep) ? abs : null;
  }
  has(rel: string) { return this.idx.paths.has(rel); }

  // ---------- status ----------
  status(): IndexStatus {
    return { total: this.idx.paths.size, parsed: this.parsed.size, busy: this.busy > 0 || this.symbols.state === 'building', symbols: this.symbols.state, heapMb: Math.round(process.memoryUsage().heapUsed / 1048576) };
  }
  private touch = () => {
    if (this.statusTimer) return;
    this.statusTimer = setTimeout(() => { this.statusTimer = null; this.emit('status', this.status()); }, 100);
  };

  // ---------- startup: paths only, nothing is read ----------
  async listPaths() {
    this.cfg = loadConfig(this.root, (m) => console.error('[wireboard]', m));
    this.ignoreMatch = this.cfg.ignore.length ? picomatch(this.cfg.ignore, { dot: true }) : null;
    this.exts = supportedExtensions(this.cfg);
    const exts = this.exts.map((e) => e.slice(1)).join(',');
    const paths = await fg(`**/*.{${exts}}`, { cwd: this.root, dot: false, ignore: ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**'] });
    this.idx = new PathIndex(paths.filter(this.accept));
    this.emit('status', this.status());
  }

  async rescan() {
    const had = [...this.parsed.keys()];
    this.parsed.clear(); this.symbols.reset();
    await this.listPaths();
    await this.parseMany(had.filter((f) => this.idx.paths.has(f)), true);
  }

  // ---------- on-demand parsing ----------
  async parseMany(files: string[], force = false) {
    const todo = [...new Set(files)].filter((f) => this.idx.paths.has(f) && (force || !this.parsed.has(f)));
    if (!todo.length) return;
    this.busy++; this.touch();
    try {
      await initParser();
      for (let i = 0; i < todo.length; i += 8) {
        await Promise.all(todo.slice(i, i + 8).map(async (f) => {
          try {
            const abs = resolve(this.root, f);
            if ((await stat(abs)).size > MAX_BYTES) return;
            this.parsed.set(f, await parseSource(f, await readFile(abs, 'utf8'), this.cfg));
          } catch (e) { console.error(`[wireboard] parse failed: ${f}:`, (e as Error).message); }
        }));
      }
    } finally { this.busy--; this.rebuild(); this.touch(); }
  }

  rebuild() {
    this.graph = buildGraph({
      root: this.root, files: this.parsed, idx: this.idx, cfg: this.cfg,
      dependents: (f) => (this.symbols.state === 'ready' ? this.symbols.dependentsOf(f).length : 0),
      hints: (f) => ({
        down: [...this.depFilesSync(f)].filter((x) => !this.parsed.has(x)).length,
        up: this.symbols.state === 'ready' ? this.symbols.dependentsOf(f).filter((x) => !this.parsed.has(x)).length : 0,
      }),
    });
    // The wire format never carries method signatures: the UI asks for them when a card is expanded.
    this.emit('graph', { ...this.graph, nodes: this.graph.nodes.map((n) => ({ ...n, methods: [] })) });
  }
  publicGraph(): Graph { return { ...this.graph, nodes: this.graph.nodes.map((n) => ({ ...n, methods: [] })) }; }

  methodsOf(id: string): string[] {
    const [file, name] = [id.slice(0, id.indexOf('#')), id.slice(id.indexOf('#') + 1)];
    return this.parsed.get(file)?.decls.find((d) => d.name === name)?.methods ?? [];
  }
  unitIds(files: string[], name?: string): string[] {
    const set = new Set(files);
    const ids = this.graph.nodes.filter((n) => set.has(n.file));
    return (name && ids.some((n) => n.name === name) ? ids.filter((n) => n.name === name) : ids).map((n) => n.id);
  }

  // ---------- lazy symbol index (text only) ----------
  async ensureSymbols() {
    if (this.symbols.state === 'ready') return;
    await this.symbols.build(this.root, [...this.idx.paths], this.touch);
    this.rebuild();
  }

  async search(q: string): Promise<SearchHit[]> {
    const ql = q.trim().toLowerCase();
    if (!ql) return [];
    await this.ensureSymbols();
    const hits: SearchHit[] = this.symbols.search(ql, 20).map((h) => ({ ...h, via: 'symbol' as const }));
    const seen = new Set(hits.map((h) => h.file));
    for (const p of this.idx.paths) {
      if (hits.length >= 30) break;
      if (!seen.has(p) && basename(p).toLowerCase().includes(ql)) hits.push({ file: p, via: 'path' });
    }
    return hits;
  }

  // ---------- neighborhood resolution ----------
  private depFilesSync(rel: string): Set<string> {
    const out = new Set<string>(), pf = this.parsed.get(rel);
    if (!pf) return out;
    const names = new Set(pf.decls.flatMap((d) => [...d.deps, ...d.supers, ...d.provides, ...d.calls, ...d.refs]));
    const covered = new Set<string>();
    for (const imp of pf.imports) {
      const tgt = resolveImport(imp.spec, rel, this.idx);
      if (!tgt.length) continue;
      if (imp.names.length) { const hit = imp.names.filter((n) => names.has(n)); if (!hit.length) continue; hit.forEach((h) => covered.add(h)); }
      for (const f of expandBarrel(tgt, imp.names, this.parsed, this.idx)) if (f !== rel) out.add(f);
    }
    if (this.symbols.state === 'ready') for (const n of names) {
      if (covered.has(n)) continue;
      const fs = this.symbols.defs.get(n);
      if (fs && fs.size <= 3) for (const f of fs) if (f !== rel) out.add(f);
    }
    return out;
  }

  private async depFiles(rel: string): Promise<Set<string>> {
    for (let round = 0; round < 3; round++) {            // parse barrels (index.ts, mod.rs, __init__.py) so they are transparent
      const pf = this.parsed.get(rel);
      const pending = (pf?.imports ?? []).flatMap((i) => resolveImport(i.spec, rel, this.idx)).filter((f) => isBarrelPath(f) && !this.parsed.has(f));
      if (!pending.length) break;
      await this.parseMany(pending);
    }
    return this.depFilesSync(rel);
  }

  /**
   * Parses the requested files and their ego-graph neighborhood: `down` levels of dependencies and `up` levels of
   * dependents (file level, capped). Returns the unit ids found in the requested files.
   */
  async ensureEgo(files: string[], up: number, down: number, name?: string): Promise<string[]> {
    const roots = files.filter((f) => this.idx.paths.has(f));
    await this.ensureSymbols();
    await this.parseMany(roots);
    const walk = async (levels: number, next: (f: string) => Promise<Iterable<string>> | Iterable<string>) => {
      let front = new Set(roots);
      const seen = new Set(roots);
      for (let l = 0; l < levels && front.size; l++) {
        const nxt = new Set<string>();
        for (const f of front) for (const n of await next(f)) if (!seen.has(n) && this.idx.paths.has(n) && nxt.size < LEVEL_CAP) { nxt.add(n); seen.add(n); }
        await this.parseMany([...nxt]);
        front = nxt;
      }
    };
    await walk(down, (f) => this.depFiles(f));
    await walk(up, (f) => this.symbols.dependentsOf(f));
    this.rebuild();
    return this.unitIds(roots, name);
  }

  async recents(): Promise<RecentFile[]> {
    const cands = await gitRecent(this.root, this.accept, 15);
    await this.parseMany(cands.map((c) => c.file));
    const out: RecentFile[] = [];
    for (const c of cands) {
      const decls = this.parsed.get(c.file)?.decls.filter((d) => d.methodCount > 0 || d.ui || d.entry || d.di || d.kind === 'function' || d.provides.length) ?? [];
      if (decls.length) out.push({ file: c.file, time: c.time, source: c.source, names: decls.map((d) => d.name) });
      if (out.length >= 5) break;
    }
    return out;
  }

  // ---------- watching: only files that were actually parsed are re-parsed ----------
  watch() {
    const onFile = async (kind: 'add' | 'change' | 'unlink', abs: string) => {
      const rel = this.toRel(abs);
      if (rel === CONFIG_FILE) { await this.rescan(); return; }
      if (!this.accept(rel)) return;
      if (kind === 'unlink') {
        this.idx.remove(rel); this.symbols.remove(rel);
        if (this.parsed.delete(rel)) this.scheduleRebuild();
        this.touch(); return;
      }
      if (kind === 'add') this.idx.add(rel);
      await this.symbols.update(this.root, rel);
      if (this.parsed.has(rel)) { this.parsed.delete(rel); await this.parseMany([rel]); }   // invalidate + refresh just this file
      this.touch();
    };
    const w = chokidar.watch(this.root, {
      ignored: (p) => { const r = relative(this.root, p); return !!r && !r.startsWith('..') && (IGNORED.test(r) || !!this.ignoreMatch?.(r)); },
      ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 80 },
    });
    w.on('add', (p) => void onFile('add', p)).on('change', (p) => void onFile('change', p)).on('unlink', (p) => void onFile('unlink', p));
    return w;
  }
  private scheduleRebuild() { if (this.rebuildTimer) clearTimeout(this.rebuildTimer); this.rebuildTimer = setTimeout(() => this.rebuild(), 150); }
}
