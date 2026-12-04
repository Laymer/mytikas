# Dependency updates and review

Dependabot checks npm packages, GitHub Actions, Dockerfile images and Docker Compose images weekly at the repository root. Each ecosystem has one group and allows one open version-update PR. A release must have aged seven days before it is eligible at a scheduled check. Docker Compose uses a separate ecosystem so its manifest-discovered image updates have their own PR. The four-PR limit and cooldown apply to regular version updates. GitHub handles vulnerability alerts and security updates separately, including their own PR limit. [Dependabot options](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#cooldown)

The advisory Dependency review workflow compares the PR's base and head using GitHub's dependency graph. Any known vulnerability in an added runtime, development or unclassified dependency fails the review. The job summary lists findings. The artifact records both revisions and the result, plus the paginated dependency change list when the comparison API is available. The existing npm production audit, Trivy scan, CycloneDX inventory and required aggregate continue to run. [Dependency review action](https://github.com/actions/dependency-review-action/tree/bbc44d14a204704ccc493733616cd1e93a0321ec)

## P18.9 verification

The branch started at upstream main `21dddff46dd6bae410cc68ee975691da292aa87f`, which includes P18.1. The repository API returned enabled vulnerability alerts and automated security fixes. Verification performed on Node 24.19.0:

- `npm ci --no-audit --no-fund`, `npm run build` and `npm run typecheck` passed. `npm audit` and `npm audit --omit=dev --audit-level=high` each reported zero vulnerabilities.
- `actionlint .github/workflows/dependency-review.yml` passed. The v5.0.1 dependency review action tag resolved to verified commit `bbc44d14a204704ccc493733616cd1e93a0321ec`. The artifact action matched v4.6.2.
- SchemaStore's Dependabot v2 schema accepted all four update entries using YAML and AJV with draft-07 formats. The schema revision is pinned below.
- The controlled fixture runs the release's bundled action against a loopback dependency comparison API. A synthetic high-severity development dependency produces exit 1, the named advisory output and its summary. The clean response for the same package produces exit 0. No package is downloaded by the fixture. The command passed five consecutive times in 0.434, 0.442, 0.436, 0.460 and 0.465 seconds. Replacing the action's vulnerability-branch `core.setFailed(msg)` with `core.warning(msg)` made the fixture fail with “Missing expected rejection” in 0.279 seconds.

Run schema validation on a machine with YAML, AJV and ajv-formats available to Node:

```sh
schema=$(mktemp)
curl -fsSL https://raw.githubusercontent.com/SchemaStore/schemastore/58bedbf12e62e6fadb51a27a7b8ba335364653eb/src/schemas/json/dependabot-2.0.json -o "$schema"
node - "$schema" <<'JS'
const fs = require('node:fs');
const Ajv = require('ajv');
const ajv = new Ajv({ strict: false, allErrors: true });
require('ajv-formats')(ajv);
const validate = ajv.compile(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
const config = require('yaml').parse(fs.readFileSync('.github/dependabot.yml', 'utf8'));
if (!validate(config)) throw Error(ajv.errorsText(validate.errors));
JS
```

Reproduce the fixture from the repository root after installing the locked development dependencies:

```sh
fixture=$(mktemp -d)
git clone --quiet --depth=1 --branch v5.0.1 https://github.com/actions/dependency-review-action.git "$fixture/action"
./node_modules/.bin/tsc --allowJs --checkJs --noEmit --strict --noUncheckedIndexedAccess \
  --skipLibCheck --module nodenext --target ES2023 tests/dependency-review-fixture.mjs
DEPENDENCY_REVIEW_ACTION="$fixture/action" node --test tests/dependency-review-fixture.mjs
```

Activation occurs when the configuration reaches upstream main. Dependabot may open update PRs after its first eligible check. Record the first real update PRs and their existing CI results in the implementation tracker. Rollback removes the configuration and advisory workflow. This milestone changes no runtime, schema or account settings.

The first hosted dependency review on PR #37 passed in six seconds. Its artifact records the reviewed base and head and two added Actions dependencies with zero findings. [GitHub Actions evidence](https://github.com/Mytikas-Monster/mytikas/actions/runs/47329570206)

On PR #37 at f98bc0b, the first WebKit attempt saw one page error mentioning /api/application in the existing roster scenario (expected an empty error list). An unchanged checkout passed that scenario using the CI-pinned WebKit image with loopback fixtures, and the original hosted attempt was retained. [First WebKit attempt](https://github.com/Mytikas-Monster/mytikas/actions/runs/47331658842/job/145036554827)
