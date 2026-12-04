import { accessSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { mutationScope } from './scope.mjs';

// Select functions by declaration name so layout changes keep the parsing scope.
/** @param {string} file @param {string[] | undefined} names */
function mutationRanges(file, names) {
  if (!names) return [file];
  const tree = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  return names.map(name => {
    const fn = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
    if (!fn) throw new Error(`Missing mutation target ${file}#${name}`);
    const start = tree.getLineAndCharacterOfPosition(fn.getStart(tree)).line + 1;
    const end = tree.getLineAndCharacterOfPosition(fn.end).line + 1;
    return `${file}:${start}-${end}`;
  });
}

/** @param {'ts'|'racing'} config */
export function mutationConfig(config) {
  const scope = Object.entries(mutationScope).filter(([, module]) => module.config === config);
  const selected = process.env.MUTATION_MODULES?.split(',');
  const targets = selected ? scope.filter(([file]) => selected.includes(file)) : scope;
  if (!targets.length || (selected && targets.length !== selected.length))
    throw new Error('Invalid mutation module selection');
  const tests = [...new Set(scope.flatMap(([, module]) => module.tests))];
  for (const file of tests) accessSync(file);
  const key = process.env.MUTATION_CACHE_KEY;
  if (key && !/^[0-9a-f]{64}$/.test(key)) throw new Error('Expected a SHA-256 mutation cache key');
  const directory = `reports/mutation/${config}`;
  process.env.MUTATION_DIAGNOSTICS = resolve(directory, 'diagnostics');
  // Sample the property inputs reproducibly. Stryker enumerates all mutants.
  process.env.FC_SEED = '1';
  process.env.PBT_RUNS = '100';
  delete process.env.FC_PATH;
  process.env.TZ = 'UTC';
  return {
    mutate: targets.flatMap(([file, module]) => mutationRanges(file, module.functions)),
    checkers: config === 'ts' ? ['typescript'] : [],
    tsconfigFile: 'tsconfig.tests.json',
    testRunner: 'tap',
    tap: { testFiles: tests, nodeArgs: ['--random-seed=1', '--import', 'tsx', '--test-reporter=tap', '-r', '{{hookFile}}', 'qa/mutation/tap.mjs', '{{testFile}}'], forceBail: false },
    coverageAnalysis: 'perTest',
    incremental: Boolean(key),
    incrementalFile: `reports/mutation/cache/${config}-${key}.json`,
    reporters: ['progress', 'json', 'html', 'event-recorder'],
    eventReporter: { baseDir: `${directory}/events` },
    jsonReporter: { fileName: `${directory}/mutation.json` },
    htmlReporter: { fileName: `${directory}/mutation.html` },
    thresholds: { break: null },
    concurrency: 4,
    dryRunTimeoutMinutes: 10,
    tempDirName: `mutation-sandboxes/${config}`,
    cleanTempDir: 'always',
    ignorePatterns: ['coverage/', 'test-results/', 'dist/', 'landing-dist/', 'reports/', 'mutation-sandboxes/', '.stryker-tmp/'],
  };
}
