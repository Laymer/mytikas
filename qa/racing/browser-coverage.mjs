import { readFile, readdir } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import v8ToIstanbul from 'v8-to-istanbul';
import coverageLibrary from 'istanbul-lib-coverage';
import reportLibrary from 'istanbul-lib-report';
import reports from 'istanbul-reports';

// Run the existing collector first. All three original inputs and their
// independently measured public/*.js denominator are part of this invocation.
await import('../../scripts/browser-coverage.mjs');
const files = (await readdir('racing/assets')).filter(file => file.endsWith('.js')).sort();
const { origin, entries } = JSON.parse(await readFile('coverage/raw/frontend/racing.json', 'utf8'));
const local = new URL(origin);
if (local.origin !== origin || local.protocol !== 'http:' || local.hostname !== '127.0.0.1' || !Array.isArray(entries) || !entries.length)
  throw Error('Missing or malformed loopback racing browser coverage');
const map = coverageLibrary.createCoverageMap({});
for (const entry of entries) {
  if (!entry.url) continue;
  const file = basename(new URL(entry.url).pathname);
  if (!files.includes(file)) continue;
  if (entry.url !== `${origin}/api/racing/assets/${file}`) throw Error(`Unexpected racing asset URL for ${file}`);
  const path = resolve('racing/assets', file);
  const bytes = await readFile(path);
  const source = bytes.toString('utf8');
  if (source !== entry.source || !bytes.equals(Buffer.from(source, 'utf8'))) throw Error(`Coverage/source mismatch for ${file}`);
  if (!Array.isArray(entry.functions) || !entry.functions.length) throw Error(`Missing V8 functions for ${file}`);
  for (const fn of entry.functions) {
    if (typeof fn.functionName !== 'string' || typeof fn.isBlockCoverage !== 'boolean' || !Array.isArray(fn.ranges) || !fn.ranges.length)
      throw Error(`Invalid V8 function for ${file}`);
    for (const r of fn.ranges) {
      if (!Number.isSafeInteger(r.count) || r.count < 0 || !Number.isSafeInteger(r.startOffset) || !Number.isSafeInteger(r.endOffset) ||
          r.startOffset < 0 || r.endOffset <= r.startOffset || r.endOffset > source.length) throw Error(`Invalid V8 range for ${file}`);
    }
  }
  const converter = v8ToIstanbul(path, 0, { source });
  await converter.load();
  converter.applyCoverage(entry.functions);
  map.merge(converter.toIstanbul());
}
for (const file of files) {
  if (!map.files().includes(resolve('racing/assets', file))) throw Error(`Missing racing browser asset ${file}`);
}
for (const group of ['racing-browser', 'frontend-with-racing']) {
  if (group === 'frontend-with-racing') map.merge(JSON.parse(await readFile('coverage/frontend/coverage-final.json', 'utf8')));
  const context = reportLibrary.createContext({ dir: `coverage/${group}`, coverageMap: map });
  for (const format of ['text', 'json-summary', 'html']) reports.create(format).execute(context);
}
