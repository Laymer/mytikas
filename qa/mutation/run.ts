import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { mutationScope, selectModules } from './scope.mjs';
import { countsFromReport, requirePlannedIds, requireScore, verifyBaselines } from './ratchet.mjs';

const baselineFile = 'docs/testing/mutation-baseline.json';
const modules = Object.keys(mutationScope);
const reportDir = 'reports/mutation';
const git = (...args: string[]) => execFileSync('git', ['--no-replace-objects', ...args], { encoding: 'utf8' });
const readJSON = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const describeError = (reason: unknown) => reason instanceof Error ? reason.message : String(reason);

function readCommit(sha: string | undefined, input: string) {
  if (!sha || !/^[0-9a-f]{40}$/.test(sha) || git('cat-file', '-t', sha).trim() !== 'commit')
    throw Error(`Expected an available full commit SHA for ${input}`);
  return sha;
}

function previousFloors(base: string, proposed: Record<string, Counts>) {
  if (git('ls-tree', '--name-only', base, '--', baselineFile).trim())
    return JSON.parse(git('show', `${base}:${baselineFile}`)).modules as Record<string, Counts>;
  // Bootstrap once on a base containing P18.2. A later baseline deletion still
  // has history, even if a subsequent PR tries to introduce the file again.
  if (git('rev-parse', '--is-shallow-repository').trim() !== 'false' ||
      git('log', '-1', '--full-history', '--format=%H', base, '--', baselineFile).trim())
    throw Error('Missing immutable mutation baseline or complete baseline history');
  git('merge-base', '--is-ancestor', '8cf4e86333d6e0dca5742354b23907f639910e2d', base);
  return proposed;
}

type Counts = ReturnType<typeof countsFromReport>;
type Plan = {mutant: {fileName: string, id: string}};

function event(directory: string, type: string) {
  const events = readdirSync(directory).filter(name => name.endsWith(`-${type}.json`));
  if (events.length !== 1) throw Error(`Missing or ambiguous Stryker event ${type}`);
  return readJSON(`${directory}/${events[0]}`);
}

function plannedMutants(directory: string): Map<string, string[]> {
  const plans: Plan[] = event(directory, 'onMutationTestingPlanReady').mutantPlans;
  const byPath = new Map<string, string[]>();
  for (const { mutant } of plans) {
    const path = relative(process.cwd(), mutant.fileName);
    const ids = byPath.get(path) ?? [];
    ids.push(mutant.id);
    byPath.set(path, ids);
  }
  return byPath;
}

function run() {
  const changedOnly = process.argv[2] === '--changed';
  const checkedOut = git('rev-parse', 'HEAD').trim();
  const head = readCommit(process.env.HEAD_SHA || (changedOnly ? undefined : checkedOut), 'HEAD_SHA');
  const base = readCommit(process.env.BASE_SHA || (changedOnly ? undefined : head), 'BASE_SHA');
  if (head !== checkedOut || git('status', '--porcelain', '--untracked-files=normal').length)
    throw Error('Run mutation measurement in a clean checkout of HEAD_SHA');
  const changed = git('diff', '--no-renames', '--name-only', '-z', base, head, '--').split('\0').filter(Boolean);
  const proposed: Record<string, Counts> = readJSON(baselineFile).modules;
  const prior = previousFloors(base, proposed);
  verifyBaselines(modules, prior, proposed);
  const selected = changedOnly ? selectModules(changed) : modules;

  const summary = { base, head, selected, preflight: [] as string[], modules: {} as Record<string, Counts>, errors: [] as string[] };
  for (const config of ['ts', 'racing'] as const) {
    const targets = selected.filter(path => mutationScope[path]?.config === config);
    if (!targets.length) continue;
    const directory = `${reportDir}/${config}`;
    rmSync(directory, { force: true, recursive: true });
    const files = git('ls-tree', '-r', '-z', head, '--', 'src', 'racing', 'tests', 'migrations', 'qa/mutation', 'qa/reliability',
      'scripts', 'public', 'package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.tests.json', `stryker.${config}.config.mjs`);
    const key = createHash('sha256').update(files).update(JSON.stringify([config, targets, process.version, process.platform, process.arch, 1])).digest('hex');
    try {
      if (config === 'racing' && process.env.GITHUB_ACTIONS === 'true')
        execFileSync(process.execPath, ['node_modules/playwright/cli.js', 'install', '--with-deps', 'chromium'], { stdio: 'inherit' });
      const preflight = changedOnly && config === 'racing';
      const flags = preflight ? ['--dryRunOnly'] : [];
      const child = spawnSync(process.execPath, ['node_modules/@stryker-mutator/core/bin/stryker.js', 'run', `stryker.${config}.config.mjs`, ...flags], {
        stdio: 'inherit', env: { ...process.env, MUTATION_MODULES: targets.join(','), MUTATION_CACHE_KEY: changedOnly ? key : '' },
      });
      if (child.error || child.status !== 0) throw Error(`Stryker ${config} failed (${child.error?.message ?? child.signal ?? child.status})`);
      const expectedTests = new Set(Object.values(mutationScope).filter(entry => entry.config === config).flatMap(entry => entry.tests));
      if (preflight) {
        const { result } = event(directory + '/events', 'onDryRunCompleted');
        const tests = result.tests as {id: string, status: number}[];
        if (result.status !== 'complete' || tests.length !== expectedTests.size ||
            tests.some(test => test.status !== 0 || !expectedTests.delete(test.id)))
          throw Error('Racing preflight did not pass every mapped scenario');
        summary.preflight.push(...targets);
        continue;
      }
      const report = readJSON(directory + '/mutation.json');
      const planned = plannedMutants(directory + '/events');
      const reportedTests = Object.keys(report.testFiles ?? {});
      if (expectedTests.size !== reportedTests.length || reportedTests.some(path =>
        !expectedTests.has(path) || report.testFiles[path].source !== readFileSync(path, 'utf8')))
        throw Error(`Incomplete or stale ${config} test population`);
      if ([...Object.keys(report.files), ...planned.keys()].some(path => !targets.includes(path)))
        throw Error(`Unexpected ${config} module`);
      for (const path of targets) {
        try {
          const counts = countsFromReport(path, report.files[path], readFileSync(path));
          requirePlannedIds(path, planned.get(path), report.files[path].mutants);
          summary.modules[path] = counts;
          requireScore(path, counts, prior[path]!, 'base');
          requireScore(path, counts, proposed[path]!, 'proposed');
        } catch (error) { summary.errors.push(describeError(error)); }
      }
    } catch (error) { summary.errors.push(describeError(error)); }
  }
  return summary;
}

mkdirSync(reportDir, { recursive: true });
try {
  const summary = run();
  writeFileSync(`${reportDir}/summary.json`, JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
  if (summary.errors.length) process.exitCode = 1;
} catch (error) {
  writeFileSync(`${reportDir}/summary.json`, JSON.stringify({ errors: [describeError(error)] }) + '\n');
  console.error(describeError(error));
  process.exitCode = 1;
}
