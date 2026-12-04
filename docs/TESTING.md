# Test integrity

## Reviewing a proposed test change

P18.1 compares committed Git trees and reports findings per file. Start with the PR's base and head commit IDs. In a checkout containing the trusted base tooling and its locked TypeScript dependency, run the following from the root of a repository that contains both objects:

```sh
BASE_SHA="$base_commit" HEAD_SHA="$head_commit" node scripts/check-test-integrity.mjs
```

Set `base_commit` and `head_commit` to the full commit IDs before running the command. To inspect an untrusted proposal, keep the program and dependencies on the trusted base. Fetch the proposed Git object separately and leave it unexecuted. In a separate development checkout, verify changes to the guard with:

```sh
./node_modules/.bin/tsc -p tsconfig.test-integrity.json
node --test tests/check-test-integrity.test.mjs tests/test-integrity-approval.test.mjs
```

### Fixture oracles

| Proposed change | Expected integrity result |
| --- | --- |
| Add an assertion, or move an intact test within the suite | Pass. Working tree changes and later commits do not affect the specified head. |
| Delete a test, or move it outside the test tree | Record the original path as a deleted test. |
| Remove an assertion while renaming a file or adding assertions elsewhere | Report the loss for the affected file. |
| Replace an assertion with a comment or a quoted example | Report the loss of executable assertions. |
| Introduce a focused, skipped or todo test | Identify the modifier and affected test file. |
| Reduce a coverage floor | Report the metric reduction and the protected-file change. The mandatory coverage check still enforces the base floor. |
| Edit protected QA infrastructure, including the guard itself | Identify the path, using the trusted policy to evaluate the proposed edit. |
| Apply an authorized override, then remove it | Retain every finding. Approval accepts the advisory findings for the reviewed change. Without approval the same findings produce failure. |
| Supply an unavailable base commit | Fail evaluation even when an override was requested. |

The guard compares deletions throughout `tests/` and parses regular JS/TS test files with the locked TypeScript parser. It counts calls to Node assertions and Playwright matchers and compares restrictions by rule and test name. A renamed test is parsed using each revision's own file extension. Unsupported syntax or unreadable Git objects stop the comparison.

Protected paths include both integrity workflows and their implementation and fixtures, workflow/action definitions, suite launchers, coverage collectors and gates, package and typecheck configuration, the visual reference in `tests/visual.ts`, documented baselines and the quarantine registry. The exact path patterns live in [.github/test-integrity/guard.mjs](../.github/test-integrity/guard.mjs).

Assertion counts detect removals. A same-count rewrite can still weaken a test. Review expected values, refusal conditions, and whether the suite entrypoint still executes the scenario. For coverage definitions and raw-input requirements, see [coverage measurement](COVERAGE.md).

## CI and review

The read-only **Test integrity (advisory)** workflow runs on a PR targeting main. It checks out the event's base SHA, fetches the PR as Git objects, verifies the fetched head SHA, and installs the trusted base lockfile with install scripts disabled. The base guard parses test source and compares Git blob IDs. It emits JSON with both commits, the override decision and findings. An exit status of 0 means the comparison passed or its findings were approved, 1 means findings need review, and 2 means the comparison could not be completed. Consult the job summary and download the complete evidence artifact when reviewing a change.

The separate **Test integrity fixtures** workflow runs proposed fixture and type checks on the exact PR head using a read-only `pull_request` job. Both workflows are advisory. The existing `ci-required` aggregate continues to enforce its own raw inputs and coverage floors.

### Owner approval

Review all findings for the exact base and head. Laymer can apply `qa-integrity-approved` on the PR to accept the reported changes. The workflow verifies the GitHub account ID, current PR and label state. Removing the label triggers re-evaluation. A new revision needs a fresh review and label application. A rerun of an old workflow cannot approve the change. Approval is recorded alongside the findings and cannot fix an incomplete comparison.

### Bootstrap and rollout

The upstream base predates this workflow and its guard. The first contribution requires separate human review of the workflow permissions, base checkout, Git object handling, owner override and fixtures. Review the initial changes directly. Hosted trusted-base comparisons begin with subsequent PRs after the reviewed bootstrap reaches main. Keep the two advisory jobs outside the aggregate until the promotion ledger contains ten eligible green runs on distinct heads, a demonstrated failure, measured PR wall time and owner approval.

