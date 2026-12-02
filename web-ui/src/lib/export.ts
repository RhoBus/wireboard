import { getBezierPath, Position, type Edge, type Node } from '@xyflow/react';
import type { GraphNode } from '@schema';
import { GHOST_W, NODE_W, PIN_Y, heightOf } from './graphModel';
import { ROLE, cableStyle } from './theme';

export type HandleLookup = (nodeId: string, handleId: string | null | undefined, side: 'source' | 'target') => { x: number; y: number } | null;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const MONO = "ui-monospace, 'JetBrains Mono', Consolas, monospace";
const SANS = "'Segoe UI', system-ui, -apple-system, sans-serif";
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

const STYLE = `
@keyframes cable-flow { to { stroke-dashoffset: -22; } }
.flow { fill: none; stroke-width: 3.2; stroke-linecap: round; stroke-dasharray: 1 21; animation: cable-flow 1.1s linear infinite; }
.flow.rev { animation-direction: reverse; }
@media (prefers-reduced-motion: reduce) { .flow { animation: none; } }`;

/** Self-contained SVG: styles and @keyframes are embedded so flow animation survives export. Methods stay collapsed. */
export function buildSvg(nodes: Node[], edges: Edge[], lookup: HandleLookup): string {
  const box = new Map(nodes.map((n) => {
    const d = n.data as { node?: GraphNode };
    const ghost = n.type === 'ghost';
    const w = ghost ? GHOST_W : n.measured?.width ?? NODE_W;
    const h = ghost ? 30 : n.measured?.height ?? (d.node ? heightOf(d.node) : 40);
    return [n.id, { x: n.position.x, y: n.position.y, w, h, n }] as const;
  }));
  const pad = 80;
  const minX = Math.min(...[...box.values()].map((b) => b.x)) - pad, minY = Math.min(...[...box.values()].map((b) => b.y)) - pad;
  const maxX = Math.max(...[...box.values()].map((b) => b.x + b.w)) + pad, maxY = Math.max(...[...box.values()].map((b) => b.y + b.h)) + pad;
  const W = maxX - minX, H = maxY - minY;

  const defs = Object.entries(ROLE).map(([r, v]) =>
    `<linearGradient id="h-${r}" x1="0" x2="1"><stop offset="0" stop-color="${v.color}" stop-opacity=".5"/><stop offset="1" stop-color="${v.color}" stop-opacity=".06"/></linearGradient>`).join('');

  let cables = '', labels = '';
  edges.forEach((e, i) => {
    const s = box.get(e.source), t = box.get(e.target);
    if (!s || !t) return;
    const d = (e.data ?? {}) as { kind: never; label?: string; reverse?: boolean; flow?: boolean };
    const style = cableStyle(d.kind ?? 'uses', d.flow);
    const sp = lookup(e.source, e.sourceHandle, 'source') ?? { x: s.x + s.w, y: s.y + PIN_Y };
    const tp = lookup(e.target, e.targetHandle, 'target') ?? { x: t.x, y: t.y + PIN_Y };
    const [path, lx, ly] = getBezierPath({ sourceX: sp.x, sourceY: sp.y, sourcePosition: Position.Right, targetX: tp.x, targetY: tp.y, targetPosition: Position.Left });
    if (e.type === 'fade') {
      const fadeIn = !!(e.data as { fadeIn?: boolean } | undefined)?.fadeIn;
      cables += `<linearGradient id="f${i}" gradientUnits="userSpaceOnUse" x1="${sp.x}" y1="0" x2="${tp.x}" y2="0"><stop offset="0" stop-color="${style.color}" stop-opacity="${fadeIn ? 0 : 0.9}"/><stop offset="1" stop-color="${style.color}" stop-opacity="${fadeIn ? 0.9 : 0}"/></linearGradient>`;
      cables += `<path d="${path}" fill="none" stroke="url(#f${i})" stroke-width="2" stroke-dasharray="6 6"/>`;
      return;
    }
    cables += `<path d="${path}" fill="none" stroke="${style.color}" stroke-width="2" ${style.dashed ? 'stroke-dasharray="9 6"' : ''} opacity=".85"/>`;
    cables += `<path d="${path}" class="flow${d.reverse ? ' rev' : ''}" stroke="${style.color}"/>`;
    if (d.label) {
      const w = d.label.length * 6.2 + 14;
      labels += `<g transform="translate(${lx},${ly})"><rect x="${-w / 2}" y="-10" width="${w}" height="20" rx="10" fill="#131315" stroke="${style.color}"/><text text-anchor="middle" y="4" font-size="11" font-family="${MONO}" fill="${style.color}">${esc(d.label)}</text></g>`;
    }
  });

  let body = '';
  for (const { x, y, w, h, n } of box.values()) {
    if (n.type === 'ghost') { body += `<text x="${x + 6}" y="${y + 22}" font-size="22" fill="#8c8c94" font-family="${SANS}">… ${(n.data as { count: number }).count} more</text>`; continue; }
    const g = (n.data as { node: GraphNode }).node;
    const c = ROLE[g.role].color;
    const badgeW = g.role.length * 6.6 + 14;
    body += `<g transform="translate(${x},${y})">
<rect width="${w}" height="${h}" rx="6" fill="#1f1f22" stroke="#3b3b42"/>
<path d="M0 6a6 6 0 0 1 6-6h${w - 12}a6 6 0 0 1 6 6v24H0z" fill="url(#h-${g.role})"/>
<rect x="9" y="7" width="${badgeW}" height="17" rx="3" fill="${c}"/>
<text x="${9 + badgeW / 2}" y="19.5" text-anchor="middle" font-size="10" font-weight="700" fill="#0b0b0d" font-family="${SANS}">${g.role}</text>
<circle cx="0" cy="${PIN_Y}" r="6" fill="#0e0e10" stroke="${c}" stroke-width="2"/><circle cx="${w}" cy="${PIN_Y}" r="6" fill="${c}" stroke="#0e0e10" stroke-width="2"/>
<text x="12" y="52" font-size="14" font-weight="600" fill="#ececf0" font-family="${SANS}">${esc(clip(g.name, 30))}</text>
<text x="12" y="68" font-size="11" fill="#8c8c94" font-family="${MONO}">${esc(g.file ? `${g.file.split('/').pop()}:${g.line}` : 'agent flow')}</text>`;
    let yy = 90;
    for (const s of g.supers.slice(0, 2)) { body += `<text x="12" y="${yy}" font-size="11" fill="#b8b8c0" font-family="${SANS}">${s.kind} ${esc(s.name)}</text>`; yy += 18; }
    if (g.description) { body += `<text x="12" y="${yy}" font-size="11" fill="#b8b8c0" font-family="${SANS}">${esc(clip(g.description, 44))}</text>`; yy += 22; }
    // one input port per dependency, positioned where React Flow actually placed its handle
    g.ports.forEach((p, i) => {
      const hp = lookup(n.id, `in-${p.id}`, 'target');
      const py = hp ? hp.y - y : yy + 14 + i * 22;
      body += `<circle cx="0" cy="${py}" r="5" fill="#0e0e10" stroke="${c}" stroke-width="2"/><text x="12" y="${py + 4}" font-size="11.5" font-weight="600" fill="#e6e6ea" font-family="${SANS}">${esc(clip(p.name, 18))}</text><text x="${w - 12}" y="${py + 4}" text-anchor="end" font-size="11" fill="#8c8c94" font-family="${MONO}">${esc(clip(p.type, 22))}</text>`;
    });
    if (g.methodCount) body += `<text x="14" y="${h - 11}" font-size="11.5" fill="#8c8c94" font-family="${SANS}">▶ ${g.methodCount} ${g.methodCount === 1 ? 'method' : 'methods'}</text>`;
    body += '</g>';
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${W} ${H}" width="${W}" height="${H}">
<style>${STYLE}</style>
<defs>${defs}
<pattern id="g1" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="#fff" stroke-opacity=".035"/></pattern>
<pattern id="g2" width="120" height="120" patternUnits="userSpaceOnUse"><path d="M120 0H0V120" fill="none" stroke="#fff" stroke-opacity=".07" stroke-width="1.5"/></pattern></defs>
<rect x="${minX}" y="${minY}" width="${W}" height="${H}" fill="#131315"/>
<rect x="${minX}" y="${minY}" width="${W}" height="${H}" fill="url(#g1)"/><rect x="${minX}" y="${minY}" width="${W}" height="${H}" fill="url(#g2)"/>
${cables}${body}${labels}
</svg>`;
}

export function downloadSvg(nodes: Node[], edges: Edge[], lookup: HandleLookup, filename = 'wireboard.svg') {
  const blob = new Blob([buildSvg(nodes, edges, lookup)], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
