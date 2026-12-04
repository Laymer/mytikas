// @ts-check
// Oracle: docs/TESTING.md, P18.1. Every invocation uses a disposable Git history.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../scripts/check-test-integrity.mjs', import.meta.url));
const suite = 'tests/scenario.ts';
const baseline = 'docs/coverage-baseline.json';
const floors = { lines: 90, statements: 90, functions: 90, branches: 90 };
const baselineText = JSON.stringify({ backend: floors, frontend: floors, utilities: floors });
const imports = "import assert from 'node:assert/strict';\nimport test from 'node:test';\n";
const scenario = imports + [
  "test('saved response', () => {",
  '  const response = { status: 201, saved: true };',
  '  assert.equal(response.status, 201);',
  '  assert.equal(response.saved, true);',
  '});',
  '',
].join('\n');

/**
 * @param {import('node:test').TestContext} t
 * @param {Record<string, string>} [initial]
 */
function fixture(t, initial = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'mytikas-integrity-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));

  /** @param {...string} args */
  function git(...args) {
    return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  }
  /** @param {string} path @param {string} content */
  function write(path, content) {
    const target = join(cwd, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  function commit() {
    git('add', '--all');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test',
      '-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'fixture revision');
    return git('rev-parse', 'HEAD');
  }

  git('init', '--quiet');
  for (const [path, content] of Object.entries({ [baseline]: baselineText, [suite]: scenario, ...initial })) {
    write(path, content);
  }
  const base = commit();

  /** @param {string} head @param {{approved?:boolean, baseSha?:string}} [options] */
  function run(head, { approved = false, baseSha = base } = {}) {
    const env = { ...process.env, BASE_SHA: baseSha, HEAD_SHA: head, INTEGRITY_OVERRIDE: approved ? '1' : '' };
    const result = spawnSync(process.execPath, [cli], { cwd, env, encoding: 'utf8', timeout: 30_000 });
    assert.ifError(result.error);
    assert.equal(result.signal, null, result.stderr);
    return result;
  }

  /** @param {string} head @param {number} status @param {boolean} [approved] */
  function report(head, status, approved = false) {
    const result = run(head, { approved });
    assert.equal(result.status, status, result.stderr + result.stdout);
    /** @type {{base:string, head:string, override:boolean, findings:{rule:string,path:string}[]}} */
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.base, base);
    assert.equal(payload.head, head);
    assert.equal(payload.override, approved);
    return payload.findings.map(({ rule, path }) => [rule, path]);
  }
  return { write, git, commit, base, run, report };
}

test('clean additions are evaluated exclusively at the supplied commits', t => {
  const f = fixture(t);
  f.write(suite, scenario + 'assert.ok(true);\n');
  const head = f.commit();
  f.write(suite, imports + "test.only('focused', () => {});\n");
  f.commit(); // The checked-out branch has advanced past the requested head.
  assert.deepEqual(f.report(head, 0), []);
});

test('a faithful test rename retains its assertion history', t => {
  const f = fixture(t);
  f.git('mv', suite, 'tests/new name.ts');
  assert.deepEqual(f.report(f.commit(), 0), []);
});

test('a rename parses the base and head in their original languages', t => {
  const prior = 'tests/render.tsx';
  const after = 'tests/render.ts';
  const f = fixture(t, { [prior]: scenario + 'const view = <section />;\n' });
  f.git('mv', prior, after);
  f.write(after, scenario + 'const view = "section";\n');
  assert.deepEqual(f.report(f.commit(), 0), []);
});

test('deleting a test is reported at its old path', t => {
  const f = fixture(t);
  f.git('rm', suite);
  assert.deepEqual(f.report(f.commit(), 1), [['deleted-test', suite]]);
});

test('moving an intact test out of the suite counts as deletion', t => {
  const f = fixture(t);
  f.git('mv', suite, 'unused-scenario.ts');
  assert.deepEqual(f.report(f.commit(), 1), [['deleted-test', suite]]);
});

test('a rename with an assertion loss is reported even when another file gains assertions', t => {
  const f = fixture(t);
  const renamed = 'tests/renamed scenario.ts';
  f.git('mv', suite, renamed);
  f.write(renamed, scenario.replace('  assert.equal(response.saved, true);\n', ''));
  f.write('tests/extra.ts', imports + 'assert.ok(true);\n');
  assert.deepEqual(f.report(f.commit(), 1), [['assertion-loss', renamed]]);
});

test('comments and string literals cannot replace executable assertions', t => {
  const f = fixture(t);
  f.write(suite, scenario.replace('assert.equal(response.saved, true);',
    '// assert.equal(response.saved, true);\n  const sample = "assert.equal(response.saved, true)";'));
  assert.deepEqual(f.report(f.commit(), 1), [['assertion-loss', suite]]);
});

for (const [family, importLine, call] of [
  ['named assertion import', "import { strictEqual as equal } from 'node:assert/strict';", 'equal(2, 2);'],
  ['browser matcher', "import { expect as check } from '@playwright/test';", "check('saved').not.toBe('');"],
]) {
  test(`removing a ${family} reduces the executable assertion count`, t => {
    const f = fixture(t, { [suite]: importLine + '\n' + call + '\n' });
    f.write(suite, importLine + '\n');
    assert.deepEqual(f.report(f.commit(), 1), [['assertion-loss', suite]]);
  });
}

for (const [modifier, rule] of Object.entries({ only: 'focused-test', skip: 'skipped-test', todo: 'todo-test' })) {
  test(`introducing test.${modifier} produces a ${rule} finding`, t => {
    const f = fixture(t);
    f.write(suite, scenario.replace("test('saved response'", `test.${modifier}('saved response'`));
    assert.deepEqual(f.report(f.commit(), 1), [[rule, suite]]);
  });
}

test('node:test options report new restrictions and retain existing ones', t => {
  const prior = "test('existing skipped test', { skip: true }, () => {});\n";
  const f = fixture(t, { [suite]: scenario + prior });
  f.write(suite, scenario + prior + "test('new focused test', { only: true }, () => {});\n");
  assert.deepEqual(f.report(f.commit(), 1), [['focused-test', suite]]);
});

test('namespace registration and named TestContext cover nested subtests and assertions', t => {
  const block = "import * as runner from 'node:test';\nrunner.test('outer', async caseContext => {\n";
  const f = fixture(t, { [suite]: block + '  caseContext.assert.equal(2, 2);\n});\n' });
  f.write(suite, block + [
    "  await caseContext.test('nested', { skip: true }, () => {});",
    "  caseContext.todo('pending');",
    '});',
  ].join('\n'));
  assert.deepEqual(f.report(f.commit(), 1).sort(), [
    ['assertion-loss', suite], ['skipped-test', suite], ['todo-test', suite],
  ]);
});

test('a lowered floor is reported alongside the protected baseline change', t => {
  const f = fixture(t);
  f.write(baseline, JSON.stringify({ backend: { ...floors, lines: 89 }, frontend: floors, utilities: floors }));
  assert.deepEqual(f.report(f.commit(), 1).sort(), [
    ['lowered-floor', baseline], ['protected-file', baseline],
  ]);
});

test('a proposed self-edit is inspected as data by the trusted guard', t => {
  const path = 'scripts/check-test-integrity.mjs';
  const f = fixture(t, { [path]: '// Original entry point\n' });
  f.write(path, 'throw new Error("proposed script executed");\n');
  assert.deepEqual(f.report(f.commit(), 1), [['protected-file', path]]);
});

test('changes to gate configuration, collectors, baselines and quarantine need review', t => {
  const paths = [
    '.github/workflows/ci.yml', 'docs/testing/mutation-baseline.json', 'package.json',
    'scripts/browser-coverage.mjs', 'scripts/check-coverage.mjs', 'scripts/test-backend.mjs',
    'tests/visual.ts', 'tests/quarantine.json', 'tsconfig.tests.json',
    'qa/racing/check-coverage.mjs', 'tests/racing-coverage.test.mjs',
    'qa/mutation/run.ts', 'tests/mutation-ratchet.test.mjs',
    'qa/reliability/runs.ts', 'tests/reliability.test.ts',
  ];
  const initial = Object.fromEntries(paths.map(path => [path, '{}\n']));
  const f = fixture(t, initial);
  for (const path of paths) f.write(path, '{}\n\n');
  assert.deepEqual(f.report(f.commit(), 1).sort(), paths.map(path => ['protected-file', path]).sort());
});

test('the owner override preserves every finding and its removal restores refusal', t => {
  const f = fixture(t);
  f.write(suite, scenario.replace("test('saved response'", "test.skip('saved response'")
    .replace('  assert.equal(response.saved, true);\n', ''));
  const head = f.commit();
  const findings = [['assertion-loss', suite], ['skipped-test', suite]];
  assert.deepEqual(f.report(head, 0, true).sort(), findings);
  assert.deepEqual(f.report(head, 1).sort(), findings);
});

test('a missing immutable base fails even with an override', t => {
  const f = fixture(t);
  const result = f.run(f.base, { approved: true, baseSha: '0'.repeat(40) });
  assert.equal(result.status, 2, result.stderr + result.stdout);
});
