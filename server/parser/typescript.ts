import type { Extracted, LanguagePlugin, SyntaxNode } from './types';
import type { ImportRef, RawDecl } from '../schema';
import { CONTROLLER_ANN, annotationNames, findAll, headerOf, instantiations, mergeParams, mkDecl, newExprs, ownMembers, parseParams, parseSupers, refIdents, stripQuotes, typeNames, uniq } from './util';

const DECL = ['class_declaration', 'abstract_class_declaration', 'interface_declaration'];
const BODY = ['class_body', 'interface_body', 'object_type'];
const JSX = ['jsx_element', 'jsx_self_closing_element', 'jsx_fragment'];

function imports(root: SyntaxNode): { imports: ImportRef[]; reexports: ImportRef[] } {
  const imports: ImportRef[] = [], reexports: ImportRef[] = [];
  for (const n of findAll(root, ['import_statement'])) {
    const spec = stripQuotes(n.childForFieldName('source')?.text ?? '');
    if (!spec) continue;
    const clause = n.text.replace(/^import\s+(type\s+)?/, '').split(/\s+from\s+/)[0];
    const names = /\*\s+as\b/.test(clause) || clause.startsWith("'") || clause.startsWith('"') ? []
      : (clause.match(/[A-Za-z_$][\w$]*/g) ?? []).filter((x) => x !== 'as' && x !== 'type');
    imports.push({ spec, names: uniq(names) });
  }
  for (const n of findAll(root, ['export_statement'])) {
    const spec = stripQuotes(n.childForFieldName('source')?.text ?? '');
    if (!spec) continue;
    const braces = n.text.match(/\{([^}]*)\}/)?.[1];
    reexports.push({ spec, names: braces ? braces.split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean) : [] });
  }
  return { imports, reexports };
}

/** Function components (JSX) and `main`; plain helper functions are not nodes. */
function functionUnits(root: SyntaxNode, language: string): RawDecl[] {
  const out: RawDecl[] = [];
  const consider = (name: string, node: SyntaxNode, params: string, line: number) => {
    const ui = findAll(node, JSX).length > 0;
    if (!ui && name !== 'main') return;
    const ps = parseParams(params, 'colon');
    const text = node.text;
    const hooks = [...text.matchAll(/\buse([A-Z]\w+)\s*\(/g)].map((m) => m[1]);
    out.push(mkDecl({
      name, line, language, kind: 'function', ui: ui || undefined, entry: name === 'main' ? 'main' : undefined,
      params: ps, calls: instantiations(text), refs: uniq([...refIdents(text), ...hooks]), methodCount: 1,
    }));
  };
  for (const top of root.children) {
    const n = top.type === 'export_statement' ? top.children.find((c) => ['function_declaration', 'lexical_declaration'].includes(c.type)) ?? top : top;
    if (n.type === 'function_declaration') {
      const nm = n.childForFieldName('name');
      if (nm) consider(nm.text, n, n.childForFieldName('parameters')?.text ?? '()', nm.startPosition.row + 1);
    } else if (n.type === 'lexical_declaration') {
      for (const d of n.children.filter((c) => c.type === 'variable_declarator')) {
        const nm = d.childForFieldName('name'), v = d.childForFieldName('value');
        if (!nm || !v) continue;
        const fn = findAll(v, ['arrow_function', 'function_expression', 'function'])[0] ?? (['arrow_function', 'function_expression'].includes(v.type) ? v : undefined);
        if (fn) consider(nm.text, d, fn.childForFieldName('parameters')?.text ?? `(${fn.childForFieldName('parameter')?.text ?? ''})`, nm.startPosition.row + 1);
      }
    }
  }
  return out;
}

function make(language: string) {
  return (root: SyntaxNode, src: string): Extracted => {
    const decls: RawDecl[] = [];
    for (const n of findAll(root, DECL)) {
      const nameNode = n.childForFieldName('name');
      if (!nameNode) continue;
      const name = nameNode.text;
      const header = headerOf(n, src, BODY);
      let decoText = header;
      if (n.parent?.type === 'export_statement') decoText = n.parent.children.filter((c) => c.type === 'decorator').map((c) => c.text).join(' ') + ' ' + header;
      const annotations = annotationNames(decoText);

      const methodNodes = ownMembers(n, ['method_definition', 'method_signature', 'abstract_method_signature'], DECL);
      const methods: string[] = [];
      let ctor = '', bodyText = '', methodCount = 0;
      for (const m of methodNodes) {
        const mName = m.childForFieldName('name')?.text;
        if (!mName) continue;
        if (mName === 'constructor') { ctor = m.childForFieldName('parameters')?.text ?? ''; continue; }
        bodyText += ' ' + m.text;
        methodCount++;
        if (/^(private|protected)\b/.test(m.text) || mName.startsWith('#') || mName.startsWith('_')) continue;
        const sig = (m.childForFieldName('parameters')?.text ?? '()') + (m.childForFieldName('return_type')?.text ?? '');
        methods.push(mName + sig.replace(/\s+/g, ' '));
      }
      const fields = ownMembers(n, ['public_field_definition'], DECL).map((f) => ({
        name: f.childForFieldName('name')?.text ?? '', type: (f.childForFieldName('type')?.text ?? '').replace(/^:\s*/, ''),
      })).filter((p) => p.name && p.type);
      const params = mergeParams(parseParams(ctor, 'colon'), fields);

      const isModule = annotations.some((a) => a === 'Module' || a === 'NgModule');
      decls.push(mkDecl({
        name, language, line: nameNode.startPosition.row + 1,
        kind: n.type === 'interface_declaration' ? 'interface' : n.type === 'abstract_class_declaration' ? 'abstract' : 'class',
        supers: parseSupers(header, name), annotations, methods: uniq(methods), methodCount, params,
        provides: isModule ? typeNames(decoText).filter((t) => !annotations.includes(t)) : [],
        calls: uniq([...newExprs(bodyText), ...instantiations(bodyText)]), refs: refIdents(n.text),
        ui: annotations.includes('Component') || undefined,
        entry: annotations.some((a) => CONTROLLER_ANN.has(a)) ? 'controller' : undefined,
      }));
    }
    decls.push(...functionUnits(root, language));
    return { decls, ...imports(root) };
  };
}

const mk = (id: string, extensions: string[], grammar: string): LanguagePlugin => ({ id, extensions, grammar, extract: make(id === 'javascript' ? 'javascript' : 'typescript') });
export const typescriptPlugin = mk('typescript', ['.ts', '.mts', '.cts'], 'tree-sitter-typescript.wasm');
export const tsxPlugin = mk('tsx', ['.tsx'], 'tree-sitter-tsx.wasm');
export const javascriptPlugin = mk('javascript', ['.js', '.jsx', '.mjs', '.cjs'], 'tree-sitter-javascript.wasm');
