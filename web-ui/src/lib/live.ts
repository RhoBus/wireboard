import { createContext } from 'react';
import type { FocusMode } from '@schema';
import type { Dir } from './graphModel';

export interface LiveCtxValue {
  focus: Map<string, { mode: FocusMode; until: number }>;
  matches: Set<string> | null;
  expand: (nodeId: string, dir: Dir) => void;
  openMethods: Set<string>;
  methods: Map<string, string[] | 'loading'>;
  toggleMethods: (nodeId: string) => void;
}
export const LiveCtx = createContext<LiveCtxValue>({ focus: new Map(), matches: null, expand: () => {}, openMethods: new Set(), methods: new Map(), toggleMethods: () => {} });
