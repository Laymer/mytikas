import { access, readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const baselinePath = 'docs/testing/racing-coverage-baseline.json';
const proposed = JSON.parse(await readFile(baselinePath, 'utf8'));
const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], { encoding: 'utf8' });
let baseline = proposed;
const base = process.env.COVERAGE_BASE_SHA;
if (base) {
  if (!/^[a-f0-9]{40}$/.test(base) || git('cat-file', '-t', base).trim() !== 'commit') throw Error('Invalid racing coverage base commit');
  if (git('ls-tree', '--name-only', base, '--', baselinePath).trim()) {
    baseline = JSON.parse(git('show', `${base}:${baselinePath}`));
  } else if (git('log', '-1', '--format=%H', base, '--', baselinePath).trim()) {
    throw Error('Missing established racing coverage baseline');
  }
}
const groups = process.argv[2] ? [process.argv[2]] : ['racing-node', 'racing-browser'];
for (const group of groups) {
  if (group !== 'racing-node' && group !== 'racing-browser') throw Error(`Unknown racing coverage group ${group}`);
  const summary = JSON.parse(await readFile(`coverage/${group}/coverage-summary.json`, 'utf8'));
  const dir = group === 'racing-node' ? 'racing' : 'racing/assets';
  const expected = (await readdir(dir)).filter(file => file.endsWith('.js')).map(file => resolve(dir, file));
  if (group === 'racing-node') {
    await access('racing/assets/course.js');
    expected.push(resolve('racing/assets/course.js'));
  }
  const required = group === 'racing-node' ? ['racing/rooms.js', 'racing/server.js', 'racing/assets/course.js']
    : ['racing/assets/course.js', 'racing/assets/game.js', 'racing/assets/view.js'];
  for (const file of required) {
    if (!expected.includes(resolve(file))) throw Error(`Missing required racing implementation ${file}`);
  }
  const actual = Object.keys(summary).filter(key => key !== 'total');
  if (!expected.length || expected.length !== actual.length || actual.some(file => !expected.includes(file)))
    throw Error(`Wrong source inventory for ${group}`);
  for (const metric of ['lines', 'statements', 'functions', 'branches']) {
    let total = 0;
    let covered = 0;
    for (const file of expected) {
      const value = summary[file][metric];
      if (!Number.isSafeInteger(value?.total) || value.total <= 0 || !Number.isSafeInteger(value.covered) || value.covered < 0 || value.covered > value.total)
        throw Error(`Invalid ${metric} counts for ${file}`);
      total += value.total;
      covered += value.covered;
    }
    const value = summary.total?.[metric];
    const pct = Math.floor(10000 * covered / total) / 100;
    if (value?.total !== total || value.covered !== covered || value.pct !== pct) throw Error(`Invalid ${group}/${metric} summary`);
    const floor = baseline[group]?.[metric];
    const next = proposed[group]?.[metric];
    if (!Number.isFinite(floor) || floor < 0 || floor > 100 || !Number.isFinite(next) || next < floor || next > pct)
      throw Error(`${group}/${metric}: measurement ${pct}%, immutable floor ${floor}%, proposed floor ${next}%`);
    console.log(`${group}/${metric}: ${covered}/${total} = ${pct}% (floor ${next}%)`);
  }
}
