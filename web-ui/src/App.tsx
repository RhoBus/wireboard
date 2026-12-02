import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background, BackgroundVariant, MiniMap, Panel, ReactFlow, ReactFlowProvider,
  useEdgesState, useNodesState, useReactFlow, type Edge, type Node,
} from '@xyflow/react';
import type { ExplanationFlow, FocusMode, Graph, GraphNode, IndexStatus, RecentFile, ServerMessage, ToastLevel } from '@schema';
import { BlueprintNode } from './components/BlueprintNode';
import { GhostNode } from './components/GhostNode';
import { CableEdge, FadeEdge } from './components/Edges';
import { Hud } from './components/Hud';
import { Home } from './components/Home';
import { IndexChip } from './components/IndexChip';
import { SessionsDrawer } from './components/SessionsDrawer';
import { ZoomPanel } from './components/ZoomPanel';
import { Toasts, type ToastItem } from './components/Toasts';
import { LiveCtx, type LiveCtxValue } from './lib/live';
import { buildAdjacency, buildElements, ghostPos, type Dir, type Filters, type Pt } from './lib/graphModel';
import { downloadSvg, type HandleLookup } from './lib/export';
import { useBlueprintSocket } from './lib/useBlueprintSocket';
import { useSessions } from './lib/useSessions';
import { ROLE } from './lib/theme';

const nodeTypes = { blueprint: BlueprintNode, ghost: GhostNode };
const edgeTypes = { cable: CableEdge, fade: FadeEdge };
const TTL: Record<FocusMode, number> = { read: 8000, edit: 12000, user: 30000 };
const DRAWER_OFFSET = 384;
const J = { 'content-type': 'application/json' };

