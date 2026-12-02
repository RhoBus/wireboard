// Bundles everything into dist/ so the repo works as a Claude Code plugin with ZERO install step:
//   dist/server.mjs   – server + MCP (all npm deps inlined)
//   dist/grammars/    – tree-sitter wasm grammars + runtime
//   dist/web/         – built React UI
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { cp, mkdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
await rm('dist', { recursive: true, force: true });

console.log('› web-ui');
execSync('npm run build -w web-ui', { stdio: 'inherit' });

console.log('› server');
await build({
  entryPoints: ['server/index.ts'], outfile: 'dist/server.mjs',
  bundle: true, platform: 'node', format: 'esm', target: 'node18', logLevel: 'info',
  banner: { js: [
    "import { createRequire as __cr } from 'module';",
    "import { fileURLToPath as __fu } from 'url';",
    "import { dirname as __dn } from 'path';",
    'const require = __cr(import.meta.url); const __filename = __fu(import.meta.url); const __dirname = __dn(__filename);',
  ].join('\n') },
});

console.log('› grammars');
await mkdir('dist/grammars', { recursive: true });
const wts = dirname(require.resolve('web-tree-sitter/package.json'));
await cp(join(wts, 'tree-sitter.wasm'), 'dist/grammars/tree-sitter.wasm');
const out = join(dirname(require.resolve('tree-sitter-wasms/package.json')), 'out');
for (const g of ['typescript', 'tsx', 'javascript', 'java', 'kotlin', 'python', 'go', 'rust', 'c_sharp', 'swift', 'php']) {
  await cp(join(out, `tree-sitter-${g}.wasm`), `dist/grammars/tree-sitter-${g}.wasm`);
}
console.log('✓ dist/ ready');
