import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
export type Ide = 'idea' | 'studio' | 'code' | 'cursor';

const BIN: Record<Ide, string[]> = {
  idea: ['idea', 'idea64', 'idea.sh'],
  studio: ['studio', 'studio64', 'studio.sh'],
  code: ['code'],
  cursor: ['cursor'],
};
const LABEL: Record<Ide, string> = { idea: 'IntelliJ IDEA', studio: 'Android Studio', code: 'VS Code', cursor: 'Cursor' };

// Matched against the process list. Android Studio is checked before IntelliJ because both run com.intellij.*.
const PATTERNS: [Ide, RegExp][] = [
  ['studio', /android[ -]?studio|studio64?\.exe|[\\/]studio\.sh/i],
  ['idea', /intellij|ideaIC|ideaIU|idea64?\.exe|[\\/]idea\.sh/i],
  ['cursor', /[\\/]cursor(\.exe)?(\s|$)|Cursor\.app|[\\/]Cursor[\\/]/i],
  ['code', /Visual Studio Code|[\\/]Code\.exe|[\\/]code(\s|$)|\.vscode-server|[\\/]share[\\/]code[\\/]/i],
];

async function processList(): Promise<string> {
  try {
    if (process.platform === 'win32') return (await run('tasklist', ['/fo', 'csv', '/nh'], { maxBuffer: 1 << 25 })).stdout;
    return (await run('ps', ['-A', '-o', 'args='], { maxBuffer: 1 << 25 })).stdout;
  } catch { return ''; }
}

export async function detectIde(): Promise<Ide | null> {
  const forced = process.env.WIREBOARD_IDE as Ide | undefined;
  if (forced && forced in BIN) return forced;
  // Claude Code launched from an IDE terminal is the strongest hint.
  if (process.env.CURSOR_TRACE_ID) return 'cursor';
  if (process.env.TERM_PROGRAM === 'vscode') return 'code';
  if (process.env.TERMINAL_EMULATOR === 'JetBrains-JediTerm') return process.env.IDEA_INITIAL_DIRECTORY?.match(/android/i) ? 'studio' : 'idea';
  const list = await processList();
  return PATTERNS.find(([, re]) => re.test(list))?.[0] ?? null;
}

function launch(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const win = process.platform === 'win32';
    const child = spawn(bin, win ? args.map((a) => `"${a}"`) : args, { detached: true, stdio: 'ignore', shell: win });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

export async function openInIde(absPath: string, line = 1): Promise<{ ide: string }> {
  if (/["\r\n\0]/.test(absPath)) throw new Error('Unsupported characters in path');
  const ide = await detectIde();
  if (!ide) throw new Error('No supported IDE detected. Set WIREBOARD_IDE to idea, studio, code or cursor.');
  const args = ide === 'code' || ide === 'cursor' ? ['--goto', `${absPath}:${line}:1`] : ['--line', String(line), absPath];
  let lastErr: unknown;
  for (const bin of BIN[ide]) {
    try { await launch(bin, args); return { ide: LABEL[ide] }; } catch (e) { lastErr = e; }
  }
  throw new Error(`Could not launch "${BIN[ide][0]}" (${(lastErr as Error)?.message}). Make sure its command-line launcher is on your PATH.`);
}

export function openBrowser(url: string) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  try { spawn(cmd, args as string[], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); } catch { /* ignore */ }
}
