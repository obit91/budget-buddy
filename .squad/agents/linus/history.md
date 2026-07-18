# Project Context

- **Owner:** Ohad Beltzer
- **Project:** budget-buddy
- **Purpose:** Open-source AI assistant that uses the RiseUp MCP server to access a user's RiseUp cash-flow data, analyze past months, and surface useful financial insights.
- **Primary integration:** RiseUp MCP server at https://github.com/riseup-oss/mcp
- **Created:** 2026-07-17T22:33:05.493+03:00

## Learnings

<!-- Append new learnings below. Each entry is something lasting about the project. -->

- 📌 Team update (2026-07-18T07:18:04.552+03:00): PAT gate security invariants are loopback-only routes, verify-before-persist, strict file perms, generic errors, no token response/logging, and no client-side token persistence — reviewed green by Linus
- 📌 Team update (2026-07-18T07:18:04.552+03:00): AI insights security invariants are shell:false argv execution, prompt via stdin, secret-minimized child env excluding `RISEUP_PAT`, stdout cap, timeout/kill, consent disclosure, and no prompt/context/stdout logging — reviewed green by Linus
- 📌 Team update (2026-07-18T09:46:35+03:00): PR #19 security review resolved 🟢 Green after initial 🔴 Red findings on silent `--allow-all-tools` behavior and stale stdin-only UI copy; Ohad accepted the argv/full-tools exception conditional on Saul's clear disclosure.
- 📌 Team update (2026-07-18T11:07:00+03:00): PR #20 security review is 🟢 Green; Copilot resolver shares PATH/npm-root trust with running copilot, env excludes `RISEUP_PAT`, config writes are atomic 0600/0700, and UI discloses argv/full-tool trade-off; nit: custom-agent card checks exact `{prompt}` while backend matches substring — decided by Linus

- 📌 Team update (2026-07-18T20:06:36.739+03:00): Claude built-in security posture is exact-match model argv, `shell:false`, no tool/permission-bypass flags, consent/loopback intact, and child env still excludes `RISEUP_PAT`; Copilot remains the only full-permissions exception — reviewed green by Linus
- 📌 Team update (2026-07-18T22:15:40+03:00): Local cash-flow highlights shipped as a deterministic, privacy-preserving Overview panel from dashboard.insights[]; Danny picked the direction, Saul implemented it, Basher strengthened QA/XSS coverage, and Linus approved the review — decided by Danny, Saul, Basher, Linus

- 📌 Team update (2026-07-18T22:41:25+03:00): OSS readiness shipped via PR #30: README/CONTRIBUTING, MIT/package metadata, SECURITY.md, docs/PRIVACY.md, CI workflow, and GitHub issue/PR templates are now in place for public release — decided by Danny, Linus, Basher

- 📌 Team update (2026-07-18T23:22:36+03:00): Dev-only live reload shipped via PR #32 after Linus approved with notes: exact env gate, loopback-protected SSE, reload-only payload, static HTML injection, and watcher/timer cleanup kept `npm start`/`npx .` inert.
