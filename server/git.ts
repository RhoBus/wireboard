import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
export interface RecentCandidate { file: string; time: number; source: 'uncommitted' | 'committed' }

const run = promisify(execFile);

/** Most recently touched files (working tree changes + latest commits) that contain graph nodes. */
export async function gitRecent(root: string, accept: (rel: string) => boolean, limit = 15): Promise<RecentCandidate[]> {
  const git = async (args: string[]) => (await run('git', ['-C', root, ...args], { maxBuffer: 1 << 24 })).stdout;
  let top: string;
  try { top = (await git(['rev-parse', '--show-toplevel'])).trim(); } catch { return []; }

  const candidates = new Map<string, { time: number; source: RecentCandidate['source'] }>();
  const rel = (p: string) => { const r = relative(root, join(top, p)).split(sep).join('/'); return r.startsWith('..') ? null : r; };
  const add = (p: string, time: number, source: RecentCandidate['source']) => {
    const r = rel(p);
    if (r && accept(r) && !candidates.has(r)) candidates.set(r, { time, source });
  };

  try {
    for (const line of (await git(['status', '--porcelain', '-uall'])).split('\n')) {
      if (line.length < 4 || line[0] === 'D' || line[1] === 'D') continue;
      let p = line.slice(3);
      if (p.includes(' -> ')) p = p.split(' -> ')[1];
      p = p.replace(/^"|"$/g, '');
      const st = await stat(join(top, p)).catch(() => null);
      if (st) add(p, st.mtimeMs, 'uncommitted');
    }
  } catch { /* no status */ }

  try {
    let time = 0;
    for (const line of (await git(['log', '-n', '80', '--name-only', '--diff-filter=AMR', '--pretty=format:@%ct'])).split('\n')) {
      if (line.startsWith('@')) time = Number(line.slice(1)) * 1000;
      else if (line.trim()) add(line.trim(), time, 'committed');
    }
  } catch { /* empty repo */ }

  return [...candidates.entries()]
    .sort((a, b) => b[1].time - a[1].time).slice(0, limit)
    .map(([file, v]) => ({ file, ...v }));
}