This change affects developer commands, review evidence and CI. It has no application, database or production rollout step. Revert the P18.1 commit to remove the advisory checks.

## P18.1 verification record

Upstream main was `83e1874f9eb124e9fb3d14e90dde1336bd982bc8`. Branch `qa/p18-1-integrity` incorporated P18.0 at `46f258a2866f607e7f88637316053063e94833a9`. Review the milestone's own diff with `git diff qa/p18-0-baseline..qa/p18-1-integrity`.

- `npm run build`, `npm run typecheck` and `./node_modules/.bin/tsc -p tsconfig.test-integrity.json` passed on Node 24.19.0. The last command checks the JavaScript policy, CLI and both fixture suites.
- `node --test --test-reporter=tap tests/check-test-integrity.test.mjs tests/test-integrity-approval.test.mjs` passed all 23 deterministic cases on five consecutive runs (3.377, 3.377, 3.379, 3.373 and 3.348 seconds).
- `INTEGRITY_OVERRIDE=1 node tests/check-coverage.mjs` passed its independent refusal fixtures, including a proposed baseline reduction.
- `actionlint .github/workflows/test-integrity*.yml` passed with actionlint 1.7.12. Checkout v4.2.2, setup-node v4.4.0 and upload-artifact v4.6.2 resolved to the pinned commits with `git ls-remote`.
- `npm run coverage:utilities` followed by `COVERAGE_BASE_SHA=83e1874f9eb124e9fb3d14e90dde1336bd982bc8 npm run coverage:check` passed with fresh utility data and the local P18.0 frontend/backend reports. Utilities measured 90.59% lines/statements, 94.55% functions and 90.10% branches. The utilities collector includes the three-line CLI under scripts. The QA policy under .github is exercised in the advisory fixture suite.
- A local retrospective of PR #34 used `BASE_SHA=9555cd85e52c5f96e0b1226af67a90f6907b3f6e HEAD_SHA=8435c0b50844a97202c607a1ad37398fab7b911e node scripts/check-test-integrity.mjs`. Five invocations returned 1 for the CI workflow, package manifest and lockfile, taking 0.184–0.205 seconds per invocation. Hosted setup time and the effect on PR wall time await rollout.

### Git fixture failure demonstrations

Run the following command against each independently modified copy of `.github/test-integrity/guard.mjs`, substituting the pattern from the table. The test file and CLI entrypoint use the original sources. Each altered guard caused an assertion failure in every selected fixture. The fixtures use deterministic Git trees. No seed, shrink path or timeout contributed to these failures.

```sh
node --test --test-reporter=tap --test-name-pattern "$pattern" tests/check-test-integrity.test.mjs
```

| Test name pattern | Single change in the copied guard | Observed refusal | Elapsed (s) |
| --- | --- | --- | ---: |
| `clean additions` | Read `head` from `git('rev-parse', 'HEAD').trim()`. | The later committed focused test made the guard exit 1 for a clean requested head. | 0.267 |
| `faithful test rename\|rename with an assertion loss` | Replace `--find-renames` with `--no-renames`. | Both fixtures reported deletion. The intact rename required a pass and the weakened rename required an assertion loss on the new path. | 0.409 |
| `deleting a test\|moving an intact` | Disable the branch that adds `deleted-test`. | Both removals returned 0 instead of 1. | 0.392 |
| `comments and string` | In `inspectTest` return `(text.match(/assert\.\w+\(/g) ?? []).length` for the count. | A comment and string replaced a real assertion and passed. | 0.233 |
| `removing a named\|removing a browser\|namespace registration` | Disable `if (next.count < old.count)` in `compareTests`. | Both alias removals passed and the nested-context fixture lacked its required assertion-loss finding. | 0.574 |
| `introducing test` | Omit `for (const property of path.slice(1)) mark(property)`. | Each of only, skip and todo returned 0 instead of 1. | 0.573 |
| `node:test options` | Iterate an empty array in the runner-options loop. | The newly focused case passed. | 0.228 |
| `a lowered floor` | Remove `value < old` from the comparison. | Only the protected path appeared for the reduction from 90 to 89. | 0.230 |
| `a proposed self-edit\|changes to gate` | Disable `protectedPaths.some(...)` in the path loop. | Both the guard edit and the protected configuration/collector changes passed. | 0.390 |
| `the owner override` | Ignore the override in the final exit code. | The approved synthetic change exited 1. | 0.231 |
| `a missing immutable base` | Return 0 from the error handler. | A nonexistent commit and an override returned 0 instead of operational failure 2. | 0.223 |

