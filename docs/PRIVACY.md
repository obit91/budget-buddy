# Privacy and Data Handling

Budget Buddy is designed as a local-first cash-flow dashboard for RiseUp MCP data.

## What Stays Local

- Financial data fetched from RiseUp MCP is written to the local cache only.
- The default cache directory is `~/.budget-buddy/cache`, unless `BUDGET_BUDDY_CACHE_DIR` is set.
- Cached RiseUp data is stored in `riseup-cache.json`.
- Cash-flow exclusion rules are stored next to the cache in `exclusions.json`.
- Cache directories are created with mode `0700`, and cache/exclusion files are written with mode `0600`.
- The browser UI talks to the loopback-only local server; data is not uploaded by Budget Buddy telemetry because there is no telemetry.

## RiseUp Token Handling

- The RiseUp personal access token is the `RISEUP_PAT` environment variable.
- The web setup gate validates a submitted token, applies it to the running process, and persists it to the user's environment through `src/patEnv.js`.
- On Windows this uses the current user's environment variable store. On POSIX shells it writes a managed block to the appropriate user shell profile with file mode `0600`.
- The token is not written to the repository, the Budget Buddy cache, or insights-agent configuration.
- The RiseUp MCP child receives a minimal allowlisted environment that includes `RISEUP_PAT` only because it needs the token to fetch the user's RiseUp data.

## AI Insights

AI insights are off until the user opts in and sends an explicit consent-gated request.

When insights run:

- Budget Buddy builds an aggregate-only context from the selected date range.
- The context contains totals, top categories/merchants, monthly aggregates, envelope over-budget summaries, counts, and currency metadata.
- Raw per-transaction rows are not sent to the insights agent.
- The configured CLI agent is launched locally with `shell: false`.
- By default, the prompt is delivered over stdin. Agents that explicitly use a `{prompt}` argument placeholder receive the prompt on argv instead.
- The insights-agent environment deliberately excludes `RISEUP_PAT`, `RISEUP_API_BASE`, `BUDGET_BUDDY_*`, npm config, and other non-allowlisted values.
- Prompt, context, stdout, and stderr are not logged by Budget Buddy.

Budget Buddy itself makes no direct third-party or cloud API calls beyond the RiseUp MCP integration the user configures. If the user selects a cloud-backed local CLI agent, that agent may contact its own provider under that tool's terms; Budget Buddy still sends only aggregate context and withholds the RiseUp token.

## Local Server Boundary

The server listens on `127.0.0.1` and API routes reject non-loopback `Host` or `Origin` headers. This is a local application boundary, not multi-user authentication. Do not expose the server port to a network.

## Before Open-Sourcing or Sharing Logs

Do not publish:

- `.env` files,
- shell profiles or terminal transcripts containing `RISEUP_PAT`,
- `~/.budget-buddy/cache` contents,
- exported transactions, budgets, screenshots, or logs containing personal financial data,
- custom insights-agent configuration that reveals private paths or commands.
