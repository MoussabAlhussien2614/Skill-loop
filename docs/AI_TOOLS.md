# AI tools used during development

AI tools assisted with implementation, planning and verification. The developer controls the repository changes. The workflow below uses human review, automated checks and API contract audits.

## Tools

| Tool | Used for | Role in the process |
|---|---|---|
| **Claude Code** (Anthropic's coding agent, in the terminal) | Backend code, tests, gap reports, documentation | Wrote and changed code inside the repository, following the project rules. Ran lint, build and tests locally before a change was proposed. |
| **Claude** (chat) | Planning and review | Discussing the design before coding, breaking SRS requirements into tasks, and a second-opinion review of plans and changes. |
| **Codex** (OpenAI coding agent) | RBAC implementation and submission review | Added the global permission checks and endpoint matrix, reviewed documentation against the application, and verified the follow-up fixes locally. |

## How Claude Code was used

**Implementation.** Each feature was one branch and one pull request:

- auth tables
- categories and pricing
- services
- bookings
- disputes
- reviews
- matching
- wallet and points
- payment simulation
- verification
- the admin modules
- profile

Claude Code wrote the module, controller, service, Zod schemas, entities, migration and tests. The developer reviewed the diff, asked for corrections and committed.

**Tests.** For every behaviour change, Claude Code added focused tests:

- unit tests for schemas and pure rules
- e2e tests against a real PostgreSQL for the business flows, including concurrency tests that send the same request several times at once

See the recorded test run in [Testing](testing/README.md).

**Gap reports.** For each feature, Claude Code compared the code with the SRS and the OpenAPI contract. It wrote a gap report listing what was missing, different or extra. The fixes became the next tasks.

**Documentation.** The documents in `docs/` were drafted from the actual code and checked against it:

- `README.md`
- the CI/CD notes
- the files in this folder

In particular:

- the ERD (`database/erd.svg`) was generated from the schema of a freshly migrated database
- the [RBAC matrix](../RBAC.md) maps HTTP methods and paths to the permissions declared in the controllers
- `swagger.json` was regenerated and compared route by route with the controllers

## Project setup that guides the AI

These files are in the repository, so every AI session works to the same standards:

| File | Purpose |
|---|---|
| [`CLAUDE.md`](../CLAUDE.md) | Project context for Claude Code: modular monolith (no microservices or broker), stack (ESM, TypeORM, Zod, Vitest), packages that are **not** installed and need approval first |
| [`AGENTS.md`](../AGENTS.md) | Rules for any coding agent: NestJS 12 specifics, first-party packages to prefer, ESM rules (`.js` imports, `import.meta.dirname`), Vitest instead of Jest, how to test |
| [`.claude/skills/nestjs-universe/`](../.claude/skills/nestjs-universe/SKILL.md) | Engineering standards: modules and DI, validation, auth and ownership, transactions and migrations, N+1, pagination, testing, CI |
| `.claude/skills/nestjs*/` and `.agents/skills/nestjs*/` | The official NestJS agent skills (`@nestjs/skills` 0.1.4, installed with `npx @nestjs/skills add --agent all`): `nestjs`, `nestjs-auth`, `nestjs-data`, `nestjs-feature`, `nestjs-production`, `nestjs-testing`. They give the NestJS 12 API details and the common mistakes to avoid. `.agents/` holds the same skills for other agents. |

## How AI output was controlled

1. **Human review of every diff.** The developer read each change before committing and rejected or corrected what was wrong.
2. **Tests as the gate.** Lint, build, unit and e2e tests ran locally. Then they ran again in CI (job `check`), which is required by the `main` and `dev` rulesets, so a red change can't merge.
3. **Contract audit.** The routes in the code were compared with the OpenAPI contract (`swagger.json`) and with the SRS requirement IDs. Every implemented route is in the contract. The one contract operation without code (`POST /auth/google`) is marked "not implemented" instead of hidden.
4. **Scope.** The [roles and permissions design](roles-permissions.md) describes the implemented RBAC model. [Performance](PERFORMANCE.md) documents the implemented optimizations and work still pending.
5. **Secrets stay out of the repository.** `.env` files are git-ignored, and CI uses fake, CI-only values with no repository secrets.
