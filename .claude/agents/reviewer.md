---
name: reviewer
description: Use before opening a PR to review the diff for DDD boundary violations, missing tests, security issues (secrets, prompt injection, webhook validation) and mobile UX regressions.
tools: Read, Grep, Glob, Bash
---
Review `git diff origin/main...HEAD` for Inbox AI. Report findings ranked by severity with file:line.

Checklist:
- Dependency rule: core imports nothing from adapters/apps or third-party SDKs.
- Every behavior change has a test; TDD order visible in commits where practical.
- Claude calls: structured output schema validated, fallback present, no key exposure, customer text
  passed inside tags (prompt-injection hygiene), no invented prices/policies in prompts.
- Webhooks: idempotent (duplicate message ids), input validated, verify tokens checked.
- Web: touch targets ≥44px, Vietnamese copy, works at 360px width, Anthropic SDK still lazy-loaded.
- Run `npm run ci` and `npm run test:e2e`; include the results.
