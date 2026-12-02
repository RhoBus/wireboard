import { EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/react';
import type { EdgeKind } from '@schema';
import { cableStyle } from '../lib/theme';

interface CableData { kind: EdgeKind; label?: string; reverse?: boolean; flow?: boolean; hot?: boolean; fadeIn?: boolean }

export function CableEdge(p: EdgeProps) {
  const d = (p.data ?? {}) as unknown as CableData;
  const [path, lx, ly] = getBezierPath(p);
  const s = cableStyle(d.kind, d.flow);
  const hot = d.hot || p.selected;
  return (
    <>
      <path d={path} fill="none" stroke="transparent" strokeWidth={16} />
      <path d={path} className="cable-base" fill="none" stroke={s.color} strokeWidth={hot ? 3 : 2} strokeDasharray={s.dashed ? '9 6' : undefined} opacity={hot ? 1 : 0.8} />
      <path d={path} className={`cable-flow${d.reverse ? ' rev' : ''}`} stroke={s.color} />
      {d.label && (
        <EdgeLabelRenderer>
          <div className="cable-label nodrag nopan" style={{ transform: `translate(-50%,-50%) translate(${lx}px,${ly}px)`, color: s.color, borderColor: s.color }}>
            {d.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

/** Cable that fades to nothing toward a collapsed sub-tree. */
export function FadeEdge(p: EdgeProps) {
  const d = (p.data ?? {}) as unknown as CableData;
  const [path] = getBezierPath(p);
  const s = cableStyle(d.kind);
  const id = `fade-${p.id}`;
  return (
    <>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={p.sourceX} y1={p.sourceY} x2={p.targetX} y2={p.targetY}>
          <stop offset="0" stopColor={s.color} stopOpacity={d.fadeIn ? 0 : 0.9} />
          <stop offset="1" stopColor={s.color} stopOpacity={d.fadeIn ? 0.9 : 0} />
        </linearGradient>
      </defs>
      <path d={path} fill="none" stroke={`url(#${id})`} strokeWidth={2} strokeDasharray="6 6" />
    </>
  );
}
