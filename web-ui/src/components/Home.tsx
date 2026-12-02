import { useEffect, useState } from 'react';
import type { IndexStatus, RecentFile, SearchHit } from '@schema';
import { timeAgo } from '../lib/time';

interface Props {
  recents: RecentFile[] | null; connected: boolean; loaded: boolean; status: IndexStatus | null; busy: boolean;
  onPick: (files: string[], name?: string) => void;
}

export function Home({ recents, connected, loaded, status, busy, onPick }: Props) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const query = q.trim();

  // Server-side search: file paths + declared symbol names. Nothing is parsed until you pick a result.
  useEffect(() => {
    if (!query) { setHits(null); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}`).then((r) => r.json()).then((h) => { if (!cancelled) setHits(h); }).catch(() => { if (!cancelled) setHits([]); });
    }, 160);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query]);

  const dir = (f: string) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '');
  return (
    <div className="absolute inset-0 grid place-items-center pointer-events-none z-[5]">
      <div className="home pointer-events-auto" aria-busy={busy}>
        <h1 className="home-title">WireBoard</h1>
        <p className="home-sub">Pick a class to see what it depends on and what depends on it.</p>
        <input autoFocus className="field home-search" placeholder="Search classes or files…" aria-label="Search classes or files" value={q}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && hits?.[0]) onPick([hits[0].file], hits[0].name); }} />

        {query ? (
          <ul className="home-list" aria-label="Search results">
            {hits === null && <li className="home-empty">{status?.symbols === 'ready' ? 'Searching…' : 'Building the symbol index (first search only)…'}</li>}
            {hits?.map((h) => (
              <li key={h.file + (h.name ?? '')}>
                <button className="home-row" onClick={() => onPick([h.file], h.name)}>
                  <span className="home-name">{h.name ?? h.file.split('/').pop()}</span>
                  <span className="home-meta">{h.file}</span>
                  <span className="home-when">{h.via === 'symbol' ? 'class' : 'file'}</span>
                </button>
              </li>
            ))}
            {hits?.length === 0 && <li className="home-empty">Nothing matches “{query}”.</li>}
          </ul>
        ) : (
          <>
            <h2 className="home-h2">Recently changed in Git</h2>
            {!loaded || !connected ? <div className="home-empty">{connected ? 'Listing project files…' : 'Connecting to the WireBoard server…'}</div>
              : status && status.total === 0 ? <div className="home-empty">No supported source files found. Add extensions or adjust ignores in wireboard.config.json.</div>
              : recents === null ? <div className="home-empty">Looking at Git…</div>
              : recents.length === 0 ? <div className="home-empty">No recent Git changes with classes in them. Search for a class to start.</div>
              : (
                <ul className="home-list">
                  {recents.map((r) => (
                    <li key={r.file}>
                      <button className="home-row" onClick={() => onPick([r.file])}>
                        <span className="home-name">{r.file.split('/').pop()}</span>
                        <span className="home-meta">{dir(r.file)}</span>
                        <span className="home-when">{r.source === 'uncommitted' ? 'Uncommitted' : timeAgo(r.time)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </>
        )}
        {status && <div className="home-foot">{status.total} files listed · {status.parsed} parsed (lazy)</div>}
      </div>
    </div>
  );
}
