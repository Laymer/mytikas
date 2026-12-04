// The TAP plugin instruments this process. Keep legacy assertion suites in it
// so Stryker receives both their failures and their per-file mutation coverage.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const file = process.argv[2];
assert.ok(file, 'Expected a mutation test file');
const url = pathToFileURL(resolve(file)).href;
if (file.endsWith('.test.ts') || file.endsWith('.test.mjs') || file.endsWith('/discord-delay.ts') || file.endsWith('/run.ts')) {
  await import(url);
} else {
  test(file, async () => {
    try {
      await import(url);
    } catch (error) {
      // The plugin reduces a TAP failure to its test name. Preserve the actual
      // initial-run exception so fixture failures can be diagnosed from CI.
      const directory = process.env.MUTATION_DIAGNOSTICS;
      if (directory && process.env.STRYKER_DRY_RUN === 'true') {
        mkdirSync(directory, { recursive: true });
        writeFileSync(resolve(directory, basename(file) + '.txt'), String(error instanceof Error ? error.stack : error));
      }
      throw error;
    }
  });
}
