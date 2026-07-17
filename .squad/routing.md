# Work Routing

How to decide who handles what.

## Routing Table

| Work Type | Route To | Examples |
|-----------|----------|----------|
| Product direction, architecture, scope | Danny | Define MVP, decide local-vs-cloud boundaries, evaluate architecture trade-offs |
| Frontend, UI, visual design | Saul | Dashboard look and feel, layout, component styling, filters/tables/modals, accessibility |
| RiseUp MCP integration, backend flows | Rusty | Connect to the RiseUp MCP server, model tool calls, handle cash-flow data retrieval |
| AI financial insight design | Livingston | Month-over-month cash-flow analysis, prompt strategy, insight summaries, categorization logic |
| Privacy, security, OSS risk | Linus | Financial-data handling, consent flows, secrets, auth, threat modeling, license/readiness review |
| Testing, developer experience | Basher | Test strategy, fixtures, setup scripts, reliability checks, CI readiness |
| Code review | Danny | Review architecture, contracts, and quality before merge |
| Security review | Linus | Review any change that touches financial data, authentication, secrets, or user consent |
| Testing | Basher | Write tests, find edge cases, verify fixes |
| Scope & priorities | Danny | What to build next, trade-offs, decisions |
| Session logging | Scribe | Automatic — never needs routing |
| Work monitoring | Ralph | Backlog scanning, idle-watch, continuing queued work |
| RAI review | Rai | Content safety, bias checks, credential detection, ethical review |
| Claim verification, devil's advocate | Fact Checker | Verify package/API claims, challenge plans before major decisions |

## Issue Routing

| Label | Action | Who |
|-------|--------|-----|
| `squad` | Triage: analyze issue, assign `squad:{member}` label | Lead |
| `squad:{name}` | Pick up issue and complete the work | Named member |

### How Issue Assignment Works

1. When a GitHub issue gets the `squad` label, the **Lead** triages it — analyzing content, assigning the right `squad:{member}` label, and commenting with triage notes.
2. When a `squad:{member}` label is applied, that member picks up the issue in their next session.
3. Members can reassign by removing their label and adding another member's label.
4. The `squad` label is the "inbox" — untriaged issues waiting for Lead review.

## Rules

1. **Eager by default** — spawn all agents who could usefully start work, including anticipatory downstream work.
2. **Scribe always runs** after substantial work, always as `mode: "background"`. Never blocks.
3. **Quick facts → coordinator answers directly.** Don't spawn an agent for "what port does the server run on?"
4. **When two agents could handle it**, pick the one whose domain is the primary concern.
5. **"Team, ..." → fan-out.** Spawn all relevant agents in parallel as `mode: "background"`.
6. **Anticipate downstream work.** If a feature is being built, spawn the tester to write test cases from requirements simultaneously.
7. **Issue-labeled work** — when a `squad:{member}` label is applied to an issue, route to that member. The Lead handles all `squad` (base label) triage.
