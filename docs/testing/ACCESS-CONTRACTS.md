# Local access and failure contracts

The registration check observes Express before constructing the local application. It found 54 explicit HTTP method/path pairs. Two of those dispatch to six named staff transitions and five named room actions. Together with two static mounts and one WebSocket upgrade, all 66 operations have an access and side-effect classification. The policy records the OAuth callback as a write, the release upload as raw ZIP and the file upload as multipart. A synthetic new route fails the same comparison used on the real app. The inventory, including action names and evidence files, is in [the typed policy](../../tests/security/policy.ts).

Run `npm ci`, `npm run typecheck` and `npm run test:security` as a non-root user on Node 24. The test process initializes its own PostgreSQL databases, HTTP server and session clients. The advisory workflow uses 200 examples per property on PRs and 2,000 nightly. Its artifact includes the seed, encountered account/view combinations, rule outcome counts and the test runner output. Replay a property by selecting its test, for example:

```sh
FC_SEED=1 PBT_RUNS=200 node --import tsx --test --test-name-pattern 'normal account' tests/security/account-views.test.ts
PBT_RUNS=2000 FC_SEED=21 npm run test:security
```

Include the reported `FC_PATH` when reproducing a shrunk failure with the same test and fast-check version. Run the entire file without a name filter for ordinary local verification.

## Cells in the new tests

Each column in the first table is a separate request. The pending browser completed registration and has a stored application and submission. Staff without applications use the harness's activation-exempt accounts. The joined staff accounts signed up, verified, received staff approval and joined, then received their staff role. The session check asserts identity, activation and the racing/roster capabilities. Successful application reads check which submission came back. Roster reads require the expected three sizes. [Account and view test](../../tests/security/account-views.test.ts)

| Requesting browser at read time | GET /api/auth/me | GET /api/application | GET /api/rosters |
| --- | --- | --- | --- |
| Anonymous | 200, no user | 401 | 403 |
| Pending email | 200, no user | 401 | 403 |
| First verified applicant, SUBMITTED | 200, USER | 200, first owner's submission | 403 |
| Second verified applicant, SUBMITTED | 200, USER | 200, second owner's submission | 403 |
| Moderator without membership | 200, MODERATOR | 200, empty | 403 |
| Administrator without membership | 200, ADMIN | 200, empty | 200 |
| Joined user | 200, USER | 200, own submission | 200 |
| Joined moderator | 200, MODERATOR | 200, own submission | 200 |
| Joined administrator | 200, ADMIN | 200, own submission | 200 |

All 27 cells run once before randomized account/view selection. Before and after the reads, the test compares ordered application IDs, status, revision, role, submission and Discord job counts, and each sequence of audit events. It expects one immutable submission per applicant, zero Discord jobs for the pending application and one per verified application. Session and rate-limit storage have distinct lifecycles.

| Actor and starting state | Additional operations actually exercised | Observable result and oracle |
| --- | --- | --- |
| Unjoined moderator and unjoined admin, two SUBMITTED applicants | Each reads staff application queue and staff detail for the first applicant | The queue contains both IDs and detail has the first owner's immutable submissions. README, API summary and staff review permissions |
| Unjoined moderator, first applicant | Approve SUBMITTED, reject APPROVED, reopen REJECTED, attempt to confirm REOPENED | First three writes return 200 and append one attributed transition apiece. Reopened confirmation returns 403 and preserves events/status. README, staff actions and reopened membership |
| Unjoined admin, first applicant | Join REOPENED, remove JOINED, restore REMOVED | Each returns 200 with one event bearing the actor, states, note and method. The member observes racing access after join, removal and restoration. Both applicants retain their submissions and the other applicant's complete view stays equal. User Manual, membership removal and restoration |
| Two separate verified applicants, SUBMITTED | Each reads and saves its own 10-player raid week | Each initial date has its own selected slot and 10-player revision 1. User Manual, raid availability |
| Unjoined admin and first agenda owner | Admin reads and clears the first owner's 10-player week. Owner retries a stale save | Admin commits revision 2. Stale write returns 409. Both saved views and both 10-player database revisions match the expected owners. Existing raid-availability scenarios |
| Unjoined admin | Publishes rules with 0, 1, 20,000 and 20,001 characters, valid generated text and invalid whitespace | Valid content returns 201, attributes the new row to the admin and retains its predecessor. Client refusal preserves the current row and count. README, immutable rules. The admin editor requires content and declares the 20,000-character limit |
| Anonymous, database unavailable | Reads health, availability and liveness | Readiness endpoints each return 503 with only `ready: false` and no cookie. Liveness returns 200 with only `live: true`. Architecture, process liveness and readiness |
| Anonymous, directory unavailable without a cached snapshot | Reads fighters | 503, one public error string and no private provider detail. Existing fighters outage scenario |
| Unjoined admin, pool cannot supply a transaction client | Publishes valid rules, restores pool and retries | Server error exposes one safe error string. Rules history is identical after failure. The later request creates one attributed version. README, atomic publication and immutable history |

