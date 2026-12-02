import { basename, extname } from 'node:path';
import type { ImportRef, ParsedFile, RawDecl } from '../schema';
import { UI_SUFFIX, instantiations, leadIdent, mkDecl, parseSupers, refIdents, splitTop, uniq } from './util';

const DECL = /^[ \t]*(?:(?:export|public|private|protected|internal|abstract|final|open|sealed|static|data|pub|default|partial|extern|unsafe|inline|case)\s+)*(class|interface|struct|trait|protocol|enum|object|module|type|impl|actor|record|defmodule)\s+([A-Za-z_]\w*)([^\n]*)/;
const FN = /\b(?:def|fn|func|fun|function|sub|proc|defp)\s+([A-Za-z_]\w*[?!]?)\s*(\([^)]*\))?/g;
const IMPORTS: [RegExp, (m: RegExpMatchArray) => ImportRef | null][] = [
  [/^\s*import\s+(?:[\w*{},\s$]+\s+from\s+)?['"]([^'"]+)['"]/, (m) => ({ spec: m[1], names: [] })],
  [/^\s*from\s+([\w.]+)\s+import\s+([\w*, ]+)/, (m) => ({ spec: m[1], names: m[2].includes('*') ? [] : m[2].split(',').map((x) => x.trim()).filter(Boolean) })],
  [/^\s*(?:import|using|use|require|include|load|extern crate|@import)\s+(?:static\s+)?['"<(]?([\w.:/\\-]+)['">)]?/, (m) => ({ spec: m[1].replace(/;$/, ''), names: [] })],
  [/^\s*#\s*include\s+[<"]([^>"]+)[>"]/, (m) => ({ spec: m[1], names: [] })],
  [/\brequire(?:_relative)?\s*\(?\s*['"]([^'"]+)['"]/, (m) => ({ spec: m[1], names: [] })],
];

/**
 * GenericFallbackAdapter: no grammar needed. Works from imports and symbol references, so any text
 * language still produces nodes, supers and dependency edges (less precise than the AST adapters).
 */
export function genericExtract(src: string, file: string): ParsedFile {
  const lines = src.split('\n');
  const heads: { idx: number; kw: string; name: string; rest: string }[] = [];
  const imports: ImportRef[] = [];
  lines.forEach((line, idx) => {
    if (line.length > 400) return;
    const d = line.match(DECL);
    if (d && !/^\s*(?:\/\/|#|\*|--)/.test(line)) heads.push({ idx, kw: d[1], name: d[2], rest: d[3] });
    for (const [re, f] of IMPORTS) { const m = line.match(re); if (m) { const r = f(m); if (r?.spec) imports.push(r); break; } }
  });

  const decls: RawDecl[] = [];
  heads.forEach((h, i) => {
    if (h.kw === 'impl' || h.kw === 'type' && !/\b(struct|interface)\b/.test(h.rest)) return;
    const span = lines.slice(h.idx, (heads[i + 1]?.idx ?? lines.length)).join('\n');
    const header = lines[h.idx];
    const kind: RawDecl['kind'] = /^(interface|trait|protocol)$/.test(h.kw) || /\binterface\b/.test(h.rest) ? 'interface' : /\babstract\b/.test(header) ? 'abstract' : 'class';
    const supers = uniq([...parseSupers(`class ${h.name}${h.rest}`, h.name), ...splitTop((h.rest.match(/(?:<|:)\s*([A-Z][\w:.,\s<>]*)/)?.[1] ?? '').replace(/<[^<>]*>/g, '')).map(leadIdent).filter((x): x is string => !!x && /^[A-Z]/.test(x))]).filter((s) => s !== h.name);
    const methods = [...span.matchAll(FN)].map((m) => `${m[1]}${m[2] ?? '()'}`);
    const body = span.slice(header.length);
    const refs = refIdents(body);
    decls.push(mkDecl({
      name: h.name, language: `generic:${extname(file).slice(1)}`, line: h.idx + 1, kind,
      supers, methods: uniq(methods).slice(0, 60), methodCount: methods.length, dataHint: h.kw === 'enum',
      deps: refs.filter((r) => r !== h.name), calls: instantiations(body, true), refs,
      ui: UI_SUFFIX.test(h.name) || undefined,
      entry: /\bmain\b/.test(span) && /^(Main|Program|App|Application)$/.test(h.name) ? 'main' : /Controller$/.test(h.name) ? 'controller' : undefined,
    }));
  });
  // top-level `main` in module-style languages
  if (!decls.length && /^\s*(?:fn|func|def|function|int|void)\s+main\s*\(/m.test(src)) {
    decls.push(mkDecl({ name: basename(file, extname(file)), language: `generic:${extname(file).slice(1)}`, line: lines.findIndex((l) => /\bmain\s*\(/.test(l)) + 1, kind: 'function', entry: 'main', calls: instantiations(src), refs: refIdents(src), methodCount: 1 }));
  }
  return { language: `generic:${extname(file).slice(1)}`, adapter: 'generic', decls, imports, reexports: [] };
}
