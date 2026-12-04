const racingTests = ['tests/racing.mjs', 'tests/racing-model.test.mjs', 'tests/racing-access.mjs', 'tests/racing-protocol.test.ts', 'tests/racing-browser.mjs'];
/** @type {Record<string, {config:'ts'|'racing', tests:string[], functions?:string[]}>} */
export const mutationScope = {
  'src/validation.ts': { config: 'ts', tests: ['tests/mutation/validation.test.ts', 'tests/unit/names.test.ts', 'tests/unit/blacklist.test.ts', 'tests/run.ts'] },
  'src/armory.ts': { config: 'ts', functions: ['parseProfile', 'membershipResult'], tests: ['tests/mutation/armory.test.ts', 'tests/run.ts'] },
  'src/raid-calendar.ts': { config: 'ts', tests: ['tests/mutation/raid-calendar.test.ts', 'tests/unit/calendar.test.ts', 'tests/raid-calendar.ts', 'tests/raid-availability.ts'] },
  'src/raid-holidays.ts': { config: 'ts', tests: ['tests/mutation/raid-holidays.test.ts', 'tests/unit/calendar.test.ts', 'tests/raid-availability.ts'] },
  'src/discord-delay.ts': { config: 'ts', tests: ['tests/unit/discord-delay.test.ts', 'tests/discord-delay.ts', 'tests/run.ts'] },
  'racing/rooms.js': { config: 'racing', tests: racingTests },
  'racing/assets/course.js': { config: 'racing', tests: racingTests },
};

/** @param {string[]} changed */
export function selectModules(changed) {
  const modules = Object.keys(mutationScope);
  if (changed.some(path => path === 'docs/testing/mutation-baseline.json' ||
      path.startsWith('qa/mutation/') || path.startsWith('qa/reliability/') || path.startsWith('stryker.') || path.startsWith('tsconfig') ||
      path === 'package.json' || path === 'package-lock.json' || path === 'tests/harness.ts' ||
      path.startsWith('tests/fixtures/') || path === 'tests/unit/fc-setup.ts')) return modules;
  return modules.filter(path => changed.includes(path) || mutationScope[path]?.tests.some(test => changed.includes(test)));
}
