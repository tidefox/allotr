# AGENTS.md

Allotr is a personal finance ledger that runs as an Obsidian plugin. Its core
promise: **daily usable money comes only from on-budget accounts minus reserved
bills; savings are never included.**

The plugin is the only product. Its API runs in the same process as its UI:
there is no server, sign-in or network access.

## Commands

Run `corepack enable` once for pnpm. Node.js 24.

```
make test     unit, property, golden and integration tests
make lint     ESLint, Prettier, dependency direction, generated files, typecheck
make build    build the plugin
make e2e      build it and drive it in a fake Obsidian
```

- One package: `pnpm --filter @allotr/core test`. One harness script:
  `pnpm --filter @allotr/obsidian harness:phone` (after a build).
- After an API change, run `pnpm --filter @allotr/obsidian openapi:write`.
  After a migration, run `db:codegen` the same way.

## Map

| Path | What it is | Read first |
|---|---|---|
| `packages/core` | Domain, projections, policies; pure | [docs/domain.md](docs/domain.md) |
| `packages/parser` | The command grammar; pure | [docs/grammar.md](docs/grammar.md) |
| `packages/store` | Queries, imports, exports, reports; takes a `Kysely<DB>` | [docs/domain.md](docs/domain.md) |
| `packages/shared` | Zod schemas, money and currency, themes | |
| `apps/obsidian/src/api` | In-process Hono API, database setup | [docs/architecture.md](docs/architecture.md) |
| `apps/obsidian/src/ui` | React UI | [docs/ui.md](docs/ui.md) |
| `apps/obsidian/src/plugin` | Views, storage, backups, device sync | [docs/architecture.md](docs/architecture.md) |
| `apps/obsidian/harness` | Playwright scripts against the built plugin | |
| `migrations/` | Forward-only SQL | |

Dependencies point one way: `apps/obsidian → store → core → shared`, and
`apps/obsidian → parser → shared`. `src/ui` reaches `src/api` only through
HTTP-shaped requests.

[docs/PRD.md](docs/PRD.md) says what each feature must do.
[docs/adr/](docs/adr/) holds the accepted decisions. `packages/` and `src/ui`
have their own `AGENTS.md`.

## What the tools do not catch

- **The repository is public, and history is permanent.** Use made-up amounts,
  accounts and names everywhere: code, fixtures, screenshots, commits, PRs.
- **`docs/drafts/` is git-ignored and may hold the maintainer's real data.**
  Write plans and scratch notes there, but never copy from it into anything
  tracked or posted.
- **Nothing leaves the device.** No telemetry and no outbound calls
  (ADR 0011). This includes new dependencies; say in the PR why one is needed.
- **Outside input is untrusted.** Parse vault files, imports and request bodies
  with a Zod schema before using them.
- **A migration that is on `main` is never edited.** Add a new one, with a test
  that applies it to a database that already has data.
- **Time is an input.** Pass "now" and the timezone in. Instants are UTC;
  `occurred_on` is a calendar date.
- **Describe prior art as a pattern,** not as another product's name. Bundled
  palettes keep their names and credit (ADR 0017).
- **Messages to the user** say what happened and how to fix it, plainly.

## Tests

- Start a bug fix with a test that fails.
- Tests are deterministic and offline: inject the clock, timezone and seeds.
- Do not weaken or skip a property test to get a change through. If an
  invariant looks wrong, say so.
- Parser changes need golden cases in `testdata/golden/`, failures included.
- Plugin layout or lifecycle changes need a harness scenario.

## Decisions

A choice that is hard to reverse (data model, ledger rules, file formats, a
dependency with lock-in) needs an ADR. Draft it in `docs/drafts/`; the
maintainer accepts it. Then it goes into `docs/adr/` as described in its
[README](docs/adr/README.md). Replace an accepted ADR with a new one instead of
editing its decision.

## Git

- Branch from `main`, named `<type>/<short-description>`, and open a PR into
  `main`.
- Commits and PR titles follow Conventional Commits. Sign commits off with
  `git commit -s`; CI checks it.
- Update the docs that describe what you changed, in the same PR.
- Merging, releasing and repository settings are the maintainer's call.
  Versions are set by the release pull request, not by hand.

[CONTRIBUTING.md](CONTRIBUTING.md) has the details.
