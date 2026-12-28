// Raccoglie le licenze delle librerie che finiscono davvero nell'app compilata e le scrive in src/licenses.json.
import { spawnSync } from 'node:child_process';
import { globSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = mkdtempSync(join(tmpdir(), 'licenze-'));
const args = ['expo', 'export', '--platform', 'ios', '--platform', 'android', '--dump-sourcemap', '--output-dir', out];
const { status } = spawnSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
if (status) process.exit(status);

const dirs = new Set();
for (const file of globSync('_expo/static/js/*/*.map', { cwd: out })) {
  for (const source of JSON.parse(readFileSync(join(out, file), 'utf8')).sources) {
    const dir = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(source ?? '')?.[0];
    if (dir) dirs.add(dir.replace(/^\//, ''));
  }
}
rmSync(out, { recursive: true });
// Questi hanno solo codice nativo, che la mappa del JavaScript non vede
for (const name of Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).dependencies)) dirs.add(`node_modules/${name}`);

const seen = new Map();
for (const dir of [...dirs].sort()) {
  const { name, version, license, author, repository } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
  const by = typeof author === 'string' ? author : author?.name;
  const text = file ? readFileSync(join(dir, file), 'utf8').trim() : [license, by, repository?.url ?? repository].filter(Boolean).join('\n');
  seen.set(text, [...(seen.get(text) ?? []), `${name} ${version}`]);
}
const list = [...seen].map(([text, packages]) => ({ packages, text }));
writeFileSync('src/licenses.json', `${JSON.stringify(list, null, 1)}\n`);
console.log(`${dirs.size} librerie, ${list.length} testi`);
