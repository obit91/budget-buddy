# Security Policy

Budget Buddy handles personal financial data, so please report suspected vulnerabilities privately.

## Reporting a Vulnerability

Use GitHub's private vulnerability reporting / Security Advisories for this repository if available. If you cannot access private reporting, contact the owner privately through GitHub: `@obit91`.

Please do not open a public issue for an unpatched vulnerability. Include:

- a short description of the issue,
- affected version or commit,
- reproduction steps,
- impact,
- any suggested fix or mitigation.

## Supported Versions

Budget Buddy is pre-1.0. Security fixes are supported on the current `main` branch and the latest `0.1.x` release line, if releases have been published.

## Security Posture

- The web server binds to `127.0.0.1` only.
- API routes require trusted loopback `Host` and `Origin` headers.
- Financial data is cached locally under the user's Budget Buddy cache directory.
- The RiseUp personal access token is read from `RISEUP_PAT`. The web setup gate can persist it to the user's environment, but the token must never be committed and is not stored in the repository or cache.
- AI insights are opt-in and consent-gated. The insights child process receives aggregate financial context only, and its environment intentionally excludes `RISEUP_PAT`.
- Budget Buddy has no telemetry.

## Secrets Hygiene

Never commit `.env` files, RiseUp tokens, shell profiles containing tokens, cache files, or exported financial data. If a secret is accidentally committed, revoke it first, then remove it from git history before making the repository public.
