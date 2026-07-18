# Changelog

All notable changes to Budget Buddy are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- CI now runs a **Policy checks** job (`npm run policies`) enforcing syntax-check
  completeness, a vanilla/loopback-only frontend (no external CDN assets), and
  `.env` secret hygiene, plus a **PR policy** workflow enforcing `squad/<slug>`
  branch names and Conventional Commit PR titles.
- Bulk reset for cash-flow exclusions ("In Cash Flow" state): reset all
  exclusions from the Transactions tab, and reset all categories, all
  merchants, or everything from the Breakdown tab, backed by a new
  `POST /api/exclusions/reset` endpoint.
- `CODE_OF_CONDUCT.md` (Contributor Covenant 2.1).
- `CHANGELOG.md` following the Keep a Changelog format.
- `.github/CODEOWNERS` for automatic review routing.
- `.github/dependabot.yml` for weekly npm and GitHub Actions dependency updates.
- Status, license, and Node version badges in `README.md`.

## [0.1.0] - Initial

### Added

- Local, loopback-only cash-flow dashboard served on `http://127.0.0.1:3333`.
- RiseUp MCP sync for budgets and transactions with a persistent local cache.
- Dashboard tabs for overview, trends, charts, category and merchant
  breakdowns, transaction filtering, exclusions, and cache controls.
- Deterministic, local cash-flow highlights that require no AI setup.
- Opt-in, consent-gated AI insights via a locally installed CLI agent, using
  aggregate-only context that excludes `RISEUP_PAT` and raw transactions.
- In-app RiseUp PAT setup gate that verifies and persists the token to the
  user environment.

[Unreleased]: https://github.com/obit91/budget-buddy/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/obit91/budget-buddy/releases/tag/v0.1.0
