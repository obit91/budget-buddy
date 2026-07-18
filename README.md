# budget-buddy
Local cash-flow planning app powered by RiseUp-compatible MCP integrations

## Local website

Budget Buddy includes a local-only website that reads RiseUp data through the
RiseUp MCP server and stores a persistent cache on your machine. The first sync
loads the latest 6 cash-flow months. Later server starts refresh only the latest
2 months, and the UI includes buttons to load older months or hard-reset the
transaction cache.

```bash
npm install
npm test
npm start
```

Then open `http://localhost:3333`.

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
3. Run the interactive setup script:

   ```bash
   node scripts/setup-riseup-pat.js
   ```

   The script stores `RISEUP_PAT` persistently for the current user. On Windows,
   it writes a user environment variable. On Linux, it adds a managed block to
   the current user's shell profile. Restart Copilot CLI after running it so the
   MCP server receives the updated environment. Do not commit `.env` or any real
   token. The MCP server inherits `RISEUP_PAT` from the user environment.

### In-app token setup (gate)

If `RISEUP_PAT` is not present in the environment when the website starts, the
app gates on a working token: the frontend shows a setup screen where you paste
your RiseUp PAT. The backend verifies the token with a lightweight RiseUp MCP
call and, only if it works, persists it to a local file next to the cache
(`$BUDGET_BUDDY_CACHE_DIR/riseup-pat`, default `~/.budget-buddy/cache/riseup-pat`).
The store is kept outside the repository, in your local home cache directory
(default `~/.budget-buddy/cache`), so it is untracked by virtue of location, and
is written with owner-only file permissions (`0600` file, `0700` directory). On
Windows/NTFS those `0600`/`0700` mode bits are advisory only; protection there
relies on the user-profile directory ACL. On the next server
start the stored token is loaded back into `RISEUP_PAT` (and inherited by the
allowlisted MCP child), so you only enter it once. The token is never returned
to the browser, never logged, and never written to the repo or `.squad/`.

Backend contract (all routes are loopback-only):

- `GET /api/pat-status` → `{ configured, valid, state }` where `state` is one of
  `valid`, `invalid`, `missing`, or `error`. Never includes the token.
- `POST /api/pat` with `{ "pat": "<token>" }` → `{ ok: true, state: "valid" }`
  when the token verifies (and is then persisted), or `{ ok: false, state, message }`
  with a generic message when it does not. Invalid input returns `400`.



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
