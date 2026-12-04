# P18.0 QA baseline

## Task IDs and tracker updates

P18.0 measures the application at `83e1874f9eb124e9fb3d14e90dde1336bd982bc8` (PR #34). On 2026-12-04, `gh repo view Laymer/mytikas --json nameWithOwner,parent` returned the direct fork of Mytikas-Monster/mytikas. The upstream default was main. Branch `qa/p18-0-baseline` starts at that SHA with no local prerequisite. All source and test references below refer to that tree.

## Validation evidence

### CI wall time and job time

The sample includes every CI head of PR #34, including failures, and the two surrounding main pushes. Each run had one attempt. Seconds are elapsed UTC timestamp differences, including scheduling in the workflow total, excluding it from individual job durations. Use the successful PR heads as the initial cost comparison. The failed heads show the cost of reaching a failure. Main additionally publishes artifacts. The older main head predates racing, so its Chromium duration is historical context. The two successful PR heads reached completion in 7m51s and 6m48s. In both, the container job followed by image security finished later than browser coverage.

**Pull requests**

| Seconds per job | [a272bbe](https://github.com/Mytikas-Monster/mytikas/actions/runs/47199157210/attempts/1) | [9af5c7c](https://github.com/Mytikas-Monster/mytikas/actions/runs/47199368768/attempts/1) | [a043487](https://github.com/Mytikas-Monster/mytikas/actions/runs/47199517902/attempts/1) | [8435c0b](https://github.com/Mytikas-Monster/mytikas/actions/runs/47199607740/attempts/1) |
| --- | ---: | ---: | ---: | ---: |
| Workflow conclusion | failure | failure | success | success |
| **Workflow elapsed** | 498 | 506 | 471 | 408 |
| backend | 178 | 176 | 227 | 228 |
| browser (chromium) | 243 | 242 | 256 | 254 |
| browser (firefox) | 80 | 92 | 84 | 84 |
| browser (webkit) | 81 | 77 | 78 | 71 |
| ci-required | 3 (failed) | 3 (failed) | 5 | 4 |
| container | 466 | 466 | 422 | 375 |
| coverage | 21 | 17 | 16 | 8 |
| image | skipped | skipped | skipped | skipped |
| image-security | 20 (failed) | 27 (failed) | 35 | 19 |
| landing | 16 | 8 | 8 | 18 |
| machine-launcher | skipped | skipped | skipped | skipped |
| pages | skipped | skipped | skipped | skipped |
| quality | 34 (failed) | 37 (failed) | 51 | 36 |

**Main**

| Seconds per job | [9555cd8](https://github.com/Mytikas-Monster/mytikas/actions/runs/47073376295/attempts/1) | [83e1874](https://github.com/Mytikas-Monster/mytikas/actions/runs/47200875443/attempts/1) |
| --- | ---: | ---: |
| Workflow conclusion | success | success |
| **Workflow elapsed** | 475 | 523 |
| backend | 198 | 218 |
| browser (chromium) | 124 | 246 |
| browser (firefox) | 95 | 89 |
| browser (webkit) | 84 | 88 |
| ci-required | 6 | 3 |
| container | 397 | 460 |
| coverage | 20 | 20 |
| image | 26 | 31 |
| image-security | 37 | 20 |
| landing | 6 | 19 |
| machine-launcher | 12 | 7 |
| pages | skipped | skipped |
| quality | 32 | 53 |

Reproduce with `gh run list -R Mytikas-Monster/mytikas -w CI --limit 40 --json databaseId,event,headBranch,createdAt,updatedAt,attempt,conclusion,headSha`, then `gh run view <run-id> -R Mytikas-Monster/mytikas --attempt 1 --json jobs,createdAt,updatedAt,attempt,headSha,conclusion`. Later milestones should compare the total PR wall time against this sample. The proposed additional five-minute budget is a planning default.

### Coverage

All entries are percentages. Within each cell, the order is lines / statements / functions / branches. Backend measures TypeScript under src, frontend measures the canonical public JavaScript from three Chromium inputs, and utilities measure executable scripts. SQL, shell and racing have behavioral checks outside these groups.

| Group | Upstream main | Enforced floor |
| --- | --- | --- |
| Backend | 98.53 / 98.53 / 100 / 92.48 | 97 / 97 / 99 / 90.90 |
| Frontend | 98.96 / 98.96 / 100 / 99.22 | 98.40 / 98.40 / 100 / 98.30 |
| Utilities | 90.70 / 90.70 / 95.20 / 90.17 | 87 / 87 / 93 / 87.50 |

Read the measured values with `gh run view 47200875443 -R Mytikas-Monster/mytikas --job 144594485210 --log`. The immutable floor comes from [coverage-baseline.json](../coverage-baseline.json). [Main coverage job](https://github.com/Mytikas-Monster/mytikas/actions/runs/47200875443/job/144594485210)

### Contract traceability

R refers to line numbers in the [base README](../../README.md), A to paragraphs in [ARCHITECTURE.md](../ARCHITECTURE.md). Test paths below are relative to tests/. Lines identify the start of an assertion or scenario in the base tree. “Partial” identifies exactly what else would need evidence.

| Contract | Assertion or acceptance boundary |
| --- | --- |
| R7, 13–38, 40–57, 151. Standalone assets, bootstrap, private secrets, loopback and service startup | landing.mjs:6–12 checks the exact build allowlist, account links and CSP. entrypoints.ts:111–132 checks TTY refusal, Argon2id and first-admin-only bootstrap. helper.mjs and credential-tools.mjs exercise path/argument handling and preservation of private files. Local Compose port, volume and health dependencies are inspectable configuration. Partial for arbitrary host setup and changes to existing DB passwords. |
| R59–74, 113–125, 131. Registration, normalized identity, accepted rules, revisions, staff decisions and joined history | run.ts:44,69,95,160,200,216,256,296,318,448 cover rollback on conflicts, invalid inputs, stale rules, forbidden transitions and racing writes. activation-rosters.ts:44–109 checks pending status, concurrent verification and exactly one job. browser.ts exercises rejection/reopen/revision, staff decisions and filters. Real in-game invitation and ownership checks require staff. |
| R74, 126–129. Role lookup, assignment and immutable rules | run.ts:113,160,464,492 checks private routes, rules, live role changes and concurrent last-admin demotions. Partial for the 50-row queue/search boundary on every filter and role, password cost parameters, exact field length limits and the 1,000-character staff-note boundary. |
| R76–89, 119,125. Armory source, matching, caps, deadline, scheduling, leases, cooldown and late response | run.ts:256,335,370,395,401,417 checks structured identity/guild parsing, redirects, oversized and slow responses, automatic joining, shared cooldown and manual confirmation winning. Partial for exact production wall-clock polling intervals. Blizzard reachability and real membership are external. |
| R91–103, A paragraph 2. Discord privacy, private staff review link, transaction, retry and delivery | discord.ts:10–18 checks mentions, escaped embed fields and configured-origin hash. run.ts:514,557 checks outage, retry timing and disabled jobs. worker-races.ts:74–83,109–135 checks competing workers and duplicate delivery after process death. landing.mjs:17–18 refuses unsafe return destinations and two-host.ts exercises signed-out review-link return. Q2 governs upstream hints and shared pacing. Live private endpoint and recipient review are external. |
| R105–133, A paragraph 2. Session rotation, expiry, logout, CSRF, origin, private records, immutable audit, limits and browser rendering | run.ts:44,113,160,276,616,637 checks rotation, stale session, cross-account isolation, database-backed limits and persistence. ingress.ts:78–95,107–118 checks anonymous CORS, availability, liveness under outage, cookies and origin. two-host.ts:117–121 checks cookie domain. Partial for exact session/limit expiry and cleanup boundaries, parameterization of every SQL statement, comprehensive content rendering/CSP, all methods, static mounts and upgrade. M4 owns exhaustive inventory. |
| R112. Fighters directory | fighters.ts:44–55 checks 27 synthetic members on two pages, rank/name order and clamped oversized page. Real guild listing is external. |
| R135–149, A paragraphs 4 and 7. Build/runtime stack, real isolated database, synthetic providers, coverage groups and browser verification | harness.ts supplies ephemeral PostgreSQL and HTTP fixtures. run.ts:395,637 exercises an actual transport timeout and database/app restart. visual.ts:77,98 checks reviewed artwork, keyboard submission and focus. See measurements above for the three coverage groups. The 95% aspiration carries no assertion. |
| R163–221. Helper paths, project/environment isolation, command set, input forwarding, service readiness, data preservation and backup failures | helper.mjs exercises command arguments, missing tools and incomplete backup cleanup. recovery-container.mjs covers restore into an isolated database. README:270–293 records historical normal/demo stop/start and volume preservation. Partial for ambient variable isolation, host-specific terminal behavior and real operator backups. |
| R211–269. Independent demo, nine seeded actors, marker/rollback, credentials, revision history, fixture control, disabled delivery and simultaneous logins | demo.ts and demo-entrypoints.ts exercise seed rollback/idempotence, marked/unmarked databases, demo transports and real entrypoints. demo-browser.ts exercises separate normal/demo sessions. README:291–293 records a historical demo reset with preserved normal data. Running a real walkthrough on an operator host is external. |
| R298–312, A paragraphs 1,3,4. Separate origins/stacks, loopback ingress, replacement tunnel, portable entrypoints, TLS, pool and timeouts | ingress.ts:57–72 checks identity and proxy trust. public-container.mjs checks port exposure, roles and recreated-container persistence. database.ts:41–49 and database-tls.ts exercise rejected URL SSL options, invalid pool config, trusted CA and wrong CA/host. cloud-rehearsal.mjs covers isolated image upgrade/rollback. machine-container.mjs:72–82 checks transfer, retained destination backup, session preservation and repeat import. The exact 4 GiB boundary lacks a cited execution. Tunnel replacement, real-Mac import and production DNS/HTTPS remain operator evidence. |
| A paragraph 5. Serialized migrations, immutability and explicit checksum adoption | database.ts:26–40 exercises concurrent migration, preserved application, checksum mismatch and explicit adoption. Manual pre-adoption comparison of the operator's applied SQL is external. |
| A paragraph 6, R304. Integration ownership, migration reservations, reviews, protected checks and publication | Coordinator/reviewer responsibility is process evidence. ci.yml and the run tables show required jobs and main-only publication. The branches/main/protection API returned ci-required, conversation resolution enabled and zero required approving reviews. The bootstrap exception predates P18. |
| R314–320, A activation paragraphs 1–2. Exemptions, versioned sessions, verification, correction, locks, digest and fragment lifecycle | activation-edges.ts:46–59,76–104 checks migrated exemptions and old session invalidation. activation-rosters.ts:44–109,122–151 checks pending access, token replacement, single use and reset. browser-activation.ts exercises browser token flows. Partial for cryptographic entropy, every possible lock interleaving and proof of memory-only storage. |
| A activation paragraph 3. Encrypted mail, separate key, lease/retry/expiry, no raw SMTP logs, independent loops and demo isolation | activation-rosters.ts:309–321,361–372 checks payload erasure, encryption round-trip and wrong-key refusal. activation-edges.ts:396–419,444–479 checks lease recovery, permanent error and attempt exhaustion, transport refusal and key/config validation. discord.ts:31 checks independent worker lanes. demo-entrypoints.ts exercises demo transport. Partial for process death after SMTP acceptance, full retry schedule, and complete log redaction. Live TLS/sender/inbox acceptance is external. |
| R318, A activation paragraph 4. Joined access, admin mutations, revision conflicts, removal/restoration, fenced class refresh and validated profile identity | activation-rosters.ts:179–258 checks member/admin permissions, valid and stale saves, cleared assignments, restored access and rejected profile identity. activation-edges.ts:328–370 exercises class errors and queue state. activation-rosters.ts:259–294 preserves the Mage override over a fetched Warrior and rejects a late Priest result after removal. Partial for all save/removal interleavings. |
| R9–11, 298–320, A paragraph 7. Rollout and external acceptance | PRODUCTION-ROLLOUT.md, VERIFICATION.md and CUTOVER.md distinguish historical operational evidence from code checks. A timestamped separate-network/device run, approved rules, private Discord, real inbox, account/staff lifecycle, actual backup restore and operator sign-off require external acceptance. M0 uses loopback only. |

### Superseded passages

- README:153–161 and 270–296 are historical results. Their test counts, shell tool availability, Docker/deployment limitations and deferrals do not describe the measured revision. README:9–11 supersedes earlier DNS, Pages, administrator and recovery status. A dated operational note alone cannot establish today's production state.
- README:63–69 omits the pending-email step. The activation contract in README:314–320 and ARCHITECTURE governs new applicants. The same sections supersede README:302 on missing verification and reset.
- README:99 predates the staff embed and verification gate. With a synthetic motivation marker, discordPayload returns the marker in the Motivation embed field and excludes it from top-level content. The updated staff payload and its assertions landed in 66e6b49 (USER-MANUAL.md, CUTOVER.md, tests/discord.ts). The run.ts:514 content assertion alone cannot establish privacy of the entire payload.
- README:107 describes local ingress and JSON mutations. Public ingress has explicit loopback trust, multipart upload uses its own media type, and the OAuth callback changes state on GET. The route table is a subset. README:306 omits the roster raw input required by docs/COVERAGE.md and CI.

### Findings carried into P18

| Planning question | Verdict and evidence at this base |
| --- | --- |
| 1. Racing | Confirmed gaps in implementation typing and coverage. Five JS files, 1,206 lines (`rg --files racing -g '*.js' \| xargs wc -l`). Server declarations describe the caller boundary. Existing racing, racing-access and racing-browser scenarios exercise behavior. The game page documents laps, ordered flags and boosts. Room timing and results policy need Q6. |
| 2. Public JS | All 16 top-level JS files (2,233 lines, `wc -l public/*.js`) have syntax checks and browser measurement. Neither TS project includes those implementations. |
| 3. Ordering | The 24 named checks in run.ts share clients and state, including the application ID. Its helper propagates the first exception. scripts/test-backend.mjs exits at the first failing suite among 25. Existing tests have no node:test import. Build checks src TS, while tsconfig.tests.json also checks tests and scripts TS. |
| 4. Static analysis and supply chain | No ESLint config, default CodeQL setup or dependency-update config. Secret scanning and push protection disabled. Vulnerability alerts and automated security fixes enabled. Existing defenses include strict TS, ShellCheck, npm audit, history audit, pinned Actions, Trivy and SBOM. Settings verified using the repository API and its code-scanning/default-setup, vulnerability-alerts and automated-security-fixes endpoints. |
| 5. Missing practices | No mutation runner, property framework, axe checks, flake/quarantine registry or exhaustive authorization inventory. Existing ingress, activation, visual and racing-access suites cover specific cases. Expanded Express registrations give 28 GET, 25 POST and one PATCH. Dynamic action values, static middleware and upgrade require separate classification. |
| 6. Delays | discord-integration.ts polls two observable conditions at 100 ms and sets a 5 s shutdown watchdog. racing-browser.mjs:70,143 waits 600 ms for throttle and 80 ms between driving inputs. roster-browser.ts:235 simulates a delayed response with 250 ms. M6 can await observable effects and release the fixture explicitly. |
| 7. Delivery | src/discord.ts:81–148 caps local exponential backoff but propagates finite upstream delays, including the successful-response quota pause. A hint of 86,400 s exceeds the local one-hour bound. src/email.ts:253 caps its independent local schedule. The intended scope of a Discord cap remains Q2. |
| 8. Appendix trial | src/validation.ts has both name anchors. The malformed names at run.ts:69–94 exercise neither an invalid prefix nor an invalid suffix around a valid two-part substring. racing.mjs already checks disconnect, finish and race-limit boundaries, host transfer and finisher ordering. The supplied A4-only trial reports 103 assertion kills and 5 timeouts among 184 mutants. Its test population differs from the full suite. Node 24 reproduction, generator coverage and historical flake frequency remain open. |

The registration count can be reproduced without handling requests or opening a database connection:

```sh
node --import tsx --input-type=module <<'JS'
import {createApp} from './src/app.ts';
const app = createApp({}, {sessionSecret:'x'.repeat(40), origin:'http://127.0.0.1'});
const pairs = new Set();
for (const {route} of app.router.stack) {
  if (!route) continue;
  for (const path of [route.path].flat()) {
    for (const method of Object.keys(route.methods)) pairs.add(method + ' ' + path);
  }
}
for (const method of ['get', 'post', 'patch']) {
  console.log(method, [...pairs].filter(pair => pair.startsWith(method + ' ')).length);
}
JS
```

### Local verification

The host ran Kali GNU/Linux 2026.3 on Linux x86_64 as UID 1000, Node v24.19.0, npm 11.19.0, Playwright 1.65.0 and embedded-postgres 18.6.0-beta.19. Docker Engine 29.8.2 and Compose 5.6.0 were available. Sources: `cat /etc/os-release`, `uname -sm`, `id -u`, `node -v`, `npm -v`, installed package manifests, `docker version` and `docker compose version`. The suites use synthetic accounts and loopback fixtures.

The following commands passed. The local gate reproduced all twelve upstream measurements above to the reported precision. The instrumented backend invocation is separate from the five ordinary launcher attempts.

```sh
npm run build
npm run typecheck
npm run coverage:backend
npm run coverage:utilities
BROWSER=chromium FRONTEND_COVERAGE=1 npm run test:browser
BROWSER=chromium FRONTEND_COVERAGE=1 npm run test:roster:browser
BROWSER=chromium FRONTEND_COVERAGE=1 npm run test:landing:browser
npm run coverage:frontend
COVERAGE_BASE_SHA=83e1874f9eb124e9fb3d14e90dde1336bd982bc8 npm run coverage:check
BROWSER=firefox npm run test:browser
BROWSER=firefox npm run test:roster:browser
```

| Local covered / total | Lines | Statements | Functions | Branches |
| --- | ---: | ---: | ---: | ---: |
| Backend | 4383/4448 | 4383/4448 | 145/145 | 1539/1664 |
| Frontend | 2210/2233 | 2210/2233 | 101/101 | 765/771 |
| Utilities | 2293/2528 | 2293/2528 | 139/146 | 1175/1303 |

Source: `jq '.total' coverage/{backend,frontend,utilities}/coverage-summary.json` after the commands above.

Both host attempts (`BROWSER=webkit npm run test:browser` and `BROWSER=webkit npm run test:roster:browser`) stopped before browser launch because WebKit's OS libraries were missing. The first container setup used the host's dynamically linked Node and exited 127 on missing libnode.so.137. Both suites then passed with the CI-pinned WebKit image and Node v24.22.2 from the matching application image:

```sh
evidence=$(mktemp -d)
docker run --rm --network none --entrypoint cat \
  ghcr.io/mytikas-monster/mytikas:83e1874f9eb124e9fb3d14e90dde1336bd982bc8 \
  /usr/local/bin/node > "$evidence/node"
chmod 755 "$evidence/node"
docker run --rm --init --shm-size=1g --network none --user pwuser \
  -e HOME=/home/pwuser -e BROWSER=webkit -v "$PWD:/repo:ro" \
  --tmpfs /repo/test-results:mode=1777 -v "$evidence/node:/usr/local/bin/node:ro" \
  -w /repo mcr.microsoft.com/playwright@sha256:9beb546099e11f52d62e505537914870e01a67e0e6b00ae41da4775324e73dbe \
  bash -ec 'node -v; node --import tsx tests/browser.ts; node --import tsx tests/roster-browser.ts'
```

Two-host HTTPS, racing physics, racing access, keyboard/touch racing and visual checks also passed. Run each with the host's Node 24:

```sh
for suite in two-host.ts racing.mjs racing-access.mjs racing-browser.mjs visual.ts; do
  node --import tsx "tests/$suite" || exit 1
done
```

Each ordinary backend attempt starts a new Node process. The launcher runs each suite in a child process with its own fixture setup. Reproduce in zsh; each output row records attempt number, exit status and elapsed seconds (whole seconds from the shell clock):

```sh
evidence=$(mktemp -d)
for n in 1 2 3 4 5; do
  start=$SECONDS
  node scripts/test-backend.mjs > "$evidence/backend-$n.log" 2>&1
  result=$?
  echo "$n $result $((SECONDS-start))" >> "$evidence/backend-times"
done
cat "$evidence/backend-times"
```

| Attempt | Exit | Seconds |
| ---: | ---: | ---: |
| 1 | 0 | 103 |
| 2 | 0 | 105 |
| 3 | 0 | 107 |
| 4 | 0 | 100 |
| 5 | 0 | 100 |

All five ordinary launches completed all 25 suites. Observed launcher failures were 0/5. The instrumented run, browser provisioning failures and historical CI outcomes have separate denominators. Five consecutive passes leave rare failures unresolved.

## Deployment/schema changes, upgrade and rollback considerations

This milestone adds two documentation changes and zero CI jobs. Reverting the documentation commit removes the baseline and its tracker entry. There are no application seams, dependencies or migrations in the diff.

## Remaining gaps

The traceability table identifies partial and external acceptance. The Appendix mutation trial awaits an approved tool installation and measured test population. P18.1 needs independent bootstrap review before remote activation. The production rollout and future promotion decisions remain separate.
