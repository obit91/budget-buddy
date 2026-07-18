# Project Context

- **Owner:** Ohad Beltzer
- **Project:** budget-buddy
- **Purpose:** Open-source AI assistant that uses the RiseUp MCP server to access a user's RiseUp cash-flow data, analyze past months, and surface useful financial insights.
- **Primary integration:** RiseUp MCP server at https://github.com/riseup-oss/mcp
- **Joined:** 2026-07-18T01:55:40.564+03:00

## Learnings

<!-- Append new learnings below. Each entry is something lasting about the project. -->

- 📌 Team update (2026-07-18T07:18:04.552+03:00): Exclusion toggles read as `In cash flow` (ON = included), keep excluded items visible but muted, and refresh from the recomputed dashboard response after `POST /api/exclusions` — decided by Rusty, Saul
- 📌 Team update (2026-07-18T07:18:04.552+03:00): Charts stay dependency-free with inline SVG and pure `public/charts.js` helpers; cash-flow series must honor backend exclusions — decided by Saul
- 📌 Team update (2026-07-18T07:18:04.552+03:00): PAT gate UI must run API/dashboard initialization only after `state === "valid"`; token input is password-only, never persisted/logged, and cleared after submission — decided by Rusty, Saul
- 📌 Team update (2026-07-18T07:18:04.552+03:00): AI insights UI is blank on entry, binds Generate to the current Transactions range, remembers explicit consent, and handles both 2xx and non-2xx response envelopes — decided by Danny, Rusty, Livingston, Saul
- 📌 Team update (2026-07-18T07:18:04.552+03:00): New frontend work should consume the `:root` finance-grade design tokens in `public/styles.css` instead of hard-coding colors, spacing, radii, or focus styles — decided by Saul
- 📌 Team update (2026-07-18T09:46:35+03:00): PRs #16-#18 and Saul's PR #19 disclosure revision are green: Trends sorts monthly rows newest-first, dashboard/charts skip unchanged status-poll rerenders, breakdown rows expose category/merchant-driven transaction exclusions, and Copilot setup discloses argv/full-tool trade-offs.
- 📌 Team update (2026-07-18T11:07:00+03:00): PR #20 agent picker UI makes built-in Copilot zero-config, supports add/remove custom CLI agents, and discloses argv prompt delivery/full Copilot tool permissions; Linus reviewed green with only a non-blocking exact-vs-substring `{prompt}` nit — decided by Rusty, Saul, Linus

- 📌 Team update (2026-07-18T20:06:36.739+03:00): AI insights now has built-in Copilot and Claude with curated exact-match model aliases; Claude install/setup copy should reflect Claude-tier-only choices (`auto`, `haiku`, `sonnet`, `opus`) and no tool/full-permission flags, while Copilot retains its disclosed argv/full-tools exception — decided by Ohad Beltzer, Rusty, Saul, Danny, Livingston, Basher, Linus
- 📌 Team update (2026-07-18T22:15:40+03:00): Local cash-flow highlights shipped as a deterministic, privacy-preserving Overview panel from dashboard.insights[]; Danny picked the direction, Saul implemented it, Basher strengthened QA/XSS coverage, and Linus approved the review — decided by Danny, Saul, Basher, Linus
