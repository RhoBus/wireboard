import { Panel, useReactFlow, useViewport } from '@xyflow/react';

export function ZoomPanel({ right = 12 }: { right?: number }) {
  const rf = useReactFlow();
  const { zoom } = useViewport();
  return (
    <Panel position="bottom-right" style={{ margin: 12, marginRight: right }}>
      <div className="hud-panel flex items-center gap-1 p-1">
        <button className="btn-sq" aria-label="Zoom out" onClick={() => rf.zoomOut({ duration: 150 })}>−</button>
        <div className="w-12 text-center text-[12px] tabular-nums" aria-live="polite">{Math.round(zoom * 100)}%</div>
        <button className="btn-sq" aria-label="Zoom in" onClick={() => rf.zoomIn({ duration: 150 })}>+</button>
        <button className="btn-text" onClick={() => rf.fitView({ duration: 300, padding: 0.2 })}>Fit</button>
      </div>
    </Panel>
  );
}
