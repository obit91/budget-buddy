# Contributing to Budget Buddy

Thanks for helping improve Budget Buddy. Keep changes small, local-first, and honest about financial-data boundaries.

## Code of Conduct

This project is governed by our [Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold it. Please report unacceptable behavior as described there.

## Development setup

1. Install Node.js 18 or newer.
2. Clone the repository and enter it:

   ```bash
   git clone <repo-url>
   cd budget-buddy
   ```

3. Start the app from the repository root:

   ```bash
   npx .
   ```

   The launcher installs missing dependencies, then serves the app on the printed loopback URL, usually `http://127.0.0.1:3333`.

For day-to-day development after dependencies are installed:

```bash
npm start
npm run dev
```

The launcher also exposes background lifecycle commands so you can run the server without holding a terminal open:

```bash
npx . start      # start the server in the background
npx . stop       # stop the background server
npx . restart    # restart it (alias: npx . reload)
npx . status     # report whether it is running
npx . dev        # foreground hot reload + live reload (same as npm run dev)
```

Background runs record their pid and port under `.runtime/` (git-ignored). Bare `npx .` and `npx . dev` stay in the foreground.

Use `npm run dev` (or `npx . dev`) for dev-only live reload: browser pages full-refresh automatically after `src/` or `public/` changes. `npm start` and `npx .` do not enable the live-reload endpoint, watcher, or injected script.

A RiseUp PAT is required for real sync. Set `RISEUP_PAT` in your environment or paste it into the in-app setup gate. Never commit real tokens, raw transactions, or exported RiseUp responses.

## Checks and tests

Run all three before opening a PR:

```bash
npm run check && npm test && npm run policies
```

`npm run check` syntax-checks the Node and browser JavaScript files. `npm test` runs the `node:test` suite. `npm run policies` enforces the repository conventions below (syntax-check completeness, vanilla frontend, and `.env` secret hygiene). All three run in CI on every pull request.

## Branch and PR conventions

- Create a dedicated branch before editing files.
- Use `squad/<slug>` for branch names, or `squad/<issue-number>-<slug>` when the work is issue-backed.
- Open PRs against `main`.
- Use a [Conventional Commits](https://www.conventionalcommits.org/) PR title (e.g. `feat: add reset button`, `ci: enforce policies`).
- Keep PRs focused, describe user-visible behavior, and link the related issue when one exists.
- Do not include personal financial data, RiseUp tokens, or raw MCP responses in PR descriptions, screenshots, logs, or fixtures.

Branch names and PR titles are enforced automatically by the **PR policy** workflow (`.github/workflows/pr-policy.yml`).

## Code style and architecture expectations

- Preserve the local-only loopback app model. Do not expose APIs beyond trusted loopback hosts/origins.
- Keep the frontend vanilla: no runtime frontend dependencies, no frontend build step, and no external CDN or hosted assets.
- Use the existing system font stack and design tokens in `public/styles.css` rather than introducing new font or theme dependencies.
- Keep financial data boundaries explicit: deterministic highlights stay local; AI insights require consent and aggregate-only context.
- Do not pass `RISEUP_PAT` or other secrets to AI-insights child processes, logs, browser responses, tests, or docs.
- Prefer small pure helpers with `node:test` coverage for dashboard, filtering, chart, insight, and parsing logic.
- If you add a JavaScript entry file that should be syntax-checked, update the existing `npm run check` script in the same PR.

## Reporting issues

Use GitHub Issues for bugs, usability problems, and feature requests. Include:

- What you expected to happen.
- What actually happened.
- OS, Node version, and command used (`npx .`, `npm start`, or dev-only live-reload `npm run dev`).
- Sanitized error messages or screenshots when useful.

Do not include RiseUp PATs, raw transaction rows, account identifiers, or other personal financial details. For security-sensitive reports, follow [SECURITY.md](SECURITY.md).
