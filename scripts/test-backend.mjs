import 'tsx/esm';
const { runSuites, suites } = await import('../qa/reliability/runs.ts');

if (!runSuites(suites)) process.exitCode = 1;
