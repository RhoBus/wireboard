import type { SyntaxNode } from './types';

export function findAll(root: SyntaxNode, types: string[]): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  const stack: SyntaxNode[] = [root];
  while (stack.length) {
    const n = stack.pop()!;
    if (types.includes(n.type)) out.push(n);
    for (let i = n.childCount - 1; i >= 0; i--) {
      const c = n.child(i);
      if (c) stack.push(c);
    }
  }
  return out;
}

export function nearest(n: SyntaxNode, types: string[]): SyntaxNode | null {
  let p = n.parent;
  while (p) { if (types.includes(p.type)) return p; p = p.parent; }
  return null;
}

/** Members of `decl` that are not inside a nested declaration. */
export function ownMembers(decl: SyntaxNode, memberTypes: string[], declTypes: string[]): SyntaxNode[] {
  return findAll(decl, memberTypes).filter((m) => m.id !== decl.id && nearest(m, declTypes)?.id === decl.id);
}

export function headerOf(node: SyntaxNode, source: string, bodyTypes: string[]): string {
  const body = node.children.find((c) => bodyTypes.includes(c.type));
  return source.slice(node.startIndex, body ? body.startIndex : node.endIndex);
}

export function stripAngles(s: string): string {
  let prev: string;
  do { prev = s; s = s.replace(/<[^<>]*>/g, ''); } while (s !== prev);
  return s;
}

export function dropParens(s: string): string {
  let depth = 0, out = '';
  for (const ch of s) {
    if (ch === '(') { depth++; continue; }
    if (ch === ')') { depth = Math.max(0, depth - 1); continue; }
    if (depth === 0) out += ch;
  }
  return out;
}

/** Content of the first balanced (...) group in `s`, or ''. */
export function firstParens(s: string): string {
  const i = s.indexOf('(');
  if (i < 0) return '';
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '(') depth++;
    else if (s[j] === ')' && --depth === 0) return s.slice(i + 1, j);
  }
  return s.slice(i + 1);
}

