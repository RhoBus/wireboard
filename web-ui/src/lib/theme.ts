import type { EdgeKind, NodeRole } from '@schema';

export const ROLE: Record<NodeRole, { color: string; order: number }> = {
  INTERFACE:        { color: '#38bdf8', order: 0 },
  DI_MODULE:        { color: '#a855f7', order: 1 },
  UI_SCREEN:        { color: '#F43F5E', order: 2 },
  ENTRYPOINT:       { color: '#F43F5E', order: 2 },
  USE_CASE:         { color: '#facc15', order: 3 },
  SERVICE:          { color: '#facc15', order: 4 },
  IMPLEMENTATION:   { color: '#4ade80', order: 5 },
  DATASOURCE:       { color: '#fb923c', order: 6 },
  EXTERNAL_SERVICE: { color: '#22d3ee', order: 7 },
  WEBHOOK:          { color: '#f1f5f9', order: 7 },
};

/** Dashed = abstraction / contract. Solid = direct dependency or call. */
export const CABLE: Record<EdgeKind, { color: string; dashed: boolean }> = {
  implements: { color: '#4ade80', dashed: true },
  extends:    { color: '#86efac', dashed: true },
  provides:   { color: '#a855f7', dashed: true },
  injects:    { color: '#c084fc', dashed: false },
  uses:       { color: '#fb923c', dashed: false },
  calls:      { color: '#facc15', dashed: false },
  observes:   { color: '#fb7185', dashed: false },
};

export const FLOW_COLOR = '#22d3ee';
export const FOCUS_EDIT = '#ff3d8b';
export const FOCUS_ACTIVE = '#e0f2fe';

export function cableStyle(kind: EdgeKind, flow?: boolean) {
  const c = CABLE[kind];
  return flow ? { color: FLOW_COLOR, dashed: false } : c;
}
