import { run } from '../.github/test-integrity/guard.mjs';

process.exitCode = run(process.env);
