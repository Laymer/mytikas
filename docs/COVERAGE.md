# Coverage measurement and gaps

Initial measurement on Node 24, 2026-11-09:

| Group | Lines | Statements | Functions | Branches |
|---|---:|---:|---:|---:|
| Backend (including demo) | 86.97% | 86.97% | 91.37% | 82.86% |
| Browser | 93.05% | 93.05% | 100% | 92.71% |
| Executable Node utilities | 45.12% | 45.12% | 47.05% | 73.26% |

The recovery/error-path follow-up measures 87.00% backend lines/statements and 82.94% branches, plus 97.06% frontend lines/statements, 97.54% branches and 100% named functions locally. The frontend floor is raised to 97.06% lines/statements and 97.5% branches; branch rounding avoids observed V8 denominator variation between equivalent runs. The entrypoint follow-up measures backend 92.28% lines/statements, 94.73% functions and 83.91% branches, and utilities 45.61% lines/statements, 47.05% functions and 73.68% branches. Floors are raised accordingly, with a small branch-denominator rounding allowance.

These are V8/c8/Istanbul measurements, not a claim of 95% coverage or exhaustive behavioral testing. Browser function coverage counts V8 named function entries; anonymous callbacks are also reflected in executable line/branch ranges. SQL and Bash are tested behaviorally and are not represented by these percentages.

`npm run coverage:backend` runs independent integration suites and includes every `src/**/*.ts` file, including unused CLI/demo entrypoints at zero. `npm run coverage:utilities` runs helper/build/restore/gate tests and includes executable `.mjs` and `.ts` under scripts, including smoke/screenshot and reporting tools at zero when unexecuted. Fixtures that copy a utility into a temporary directory are mapped back only after a preload verifies byte-identical source and records a SHA256; stale, missing or malformed evidence rejects the report. Reporting orchestration itself is included, so its unexecuted parent process lowers utility coverage rather than being silently excluded.

Browser collection requires `FRONTEND_COVERAGE=1 npm run test:browser` `FRONTEND_COVERAGE=1 npm run test:roster:browser`, and `FRONTEND_COVERAGE=1 npm run test:landing:browser`, then `npm run coverage:frontend`. All three raw reports are mandatory. Every owned `public/*.js` file is included, including runtime and content scripts; no data-only JavaScript exclusion is currently needed. Source content must match the canonical repository file and V8 ranges are validated before merging. Assets without executable JavaScript, tests, dependencies and generated output are outside these three groups.

Raw directories are separate for backend, utilities and browser suites. Utility and browser merges sort their inputs and fail on missing/empty/malformed reports. HTML and JSON summaries live in ignored `coverage/<group>` directories and are uploaded by CI for seven days. The checked-in baseline is validated against measurements. PR CI loads the baseline from the immutable base SHA and rejects reductions to the proposed baseline as well as measured regressions. The only initial-establishment exception is the explicit audited bootstrap SHA that predates coverage; subsequent PRs cannot use their own baseline to weaken the gate.

Priority gaps toward 95%:

1. P12/P07: remaining demo and malformed upstream response paths. Real PTY admin bootstrap, password authentication, graceful web shutdown and the forced 30-second shutdown deadline are now exercised. Discord overlapping claims, lease expiry and SIGKILL-after-acceptance recovery now have real database/process tests.
2. P12/P02: utility process error branches, PostgreSQL tool extraction, native restore execution, secret generator, screenshot/live-smoke entrypoints, and coverage reporters themselves. Separate container/recovery tests exercise some of these without contributing to this coverage group.
3. P11: frontend error branches, all staff mutation ambiguity paths, comprehensive all-page visual/accessibility checks. Desktop/mobile header and hero pixels now match the original commit exactly, and keyboard form/error behavior is tested. Chromium/Firefox workflows and a narrow two-host HTTPS/mobile/keyboard smoke pass locally; WebKit passes with CI-provisioned OS libraries.
4. P08: managed-provider deployment. Published-image upgrade and rollback have been rehearsed against separately provisioned PostgreSQL with verified TLS and separate owner/runtime credentials. Real PostgreSQL tests now verify trusted-CA TLS success, wrong-CA rejection and hostname mismatch, including migrations/readiness over TLS.

