import { posix } from 'node:path';
import picomatch from 'picomatch';
import type { WireboardConfig } from './config';
import { PathIndex, expandBarrel, isIoImport, resolveImport } from './resolve';
import type { EdgeKind, Graph, GraphEdge, GraphNode, NodeRole, ParsedFile, RawDecl } from './schema';

type Decl = RawDecl & { file: string; id: string };
export interface GraphCtx {
  root: string; files: Map<string, ParsedFile>; idx: PathIndex; cfg: WireboardConfig;
  /** Files known (via the lazy symbol index) to reference this file, parsed or not. */
  dependents?: (file: string) => number;
  hints?: (file: string) => { up: number; down: number };
}

const DI_ANN = new Set(['Module', 'NgModule', 'InstallIn', 'Configuration']);
const OBSERVABLE = /(ViewModel|Bloc|Cubit|Store|Presenter|State|Controller)$/;
const isExplicitDi = (d: RawDecl) => d.di || d.annotations.some((a) => DI_ANN.has(a)) || (d.kind === 'class' && /(Module|Container)$/.test(d.name)) || d.supers.some((s) => /Container$/.test(s));
const methodName = (sig: string) => sig.split('(')[0].trim();
const clip = (s: string) => (s.length > 34 ? s.slice(0, 33) + '…' : s);

const typeNames = (s: string) => [...new Set(s.match(/\b[A-Z][A-Za-z0-9_]*\b/g) ?? [])];

