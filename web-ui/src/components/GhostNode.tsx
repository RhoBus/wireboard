import { memo, useContext } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { LiveCtx } from '../lib/live';

export type GhostNodeT = Node<{ parentId: string; count: number; dir: 'up' | 'down' } & Record<string, unknown>, 'ghost'>;

/** End of a truncated cable: fades into "..." and expands that sub-tree on click. */
export const GhostNode = memo(function GhostNode({ data }: NodeProps<GhostNodeT>) {
  const { expand } = useContext(LiveCtx);
  return (
    <button className="ghost nodrag nopan" onClick={() => expand(data.parentId, data.dir)}
      title={`Expand ${data.count} hidden ${data.dir === 'up' ? 'dependent' : 'dependency'} ${data.count === 1 ? 'node' : 'nodes'}`}>
      {data.dir === 'up'
        ? <Handle type="target" position={Position.Left} className="ghost-pin" style={{ top: 15 }} isConnectable={false} />
        : <Handle type="source" position={Position.Right} className="ghost-pin" style={{ top: 15 }} isConnectable={false} />}
      <span className="ghost-dots">…</span>
      <span className="ghost-count">{data.count} more</span>
    </button>
  );
});
