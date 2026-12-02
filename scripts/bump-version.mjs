#!/usr/bin/env node
// Keeps every place that carries the version in sync.
//   node scripts/bump-version.mjs 0.4.0
// The release workflow refuses to publish when any of them disagrees with the git tag.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2]?.replace(/^v/, '');
if (!version || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('usage: node scripts/bump-version.mjs <major.minor.patch[-prerelease]>');
  process.exit(1);
}

const json = (file, edit) => {
  const p = join(ROOT, file);
  const data = JSON.parse(readFileSync(p, 'utf8'));
  edit(data);
  writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
  console.log(`  ${file}`);
};
const text = (file, re, to) => {
  const p = join(ROOT, file);
  const src = readFileSync(p, 'utf8');
  if (!re.test(src)) { console.error(`  ${file}: pattern not found`); process.exitCode = 1; return; }
  writeFileSync(p, src.replace(re, to));
  console.log(`  ${file}`);
};

console.log(`version -> ${version}`);
json('package.json', (j) => { j.version = version; });
json('package-lock.json', (j) => { j.version = version; if (j.packages?.['']) j.packages[''].version = version; });
json('.claude-plugin/plugin.json', (j) => { j.version = version; });
json('.claude-plugin/marketplace.json', (j) => { for (const p of j.plugins ?? []) p.version = version; });
json('manifest.json', (j) => { j.version = version; });
text('server/index.ts', /const VERSION = '[^']*'/, `const VERSION = '${version}'`);
text('server/mcp.ts', /version: '\d[^']*' \}\);/, `version: '${version}' });`);
console.log('\nNext: git commit -am "release: v' + version + '" and push to main, wait for the "Build dist" workflow to finish, then: git tag v' + version + ' && git push origin v' + version + '');
