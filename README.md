# budget-buddy
Local cash-flow planning app powered by RiseUp-compatible MCP integrations

## RiseUp MCP access

This repo is configured to expose the official RiseUp MCP server to Copilot/Squad as
the `riseup` MCP server in `.mcp.json` and `.copilot/mcp-config.json`.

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
