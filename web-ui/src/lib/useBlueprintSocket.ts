import { useEffect, useRef, useState } from 'react';
import type { ServerMessage } from '@schema';

export function useBlueprintSocket(onMessage: (m: ServerMessage) => void) {
  const [connected, setConnected] = useState(false);
  const handler = useRef(onMessage);
  handler.current = onMessage;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false, retry = 500, timer = 0;
    const connect = () => {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      ws.onopen = () => { setConnected(true); retry = 500; };
      ws.onmessage = (e) => { try { handler.current(JSON.parse(e.data)); } catch { /* ignore malformed */ } };
      ws.onclose = () => {
        setConnected(false);
        if (!closed) timer = window.setTimeout(connect, (retry = Math.min(retry * 2, 5000)));
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); ws?.close(); };
  }, []);
  return connected;
}
