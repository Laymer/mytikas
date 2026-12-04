# Mutation comparison

P18.3 is in draft. The approved PR policy runs a TypeScript mutation comparison on affected modules and a scenario preflight for affected racing modules. Full comparisons run nightly or by manual dispatch. The racing preflight instruments the source and executes all three existing scenarios. It records their pass/fail results without assigning a mutation score.

A full comparison requires a clean checkout, exact head and base commits, all planned mutant IDs per module, identical reported source bytes and the configured test files. The score is the count classified by Stryker as killed divided by the combined killed, survived, uncovered and timed-out counts. Compile rejections are separate. Both proposed and immutable base floors are checked. Local PR-sized results are cached by configuration, targets, input trees and runtime. Full runs always use clean results.

The first full five-module TypeScript trial enumerated 539 mutants. The reinforced test population caught 70 of the initial 86 surviving replacements in independent single-site replays. The run after the calendar and cache decisions reported 383 killed, 17 survivors, 21 timeouts, one uncovered and 117 compile rejections. An additional Armory truncation case reaches the uncovered site. The matched final population and corrected racing results must be reconciled before the independent baselines are committed. The runner reports a missing baseline as a failure. [TypeScript survivor decisions and witnesses](mutation-triage-ts.md)

## Local verification

* Nine mutation-report and selection fixtures plus 19 trusted-guard fixtures passed five consecutive times in 7.20–7.94 s per run. Removing ID reconciliation let an incomplete module report through (0.15 s). Removing mapped-test selection missed the two calendar modules (0.13 s). Removing the new protected QA path allowed a checker edit through (0.61 s). Other controls disabled exact-source, per-module population, ratio, count and status checks. Each broke its specific fixture.
* On an isolated Git fixture with development-only floors, an actual changed delivery-source run took 89.04 s and reported six kills and two compile rejections. A mapped racing-test-only change selected both racing modules and passed the three-suite preflight in 172.79 s. The fixture's synthetic floors are excluded from this branch.
* Exact development pins for the three Stryker 10.1.1 packages ran under Node 24. The scoped transitive overrides for minimatch, glob and qs resolved install-time audit findings. The resulting full and production audits had zero findings. Existing production coverage and its floors retain their own CI check.

The full pre-correction racing population has 450 mutants. Its dry run took about 140 s. The browser was selected for 409 mutants. Preserve that historical measurement independently of the corrected room and test sources from PR #40. Promotion also requires an accepted survivor ledger and eligible hosted runs.
