import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const browser = resolve('qa/racing/browser-coverage.mjs');
const gate = resolve('qa/racing/check-coverage.mjs');
const source = 'function rider() { return 1; }\nrider();\n';
const origin = 'http://127.0.0.1:1234';
const assets = ['course.js', 'game.js', 'view.js'];
const metrics = ['lines', 'statements', 'functions', 'branches'];
const entry = url => ({ url, source, functions: [{ functionName: 'rider', isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: source.length, count: 1 }] }] });
const writeJSON = (path, data) => writeFile(path, JSON.stringify(data));
const run = (cwd, script, args = [], base = '') => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env: { ...process.env, COVERAGE_BASE_SHA: base } });
const rejects = (child, reason) => {
  assert.notEqual(child.status, 0, 'Fixture unexpectedly passed');
  assert.match(child.stderr, reason);
};

test('all four Chromium inputs and exact served racing sources are required', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mytikas-wave-coverage-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const raw = join(dir, 'coverage/raw/frontend');
  for (const path of ['public', 'racing/assets', 'coverage/raw/frontend']) await mkdir(join(dir, path), { recursive: true });
  await writeFile(join(dir, 'public/common.js'), source);
  for (const file of assets) await writeFile(join(dir, 'racing/assets', file), source);
  const legacy = [entry(`${origin}/common.js`)];
  const racing = { origin, entries: assets.map(file => entry(`${origin}/api/racing/assets/${file}`)) };
  const file = join(raw, 'racing.json');
  for (const suite of ['application', 'landing', 'roster']) await writeJSON(join(raw, suite + '.json'), legacy);
  await writeJSON(file, racing);
  const good = run(dir, browser);
  assert.equal(good.status, 0, good.stderr);
  for (const suite of ['application', 'landing', 'roster', 'racing']) {
    const path = join(raw, suite + '.json');
    await rm(path);
    rejects(run(dir, browser), new RegExp(suite + '\\.json'));
    await writeJSON(path, suite === 'racing' ? racing : legacy);
  }
  for (const [entries, diagnostic] of [
    [[], /malformed loopback/],
    [racing.entries.slice(1), /Missing racing browser asset course.js/],
    [[{ ...racing.entries[0], url: `${origin}/wrong/course.js` }], /Unexpected racing asset URL/],
    [[{ ...racing.entries[0], url: 'http://127.0.0.1:4321/api/racing/assets/course.js' }], /Unexpected racing asset URL/],
    [[{ ...racing.entries[0], source: 'stale' }, ...racing.entries.slice(1)], /Coverage\/source mismatch/],
    [[{ ...racing.entries[0], functions: [] }], /Missing V8 functions/],
    [[{ ...racing.entries[0], functions: [{ ...racing.entries[0].functions[0], ranges: [{ startOffset: 0, endOffset: source.length + 1, count: 1 }] }] }], /Invalid V8 range/],
  ]) {
    await writeJSON(file, { origin, entries });
    rejects(run(dir, browser), diagnostic);
  }
});

test('each group enforces its own source inventory, counts and immutable floors', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mytikas-wave-floors-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const floorFile = 'docs/testing/racing-coverage-baseline.json';
  const groups = { 'racing-node': ['racing/server.js', 'racing/rooms.js', 'racing/assets/course.js'], 'racing-browser': assets.map(file => `racing/assets/${file}`) };
  for (const path of ['docs/testing', 'racing/assets', 'coverage/racing-node', 'coverage/racing-browser']) await mkdir(join(dir, path), { recursive: true });
  const floors = Object.fromEntries(Object.keys(groups).map(group => [group, Object.fromEntries(metrics.map(metric => [metric, 50]))]));
  const counts = (n = 1) => Object.fromEntries(metrics.map(metric => [metric, { total: 10 * n, covered: 6 * n, pct: 60 }]));
  const report = paths => ({ ...Object.fromEntries(paths.map(path => [join(dir, path), counts()])), total: counts(paths.length) });
  for (const [group, paths] of Object.entries(groups)) {
    for (const path of paths) await writeFile(join(dir, path), source);
    await writeJSON(join(dir, 'coverage', group, 'coverage-summary.json'), report(paths));
  }
  await writeJSON(join(dir, floorFile), floors);
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q'); git('add', floorFile);
  git('-c', 'user.name=Coverage Fixture', '-c', 'user.email=coverage@example.test', 'commit', '-qm', 'coverage floors');
  const sha = git('rev-parse', 'HEAD');
  assert.equal(run(dir, gate, [], sha).status, 0);
  for (const [group, paths] of Object.entries(groups)) {
    const path = join(dir, 'coverage', group, 'coverage-summary.json');
    await writeJSON(path, report(paths.slice(1)));
    rejects(run(dir, gate, [group], sha), /Wrong source inventory/);
    const badTotal = report(paths);
    badTotal.total.lines.pct = 99;
    await writeJSON(path, badTotal);
    rejects(run(dir, gate, [group], sha), /Invalid .*lines summary/);
    await writeJSON(path, report(paths));
    for (const invalid of [49, 61]) {
      await writeJSON(join(dir, floorFile), { ...floors, [group]: { ...floors[group], lines: invalid } });
      rejects(run(dir, gate, [group], sha), /immutable floor 50%/);
    }
    await writeJSON(join(dir, floorFile), floors);
    await rm(path);
    rejects(run(dir, gate, [group], sha), /coverage-summary.json/);
    await writeJSON(path, report(paths));
  }
  rejects(run(dir, gate, [], '0'.repeat(40)), /could not get object info/);
});
