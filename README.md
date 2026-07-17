# budget-buddy
Local cash-flow planning app powered by RiseUp-compatible MCP integrations

## RiseUp MCP access

This repo is configured to expose the official RiseUp MCP server to Copilot/Squad as
the `riseup` MCP server in `.mcp.json` and `.copilot/mcp-config.json`.

Required local setup:

1. Install/use Node.js 18 or newer.
2. Create a RiseUp Personal Access Token at
   `https://input.riseup.co.il/developer/tokens` with the `budget:read` scope.
3. Copy `.env.example` to a local `.env` file, then set `RISEUP_PAT` there (or
   in your shell/MCP client environment). Do not commit `.env` or any real token.
   The configs reference it as `${RISEUP_PAT}`.

Privacy/safety notes:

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
