# Squad Team

> budget-buddy

## Coordinator

| Name | Role | Notes |
|------|------|-------|
| Squad | Coordinator | Routes work, enforces handoffs and reviewer gates. |

## Members

| Name | Role | Charter | Status |
|------|------|---------|--------|
| Danny | Product & Architecture Lead | .squad/agents/danny/charter.md | 🏗️ Lead |
| Rusty | MCP Integration Engineer | .squad/agents/rusty/charter.md | 🔧 Backend |
| Livingston | AI Cash-Flow Analyst | .squad/agents/livingston/charter.md | 📊 Data/AI |
| Linus | Privacy & Security Reviewer | .squad/agents/linus/charter.md | 🔒 Security |
| Basher | QA & DevEx Engineer | .squad/agents/basher/charter.md | 🧪 Quality |
| Saul | Frontend & Design Engineer | .squad/agents/saul/charter.md | ⚛️ Frontend |
| Scribe | Session Logger | .squad/agents/scribe/charter.md | 📋 Scribe |
| Ralph | Work Monitor | .squad/agents/ralph/charter.md | 🔄 Monitor |
| Rai | RAI Reviewer | .squad/agents/Rai/charter.md | 🛡️ RAI |
| Fact Checker | Fact Checker | .squad/agents/fact-checker/charter.md | 🔍 Verifier |


## Coding Agent

<!-- copilot-auto-assign: false -->

| Name | Role | Charter | Status |
|------|------|---------|--------|
| @copilot | Coding Agent | — | 🤖 Coding Agent |

### Capabilities

**🟢 Good fit — auto-route when enabled:**
- Bug fixes with clear reproduction steps
- Test coverage (adding missing tests, fixing flaky tests)
- Lint/format fixes and code style cleanup
- Dependency updates and version bumps
- Small isolated features with clear specs
- Boilerplate/scaffolding generation
- Documentation fixes and README updates

**🟡 Needs review — route to @copilot but flag for squad member PR review:**
- Medium features with clear specs and acceptance criteria
- Refactoring with existing test coverage
- API endpoint additions following established patterns
- Migration scripts with well-defined schemas

**🔴 Not suitable — route to squad member instead:**
- Architecture decisions and system design
- Multi-system integration requiring coordination
- Ambiguous requirements needing clarification
- Security-critical changes (auth, encryption, access control)
- Performance-critical paths requiring benchmarking
- Changes requiring cross-team discussion

## Project Context

- **Project:** budget-buddy
- **Owner:** Ohad Beltzer
- **Purpose:** Open-source AI assistant that uses the RiseUp MCP server to access a user's RiseUp cash-flow data, analyze past months, and surface useful financial insights.
- **Primary integration:** RiseUp MCP server (https://github.com/riseup-oss/mcp)
- **Created:** 2026-07-17
