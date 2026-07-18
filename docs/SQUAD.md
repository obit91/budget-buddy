# Built with Squad

Budget Buddy is built and maintained with [Squad](https://github.com/bradygaster/squad), an AI team orchestration framework. Squad runs on top of an AI coding CLI; this project uses GitHub Copilot CLI.

Squad uses a Coordinator to route work to a roster of specialist AI agents. Each agent has a persistent charter, history, and domain. The Coordinator enforces handoffs and reviewer gates, and the team logs decisions so later work has context.

The Squad CLI package is [`@bradygaster/squad-cli`](https://www.npmjs.com/package/@bradygaster/squad-cli). Install or upgrade it with:

```bash
npm install -g @bradygaster/squad-cli
```

## Repository layout

- `.squad/team.md` — team roster and coding-agent capability profile.
- `.squad/routing.md` — routing rules for who handles what.
- `.squad/decisions.md` — shared decision log.
- `.squad/agents/<name>/charter.md` — per-agent identity, scope, and working style.
- `.squad/agents/<name>/history.md` — per-agent memory from past work.
- `.squad/` templates and skills — reusable prompts, workflow skills, and other team assets.
- `.github/agents/squad.agent.md` — Coordinator instructions.
- `.github/copilot-instructions.md` — connects Copilot's coding agent to Squad conventions.

## Team roster

| Group | Name | Role |
|-------|------|------|
| Coordinator | Squad | Coordinator |
| Member | Danny | Product & Architecture Lead |
| Member | Rusty | MCP Integration Engineer |
| Member | Livingston | AI Cash-Flow Analyst |
| Member | Linus | Privacy & Security Reviewer |
| Member | Basher | QA & DevEx Engineer |
| Member | Saul | Frontend & Design Engineer |
| Built-in | Scribe | Session Logger |
| Built-in | Ralph | Work Monitor |
| Built-in | Rai | RAI Reviewer |
| Built-in | Fact Checker | Fact Checker |
| Coding agent | @copilot | Coding Agent |

## Contributor implications

- Branches use `squad/<slug>` or `squad/<issue-number>-<slug>`.
- `squad:*` issue labels are used to route work to the right team member.
- `.squad/` state in the repository is intentional and should be reviewed when it changes.

For development setup, checks, and PR expectations, see [CONTRIBUTING.md](../CONTRIBUTING.md).
