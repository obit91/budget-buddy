# Project Context

- **Owner:** Ohad Beltzer
- **Project:** budget-buddy
- **Purpose:** Open-source AI assistant that uses the RiseUp MCP server to access a user's RiseUp cash-flow data, analyze past months, and surface useful financial insights.
- **Primary integration:** RiseUp MCP server at https://github.com/riseup-oss/mcp
- **Created:** 2026-07-17T22:33:05.493+03:00

## Learnings

<!-- Append new learnings below. Each entry is something lasting about the project. -->

- 📌 Team update (2026-07-18T07:18:04.552+03:00): Cash-flow exclusions persist next to the cache, survive reset, and drive summary/monthly/insights/charts from included transactions only while visible lists carry `excluded` flags — decided by Rusty, Saul
- 📌 Team update (2026-07-18T07:18:04.552+03:00): PAT gate stores the RiseUp PAT outside the repo with strict perms, verifies before persisting, keeps routes loopback-only, and never returns/logs the token — decided by Rusty, Saul
- 📌 Team update (2026-07-18T07:18:04.552+03:00): AI insights backend uses argv-only CLI execution with prompt on stdin, aggregates-only context honoring exclusions, range validation, stdout cap, timeout, single-flight guard, and child env that excludes `RISEUP_PAT` — decided by Danny, Rusty, Livingston, Saul
- 📌 Team update (2026-07-18T09:46:35+03:00): PR #19 is green after review: bare `copilot` now resolves to `copilot --prompt {prompt} --allow-all-tools` through the `{prompt}` argv-placeholder path, while stdin remains the default for other agents; Linus approved after Saul's UI disclosure.
- 📌 Team update (2026-07-18T11:07:00+03:00): PR #20 is green: AI insights now has built-in Copilot via the npm-loader node resolver, v2 selected/custom-agent config with select/add/remove and v1 migration, `agent_unavailable`, and read-time dedupe of built-in-equivalent customs — decided by Rusty, Saul, Linus

- 📌 Team update (2026-07-18T20:06:36.739+03:00): AI insights now has built-in Copilot and Claude with curated exact-match model aliases; Claude runs `claude --print "{prompt}" --model <alias>` with no tools/full-permission flags, Copilot alone keeps `--agent budget-analyst`, and shell:false CLI resolution must avoid `.cmd`/`.ps1` shims — decided by Ohad Beltzer, Rusty, Saul, Danny, Livingston, Basher, Linus
