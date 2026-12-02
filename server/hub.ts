import { randomUUID } from 'node:crypto';
import { WebSocket, type WebSocketServer } from 'ws';
import type { ExplanationFlow, Graph, IndexStatus, ServerMessage, ToastLevel } from './schema';

export class Hub {
  private wss: WebSocketServer | null = null;
  private flows: ExplanationFlow[] = [];
  getGraph: () => Graph = () => ({ root: '', nodes: [], edges: [], generatedAt: 0 });

  getStatus: () => IndexStatus = () => ({ total: 0, parsed: 0, busy: false, symbols: 'idle', heapMb: 0 });

  attach(wss: WebSocketServer) {
    this.wss = wss;
    wss.on('connection', (ws) => {
      this.send(ws, { type: 'graph', graph: this.getGraph() });
      this.send(ws, { type: 'index', status: this.getStatus() });
      for (const flow of this.flows) this.send(ws, { type: 'flow', flow });
    });
  }
  private send(ws: WebSocket, m: ServerMessage) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); }
  broadcast(m: ServerMessage) { this.wss?.clients.forEach((c) => this.send(c, m)); }
  /** Terminates every WebSocket client and stops accepting new ones. */
  closeAll() {
    this.wss?.clients.forEach((c) => c.terminate());
    this.wss?.close();
  }
  get clientCount() { return this.wss?.clients.size ?? 0; }

  flow(flow: ExplanationFlow) {
    this.flows = [...this.flows.filter((f) => f.id !== flow.id), flow].slice(-5);
    this.broadcast({ type: 'flow', flow });
  }
  toast(message: string, level: ToastLevel = 'info') {
    this.broadcast({ type: 'toast', id: randomUUID(), message: message.slice(0, 240), level, ts: Date.now() });
  }
}
