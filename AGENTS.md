## Test changes

Preserve the behavior covered by existing tests. When moving a test, retain its assertions and run it through its normal suite entrypoint. Describe intentional changes to assertions, test scope or quality gates in the PR and link the contract that justifies them.

Use the [test integrity procedure](docs/TESTING.md) to compare the base and proposed commit and review each finding. Laymer controls the override label. Keep the independent coverage checks and required CI in place.
