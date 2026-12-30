# Rule: git workflow

Accepted in [ADR 0042](../../docs/adr/0042-trunk-based-main.md).

## Branches

```
<type>/<desc>  ──squash──►  main  ──tag X.Y.Z──►  release
```

- `main` is the default branch and the only long-lived one. A GitHub ruleset
  protects it: PR required, squash merge only, no force push, no deletion, no
  bypass. **Never push to it directly** — it will be rejected.
- Start work with `git switch main && git pull && git switch -c <type>/<desc>`,
  e.g. `feat/thai-numerals`, `fix/cycle-rollover`, `docs/grammar`.
- Keep branches short-lived and focused on one change. Keep `main` releasable.
- A fix to released code is a normal PR into `main`, followed by a release.
- Releases are tags on `main` that equal the plugin's manifest version, with no
  `v`: `0.2.0`, or `0.2.0-beta.1` for a pre-release.
- Do not merge PRs, tag, release, or change repository settings unless the
  maintainer asks.

## Commit messages — Conventional Commits

```
<type>(<scope>): <subject>

<body: what and why, wrapped at 72>

Closes #123
BREAKING CHANGE: <what breaks and how to migrate>
```

- Subject: imperative, lower case, no trailing period, ≤ 72 characters.
- Types: `feat` `fix` `perf` `refactor` `docs` `test` `build` `ci` `chore` `revert`.
- Scopes: `core` `shared` `store` `obsidian` `api` `web` `deps` `adr`.
- Breaking change: `!` after type/scope and a `BREAKING CHANGE:` footer.
- Template: `.gitmessage`.
- **Sign off every commit** with `git commit -s` (DCO,
  [ADR 0012](../../docs/adr/0012-contribution-signoff.md)). The trailer must
  match the commit author. Keep sign-offs in squash-merge messages.

## Pull requests

- Target `main`, or the branch below when stacked.
- Title is a valid Conventional Commit — it becomes the squash commit on `main`.
- Fill in `.github/PULL_REQUEST_TEMPLATE.md`, including the Definition of Done,
  and link an issue with `Closes #N`.
