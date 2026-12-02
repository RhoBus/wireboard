import type { Extracted, LanguagePlugin, SyntaxNode } from './types';
import type { RawDecl } from '../schema';
import { findAll, instantiations, leadIdent, mergeParams, mkDecl, parseParams, refIdents, stripQuotes, uniq } from './util';

const recv = (t: string) => t.replace(/[*\[\]]/g, ' ').trim().split(/\s+/).pop()?.replace(/\[.*$/, '') ?? '';

function extract(root: SyntaxNode): Extracted {
  const types = new Map<string, RawDecl>();
  const bodies = new Map<string, string>();
  for (const spec of findAll(root, ['type_spec'])) {
    const nm = spec.childForFieldName('name'), t = spec.childForFieldName('type');
    if (!nm || !t || !['struct_type', 'interface_type'].includes(t.type)) continue;
    const d = mkDecl({ name: nm.text, language: 'go', line: nm.startPosition.row + 1, kind: t.type === 'interface_type' ? 'interface' : 'class' });
    if (t.type === 'struct_type') {
      for (const f of findAll(t, ['field_declaration'])) {
        const ps = parseParams(f.text.replace(/`[^`]*`/g, '').replace(/\/\/.*$/gm, '').trim(), 'go');
        if (ps.length) d.params.push(...ps);
        else { const emb = leadIdent(f.text.replace(/^\*/, '')); if (emb) d.supers.push(emb); }   // embedded type
      }
    } else {
      for (const m of findAll(t, ['method_spec'])) {
        const mn = m.childForFieldName('name')?.text;
        if (mn) { d.methods.push(`${mn}${m.childForFieldName('parameters')?.text ?? '()'}${m.childForFieldName('result') ? ' ' + m.childForFieldName('result')!.text : ''}`.replace(/\s+/g, ' ')); d.methodCount++; }
      }
      for (const e of findAll(t, ['type_elem'])) { const emb = leadIdent(e.text); if (emb) d.supers.push(emb); }
    }
    d.refs = refIdents(spec.text);
    types.set(d.name, d); bodies.set(d.name, '');
  }

  const out: RawDecl[] = [];
  for (const fn of findAll(root, ['method_declaration', 'function_declaration'])) {
    const nm = fn.childForFieldName('name')?.text;
    if (!nm) continue;
    if (fn.type === 'method_declaration') {
      const owner = types.get(recv(fn.childForFieldName('receiver')?.text.replace(/^\(|\)$/g, '').split(/\s+/).slice(1).join(' ') ?? ''));
      if (!owner) continue;
      owner.methodCount++;
      bodies.set(owner.name, (bodies.get(owner.name) ?? '') + ' ' + fn.text);
      if (/^[A-Z]/.test(nm)) owner.methods.push(`${nm}${fn.childForFieldName('parameters')?.text ?? '()'}${fn.childForFieldName('result') ? ' ' + fn.childForFieldName('result')!.text : ''}`.replace(/\s+/g, ' '));
    } else if (/^New[A-Z]/.test(nm)) {
      const owner = types.get(nm.slice(3));
      if (owner) owner.params = mergeParams(parseParams(fn.childForFieldName('parameters')?.text ?? '', 'go'), owner.params);
    } else if (nm === 'main') {
      out.push(mkDecl({ name: 'main', language: 'go', kind: 'function', line: fn.startPosition.row + 1, entry: 'main', calls: instantiations(fn.text), refs: refIdents(fn.text), methodCount: 1 }));
    }
  }
  for (const d of types.values()) {
    const body = bodies.get(d.name) ?? '';
    out.push(mkDecl({ ...d, methods: uniq(d.methods), calls: instantiations(body), refs: uniq([...d.refs, ...refIdents(body)]) }));
  }

  const imports = findAll(root, ['import_spec']).map((n) => {
    const spec = stripQuotes(n.childForFieldName('path')?.text ?? '');
    return { spec, names: [] as string[] };
  }).filter((i) => i.spec);
  return { decls: out, imports, reexports: [] };
}

export const goPlugin: LanguagePlugin = { id: 'go', extensions: ['.go'], grammar: 'tree-sitter-go.wasm', extract };
