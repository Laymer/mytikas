import 'tsx/esm';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
const { validateQuarantine } = await import('../qa/reliability/quarantine.ts');
const { runSuites, suites } = await import('../qa/reliability/runs.ts');

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { seed: {type: 'string'}, repetitions: {type: 'string', default: '1'}, 'check-registry': {type: 'boolean'} },
});
const entries = JSON.parse(readFileSync('tests/quarantine.json', 'utf8'));
validateQuarantine(entries, new Date(), suites);
if (entries.length) console.log('Quarantined cases still running:', JSON.stringify(entries));
if (!values['check-registry']) {
  const seed = values.seed === undefined ? randomInt(1, 0x7fffffff) : Number(values.seed);
  const repetitions = Number(values.repetitions);
  if (!Number.isSafeInteger(seed) || seed < 1 || !Number.isSafeInteger(repetitions) || repetitions < 1 ||
      seed + repetitions - 1 > 0x7fffffff) throw Error('Expected positive 31-bit seeds and repetition count');
  const files = positionals.length ? positionals : suites;
  for (const name of files) if (!suites.includes(name)) throw Error('Unknown backend suite: ' + name);
  for (let i = 0; i < repetitions; i++) {
    console.log('Starting randomized backend run, seed', seed + i);
    if (!runSuites(files, seed + i)) process.exitCode = 1;
  }
}
