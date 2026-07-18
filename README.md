# budget-buddy
Local cash-flow planning app powered by RiseUp-compatible MCP integrations

## Quick start

After cloning, run this from the repository root:

```bash
npx .
```

The launcher installs dependencies automatically when needed, then starts the
local-only site on the printed loopback URL (default `http://127.0.0.1:3333`).

## Local website

Budget Buddy includes a local-only website that reads RiseUp data through the
RiseUp MCP server and stores a persistent cache on your machine. The first sync
loads the latest 6 cash-flow months. Later server starts refresh only the latest
2 months, and the UI includes buttons to load older months or hard-reset the
transaction cache.

For development, `npm start` still runs the same server once dependencies are
present. Run `npm test` before contributing changes.

The cache is stored outside the repository at `~/.budget-buddy/cache` by
default. Set `BUDGET_BUDDY_CACHE_DIR` if you want to use a different local cache
directory. No RiseUp transactions are committed to git.

Website features:

- transaction history with month and text filters
- top spending categories and merchants
- local AI-style cash-flow insights such as spending sinks, trend changes,
  fixed-vs-variable mix, and budget envelope overruns
- cache controls for refreshing recent data, loading older months, and hard
  reset

## RiseUp MCP access

This repo is configured to expose the official RiseUp MCP server to Copilot/Squad as
the `riseup` MCP server in `.mcp.json` and `.copilot/mcp-config.json`. The local
website uses the dependency installed by `npm install` rather than downloading an
MCP package at runtime.

Required local setup:

1. Install/use Node.js 18 or newer.
2. Create a RiseUp Personal Access Token at
   `https://input.riseup.co.il/developer/tokens` with the `budget:read` scope.
3. Start the app with `npm start` and open the local site. On first run it shows
   a setup screen with short instructions and a single field — paste your token
   there. The app verifies it and stores it as your user `RISEUP_PAT`
   environment variable, so you only enter it once. See
   "In-app token setup (gate)" below.

Do not commit `.env` or any real token. The MCP server inherits `RISEUP_PAT`
from the user environment.

### In-app token setup (gate)

If `RISEUP_PAT` is not present in the environment when the website starts, the
app gates on a working token: the frontend shows a setup screen with short
instructions for creating a token, plus a single field where you paste your
RiseUp PAT. The backend verifies the token with a lightweight RiseUp MCP call
and, only if it works, persists it as the current user's `RISEUP_PAT`
environment variable (a Windows user environment variable, or a managed block in
your shell profile on POSIX). The token is applied to the running process
immediately, so the current session works right away; the persisted value is
inherited by future server starts and the allowlisted MCP child.

The environment variable is the single source of truth — the app keeps **no
separate cached copy** of the token. This is deliberate: a shadow cache can
silently drift from the real environment variable, so a rotated token would keep
failing with no obvious cause. To rotate, re-enter the new token in the gate and
restart. The token is never returned to the browser, never logged, and never
written to the repo or `.squad/`. If the connection check fails, the gate shows
the underlying error log so you can see why.

Backend contract (all routes are loopback-only):

- `GET /api/pat-status` → `{ configured, valid, state }` where `state` is one of
  `valid`, `invalid`, `missing`, or `error`. Includes a redacted `detail` log
  line when the check fails. Never includes the token.
- `POST /api/pat` with `{ "pat": "<token>" }` → `{ ok: true, state: "valid" }`
  when the token verifies and is persisted to the user environment (with an
  optional `warning` if the token is active for the session but couldn't be
  persisted), or `{ ok: false, state, message }` with a generic message and a
  redacted `log` line when it does not. Invalid input returns `400`.



- RiseUp MCP responses can contain sensitive personal financial data. Query it
  only with the account holder's explicit intent.
- Do not paste raw budgets, transactions, tokens, or exported MCP responses into
  issues, PRs, docs, logs, or `.squad/` files.
- Keep `RISEUP_PAT` out of committed files. Use `.env.example` only as a
  placeholder template; local `.env` files are ignored by git.

Optional:

- `RISEUP_API_BASE` can override the default `https://input.riseup.co.il` for
  staging/local RiseUp API testing, but it is intentionally not set in repo config.

Available upstream tools in `@riseup-oss/mcp@0.2.0`:

- `get_budget` for current, previous, or `YYYY-MM` monthly cash-flow budgets.
- `get_transactions` for transaction lookup by cash-flow month, date, and/or
  merchant substring.

## Verify the MCP integration

After setting `RISEUP_PAT` and restarting Copilot CLI, ask Copilot to make a
small RiseUp MCP call, for example:

```text
Sample RiseUp MCP and tell me whether it responds; do not print transaction details.
```

A working setup should return a valid response from the `riseup` MCP server. MCP
responses may include sensitive financial data, so keep verification prompts
limited to connection status or high-level metadata unless you explicitly need
the details.
