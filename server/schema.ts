// Shared graph types. Imported by the server AND the web UI (no runtime imports here).

export type NodeRole =
  | 'INTERFACE' | 'IMPLEMENTATION' | 'DATASOURCE' | 'DI_MODULE'
  | 'USE_CASE' | 'SERVICE' | 'UI_SCREEN' | 'ENTRYPOINT' | 'EXTERNAL_SERVICE' | 'WEBHOOK';

export type EdgeKind = 'implements' | 'extends' | 'uses' | 'calls' | 'injects' | 'provides' | 'observes';

export interface Param { name: string; type: string }
export interface ImportRef { spec: string; names: string[] }   // names = [] means wildcard / unknown

/** What a language adapter returns for each declaration (class-like type, or a top-level UI/entry function). */
export interface RawDecl {
  name: string;
  kind: 'class' | 'interface' | 'abstract' | 'function';
  /** 1-based line of the declaration name. */
  line: number;
  language: string;
  supers: string[];
  annotations: string[];
  /** Public method signatures, e.g. `getUserById(id: String): User`. Data types appear here only as text. */
  methods: string[];
  /** Number of methods incl. private ones (data-only detection). */
  methodCount: number;
  /** Syntactic data holders (enums, typed dicts...). */
  dataHint?: boolean;
  /** Constructor params, struct fields and injected properties, in order. Each becomes an input port. */
  params: Param[];
  deps: string[];
  provides: string[];
  /** Instantiations (`new X`, `X(`, `X::new`, `&X{`). */
  calls: string[];
  /** Other capitalized identifiers referenced in the body. */
  refs: string[];
  ui?: boolean;
  entry?: 'main' | 'controller' | 'route';
  /** Explicit DI binding unit (Koin module, @Module...). */
  di?: boolean;
  expect?: boolean;
  actual?: boolean;
}

export interface ParsedFile {
  language: string;
  adapter: 'ast' | 'generic';
  decls: RawDecl[];
  imports: ImportRef[];
  reexports: ImportRef[];
}

export interface GraphNode {
  id: string;
  name: string;
  role: NodeRole;
  file: string;       // project-relative, forward slashes ('' for dynamic nodes)
  line: number;
  language: string;
  /** Signatures are NOT sent over the wire; the UI loads them on demand via /api/methods. */
  methods: string[];
  methodCount: number;
  /** One input port per resolved dependency (constructor param / field / injected property). */
  ports: { id: string; name: string; type: string }[];
  supers: { name: string; kind: 'implements' | 'extends' }[];
  deps: number;
  ui?: boolean;
  /** Neighbors that exist but are not parsed yet (lazy index): drive the "..." ghost counts. */
  lazyUp?: number;
  lazyDown?: number;
  annotations: string[];
  dynamic?: boolean;
  description?: string;
}

export interface GraphEdge {
  id: string;
  /** Semantic direction: source depends on / points at target. */
  source: string;
  target: string;
  kind: EdgeKind;
  label: string;
  /** Input port (on `source`, the consumer) this dependency satisfies. */
  port?: string;
}

export interface Graph {
  root: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  generatedAt: number;
}

export interface ExplanationFlow {
  id: string;
  title: string;
  nodes: { id: string; label: string; kind: 'EXTERNAL_SERVICE' | 'WEBHOOK' | 'SERVICE'; description?: string }[];
  edges: { from: string; to: string; label?: string; kind?: EdgeKind }[];
}

export type FocusMode = 'read' | 'edit' | 'user';
export type ToastLevel = 'info' | 'success' | 'warning' | 'error';

export interface RecentFile { file: string; time: number; source: 'uncommitted' | 'committed'; names: string[] }
export interface SearchHit { file: string; name?: string; via: 'path' | 'symbol' }
export interface IndexStatus { total: number; parsed: number; busy: boolean; symbols: 'idle' | 'building' | 'ready'; heapMb: number }

export type SessionEvent =
  | { kind: 'init' }
  | { kind: 'user'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; name: string; file?: string; detail?: string; mode: 'read' | 'edit' | 'other' }
  | { kind: 'result'; text: string; isError: boolean; costUsd?: number }
  | { kind: 'error'; message: string }
  | { kind: 'done' };

export interface SessionInfo { id: string; title: string; mtime: number; active: boolean }

export type ServerMessage =
  | { type: 'graph'; graph: Graph }
  | { type: 'focus'; file: string; nodeIds: string[]; mode: FocusMode; ts: number }
  | { type: 'toast'; id: string; message: string; level: ToastLevel; ts: number }
  | { type: 'flow'; flow: ExplanationFlow }
  | { type: 'index'; status: IndexStatus }
  | { type: 'session'; source: 'run' | 'terminal'; sessionId?: string; runId?: string; event: SessionEvent };
