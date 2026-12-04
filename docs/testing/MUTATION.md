# Mutation comparison

P18.3 is in draft. The approved PR policy runs a TypeScript mutation comparison on affected modules and a scenario preflight for affected racing modules. Full comparisons run nightly or by manual dispatch. The racing preflight instruments the source and executes the five mapped suites for simulation, model properties, access, protocol and Chromium. It records their pass/fail results without assigning a mutation score.

A full comparison requires a clean checkout, exact head and base commits, all planned mutant IDs per module, identical reported source bytes and the configured test files. The score is the count classified by Stryker as killed divided by the combined killed, survived, uncovered and timed-out counts. Compile rejections are separate. Both proposed and immutable base floors are checked. Local PR-sized results are cached by configuration, targets, input trees and runtime. Full runs always use clean results.

The first full five-module TypeScript trial enumerated 539 mutants. The reinforced test population caught 70 of the initial 86 surviving replacements in independent single-site replays. The run after the calendar and cache decisions reported 383 killed, 17 survivors, 21 timeouts, one uncovered and 117 compile rejections. An additional Armory truncation case reaches the uncovered site. The final TypeScript measurement is recorded below. Independent baselines still require survivor review. The runner reports a missing baseline as a failure. [TypeScript survivor decisions and witnesses](mutation-triage-ts.md)

## Final TypeScript measurement

The clean run with the truncated Armory case took 9 minutes 25 seconds under concurrent local browser load. All five source files and the reported test files byte-matched this checkout. Report SHA-256 `3fe02599c7263203d179ee4d9d03044c6ce751bd2d2b05f8fb2b66a455be3390`.

| Module | Killed | Survived | Timed out | Uncovered | Compile-rejected |
| --- | ---: | ---: | ---: | ---: | ---: |
| `src/raid-calendar.ts` | 127 | 10 | 15 | 0 | 37 |
| `src/armory.ts` | 118 | 1 | 2 | 0 | 27 |
| `src/raid-holidays.ts` | 40 | 5 | 6 | 0 | 21 |
| `src/discord-delay.ts` | 6 | 0 | 0 | 0 | 2 |
| `src/validation.ts` | 91 | 1 | 0 | 0 | 30 |

## Local verification

* Nine mutation-report and selection fixtures plus 19 trusted-guard fixtures passed five consecutive times in 7.20–7.94 s per run. Removing ID reconciliation let an incomplete module report through (0.15 s). Removing mapped-test selection missed the two calendar modules (0.13 s). Removing the new protected QA path allowed a checker edit through (0.61 s). Other controls disabled exact-source, per-module population, ratio, count and status checks. Each broke its specific fixture.
* On an isolated Git fixture with development-only floors, an actual changed delivery-source run took 89.04 s and reported six kills and two compile rejections. A mapped racing-test-only change selected both racing modules and passed the three-suite preflight in 172.79 s. The fixture's synthetic floors are excluded from this branch.
* Exact development pins for the three Stryker 10.1.1 packages ran under Node 24. The scoped transitive overrides for minimatch, glob and qs resolved install-time audit findings. The resulting full and production audits had zero findings. Existing production coverage and its floors retain their own CI check.

The five-suite racing dry run passed in 146 seconds with the corrected sources. Changing the model or protocol test selects both racing modules. Removing either mapping in isolation broke the selection fixture for that filename. The combined integrity and mutation fixtures passed five consecutive times (28 tests per run, 6.32–6.65 seconds). Both TypeScript checks passed and the full npm audit reported zero findings.

## Racing measurement before the cutoff fix

The full trial took 35 minutes 15 seconds. The dry run took about 140 seconds and selected the browser for 409 of 450 mutants. The two measured source files match `7a86ff7`. All three test files match the mutation branch at `1a64fc7`, including its browser instrumentation. Report SHA-256 `0fbf8617fb6c7bf870254085968cc48784f5d537c2f032c894e09d1e7b6114a5`.

| Module | Killed | Survived | Timed out | Uncovered |
| --- | ---: | ---: | ---: | ---: |
| `racing/assets/course.js` | 155 | 98 | 3 | 10 |
| `racing/rooms.js` | 126 | 38 | 19 | 1 |

PR #40 changed the room simulation cutoff. The corrected trial below includes the model properties. Establishing a racing baseline still requires review of individual survivors. Advisory promotion also requires eligible hosted runs.

## Racing measurement after the cutoff fix

The clean run took 27 minutes 32 seconds and enumerated 462 mutants. All planned IDs, both racing sources and all five reported test files matched the integrated branch. The local run used Node 24, seed 1 and 12 Stryker workers. Report SHA-256 `da76987f79c5363b2100d3cdfe2a1a07ec0eb95f0d0ed5b6ac9fc09999dc4332`.

| Module | Killed | Survived | Timed out | Uncovered | Compile-rejected |
| --- | ---: | ---: | ---: | ---: | ---: |
| `racing/assets/course.js` | 159 | 104 | 3 | 0 | 0 |
| `racing/rooms.js` | 177 | 12 | 7 | 0 | 0 |

[Survivors by source location and replacement](mutation-triage-racing.md). Baseline approval and survivor decisions are pending. To reproduce the measurement from this branch after `npm ci`, run `env -u MUTATION_MODULES -u MUTATION_CACHE_KEY -u RACING_COVERAGE FC_SEED=1 ./node_modules/.bin/stryker run stryker.racing.config.mjs --concurrency 12`.
