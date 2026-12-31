# Contributing to allotr

Thanks for your interest! The repository is public and its history is
permanent, so please use made-up amounts, accounts and names in everything you
submit: code, test data, screenshots and issue text.

## Workflow

`main` is the default branch and the only long-lived one (ADR 0042).

1. For anything bigger than a small fix, open an issue first, so we can agree
   on the approach.
2. Branch from `main`, named `<type>/<short-description>`, such as
   `feat/thai-numerals`. Keep it to one change.
3. Open a PR into `main`. Its title becomes the commit on `main`, so write it as
   a Conventional Commit (below).
4. The PR is squash-merged once the checks pass and review threads are resolved.

A choice that is hard to reverse (data model, ledger rules, file formats, a
dependency with lock-in) needs an [ADR](docs/adr/README.md). Raise it in an
issue before you build on it.

You may use AI tools. You are responsible for what you submit: read it, test it
and be ready to explain it. Coding agents should read [AGENTS.md](AGENTS.md).

## Development setup

You need Node.js 24 (see `.nvmrc`), pnpm through Corepack, GNU Make and git.

```sh
corepack enable          # provides the pnpm version pinned in package.json
make test                # installs dependencies on first run, then tests
make lint                # ESLint, Prettier, dependency direction, typecheck
make build               # build the Obsidian plugin
make e2e                 # build and drive it in a fake Obsidian
make format              # apply Prettier
```

If `corepack enable` cannot write to a system directory, use
`corepack enable --install-directory ~/.local/bin pnpm`.

The workspace is a pnpm monorepo run by Turborepo. Dependencies point one way:
`apps/obsidian → packages/store → packages/core → packages/shared` (and
`apps/obsidian → packages/parser → packages/shared`), and
`packages/*` never do I/O; `make lint` checks both.

Before the first `make e2e`, install the browsers with
`pnpm --filter @allotr/obsidian exec playwright install --with-deps chromium webkit`.

CI runs `make lint`, `make test`, the plugin harness and a gitleaks secret scan
as parallel jobs on every pull request, including stacked PRs that target
another feature branch. `make lint` and the harness run their own parts side by
side; run one alone with, for example, `pnpm run lint:eslint` or
`pnpm --filter @allotr/obsidian harness:backup`. A PR can merge only when all of
them pass: `Lint and test` is the required check for the first three.

## Releases (maintainer)

`.github/workflows/release.yml` builds the plugin, signs a build attestation
and attaches `main.js` and `manifest.json` to a GitHub release.

- **Release:** release-please keeps a pull request open with the next version
  and changelog, worked out from the commits on `main`. Approve its workflow
  runs so the required checks report, then merge it to publish. Do not change
  the version in `apps/obsidian/package.json` by hand.
- **Pre-release:** run the Release workflow on `main` with a version such as
  `0.2.0-beta.1`. It publishes the current commit and changes no files.
- **Any other build** carries its commit, such as `0.1.0-dev+1a2b3c4`, with
  `.dirty` added when it has uncommitted changes. Diagnostics shows it.

## Commit messages — Conventional Commits

```
<type>(<scope>): <subject>

<body: what and why>

Closes #123
BREAKING CHANGE: <what breaks and how to migrate>
```

| Type | Use for | Version bump |
|---|---|---|
| `feat` | New capability | minor |
| `fix` | Bug fix | patch |
| `perf`, `refactor` | Faster / restructured, no behavior change | patch / none |
| `docs`, `test`, `build`, `ci`, `chore` | Everything else | none |
| `!` or `BREAKING CHANGE:` | Incompatible change | major (minor before 1.0) |

Scopes: `core`, `parser`, `shared`, `store`, `api`, `ui`, `obsidian`, `deps`,
`adr`.

To use the repository's commit template:

```sh
git config commit.template .gitmessage
```

## Sign-off (DCO)

Every commit in a pull request must be signed off under the
[Developer Certificate of Origin](https://developercertificate.org/)
(ADR 0012). Signing off certifies that you wrote the change or otherwise have
the right to submit it under the project's MIT license. It does not transfer
any rights.

Add the sign-off with `-s`:

```sh
git commit -s -m "fix(core): round half to even"
```

This appends a trailer that must match the commit author:

```
Signed-off-by: Your Name <you@example.com>
```

A CI check fails PRs with unsigned commits. To fix them:

```sh
git commit --amend -s --no-edit              # last commit only
git rebase --signoff main                    # every commit on the branch
git push --force-with-lease
```

GitHub keeps the `Signed-off-by` lines in the squash commit.

## What a PR needs

- Tests for the change. A bug fix starts with a test that fails. The ledger's
  invariant tests are never skipped or weakened.
- The docs that describe what you changed, updated in the same PR.
- For a schema change, a new forward-only migration.
- For a new dependency, why it is needed and its licence. Nothing may add
  telemetry or network calls.
- For a UI change, screenshots at phone and desktop sizes.

## Adding a community theme

Design it in the theme editor (settings › app › `editor`), save it and
download it. A theme lives in `packages/shared/src/theme/families/`, one JSON
file per family holding a list of its flavours, light ones first:

- put the downloaded file in that list and give each flavour the same
  `family`, an id such as `my-theme`;
- register the family in `families/index.ts` and its name in `FAMILY_NAMES` in
  `palette-themes.ts`;
- give it an original name. A palette from another project needs a licence that
  allows it, a `credit`, and an entry in
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
  ([ADR 0017](docs/adr/0017-third-party-palettes.md));
- run `pnpm --filter @allotr/shared exec vitest run -u` and look at the snapshot
  it adds: every shipped theme must pass the contrast check.

## Reporting bugs and parse errors

Use the issue forms. For a parsing problem, give the exact text you typed and
the result you expected; these become test cases.

## Security

Do not open public issues for vulnerabilities. See [SECURITY.md](SECURITY.md).