export function buildGraph(ctx: GraphCtx): Graph {
  const { files, idx, cfg } = ctx;
  const all: Decl[] = [];
  for (const [file, pf] of files) {
    const seen = new Set<string>();
    for (const d of pf.decls) if (!seen.has(d.name)) { seen.add(d.name); all.push({ ...d, file, id: `${file}#${d.name}` }); }
  }
  const index = (list: Decl[]) => { const m = new Map<string, Decl[]>(); for (const d of list) { const l = m.get(d.name); l ? l.push(d) : m.set(d.name, [d]); } return m; };

  // ---- import graph (barrels are transparent) ----
  const targetCache = new Map<string, { file: string; names: Set<string> | null }[]>();
  const targets = (file: string) => {
    let t = targetCache.get(file);
    if (!t) {
      t = [];
      for (const imp of files.get(file)?.imports ?? []) {
        for (const f of expandBarrel(resolveImport(imp.spec, file, idx), imp.names, files, idx)) if (f !== file) t.push({ file: f, names: imp.names.length ? new Set(imp.names) : null });
      }
      targetCache.set(file, t);
    }
    return t;
  };
  const pick = (c: Decl[], name: string, from: string): Decl | undefined => {
    if (c.length <= 1) return c[0];
    const same = c.find((x) => x.file === from);
    if (same) return same;
    for (const t of targets(from)) { const hit = c.find((x) => x.file === t.file && (!t.names || t.names.has(name))); if (hit) return hit; }
    return c.find((x) => posix.dirname(x.file) === posix.dirname(from)) ?? c[0];
  };

  // ---- data-only declarations are not nodes (DTO, Entity, Model, UiState, Enum) ----
  const resolveAll = (() => { const m = index(all); return (n: string, from: string) => { const c = m.get(n); return c ? pick(c, n, from) : undefined; }; })();
  const logic = new Set(all.filter((d) => d.methodCount > 0 || d.provides.length || d.calls.length || d.ui || d.entry || d.di || d.kind === 'function' || isExplicitDi(d)).map((d) => d.id));
  const isData = (d: Decl) => {
    if (d.dataHint) return true;
    if (logic.has(d.id)) return false;
    return ![...d.deps, ...d.supers].some((n) => { const t = resolveAll(n, d.file); return t && t.id !== d.id && logic.has(t.id); });
  };
  const kept = all.filter((d) => !isData(d));
  const byName = index(kept);
  const resolve = (n: string, from: string) => { const c = byName.get(n); return c ? pick(c, n, from) : undefined; };

  // ---- edges ----
  const edges = new Map<string, GraphEdge>();
  const pairs = new Map<string, Set<EdgeKind>>();
  const portsOf = new Map<string, GraphNode['ports']>();
  const addEdge = (s: Decl, t: Decl | undefined, kind: EdgeKind, port?: string) => {
    if (!t || t.id === s.id) return;
    const id = `${s.id}->${t.id}:${kind}${port ? ':' + port : ''}`;
    if (edges.has(id)) return;
    edges.set(id, { id, source: s.id, target: t.id, kind, label: kind, port });
    const pk = `${s.id}|${t.id}`;
    (pairs.get(pk) ?? pairs.set(pk, new Set()).get(pk)!).add(kind);
  };
  const supersOf = new Map<string, Decl[]>();
  const concreteCalls = new Map<string, number>();

  for (const d of kept) {
    const sup = d.supers.map((n) => resolve(n, d.file)).filter((t): t is Decl => !!t && t.id !== d.id);
    supersOf.set(d.id, sup);
    for (const t of sup) addEdge(d, t, d.kind !== 'class' || t.kind === 'class' ? 'extends' : 'implements');

    const module = isExplicitDi(d);
    const used = new Set<string>(), ports: GraphNode['ports'] = [], covered = new Set<string>();
    for (const p of d.params) {
      const hit = typeNames(p.type).map((n) => resolve(n, d.file)).filter((t): t is Decl => !!t && t.id !== d.id);
      if (!hit.length) continue;
      let pid = p.name.replace(/[^\w$-]/g, '_');
      while (used.has(pid)) pid += '_';
      used.add(pid);
      ports.push({ id: pid, name: p.name, type: clip(p.type) });
      for (const t of [...new Set(hit)]) { addEdge(d, t, module ? 'injects' : d.ui && OBSERVABLE.test(t.name) ? 'observes' : 'uses', pid); covered.add(t.id); }
    }
    portsOf.set(d.id, ports);
    for (const n of d.deps) { const t = resolve(n, d.file); if (t && !covered.has(t.id)) addEdge(d, t, module ? 'injects' : 'uses'); }
    for (const n of d.provides) addEdge(d, resolve(n, d.file), 'provides');
    const inst = new Set<string>();
    for (const n of d.calls) { const t = resolve(n, d.file); if (t && t.id !== d.id) { addEdge(d, t, 'calls'); if (t.kind === 'class') inst.add(t.id); } }
    concreteCalls.set(d.id, inst.size);
  }
  for (const d of kept) for (const n of d.refs) { const t = resolve(n, d.file); if (t && t.id !== d.id && !pairs.has(`${d.id}|${t.id}`)) addEdge(d, t, 'calls'); }

  // Go interfaces are satisfied structurally; Kotlin expect/actual pairs behave like contract/implementation.
  const goIfaces = kept.filter((d) => d.language === 'go' && d.kind === 'interface' && d.methods.length);
  for (const s of kept.filter((d) => d.language === 'go' && d.kind === 'class')) {
    const have = new Set(s.methods.map(methodName));
    for (const i of goIfaces) if (i.methods.every((m) => have.has(methodName(m)))) addEdge(s, i, 'implements');
  }
  for (const a of kept.filter((d) => d.actual)) addEdge(a, kept.find((e) => e.expect && e.name === a.name && e.id !== a.id), 'implements');

  // ---- topology: who points at whom ----
  const incoming = new Map<string, number>(), implementers = new Map<string, number>();
  for (const e of edges.values()) {
    incoming.set(e.target, (incoming.get(e.target) ?? 0) + 1);
    if (e.kind === 'implements' || e.kind === 'extends') implementers.set(e.target, (implementers.get(e.target) ?? 0) + 1);
  }
  const importedNames = new Map<string, Set<string>>();
  for (const file of files.keys()) for (const t of targets(file)) {
    const s = importedNames.get(t.file) ?? importedNames.set(t.file, new Set()).get(t.file)!;
    if (t.names) t.names.forEach((n) => s.add(n)); else s.add('*');
  }
  const inDegree = (d: Decl) => (incoming.get(d.id) ?? 0) > 0 || importedNames.get(d.file)?.has(d.name) || importedNames.get(d.file)?.has('*') || (ctx.dependents?.(d.file) ?? 0) > 0;
  const extraIo = cfg.ioImports.map((s) => new RegExp(s));
  const ioFile = new Map<string, boolean>();
  const isIo = (file: string) => { let v = ioFile.get(file); if (v === undefined) { v = (files.get(file)?.imports ?? []).some((i) => isIoImport(i.spec, extraIo)); ioFile.set(file, v); } return v; };
  const rolePatterns = Object.entries(cfg.roles).map(([k, role]) => ({ role, isGlob: /[*?[\]{}/]/.test(k), key: k, m: picomatch(k) }));
  const entryMatch = cfg.entrypoints.length ? picomatch(cfg.entrypoints) : null;

  const classify = (d: Decl): NodeRole => {
    for (const r of rolePatterns) if (r.isGlob ? r.m(d.file) : r.key === d.name) return r.role;
    if (entryMatch?.(d.file)) return 'ENTRYPOINT';
    const sup = supersOf.get(d.id) ?? [];
    const root = !inDegree(d);
    const composes = (concreteCalls.get(d.id) ?? 0) >= cfg.diThreshold && !sup.length && d.methodCount <= 6 && d.kind !== 'interface';
    if (isExplicitDi(d) && d.kind !== 'interface') return 'DI_MODULE';
    if (d.ui && root) return 'UI_SCREEN';
    if (d.entry && root) return d.entry === 'main' && composes ? 'DI_MODULE' : 'ENTRYPOINT';
    if (composes) return 'DI_MODULE';
    if (d.kind === 'interface' || d.kind === 'abstract' || (implementers.get(d.id) ?? 0) > 0) return 'INTERFACE';
    if (isIo(d.file) && d.kind !== 'function') return 'DATASOURCE';
    if (d.kind === 'function') return 'SERVICE';
    if (sup.length) return 'IMPLEMENTATION';
    if (/(UseCase|Interactor)$/.test(d.name) || (d.methods.length === 1 && d.params.length > 0 && /^(invoke|execute|call|run|handle|apply)$/.test(methodName(d.methods[0])))) return 'USE_CASE';
    return 'SERVICE';
  };

  const nodes: GraphNode[] = kept.map((d) => {
    const ports = portsOf.get(d.id) ?? [];
    const h = ctx.hints?.(d.file);
    return {
      id: d.id, name: d.name, role: classify(d), file: d.file, line: d.line, language: d.language,
      methods: d.methods, methodCount: d.methods.length, ports, annotations: d.annotations, ui: d.ui,
      supers: (supersOf.get(d.id) ?? []).map((t) => ({ name: t.name, kind: d.kind !== 'class' || t.kind === 'class' ? 'extends' as const : 'implements' as const })),
      deps: ports.length, lazyUp: h?.up || undefined, lazyDown: h?.down || undefined,
    };
  });

  // A `calls` cable is noise when a stronger relation already links the pair.
  const list = [...edges.values()].filter((e) => e.kind !== 'calls' || (pairs.get(`${e.source}|${e.target}`)?.size ?? 0) === 1);
  return { root: ctx.root, nodes, edges: list, generatedAt: Date.now() };
}
