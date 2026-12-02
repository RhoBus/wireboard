import type { Extracted, LanguagePlugin, SyntaxNode } from './types';
import type { RawDecl } from '../schema';
import { CONTROLLER_ANN, annotationNames, findAll, headerOf, instantiations, looksUi, mergeParams, mkDecl, ownMembers, parseParams, parseSupers, refIdents, typeNames, uniq } from './util';

const DECL = ['class_declaration', 'interface_declaration', 'record_declaration', 'enum_declaration'];
const PROVIDER = ['Provides', 'Binds', 'Bean'];

function extract(root: SyntaxNode, src: string): Extracted {
  const decls: RawDecl[] = [];
  for (const n of findAll(root, DECL)) {
    const nameNode = n.childForFieldName('name');
    if (!nameNode) continue;
    const name = nameNode.text;
    const header = headerOf(n, src, ['class_body', 'interface_body', 'enum_body']);
    const annotations = annotationNames(header);

    let ctor = '', methodCount = 0, entry: RawDecl['entry'];
    const provides: string[] = [], calls: string[] = [], methods: string[] = [], extraDeps: ReturnType<typeof parseParams> = [];
    for (const c of ownMembers(n, ['constructor_declaration', 'compact_constructor_declaration'], DECL)) ctor += ',' + (c.childForFieldName('parameters')?.text.replace(/^\(|\)$/g, '') ?? '');
    const fields = ownMembers(n, ['field_declaration'], DECL).map((f) => parseParams(`${f.childForFieldName('type')?.text ?? ''} ${f.text.match(/(\w+)\s*(?:=[^;]*)?;\s*$/)?.[1] ?? ''}`, 'c')).flat();
    for (const m of ownMembers(n, ['method_declaration'], DECL)) {
      const mName = m.childForFieldName('name')?.text;
      if (!mName) continue;
      methodCount++;
      const mods = m.children.find((c) => c.type === 'modifiers')?.text ?? '';
      const mAnn = annotationNames(mods);
      if (mName === 'main' && /\bstatic\b/.test(mods)) entry = 'main';
      if (mAnn.some((a) => PROVIDER.includes(a))) {
        provides.push(...typeNames(m.childForFieldName('type')?.text ?? ''), ...[...m.text.matchAll(/\bnew\s+([A-Z]\w*)/g)].map((x) => x[1]));
        extraDeps.push(...parseParams(m.childForFieldName('parameters')?.text ?? '', 'c'));
      } else calls.push(...instantiations(m.text));
      if (/\bprivate\b/.test(mods)) continue;
      methods.push(`${mName}${(m.childForFieldName('parameters')?.text ?? '()').replace(/\s+/g, ' ')}: ${m.childForFieldName('type')?.text ?? 'void'}`);
    }
    const supers = parseSupers(header, name);
    if (!entry && annotations.some((a) => CONTROLLER_ANN.has(a))) entry = 'controller';
    decls.push(mkDecl({
      name, language: 'java', line: nameNode.startPosition.row + 1,
      kind: n.type === 'interface_declaration' ? 'interface' : /\babstract\b/.test(header.split(/\b(?:class|record)\b/)[0]) ? 'abstract' : 'class',
      supers, annotations, methods: uniq(methods), methodCount, dataHint: n.type === 'enum_declaration',
      params: mergeParams(parseParams(ctor, 'c'), extraDeps, fields), provides: uniq(provides), calls: uniq(calls), refs: refIdents(n.text),
      ui: looksUi(name, supers) || undefined, entry,
    }));
  }
  const imports = [...src.matchAll(/^\s*import\s+(?:static\s+)?([\w.]+?)(\.\*)?\s*;/gm)].map((m) => ({ spec: m[1], names: m[2] ? [] : [m[1].split('.').pop()!] }));
  return { decls, imports, reexports: [] };
}

export const javaPlugin: LanguagePlugin = { id: 'java', extensions: ['.java'], grammar: 'tree-sitter-java.wasm', extract };
