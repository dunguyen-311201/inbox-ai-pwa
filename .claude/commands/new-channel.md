---
description: Add a new messaging channel (e.g. Instagram, Shopee chat) end-to-end
argument-hint: <channel name>
---
Add channel: $ARGUMENTS

1. Add it to `CHANNELS` in packages/core (test first: channel validation, stats include it).
2. Write a webhook mapper + gateway in packages/adapters/src/channels with fixture-based tests.
3. Expose `POST /api/webhooks/<channel>` in apps/api with an HTTP contract test.
4. Add colors/labels in apps/web, demo seed lines, and update docs/05-deployment.md with platform setup.
5. ADR if the platform needs a different integration strategy (see ADR-0005).
