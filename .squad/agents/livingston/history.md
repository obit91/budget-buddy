# Project Context

- **Owner:** Ohad Beltzer
- **Project:** budget-buddy
- **Purpose:** Open-source AI assistant that uses the RiseUp MCP server to access a user's RiseUp cash-flow data, analyze past months, and surface useful financial insights.
- **Primary integration:** RiseUp MCP server at https://github.com/riseup-oss/mcp
- **Created:** 2026-07-17T22:33:05.493+03:00

## Learnings

<!-- Append new learnings below. Each entry is something lasting about the project. -->

- 📌 Team update (2026-07-18T07:18:04.552+03:00): AI insights analysis owns only `buildInsightsPrompt(context)` and `parseInsightsResponse(raw)`; consume Rusty's aggregate context fields, emit/parse `{insights:[{title,body,amount?,severity?}]}`, and never leak unlisted context keys into the prompt — decided by Danny, Rusty, Livingston
- 📌 Team update (2026-07-18T07:18:04.552+03:00): Parser behavior must remain tolerant and non-throwing, cap raw input around 1MB, extract fenced/prose JSON when possible, and return raw text fallback when structured insights are absent — decided by Livingston

- 📌 Team update (2026-07-18T20:06:36.739+03:00): AI insight prompt/parser contracts stay unchanged while model choice becomes per-built-in: Copilot has curated GPT/Claude model aliases and Claude has Claude-tier-only aliases, both exact-match validated before `--model` — decided by Ohad Beltzer, Rusty, Saul, Danny, Livingston, Basher, Linus