The addon publishing update pins patched glob and minimatch versions for the coverage tools. Both production-only and full npm audits passed during the update. OS image scanning and software inventory are now mandatory CI artifacts; see IMAGE-SECURITY.md for the explicit gate and remaining unfixed base-image findings.

Cloudflare automation follow-up: utility line/statement coverage measures 58.93%, functions 67.85%, branches 85.49%; the new setup command itself measures 94.71% lines and 96.55% branches using isolated fake APIs. Utility floors increase; no production credentials or live mutations are used by CI.


The addon publishing suite exercises multipart uploads, retry identity, visibility changes during download pauses, authenticated downloads, role revocation, folder round-trips and optional checksum comparison. The demo suite starts the real web, worker and CLI entrypoints against marked and unmarked databases. Utility coverage includes isolated credential generation, historical secret-file detection and recovery-tool setup/cleanup. The enforced thresholds for all three groups are recorded in `coverage-baseline.json`.

## P18.5 racing coverage

The racing advisory workflow runs two independently checked groups. `npm run coverage:racing:node` collects `racing/server.js`, `racing/rooms.js` and the shared `racing/assets/course.js` from the existing room and access scenarios, the protocol fixtures and the seeded Fleet model. Pull requests use 200 generated cases per property and the nightly run uses 5,000. `FC_SEED` selects the input sequence.

For Chromium, produce the original `application.json`, `roster.json` and `landing.json` as described above. Run `RACING_COVERAGE=1 node --import tsx tests/racing-browser.mjs` for the fourth raw input. Both riders contribute coverage before the membership-revocation navigation. `npm run coverage:racing:browser` verifies all four inputs. Each racing asset must have its exact served URL on the recorded loopback origin, byte-matching source and valid V8 ranges. The collector writes the original `coverage/frontend` report, a separate `coverage/racing-browser` report for `course.js`, `game.js` and `view.js`, and `coverage/frontend-with-racing` for the combined inventory.

`npm run coverage:racing:check` checks the racing groups. A group name selects one group. The gate checks every required path, the per-file counts, their sum and the group's measured percentage against its proposed and immutable base floors. CI supplies the base commit in `COVERAGE_BASE_SHA`. The mandatory backend, public frontend and utilities groups retain their own inventories and thresholds. [Racing floors](testing/racing-coverage-baseline.json) · [Existing required floors](coverage-baseline.json)

The local P18.5 sample used Node 24.19.0, Chromium and seed 1. Five 200-case Node invocations measured 96.05% lines and statements, 100% functions and 88.88–89.47% branches. The 5,000-case run took 66.598s and measured 96.80%, 100% and 89.36% respectively. The first three Chromium captures measured 95.76% lines and statements, 95.12% functions and 94.33% branches. The floors round each observed minimum down to a whole percent. The original public frontend sample measured 98.96% lines and statements, 100% functions and 99.22% branches.

Five consecutive runs of `node --test tests/racing-coverage.test.mjs` passed. Removing byte matching made the stale-source fixture unexpectedly pass. Removing the immutable-floor comparison admitted a 49% proposed floor against a 50% base. Each corresponding test failed on its deliberately weakened implementation. With `RACING_COVERAGE=1`, replacing the joined game response with HTTP 503 also failed the existing HTTP 200 assertion in 13.799s. Exact-source validation rejected a separate capture made while the game source was being edited. Hosted advisory timing and promotion evidence remain pending.

The bootstrap Chromium branch-floor proposal is 93%. Five local captures measured 233/247 branches (94.33%). The first hosted capture measured 230/246 (93.49%); its raw coverage did not hit the off-course correction or the reconnecting label during the two-rider drive. The proposed floor is the lower observed percentage rounded down to a whole point. This is the first racing baseline. The established frontend, backend and utility floors are independently verified. [Hosted measurement](https://github.com/Mytikas-Monster/mytikas/actions/runs/47333283885/job/145042137404)
