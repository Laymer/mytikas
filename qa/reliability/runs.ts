import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { seededOrder } from './seed.ts';

// Preserve the backend population and its ordinary order for existing callers.
export const suites = [
  'raid-calendar', 'raid-availability', 'fighters', 'member-home', 'addon-releases',
  'addon-upload', 'addon-files', 'discord-linking', 'moderation-recovery', 'blacklist-preview',
  'integration-health', 'rollout-pause', 'activation-edges', 'activation-rosters', 'run',
  'demo', 'demo-entrypoints', 'ingress', 'database', 'database-tls', 'entrypoints',
  'runtime-role', 'discord', 'discord-integration', 'worker-races',
];

export function runSuites(population: readonly string[], seed?: number) {
  const nativeOrder = process.allowedNodeEnvironmentFlags.has('--test-randomize') &&
    process.allowedNodeEnvironmentFlags.has('--test-random-seed');
  const files = seed === undefined ? population : seededOrder(population, seed);
  const root = resolve('test-results/backend');
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(root + '/' + (seed === undefined ? 'ordinary' : 'seed-' + seed) + '-');
  const results: {suite: string, exit: number | null, seconds: number, junit: boolean, error?: string}[] = [];
  for (const suite of files) {
    const report = resolve(dir, suite + '.xml');
    const orderFlags = nativeOrder && seed !== undefined ? ['--test-randomize', '--test-random-seed=' + seed] : [];
    const env = {...process.env};
    // Each child owns its reporters even when the launcher is itself under node:test.
    delete env.NODE_TEST_CONTEXT;
    delete env.P18_CASE_SEED;
    if (seed !== undefined) env.FC_SEED = String(seed);
    if (!nativeOrder && seed !== undefined) env.P18_CASE_SEED = String(seed);
    const start = performance.now();
    const child = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...orderFlags,
      '--test-reporter=spec', '--test-reporter-destination=stdout',
      '--test-reporter=junit', '--test-reporter-destination=' + report, 'tests/' + suite + '.ts'],
      {env, stdio: 'inherit'});
    const junit = existsSync(report) && statSync(report).size > 0;
    results.push({ suite, exit: child.status, seconds: (performance.now() - start) / 1000, junit,
      error: child.error?.message ?? child.signal ?? undefined });
    writeFileSync(resolve(dir, 'results.json'), JSON.stringify({seed: seed ?? null, files, nativeOrder, results}, null, 2) + '\n');
  }
  const failures = results.filter(r => r.exit !== 0 || !r.junit);
  console.log(`${results.length} backend files, ${failures.length} failed, seed ${seed ?? 'ordinary order'}. Reports: ${dir}`);
  for (const failure of failures) console.error(failure.suite, failure.error ?? failure.exit, 'JUnit:', failure.junit);
  return failures.length === 0;
}
