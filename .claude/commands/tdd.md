---
description: Implement a change test-first (red → green → refactor) following DDD boundaries
argument-hint: <feature or bug description>
---
Implement: $ARGUMENTS

1. Identify the layer (core domain / use case / adapter / api / web) and read CLAUDE.md rules for it.
2. Write the failing test(s) first; run only those tests and show they fail.
3. Commit `test(<scope>): ...`.
4. Implement the minimum to pass; run the tests; commit `feat|fix(<scope>): ...`.
5. Refactor if useful, keep green, then run `npm run ci`.
6. If an architectural choice was made, add an ADR from docs/adr/0000-template.md.
