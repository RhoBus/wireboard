import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NodeRole } from './schema';

/** Optional `wireboard.config.json` at the analyzed repository root. */
export interface WireboardConfig {
  /** extra extensions -> adapter id ('generic' or a built-in id such as 'typescript'). */
  extensions: Record<string, string>;
  ignore: string[];
  /** glob (matched on the relative path) or exact unit name -> role. */
  roles: Record<string, NodeRole>;
  /** extra module names/prefixes that mean "external I/O" (regex sources). */
  ioImports: string[];
  /** globs forced to ENTRYPOINT. */
  entrypoints: string[];
  /** distinct concrete units a function/class must instantiate to count as a composition root. */
  diThreshold: number;
}

export const CONFIG_FILE = 'wireboard.config.json';
const ROLES: NodeRole[] = ['INTERFACE', 'IMPLEMENTATION', 'DATASOURCE', 'DI_MODULE', 'USE_CASE', 'SERVICE', 'UI_SCREEN', 'ENTRYPOINT'];
export const defaultConfig = (): WireboardConfig => ({ extensions: {}, ignore: [], roles: {}, ioImports: [], entrypoints: [], diThreshold: 3 });

export function loadConfig(root: string, warn: (m: string) => void = () => {}): WireboardConfig {
  const cfg = defaultConfig();
  let raw: any;
  try { raw = JSON.parse(readFileSync(join(root, CONFIG_FILE), 'utf8')); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') warn(`${CONFIG_FILE}: ${(e as Error).message}`);
    return cfg;
  }
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const ext = (e: string) => (e.startsWith('.') ? e : `.${e}`).toLowerCase();
  if (Array.isArray(raw.extensions)) for (const e of strs(raw.extensions)) cfg.extensions[ext(e)] = 'generic';
  else if (raw.extensions && typeof raw.extensions === 'object') for (const [k, v] of Object.entries(raw.extensions)) if (typeof v === 'string') cfg.extensions[ext(k)] = v;
  cfg.ignore = strs(raw.ignore);
  cfg.ioImports = strs(raw.ioImports).filter((s) => { try { new RegExp(s); return true; } catch { warn(`${CONFIG_FILE}: bad ioImports regex "${s}"`); return false; } });
  cfg.entrypoints = strs(raw.entrypoints);
  if (raw.roles && typeof raw.roles === 'object') {
    for (const [k, v] of Object.entries(raw.roles)) {
      if (ROLES.includes(v as NodeRole)) cfg.roles[k] = v as NodeRole; else warn(`${CONFIG_FILE}: unknown role "${String(v)}" for "${k}"`);
    }
  }
  if (Number.isInteger(raw.diThreshold) && raw.diThreshold >= 2) cfg.diThreshold = raw.diThreshold;
  return cfg;
}
