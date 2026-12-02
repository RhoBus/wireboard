import type { Filters } from '../lib/graphModel';

interface Props {
  connected: boolean; root: string; focusLabel: string;
  query: string; setQuery: (q: string) => void; matchCount: number | null; onSubmitSearch: () => void;
  up: number; setUp: (n: number) => void; down: number; setDown: (n: number) => void;
  showDI: boolean; setShowDI: (b: boolean) => void;
  filters: Filters; setFilters: (f: Filters) => void;
  follow: boolean; setFollow: (b: boolean) => void;
  shown: number; total: number; cables: number; onRelayout: () => void; onHome: () => void;
}

const Toggle = ({ label, on, set }: { label: string; on: boolean; set: (b: boolean) => void }) => (
  <button type="button" role="switch" aria-checked={on} className={`toggle ${on ? 'on' : ''}`} onClick={() => set(!on)}>
    <span className="toggle-knob" />{label}
  </button>
);

const Stepper = ({ id, label, value, set }: { id: string; label: string; value: number; set: (n: number) => void }) => (
  <div className="flex items-center justify-between">
    <label htmlFor={id} className="text-[12px]">{label}</label>
    <div className="flex items-center gap-1">
      <button className="btn-sq" aria-label={`Decrease ${label}`} onClick={() => set(Math.max(0, value - 1))}>−</button>
      <input id={id} type="number" min={0} max={30} className="field w-12 text-center" value={value}
        onChange={(e) => set(Math.max(0, Math.min(30, Number(e.target.value) || 0)))} />
      <button className="btn-sq" aria-label={`Increase ${label}`} onClick={() => set(Math.min(30, value + 1))}>+</button>
    </div>
  </div>
);

export function Hud(p: Props) {
  return (
    <div className="hud-panel w-[290px] p-3 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="font-semibold text-[13px]">WireBoard</div>
        <div className={`status ${p.connected ? 'live' : ''}`}>{p.connected ? 'Live' : 'Reconnecting…'}</div>
      </div>
      <div className="text-[11px] text-[var(--muted)] truncate" title={p.root}>Focus: <span className="text-[var(--text)]">{p.focusLabel}</span></div>

      <div>
        <input className="field w-full" placeholder="Search nodes…" value={p.query} aria-label="Search nodes"
          onChange={(e) => p.setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && p.onSubmitSearch()} />
        {p.matchCount !== null && <div className="text-[11px] text-[var(--muted)] mt-1">{p.matchCount} {p.matchCount === 1 ? 'match' : 'matches'} · Enter to focus the first</div>}
      </div>

      <Stepper id="up" label="Upstream Depth" value={p.up} set={p.setUp} />
      <Stepper id="down" label="Downstream Depth" value={p.down} set={p.setDown} />
      <div className="text-[11px] text-[var(--muted)] -mt-2">Upstream = who depends on it (right). Downstream = what it depends on (left). Showing {p.shown} of {p.total} parsed nodes · click … to expand.</div>

      <div className="flex flex-col gap-1.5">
        <Toggle label="Show DI Wiring" on={p.showDI} set={p.setShowDI} />
        <Toggle label="Hierarchy cables" on={p.filters.hierarchy} set={(b) => p.setFilters({ ...p.filters, hierarchy: b })} />
        <Toggle label="Call cables" on={p.filters.calls} set={(b) => p.setFilters({ ...p.filters, calls: b })} />
        <Toggle label="Follow agent" on={p.follow} set={p.setFollow} />
      </div>

      <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
        <span>{p.cables} cables</span>
        <span className="flex gap-3"><button className="link" onClick={p.onRelayout}>Reset layout</button><button className="link" onClick={p.onHome}>Home</button></span>
      </div>
    </div>
  );
}
