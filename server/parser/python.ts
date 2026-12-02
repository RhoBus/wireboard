import { basename, extname } from 'node:path';
import type { Extracted, LanguagePlugin, SyntaxNode } from './types';
import type { ImportRef, RawDecl } from '../schema';
import { instBare, annotationNames, findAll, headerOf, leadIdent, mergeParams, mkDecl, ownMembers, parseParams, refIdents, splitTop, typeNames, uniq } from './util';

const DECL = ['class_definition'];
const INTERFACE_BASES = ['ABC', 'Protocol', 'ABCMeta'];
const ROUTE = /@\s*\w+(?:\.\w+)*\.(?:route|get|post|put|delete|patch|websocket|command|task|listener|on_event)\b|@\s*(?:app|router|bp)\b/;

function imports(root: SyntaxNode): ImportRef[] {
  const out: ImportRef[] = [];
  for (const n of findAll(root, ['import_from_statement', 'import_statement'])) {
    if (n.type === 'import_from_statement') {
      const m = n.text.match(/^from\s+(\.*[\w.]*)\s+import\s+([\s\S]+)$/);
      if (!m) continue;
      const list = m[2].replace(/[()\\]/g, '').split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean);
      out.push({ spec: m[1], names: list.includes('*') ? [] : list });
    } else {
      for (const part of n.text.replace(/^import\s+/, '').split(',')) { const s = part.trim().split(/\s+as\s+/)[0]; if (s) out.push({ spec: s, names: [] }); }
    }
  }
  return out;
}

function extract(root: SyntaxNode, src: string, file: string): Extracted {
  const decls: RawDecl[] = [];
  for (const n of findAll(root, DECL)) {
    const nameNode = n.childForFieldName('name');
    if (!nameNode) continue;
    const name = nameNode.text;
    const header = headerOf(n, src, ['block']);
    const bases = header.match(/class\s+\w+\s*\(([\s\S]*)\)\s*:/)?.[1] ?? '';
    const supers = splitTop(bases).filter((p) => !p.includes('=')).map(leadIdent).filter((x): x is string => !!x);
    const decorators = n.parent?.type === 'decorated_definition' ? n.parent.children.filter((c) => c.type === 'decorator').map((c) => c.text).join(' ') : '';

    const methods: string[] = [];
    let initParams = '', abstractMethods = 0, methodCount = 0, bodyText = '';
    for (const f of ownMembers(n, ['function_definition'], DECL)) {
      const fName = f.childForFieldName('name')?.text;
      if (!fName) continue;
      if (fName === '__init__') { initParams = f.childForFieldName('parameters')?.text ?? ''; bodyText += ' ' + f.text; continue; }
      if (f.parent?.type === 'decorated_definition' && /abstractmethod/.test(f.parent.text.split('def')[0])) abstractMethods++;
      if (fName.startsWith('__')) continue;
      methodCount++; bodyText += ' ' + f.text;
      if (fName.startsWith('_')) continue;
      const params = (f.childForFieldName('parameters')?.text ?? '()').replace(/^\(\s*(?:self|cls)\s*,?\s*/, '(').replace(/\s+/g, ' ');
      const ret = f.childForFieldName('return_type')?.text;
      methods.push(fName + params + (ret ? ` -> ${ret}` : ''));
    }
    const body = n.childForFieldName('body')?.text ?? '';
    const attrs = [...body.matchAll(/^ {4}(\w+)\s*:\s*([A-Za-z_][\w.\[\], ]*)/gm)].map((m) => ({ name: m[1], type: m[2].trim() }));
    const params = mergeParams(parseParams(initParams, 'colon'), attrs);

    const isContainer = supers.some((s) => /Container$/.test(s)) || /(Module|Container)$/.test(name);
    const isIface = supers.some((s) => INTERFACE_BASES.includes(s)) && (abstractMethods > 0 || supers.includes('Protocol'));
    decls.push(mkDecl({
      name, language: 'python', line: nameNode.startPosition.row + 1,
      kind: isIface ? 'interface' : abstractMethods > 0 ? 'abstract' : 'class',
      supers: supers.filter((s) => !INTERFACE_BASES.includes(s) && s !== 'object'),
      annotations: annotationNames(decorators), methods: uniq(methods), methodCount, params,
      dataHint: supers.some((x) => /^(Enum|IntEnum|StrEnum|Flag|IntFlag|NamedTuple|TypedDict)$/.test(x)),
      provides: isContainer ? typeNames(body).filter((t) => t !== name) : [],
      calls: instBare(bodyText), refs: refIdents(n.text),
    }));
  }

  // Route handlers and `main` are entry points; helper functions are not nodes.
  for (const f of findAll(root, ['function_definition'])) {
    if (f.parent?.type !== 'module' && f.parent?.type !== 'decorated_definition') continue;
    if (f.parent.type === 'decorated_definition' && f.parent.parent?.type !== 'module') continue;
    const nm = f.childForFieldName('name');
    if (!nm) continue;
    const decos = f.parent.type === 'decorated_definition' ? f.parent.children.filter((c) => c.type === 'decorator').map((c) => c.text).join('\n') : '';
    const route = ROUTE.test(decos);
    if (!route && nm.text !== 'main') continue;
    decls.push(mkDecl({
      name: nm.text, language: 'python', kind: 'function', line: nm.startPosition.row + 1, entry: route ? 'route' : 'main',
      params: parseParams(f.childForFieldName('parameters')?.text ?? '', 'colon'),
      calls: instBare(f.text), refs: refIdents(f.text), methodCount: 1,
    }));
  }
  if (/^if\s+__name__\s*==\s*['"]__main__['"]/m.test(src) && !decls.some((d) => d.entry === 'main')) {
    const g = findAll(root, ['if_statement']).find((x) => /__name__/.test(x.text.slice(0, 60)));
    decls.push(mkDecl({ name: basename(file, extname(file)), language: 'python', kind: 'function', line: (g?.startPosition.row ?? 0) + 1, entry: 'main', calls: instBare(g?.text ?? ''), refs: refIdents(g?.text ?? ''), methodCount: 1 }));
  }
  return { decls, imports: imports(root), reexports: [] };
}

export const pythonPlugin: LanguagePlugin = { id: 'python', extensions: ['.py'], grammar: 'tree-sitter-python.wasm', extract };
