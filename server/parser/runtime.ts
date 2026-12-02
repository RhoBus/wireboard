import Parser from 'web-tree-sitter';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(import.meta.url);

/** Looks for a wasm asset in: env override, next to the bundle, repo dist/, then node_modules (dev). */
function findAsset(file: string, pkg: string, sub: string): string {
  const candidates = [
    process.env.WIREBOARD_GRAMMARS && join(process.env.WIREBOARD_GRAMMARS, file),
    join(here, file),
    join(here, 'grammars', file),
    join(here, '..', 'dist', 'grammars', file),
    join(here, '..', '..', 'dist', 'grammars', file),
    join(here, '..', '..', 'dist', file),
  ].filter(Boolean) as string[];
  for (const c of candidates) if (existsSync(c)) return c;
  try {
    const p = join(dirname(req.resolve(`${pkg}/package.json`)), sub, file);
    if (existsSync(p)) return p;
  } catch { /* not installed (bundled mode) */ }
  throw new Error(`Cannot locate ${file}. Run "npm run build" or set WIREBOARD_GRAMMARS.`);
}

let ready: Promise<void> | null = null;
export function initParser(): Promise<void> {
  return (ready ??= Parser.init({
    locateFile: (name: string) => findAsset(name, 'web-tree-sitter', '.'),
  }));
}

const languages = new Map<string, Promise<Parser.Language>>();
export function loadLanguage(grammar: string): Promise<Parser.Language> {
  let p = languages.get(grammar);
  if (!p) {
    p = initParser().then(() => Parser.Language.load(findAsset(grammar, 'tree-sitter-wasms', 'out')));
    languages.set(grammar, p);
  }
  return p;
}

export { Parser };
