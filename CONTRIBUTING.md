# Contributing to allotr

Thanks for your interest! allotr is a public project — please keep everything
you submit (code, test data, screenshots, issue text) free of secrets and real
financial or personal data. Use made-up amounts and accounts.

## Workflow

`main` is the default branch and the only long-lived one (ADR 0042).

- Branch from `main`, named `<type>/<short-description>`, e.g. `feat/thai-numerals`.
  Keep branches short-lived (a couple of days).
- **Every PR links an issue.** Open or find one first for anything non-trivial.
- PRs are squash-merged, so the **PR title becomes the commit on `main`** and
  must follow Conventional Commits (below).
- `main` is protected: changes only through PRs with passing checks, no force
  pushes, no deletion.
- **Releases** are tags on `main`, named exactly like the plugin's manifest
  version: `0.2.0`, or `0.2.0-beta.1` for a pre-release. A fix to a released
  version is a normal PR followed by a new release.
- **Hard-to-reverse decisions need an ADR** in `docs/adr/` — data model, ledger
  rules, API contract, storage/export formats, dependencies with lock-in.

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

Before the first `make e2e`, install the browser with
`pnpm --filter @allotr/obsidian exec playwright install --with-deps chromium`.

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

Scopes: `core`, `shared`, `store`, `obsidian`, `api`, `web`,
`deps`, `adr`.

Use the repo's commit template:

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

A CI check fails PRs that contain unsigned commits. To fix them:

```sh
git commit --amend -s --no-edit              # last commit only
git rebase --signoff main                    # every commit on the branch
git push --force-with-lease
```

Keep the `Signed-off-by` lines when a PR is squash-merged.

## Definition of Done

A PR is ready when:

- tests are added or updated, and ledger invariant tests are not skipped;
- docs (README, `docs/`, OpenAPI) reflect the change;
- DB migrations are forward-only and documented;
- CI is green;
- every commit is signed off (DCO);
- no secrets or real data are included anywhere.

## Adding a community theme

A community theme is one JSON file in `packages/shared/src/theme/community/`,
in the same format the web app imports and downloads
(`{ "format": "allotr-theme", "version": 1, "name", "scheme", "tokens" }`).
Design it in the theme editor (Settings › Appearance › Create theme), use
Download, then:

- name the file after the theme id (`my-theme.json`) and register it in
  `SHIPPED_THEMES` in `themes.ts`;
- give it an original name, not the name of another project's theme;
- run `pnpm --filter @allotr/shared test`: every shipped theme must pass
  the contrast validator.

## Reporting bugs and parse errors

Use the issue templates. For parsing problems, include the exact input text
and the expected result — these become regression test cases.

## Security

Do not open public issues for vulnerabilities. See [SECURITY.md](SECURITY.md).
