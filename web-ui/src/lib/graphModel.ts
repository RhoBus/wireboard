import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';
import type { EdgeKind, ExplanationFlow, Graph, GraphEdge, GraphNode } from '@schema';
import { ROLE } from './theme';

export const NODE_W = 288;
export const PIN_Y = 17;
export const GHOST_DX = 110;
export const GHOST_W = 90;
export const METHODS_SHOWN = 8;
const GAP = 36;

/** Card height as laid out (the DOM is measured by React Flow afterwards). Methods are collapsed by default. */
export const heightOf = (n: GraphNode, open = false) =>
  96 + Math.min(n.supers.length, 2) * 18 + (n.ports.length ? 8 + n.ports.length * 22 : 0) + (n.description ? 40 : 0) +
  (n.methodCount ? 34 + (open ? 8 + Math.min(n.methodCount, METHODS_SHOWN) * 19 + (n.methodCount > METHODS_SHOWN ? 18 : 0) : 0) : 0);

/**
 * Data flows left to right, Blender style: providers (dependencies) on the left, consumers on the right.
 * Dependency relations are stored consumer -> dependency, so they are flipped for drawing.
 * implements / extends / provides keep their direction (implementation -> contract, module -> provided unit).
 */
export const providerFirst = (k: EdgeKind) => k === 'uses' || k === 'injects' || k === 'observes' || k === 'calls';
const isDi = (k: EdgeKind) => k === 'provides' || k === 'injects';
const dir = (e: GraphEdge): [string, string] => (providerFirst(e.kind) ? [e.target, e.source] : [e.source, e.target]);
const group = (k: EdgeKind) => (providerFirst(k) ? 'calls' : 'hierarchy');

export interface Filters { hierarchy: boolean; calls: boolean }
export interface Pt { x: number; y: number }
/** 'down' = what a node depends on (left side); 'up' = what depends on it (right side). */
export type Dir = 'up' | 'down';

export const ghostPos = (p: Pt, d: Dir): Pt => ({ x: d === 'up' ? p.x + NODE_W + GHOST_DX : p.x - GHOST_DX - GHOST_W, y: p.y + 2 });

export interface Adj { children: Map<string, string[]>; parents: Map<string, string[]>; byId: Map<string, GraphNode> }

/** DI modules are left out entirely unless "Show DI Wiring" is on. */
export function buildAdjacency(graph: Graph, showDI: boolean): Adj {
  const byId = new Map(graph.nodes.filter((n) => showDI || n.role !== 'DI_MODULE').map((n) => [n.id, n]));
  const children = new Map<string, string[]>(), parents = new Map<string, string[]>();
  for (const id of byId.keys()) { children.set(id, []); parents.set(id, []); }
  for (const e of graph.edges) {
    if (!showDI && isDi(e.kind)) continue;
    const [a, b] = dir(e);
    if (a === b || !byId.has(a) || !byId.has(b) || children.get(a)!.includes(b)) continue;
    children.get(a)!.push(b); parents.get(b)!.push(a);
  }
  return { children, parents, byId };
}

function reach(starts: string[], next: Map<string, string[]>, depth: number, expanded: Set<string>) {
  const level = new Map<string, number>();
  const q: string[] = [];
  for (const s of starts) if (!level.has(s)) { level.set(s, 0); q.push(s); }
  while (q.length) {
    const n = q.shift()!, l = level.get(n)!;
    if (!(l < depth || expanded.has(n))) continue;
    for (const c of next.get(n) ?? []) if (!level.has(c)) { level.set(c, l + 1); q.push(c); }
  }
  return level;
}

/**
 * Ego-graph. `down` levels of dependencies (left), `up` levels of dependents (right). A boundary node also reports
 * neighbors that the lazy index knows about but has not parsed yet.
 */
export function computeEgo(adj: Adj, centers: string[], up: number, down: number, expUp: Set<string>, expDown: Set<string>) {
  const cs = centers.filter((c) => adj.byId.has(c));
  const upLv = reach(cs, adj.children, up, expUp), downLv = reach(cs, adj.parents, down, expDown);
  const visible = new Set([...upLv.keys(), ...downLv.keys()]);
  const hidden = (lv: Map<string, number>, next: Map<string, string[]>, depth: number, exp: Set<string>, lazy: 'lazyUp' | 'lazyDown') => {
    const m = new Map<string, number>();
    for (const [n, l] of lv) {
      const known = (next.get(n) ?? []).filter((x) => !visible.has(x)).length;
      const boundary = l >= depth && !exp.has(n);
      const c = known + (boundary ? adj.byId.get(n)?.[lazy] ?? 0 : 0);
      if (c) m.set(n, c);
    }
    return m;
  };
  return { visible, hiddenUp: hidden(upLv, adj.children, up, expUp, 'lazyUp'), hiddenDown: hidden(downLv, adj.parents, down, expDown, 'lazyDown') };
}

