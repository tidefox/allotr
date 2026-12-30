# Security Policy

## Supported versions

| Version | Security fixes |
|---|---|
| Before 1.0 | `main` only |
| 1.0 and later | **Latest minor release only.** Upgrade to receive fixes |

## Reporting a vulnerability

Please **do not** open a public issue. Report privately through
[GitHub private vulnerability reporting](https://github.com/fnnyx/allotr/security/advisories/new).

Include what you found, how to reproduce it, and the impact you expect.
You should get an acknowledgement within 7 days. Once a fix is released, it is
announced in a GitHub Security Advisory and the release notes, with credit to
you unless you prefer otherwise.

## Threat model summary

Allotr is an Obsidian plugin that keeps personal financial data on the user's
devices and in their vault. It has no server, sign-in or network access.

| Area | Threat | Controls |
|---|---|---|
| Vault files | A malformed or hostile export arrives through sync or import | Validated as a whole against a schema before anything changes; unknown fields refused; size limits |
| Sync | Lost or half-written files, two devices overwriting each other | One writer per folder, verified writes, ancestry checks, a safety copy before any replacement |
| Rendering | Script injection from names, notes or theme files | React escapes text; no HTML is built from user data; theme files are parsed, not executed |
| Exports to spreadsheets | Formula injection from a note or name | CSV fields that start a formula are prefixed |
| Data at rest | Stolen device, published or shared vault | Not encrypted by Allotr ([ADR 0036](docs/adr/0036-local-data-encryption.md)); use device and sync encryption, and do not publish the vault |
| Other plugins | Another plugin reads the ledger | Not protected: plugins in one vault share its files and storage. Install only plugins you trust |
| Supply chain | A malicious dependency in the build | Pinned versions and lockfile, secret scanning, review of updates |
| Privacy | Data leaving the device | No outbound calls ([privacy](docs/privacy.md), [ADR 0011](docs/adr/0011-no-telemetry.md)) |
