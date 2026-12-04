// The same course module runs in each rider's browser and on the server.
// Bridge the TAP runner's active mutant and per-file coverage across those VMs.
const course = 'racing/assets/course.js';
const selected = process.env.MUTATION_MODULES?.split(',');
const namespace = !selected || selected.includes(course) ? process.env.STRYKER_NAMESPACE : undefined;

/** @param {import('@playwright/test').BrowserContext} context */
export async function prepareMutationContext(context) {
  if (!namespace) return;
  await context.addInitScript(({ namespace, activeMutant }) => {
    Object.defineProperty(globalThis, namespace, { value: { activeMutant }, configurable: true });
  }, { namespace, activeMutant: process.env.__STRYKER_ACTIVE_MUTANT__ });
}

/** @param {import('@playwright/test').Page} page */
export async function collectMutationCoverage(page) {
  if (!namespace || process.env.STRYKER_DRY_RUN !== 'true') return;
  const counts = await page.evaluate(name => Reflect.get(globalThis, name)?.mutantCoverage?.static, namespace);
  const local = Reflect.get(globalThis, namespace).mutantCoverage;
  if (!counts || !local) throw new Error('Missing course mutation coverage from browser or server');
  for (const [id, hits] of Object.entries(counts)) {
    local.static[id] = (local.static[id] ?? 0) + hits;
  }
}
