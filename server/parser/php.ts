import type { Extracted, LanguagePlugin, SyntaxNode } from './types';
import type { RawDecl } from '../schema';
import { annotationNames, findAll, headerOf, instantiations, looksUi, mergeParams, mkDecl, ownMembers, parseParams, parseSupers, refIdents, uniq } from './util';

const DECL = ['class_declaration', 'interface_declaration', 'trait_declaration', 'enum_declaration'];

function extract(root: SyntaxNode, src: string): Extracted {
  const decls: RawDecl[] = [];
  for (const n of findAll(root, DECL)) {
    const nm = n.childForFieldName('name');
    if (!nm) continue;
    const name = nm.text;
    const header = headerOf(n, src, ['declaration_list', 'enum_declaration_list']);
    const kw = n.type === 'class_declaration' ? 'class' : 'interface';
    const supers = parseSupers(`${kw} ${name}${header.slice(header.indexOf(name) + name.length)}`, name);
    let ctor = '', methodCount = 0;
    const methods: string[] = [], calls: string[] = [];
    for (const m of ownMembers(n, ['method_declaration'], DECL)) {
      const mn = m.childForFieldName('name')?.text;
      if (!mn) continue;
      const params = (m.childForFieldName('parameters')?.text ?? '()').replace(/\s+/g, ' ');
      if (mn === '__construct') { ctor += ',' + params.replace(/^\(|\)$/g, ''); continue; }
      methodCount++; calls.push(...instantiations(m.text));
      if (!/\b(private|protected)\b/.test(m.text.split('function')[0])) methods.push(`${mn}${params}${m.childForFieldName('return_type') ? ': ' + m.childForFieldName('return_type')!.text.replace(/^:\s*/, '') : ''}`);
    }
    const props = ownMembers(n, ['property_declaration'], DECL).map((p) => {
      const pn = p.text.match(/\$(\w+)/)?.[1];
      const ty = p.text.replace(/\$[\s\S]*$/, '').replace(/\b(public|private|protected|static|readonly|var)\b/g, '').trim();
      return pn && ty ? { name: pn, type: ty } : null;
    }).filter((x): x is { name: string; type: string } => !!x);
    decls.push(mkDecl({
      name, language: 'php', line: nm.startPosition.row + 1,
      kind: n.type === 'interface_declaration' || n.type === 'trait_declaration' ? 'interface' : /\babstract\b/.test(header) ? 'abstract' : 'class',
      supers, annotations: annotationNames(header), methods: uniq(methods), methodCount, dataHint: n.type === 'enum_declaration',
      params: mergeParams(parseParams(ctor, 'c'), props), calls: uniq(calls), refs: refIdents(n.text),
      ui: looksUi(name, supers) || undefined, entry: /Controller$/.test(name) || supers.includes('Controller') ? 'controller' : undefined,
    }));
  }
  const imports = findAll(root, ['namespace_use_clause']).map((u) => {
    const spec = u.text.replace(/\s+as\s+\w+$/, '').replace(/^\\/, '').trim();
    return { spec, names: [spec.split('\\').pop()!] };
  });
  return { decls, imports, reexports: [] };
}

export const phpPlugin: LanguagePlugin = { id: 'php', extensions: ['.php'], grammar: 'tree-sitter-php.wasm', extract };
