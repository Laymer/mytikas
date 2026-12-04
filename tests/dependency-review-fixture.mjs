// @ts-check
// Run the pinned dependency-review action against a loopback comparison API.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

test('dependency review refuses a synthetic advisory and accepts the corresponding clean diff', async t => {
  const checkout = process.env.DEPENDENCY_REVIEW_ACTION;
  assert.ok(checkout, 'Set DEPENDENCY_REVIEW_ACTION to a checkout of the pinned action.');
  const workflow = await readFile('.github/workflows/dependency-review.yml', 'utf8');
  const pin = workflow.match(/uses: actions\/dependency-review-action@([0-9a-f]{40})/);
  assert.ok(pin, 'The workflow must pin the dependency review action.');
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: checkout, encoding: 'utf8' }).trim(), pin[1]);

  const dir = await mkdtemp(join(tmpdir(), 'mytikas-dependency-review-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const base = '1'.repeat(40), head = '2'.repeat(40);
  const event = join(dir, 'event.json');
  await writeFile(event, JSON.stringify({ pull_request: { number: 1, base: { sha: base }, head: { sha: head } } }));

  const advisory = { severity: 'high', advisory_ghsa_id: 'GHSA-synthetic-fixture', advisory_summary: 'Synthetic fixture finding',
    advisory_url: 'https://example.invalid/advisories/fixture' };
  let vulnerable = true;
  let comparisons = 0;
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (path !== `/repos/example/fixture/dependency-graph/compare/${base}...${head}`) {
      response.writeHead(404).end();
      return;
    }
    comparisons++;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify([{ change_type: 'added', manifest: 'package-lock.json', ecosystem: 'npm',
      name: 'mytikas-fixture', version: '1.0.0', package_url: 'pkg:npm/mytikas-fixture@1.0.0',
      license: 'MIT', source_repository_url: null, scope: 'development', vulnerabilities: vulnerable ? [advisory] : [] }]));
  });
  await new Promise(resolveListening => server.listen(0, '127.0.0.1', () => resolveListening(true)));
  t.after(() => new Promise(resolveClosed => server.close(() => resolveClosed(true))));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const action = resolve(checkout, 'dist/index.js');

  for (const withFinding of [true, false]) {
    vulnerable = withFinding;
    const summaryFile = join(dir, `summary-${withFinding}.md`);
    const outputFile = join(dir, `output-${withFinding}`);
    await writeFile(summaryFile, '');
    await writeFile(outputFile, '');
    const env = {
      PATH: process.env.PATH, GITHUB_API_URL: `http://127.0.0.1:${address.port}`, GITHUB_REPOSITORY: 'example/fixture',
      GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: event, GITHUB_STEP_SUMMARY: summaryFile,
      GITHUB_OUTPUT: outputFile, 'INPUT_REPO-TOKEN': 'local-fixture', 'INPUT_FAIL-ON-SEVERITY': 'low',
      'INPUT_FAIL-ON-SCOPES': 'runtime, development, unknown', 'INPUT_SHOW-OPENSSF-SCORECARD': 'false',
    };
    const run = promisify(execFile)(process.execPath, [action], { cwd: dir, env, timeout: 15000 });
    if (withFinding) {
      await assert.rejects(run, { code: 1 });
      assert.match(await readFile(summaryFile, 'utf8'), /Synthetic fixture finding/);
      assert.match(await readFile(outputFile, 'utf8'), /GHSA-synthetic-fixture/);
    } else {
      await run;
      assert.doesNotMatch(await readFile(outputFile, 'utf8'), /GHSA-synthetic-fixture/);
    }
  }
  assert.equal(comparisons, 2);
});