The additional rename fixture failed when the base TSX blob was parsed using the head's TS extension (exit 2, `Could not parse tests/render.ts.`). The protected-file fixture also failed when the path list omitted the visual baseline. Both passed after the fixes.

### Approval fixture failure demonstrations

Run `node --test tests/test-integrity-approval.test.mjs` after applying each change independently to a disposable copy of `.github/test-integrity/approval.mjs`. Each indicated test failed by assertion. The fixtures use GitHub-shaped synthetic events and require no network or credentials.

| Change to the approval function | Case that caught the change |
| --- | --- |
| Always deny approval | A valid owner label on the reviewed open PR returned false. |
| Remove the initial-attempt requirement | A replay returned true. |
| Ignore the actor on the latest label event | A contributor's reapplication after removal returned true. |
| Omit the live head comparison | A stale review passed without the expected refusal. |

The owner reviewed the bootstrap before PR #35. Its hosted fixtures passed and required CI completed in 7m30s. The repository owner authorized Actions policy 22874 for the trusted workflow file after GitHub blocked its first event. A subsequent hosted run on PR #36 started under that policy. Promotion still requires ten eligible heads and separate owner approval.

## Discord delivery deferrals

Q2 applies the one-hour maximum to newly scheduled HTTP 429 retries and successful responses reporting zero remaining quota. The owner approved this correction after the P18.0 baseline. On branch `fix/p18-discord-delay-cap`, regression commit `bb9d1fc` precedes the policy change. The upstream planning base was `83e1874` and the local P18.1 prerequisite was `b06b401`.

`node --import tsx --test --test-reporter=tap tests/discord-delay.ts` creates an isolated PostgreSQL database and a loopback HTTP responder. Each test queues two jobs, processes one response and checks the claimed job, the singleton pause and the other job's deadline against the database's clock. The 429 fixture supplies a 30-second header and an 86,400-second body. The successful fixture supplies zero remaining quota and an 86,400-second reset. Before correction, both tests failed their deadline assertions: each of the three timestamps was 86,400 seconds ahead. The failing run took 3.58 seconds. With the new policy, both passed in five consecutive runs (3.84, 3.70, 3.64, 3.37 and 3.42 seconds). Both fixtures use fixed input and reached the corresponding response path. This regression has a separate advisory CI job.

Deploy the updated worker to apply the cap to new scheduling decisions. Existing stored deadlines retain their timestamps. Each newly received hint can defer work again. The email schedule remains independent. Rollback restores the previous worker behavior for later responses. No schema or data migration is required.

## Fast unit and property tests (P18.2)

`npm run test:unit` runs the Node test runner with fast-check, with 100 examples per property and seed 1 by default. Override the count with `PBT_RUNS` and the seed with `FC_SEED`. To replay a specific shrink path, select its original test and use the seed, path, time zone and fast-check version from the failure. For example, the prefix-anchor failure recorded below can be replayed against that mutant with:

```sh
TZ=UTC FC_SEED=377 FC_PATH=0:0:0:0:0:0:0:0 node --import tsx --test \
  --test-name-pattern 'invalid prefix' tests/unit/names.test.ts
```

The advisory workflow runs the lane in UTC, America/Los_Angeles and Pacific/Kiritimati on PRs. Each job reports its own outcome and uploads the console log. The UTC nightly or manually dispatched coverage job runs the integration and unit suites under one c8 collector. Locally, use `npm run coverage:backend:with-unit` and inspect `coverage/backend-with-unit/coverage-summary.json`. Use `npm run coverage:backend` to reproduce the integration-only report consumed by the required coverage gate.

### Property oracles and failure evidence

Each row identifies a deliberately broken implementation that failed an assertion. Times below are wall seconds for the focused test process. All comparisons used isolated fixtures. The name/report/delivery runs used seed 377 and the calendar runs used seed 1. Paths are fast-check replay paths.

