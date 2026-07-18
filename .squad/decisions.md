# Squad Decisions

## Active Decisions

### 2026-07-17: Dedicated branches and PRs for all changes
**By:** Ohad Beltzer
**What:** Agents and developers must create a dedicated branch before editing repository files, must propose changes through a pull request targeting `main`, and must never commit directly to `main`.
**Why:** Keeps `main` protected from accidental direct changes and ensures future work is reviewed before merge.

### 2026-07-18T07:18:04.552+03:00: Cash-flow exclusions contract (consolidated)
**By:** Rusty, Saul
**What:** Users can exclude transactions, categories, or merchants from cash-flow calculations through `POST /api/exclusions`. Exclusion rules persist next to the app cache, survive cache reset, are matched dynamically by id/category/merchant, and are echoed in `GET /api/dashboard`. Summary, monthly cash flow, insights, and cash-flow charts use included transactions only; Transactions and Breakdown keep excluded items visible with muted styling and `excluded` flags. Credit-card-payment artifacts remain fully hidden everywhere. Frontend switches read as "In cash flow" (ON = included), disable while saving, and re-render from the recomputed dashboard response rather than optimistic client math.
**Why:** Keeps user curation durable and transparent while ensuring every cash-flow surface shares the same backend source of truth.

### 2026-07-18T07:18:04.552+03:00: Dependency-free Charts tab
**By:** Saul
**What:** The Charts tab renders income/expense/net, cumulative net, savings-rate, and top-category trends with bespoke inline SVG from the existing `GET /api/dashboard` payload. Pure, DOM-free helpers live in `public/charts.js` with `node:test` coverage and must be listed in the `check` script. Cash-flow series must honor exclusions. Chart constants/formatters that render code reads during module initialization must be declared above the top-level `await refresh()` in `public/app.js`.
**Why:** Preserves the zero-dependency, privacy-friendly frontend while keeping chart math testable and aligned with Overview/Trends.

### 2026-07-18T07:18:04.552+03:00: RiseUp PAT gate and secret handling (consolidated)
**By:** Rusty, Saul
**What:** The site now gates dashboard initialization on a verified working RiseUp PAT. Backend storage lives at `$BUDGET_BUDDY_CACHE_DIR/riseup-pat` (default `~/.budget-buddy/cache/riseup-pat`) using atomic writes and strict permissions; `GET /api/pat-status` and `POST /api/pat` are loopback-only, never return the token, and verify before persisting. Frontend boot calls `GET /api/pat-status` first and only enters the app when `state === "valid"`; PAT input uses `type="password"`, is never persisted/logged, and is cleared after submission. `error` remains transient; only `missing` or `invalid` show setup.
**Why:** Protects the RiseUp credential and avoids loading dashboard/sync flows until authenticated access is known to work.

### 2026-07-18T07:18:04.552+03:00: One-click AI insights architecture and contracts (consolidated)
**By:** Danny, Rusty, Livingston, Saul
**What:** AI insights are blank on entry and generate only after explicit user action for the current Transactions range (default `3m`). The app uses a user-configured, agent-agnostic non-interactive CLI rather than local MCP: prompt/financial context go to child stdin, stdout is parsed server-side, and command/args are argv-only. Config is stored in `insights-agent.json` or env overrides; endpoints `GET/POST /api/insights/config` and `POST /api/insights/generate` are loopback-only. Generation requires consent, validates/clamps the range server-side, uses a single in-flight guard, caps stdout, times out safely, excludes `RISEUP_PAT` and other secrets from the child env, and never logs prompt/context/stdout. Rusty's context builder emits aggregates only and honors cash-flow exclusions; Livingston owns `buildInsightsPrompt` and `parseInsightsResponse` with a strict/tolerant `{insights:[{title,body,amount?,severity?}]}` schema; Saul's UI handles idle/config/loading/ok/error states, remembered consent, amount/severity rendering, and non-2xx envelopes.
**Why:** Keeps the user flow as one click in the site with results rendered in the site, supports any CLI agent, preserves prompt quality and parser control, and minimizes privacy/security risk.

### 2026-07-18T07:18:04.552+03:00: Finance-grade design system tokens
**By:** Saul
**What:** `public/styles.css` now centers the frontend on `:root` design tokens for palette, type, spacing, radii, elevation, focus rings, and control height. New UI should consume tokens rather than hard-code colors/spacing/radii. The site uses a restrained system sans stack, tabular numerals for money, AA-friendly muted text, visible `:focus-visible`, reduced-motion support, and consistent money semantics: income green, net/brand blue, individual expense figures red, comparative chart/trend expenses amber. No behavior, ids, class hooks, data attributes, or API calls changed in the overhaul.
**Why:** Gives the product a calm finance-grade visual language while preserving existing frontend contracts.

### 2026-07-18T07:18:04.552+03:00: Transactions filter UI remains vanilla and hand-crafted
**By:** Saul
**What:** The Transactions filtering surface uses dependency-free handcrafted components: `.filter-bar`, `.filter-field`, `.filter-label`, `.segmented`/`.segment`, `button.period-button`, and `.period-value`. Existing element IDs and JavaScript wiring stay intact; filter/sort logic remains covered by `test/transactionFilters.test.js`.
**Why:** Addresses dashboard polish, alignment, and contrast without adding a framework, bundler, or CSS dependency.

