import type { Extracted, LanguagePlugin, SyntaxNode } from './types';
import type { RawDecl } from '../schema';
import { CONTROLLER_ANN, annotationNames, findAll, instantiations, leadIdent, looksUi, mergeParams, mkDecl, ownMembers, parseParams, refIdents, splitTop, stripAngles, uniq } from './util';

const DECL = ['class_declaration', 'interface_declaration', 'struct_declaration', 'record_declaration', 'record_struct_declaration', 'enum_declaration'];

function extract(root: SyntaxNode, src: string): Extracted {
  const decls: RawDecl[] = [];
  for (const n of findAll(root, DECL)) {
    const nm = n.childForFieldName('name');
    if (!nm) continue;
    const name = nm.text;
    const mods = n.children.filter((c) => c.type === 'modifier').map((c) => c.text).join(' ');
    const annotations = annotationNames('@' + n.children.filter((c) => c.type === 'attribute_list').map((c) => c.text.replace(/[\[\]]/g, '')).join(' @').replace(/,/g, ' @'));
    const supers = splitTop(stripAngles(n.children.find((c) => c.type === 'base_list')?.text.replace(/^:/, '') ?? '')).map(leadIdent).filter((x): x is string => !!x);

    let ctor = '', methodCount = 0, entry: RawDecl['entry'];
    const methods: string[] = [], calls: string[] = [];
    for (const c of ownMembers(n, ['constructor_declaration'], DECL)) ctor += ',' + (c.childForFieldName('parameters')?.text.replace(/^\(|\)$/g, '') ?? '');
    if (n.childForFieldName('parameters')) ctor += ',' + n.childForFieldName('parameters')!.text.replace(/^\(|\)$/g, '');   // primary constructors / records
    const fields = ownMembers(n, ['field_declaration', 'property_declaration'], DECL).map((f) => {
      const t = f.childForFieldName('type')?.text ?? f.children.find((c) => c.type === 'variable_declaration')?.childForFieldName('type')?.text ?? '';
      const nmv = f.childForFieldName('name')?.text ?? f.text.match(/(\w+)\s*(?:=[^;]*)?;?\s*$/)?.[1] ?? '';
      return t && nmv ? { name: nmv, type: t } : null;
    }).filter((x): x is { name: string; type: string } => !!x);
    for (const m of ownMembers(n, ['method_declaration'], DECL)) {
      const mn = m.childForFieldName('name')?.text;
      if (!mn) continue;
      methodCount++; calls.push(...instantiations(m.text));
      const mm = m.children.filter((c) => c.type === 'modifier').map((c) => c.text).join(' ');
      if (mn === 'Main' && /static/.test(mm)) entry = 'main';
      if (annotationNames('@' + m.children.filter((c) => c.type === 'attribute_list').map((c) => c.text.replace(/[\[\]]/g, '')).join(' @')).some((a) => /^Http/.test(a))) entry ??= 'controller';
      if (n.type === 'interface_declaration' || /\b(public|internal)\b/.test(mm)) methods.push(`${mn}${(m.childForFieldName('parameters')?.text ?? '()').replace(/\s+/g, ' ')}: ${m.childForFieldName('type')?.text ?? 'void'}`);
    }
    if (annotations.some((a) => CONTROLLER_ANN.has(a)) || /Controller$/.test(name) || supers.some((s) => /^Controller(Base)?$/.test(s))) entry ??= 'controller';
    decls.push(mkDecl({
      name, language: 'csharp', line: nm.startPosition.row + 1,
      kind: n.type === 'interface_declaration' ? 'interface' : /\babstract\b/.test(mods) ? 'abstract' : 'class',
      supers, annotations, methods: uniq(methods), methodCount, dataHint: n.type === 'enum_declaration',
      params: mergeParams(parseParams(ctor, 'c'), fields), calls: uniq(calls), refs: refIdents(n.text),
      ui: looksUi(name, supers) || undefined, entry,
    }));
  }
  const imports = findAll(root, ['using_directive']).map((u) => {
    const spec = u.text.replace(/^(?:global\s+)?using\s+(?:static\s+)?/, '').replace(/;\s*$/, '').trim();
    return { spec, names: [spec.split('.').pop()!] };
  }).filter((i) => !i.spec.includes('='));
  return { decls, imports, reexports: [] };
}

export const csharpPlugin: LanguagePlugin = { id: 'csharp', extensions: ['.cs'], grammar: 'tree-sitter-c_sharp.wasm', extract };
