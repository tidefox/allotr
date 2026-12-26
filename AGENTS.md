# AGENTS.md

Instructions for AI coding agents working in this repository. Humans should
read [CONTRIBUTING.md](CONTRIBUTING.md); the rules here are consistent with it.

## Project

Allotr is a personal finance ledger that runs as an Obsidian plugin.
Its core promise: **daily usable money comes only from on-budget accounts
minus reserved bills; savings are never included.** It is a **public
MIT-licensed repository**.

The plugin is the only product: there is no server, web app, chat gateway or
container. Accepted decisions are in `docs/adr/`; do not assume anything they do
not cover.

## Read first

| Doc | Read it when |
|---|---|
| [docs/PRD.md](docs/PRD.md) | You need to know what a feature must do and its priority |
| [docs/architecture.md](docs/architecture.md) | You add or change a component, flow, API or config |
| [docs/domain.md](docs/domain.md) | You touch money, accounts, cycles, policies or `packages/core` |
| [docs/grammar.md](docs/grammar.md) | You touch the parser or chat commands |
| [docs/ui.md](docs/ui.md) | You touch `apps/obsidian/src/ui`: design system, components, patterns, screens |
| [docs/adr/](docs/adr/) | Before any hard-to-reverse choice |

## Stack

TypeScript · pnpm workspaces + Turborepo · sql.js behind Kysely with
forward-only SQL migrations · Hono + Zod, called in-process (OpenAPI generated)
· React, built with esbuild (Vite for the CSS) · Vitest, fast-check, a
Playwright harness with a fake Obsidian · ESLint strict-type-checked +
Prettier. Node.js 24 LTS builds and tests it.

## Hard rules

These always apply. Details are in `.agent/rules/`.

1. **Everything committed is public and permanent.** No secrets, tokens,
   personal data or real financial data in code, fixtures, docs, commit
   messages, PR or issue text. Use made-up amounts, accounts and names.
   Describe prior art as patterns, not product names.
   → [.agent/rules/public-repo.md](.agent/rules/public-repo.md)
2. **Never push to `dev`, `staging` or `main`.** Branch from `dev`, open a PR.
   Feature PRs are squash-merged into `dev`; promotions use merge commits.
   → [.agent/rules/git-workflow.md](.agent/rules/git-workflow.md)
3. **Conventional Commits, signed off** (`git commit -s`) for every commit;
   Conventional Commit titles for feature PRs.
   → [.agent/rules/git-workflow.md](.agent/rules/git-workflow.md)
4. **Drafts stay out of git.** Proposals, specs, plans and scratch notes go in
   `docs/drafts/` (git-ignored). Only accepted ADRs go in `docs/adr/`.
   → [.agent/rules/design-docs.md](.agent/rules/design-docs.md)
5. **Do not read `docs/drafts/` content into public output.** Drafts may
   contain the maintainer's real data; never copy from them into tracked
   files, commits or PRs without the maintainer accepting and sanitizing it.
6. **Ledger invariants are sacred.** Integer minor units with a currency on
   every amount, append-only postings, per-currency balancing, projections as
   pure functions. AI output never commits by itself.
   → [.agent/rules/ledger.md](.agent/rules/ledger.md)
7. **Code and tests follow the house style.**
   → [.agent/rules/code-style.md](.agent/rules/code-style.md) ·
   [.agent/rules/testing.md](.agent/rules/testing.md)
8. **The web UI follows the terminal design system.** Theme roles only,
   in-app menus instead of native pickers, no money maths in the browser
   beyond display ratios and input aids (ADR 0030).
   → [.agent/rules/ui.md](.agent/rules/ui.md) · [docs/ui.md](docs/ui.md)

## Layout

```
AGENTS.md              this file — entry point for agents
.agent/rules/          detailed rules, one topic per file
docs/                  PRD, architecture, domain, grammar
docs/adr/              accepted Architecture Decision Records (public)
docs/drafts/           proposals, specs, plans, scratch (git-ignored)
packages/core          domain, policies, invariants — pure, no I/O
packages/shared        Zod schemas, money and currency utilities
packages/store         ledger persistence: Kysely queries, imports, exports, reports
apps/obsidian          the plugin
  src/plugin           Obsidian integration: views, storage, backups, sync
  src/api              the in-process API and database setup
  src/ui               the React UI
  harness              drives the built plugin in a fake Obsidian
migrations/            forward-only SQL
testdata/              golden/, eval/, synthetic/ (private/ is git-ignored)
scripts/               repository tooling, e.g. the dependency-direction check
.github/               issue forms, PR template, workflows, CODEOWNERS, dependabot
.gitmessage            commit message template
```

Dependency direction: `apps/obsidian → store → core → shared`. Never give
`core` I/O, and keep `store` free of Node-only APIs (it takes a `Kysely<DB>`).
`src/ui` reaches `src/api` only through HTTP-shaped requests.

## Commands

Run `corepack enable` once for pnpm.

```
make test     unit, property, golden and integration tests
make lint     ESLint, Prettier check, dependency direction, typecheck
make build    build the plugin
make e2e      build and drive it in a fake Obsidian
```

## Before you finish a task

- Diff contains no secrets, real data or product names used as comparisons
  (see the public-repo checklist).
- Work is on a feature branch, not `dev`/`staging`/`main`.
- Commits follow Conventional Commits and are signed off.
- Tests cover the change; invariant and property tests are not skipped.
- Docs (`docs/*.md`, OpenAPI) match the behaviour you changed.
- PR description follows `.github/PULL_REQUEST_TEMPLATE.md` and links an issue.
- If you made a hard-to-reverse decision, it is proposed as an ADR draft in
  `docs/drafts/` for the maintainer to accept — not committed as accepted.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
