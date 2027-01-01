# Architecture Decision Records

Only **accepted** decisions live here. Proposals, drafts and scratch notes are
kept in `docs/drafts/`, which git ignores.

## Process

1. Draft in `docs/drafts/` (any filename, status `Proposed`).
2. When the decision is made, copy `0000-template.md` to the next number here,
   set status to `Accepted`, and remove anything not fit for a public repo.
3. Never delete or rewrite an accepted ADR. To change a decision, add a new ADR
   and mark the old one `Superseded by NNNN`.

## Index

- [0001 Record architecture decisions](0001-record-architecture-decisions.md)
- [0002 Branching and promotion](0002-branching-and-promotion.md) (superseded by 0042)
- [0003 TypeScript on Node.js LTS for all components](0003-typescript-node-stack.md)
- [0004 SQLite with Kysely, Postgres-ready](0004-sqlite-kysely.md) (amended by 0032)
- [0005 On-budget / off-budget account model](0005-on-off-budget-model.md) (superseded by 0021)
- [0006 Built-in multi-user auth with Better Auth](0006-auth.md) (superseded by 0040)
- [0007 Single image, supervised server and gateway processes](0007-deployment-and-gateways.md) (superseded by 0040)
- [0008 Hono with Zod schemas as the single contract source](0008-api-contract.md) (superseded in part by 0040)
- [0009 release-please on staging, tag on main](0009-release-on-staging.md) (superseded in part by 0040 and 0042)
- [0010 Multi-currency ledger with a switchable default currency](0010-multi-currency.md) (amended by 0050)
- [0011 No telemetry; every outbound call is opt-in and disclosed](0011-no-telemetry.md)
- [0012 Contribution sign-off policy](0012-contribution-signoff.md)
- [0013 API versioning and deprecation policy](0013-api-versioning.md) (superseded by 0040)
- [0014 Project name and trademark check](0014-name-and-trademark.md)
- [0015 Database encryption at rest](0015-encryption-at-rest.md) (superseded in part by 0040; local mode: 0036)
- [0016 Themes are terminal palettes with a role map (theme file v2)](0016-palette-themes.md)
- [0017 Shipping third-party palettes under their names, with credit](0017-third-party-palettes.md)
- [0018 Visual language: tonal surfaces, large radii, mono accents](0018-visual-language.md) (superseded by 0022)
- [0019 Motion system: spring tokens across CSS, View Transitions and Motion](0019-motion-system.md) (amended by 0023, superseded by 0028)
- [0020 UI foundation: owned shadcn primitives, custom sheets, charts from server series](0020-ui-foundation.md) (superseded by 0028)
- [0021 Pools, budgets and cover](0021-pools-budgets-cover.md)
- [0022 Visual language v2: compact, flat, hairlines and value colour](0022-visual-language-v2.md) (superseded by 0026)
- [0023 Navigation v2 and calmer motion](0023-navigation-and-motion.md) (superseded by 0027)
- [0024 IOUs, split bills and reminders](0024-ious-and-reminders.md)
- [0025 Order of entries within a day, and an optional time of day](0025-entry-order-and-time.md)
- [0026 Visual language v3: a terminal interface on the user's palette](0026-visual-language-v3.md) (superseded by 0041)
- [0027 Navigation v3: summary bar, sub-tabs, command line and in-app menus](0027-navigation-v3.md) (adding amended by 0041)
- [0028 UI foundation v2: React Aria Components, in-house SVG charts, CSS motion, Remix Icon](0028-ui-foundation-v2.md) (fonts and chart marks amended by 0041)
- [0029 Interface customisation, after the rebuild](0029-ui-customisation.md)
- [0030 Display ratios and input aids in the web app](0030-display-ratios.md) (restated for the in-process runtime by 0037)
- [0031 The interface renders at 100 % of the browser's default size](0031-interface-scale.md) (sizes amended by 0041)
- [0032 Local mode: an event log in the vault is the source of truth](0032-local-mode-event-log.md)
- [0033 Event model, merge policy and conflict inbox](0033-event-model-merge.md)
- [0034 Ledger and device identity, and deterministic ids for automatic writes](0034-ledger-identity.md)
- [0035 Event schema versioning and read-only on version skew](0035-event-schema-versioning.md)
- [0036 Encryption of local-mode data](0036-local-data-encryption.md)
- [0037 In-process runtime: restating "the server is the only writer" and ADR 0030](0037-in-process-runtime.md)
- [0038 Savings withdrawals linked to the purchase they paid for](0038-withdrawal-links.md)
- [0039 A cycle opens at its paycheck, not at the start of its day](0039-cycle-cut-at-paycheck.md)
- [0040 The Obsidian plugin is the only product](0040-plugin-only.md)
- [0041 Visual language v4: a cube grid, one log panel and the Graphitefox theme](0041-cube-grid-and-graphitefox.md) (typeface and surfaces amended by 0053)
- [0042 One trunk: `main`, with releases as tags](0042-trunk-based-main.md)
- [0043 Balance adjustments are never spending or income](0043-balance-adjustments.md)
- [0044 A note and a payee are separate things](0044-payees-and-notes.md)
- [0045 A refund belongs to its purchase and lowers that category's spending](0045-linked-refunds.md)
- [0046 A bill has a schedule, and changing it keeps what is open](0046-bill-schedules.md)
- [0047 A bill payment is suggested, and stands only while its entry does](0047-bill-payment-matching.md) (amended by 0051)
- [0048 Expected income and transfers are not money until they are logged](0048-recurring-entries.md)
- [0049 A statement is reviewed, and each movement is recorded once](0049-statement-import.md)
- [0050 Spending is converted at the rate of its own day](0050-entry-day-rates.md)
- [0051 A bill payment says how much of an entry paid which due date](0051-bill-parts.md)
- [0052 The database is saved in pieces](0052-saving-in-pieces.md)
- [0053 Two typefaces, and raised surfaces inside panes](0053-two-typefaces-and-raised-surfaces.md)
- [0054 Spending can be spread to payday](0054-spread-spending.md)
