import type { IndexStatus } from '@schema';

/** Compact lazy-index indicator: green when idle, amber (pulsing) while parsing on demand. */
export function IndexChip({ status }: { status: IndexStatus | null }) {
  if (!status) return null;
  const tip = `${status.busy ? 'Parsing on demand…' : 'Idle'} · symbol index: ${status.symbols} · ${status.heapMb} MB heap`;
  return (
    <div className="chip" role="status" title={tip}>
      <i className={`chip-dot ${status.busy ? 'busy' : 'ok'}`} aria-hidden />
      <span>Lazy Index: {status.parsed}/{status.total} files parsed</span>
    </div>
  );
}
