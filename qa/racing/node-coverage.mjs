import { spawnSync } from 'node:child_process';

// c8 collects all child processes in the same lane. Run the existing Fleet and
// access scenarios as well as the independently seeded model.
for (const args of [
  ['tests/racing.mjs'],
  ['--import', 'tsx', 'tests/racing-access.mjs'],
  ['--import', 'tsx', '--test', 'tests/racing-protocol.test.ts'],
  ['--import', 'tsx', '--test', 'tests/racing-model.test.mjs'],
]) {
  const child = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status !== 0) process.exit(child.status ?? 1);
}