export interface Layout { pos: Map<string, Pt>; bounds: { minX: number; minY: number; maxX: number; maxY: number } }

/** Dagre layout of the visible sub-graph; each rank column is stacked by role. */
export function layoutNodes(nodes: GraphNode[], edges: GraphEdge[], open: Set<string>): Layout {
  const pos = new Map<string, Pt>();
  if (!nodes.length) return { pos, bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 } };
  const h = (n: GraphNode) => heightOf(n, open.has(n.id));
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: 'LR', nodesep: 40, ranksep: 150, marginx: 0, marginy: 0, acyclicer: 'greedy' });
  g.setDefaultEdgeLabel(() => ({}));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) g.setNode(n.id, { width: NODE_W, height: h(n) });
  for (const e of edges) { const [a, b] = dir(e); if (a !== b && byId.has(a) && byId.has(b)) g.setEdge(a, b); }
  dagre.layout(g);

  const cols = new Map<number, string[]>();
  for (const n of nodes) { const x = Math.round(g.node(n.id).x); (cols.get(x) ?? cols.set(x, []).get(x)!).push(n.id); }
  for (const ids of cols.values()) {
    const sorted = [...ids].sort((a, b) => ROLE[byId.get(a)!.role].order - ROLE[byId.get(b)!.role].order || byId.get(a)!.name.localeCompare(byId.get(b)!.name));
    const cy = ids.reduce((s, id) => s + g.node(id).y, 0) / ids.length;
    const total = sorted.reduce((s, id) => s + h(byId.get(id)!), 0) + GAP * (sorted.length - 1);
    let y = cy - total / 2;
    for (const id of sorted) { pos.set(id, { x: g.node(id).x - NODE_W / 2, y }); y += h(byId.get(id)!) + GAP; }
  }
  const all = [...pos.entries()];
  return {
    pos,
    bounds: {
      minX: Math.min(...all.map(([, p]) => p.x)), minY: Math.min(...all.map(([, p]) => p.y)),
      maxX: Math.max(...all.map(([, p]) => p.x)) + NODE_W, maxY: Math.max(...all.map(([id, p]) => p.y + h(byId.get(id)!))),
    },
  };
}

// ---------- agent-drawn flows ----------
export interface FlowLayout { nodes: GraphNode[]; pos: Map<string, Pt>; edges: GraphEdge[] }
const nameIndex = (graph: Graph) => {
  const m = new Map<string, string>();
  for (const n of graph.nodes) if (!m.has(n.name.toLowerCase())) m.set(n.name.toLowerCase(), n.id);
  return m;
};

export function flowRefs(flows: ExplanationFlow[], graph: Graph): Set<string> {
  const byName = nameIndex(graph), out = new Set<string>();
  for (const f of flows) {
    const own = new Set(f.nodes.map((n) => n.id));
    for (const e of f.edges) for (const r of [e.from, e.to]) { const id = !own.has(r) && byName.get(r.toLowerCase()); if (id) out.add(id); }
  }
  return out;
}

