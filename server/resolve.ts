import { posix } from 'node:path';
import type { ParsedFile } from './schema';

const EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.kt', '.java', '.go', '.rs', '.cs', '.swift', '.php', '.vue', '.svelte', '.rb', '.scala', '.dart', '.lua', '.c', '.h', '.cpp', '.hpp', '.ex', '.zig'];
const noExt = (p: string) => p.replace(/\.[^./]+$/, '');
export const isBarrelPath = (p: string) => /(^|\/)(index\.[jt]sx?|mod\.rs|__init__\.py)$/.test(p);

export class PathIndex {
  paths = new Set<string>();
  byBase = new Map<string, string[]>();
  byDir = new Map<string, string[]>();
  constructor(paths: Iterable<string> = []) { for (const p of paths) this.add(p); }
  add(p: string) {
    if (this.paths.has(p)) return;
    this.paths.add(p);
    const base = posix.basename(noExt(p)), dir = posix.dirname(p);
    (this.byBase.get(base) ?? this.byBase.set(base, []).get(base)!).push(p);
    (this.byDir.get(dir) ?? this.byDir.set(dir, []).get(dir)!).push(p);
  }
  remove(p: string) {
    if (!this.paths.delete(p)) return;
    const prune = (m: Map<string, string[]>, k: string) => { const l = m.get(k)?.filter((x) => x !== p); l?.length ? m.set(k, l) : m.delete(k); };
    prune(this.byBase, posix.basename(noExt(p))); prune(this.byDir, posix.dirname(p));
  }
}

/** Maps an import specifier to project files ([] when it points outside the project). */
export function resolveImport(spec: string, from: string, idx: PathIndex): string[] {
  if (!spec) return [];
  const dir = posix.dirname(from);
  const probe = (t: string): string[] => {
    const hits: string[] = [];
    const bases = [t, t.replace(/\.(m|c)?jsx?$/, '')];
    for (const b of bases) {
      if (idx.paths.has(b)) hits.push(b);
      for (const e of EXTS) { if (idx.paths.has(b + e)) hits.push(b + e); }
      for (const e of EXTS) { if (idx.paths.has(`${b}/index${e}`)) hits.push(`${b}/index${e}`); }
      if (idx.paths.has(`${b}/mod.rs`)) hits.push(`${b}/mod.rs`);
      if (idx.paths.has(`${b}/__init__.py`)) hits.push(`${b}/__init__.py`);
      if (hits.length) break;
    }
    return [...new Set(hits)].slice(0, 5);
  };

  if (spec.startsWith('./') || spec.startsWith('../')) return probe(posix.normalize(posix.join(dir, spec)));
  if (/^\.+[\w.]*$/.test(spec)) {                      // Python relative: .mod / ..pkg.mod / .
    const dots = spec.match(/^\.+/)![0].length;
    let base = dir;
    for (let i = 1; i < dots; i++) base = posix.dirname(base);
    const rest = spec.slice(dots).split('.').filter(Boolean).join('/');
    return rest ? probe(posix.join(base, rest)) : probe(base);
  }

  const tokens = spec.replace(/^(crate|self|super)::/, '').split(/::|[.\\/]/).filter(Boolean);
  const bySuffix = (tk: string[]) => {
    const suffix = tk.join('/');
    return (idx.byBase.get(tk[tk.length - 1]) ?? []).filter((c) => noExt(c) === suffix || noExt(c).endsWith('/' + suffix)).slice(0, 10);
  };
  if (tokens.length) {
    let hit = bySuffix(tokens);
    if (!hit.length && tokens.length > 1) hit = bySuffix(tokens.slice(0, -1));   // member imports (Java static, Rust items)
    if (hit.length) return hit;
  }
  if (spec.includes('/')) {                              // package imports (Go): directory suffix
    const segs = spec.split('/');
    for (const n of [2, 1]) {
      const suffix = segs.slice(-n).join('/');
      if (!suffix) continue;
      const dirs = [...idx.byDir.keys()].filter((d) => d === suffix || d.endsWith('/' + suffix));
      const files = dirs.flatMap((d) => idx.byDir.get(d)!).slice(0, 30);
      if (files.length && dirs.length <= 2) return files;
    }
  }
  return [];
}

