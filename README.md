# Budget Buddy

[![CI](https://github.com/obit91/budget-buddy/actions/workflows/ci.yml/badge.svg)](https://github.com/obit91/budget-buddy/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)

Budget Buddy is a local, privacy-focused cash-flow dashboard for RiseUp users. It runs only on your machine, talks to the RiseUp MCP server with your RiseUp Personal Access Token, caches cash-flow data locally, and shows a dashboard with deterministic highlights plus optional AI-assisted insights.

## Key features

- Local-only web app served on loopback (`http://127.0.0.1:3333` by default).
- RiseUp MCP sync for budgets and transactions, with a persistent local cache under `~/.budget-buddy/cache`.
- Dashboard tabs for overview, trends, charts, category and merchant breakdowns, transaction filtering, exclusions, and cache controls.
- Toggle any transaction, category, or merchant in or out of cash flow ("In Cash Flow" switches), and bulk-reset those exclusions — reset all from the Transactions tab, or reset all categories/merchants/everything from the Breakdown tab.
- **Cash-flow highlights** computed locally from cached data. No AI setup required.
- **AI insights** generated only on demand with explicit consent, using a locally installed CLI agent such as GitHub Copilot CLI, Claude CLI, or a custom command.
- Vanilla frontend: static HTML/CSS/JS, no frontend build step, and no runtime frontend dependencies.

## Requirements

- Node.js 18 or newer.
- A RiseUp account.
- A RiseUp Personal Access Token (PAT) with budget read access.
- Optional for AI insights: GitHub Copilot CLI, Claude CLI, or another non-interactive CLI agent installed locally.

## Quick start

After cloning, run this from the repository root:

```bash
npx .
```

The launcher installs missing dependencies automatically, then starts Budget Buddy at the printed loopback URL, normally:

```text
http://127.0.0.1:3333
```

`npx .` runs in the foreground; press `Ctrl+C` to stop it. To run Budget Buddy in the background and get your prompt back, use the lifecycle commands:

```bash
npx . start      # start the server in the background
npx . status     # show whether the background server is running
npx . stop       # stop the background server
npx . restart    # restart the background server (alias: npx . reload)
npx . dev        # run in the foreground with hot reload + live reload
npx . help       # list all commands
```

`start` and `restart` install missing dependencies automatically, run the server detached on the loopback URL, and record the process id and port under `.runtime/` (git-ignored) so `stop`, `restart`, and `status` can find it. Set `PORT` before `start` to use a non-default port.

On first run, the app checks `RISEUP_PAT`. If it is missing or invalid, the in-app setup gate explains how to create a RiseUp PAT, verifies the token, applies it to the running server, and saves it as your user `RISEUP_PAT` environment variable when possible.

For development, these commands also work once dependencies are installed:

```bash
npm start      # run the local server
npm run dev    # run the local server with dev-only live reload
```

`npm run dev` (equivalent to `npx . dev`) auto-refreshes the browser on `src/` or `public/` changes. It sets `BUDGET_BUDDY_LIVE_RELOAD=1`, which mounts a loopback-only SSE endpoint, watches `public/`, and injects a tiny client script; `src/` changes restart the server via Node `--watch` and reload on reconnect. This is full-page live reload, not HMR, and `npm start`/`npx .`/`npx . start` do not enable the endpoint, watcher, or script.

## Configuration

### RiseUp PAT

`RISEUP_PAT` is the single source of truth for RiseUp access. The app never commits it, returns it to the browser, or stores a separate shadow copy in the repository.

To get a PAT:

1. Open the RiseUp developer tokens page: <https://input.riseup.co.il/web/developer/tokens>.
2. Follow the RiseUp flow to create a Personal Access Token with budget read access.
3. Either paste it into the in-app setup gate, or set `RISEUP_PAT` before starting Budget Buddy.

Examples:

```powershell
# Current PowerShell session only
$env:RISEUP_PAT = '<your-riseup-pat>'

# Persist for future Windows sessions
[Environment]::SetEnvironmentVariable('RISEUP_PAT', '<your-riseup-pat>', 'User')
```

```bash
# Current POSIX shell session only
export RISEUP_PAT='<your-riseup-pat>'
```

Other useful settings:

- `PORT` changes the loopback port from `3333`.
- `BUDGET_BUDDY_CACHE_DIR` changes the local cache directory from `~/.budget-buddy/cache`.

### Optional AI insights agent

AI insights are optional. Configure them in the app by selecting a built-in agent or adding a custom CLI command.

Built-in agents:

- GitHub Copilot CLI (`copilot`), if installed.
- Claude CLI (`claude`), if installed.

Custom agents can also be supplied with environment overrides:

- `BUDGET_BUDDY_INSIGHTS_CMD` — command to run.
- `BUDGET_BUDDY_INSIGHTS_ARGS` — JSON array of string arguments.

## How insights work

Budget Buddy has two separate insight surfaces:

1. **Cash-flow highlights** are deterministic and local. They are computed from the dashboard cache and exclusions, then rendered immediately in the Overview tab. They cover patterns such as top spending categories, repeated merchants, trend changes, fixed-vs-variable mix, and envelope overruns.
2. **AI insights** are blank until you select an agent, consent, and click generate. Pick an **analysis period** — Short term (3 months, the default), Mid term (6 months), or Long term (12 months) — and the server builds an aggregate-only summary for that window and passes it to the configured CLI agent. The summary includes totals, top categories and merchants, monthly income/expense figures, and over-budget envelopes. It does not include raw transactions, account numbers, or credentials. `RISEUP_PAT` is excluded from the child process environment.

AI output is a review aid, not financial advice, and depends on the agent you choose.

## Privacy and security summary

- The server binds to `127.0.0.1` and API requests are restricted to loopback hosts/origins.
- RiseUp data is cached locally under `~/.budget-buddy/cache` by default.
- Budget Buddy does not include usage reporting or a hosted backend.
- The frontend uses local static assets only.
- Keep `RISEUP_PAT`, raw transactions, and exported RiseUp responses out of issues, PRs, logs, and committed files.

For vulnerability reporting and supported security expectations, see [SECURITY.md](SECURITY.md).

## Validate changes

```bash
npm run check
npm test
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, code style expectations, PR conventions, and issue-reporting guidance. By participating, you agree to uphold our [Code of Conduct](CODE_OF_CONDUCT.md). Notable changes are tracked in the [changelog](CHANGELOG.md).

## Built with Squad

Budget Buddy is developed and maintained with [Squad](docs/SQUAD.md), an AI team framework that runs on top of GitHub Copilot CLI in this repository. Squad routes work through a coordinator and specialist agents, with shared team state under `.squad/`. See [docs/SQUAD.md](docs/SQUAD.md) for the team roster and contributor implications.

## License

Budget Buddy is released under the [MIT License](LICENSE).
