import type { Extracted, LanguagePlugin, SyntaxNode } from './types';
import type { ImportRef, RawDecl } from '../schema';
import { findAll, instantiations, mergeParams, mkDecl, parseParams, refIdents, uniq } from './util';

function imports(root: SyntaxNode): ImportRef[] {
  const out: ImportRef[] = [];
  for (const n of findAll(root, ['use_declaration'])) {
    const m = n.text.match(/^(?:pub\s+)?use\s+([\w:]+?)(?:::\{([^}]*)\})?\s*;/);
    if (!m) continue;
    const spec = m[1].replace(/^(crate|self|super)::/, '');
    out.push({ spec, names: m[2] ? m[2].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean) : [spec.split('::').pop()!] });
  }
  return out;
}

function extract(root: SyntaxNode): Extracted {
  const types = new Map<string, RawDecl>();
  const bodies = new Map<string, string>();
  const decls: RawDecl[] = [];

  for (const n of findAll(root, ['struct_item', 'enum_item', 'trait_item'])) {
    const nm = n.childForFieldName('name');
    if (!nm) continue;
    const d = mkDecl({
      name: nm.text, language: 'rust', line: nm.startPosition.row + 1,
      kind: n.type === 'trait_item' ? 'interface' : 'class', dataHint: n.type === 'enum_item',
      params: n.type === 'struct_item' ? parseParams(findAll(n, ['field_declaration']).map((f) => f.text).join(','), 'colon') : [],
      refs: refIdents(n.text),
    });
    if (n.type === 'trait_item') {
      for (const f of findAll(n, ['function_signature_item', 'function_item'])) {
        d.methods.push(`${f.childForFieldName('name')?.text ?? ''}${(f.childForFieldName('parameters')?.text ?? '()').replace(/\s+/g, ' ').replace(/&?(?:mut\s+)?self,?\s*/, '')}${f.childForFieldName('return_type') ? ' -> ' + f.childForFieldName('return_type')!.text : ''}`);
        d.methodCount++;
      }
      const supers = n.text.split('{')[0].match(/:\s*([\w\s+]+)$/)?.[1];
      if (supers) d.supers.push(...supers.split('+').map((s) => s.trim()).filter(Boolean));
    }
    types.set(d.name, d); bodies.set(d.name, '');
  }
  for (const impl of findAll(root, ['impl_item'])) {
    const target = types.get((impl.childForFieldName('type')?.text ?? '').replace(/<.*$/, ''));
    if (!target) continue;
    const tr = impl.childForFieldName('trait')?.text.replace(/<.*$/, '');
    if (tr) target.supers.push(tr);
    for (const f of findAll(impl, ['function_item'])) {
      const fn = f.childForFieldName('name')?.text ?? '';
      target.methodCount++;
      bodies.set(target.name, (bodies.get(target.name) ?? '') + ' ' + f.text);
      const params = parseParams(f.childForFieldName('parameters')?.text ?? '', 'colon');
      if (fn === 'new' || fn.startsWith('with_') || fn === 'build') target.params = mergeParams(params, target.params);
      const isPub = /^pub\b/.test(f.text) || !!tr;
      if (isPub) target.methods.push(`${fn}${(f.childForFieldName('parameters')?.text ?? '()').replace(/\s+/g, ' ').replace(/&?(?:mut\s+)?self,?\s*/, '')}${f.childForFieldName('return_type') ? ' -> ' + f.childForFieldName('return_type')!.text : ''}`);
    }
  }
  for (const f of root.children.filter((c) => c.type === 'function_item')) {
    if (f.childForFieldName('name')?.text === 'main') decls.push(mkDecl({ name: 'main', language: 'rust', kind: 'function', line: f.startPosition.row + 1, entry: 'main', calls: instantiations(f.text), refs: refIdents(f.text), methodCount: 1 }));
  }
  for (const d of types.values()) {
    const body = bodies.get(d.name) ?? '';
    decls.push(mkDecl({ ...d, methods: uniq(d.methods), supers: uniq(d.supers), calls: instantiations(body), refs: uniq([...d.refs, ...refIdents(body)]) }));
  }
  return { decls, imports: imports(root), reexports: [] };
}

export const rustPlugin: LanguagePlugin = { id: 'rust', extensions: ['.rs'], grammar: 'tree-sitter-rust.wasm', extract };