| Property and contract | Change in the disposable implementation | Counterexample and outcome | Path | Seconds |
| --- | --- | --- | --- | ---: |
| Valid Unicode display and key (README, applicant workflow) | Omit NFKC on input | Fullwidth `ＡＡ ＡＡ` remained fullwidth instead of `AA AA` | `0:0:0:0:0:0` | 0.160 |
| Invalid prefix must receive the name refusal | Drop the leading regex anchor | `!AA AA` was accepted | `0:0:0:0:0:0:0:0` | 0.166 |
| Invalid suffix must receive the same refusal | Drop the trailing anchor | `AA AA!` was accepted | `0:0:0:0:0:0:0:0` | 0.156 |
| Both parts contain 2–24 letters | Permit a one-letter first part | `b AA` was accepted | `0:0:0:0:0` | 0.158 |
| Three-field blacklist record (moderation-recovery.ts and member-home.ts) | Store first name as reason | `Silver` replaced `Officer's record: item 0.` | `0:0:0:0` | 0.187 |
| Unsupported blacklist messages produce no report | Remove bot-author filter | Bot message returned a populated report | `0:0:0:0` | 0.172 |
| Wednesday reset (user manual, raid availability) | Use UTC for all zones | Budapest week 0, offset 0 yielded 2025-12-31 instead of 2026-01-07 | `1` | 0.227 |
| DST gap and overlap (existing raid-calendar scenarios) | Advance two half-hours per slot | Overlap index 196 saw 169 slots instead of 338 | `0` | 0.224 |
| Country-level civil holidays (RAID-HOLIDAYS.md and pinned date-holidays data) | Read start year only | Week 51 lost US New Year's Day on 2022-01-01 | `1` | 0.358 |
| Discord retry schedule (README and approved Q2) | Start at 30 s, or omit cap on retry hints | Attempt 1 yielded 30 instead of 15, or hint 3601 yielded 3601 instead of 3600 | `0:0` | 0.160 / 0.165 |
| Discord successful-response pause (Q2) | Omit quota cap, or round up a fractional pause | 3601 exceeded 3600, or 0.25 became 1 | `0:0` | 0.153 / 0.157 |

Malformed names must throw HTTP 400 with “Enter your first name and surname, separated by a space (2–24 letters each).” The valid-name example includes compatibility forms, decomposed accents, astral case, Han letters, nonbreaking space and 2/24-letter boundaries. Calendar examples explicitly hit the millisecond before and at each reset, the repeated Budapest 02:00/02:30, both sides of the New York spring gap, and substitute and shared holidays across the year boundary. Both delivery properties exercise the short, fractional and over-one-hour cases. Database-backed permissions remain in integration.

### Verification and rollout

`npm install --save-dev --save-exact fast-check@4.11.0` added the development dependency and locked pure-rand 8.4.2. The full audit and production-only high-severity audit passed. Build, TypeScript checks and actionlint passed. The application behavior correction and its rollout are documented separately under Discord delivery deferrals. Reverting the unit milestone removes its development dependency and advisory jobs.

Local repetitions used `TZ="$zone" FC_SEED="$seed" npm run test:unit` for every integer seed from 1 through 20 in each zone.

| Zone | Completed / attempted | Elapsed per run (s) |
| --- | ---: | ---: |
| UTC | 20 / 20 | 0.462–0.523 |
| America/Los_Angeles | 20 / 20 | 0.468–0.510 |
| Pacific/Kiritimati | 20 / 20 | 0.465–0.505 |

The unit branch started at upstream `83e1874`, incorporated the integrity bootstrap `b06b401` and the separate Q2 correction (published as `3be4db0`). The latter is the base for reviewing the unit milestone alone. On that source tree, both coverage invocations measured 98.54% lines/statements and 100% functions. `npm run coverage:backend` measured 92.50% branches and `TZ=UTC FC_SEED=1 npm run coverage:backend:with-unit` measured 92.51%. The independent immutable-floor check passed using the fresh integration report and the previously measured frontend and utilities reports.

## Access and failure contracts (P18.4)

`npm run test:security` starts the local access-contract lane. The [access contract ledger](testing/ACCESS-CONTRACTS.md) records registered operations, actor and workflow witnesses, property counts, failure demonstrations and outstanding coverage.
