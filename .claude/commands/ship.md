---
description: Run the full quality gate and open a PR
---
1. `npm run ci` and `npm run test:e2e`. Fix failures (re-run only what failed while fixing).
2. Use the `reviewer` agent on the diff; address important findings.
3. Push the branch and open a PR using .github/pull_request_template.md, linking related ADRs.
