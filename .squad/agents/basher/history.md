# Project Context

- **Owner:** Ohad Beltzer
- **Project:** budget-buddy
- **Purpose:** Open-source AI assistant that uses the RiseUp MCP server to access a user's RiseUp cash-flow data, analyze past months, and surface useful financial insights.
- **Primary integration:** RiseUp MCP server at https://github.com/riseup-oss/mcp
- **Created:** 2026-07-17T22:33:05.493+03:00

## Learnings

<!-- Append new learnings below. Each entry is something lasting about the project. -->

- 📌 Team update (2026-07-18T20:06:36.739+03:00): AI insights built-in agent validation now covers Copilot and Claude; all four Claude tiers passed end-to-end smoke through the production runner, and `npm run check` plus `npm test` stayed green (159 total, 157 pass, 2 skipped) — decided by Ohad Beltzer, Rusty, Saul, Danny, Livingston, Basher, Linus
- 📌 Team update (2026-07-18T22:15:40+03:00): Local cash-flow highlights shipped as a deterministic, privacy-preserving Overview panel from dashboard.insights[]; Danny picked the direction, Saul implemented it, Basher strengthened QA/XSS coverage, and Linus approved the review — decided by Danny, Saul, Basher, Linus
- 📌 Team update (2026-07-18T22:41:25+03:00): One-command local launcher shipped via `budget-buddy`/`npx .`; fresh clones auto-install missing dependencies and boot the loopback server; `npm run check` and `npm test` passed — decided by Basher

- 📌 Team update (2026-07-18T22:41:25+03:00): OSS readiness shipped via PR #30: README/CONTRIBUTING, MIT/package metadata, SECURITY.md, docs/PRIVACY.md, CI workflow, and GitHub issue/PR templates are now in place for public release — decided by Danny, Linus, Basher

- 📌 Team update (2026-07-18T23:22:36+03:00): Dev-only live reload shipped via PR #32; Basher implemented SSE reload behind `BUDGET_BUDDY_LIVE_RELOAD=1`, Windows-safe `npm run dev` wiring, and test/check coverage.

- 📌 Team update (2026-07-18T23:48:55+03:00): Friendly `EADDRINUSE` handling shipped for `npx .` and dev launcher paths: `startServer()` now rejects listen errors with guidance to set `PORT`, direct-run/dev flows exit non-zero gracefully, and `test/startServer.test.js` covers the behavior; `npm run check` and `npm test` passed — shipped by Basher
