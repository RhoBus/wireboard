import { basename, extname } from 'node:path';
import type { ParsedFile, RawDecl } from '../schema';
import type { WireboardConfig } from '../config';
import type { LanguagePlugin } from './types';
import { Parser, loadLanguage } from './runtime';
import { genericExtract } from './generic';
import { javascriptPlugin, tsxPlugin, typescriptPlugin } from './typescript';
import { javaPlugin } from './java';
import { kotlinPlugin } from './kotlin';
import { pythonPlugin } from './python';
import { goPlugin } from './go';
import { rustPlugin } from './rust';
import { csharpPlugin } from './csharp';
import { swiftPlugin } from './swift';
import { phpPlugin } from './php';
import { instantiations, mkDecl, refIdents } from './util';

const byExt = new Map<string, LanguagePlugin>();
const byId = new Map<string, LanguagePlugin>();
const parsers = new Map<LanguagePlugin, Promise<InstanceType<typeof Parser>>>();

/** Extension point: register a tree-sitter adapter. Grammars are loaded lazily, on first use of that language. */
export function registerLanguage(plugin: LanguagePlugin) {
  byId.set(plugin.id, plugin);
  for (const ext of plugin.extensions) byExt.set(ext, plugin);
}
[typescriptPlugin, tsxPlugin, javascriptPlugin, javaPlugin, kotlinPlugin, pythonPlugin, goPlugin, rustPlugin, csharpPlugin, swiftPlugin, phpPlugin].forEach(registerLanguage);

/** Source extensions without a grammar adapter that still get nodes through the GenericFallbackAdapter. */
const GENERIC_DEFAULT = ['.rb', '.scala', '.dart', '.lua', '.c', '.h', '.cc', '.cpp', '.hpp', '.m', '.mm', '.ex', '.exs', '.zig', '.hs', '.ml', '.jl', '.groovy', '.vue', '.svelte'];
const SFC = new Set(['.vue', '.svelte']);

export const supportedExtensions = (cfg: WireboardConfig) => [...new Set([...byExt.keys(), ...GENERIC_DEFAULT, ...Object.keys(cfg.extensions)])];
export const adapterIds = () => [...byId.keys()];

async function parserFor(plugin: LanguagePlugin) {
  let p = parsers.get(plugin);
  if (!p) {
    p = loadLanguage(plugin.grammar).then((lang) => { const ps = new Parser(); ps.setLanguage(lang); return ps; });
    parsers.set(plugin, p);
  }
  return p;
}

async function astParse(plugin: LanguagePlugin, file: string, source: string): Promise<ParsedFile> {
  const parser = await parserFor(plugin);
  const tree = parser.parse(source);
  try {
    const x = plugin.extract(tree.rootNode, source, file);
    return { language: plugin.id, adapter: 'ast', ...x };
  } finally { tree.delete(); }
}

/** Vue / Svelte single-file components: the <script> block goes through the TS adapter; the file itself is a UI unit. */
async function sfc(file: string, source: string): Promise<ParsedFile> {
  const m = source.match(/<script\b([^>]*)>([\s\S]*?)<\/script>/);
  const script = m?.[2] ?? '';
  const offset = m ? source.slice(0, source.indexOf(m[0]) + m[0].indexOf('>') + 1).split('\n').length - 1 : 0;
  const plugin = /lang\s*=\s*["']ts["']/.test(m?.[1] ?? '') ? typescriptPlugin : javascriptPlugin;
  const inner = script ? await astParse(plugin, file, '\n'.repeat(offset) + script) : { language: plugin.id, adapter: 'ast' as const, decls: [], imports: [], reexports: [] };
  const comp = basename(file, extname(file)).replace(/(^|[-_])(\w)/g, (_, __, c: string) => c.toUpperCase());
  const tags = [...source.matchAll(/<([A-Z][A-Za-z0-9]+)\b/g)].map((x) => x[1]);
  const imported = inner.imports.flatMap((i) => i.names).filter((n) => /^[A-Z]/.test(n));
  const unit: RawDecl = mkDecl({
    name: comp, language: extname(file).slice(1), kind: 'function', line: 1, ui: true,
    calls: [], refs: [...new Set([...tags, ...imported, ...refIdents(script)])], methodCount: 1,
  });
  void instantiations;
  return { ...inner, language: extname(file).slice(1), decls: [...inner.decls.filter((d) => d.name !== comp), unit] };
}

/** AST (tree-sitter, grammar loaded on demand) when an adapter exists; otherwise, or on failure, the generic adapter. */
export async function parseSource(file: string, source: string, cfg: WireboardConfig): Promise<ParsedFile> {
  const ext = extname(file).toLowerCase();
  if (SFC.has(ext) && cfg.extensions[ext] !== 'generic') return sfc(file, source);
  const mapped = cfg.extensions[ext];
  const plugin = mapped && mapped !== 'generic' ? byId.get(mapped) : mapped === 'generic' ? undefined : byExt.get(ext);
  if (plugin) {
    try { return await astParse(plugin, file, source); }
    catch (e) { console.error(`[wireboard] ${plugin.id} adapter failed on ${file} (${(e as Error).message}); using generic fallback`); }
  }
  return genericExtract(source, file);
}
