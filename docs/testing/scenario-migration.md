# P18.6 backend scenario migration

The first migrated file, [tests/run.ts](../../tests/run.ts), registers the original 24 cases with Node's test runner. Each name identifies the same scenario and assertions as `7a86ff7:tests/run.ts`. A TypeScript syntax-tree comparison matched all 121 original assertion calls within their original named cases. Four more assertions check the setup used to reconstruct revised, approved application history for the restart case.

Each case creates its own authenticated clients and application fixtures. One [embedded PostgreSQL harness](../../tests/harness.ts) serves the file. Between cases the harness closes the app, recreates the schema on its private embedded server, reapplies migrations, seeds staff accounts, resets both loopback fixtures, and restarts the app. It has no reset entry point that accepts a database address. The older-Node fallback orders the registration list using the seed supplied by the backend runner.

## Verification checkpoint

A first randomized run at seed 1 passed 23 of 24. The duplicate-identity scenario created Alice with the helper's generated address while its assertion submitted the explicit original address. Its 201 response identified a missing duplicate in the fixture. The corrected setup explicitly registers `alice@example.test`. The original assertion passed when run alone on the corrected source. Two already-running suites at seeds 1 and 2 also saw that earlier fixture failure.

All 24 cases passed independently on the corrected fixtures. All 24 then passed at each of the 20 consecutive randomized seeds 3 through 22. In a separate checkout, changing the expected health response from 200 to 201 and the expected signup role from USER to ADMIN produced two named failures in the same JUnit XML run.

```sh
node --import tsx --test --test-name-pattern='^unique normalized email and character identities roll back conflicting registrations$' tests/run.ts
node --import tsx --test --test-randomize --test-random-seed=3 tests/run.ts
node --import tsx --test --test-reporter=junit tests/run.ts
```

Completing the remaining isolated cases, demonstrating two independent failures in the same JUnit report, and recording 20 consecutive green seeds are open. Of the original 25 backend suite files, the other 24 still require a case-level migration review.

## Reporter, registry and nightly checks

Each backend file runs in its own Node test process. Both ordinary and seeded runs collect a JUnit XML per file and a JSON ledger under test-results/backend. The outer launcher records all file failures before it exits. Run `node scripts/flake-hunt.mjs --seed 123 --repetitions 3` to replay the same file orders and case seeds. An optional trailing suite name limits the run. The nightly job binds its three repetitions to one available CPU.

The registry is currently empty. A quarantine entry identifies its named test, suite, owner, tracking issue, evidence and UTC expiry. The owner reviews changes through the protected-file procedure. Registered cases still run and report their failures.

Three reporter/registry fixtures passed five consecutive runs. Allowing an entry at its expiry instead of expiring it failed the boundary test (0.32 s). Ignoring the seed failed replay validation (0.28 s). Stopping after the first broken file failed the JUnit population check (0.68 s). Removing protection of qa/reliability failed the trusted-guard fixture (0.53 s).

This is a partial P18.6 migration. The other backend scenario files, the remaining condition waits and their randomized evidence must be verified before closing the milestone.
