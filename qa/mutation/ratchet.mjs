// @ts-check

/** @typedef {{Killed:number, Survived:number, Timeout:number, NoCoverage:number, CompileError:number}} Counts */
const empty = () => ({ Killed: 0, Survived: 0, Timeout: 0, NoCoverage: 0, CompileError: 0 });

/**
 * @param {string} path
 * @param {{source:string,mutants:{id:string,status:string}[]} | undefined} entry
 * @param {string | Buffer} source
 * @returns {Counts}
 */
export function countsFromReport(path, entry, source) {
  if (typeof entry?.source !== 'string' || !Array.isArray(entry.mutants) || !entry.mutants.length)
    throw Error(`Missing or empty mutation report for ${path}`);

  const reported = Buffer.from(entry.source, 'utf8');
  const canonical = typeof source === 'string' ? Buffer.from(source, 'utf8') : source;
  if (reported.toString('utf8') !== entry.source || !reported.equals(canonical))
    throw Error(`Stale mutation report source for ${path}`);

  const counts = empty();
  const ids = new Set();
  for (const mutant of entry.mutants) {
    if (!mutant || typeof mutant.id !== 'string' || !mutant.id.trim() || ids.has(mutant.id))
      throw Error(`Missing or duplicate mutant ID for ${path}: ${mutant?.id}`);
    const status = mutant.status;
    if (typeof status !== 'string' || !Object.hasOwn(counts, status))
      throw Error(`Incomplete mutation result for ${path}: mutant ${mutant.id}, status ${status}`);
    ids.add(mutant.id);
    counts[/** @type {keyof Counts} */ (status)]++;
  }
  return counts;
}

/** @param {string} path @param {Counts} counts */
export function denominator(path, counts) {
  const keys = /** @type {(keyof Counts)[]} */ (Object.keys(empty()));
  if (!counts || Object.keys(counts).length !== keys.length ||
      keys.some(key => !Object.hasOwn(counts, key) || !Number.isSafeInteger(counts[key]) || counts[key] < 0))
    throw Error(`Invalid or missing mutation counts for ${path}`);

  const executable = counts.Killed + counts.Survived + counts.Timeout + counts.NoCoverage;
  if (!executable) throw Error(`No executable mutants for ${path}`);
  if (!Number.isSafeInteger(executable)) throw Error(`Invalid executable mutant count for ${path}`);
  return executable;
}

/** @param {string} path @param {Counts} actual @param {Counts} floor @param {string} label */
export function requireScore(path, actual, floor, label) {
  const measured = denominator(path, actual);
  const target = denominator(path, floor);
  if (BigInt(actual.Killed) * BigInt(target) < BigInt(floor.Killed) * BigInt(measured))
    throw Error(`${path}: ${label} kill fraction ${actual.Killed}/${measured} below ${floor.Killed}/${target}`);
}

/**
 * @param {Iterable<string>} scopePaths
 * @param {Record<string, Counts>} baseModules
 * @param {Record<string, Counts>} proposedModules
 */
export function verifyBaselines(scopePaths, baseModules, proposedModules) {
  const scope = new Set(scopePaths);
  if (!scope.size) throw Error('Empty mutation scope');
  for (const [label, modules] of /** @type {const} */ ([['base', baseModules], ['proposed', proposedModules]])) {
    if (!modules || typeof modules !== 'object' || Array.isArray(modules))
      throw Error(`Invalid ${label} mutation baseline`);
    for (const path of scope) {
      if (!Object.hasOwn(modules, path)) throw Error(`Missing ${label} mutation baseline for ${path}`);
    }
    for (const path of Object.keys(modules)) {
      if (!scope.has(path)) throw Error(`Unexpected module in ${label} mutation baseline: ${path}`);
    }
  }
  for (const path of scope) {
    requireScore(path, /** @type {Counts} */ (proposedModules[path]),
      /** @type {Counts} */ (baseModules[path]), 'proposed baseline');
  }
}

/** @param {string} path @param {string[] | undefined} planned @param {{id:string}[]} results */
export function requirePlannedIds(path, planned, results) {
  const ids = new Set(planned);
  if (!planned?.length || ids.size !== planned.length || results.length !== ids.size ||
      results.some(mutant => !ids.delete(mutant.id)))
    throw Error(`Mutation report differs from the planned IDs for ${path}`);
}
