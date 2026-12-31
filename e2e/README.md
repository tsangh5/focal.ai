# Browser tests

Playwright tests for the website, its APIs, the hosted MCP server and the unpacked extension running in Chromium.

```sh
docker run -d -p 5432:5432 -e POSTGRES_USER=focal -e POSTGRES_PASSWORD=focal postgres:17-alpine
# or any Postgres: set DATABASE_URL if it isn't postgres://focal:focal@localhost:5432/focal
pnpm --filter @focal-ai/e2e exec playwright install chromium   # once
pnpm e2e                           # both configs below
pnpm --filter @focal-ai/e2e e2e:dev
pnpm --filter @focal-ai/e2e e2e:auth
```

Each run builds the extension against `http://localhost:3000`, migrates the database and starts two servers:

- `next dev` on port 3000, with mock Qloo and Jev and every API key blanked, so runs are free and repeatable. Its log goes to `e2e/.logs/`.
- `sites/server.mjs` on port 4567: small fixture pages, which the extension's browser reaches under real hostnames. It also stands in for the Claude API, so a press runs end to end without a model.

Ports 3000 and 4567 must be free. Each run clears `apps/web/.next/dev` first: a stale Turbopack dev cache can make open pages reload over and over, which breaks tests at random.

| Config | Mode | Covers |
| --- | --- | --- |
| `playwright.dev.config.ts` | Local dev: `FOCAL_DEV_SESSION=1`, sign-in off, the `dev@localhost` account | API routes, MCP with real `fx_` sessions, the extension on fixture pages (one press, sealed notes, folds, undo, blocked and skipped sites, popup), the website pages, and the website at phone width (no sideways scrolling, header, 16px fields) |
| `playwright.auth.config.ts` | Sign-in on, with placeholder WorkOS credentials | Signed-out redirects and 401s, the sign-in failure page, OAuth metadata errors. Never reaches WorkOS |

`tests/dev/zz-rate-limits.spec.ts` runs last on purpose: it uses up the dev account's request budget for a minute.

Notes:

- Tests can't click the browser's toolbar, which is what grants the extension access to a tab. The test build is given its fixture sites with `FOCAL_TEST_SITES` instead, so check `activeTab` by hand after changing permissions.
- Keep test titles ASCII. Playwright names each test's browser profile folder after the title.
- Failures keep a trace and a screenshot in `e2e/test-results/`. Open a trace with `pnpm --filter @focal-ai/e2e exec playwright show-trace <path>`.
