# 0042. One trunk: `main`, with releases as tags

- Status: Accepted
- Date: 2026-12-30
- Supersedes: [0002](0002-branching-and-promotion.md) (branching and promotion)
- Supersedes in part: [0009](0009-release-on-staging.md) (release-please on `staging`; tags named `vX.Y.Z`)

## Context

ADR 0002 set up `dev → staging → main` so that changes ran in a staging
deployment before release. ADR 0040 removed the server, so there is nothing
to deploy to staging.

In practice every change landed on `dev` and nothing was promoted. `main` and
`staging` stayed at the first commit, so `main` showed visitors an empty
project. ADR 0002 asked to revisit the model if it slowed a single maintainer.

## Decision

- **`main` is the only long-lived branch.** It is the default branch and is
  protected: pull requests only, no force push, no deletion, and the checks
  `Lint and test`, `Secret scan` and `Check sign-off` must pass.
- **Every change is a short-lived branch from `main`,** squash-merged back.
  Fixes to released code take the same path; there is no hotfix flow.
- **A release is a tag on a commit of `main`.** Versions and the changelog
  still come from Conventional Commits through release-please, which runs on
  `main`. Merging its release PR is the human gate.
- **The tag is the manifest version, without a `v`** (`0.2.0`), because
  Obsidian installs from the release whose tag matches the manifest.
- **A pre-release replaces `staging`.** To try a build on real devices, publish
  a GitHub pre-release such as `0.2.0-beta.1` from a commit of `main`.
- **A release branch is cut only when an old version needs a patch** that
  `main` cannot provide. It starts from that version's tag.

## Consequences

- No promotion PRs, no merging back, and no long-lived branches to diverge.
- `main` is no longer "released code only". Its checks have to keep it
  releasable, and unfinished work must be small or stay out of reach of users.
- Users get released builds from tags, never from the tip of `main`.
- Obsidian's plugin directory reads the manifest on the default branch and
  accepts only `x.y.z`. Once the plugin is listed, a pre-release version goes
  in the published build only, not in the manifest on `main`.
- The release workflow does not exist yet and is built to this decision.
- Moving over takes one last merge-commit PR from `dev` to `main`. After it,
  `main` becomes the default branch, takes over the rules of `dev`, and `dev`
  and `staging` are deleted.
