// @ts-check
import assert from 'node:assert/strict';
import test from 'node:test';
import { countsFromReport, requirePlannedIds, requireScore, verifyBaselines } from '../qa/mutation/ratchet.mjs';

import { selectModules, mutationScope } from '../qa/mutation/scope.mjs';

// P18.3 oracle: only Killed earns numerator credit. Timed out, uncovered and surviving
// mutants stay in the denominator. The base and proposed baselines cover the same modules.
const alpha = 'src/alpha.ts';
const beta = 'src/beta.ts';
const source = 'export const name = "Élodie";\n';
const base = { Killed: 3, Survived: 1, Timeout: 0, NoCoverage: 0, CompileError: 0 };
const complete = { [alpha]: base, [beta]: base };

/** @param {string[]} statuses */
function report(statuses) {
  return { source, mutants: statuses.map((status, index) => ({ id: String(index), status })) };
}

test('equal and improving module scores pass independently of compile rejections', () => {
  const proposed = {
    [alpha]: { ...base, Killed: 6, Survived: 2, CompileError: 100 },
    [beta]: { ...base, Survived: 0 },
  };
  verifyBaselines([alpha, beta], complete, proposed);
  assert.deepEqual(countsFromReport(alpha, report(['CompileError', 'NoCoverage', 'Timeout', 'Survived', 'Killed']), Buffer.from(source)),
    { Killed: 1, Survived: 1, Timeout: 1, NoCoverage: 1, CompileError: 1 });
});

test('both measured and proposed regressions fail even when another module improves', () => {
  const worse = { ...base, Killed: 2, Timeout: 1, NoCoverage: 1 };
  assert.throws(() => requireScore(alpha, worse, base, 'measured'),
    /src\/alpha\.ts: measured kill fraction 2\/5 below 3\/4/);
  assert.throws(() => verifyBaselines([alpha, beta], complete, { [alpha]: worse, [beta]: { ...base, Survived: 0 } }),
    /src\/alpha\.ts: proposed baseline kill fraction 2\/5 below 3\/4/);
});

test('missing, extra and renamed modules fail the immutable scope comparison', () => {
  assert.throws(() => verifyBaselines([alpha, beta], complete, { [alpha]: base }), /Missing proposed.*src\/beta.ts/);
  assert.throws(() => verifyBaselines([alpha, beta], { [alpha]: base }, complete), /Missing base.*src\/beta.ts/);
  assert.throws(() => verifyBaselines([alpha], complete, { [alpha]: base }), /Unexpected module in base.*src\/beta.ts/);
  assert.throws(() => verifyBaselines([alpha, beta], complete, { [alpha]: base, 'src/gamma.ts': base }), /Missing proposed.*src\/beta.ts/);
  assert.throws(() => verifyBaselines([alpha], { [alpha]: base }, complete), /Unexpected module in proposed.*src\/beta.ts/);
  assert.throws(() => verifyBaselines([], {}, {}), /Empty mutation scope/);
});

test('missing, empty and byte-mismatched module reports fail collection', () => {
  assert.throws(() => countsFromReport(alpha, undefined, source), /Missing or empty mutation report for src\/alpha.ts/);
  assert.throws(() => countsFromReport(alpha, report([]), source), /Missing or empty mutation report for src\/alpha.ts/);
  const result = report(['Killed']);
  for (const stale of [source.normalize('NFD'), source.replace('\n', '\r\n'), 'unrelated']) {
    assert.throws(() => countsFromReport(alpha, result, Buffer.from(stale)), /Stale mutation report source for src\/alpha.ts/);
  }
});

test('unfinished, unsupported and duplicate mutants fail collection', () => {
  for (const status of ['Pending', 'Ignored', 'RuntimeError', 'Invalid', 'toString']) {
    assert.throws(() => countsFromReport(alpha, report([status]), source),
      new RegExp(`Incomplete mutation result for src/alpha.ts: mutant 0, status ${status}`));
  }
  for (const badId of ['', '0']) {
    const entry = report(['Killed', 'Timeout']);
    const target = entry.mutants[1];
    assert.ok(target);
    target.id = badId;
    assert.throws(() => countsFromReport(alpha, entry, source), /Missing or duplicate mutant ID for src\/alpha.ts/);
  }
});

test('malformed counts or zero executable mutants never establish a floor', () => {
  for (const bad of [NaN, -1, 0.5, '2', Number.MAX_SAFE_INTEGER + 1, undefined]) {
    const broken = /** @type {typeof base} */ ({ ...base, Killed: bad });
    assert.throws(() => requireScore(alpha, base, broken, 'measured'), /Invalid or missing mutation counts/);
  }
  const compileOnly = { ...base, Killed: 0, Survived: 0, CompileError: 90 };
  assert.throws(() => requireScore(alpha, compileOnly, base, 'measured'), /No executable mutants for src\/alpha.ts/);
  assert.throws(() => requireScore(alpha, { ...base, Killed: Number.MAX_SAFE_INTEGER }, base, 'measured'), /Invalid executable mutant count/);
  const unknownStatus = { ...base, Unexpected: 1 };
  assert.throws(() => requireScore(alpha, unknownStatus, base, 'measured'), /Invalid or missing mutation counts/);
});

test('fraction comparison preserves a one-cross-product difference above float precision', () => {
  const n = 2 ** 27;
  // (n - 1)/n is smaller than n/(n + 1) by 1/(n(n + 1)).
  assert.throws(() => requireScore(alpha, { ...base, Killed: n - 1 }, { ...base, Killed: n }, 'measured'),
    /kill fraction 134217727\/134217728 below 134217728\/134217729/);
});

test('each planned mutant ID must occur in the report for the same module', () => {
  const results = report(['Killed', 'Timeout']).mutants;
  requirePlannedIds(alpha, ['1', '0'], results);
  for (const plan of [undefined, [], ['0'], ['0', '0'], ['0', '7'], ['0', '1', '2']])
    assert.throws(() => requirePlannedIds(alpha, plan, results), /differs from the planned IDs/);
});

test('a change to a mapped test selects its modules even without a source change', () => {
  assert.deepEqual(selectModules(['tests/unit/calendar.test.ts']), ['src/raid-calendar.ts', 'src/raid-holidays.ts']);
  assert.deepEqual(selectModules(['racing/rooms.js']), ['racing/rooms.js']);
  for (const file of ['tests/racing-access.mjs', 'tests/racing-model.test.mjs', 'tests/racing-protocol.test.ts'])
    assert.deepEqual(selectModules([file]), ['racing/rooms.js', 'racing/assets/course.js'], file);
  assert.deepEqual(selectModules(['README.md']), []);
  assert.deepEqual(selectModules(['tests/harness.ts']), Object.keys(mutationScope));
  assert.deepEqual(selectModules(['qa/reliability/seed.ts']), Object.keys(mutationScope));
});