The workflow, rules and outage assertions are in [workflows.test.ts](../../tests/security/workflows.test.ts), [rules.test.ts](../../tests/security/rules.test.ts) and [outages.test.ts](../../tests/security/outages.test.ts).

## Existing local scenarios

These rows cite exercised actor, operation and state combinations from the named suites. A row provides evidence only for the combinations it names. Use `node --import tsx tests/<filename>` to rerun an individual suite.

| Operations | Existing actor and state evidence |
| --- | --- |
| Public readiness and liveness, availability CORS, session cookies, logout | `ingress.ts` checks the landing-origin availability read, a disallowed origin, public health during an outage, liveness, and a cross-origin signed-in logout. `fighters.ts` uses directory fixtures to distinguish a stale snapshot from an unavailable uncached result. |
| Register, login, verification, correction, resend, forgot-password, reset, logout | `activation-rosters.ts`, `activation-edges.ts` and `run.ts` use a real pending applicant, another session, verified applicant and unknown address. They cover pending login 403, missing verification CSRF 403, replaced/consumed token 400, single-use verification, correction, reset invalidation and subsequent normal login. The pending row has no Discord job until verification. |
| Application read, revision, own/staff check and review | `run.ts` checks the owner revising REOPENED, a SUBMITTED owner receiving 409 on edit, staff confirmation/reopening of SUBMITTED receiving 409, and two owners seeing their respective applications. An APPROVED owner receives 200 with retained approval and recorded upstream HTTP 503. A second owner check and an admin check during the cooldown receive 429. `activation-rosters.ts` covers an admin's queue/detail hiding pending-email applications. |
| Site design | `run.ts` covers anonymous read 401, applicant and moderator read and write 403, invalid designs 400, missing CSRF 403, admin read and save, and the public stylesheet for every design with revalidation and fallback to the current UI. `runtime-role.ts` saves a design under the runtime role and cannot rewrite its history. |
| Admin users, roles and rules | `run.ts` covers moderator lookup/role/rule denials of 403, an applicant's rule denial of 403, admin publication, last-admin protection and a staff session gaining/losing permissions after an admin changes its role. |
| Roster edits, member classes and refresh | `activation-rosters.ts` exercises joined user write 403, current admin save 200, stale revision 409 and duplicate assignment 400. Admin removal clears slots, a moderator removal receives 403, and class override and refresh preserve the removal outcome when the worker is in flight. |
| Blacklist list and void | `member-home.ts` exercises moderator list 403, admin list with a report, invalid void reason and admin void with a reason. `moderation-recovery.ts` checks that interrupted import rolls back reports, membership and its cursor. |
| Release lists and bookmarked ZIP downloads | `addon-releases.ts` covers anonymous and pending 401, submitted/approved/joined applicant 200, an activation-exempt account 200, blacklisted joined user 403 and the same user promoted to ADMIN still 403. Successful reads compare the actual bytes and headers. |
| ZIP release submissions and staff history | `addon-upload.ts` covers anonymous submit/history 401, unjoined applicant and moderator submit/history 403, admin queue 202, safe replay 200, admin detail, applicant detail 403 and missing admin detail 404. Admin submission while paused yields 503. A valid admin upload requires a CSRF token and approved origin. JSON or extra content encoding receives 415 and the 8,000,001-byte case receives 413. |
| File catalogue, download, multipart submission and visibility | `addon-files.ts` reads public/private records as anonymous, pending, verified applicant, moderator and admin. It checks bytes or private-file 404 according to eligibility. Anonymous submit receives 401, applicant and moderator submit receive 403, and the admin submits, changes visibility and reads the management listing. The same suite verifies missing CSRF, other origin, media type, size limits, rollback and paused catalogue/download 503. |
| Discord status, OAuth start/callback/unlink | `discord-linking.ts` covers two admin sessions, plus a moderator with a separate identity. Only the matching session can consume its own state. Provider outages redirect with the unavailable result and persist no link. `member-home.ts` covers applicant status/link/unlink. The callback changes stored link state despite using GET. |
| Week editor, suggestions and admin overlap | `raid-availability.ts` checks signed-out editor/suggestions 401, applicant accessing another agenda 403, moderator accessing the applicant's agenda 403, and admin access. It checks starting/stale revisions for each raid size, missing CSRF, malformed slots, invalid sizes and copy targets, and unchanged revisions after conflicts, including a stale copy target. Saving one size leaves the others and their revisions unchanged. A joined user sees counts without names, a member without hours for a size is left out of that size's suggestions, a removed member receives 403 on suggestions, and only the admin gets overlap with identities. |
| Racing status, play, assets, ticket, room and socket | `racing-access.mjs` covers a joined user creating a room, a ticket bound to its session, reconnect, logout, and access loss when the user's application leaves JOINED. `racing-browser.mjs` exercises two distinct users before and after joining, the host creating a room, guest joining, each readying and the host starting. `racing.mjs` covers room transitions at the domain boundary. |

