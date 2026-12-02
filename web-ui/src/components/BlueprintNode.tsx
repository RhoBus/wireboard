import { memo, useContext, useEffect } from 'react';
import { Handle, Position, useUpdateNodeInternals, type Node, type NodeProps } from '@xyflow/react';
import type { GraphNode } from '@schema';
import { METHODS_SHOWN } from '../lib/graphModel';
import { LiveCtx } from '../lib/live';
import { ROLE } from '../lib/theme';

export type BPNode = Node<{ node: GraphNode } & Record<string, unknown>, 'blueprint'>;

export const BlueprintNode = memo(function BlueprintNode({ id, data, selected }: NodeProps<BPNode>) {
  const n = data.node;
  const live = useContext(LiveCtx);
  const updateInternals = useUpdateNodeInternals();
  const f = live.focus.get(n.id);
  const open = live.openMethods.has(n.id);
  const methods = live.methods.get(n.id);
  const dim = live.matches !== null && !live.matches.has(n.id);
  const match = live.matches !== null && live.matches.has(n.id);
  const ext = n.file.split('.').pop();
  const portSig = n.ports.map((p) => p.id).join('|');
  // Handles move when ports or the card size change: tell React Flow to re-measure them.
  useEffect(() => { updateInternals(id); }, [id, portSig, open, methods, updateInternals]);

  const cls = ['bp-node', selected && 'selected', dim && 'dim', match && 'match',
    f?.mode === 'edit' && 'agent-editing', f && f.mode !== 'edit' && 'active-focus'].filter(Boolean).join(' ');

  return (
    <div className={cls} style={{ ['--role' as string]: ROLE[n.role].color }}>
      {f && <div className="aura-tag">{f.mode === 'edit' ? 'Agent Editing' : 'Active Focus'}</div>}
      <Handle type="target" id="in-ref" position={Position.Left} className="pin pin-in" style={{ top: 17 }} isConnectable={false} />
      <Handle type="source" id="out-source" position={Position.Right} className="pin pin-out" style={{ top: 17 }} isConnectable={false} />
      <div className="bp-head">
        <span className="bp-badge">{n.role}</span>
        {ext && <span className="bp-ext">{ext}</span>}
      </div>
      <div className="bp-body">
        <div className="bp-title" title={n.name}>{n.name}</div>
        <div className="bp-file">{n.file ? `${n.file.split('/').pop()}:${n.line}` : 'agent flow'}</div>
        {n.description && <div className="bp-desc">{n.description}</div>}
        {n.supers.slice(0, 2).map((s) => <div className="bp-rel" key={s.name}><span>{s.kind}</span> {s.name}</div>)}
      </div>

      {n.ports.length > 0 && (
        <div className="bp-ports" role="list" aria-label="Dependencies">
          {n.ports.map((p) => (
            <div className="bp-port" role="listitem" key={p.id} title={`${p.name}: ${p.type}`}>
              <Handle type="target" id={`in-${p.id}`} position={Position.Left} className="pin pin-in pin-port" isConnectable={false} />
              <span className="bp-port-name">{p.name}</span>
              <span className="bp-port-type">{p.type}</span>
            </div>
          ))}
        </div>
      )}

      {n.methodCount > 0 && (
        <div className="bp-foot">
          <button className="bp-toggle nodrag nopan" aria-expanded={open} onClick={() => live.toggleMethods(n.id)}>
            <span aria-hidden>{open ? '▼' : '▶'}</span> {n.methodCount} {n.methodCount === 1 ? 'method' : 'methods'}
          </button>
        </div>
      )}
      {open && (
        <ul className="bp-methods">
          {!Array.isArray(methods) ? <li className="more">Loading…</li> : <>
            {methods.slice(0, METHODS_SHOWN).map((m) => <li key={m} title={m}>{m}</li>)}
            {methods.length > METHODS_SHOWN && <li className="more">+{methods.length - METHODS_SHOWN} more</li>}
          </>}
        </ul>
      )}
    </div>
  );
});
