# P18.6 backend scenario migration

The first migrated file, [tests/run.ts](../../tests/run.ts), registers the original 24 cases with Node's test runner. Each name identifies the same scenario and assertions as `7a86ff7:tests/run.ts`. A TypeScript syntax-tree comparison matched all 121 original assertion calls within their original named cases. Four more assertions check the setup used to reconstruct revised, approved application history for the restart case.

Each case creates its own authenticated clients and application fixtures. One [embedded PostgreSQL harness](../../tests/harness.ts) serves the file. Between cases the harness closes the app, recreates the schema on its private embedded server, reapplies migrations, seeds staff accounts, resets both loopback fixtures, and restarts the app. It has no reset entry point that accepts a database address. The older-Node fallback orders the registration list using the seed supplied by the backend runner.

## Verification checkpoint

A first randomized run at seed 1 passed 23 of 24. The duplicate-identity scenario created Alice with the helper's generated address while its assertion submitted the explicit original address. Its 201 response identified a missing duplicate in the fixture. The corrected setup explicitly registers `alice@example.test`. The original assertion passed when run alone on the corrected source. Two already-running suites at seeds 1 and 2 also saw that earlier fixture failure.

At this checkpoint the independent sweep passed cases 1–3 and 5–11, plus a separate corrected run of case 4. The running evidence jobs record each additional result separately. Use the same Node command with a single exact test name, or run the entire suite with a seed.

```sh
node --import tsx --test --test-name-pattern='^unique normalized email and character identities roll back conflicting registrations$' tests/run.ts
node --import tsx --test --test-randomize --test-random-seed=3 tests/run.ts
node --import tsx --test --test-reporter=junit tests/run.ts
```

Completing the remaining isolated cases, demonstrating two independent failures in the same JUnit report, and recording 20 consecutive green seeds are open. Of the original 25 backend suite files, the other 24 still require a case-level migration review.