export function splitTop(s: string, sep = ','): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const ch of s) {
    if ('([{<'.includes(ch)) depth++;
    else if (')]}>'.includes(ch)) depth = Math.max(0, depth - 1);
    if (ch === sep && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export function leadIdent(s: string): string | null {
  const m = s.trim().match(/^[A-Za-z_$][\w$.]*/);
  return m ? m[0].split('.').pop()! : null;
}

/** Capitalized identifiers (candidate type names). Resolution against real classes happens later. */
export function typeNames(s: string): string[] {
  return [...new Set(s.match(/\b[A-Z][A-Za-z0-9_]*\b/g) ?? [])];
}

export function annotationNames(s: string): string[] {
  return [...new Set([...s.matchAll(/@(\w+)/g)].map((m) => m[1]))];
}

export function newExprs(s: string): string[] {
  return [...new Set([...s.matchAll(/\bnew\s+([A-Z]\w*)/g)].map((m) => m[1]))];
}

/** Java / TypeScript style heritage: `extends A implements B, C`. */
export function parseSupers(header: string, name: string): string[] {
  const at = header.search(new RegExp(`\\b(?:class|interface|object)\\s+${name.replace(/\$/g, '\\$')}\\b`));
  let h = stripAngles(at >= 0 ? header.slice(at) : header);
  h = h.replace(/^(?:class|interface|object)\s+[\w$]+/, '');
  const out: string[] = [];
  const re = /\b(?:extends|implements)\b\s*([\s\S]*?)(?=\b(?:extends|implements|permits)\b|$)/g;
  for (const m of h.matchAll(re)) {
    for (const part of splitTop(m[1])) { const id = leadIdent(part); if (id) out.push(id); }
  }
  return out;
}

export const uniq = <T,>(a: T[]) => [...new Set(a)];

// ---------- shared by every adapter ----------
import type { Param, RawDecl } from '../schema';

const PARAM_MODS = /^(?:(?:public|private|protected|internal|readonly|final|override|lateinit|val|var|let|const|mut|ref|out|in|inout|this|params|vararg|noinline|crossinline|static|open|abstract|@\w+(?:\([^)]*\))?)\s+)+/;
const lastIdent = (s: string) => (s.match(/[A-Za-z_$][\w$]*/g) ?? []).pop() ?? '';

/** Parses a parameter / field list. `colon`: `name: Type`; `c`: `Type name` (Java, C#, PHP); `go`: `name Type`. */
export function parseParams(text: string, style: 'colon' | 'c' | 'go'): Param[] {
  let t = text.trim();
  if (t.startsWith('(') && t.endsWith(')')) t = t.slice(1, -1);
  const out: Param[] = [];
  for (let part of splitTop(t)) {
    part = part.replace(/\s*=(?!>)[\s\S]*$/, '').trim().replace(PARAM_MODS, '').trim();
    if (!part) continue;
    let name = '', type = '';
    if (style === 'colon') { const i = part.indexOf(':'); if (i < 0) continue; name = lastIdent(part.slice(0, i)); type = part.slice(i + 1).trim(); }
    else if (style === 'go') { const m = part.match(/^(\w+)\s+([\s\S]+)$/); if (!m) continue; [name, type] = [m[1], m[2].trim()]; }
    else { const m = part.match(/^([\s\S]+?)\s+\$?([A-Za-z_]\w*)$/); if (!m) continue; [type, name] = [m[1].trim(), m[2]]; }
    if (!name || !type || ['self', 'this', 'cls'].includes(name)) continue;
    out.push({ name, type });
  }
  return out;
}

/** Union by type (first wins), so a constructor param and the field it assigns become one port. */
export function mergeParams(...lists: Param[][]): Param[] {
  const out: Param[] = [];
  for (const l of lists) for (const p of l) if (!out.some((o) => o.type === p.type || o.name === p.name)) out.push(p);
  return out;
}

/** Calls that look like constructions: `new X`, `X(`, `X::new`, `&X{`, `NewX(`. Resolved against the project later. */
export function instantiations(s: string, bare = false): string[] {
  const out = new Set<string>();
  for (const m of s.matchAll(/\bnew\s+([A-Z]\w*)/g)) out.add(m[1]);
  // `Foo(` constructs only in Kotlin / Swift / Python; in Go and C# capitalized calls are plain methods.
  if (bare) for (const m of s.matchAll(/(?<![\w.:@$])([A-Z]\w*)\s*\(/g)) out.add(m[1]);
  for (const m of s.matchAll(/\b([A-Z]\w*)::new\b/g)) out.add(m[1]);
  for (const m of s.matchAll(/&([A-Z]\w*)\s*\{/g)) out.add(m[1]);
  for (const m of s.matchAll(/\bNew([A-Z]\w*)\s*\(/g)) out.add(m[1]);
  return [...out];
}

/** Capitalized identifiers (plus `useFoo()` hooks as `Foo`): candidate references to other units. */
export function refIdents(s: string): string[] {
  const out = new Set(s.match(/\b[A-Z][A-Za-z0-9_]{2,}\b/g) ?? []);
  for (const m of s.matchAll(/\buse([A-Z]\w+)\s*\(/g)) out.add(m[1]);
  return [...out];
}

export const instBare = (s: string) => instantiations(s, true);
export const stripQuotes = (s: string) => s.replace(/^['"`]|['"`]$/g, '');
export const typeTokens = (p: Param[]) => uniq(p.flatMap((x) => typeNames(x.type)));

export function mkDecl(p: Partial<RawDecl> & Pick<RawDecl, 'name' | 'line' | 'language'>): RawDecl {
  const d: RawDecl = { kind: 'class', supers: [], annotations: [], methods: [], methodCount: 0, params: [], deps: [], provides: [], calls: [], refs: [], ...p };
  d.deps = uniq([...d.deps, ...typeTokens(d.params)]).filter((t) => t !== d.name);
  d.calls = d.calls.filter((c) => c !== d.name);
  d.refs = d.refs.filter((r) => r !== d.name);
  return d;
}

export const UI_SUFFIX = /(Screen|View|Page|Activity|Fragment|Window|Form|Composable)$/;
const ANDROID_UI = /^(Activity|AppCompatActivity|ComponentActivity|FragmentActivity|Fragment|DialogFragment|View|ViewGroup|Page|Window|UIViewController|View)$/;
export const looksUi = (name: string, supers: string[]) => UI_SUFFIX.test(name) || supers.some((s) => ANDROID_UI.test(s));
export const CONTROLLER_ANN = new Set(['Controller', 'RestController', 'ApiController', 'SpringBootApplication', 'Path', 'WebServlet', 'Route', 'RequestMapping']);
