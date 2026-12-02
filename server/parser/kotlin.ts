import type { Extracted, LanguagePlugin, SyntaxNode } from './types';
import type { RawDecl } from '../schema';
import { instBare, CONTROLLER_ANN, annotationNames, dropParens, findAll, firstParens, headerOf, leadIdent, looksUi, mergeParams, mkDecl, ownMembers, parseParams, refIdents, splitTop, stripAngles, typeNames, uniq } from './util';

const DECL = ['class_declaration', 'object_declaration'];
const PROVIDER = ['Provides', 'Binds'];
const COLON = /(?<!:):(?!:)/;

function funSignature(text: string): { name: string; params: string; sig: string } | null {
  const i = text.search(/\bfun\b/);
  if (i < 0) return null;
  const after = text.slice(i + 3);
  const nm = after.match(/^\s*(?:<[^>]*>\s*)?(?:[\w.]+\.)?(\w+)/);
  if (!nm) return null;
  const params = firstParens(after);
  const ret = after.slice(after.indexOf('(') + params.length + 2).match(/^\s*:\s*([^={\n]+)/)?.[1]?.trim();
  return { name: nm[1], params, sig: `${nm[1]}(${params.replace(/\s+/g, ' ').trim()})${ret ? ': ' + ret : ''}` };
}

function extract(root: SyntaxNode, src: string): Extracted {
  const decls: RawDecl[] = [];
  for (const n of findAll(root, DECL)) {
    const full = headerOf(n, src, ['class_body', 'enum_class_body']);
    const at = full.search(/\b(?:class|interface|object)\s+\w+/);
    const m = at < 0 ? null : full.slice(at).match(/^(class|interface|object)\s+(\w+)/);
    if (!m) continue;
    const [, keyword, name] = m;
    const head = full.slice(at);
    const mods = full.slice(0, at);
    const annotations = annotationNames(mods);

    const flat = dropParens(stripAngles(head)).replace(/^(?:class|interface|object)\s+\w+/, '');
    const colon = flat.search(COLON);
    const supers = colon >= 0 ? splitTop(flat.slice(colon + 1)).map(leadIdent).filter((x): x is string => !!x && x !== 'by') : [];
    const rest = stripAngles(head).replace(/^(?:class|interface|object)\s+\w+/, '');
    const paren = rest.indexOf('('), c2 = rest.search(COLON);
    const ctor = paren >= 0 && (c2 < 0 || paren < c2) ? firstParens(rest) : '';

    const props = ownMembers(n, ['property_declaration'], DECL).map((p) => parseParams(p.text.split('=')[0].replace(/^[\s\S]*?\b(?:val|var)\s+/, ''), 'colon')).flat();
    const methods: string[] = [], provides: string[] = [], calls: string[] = [];
    let methodCount = 0, entry: RawDecl['entry'];
    let extra: ReturnType<typeof parseParams> = [];
    for (const f of ownMembers(n, ['function_declaration'], DECL)) {
      const fs = funSignature(f.text);
      if (!fs) continue;
      methodCount++;
      const fm = f.children.find((c) => c.type === 'modifiers')?.text ?? '';
      if (annotationNames(fm).some((a) => PROVIDER.includes(a))) {
        const ret = f.text.split(/[{=]/)[0].match(/\)\s*:\s*([\w.]+)/);
        if (ret) provides.push(...typeNames(ret[1]));
        extra = extra.concat(parseParams(fs.params, 'colon'));
        provides.push(...[...f.text.matchAll(/\b([A-Z]\w*)\s*\(/g)].map((x) => x[1]));
      } else calls.push(...instBare(f.text));
      if (!/\bprivate\b/.test(fm)) methods.push(fs.sig);
    }
    calls.push(...instBare(src.slice(n.startIndex, n.endIndex).replace(full, '')));
    if (annotations.some((a) => CONTROLLER_ANN.has(a))) entry = 'controller';
    decls.push(mkDecl({
      name, language: 'kotlin', line: (n.children.find((c) => c.type === 'type_identifier' || c.type === 'simple_identifier')?.startPosition.row ?? n.startPosition.row) + 1,
      kind: keyword === 'interface' ? 'interface' : /\b(abstract|expect)\b/.test(mods) ? 'abstract' : 'class',
      supers, annotations, methods: uniq(methods), methodCount, dataHint: /\b(enum|annotation)\b/.test(mods),
      params: mergeParams(parseParams(ctor, 'colon'), extra, props), provides: uniq(provides), calls: uniq(calls), refs: refIdents(n.text),
      ui: looksUi(name, supers) || undefined, entry, expect: /\bexpect\b/.test(mods) || undefined, actual: /\bactual\b/.test(mods) || undefined,
    }));
  }

  for (const top of root.children) {
    if (top.type === 'function_declaration') {
      const fs = funSignature(top.text);
      const mods = top.children.find((c) => c.type === 'modifiers')?.text ?? '';
      if (!fs) continue;
      const composable = /@Composable\b/.test(mods);
      if (!composable && fs.name !== 'main') continue;
      decls.push(mkDecl({
        name: fs.name, language: 'kotlin', kind: 'function', line: top.startPosition.row + 1 + (mods ? mods.split('\n').length - 1 : 0),
        annotations: annotationNames(mods), params: parseParams(fs.params, 'colon'), calls: instBare(top.text), refs: refIdents(top.text),
        methodCount: 1, ui: composable || undefined, entry: composable ? undefined : 'main',
      }));
    } else if (top.type === 'property_declaration' && /=\s*module\s*[({]/.test(top.text)) {
      const nm = top.text.match(/\b(?:val|var)\s+(\w+)/)?.[1];
      if (nm) decls.push(mkDecl({ name: nm, language: 'kotlin', kind: 'function', line: top.startPosition.row + 1, di: true, methodCount: 1, provides: refIdents(top.text), calls: instBare(top.text), refs: [] }));
    }
  }
  const imports = [...src.matchAll(/^\s*import\s+([\w.]+?)(\.\*)?(?:\s+as\s+\w+)?\s*$/gm)].map((m) => ({ spec: m[1], names: m[2] ? [] : [m[1].split('.').pop()!] }));
  return { decls, imports, reexports: [] };
}

export const kotlinPlugin: LanguagePlugin = { id: 'kotlin', extensions: ['.kt', '.kts'], grammar: 'tree-sitter-kotlin.wasm', extract };
