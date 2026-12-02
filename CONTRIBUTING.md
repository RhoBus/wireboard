# Contributing

The most useful contribution is a **new language parser**. A parser is one file of ~50 lines.

## Add a language

Two levels, pick the cheapest that works:

**0. No code.** Add the extension to `wireboard.config.json` (`"extensions": [".ext"]`) and the `GenericFallbackAdapter` gives you nodes, supertypes and reference edges from imports and symbols.

**1. A tree-sitter adapter** (~60 lines):

1. Check the grammar exists in `node_modules/tree-sitter-wasms/out/` (e.g. `tree-sitter-zig.wasm`). Dump its AST to learn node and field names: load it with `loadLanguage()` from `server/parser/runtime.ts` and walk `tree.rootNode`.
2. Create `server/parser/<lang>.ts` exporting a `LanguagePlugin` whose `extract` returns `{ decls, imports, reexports }`:

   ```ts
   import type { Extracted, LanguagePlugin, SyntaxNode } from './types';
   import { findAll, mkDecl, parseParams, parseSupers, refIdents, instantiations } from './util';

   function extract(root: SyntaxNode, src: string): Extracted {
     const decls = findAll(root, ['class_declaration']).map((n) => {
       const nameNode = n.childForFieldName('name')!;
       return mkDecl({
         name: nameNode.text, language: 'mylang', line: nameNode.startPosition.row + 1,   // exact line of the name
         kind: 'class',                        // 'interface' | 'abstract' | 'class' | 'function'
         supers: parseSupers(src.slice(n.startIndex, n.endIndex).split('{')[0], nameNode.text),
         params: parseParams('(repo: UserRepo, api: Api)', 'colon'),   // ctor params / fields -> input ports
         methods: [], methodCount: 0,          // public signatures; ALL methods counted (data-only detection)
         calls: instantiations(n.text), refs: refIdents(n.text),
         ui: false, entry: undefined,          // visual component? 'main' | 'controller' | 'route'?
       });
     });
     return { decls, imports: [{ spec: 'a/b', names: ['B'] }], reexports: [] };
   }
   export const myLangPlugin: LanguagePlugin = { id: 'mylang', extensions: ['.ml'], grammar: 'tree-sitter-mylang.wasm', extract };
   ```

3. Register it in `server/parser/index.ts` (the array of plugins, or `registerLanguage()`).
4. Ship the grammar: add its name to the list in `scripts/build.mjs`.
5. Add a sample under `examples/demo/<lang>/` and verify with `npm run typecheck && npm run build`, then focus a file in the canvas.

What the extractor must provide, and what it must not:
- Return **every relevant declaration** in the file, interface and implementation alike. Do not filter data types yourself: `graph.ts` drops passive data holders (`methodCount === 0`, no calls into the project) and keeps anything with `ui`, `entry`, `di` or `kind: 'function'`.
- Set `ui` for visual components and `entry` for controllers, routes and `main`. Return top-level UI functions (Compose, React components) as `kind: 'function'` units.
- `imports` drive I/O detection (`resolve.ts` → `isIoImport`), dependency resolution and "nobody imports this" roots. `reexports` make barrel files transparent.
- Roles are language-independent and live in `server/graph.ts`; extend the I/O list in `server/resolve.ts`.

## Other areas

- `web-ui/`: React + `@xyflow/react` + Tailwind. All UI strings are English.
- `server/graph.ts`: topology-based role rules and edge rules. Add a case plus a demo file.
- `server/project.ts` / `server/symbols.ts`: the lazy index. Keep startup free of file reads.
- `server/ide-bridge.ts`: IDE detection and launch arguments.

## Pull requests

- Keep PRs focused and run `npm run typecheck`, `npm run build` and `node scripts/smoke-test.mjs` before opening one. A PR template loads automatically.
- **Do not commit `dist/`.** It is generated: after your PR is merged, the *Build dist* workflow rebuilds it from source and commits it to `main`. CI rejects PRs that modify `dist/` (maintainers can bypass with the `dist-ok` label), because compiled output cannot be reviewed against the source.
- Startup must stay lazy: no file contents are read until a file is searched, focused or expanded.
- Do not grow the MCP tool descriptions or the skill without a strong reason; they cost tokens in every session.
- Releases are cut by maintainers with `node scripts/bump-version.mjs X.Y.Z` followed by a `vX.Y.Z` tag (see the README).