## Remaining acceptance

Inventory classification is complete for the measured source. Per-operation actor execution is partial. For example, the pending browser and second applicant have direct witnesses for the three account views but do not exercise each staff action, and only the joined-user fixture opens the socket. The inventory's evidence filenames identify where to add a narrowly scoped case. A reference does not count as an executed actor/state combination. Public endpoints with no session-dependent result and operations that require a purpose-specific token need an explicit applicability decision before counting a six-way actor denominator.

Published contracts specify some refusals exactly, including moderator confirmation of a reopened member (403) and a stale roster/agenda revision (409). They do not give independent exact error text/status for every invalid rule, every media type on every write, or every pool/provider failure. The new rules and checkout cases therefore check the error class, public shape and committed domain state. The existing JSON, raw ZIP, multipart, OAuth and upgrade flows each have their own transport behavior. Remaining per-operation CSRF, origin, media/size, actor/state and outage cases require separate route-specific evidence. The racing protocol and timing decisions belong to P18.5.

## Acceptance runs

Each changed test failed by assertion against its own deliberately broken implementation in a disposable copy. The two properties first hit a mandatory boundary or fixed witness, so these failures have no shrink path. The property processes used seed 1.

| Test | Deliberate change | Witness and wall seconds |
| --- | --- | --- |
| Registration inventory | Remove the policy entry for live | The observed GET was missing from the policy, 1.349 s |
| Synthetic registration | Disable the observed/policy equality check | The new-route fixture failed to raise the required exception, 1.363 s |
| Account views | Report racing eligibility as false for everybody | The joined user's capability was false, 6.650 s |
| Rule publication | Return 200 on creation | Valid single-character publication required 201, 3.964 s |
| Readiness and directory | Return 200 on database readiness failure | Health required 503, 0.844 s |
| Transaction checkout | Expose the database checkout error string to the browser | Public result contained the private fixture detail, 5.522 s |
| Staff review and membership | Attribute manual confirmation as a routine staff action | The persisted JOINED event had the wrong method, 7.728 s |
| Two agenda owners | Increment a saved revision twice | The targeted agenda returned revision 3 where 2 was expected, 6.858 s |

During development an agenda fixture assumed two guild weeks in a Budapest display window. The editor required the single visible guild week and correctly returned 400. The test then submitted the preferences from the owner's actual editor response. Since migration 013 there are no weekly preferences, and the test saves each owner's 10-player agenda. One earlier workflow-only repetition ended during embedded PostgreSQL startup before the assertion, while other local suites were running. Its runner reported an undefined rejection. This attempt is recorded separately from the acceptance series below.

Seeds 1–20 at 200 examples per property passed 20/20 times, in 13.201–35.841 seconds per complete eight-test run. Each run executed all 27 fixed actor/view cells. The generated examples independently hit 26 or 27 distinct actor/view combinations. With the four boundary examples included, the rule runs recorded 85–114 accepted and 90–119 refused publications each. The two properties together executed 8,000 generated cases over the 20 runs.

The nightly-size run with seed 21 passed all eight tests in 66.538 seconds. The 2,000 generated reads visited all 27 actor/view combinations. With boundaries included, rule publication produced 962 accepted and 1,042 refused outcomes.

Build, strict TypeScript checking, actionlint, and the 17 existing suites named in this record or the policy passed, including the two-rider Chromium race. Reverting the advisory workflow and fixtures removes the additional lane. The production application requires no deployment or migration for this change.

## Additional member workflows in the local follow-up

The follow-up builds on PR #41. Three independently registered accounts become a user, moderator and administrator, then join through normal application transitions. A second owner and a real pending registration also visit the public site.

| Tested workflow | Local evidence |
| --- | --- |
| Public site | Nine account/membership states read the static index, runtime, live, health, availability, public directory and published rules. Each returned the documented content. A single focused run passed. |
| Racing | The three verified accounts receive the ordinary membership refusal until joining. All three joined roles then read status, HTML and asset bytes, receive their own ticket and connect with their session. The moderator hosts, the administrator leaves and rejoins, each rider readies, and the host starts. Returning false for every ready action failed this test. |
| Discord and official releases | The three roles read their individual Discord identity and download matching archive bytes in both SUBMITTED and JOINED states. Omitting the username from the fixture query failed this test. |
| Class management | An unjoined moderator receives 403 on user lookup, joined-member list and class edit. An admin promotes the same session, which can edit the selected member and queue a refresh. Demotion prevents further writes, retaining the class, job and unrelated applicant. Substituting the new role for the old role in history failed the audit assertion. |

The four follow-up cases passed five consecutive runs (65.40, 41.90, 30.46, 18.39, 16.60 seconds). The focused TypeScript check passed. A changed liveness response returning false instead of true failed the public-page case in 14.30 seconds. The broader route-specific gaps above remain open.