function Canvas() {
  const rf = useReactFlow();
  const [graph, setGraph] = useState<Graph | null>(null);
  const [flows, setFlows] = useState<ExplanationFlow[]>([]);
  const [centers, setCenters] = useState<string[]>([]);
  const [up, setUp] = useState(1);
  const [down, setDown] = useState(2);
  const [expUp, setExpUp] = useState<Set<string>>(new Set());
  const [expDown, setExpDown] = useState<Set<string>>(new Set());
  const [showDI, setShowDI] = useState(false);
  const [filters, setFilters] = useState<Filters>({ hierarchy: true, calls: true });
  const [query, setQuery] = useState('');
  const [follow, setFollow] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focus, setFocus] = useState<LiveCtxValue['focus']>(new Map());
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [recents, setRecents] = useState<RecentFile[] | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [status, setStatus] = useState<IndexStatus | null>(null);
  const [openMethods, setOpenMethods] = useState<Set<string>>(new Set());
  const [methods, setMethods] = useState<Map<string, string[] | 'loading'>>(new Map());
  const [picking, setPicking] = useState(false);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const dragged = useRef(new Map<string, Pt>());
  const pendingFit = useRef(false);
  const urlFocusDone = useRef(false);

  const pushToast = useCallback((message: string, level: ToastLevel = 'info', id: string = crypto.randomUUID()) => {
    setToasts((t) => [...t.slice(-3), { id, message, level }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 7000);
  }, []);
  const sess = useSessions(useCallback((m: string) => pushToast(m, 'error'), [pushToast]));

  const adj = useMemo(() => (graph ? buildAdjacency(graph, showDI) : null), [graph, showDI]);
  const built = useMemo(() => (graph && adj && (centers.length || flows.length)
    ? buildElements({ graph, adj, flows, centers, up, down, expUp, expDown, filters, showDI, selectedId, openMethods }) : null),
  [graph, adj, flows, centers, up, down, expUp, expDown, filters, showDI, selectedId, openMethods]);
  const showHome = !!graph && (!built || built.nodes.length === 0);

  const selectCenter = useCallback((ids: string[]) => {
    if (!ids.length) return;
    setCenters(ids); setExpUp(new Set()); setExpDown(new Set()); setSelectedId(null); setQuery('');
    dragged.current.clear(); pendingFit.current = true;
    if (ids.some((id) => graph?.nodes.find((n) => n.id === id)?.role === 'DI_MODULE')) setShowDI(true);
  }, [graph]);

  /** Asks the server to parse these files (lazy index) and their neighborhood, then centers the canvas on their classes. */
  const focusFiles = useCallback(async (files: string[], name?: string) => {
    setPicking(true);
    try {
      const r = await fetch('/api/expand', { method: 'POST', headers: J, body: JSON.stringify({ files, up, down, name }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Request failed');
      if (j.ids.length) selectCenter(j.ids);
      else pushToast(`${files[0]} has no classes on the canvas (data-only or unsupported).`, 'info');
    } catch (e) { pushToast((e as Error).message || 'Could not reach the WireBoard server.', 'error'); }
    finally { setPicking(false); }
  }, [up, down, selectCenter, pushToast]);

  const goHome = useCallback(() => {
    setCenters([]); setFlows([]); setExpUp(new Set()); setExpDown(new Set()); setSelectedId(null); setQuery('');
    dragged.current.clear();
  }, []);

  const live = useRef({ showHome, follow, selectCenter });
  live.current = { showHome, follow, selectCenter };

  const onMessage = useCallback((m: ServerMessage) => {
    if (m.type === 'graph') setGraph(m.graph);
    else if (m.type === 'index') setStatus(m.status);
    else if (m.type === 'flow') setFlows((f) => [...f.filter((x) => x.id !== m.flow.id), m.flow]);
    else if (m.type === 'toast') pushToast(m.message, m.level, m.id);
    else if (m.type === 'session') sess.ingest(m);
    else if (m.type === 'focus' && m.nodeIds.length) {
      setFocus((prev) => {
        const next = new Map(prev);
        for (const id of m.nodeIds) next.set(id, { mode: m.mode, until: Date.now() + TTL[m.mode] });
        return next;
      });
      // On the start screen (or with "Follow agent") the edited file becomes the new ego-graph center.
      if (live.current.showHome || live.current.follow) live.current.selectCenter(m.nodeIds);
    }
  }, [pushToast, sess.ingest]);
  const connected = useBlueprintSocket(onMessage);

  // Keep the neighborhood parsed: whenever the focus or the depths change, the server parses what is now in range.
  const centerFiles = useMemo(() => [...new Set(centers.map((id) => id.slice(0, id.indexOf('#'))))], [centers]);
  useEffect(() => {
    if (!centerFiles.length) return;
    const t = setTimeout(() => { void fetch('/api/expand', { method: 'POST', headers: J, body: JSON.stringify({ files: centerFiles, up, down }) }).catch(() => {}); }, 180);
    return () => clearTimeout(t);
  }, [centerFiles, up, down]);

  useEffect(() => {
    const t = setInterval(() => setFocus((prev) => {
      const now = Date.now();
      const next = new Map(prev);
      let changed = false;
      for (const [id, v] of prev) if (v.until < now) { next.delete(id); changed = true; }
      return changed ? next : prev;
    }), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!showHome) return;
    setRecents(null);
    fetch('/api/recent').then((r) => r.json()).then(setRecents).catch(() => setRecents([]));
  }, [showHome]);

  useEffect(() => { if (drawer) void sess.refresh(); }, [drawer]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync computed elements into React Flow state; nodes the user dragged keep their place.
  useEffect(() => {
    if (!built) { setNodes([]); setEdges([]); return; }
    setNodes((prev) => {
      const old = new Map(prev.map((n) => [n.id, n]));
      const merged = built.nodes.map((n) => {
        if (n.type !== 'blueprint') return n;
        const o = old.get(n.id);
        return { ...n, position: dragged.current.get(n.id) ?? n.position, measured: o?.measured, selected: o?.selected };
      });
      const pos = new Map(merged.map((n) => [n.id, n.position]));
      return merged.map((n) => {
        if (n.type !== 'ghost') return n;
        const d = n.data as { parentId: string; dir: Dir };
        const p = pos.get(d.parentId);
        return p ? { ...n, position: ghostPos(p, d.dir) } : n;
      });
    });
    setEdges(built.edges);
    if (pendingFit.current && built.nodes.length) {
      pendingFit.current = false;
      setTimeout(() => rf.fitView({ padding: 0.25, duration: 300 }), 150);
    }
  }, [built, rf, setNodes, setEdges]);

  const onNodeDrag = useCallback((_: unknown, node: Node) => {
    setNodes((ns) => ns.map((n) => {
      if (n.type !== 'ghost') return n;
      const d = n.data as { parentId: string; dir: Dir };
      return d.parentId === node.id ? { ...n, position: ghostPos(node.position, d.dir) } : n;
    }));
  }, [setNodes]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !graph) return null;
    const hit = (n: GraphNode) => n.name.toLowerCase().includes(q) || n.file.toLowerCase().includes(q);
    const ids = new Set(graph.nodes.filter(hit).map((n) => n.id));
    for (const n of built?.nodes ?? []) { const g = (n.data as { node?: GraphNode }).node; if (g?.dynamic && hit(g)) ids.add(n.id); }
    return ids;
  }, [query, graph, built]);

  // ?focus=ClassName (set by the open_blueprint_canvas tool): resolved through the lazy symbol search.
  useEffect(() => {
    const name = new URLSearchParams(location.search).get('focus');
    if (!name || !graph || urlFocusDone.current) return;
    urlFocusDone.current = true;
    fetch(`/api/search?q=${encodeURIComponent(name)}`).then((r) => r.json()).then((hits: { file: string; name?: string }[]) => {
      const hit = hits.find((h) => h.name === name) ?? hits[0];
      if (hit) void focusFiles([hit.file], hit.name);
    }).catch(() => {});
  }, [graph, focusFiles]);

  // "..." ghosts: parse one more level around that node, then open it locally.
  const expand = useCallback((id: string, dir: Dir) => {
    (dir === 'up' ? setExpUp : setExpDown)((s) => new Set(s).add(id));
    const file = id.slice(0, id.indexOf('#'));
    void fetch('/api/expand', { method: 'POST', headers: J, body: JSON.stringify({ files: [file], up: dir === 'up' ? 1 : 0, down: dir === 'down' ? 1 : 0 }) }).catch(() => {});
  }, []);

  // Method signatures are loaded the first time a card is expanded.
  const toggleMethods = useCallback((id: string) => {
    setOpenMethods((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
    setMethods((m) => {
      if (m.has(id)) return m;
      void fetch(`/api/methods?id=${encodeURIComponent(id)}`).then((r) => r.json()).then((list: string[]) => setMethods((x) => new Map(x).set(id, list))).catch(() => setMethods((x) => new Map(x).set(id, [])));
      return new Map(m).set(id, 'loading');
    });
  }, []);

  const liveCtx = useMemo<LiveCtxValue>(() => ({ focus, matches, expand, openMethods, methods, toggleMethods }), [focus, matches, expand, openMethods, methods, toggleMethods]);

  const openFile = useCallback(async (n: GraphNode) => {
    try {
      const r = await fetch('/api/open-file', { method: 'POST', headers: J, body: JSON.stringify({ file: n.file, line: n.line }) });
      const j = await r.json();
      pushToast(r.ok ? `Opened ${n.name} in ${j.ide}` : j.error, r.ok ? 'success' : 'error');
    } catch { pushToast('Could not reach the WireBoard server.', 'error'); }
  }, [pushToast]);

  const rescan = useCallback(async () => {
    try { await fetch('/api/rescan', { method: 'POST' }); pushToast('Project re-listed', 'success'); }
    catch { pushToast('Could not reach the WireBoard server.', 'error'); }
  }, [pushToast]);

  const exportSvg = useCallback(() => {
    const lookup: HandleLookup = (nodeId, handleId, side) => {
      const inode = rf.getInternalNode(nodeId);
      const hb = inode?.internals.handleBounds?.[side]?.find((h) => (h.id ?? null) === (handleId ?? null));
      if (!inode || !hb) return null;
      const abs = inode.internals.positionAbsolute;
      return { x: abs.x + hb.x + hb.width / 2, y: abs.y + hb.y + hb.height / 2 };
    };
    downloadSvg(rf.getNodes(), rf.getEdges(), lookup);
  }, [rf]);

  const names = centers.map((id) => graph?.nodes.find((n) => n.id === id)?.name).filter(Boolean) as string[];
  const focusLabel = names.length ? names[0] + (names.length > 1 ? ` (+${names.length - 1})` : '') : flows.length ? 'Agent flow' : 'None';
  const right = drawer ? DRAWER_OFFSET : 12;

  return (
    <LiveCtx.Provider value={liveCtx}>
      <div className="absolute inset-0">
        <ReactFlow
          nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
          nodeTypes={nodeTypes} edgeTypes={edgeTypes}
          minZoom={0.1} maxZoom={2}
          panOnDrag={[1]} panActivationKeyCode="Space" panOnScroll zoomOnScroll={false} zoomOnPinch
          selectionOnDrag={false} nodesConnectable={false} elementsSelectable
          zoomOnDoubleClick={false} onNodeDrag={onNodeDrag}
          onNodeDragStop={(_, n) => dragged.current.set(n.id, n.position)}
          onNodeDoubleClick={(_, n) => { const g = (n.data as { node?: GraphNode }).node; if (n.type === 'blueprint' && g?.file) openFile(g); }}
          onNodeClick={(_, n) => setSelectedId(n.id)} onPaneClick={() => setSelectedId(null)}
          attributionPosition="bottom-center" colorMode="dark"
        >
          <Background id="minor" variant={BackgroundVariant.Lines} gap={24} lineWidth={1} color="rgba(255,255,255,0.035)" />
          <Background id="major" variant={BackgroundVariant.Lines} gap={120} lineWidth={1.5} color="rgba(255,255,255,0.07)" />
          {!showHome && <ZoomPanel right={right} />}
          {!showHome && (
            <MiniMap pannable zoomable position="bottom-right" style={{ marginBottom: 62, marginRight: right }}
              maskColor="rgba(10,10,12,0.7)"
              nodeColor={(n) => (n.type === 'blueprint' ? ROLE[(n.data as { node: GraphNode }).node.role].color : 'transparent')} />
          )}
          {!showHome && graph && (
            <Panel position="top-left" className="!m-3">
              <Hud
                connected={connected} root={graph.root} focusLabel={focusLabel}
                query={query} setQuery={setQuery} matchCount={matches ? matches.size : null}
                onSubmitSearch={() => { const first = matches && [...matches].find((id) => graph.nodes.some((n) => n.id === id)); if (first) selectCenter([first]); }}
                up={up} setUp={setUp} down={down} setDown={setDown} showDI={showDI} setShowDI={setShowDI}
                filters={filters} setFilters={setFilters} follow={follow} setFollow={setFollow}
                shown={built?.shown ?? 0} total={built?.total ?? 0} cables={edges.filter((e) => e.type === 'cable').length}
                onRelayout={() => { dragged.current.clear(); setExpUp((s) => new Set(s)); setTimeout(() => rf.fitView({ padding: 0.25, duration: 300 }), 150); }}
                onHome={goHome}
              />
            </Panel>
          )}
          <Panel position="top-right" className="!m-3">
            <div className="hud-panel flex items-center gap-1 p-1">
              <IndexChip status={status} />
              <button className="btn-text" onClick={rescan}>Rescan</button>
              <button className={`btn-text ${drawer ? 'primary' : ''}`} aria-pressed={drawer} onClick={() => setDrawer((d) => !d)}>Claude Sessions</button>
              <button className="btn-text" onClick={exportSvg} disabled={!nodes.length}>Export animated SVG</button>
            </div>
          </Panel>
        </ReactFlow>

        {showHome && <Home recents={recents} connected={connected} loaded={!!graph} status={status} busy={picking} onPick={focusFiles} />}
        {!graph && <div className="absolute inset-0 grid place-items-center text-[var(--muted)] text-[13px] pointer-events-none">{connected ? 'Loading…' : 'Connecting to the WireBoard server…'}</div>}

        <SessionsDrawer
          open={drawer} onClose={() => setDrawer(false)} sessions={sess.sessions} selectedId={sess.selectedId} log={sess.log}
          running={sess.running} onSelect={sess.select} onSend={sess.send} onStop={sess.stop} onRefresh={sess.refresh} onOpenFile={(f) => void focusFiles([f])}
        />
        <Toasts items={toasts} dismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
      </div>
    </LiveCtx.Provider>
  );
}

export function App() {
  return <ReactFlowProvider><Canvas /></ReactFlowProvider>;
}
