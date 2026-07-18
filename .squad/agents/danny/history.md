# Project Context

- **Owner:** Ohad Beltzer
- **Project:** budget-buddy
- **Purpose:** Open-source AI assistant that uses the RiseUp MCP server to access a user's RiseUp cash-flow data, analyze past months, and surface useful financial insights.
- **Primary integration:** RiseUp MCP server at https://github.com/riseup-oss/mcp
- **Created:** 2026-07-17T22:33:05.493+03:00

## Learnings

<!-- Append new learnings below. Each entry is something lasting about the project. -->

- 📌 Team update (2026-07-18T07:18:04.552+03:00): One-click AI insights chose a user-configured non-interactive CLI, not local MCP, so the site owns the click-to-render loop and can support any stdin/stdout agent — decided by Danny
- 📌 Team update (2026-07-18T07:18:04.552+03:00): Product privacy boundary for AI insights is explicit consent plus aggregates-only, range-scoped financial summaries; raw transaction rows remain out of MVP scope — decided by Danny, Rusty, Livingston, Saul

- 📌 Team update (2026-07-18T20:06:36.739+03:00): Windows `.cmd`/`shell:false` resolution was a high-risk built-in-agent bug; future built-in CLIs must resolve to a native executable or npm Node entrypoint rather than `.cmd`/`.ps1` shims — reviewed by Danny, fixed by Rusty
- 📌 Team update (2026-07-18T22:15:40+03:00): Local cash-flow highlights shipped as a deterministic, privacy-preserving Overview panel from dashboard.insights[]; Danny picked the direction, Saul implemented it, Basher strengthened QA/XSS coverage, and Linus approved the review — decided by Danny, Saul, Basher, Linus

- 📌 Team update (2026-07-18T22:41:25+03:00): OSS readiness shipped via PR #30: README/CONTRIBUTING, MIT/package metadata, SECURITY.md, docs/PRIVACY.md, CI workflow, and GitHub issue/PR templates are now in place for public release — decided by Danny, Linus, Basher

- 📌 Team update (2026-07-18T23:48:55+03:00): Squad documentation shipped through `docs/SQUAD.md` and a README "Built with Squad" section, documenting Budget Buddy's Squad usage, `.squad/` layout, team roster, and contributor implications — shipped by Danny
