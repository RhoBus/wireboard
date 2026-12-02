import { useEffect, useRef, useState } from 'react';
import type { SessionEvent, SessionInfo } from '@schema';
import { timeAgo } from '../lib/time';

interface Props {
  open: boolean; onClose: () => void;
  sessions: SessionInfo[]; selectedId: string | null; log: SessionEvent[]; running: boolean;
  onSelect: (id: string | null) => void; onSend: (prompt: string, permission: 'default' | 'acceptEdits') => void;
  onStop: () => void; onRefresh: () => void; onOpenFile: (file: string) => void;
}

const base = (f: string) => f.split('/').pop() ?? f;

function Entry({ e, onOpenFile }: { e: SessionEvent; onOpenFile: (f: string) => void }) {
  switch (e.kind) {
    case 'user': return <div className="msg user"><span className="msg-who">You</span>{e.text}</div>;
    case 'text': return <div className="msg"><span className="msg-who">Claude</span>{e.text}</div>;
    case 'tool': return (
      <div className="tool-row">
        <span className={`tool-dot ${e.mode}`} />
        <span className="tool-name">{e.name}</span>
        {e.file ? <button className="tool-file" onClick={() => onOpenFile(e.file!)} title={`Show ${e.file} on the canvas`}>{base(e.file)}</button>
          : e.detail && <span className="tool-detail">{e.detail}</span>}
      </div>
    );
    case 'result': return e.isError ? <div className="msg err">{e.text || 'The run ended with an error.'}</div>
      : <div className="msg-meta">Finished{e.costUsd ? ` · $${e.costUsd.toFixed(3)}` : ''}</div>;
    case 'error': return <div className="msg err">{e.message}</div>;
    default: return null;
  }
}

export function SessionsDrawer(p: Props) {
  const [prompt, setPrompt] = useState('');
  const [permission, setPermission] = useState<'default' | 'acceptEdits'>('default');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [p.log.length, p.open]);

  const submit = () => { const t = prompt.trim(); if (t && !p.running) { p.onSend(t, permission); setPrompt(''); } };

  return (
    <aside className={`drawer hud-panel ${p.open ? 'open' : ''}`} aria-hidden={!p.open} aria-label="Claude Sessions">
      <div className="flex items-center justify-between px-3 pt-3">
        <div className="font-semibold text-[13px]">Claude Sessions</div>
        <div className="flex gap-1">
          <button className="btn-text" onClick={p.onRefresh}>Refresh</button>
          <button className="btn-sq" aria-label="Close sessions" onClick={p.onClose}>×</button>
        </div>
      </div>

      <div className="sess-list">
        <button className={`sess ${p.selectedId === null ? 'sel' : ''}`} onClick={() => p.onSelect(null)}>
          <span className="sess-title">New session</span><span className="sess-meta">Starts a fresh conversation</span>
        </button>
        {p.sessions.map((s) => (
          <button key={s.id} className={`sess ${p.selectedId === s.id ? 'sel' : ''}`} onClick={() => p.onSelect(s.id)}>
            <span className="sess-title">{s.active && <i className="live-dot" title="Active now" />}{s.title}</span>
            <span className="sess-meta">{s.active ? 'Active now' : timeAgo(s.mtime)}</span>
          </button>
        ))}
        {!p.sessions.length && <div className="text-[11px] text-[var(--muted)] px-2 py-1">No earlier sessions found for this project.</div>}
      </div>

      <div className="sess-log" role="log" aria-live="polite">
        {!p.log.length && <div className="text-[12px] text-[var(--muted)]">{p.selectedId ? 'No messages to show yet.' : 'Write a prompt to start a session. Files Claude reads or edits light up on the canvas.'}</div>}
        {p.log.map((e, i) => <Entry key={i} e={e} onOpenFile={p.onOpenFile} />)}
        {p.running && <div className="msg-meta">Claude is working…</div>}
        <div ref={end} />
      </div>

      <div className="px-3 pb-3 flex flex-col gap-2">
        <textarea className="field w-full resize-none" rows={3} value={prompt} placeholder={p.selectedId ? 'Continue this session…' : 'Ask Claude…'}
          onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }} aria-label="Prompt" />
        <div className="flex items-center gap-2">
          <select className="field flex-1" value={permission} onChange={(e) => setPermission(e.target.value as 'default' | 'acceptEdits')} aria-label="Edit permissions">
            <option value="default">Edits need approval (blocked here)</option>
            <option value="acceptEdits">Auto-accept file edits</option>
          </select>
          {p.running ? <button className="btn-text" onClick={p.onStop}>Stop</button>
            : <button className="btn-text primary" onClick={submit} disabled={!prompt.trim()}>Send</button>}
        </div>
        <div className="text-[10.5px] text-[var(--muted)]">Ctrl/⌘ + Enter to send. Runs <span className="font-mono">claude -p --resume</span> in your project folder.</div>
      </div>
    </aside>
  );
}
