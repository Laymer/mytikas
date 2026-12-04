import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { validateQuarantine } from '../qa/reliability/quarantine.js';
import { seededOrder } from '../qa/reliability/seed.js';

test('a quarantine entry needs an owner, issue, evidence and an unexpired date', () => {
  const entry = {suite: 'run', test: 'example', owner: 'Laymer', issue: 'https://github.com/Mytikas-Monster/mytikas/issues/1',
    evidence: 'Two recorded failures in distinct seeded runs', expires: '2027-01-15'};
  const now = new Date('2027-01-14T23:59:59Z');
  validateQuarantine([], now, ['run']);
  validateQuarantine([entry], now, ['run']);
  assert.throws(() => validateQuarantine([entry], new Date('2027-01-15T00:00:00Z'), ['run']), /expired/);
  for (const changes of [{owner: ''}, {issue: ''}, {evidence: ''}, {test: ''}, {suite: 'unknown'}, {expires: '2027-02-31'}])
    assert.throws(() => validateQuarantine([{...entry, ...changes}], now, ['run']));
  assert.throws(() => validateQuarantine([entry, entry], now, ['run']), /Duplicate/);
});

test('the fallback shuffle preserves every case and replays its seed', () => {
  const cases = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'];
  const first = seededOrder(cases, 10);
  assert.deepEqual(first, seededOrder(cases, 10));
  assert.deepEqual([...first].sort(), [...cases].sort());
  assert.notDeepEqual(first, seededOrder(cases, 11));
  assert.equal(cases[0], 'one');
});

test('two failed files both emit their assertion failures in JUnit', t => {
  const dir = mkdtempSync(join(tmpdir(), 'mytikas-junit-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(join(dir, 'tests'));
  symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  writeFileSync(join(dir, 'tests/quarantine.json'), '[]');
  for (const name of ['run', 'discord'])
    writeFileSync(join(dir, 'tests', name + '.ts'), `import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('${name} simulated regression', () => assert.equal(1, 2));\n`);
  const result = spawnSync(process.execPath, [resolve('scripts/flake-hunt.mjs'), '--seed', '123', 'run', 'discord'],
    {cwd: dir, encoding: 'utf8'});
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const root = join(dir, 'test-results/backend');
  const reports = join(root, readdirSync(root)[0]!);
  const ledger = JSON.parse(readFileSync(join(reports, 'results.json'), 'utf8'));
  assert.equal(ledger.seed, 123);
  assert.equal(ledger.results.length, 2);
  for (const name of ['run', 'discord']) {
    const xml = readFileSync(join(reports, name + '.xml'), 'utf8');
    assert.match(xml, /<failure\b/);
    assert.ok(xml.includes(name + ' simulated regression'));
  }
});