/** Follows `export * from` / `export { X } from` chains so barrel files are transparent. Parsed files only. */
export function expandBarrel(fs: string[], names: string[], files: Map<string, ParsedFile>, idx: PathIndex, depth = 0): string[] {
  const out: string[] = [];
  for (const f of fs) {
    const pf = files.get(f);
    if (pf && pf.reexports.length && pf.decls.length === 0 && depth < 5) {
      for (const re of pf.reexports) {
        if (re.names.length && names.length && !re.names.some((n) => names.includes(n))) continue;
        out.push(...expandBarrel(resolveImport(re.spec, f, idx), names, files, idx, depth + 1));
      }
    } else out.push(f);
  }
  return [...new Set(out)];
}

const IO_PATTERNS = [
  /^(?:node:)?(?:fs|fs\/promises|http|https|http2|net|child_process|dgram)$/, /^(?:axios|node-fetch|got|superagent|undici|ky|cross-fetch|ws|socket\.io.*)$/,
  /^(?:pg|mysql2?|sqlite3|better-sqlite3|mongodb|mongoose|redis|ioredis|knex|sequelize|typeorm|@prisma\/client|prisma|drizzle-orm.*|kysely)$/,
  /^(?:firebase(?:-admin)?(?:\/.*)?|@firebase\/.*|@supabase\/.*|@aws-sdk\/.*|aws-sdk|@google-cloud\/.*|@azure\/.*|kafkajs|amqplib|nodemailer|stripe)$/,
  /^(?:requests|httpx|urllib3?(?:\..*)?|aiohttp|sqlalchemy(?:\..*)?|psycopg2?|pymongo|boto3|botocore|pathlib|shutil|sqlite3|firebase_admin(?:\..*)?|google\.cloud(?:\..*)?|django\.db(?:\..*)?|peewee|redis)$/,
  /^(?:java\.(?:io|nio|net|sql)(?:\..*)?|javax\.(?:sql|persistence)(?:\..*)?|jakarta\.persistence(?:\..*)?|org\.hibernate(?:\..*)?|org\.springframework\.(?:jdbc|data|web\.client|http)(?:\..*)?)$/,
  /^(?:okhttp3(?:\..*)?|retrofit2(?:\..*)?|com\.squareup\.(?:okhttp3|retrofit2)(?:\..*)?|io\.ktor\.client(?:\..*)?|androidx\.room(?:\..*)?|androidx\.datastore(?:\..*)?|android\.database(?:\..*)?|com\.google\.firebase(?:\..*)?|org\.jetbrains\.exposed(?:\..*)?)$/,
  /^(?:net\/http|database\/sql|io\/ioutil|os\/exec|gorm\.io\/.*|go\.mongodb\.org\/.*|github\.com\/(?:go-redis|jackc|lib\/pq|go-sql-driver|gin-gonic|labstack|gorilla)\/.*)$/,
  /^(?:reqwest|hyper|sqlx|diesel|rusqlite|tokio::(?:fs|net)(?:::.*)?|std::(?:fs|net)(?:::.*)?)$/,
  /^(?:System\.(?:Net|Data|IO)(?:\..*)?|Microsoft\.EntityFrameworkCore(?:\..*)?|Npgsql(?:\..*)?|Dapper|MongoDB(?:\..*)?|Firebase.*)$/,
  /^(?:Alamofire|CoreData|GRDB|SQLite|FirebaseFirestore|FirebaseAuth|FirebaseDatabase|Moya|SwiftData)$/,
  /^(?:GuzzleHttp(?:\\.*)?|Illuminate\\(?:Support\\Facades\\(?:DB|Http|Storage)|Database(?:\\.*)?|Http\\Client(?:\\.*)?)|Doctrine(?:\\.*)?|PDO)$/,
  /^(?:net\/http|open-uri|faraday|httparty|activerecord|sequel|mongoid|redis)$/,
];

/** True when the module specifier is a known external I/O, network, database, filesystem or cloud SDK. */
export function isIoImport(spec: string, extra: RegExp[] = []): boolean {
  const s = spec.replace(/^(?:static\s+)/, '');
  return IO_PATTERNS.some((re) => re.test(s)) || extra.some((re) => re.test(s));
}