export function computeFlowLayout(flows: ExplanationFlow[], graph: Graph, layout: Layout): FlowLayout {
  const out: FlowLayout = { nodes: [], pos: new Map(), edges: [] };
  const byName = nameIndex(graph);
  let offsetY = layout.pos.size ? layout.bounds.maxY + 180 : 0;
  for (const f of flows) {
    const ids = new Map(f.nodes.map((n) => [n.id, `flow:${f.id}:${n.id}`]));
    const resolve = (r: string) => ids.get(r) ?? byName.get(r.toLowerCase());
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: 'LR', nodesep: 40, ranksep: 150, marginx: 0, marginy: 0 });
    g.setDefaultEdgeLabel(() => ({}));
    const nodes: GraphNode[] = f.nodes.map((n) => ({
      id: ids.get(n.id)!, name: n.label, role: n.kind, file: '', line: 0, language: 'flow', methods: [], methodCount: 0, ports: [],
      supers: [], deps: 0, annotations: [], dynamic: true, description: n.description,
    }));
    nodes.forEach((n) => g.setNode(n.id, { width: NODE_W, height: heightOf(n) }));
    const mine: GraphEdge[] = [];
    f.edges.forEach((e, i) => {
      const s = resolve(e.from), t = resolve(e.to);
      if (!s || !t || s === t) return;
      mine.push({ id: `flow:${f.id}:e${i}`, source: s, target: t, kind: e.kind ?? 'calls', label: e.label ?? '' });
      if (g.hasNode(s) && g.hasNode(t)) g.setEdge(s, t);
    });
    dagre.layout(g);
    const anchor = mine.find((e) => layout.pos.has(e.source) && e.target.startsWith('flow:'));
    const baseX = anchor ? layout.pos.get(anchor.source)!.x + NODE_W + 160 : layout.bounds.minX;
    let maxY = 0;
    for (const n of nodes) {
      const p = g.node(n.id);
      out.pos.set(n.id, { x: baseX + p.x - NODE_W / 2, y: offsetY + p.y - heightOf(n) / 2 });
      maxY = Math.max(maxY, p.y + heightOf(n) / 2);
    }
    out.nodes.push(...nodes); out.edges.push(...mine);
    offsetY += maxY + 140;
  }
  return out;
}

// ---------- React Flow elements ----------
export interface BuildArgs {
  graph: Graph; adj: Adj; flows: ExplanationFlow[]; centers: string[]; up: number; down: number;
  expUp: Set<string>; expDown: Set<string>; filters: Filters; showDI: boolean; selectedId: string | null; openMethods: Set<string>;
}
export interface Built { nodes: Node[]; edges: Edge[]; shown: number; total: number }

export function buildElements(a: BuildArgs): Built {
  const { graph, adj, flows, filters, selectedId } = a;
  const ego = computeEgo(adj, a.centers, a.up, a.down, a.expUp, a.expDown);
  const visible = new Set(ego.visible);
  for (const id of flowRefs(flows, graph)) visible.add(id);

  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const vNodes = [...visible].map((id) => byId.get(id)).filter((n): n is GraphNode => !!n);
  const vEdges = graph.edges.filter((e) => visible.has(e.source) && visible.has(e.target) && (a.showDI || !isDi(e.kind)));
  const layout = layoutNodes(vNodes, vEdges, a.openMethods);
  const flow = computeFlowLayout(flows, graph, layout);

  const nodes: Node[] = vNodes.map((n) => ({ id: n.id, type: 'blueprint', position: layout.pos.get(n.id)!, data: { node: n } }));
  for (const n of flow.nodes) nodes.push({ id: n.id, type: 'blueprint', position: flow.pos.get(n.id)!, data: { node: n } });

  const edges: Edge[] = [];
  const push = (e: GraphEdge, isFlow: boolean) => {
    const prov = !isFlow && providerFirst(e.kind);
    edges.push({
      id: e.id, type: 'cable',
      source: prov ? e.target : e.source, target: prov ? e.source : e.target,
      // Every cable leaves the unified output; it enters the exact port it satisfies (or the header pin for contracts).
      sourceHandle: 'out-source', targetHandle: prov && e.port ? `in-${e.port}` : 'in-ref',
      data: { kind: e.kind, label: e.label, reverse: false, flow: isFlow, hot: selectedId === e.source || selectedId === e.target },
    });
  };
  for (const e of vEdges) if (a.showDI && isDi(e.kind) ? true : filters[group(e.kind)]) push(e, false);
  for (const e of flow.edges) push(e, true);

  // Truncation: a fading cable ending in "..." marks every boundary of the ego-graph.
  const ghost = (id: string, count: number, d: Dir) => {
    const gid = `ghost-${d}:${id}`, eid = `ghost-edge-${d}:${id}`;
    nodes.push({ id: gid, type: 'ghost', draggable: false, selectable: false, data: { parentId: id, count, dir: d }, position: ghostPos(layout.pos.get(id)!, d) });
    edges.push(d === 'up'
      ? { id: eid, type: 'fade', source: id, sourceHandle: 'out-source', target: gid, data: { kind: 'uses', fadeIn: false } }
      : { id: eid, type: 'fade', source: gid, target: id, targetHandle: 'in-ref', data: { kind: 'uses', fadeIn: true } });
  };
  for (const [id, c] of ego.hiddenUp) if (layout.pos.has(id)) ghost(id, c, 'up');
  for (const [id, c] of ego.hiddenDown) if (layout.pos.has(id)) ghost(id, c, 'down');

  return { nodes, edges, shown: vNodes.length, total: adj.byId.size };
}
