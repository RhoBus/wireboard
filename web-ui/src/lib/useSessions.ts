import { useCallback, useRef, useState } from 'react';
import type { ServerMessage, SessionEvent, SessionInfo } from '@schema';

type SessionMsg = Extract<ServerMessage, { type: 'session' }>;
const J = { 'content-type': 'application/json', 'x-wireboard': '1' };

export function useSessions(onError: (m: string) => void) {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);   // null = new session
  const [log, setLog] = useState<SessionEvent[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const selRef = useRef<string | null>(null);
  const runRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try { const r = await fetch('/api/sessions'); if (r.ok) setSessions(await r.json()); else onError((await r.json()).error ?? 'Could not list sessions'); }
    catch { onError('Could not reach the WireBoard server.'); }
  }, [onError]);

  const select = useCallback(async (id: string | null) => {
    selRef.current = id; setSelectedId(id); setLog([]);
    if (!id) return;
    try { const r = await fetch(`/api/sessions/${id}`); if (r.ok && selRef.current === id) setLog(await r.json()); } catch { /* ignore */ }
  }, []);

  const send = useCallback(async (prompt: string, permission: 'default' | 'acceptEdits') => {
    const id = crypto.randomUUID();
    runRef.current = id; setRunId(id);
    setLog((l) => [...l, { kind: 'user', text: prompt }]);
    try {
      const r = await fetch('/api/sessions/run', { method: 'POST', headers: J, body: JSON.stringify({ runId: id, prompt, sessionId: selRef.current ?? undefined, permission }) });
      if (!r.ok) throw new Error((await r.json()).error ?? 'Run failed');
    } catch (e) {
      runRef.current = null; setRunId(null);
      setLog((l) => [...l, { kind: 'error', message: (e as Error).message }]);
      onError((e as Error).message);
    }
  }, [onError]);

  const stop = useCallback(() => { if (runRef.current) void fetch('/api/sessions/stop', { method: 'POST', headers: J, body: JSON.stringify({ runId: runRef.current }) }); }, []);

  const ingest = useCallback((m: SessionMsg) => {
    const e = m.event;
    if (m.source === 'run') {
      if (m.runId !== runRef.current) return;
      if (m.sessionId && !selRef.current) { selRef.current = m.sessionId; setSelectedId(m.sessionId); }
      if (e.kind === 'done') { runRef.current = null; setRunId(null); void refresh(); return; }
      if (e.kind !== 'init') setLog((l) => [...l, e]);
    } else if (m.sessionId && m.sessionId === selRef.current) {
      setLog((l) => [...l, e]);
    } else if (e.kind === 'user') void refresh();
  }, [refresh]);

  return { sessions, selectedId, log, running: !!runId, refresh, select, send, stop, ingest };
}