### 2026-07-18T09:46:35+03:00: GitHub Copilot CLI zero-config insights agent exception
**By:** Ohad Beltzer, Rusty, Saul, Linus
**What:** Support running the GitHub Copilot CLI as the insights agent with zero-config: entering just the command `copilot` (no args) makes Budget Buddy invoke `copilot --prompt <prompt> --allow-all-tools`. General mechanism: a `{prompt}` placeholder in the agent args opts into ARGV prompt delivery; stdin remains the default (and only path) for all other agents. This is a deliberate, disclosed exception to the historical stdin-only/never-argv privacy invariant. Owner (Ohad) accepted the trade-off ON THE CONDITION of clear UI disclosure (prompt/financial summary passed on the command line, visible to local processes; agent runs with full tool permissions). Approved 🟢 by Linus after disclosure was added. PR #19.
**Why:** Enables a zero-config path for the local Copilot CLI while preserving safer stdin delivery for other agents and making the privacy/security trade-off explicit to the user before use.

### 2026-07-18T20:06:36.739+03:00: Built-in AI insights agents and model selection (consolidated)
**By:** Ohad Beltzer, Rusty, Saul, Danny, Livingston, Basher, Linus
**What:** AI insights supports built-in supported agents selectable with zero config alongside custom CLI agents. Built-ins now include GitHub Copilot and Claude Code CLI. Config remains v2 (selected agent plus custom agents list, select/add/remove actions, v1 migration, and dedupe of built-in-equivalent custom agents). Copilot uses the owner-approved argv/full-permissions exception through the npm-loader Node entrypoint, may pass curated exact-match model aliases (`auto`, `gpt-5-mini`, `gpt-5`, `claude-sonnet-4.5`, `claude-opus-4.1`), and keeps `--agent budget-analyst` Copilot-only. Claude is invoked headlessly as `claude --print "{prompt}" --model <alias>` with `fullPermissions:false`, no tool or permission-bypass flags, and Claude-tier-only aliases (`auto`, `haiku`, `sonnet`, `opus`) because Claude cannot run GPT/Gemini models. Any built-in with a curated `models` array gets server-side exact-match validation before `--model`. Cross-platform CLI resolution must stay safe under `shell:false` by resolving native executables or npm Node entrypoints, never `.cmd`/`.ps1` shims.
**Why:** Gives users reliable zero-config Copilot and Claude choices while preserving custom-agent support, explicit privacy/security disclosure, exact argv allowlists, Copilot-specific budget-analyst behavior, Windows compatibility, consent/loopback boundaries, and a secret-minimized child environment that excludes `RISEUP_PAT`.

### 2026-07-18T22:15:40+03:00: Local highlights stay separate from AI insights
**By:** Saul
**What:** The Overview tab renders deterministic `/api/dashboard` cash-flow highlights in their own "Local highlights" panel before the AI insights panel, using `public/localHighlights.js` helpers and the existing currency formatter.
**Why:** First-time users should get immediate, privacy-preserving value from cached data without agent setup, and future UI work should keep local highlights visually and structurally distinct from on-demand AI insights.

### 2026-07-18T22:41:25+03:00: One-command local launcher
**By:** Basher
**What:** Budget Buddy exposes a `budget-buddy` bin whose launcher resolves the package root, installs missing runtime dependencies with `npm ci` when `package-lock.json` is present or `npm install` otherwise, and then boots the existing loopback-only server.
**Why:** A fresh clone should start with one `npx .` command and no manual install/start sequence while preserving the vanilla Node, no-build, dependency-free DevEx posture.

### 2026-07-18T22:41:25+03:00: OSS licensing and security/privacy posture
**By:** Linus
**What:** The owner selected MIT licensing with Ohad Beltzer as the 2026 copyright holder. Security and privacy docs now describe the actual local-first model: loopback-only server, loopback host/origin API checks, local cache with restrictive permissions, token sourced from the user environment, no telemetry, and consent-gated aggregate-only AI insights with the token excluded from the insights child environment.
**Pre-OSS scan:** Yellow. No tracked private environment files, hardcoded live tokens, private keys, credential-bearing connection strings, or real financial fixtures were found in tracked files. A local ignored environment file exists and must stay untracked. Scanner hits were examples/placeholders, dummy test values, sample git remotes, and generated/no-reply attribution text.
**Why:** Public release is reasonable after normal review, but the coordinator should keep the ignored local environment file out of git and treat any future cache/export/log artifacts as release blockers.

### 2026-07-18T23:22:36+03:00: Dev-only no-build live reload
**By:** Basher
**What:** Budget Buddy live reload is gated by `BUDGET_BUDDY_LIVE_RELOAD=1`, set only by `npm run dev` through `scripts/dev.js`; normal `npm start` and `npx .` remain inert. Source changes rely on `node --watch` restarts, while `public/` changes are watched in-process with `fs.watch` and refresh browsers through an SSE `reload` event.
**Why:** Keeps the no-build, no-dependency production path unchanged while improving local development feedback loops.

### 2026-07-18T23:22:36+03:00: Dev-only live reload security review
**By:** Linus
**What:** Approved with notes: live reload may ship only behind exact `BUDGET_BUDDY_LIVE_RELOAD=1`, with `/__livereload` protected by `isTrustedLocalRequest`, reload-only SSE payloads, static HTML-only injection, and unref'd watcher/timer cleanup.
**Why:** Keeps OSS default `npm start`/`npx .` free of dev-only endpoint/watch/injection while preserving local dev workflow without exposing financial data.

## Governance

- All meaningful changes require team consensus
- Document architectural decisions here
- Keep history focused on work, decisions focused on direction
