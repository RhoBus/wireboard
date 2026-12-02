import type { Extracted, LanguagePlugin, SyntaxNode } from './types';
import type { RawDecl } from '../schema';
import { instBare, annotationNames, findAll, leadIdent, mergeParams, mkDecl, ownMembers, parseParams, refIdents, uniq } from './util';

const DECL = ['class_declaration', 'protocol_declaration'];

function extract(root: SyntaxNode): Extracted {
  const decls: RawDecl[] = [];
  for (const n of findAll(root, DECL)) {
    const nm = n.childForFieldName('name');
    const kw = n.childForFieldName('declaration_kind')?.text ?? (n.type === 'protocol_declaration' ? 'protocol' : 'class');
    if (!nm || kw === 'extension') continue;
    const name = nm.text;
    const supers = n.children.filter((c) => c.type === 'inheritance_specifier').map((c) => leadIdent(c.text)).filter((x): x is string => !!x);
    const mods = n.children.find((c) => c.type === 'modifiers')?.text ?? '';
    const annotations = annotationNames(mods);

    let initParams = '', methodCount = 0, bodyText = '';
    const methods: string[] = [];
    for (const i of ownMembers(n, ['init_declaration'], DECL)) initParams += ',' + (i.text.split('{')[0].match(/init\??\s*\(([\s\S]*)\)/)?.[1] ?? '');
    const props = ownMembers(n, ['property_declaration'], DECL).map((p) => {
      const pn = p.text.match(/\b(?:let|var)\s+(\w+)/)?.[1];
      const ty = p.children.find((c) => c.type === 'type_annotation')?.text.replace(/^:\s*/, '');
      return pn && ty && !/^some\b/.test(ty) ? { name: pn, type: ty } : null;
    }).filter((x): x is { name: string; type: string } => !!x);
    for (const f of ownMembers(n, ['function_declaration', 'protocol_function_declaration'], DECL)) {
      const fn = f.childForFieldName('name')?.text;
      if (!fn) continue;
      methodCount++; bodyText += ' ' + f.text;
      if (/\bprivate\b/.test(f.text.split('func')[0])) continue;
      const head = f.text.split('{')[0].replace(/\s+/g, ' ').trim();
      methods.push(head.replace(/^[\s\S]*?\bfunc\s+/, '').replace(/^\s*/, ''));
    }
    const ui = supers.includes('View') || supers.includes('UIViewController') || /(Screen|View|Page)$/.test(name) && supers.length > 0;
    decls.push(mkDecl({
      name, language: 'swift', line: nm.startPosition.row + 1,
      kind: n.type === 'protocol_declaration' ? 'interface' : 'class', dataHint: kw === 'enum',
      supers, annotations, methods: uniq(methods), methodCount,
      params: mergeParams(parseParams(initParams, 'colon'), props), calls: instBare(bodyText), refs: refIdents(n.text),
      ui: ui || undefined, entry: annotations.includes('main') ? 'main' : undefined,
    }));
  }
  const imports = findAll(root, ['import_declaration']).map((n) => ({ spec: n.text.replace(/^import\s+(?:\w+\s+)?/, '').trim(), names: [] as string[] }));
  return { decls, imports, reexports: [] };
}

export const swiftPlugin: LanguagePlugin = { id: 'swift', extensions: ['.swift'], grammar: 'tree-sitter-swift.wasm', extract };
