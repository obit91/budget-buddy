# budget-buddy
Local cash-flow planning app powered by RiseUp-compatible MCP integrations

## RiseUp MCP access

This repo is configured to expose the official RiseUp MCP server to Copilot/Squad as
the `riseup` MCP server in `.mcp.json` and `.copilot/mcp-config.json`.

Required local setup:

1. Install/use Node.js 18 or newer.
2. Create a RiseUp Personal Access Token at
   `https://input.riseup.co.il/developer/tokens` with the `budget:read` scope.
3. Provide the token to your MCP client as `RISEUP_PAT` before starting
   Copilot/Squad. Do not rely on a repo `.env` file for MCP access; Copilot MCP
   does not automatically load it in this setup.

Recommended local options:

- Set `RISEUP_PAT` in the shell or system environment that launches Copilot.
- If your MCP client supports private/user-level MCP configuration, put the PAT
  in that private config under the `riseup` server's environment settings.

The committed `.mcp.json` and `.copilot/mcp-config.json` intentionally do not
contain the PAT or a placeholder override, so the open-source repo never ships a
secret-bearing config.

Privacy/safety notes:

- RiseUp MCP responses can contain sensitive personal financial data. Query it
  only with the account holder's explicit intent.
- Do not paste raw budgets, transactions, tokens, or exported MCP responses into
  issues, PRs, docs, logs, or `.squad/` files.
- Keep `RISEUP_PAT` out of committed files. Local `.env` files are ignored by
  git, but they are not the recommended way to configure Copilot MCP here.

Optional:

- `RISEUP_API_BASE` can override the default `https://input.riseup.co.il` for
  staging/local RiseUp API testing, but it is intentionally not set in repo config.

Available upstream tools in `@riseup-oss/mcp@0.2.0`:

- `get_budget` for current, previous, or `YYYY-MM` monthly cash-flow budgets.
- `get_transactions` for transaction lookup by cash-flow month, date, and/or
  merchant substring.
