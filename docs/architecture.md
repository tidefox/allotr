# Allotr — Architecture

How Allotr fits together. What it must do is in the [PRD](PRD.md); the ledger
rules are in [domain.md](domain.md); the reasons for each choice are in the
[ADRs](adr/).

## 1. System overview

```
┌──────────────────────── Obsidian (desktop or mobile) ─────────────────────┐
│  apps/obsidian                                                            │
│  ┌─ src/ui ────────────┐  fetch(Request)  ┌─ src/api ──────────────────┐  │
│  │ React, in a shadow  │ ───────────────► │ Hono routes                │  │
│  │ root in a view      │ ◄─────────────── │ store · core (pure)        │  │
│  └─────────────────────┘                  │ Kysely → sql.js (WASM)     │  │
│  ┌─ src/plugin ──────────────────────────┐└──────────────┬─────────────┘  │
│  │ views, commands, saving, device sync  │◄──────────────┘                │
│  └───────┬───────────────────────┬───────┘                                │
└──────────┼───────────────────────┼────────────────────────────────────────┘
      IndexedDB (database)     vault: Allotr/devices/<id>/  ◄─► any sync tool
```

- **One process, no network.** The UI calls the API in memory
  ([ADR 0037](adr/0037-in-process-runtime.md)); nothing listens on a port.
- **The store is the only writer** to the database.
- **One local user.** There is no sign-in.
- **The vault is the durable copy.** The database is one device's working copy.

## 2. Components

| Package / folder           | Responsibility                                                                                           | Rules                                                                                                                                                                                                                                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/core`            | Domain types, ledger, projections, policy strategies, invariants                                         | Pure TypeScript, **no I/O**. Fully unit- and property-tested                                                                                                                                                                                                                                           |
| `packages/shared`          | Zod schemas, money and currency utilities, ISO 4217 table                                                | Single source for the API and bundle shapes                                                                                                                                                                                                                                                            |
| `packages/parser`          | The command grammar ([grammar.md](grammar.md)): one typed line in, fields, positions and problems out    | Depends on `shared` only. Pure: today, the time, the locale and the user's names are inputs                                                                                                                                                                                                            |
| `packages/store`           | Ledger persistence: Kysely queries, entry ordering, imports and exports, reports, generated schema types | Depends on `core` and `shared` only. Takes a `Kysely<DB>`; no database driver, HTTP framework or `node:*` imports. The loaded ledger is cached between writes (`withLedgerCache` counts every statement that is not plainly a read and drops what was loaded earlier). Nothing cached depends on "now" |
| `apps/obsidian/src/api`    | Hono routes, database setup and migrations, reminders, auto-posting                                      | Reached only through HTTP-shaped requests                                                                                                                                                                                                                                                              |
| `apps/obsidian/src/ui`     | React screens, design system, messages                                                                   | Computes no money figures ([ADR 0030](adr/0030-display-ratios.md))                                                                                                                                                                                                                                     |
| `apps/obsidian/src/plugin` | Views, commands, persistence, vault copies, sync between devices, mobile layout                          | The only code that uses Obsidian's API                                                                                                                                                                                                                                                                 |

Dependency direction: `apps/obsidian → packages/store → packages/core →
packages/shared`, with `packages/parser` beside the store: `apps/obsidian →
packages/parser → packages/shared` (checked by
`scripts/check-workspace-deps.ts`).

## 3. Technology stack

| Concern         | Choice                                                                                                                                                                                               | ADR                                                                                                                                                                                                                                           |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language        | TypeScript; Node.js 24 LTS to build and test                                                                                                                                                         | [0003](adr/0003-typescript-node-stack.md)                                                                                                                                                                                                     |
| Database        | SQLite compiled to WebAssembly (sql.js), STRICT tables                                                                                                                                               | [0004](adr/0004-sqlite-kysely.md), [0032](adr/0032-local-mode-event-log.md)                                                                                                                                                                   |
| Query layer     | Kysely, forward-only `.sql` migrations, generated types                                                                                                                                              | [0004](adr/0004-sqlite-kysely.md)                                                                                                                                                                                                             |
| API             | Hono, Zod schemas → OpenAPI 3.1, in-process                                                                                                                                                          | [0008](adr/0008-api-contract.md), [0037](adr/0037-in-process-runtime.md)                                                                                                                                                                      |
| UI              | React, TanStack Router and Query, React Aria Components, Tailwind with generated role tokens and container queries, Remix Icon (compiled SVG), JetBrains Mono and IBM Plex Sans Thai, palette themes | [0016](adr/0016-palette-themes.md), [0026](adr/0026-visual-language-v3.md)–[0028](adr/0028-ui-foundation-v2.md), [0041](adr/0041-cube-grid-and-graphitefox.md), [0053](adr/0053-two-typefaces-and-raised-surfaces.md); spec in [ui.md](ui.md) |
| Charts / motion | In-house SVG chart kit; CSS transitions and View Transitions with generated easing tokens                                                                                                            | [0028](adr/0028-ui-foundation-v2.md)                                                                                                                                                                                                          |
| Build           | esbuild for the plugin, Vite for its stylesheet                                                                                                                                                      |                                                                                                                                                                                                                                               |
| Monorepo        | pnpm workspaces + Turborepo                                                                                                                                                                          | [0003](adr/0003-typescript-node-stack.md)                                                                                                                                                                                                     |
| Quality         | ESLint strict-type-checked plus Obsidian's rules, Prettier, Vitest, fast-check, Playwright                                                                                                           |                                                                                                                                                                                                                                               |

The build writes one `main.js`, with the WASM, fonts and CSS inlined, and
`manifest.json`. It fails on any `node:` import.

Obsidian parses all of `main.js` at every launch, so the build replaces library
code the plugin cannot reach with stubs: zod's locales other than English,
`z.compile`, and the accessibility strings of React Aria other than `en-US`,
which every device language then gets. Dates and amounts are formatted by
`Intl` and are not affected. The build fails if a stub no longer matches its
library, or if `main.js` grows past the size budget in `apps/obsidian/build.mjs`.

## 4. Flows

### 4.0 Starting

Obsidian evaluates every plugin at launch, so `src/plugin/main.ts` is a thin
shell: the view, ribbon, commands, listeners and interval. The rest is in
`src/plugin/app.ts`, which the shell reaches through one dynamic import, so
React, Zod, Hono, Kysely, SQLite and the CSS are not evaluated until Allotr is
first used. Nothing is preloaded. `harness/check-shell.mjs` fails the build
check if the shell's static imports reach anything else, and
`harness/lazy-start.mjs` checks the behaviour below.

Opening the view, or running a command:

1. A view puts up the loading screen at once: the app's frame in outline, in
   Obsidian's colours. A view restored at launch waits for the layout to be
   ready before going on.
2. `app.ts` is loaded, once.
3. This device's `device.json`, SQLite and the stored database are read side by
   side; then migrations run. The vault backup is attached only after all of it.
4. The app mounts under the loading screen, which goes when the app shows its first figures.
5. Then the start-up check ([§4.3](#43-another-devices-data)) and the scheduled
   work ([§8](#8-scheduled-jobs)) run. If no view draws within 3 s they start
   anyway; with no view (a command) they start at once. Until the check has
   looked at the other devices, no vault backup is written; a write that was
   due is made after it.

A load that fails shows why, with a button to try again. Unloading the plugin
part way through mounts nothing and closes what was opened.

### 4.1 A request

A screen calls `fetch` with a `/v1` path. The plugin hands it that request
directly to the Hono app, which validates it, runs the store against the
database and answers. After any request that is not a read, the database is
marked changed and saved.

### 4.2 Saving

The database is exported and kept in IndexedDB shortly after a change and when
the app goes to the background. It is stored in 64 KB pieces with a hash each,
and a save writes only the pieces that changed, in one transaction
([ADR 0052](adr/0052-saving-in-pieces.md)). A JSON export
([§5.2](#52-export)) then goes into the vault:

```
Allotr/devices/<id>/latest.json    the newest export
Allotr/devices/<id>/device.json    who wrote it, when, its hash and ancestors
Allotr/devices/<id>/backups/       one dated copy per day, newest 7
```

Every write is a whole file for a sync tool to upload, so today's dated copy
follows `latest.json` at most once an hour; the first write of a new day brings
the last day's copy up to its final state.

Each device writes only its own folder, so a sync tool never sees two writers
for one file. Files are written aside, read back, then renamed.

About once a day, and after an update, the newest export is imported into a
throwaway database, and its balances and counts are compared with the ledger's.
If that fails, the user is told, the check runs again after every change, and
no dated copy is removed until it passes. Diagnostics shows the last result.

### 4.3 Another device's data

On first use, every 15 minutes and when such a file changes, the plugin compares
other devices' exports with its own:

- already held: nothing happens;
- built on what this device holds: it is taken without asking;
- both sides changed: the user is asked once, and nothing is written to the
  vault until they decide.

Before data is replaced, a safety copy is kept on the device (the newest five).

### 4.4 Events

Entries with their postings, reversals, replacements and tags are also logged
in the `events` table, in the same transaction as their rows, and `foldFacts`
in `packages/core` can rebuild those rows from the log. Merging devices from
that log ([ADRs 0032](adr/0032-local-mode-event-log.md)–[0035](adr/0035-event-schema-versioning.md))
is not built yet; devices exchange whole exports as above.

## 5. API

- REST-shaped under `/v1`, JSON, OpenAPI 3.1 committed as `docs/openapi.json`
  (`make lint` fails when it is stale). It is internal to the plugin and
  carries no compatibility promise.
- Errors use RFC 9457 problem details, with a stable `code` member where the
  caller may act on the error.
- `/v1/session` names the one local user.
- Pools (ADR 0021) are served under `/v1/pools`: list with balances,
  add, and rename, switch or archive. `PUT /v1/accounts/{id}/pool` moves an
  account into a pool from a date. `GET`/`PATCH /v1/settings/ledger` carry
  `countSavingsInDaily`. A pool and an account may carry a `colour`
  (`series-1` to `series-8`) and an `icon` (the category icon set); both are
  optional on create and update, `null` clears them, and `null` on a read
  means the UI falls back to its default (the pool's place among the
  open pools, and for an account its pool's colour).
- Budgets (ADR 0021) are served under `/v1/budgets`: the status for the
  current period (every budget's planned, carried, spent, left and held, free
  money and the daily number), plan, change and end. Budgets are virtual and
  computed from the ledger on each read. `GET`/`PATCH /v1/settings/ledger` also
  carry `budgetPeriod` (`cycle`, `month`) and `dailyMode` (`free`,
  `pool-minus-bills`, `daily-budgets`). Cover is computed on read as well:
  `PUT /v1/budgets/cover-order` saves the order, `GET /v1/budgets/covers`
  lists this period's covered entries, `POST /v1/budgets/cover-preview`
  tells the entry sheet what an expense would take before it is saved, and
  `PUT`/`DELETE /v1/transactions/{id}/cover` set or clear a per-entry
  override, a setting that changes no ledger row.
- Withdrawal links (ADR 0038) are served under `/v1/withdrawal-links`:
  `POST` ties part of a savings withdrawal to the expense it paid for
  (`{withdrawalId, expenseId, amount}`), checked by `checkLink` in core and
  refused with its code as the problem `code` (404 for a missing entry, 409
  when the links on one side would pass what it moved or paid, 422 for the
  rest), and `DELETE /v1/withdrawal-links/{id}` removes one. Rows are kept
  with `removed_at`. `GET /v1/transactions/{id}/withdrawal-links/candidates`
  lists the entries that can still take a link (within 14 days, nearest
  first, each with the `room` left). Entries carry `withdrawalLinks` with
  `valid` and `reason`, and an edit or revert reports links it could not
  carry in `notices`. A restore moves the links to the restored copy. The
  store loads the active links into the `LedgerView`, so every figure reads
  them through core's `budgetView`.
- IOUs (ADR 0024) are served under `/v1/ious`: `GET` lists them with
  totals, `POST` lends, borrows or splits a bill (one entry, one IOU per
  person), `POST /v1/ious/repayments` records a payment that names the IOUs it
  settles (with `paid` and `surplusCategoryId`, a round-up or tip becomes its own income or expense entry), `POST /v1/ious/{id}/write-off` writes off what is left (any time the
  user asks; `iouWriteOffAfterDays` sets when it is offered), `PATCH /v1/ious/{id}` corrects a name
  or due date (each IOU carries `personOpen`, the open count and total for its
  person, direction and currency, which is the most a payment to the person
  may take), `GET /v1/ious/people` suggests earlier names and
  `POST /v1/ious/cover-preview` tells the entry sheet what lending would take.
  `POST /v1/ious/from/{id}` splits a logged expense with people: it is undone
  and replaced by one entry. Undo goes through
  `POST /v1/transactions/{id}/reverse`. Figures are
  computed on read; the money is in the ledger.
- Savings goals are served under `/v1/goals`: `GET` lists them with their
  progress, `POST` adds one on a savings pool or an account in one
  (`goal_not_savings` otherwise; one goal for each, `goal_target_taken`), and
  `PATCH /v1/goals/{id}` renames, retargets, reschedules or archives it.
  Nothing is moved.
- The payday plan and insights are read-only projections: `GET /v1/payday-plan`
  (the sheet) and `POST /v1/payday-plan/confirm` (budget amounts plus one
  savings transfer, idempotent per cycle), `GET /v1/insights/emergency-fund`,
  `GET /v1/insights/net-worth?days=` and `GET /v1/insights/weekly-review`.
  `payYourselfFirst` and `emergencyMonths` are ledger settings.
- The ledger is served under `/v1/accounts`, `/v1/categories`, `/v1/tags`
  and `/v1/transactions`. Undo (`POST /v1/transactions/{id}/reverse`),
  edit (`…/edit`) and going back to an earlier version of an edited entry
  (`…/revert`) only append entries. An edit's replacement carries
  `replacesId` and the version it replaced `replacedById`; the list leaves
  earlier versions and their undos out. An `Idempotency-Key` header on
  `POST /v1/transactions` makes a repeat return the entry it first created
  (200) instead of recording another, so a repeated tap cannot record twice. Each page
  of `GET /v1/transactions` carries `dayTotals`: for every day on the
  page, the net change all of that day's matching entries made to the
  user's own accounts (or the filtered account), in the default currency
  at the day's rate. It also carries `totals` (`count`, and per currency
  `spent`, `income` and `net` = income − spent) for every entry the filters
  match, ignoring paging, and with `group=day|category` a `groups` array of
  the same figures per day (newest first) or category. Totals are never
  summed across currencies or converted; transfers, loans and repayments are
  neither spent nor income, an undo cancels its entry, and a split counts
  each line in its own category. The totals are added up by SQL aggregate
  queries over the matching entry IDs (`transaction-totals.ts`), never by
  loading the filtered set, to the rules of `entryTotals` and
  `entryGroupTotals` in `packages/core` (the integration tests hold the two
  to the same figures). `dayTotals` nets only the postings of the filtered
  accounts when `accountId` lists any. With `group=`, each listed entry has
  `groupKeys`, the group keys it is counted in (`entryGroupKeys` in core),
  so a list sectioned like `groups` agrees with them. Every entry carries
  `billId`, `billName` and `billDueOn` when it pays a bill
  (`bill_payments.transaction_id`; unmarking the payment clears them, and a
  mark whose entry was undone or replaced is left out of every read,
  `unlinkedByUndo` in `bill-rows.ts`), `billShares` (`billId`, `billName`,
  `dueOn`, `amount`) when it paid parts or several due dates, with the first
  repeated in the three fields above, and `withdrawalLinks`, the active
  withdrawal links on it (below). `GET /v1/transactions/{id}` also
  returns `budget`: for each counted expense line, what its budget had left
  right after it (`leftAfter`), what its own budget paid and who covered the
  rest, for the period the entry's date falls in (`entryBudgetLines` in core,
  from the same fold as `/v1/budgets`; null for an income, a transfer,
  savings spending or an undone entry). An expense
  or income takes either `categoryId` or a split, `lines: [{categoryId,
amount}]` (2–20 distinct categories adding up to the amount, or to
  `foreignAmount` when given; `split_mismatch`, `invalid_split`); a split
  entry's own `categoryId` is null and each balancing posting carries its
  line's category. An entry may carry `occurredTime` (HH:MM, user's
  timezone), kept only when the `entryTimes` ledger setting is not `off`.
  `POST /v1/transactions/{id}/move` with `{afterId}` (null for first)
  rearranges a day (domain.md "Order within a day"): it updates only
  `transaction_ranks`, refuses another day's entry (`different_day`) and a
  move that puts timed entries out of time order (`out_of_time_order`).
  `POST /v1/accounts/{id}/reconcile` compares the bank's balance with the
  ledger's on a day and records a match; a debt can be given as a
  positive `amountOwed` instead of a negative `balance`. With `adjust` it
  posts the difference as a balance adjustment
  ([domain.md](domain.md#balance-adjustments)) in the same database
  transaction, refused as `reconcile_stale` when `expectedDifference` no
  longer holds, or recorded as a match when the difference is now zero.
  Accounts report `lastReconciledOn`. Entry views mark an adjustment with
  `adjustment: true` and give it no category; its edit
  (`POST /v1/transactions/{id}/edit`) may send none, refused as
  `adjustment_needs_category` when the amount, account or date changes.
  Totals carry adjustments apart (`adjustments`, or `adjustmentsTotal` on
  the category report), left out when zero.
  `GET /v1/transactions` pages newest first by default (by date, then the
  user's order within the day, `sortRank`); `sort=date-asc` reverses it and
  `sort=amount-desc|amount-asc` order by the entry's largest posting
  magnitude in minor units (not converted across currencies), ties newest
  first. Every order is total, and a cursor only fits the sort it came
  from (`invalid_cursor` otherwise). It filters by date range,
  account, category (with its subcategories, matching any line of a
  split), tag, text in the note or the payee's name, payee (`payee`: a name,
  compared ignoring case and extra spaces, which also finds the payee it was
  merged into, so "same payee" lists exactly what the report counted)
  and type (`type=expense|income`: entries posting to the
  expenses or income account, as `totals` reads them; `type=transfer`:
  transfers); an undo
  matches whatever the entry it undoes matches. Every query is scoped to the user, and another
  user's rows answer 404. Domain errors from `core` and `shared` become
  problem details whose `code` is the error code without its namespace
  (`ledger.unbalanced` → `unbalanced`).
- `GET /v1/today` returns the daily figures (left today, today's allowance,
  live daily, days left, cycle end, spending so far this cycle, the overdue
  flag, open bills due by today, every bill due date in the cycle (and those
  carried over from earlier ones) with its payment or skip day, and currencies left out for lack of a rate), computed
  from the ledger on every request (the loaded ledger is reused until the
  next write; the figures are computed afresh for the current time). `onBudget` and `reserved` split
  `available` for charts; `reserved` is always exactly
  `onBudget − available`. `reservedBills` and `reservedIous` split
  `reserved` into unpaid bills and what is owed to people. `allocation`
  splits the cycle's on-budget start into `paidBills`, `savings` (money
  actually moved to savings), `spent`, `reserved` (unpaid bills), `owed` (to
  people; left out when nothing is), `free` and `other` (what
  none of those explain, such as money lent), which add up to `start`
  exactly (domain.md "Cycle allocation"). `allocation.shareBp` gives each
  part's share of `start` in basis points (largest-remainder rounding; 0
  for a part that is not positive). `allocation.paycheck` and
  `allocation.carried` split `start` (income since the cycle opened, and the
  rest), adding up to `start` exactly. `paceDiff` is the even pace by the end
  of today less `paceSpent` (positive is under pace). `/v1/reports/categories`
  groups and children carry `shareBp` of the period's total the same way.
- `GET /v1/accounts` marks each account `reconcileDue` (open, and never
  reconciled or not for more than 30 days before the user's today;
  `reconcileDue` in `core`) and sends `totals.creditOwed`, the open credit
  accounts' balances summed in the default currency (negative while money
  is owed), with `missingRates` like the other totals. A credit (liability)
  account may carry `creditLimit`, `dueDay` and `minPayment`; the read adds
  `creditAvailable` (limit plus balance) and `nextDueOn`, and the totals add
  `creditLimit` and `creditAvailable` over the open credit accounts that have
  a limit (domain.md "Credit limit and due day"). All are display only. Any
  account may also carry a free-text `subtype`.
- `GET /v1/budgets` adds `parents`: for each parent category with a budget
  on at least one child, the planned, spent and left totals of the category
  budgets under it, in the default currency. It also adds `totals` (planned,
  spent and left over every budget, each counted once) and, on each budget,
  `coverUsed` (what each source covered of its shortfall this period, with
  the source's name).
- `GET /v1/ious` totals add `net` (`owedToMe − owedByMe`, default currency).
  Goals add `monthlyNeeded` (`remaining` over the calendar months left,
  rounded up; null with no date, once reached or after the date; domain.md
  "Goals") and `progressBp` (saved over the target in basis points, rounded
  down, 0 to 10 000).
- `GET /v1/insights/emergency-fund` adds `addedThisCycle` (the fund's gain
  since the cycle opened) and `cyclesToTarget` (cycles to the target at that
  rate; null when undefined). `GET /v1/insights/net-worth` adds `change`
  over the requested `days`.
  `/v1/settings/ledger` holds the locale, time zone, default currency, payday
  day (the 1st until set) and payday override; switching the default currency
  changes figures, never entries. `/v1/settings/appearance` holds the theme
  mode (`light`, `dark` or `system`, the default) and the theme for each
  scheme: a shipped theme (Graphitefox, a third-party palette family, Allotr
  Classic or a community theme, in `packages/shared/src/theme/`) or one of
  the user's custom themes. Before any change the slots are Graphitefox
  Light and Dark (ADR 0041); the earlier ids `light` and `dark` read as Allotr
  Classic. `/v1/settings/themes` keeps up to 20 custom themes per user as
  palette themes (theme file v2, ADR 0016): a palette and the roles it
  sets, each role resolved with contrast fitting, and a theme whose roles
  cannot meet WCAG 2.2 AA is refused with each role listed
  (`theme_contrast`). The deprecated v1 body (16 tokens) is still accepted:
  it is checked by the v1 contrast pairs, including destructive text on
  the dark-scheme outline button fills, and converted. Themes stored as v1
  are read as v2 and written back as v2 with the next change, and every
  response keeps the v1 `tokens` for older clients. Deleting a theme in
  use, or changing its scheme, puts that slot back on the default theme. The UI
  caches the mode and the resolved role colours of any slot not on its
  default theme in localStorage (`allotr.theme-roles`), with the per-device
  motion, haptics, celebrations and density settings beside them (density
  is compact unless the device chose comfortable). Its importers
  (`apps/obsidian/src/ui/features/themes/importers/`, built on
  `packages/shared/src/theme/import/`) read a theme file (v1 or v2), a
  palette file (one palette, or several flavours of a family in one JSON
  file), base16 or base24 YAML, and terminal colour configs (TOML, key-value
  lines, JSON or an XML property list of ANSI colours); the shape of the text
  picks the parser. One theme opens in the editor; a family's flavours are
  saved at once. The default themes' roles are
  generated into `apps/obsidian/src/ui/generated/tokens.css`
  (`pnpm --filter @allotr/obsidian generate`; lint fails when it drifts).
  `/v1/settings/setup`
  holds a new user's progress through setup (currency and region, payday,
  spending accounts, savings, bills): the steps saved or skipped and whether
  it is finished. With nothing saved, a user who has any account counts as
  finished, so older ledgers never see it; opening setup saves its start,
  and an import finishes it. The UI sends a new ledger to `/setup` from
  the Dashboard until it is finished. `/v1/rates` takes manual exchange rates, one
  per pair and day. `/v1/bills` is the minimal bill list the reserve needs.
  A bill is created with `dueDay` (every month on it) or `schedule`
  (`{unit, every, first, day?}`); `PATCH` takes either, and due dates up to
  today stay as they were (domain.md "Bill schedules"). A bill reads back its
  current `schedule`, `dueDay` (null for weeks) and `nextDueOn`;
  `POST /v1/bills/schedule-preview` gives the `nextDueOn` a change would,
  without saving. A payment or skip for another day is `not_a_due_date`.
  `POST /v1/bills/{id}/payments` marks a due date paid and needs either
  `paid`, to record the expense, or `transactionId`, to link one that
  already took money out of the bill's account; `part: true` leaves the rest
  open. `POST /v1/bill-payments` pays 2 to 20 due dates with one entry, each
  `{billId, dueOn, amount, part?}`, recorded or linked by `transactionId`
  (domain.md "Bill parts"), and `POST …/payments/{dueOn}/settle` settles a
  part-paid one as it stands. `DELETE
…/payments/{dueOn}` undoes the mark and any entry it recorded, or with
  `keepEntry=true` only unlinks it; `transactionId` limits it to one entry. An edit, revert or split with people moves
  the mark, or reports `bill_payment_unlinked` among its `notices`.
  `GET /v1/bills/matches` suggests which logged expense paid which open due
  date (core `bill-matching.ts`, domain.md "Matching a bill payment") and
  links nothing; `GET /v1/bills/{id}/candidates?dueOn=` lists the `likely`
  and `others` for one due date, and `POST /v1/bills/{id}/dismissals` turns a
  suggestion down.
  `POST /v1/bills/{id}/skips` skips a due date that will not be paid and
  `DELETE …/skips/{dueOn}` takes that back. A bill's optional `price` in another
  currency makes it reserve what its latest payment took.
- `GET|POST /v1/recurring` and `PATCH|DELETE /v1/recurring/{id}` manage
  repeating income and transfers (domain.md "Recurring entries"); the list
  carries the due dates that wait and the entry that looks to have recorded
  each. `POST /v1/recurring/schedule-preview` gives the next date a schedule
  would. `POST …/{id}/dates/{dueOn}/log` records the entry or, with
  `transactionId`, links one; `…/skip` skips the date; `DELETE
…/{id}/dates/{dueOn}` takes a skip or a link back. A logged entry reads back
  `recurring: {id, dueOn, auto}`, and an edit that no longer fits reports
  `recurring_unlinked`.
- `GET /v1/cycles` lists every cycle's snapshot, newest first. Each one has
  income, spending, leftover and savings change in the default currency at
  the rate on the cycle's last day, plus the `amended` flag.
  `GET /v1/cycles/{openedOn}` adds the opening and closing balances,
  income and spending by category, and the entries that amended the cycle.
  Its `spendingTop` is what the category chart draws: the six largest
  spending categories and the rest summed into one `other` (count and
  amount), so the client adds nothing up. Each summary also has `offBudgetClosing`, the off-budget total at the end
  of its last day (just before the closing paycheck, for a closed cycle: a
  paycheck cuts its day, ADR 0039). `GET /v1/cycles/{openedOn}/days` gives the cycle day by
  day for charts (a closed cycle ends with a row for the day it closed): pace spending, cumulative pace spending, an even pace
  line, available at the end of the day and that day's allowance, from the
  same projection as `/v1/today` (ADR 0020). All are computed on every
  request, like today's figures.
- `GET /v1/reports/categories?period=cycle|month` gives spending and income
  per top-level category for a payday cycle (the open one, or `cycle=` the
  day another opened) or a calendar month (`month=YYYY-MM`, default the
  current one). Subcategories are rolled up by the server
  (`rollUpCategories` in `packages/core`, property-tested), each group lists
  its children largest first, and a merged category counts as the one it
  merged into. The UI shows the top two children per card, expands to
  the rest, and takes the period and "always expand" from the user's ledger settings
  (`reportPeriod`, `categoryCards`), so every device shows the same views.
  Adding `series=N` (1 to 24) also returns `series`, spending per top-level
  category (subcategories counted in their parent, like the groups) for the N
  consecutive cycles or months ending with the selected one, oldest first
  (`categorySeries` in `packages/core`). Each point equals the single-period
  figure for that period; `totals` is the spent per period. Each group's
  `average` and `totalAverage` are the mean over every period in the series
  (the running one and empty ones included), rounded down. Each group's
  `changeBp` is the last period against that average in basis points, signed
  and truncated toward zero; null with one period or a non-positive average.
  The summary also
  carries `spendingTotal`, `incomeTotal`, `days` (the period's days so far,
  today included, at least 1), `dailyAverage` (spending over `days`, rounded
  down) and `saved` (what the period added to the off-budget accounts, from
  `savedBetween` in core, as a cycle's `savingsNetChange`). Both reports
  resolve their period with one helper (`report-period.ts`).
- `GET /v1/reports/payees?period=&cycle=&month=&limit=` gives the top payees
  for the same periods (`limit` 1 to 100, default 10) as the `topPayees`
  projection in `packages/core`. It ranks payee records, never notes
  ([ADR 0044](adr/0044-payees-and-notes.md)). Each currency is
  ranked on its own (`currencies[]`, in code order), by total spent, then
  entry count, then name; nothing is converted or added across currencies.
  A split is one entry. Transfers, income, undone entries (with their
  reversals) and balance adjustments are left out, a written-off loan
  counts as in the category report, and a cover moves no money so it has no
  effect. Entries without a payee are not listed but are reported as
  `unnamed`, and `total` is the currency's whole net spending so the client
  can show "other" without adding anything up; `more` counts payees cut by
  `limit`.
- `GET /v1/payees` lists payees with their default and last used categories
  (`includeArchived=true` for archived ones); `POST`, `PATCH /{id}` (rename,
  archive, default categories) and `DELETE /{id}` (`?mergeInto=` to merge)
  manage them. A create or edit of an entry takes `payee`, a name; an edit
  keeps the payee when it is left out and removes it when it is null. Entries
  are read with `payee: {id, name}` or null.
- Refunds (ADR 0045): `POST /v1/refunds` (`purchaseId`, and optionally
  `amount`, `occurredOn`, `accountId`, `note`, `tagIds`, `lines`; takes an
  `Idempotency-Key`), `POST /v1/refunds/{id}/edit`, `POST /v1/refunds/link`
  (`purchaseId`, `incomeId`), `POST /v1/refunds/{id}/unlink`,
  `GET /v1/transactions/{id}/refunds` (cost, refunded, remaining and the
  refunds) and `GET /v1/transactions/{id}/refund-candidates` (the 50 newest
  purchases an income could be the refund of). A refund entry carries
  `refundOf`, naming its purchase. Deleting and restoring a refund are the
  ordinary entry routes.
- `GET /v1/parse?line=&defaultAccountId=` says what one line of the command
  grammar means ([grammar.md](grammar.md)). It never writes, and it is a `GET`
  because other methods mark the database as changed (except the two
  `cover-preview` ones, which only read); a `+` in the line
  must be sent as `%2B`. The store reads the open accounts, categories, tags
  and people of the user (`loadLineBook`) and `packages/parser` does the rest.
  A half-typed line is a normal `200`: `status` is `empty`, `incomplete`,
  `invalid`, `unsupported` or `ready`, and only a `ready` line can be recorded
  as it stands. `pieces` gives the place of everything understood, `missing`
  what is still needed, and `problems` (at most 20) a stable `code`, the
  offending `text`, its place, and the closest valid `suggestion`. An unknown
  word is never guessed at: it is a problem and is listed in `unknown`, to
  offer as the note. Positions count UTF-16 units. `lastUsed` is a hint apart
  from the answer: the category and account of the latest entry whose note
  matches the unknown words (`lastUses` in `packages/core`, kept with the
  cached ledger).
- `GET /v1/reports/calendar?from=&to=` gives one row per day (at most 62;
  the current month when both are left out): pace spending (linked bill
  payments left out), a heat level from 0 to 4 against the busiest day, bills
  due, payday and unsettled IOU due dates. It is the `calendar` projection in
  `packages/core`, computed on every request. The calendar toggles the
  spending and dues layers and shows a table of the same days.
- `GET /v1/accounts/{id}/history?days=30` gives an account's end-of-day
  balance for the last 7 to 365 days, in its own currency.
- `POST /v1/statements/preview` and `/commit` read a bank statement into one
  account ([domain.md](domain.md#statement-import)). Both take the file as
  base64 (request up to 5 MB) with the column choices and the decision per row;
  the file is parsed on each request and nothing of it is logged or kept.
  `packages/parser` turns it into rows, `packages/core` pairs them with the
  ledger and `packages/store` writes them. `GET /v1/statements/imports` and
  `POST /v1/statements/imports/{id}/undo` take an import back. Commit and undo
  answer `409 import_held` while data is being replaced or another device's
  data waits for a choice.
- `POST /v1/import` fills an empty ledger from a JSON bundle (see
  [§5.1](#51-import-bundle)): validated as a whole, then applied in one
  database transaction through the same writes as the API. A ledger that
  already has accounts, entries, bills or rates is refused
  (`ledger_not_empty`). When the imported history has a paycheck, its
  earliest day becomes the ledger's start, so the first cycle covers it.
- `GET /v1/export?format=json|csv|beancount` downloads all ledger data
  (see [§5.2](#52-export)).
- `GET /v1/reminders` and `POST /v1/reminders/read` serve the reminder feed
  ([§8](#8-scheduled-jobs)).

### 5.1 Import bundle

The native import format, version 1 (`bundleSchema` in `packages/shared`).
Items refer to each other by name: account names, category paths (`"Fun"`,
`"Food/Coffee"`) and tag names, all compared without case. A category that
matches an existing one by name and parent is reused; the rest are created.
Transactions need `occurredOn` and may give `time` (HH:MM); within a
day, entries keep the order they have in the bundle. An account without
`openedOn` opens on the
earliest entry day. A transaction `ref` lets a bill payment or a
reconciliation's adjustment link to it. An expense or income gives
`category` or, for a split, `lines: [{category, amount}]`. An `expense` may carry
`funding: "outside"` (paid with money that was never the user's to budget; a
missing field reads as `own`, and `settings.outsideConsumesBudgets` round-trips
too). An expense, or a line of its split, may carry `spread`, what
the user chose for it, and a category `spread` (domain.md "Spread spending"). A `write_off`
entry (`account`, `balance`) empties an account into Expenses, as archiving
does. An account may list `switches: [{on, budgetGroup}]`, later moves on or
off budget (its `budgetGroup` is the group it started in), and
`archived: true`, applied last and only at a zero balance
(`account_not_empty`). `reconciliations: [{account, on, stated, computed,
adjustment?, explained?}]` restore last-reconciled dates. The entry a
reconciliation names as its `adjustment` may give neither `category` nor
`lines`; `explained: true` says the adjustment was given a category
since. A category that matches an
existing one takes the bundle's `isPaycheck`. A new category may carry
`incomeClass` (`earned`, `passive`, `gift` or `refund`; an income category
only, default its parent's class, else `earned`) and
`colour` (`series-1` to `series-8`) and `icon` (a name from the fixed set in
`packages/shared/src/category-style.ts`); a match keeps its own style. That is for adding to the starter categories;
`POST /v1/import?categories=replace` restores an export instead: a starter
category that the bundle neither lists nor uses is removed, so one that was
merged, deleted or renamed does not come back, and a match takes the bundle's
income class, `colour` and `icon`. The plugin always asks for this; it
applies only to a bundle that states `isPaycheck` for every category, as an
export does, and a shorter list written by hand still adds.
Accounts may carry `colour`, `icon`,
`creditLimit`, `dueDay` and `minPayment` (credit accounts only), `subtype`,
and pools `colour` and
`icon`, which round-trip through export and import. IOUs travel as their own entry
kinds: `iou` (`direction`, `account`, `people: [{ref?, person, amount,
dueOn?}]`, and `ownShare: {amount, category}` for a split bill), `iou_payment`
(`account`, `settles: [{iou, amount}]`) and `iou_write_off` (`iou`,
`category`), where `iou` is the `ref` of a person line of an earlier entry.
Settings may carry `iouWriteOffAfterDays`.

Goals, the rest of the settings and the look of the app are additive within
version 1 too. An export writes them only when they are used, so an earlier
build still reads a ledger that does not use them. `goals: [{name, account? |
pool?, target, targetOn?, archived?}]` name one account or one pool of the
bundle; where a goal sits is not checked again, because its account may have
left savings since. `settings` may carry `payYourselfFirst`,
`emergencyMonths`, `entryTimes`, `reportPeriod` and `categoryCards`.
`appearance: {mode, light, dark}` holds the theme mode and the theme of each
scheme, and `themes` the user's own themes (at most 20) with the ids
`appearance` uses. A theme the build does not know shows as the default one.

The budget setup (ADR 0021) is additive within version 1, so a bundle
without it is still valid and an older build refuses a bundle that has it
(unknown fields). `settings` may also carry `countSavingsInDaily`,
`budgetPeriod` and `dailyMode`. `pools: [{name, kind, countsTowardDaily?,
archived?, defaultFor?}]` lists the pools; `defaultFor: "on"|"off"` stands
for the Budget or Savings pool every ledger starts with, which the bundle
renames or switches rather than creates. An account's `poolMoves: [{on,
pool}]` are its later moves, by pool name, applied after its switches.
`budgets: [{name, target, mode?, leftover?, startedOn?, endedOn?,
amounts}]` have a `target` of `{kind: "category", category}`, `{kind: "tag",
tag}` or `{kind: "buffer"}`, and `amounts: [{from, amount}]` in the default
currency; a bundle with a Buffer replaces the one a new ledger has, so its
start and amounts are the bundle's. `coverOrder` lists `"free"` and
`{budget: name}`, and `coverOverrides: [{transaction, covers: [{source,
amount}]}]` names the `ref` of a spending entry. `withdrawalLinks:
[{withdrawal, expense, amount}]` name the `ref`s of a transfer and an
expense; core checks each link after the entries and bill payments are in
(ADR 0038), and an export writes only links that count. Budget and cover names are
those of budgets in use. Pools, budgets and the cover are refused on a ledger
that already has any of its own (`ledger_not_empty`).
Refunds (ADR 0045) are additive within version 1 too: a transaction of kind
`refund` (`purchase`, the `ref` of an earlier expense or split bill;
`account`; a positive `amount`; `lines: [{category, amount}]` for a split
purchase; and `wasIncome: {category, payee?}` for an income linked as a
refund). It has no payee of its own. An import refuses one that names no
earlier purchase or that is more than is left.
Payees (ADR 0044) are additive within version 1 too: `payees: [{name,
expenseCategory?, incomeCategory?, archived?}]`, and `payee`, a name, on
expense and income entries (on an `iou` only with `ownShare`). An export
writes them only when they are used.
Unknown fields are refused. Other apps' exports are converted to this
bundle rather than imported directly.

```json
{
  "format": "allotr.bundle",
  "version": 1,
  "settings": { "timeZone": "UTC", "defaultCurrency": "EUR", "paydayDay": 25 },
  "categories": [{ "name": "Coffee", "parent": "Food" }],
  "accounts": [
    {
      "name": "Wallet",
      "currency": "EUR",
      "openingBalance": { "amountMinor": 12000, "currency": "EUR" }
    }
  ],
  "rates": [
    { "base": "USD", "quote": "EUR", "rate": "0.92", "asOf": "2026-03-01" }
  ],
  "transactions": [
    {
      "kind": "expense",
      "ref": "coffee-1",
      "account": "Wallet",
      "amount": { "amountMinor": 350, "currency": "EUR" },
      "category": "Food/Coffee",
      "occurredOn": "2026-03-02",
      "tags": ["morning"]
    }
  ],
  "bills": [
    {
      "name": "Phone",
      "account": "Wallet",
      "amount": { "amountMinor": 2500, "currency": "EUR" },
      "dueDay": 22,
      "payments": [{ "dueOn": "2026-03-22", "paidOn": "2026-03-21" }]
    },
    {
      "name": "Streaming",
      "account": "Wallet",
      "amount": { "amountMinor": 1900, "currency": "EUR" },
      "price": { "amountMinor": 1250, "currency": "USD" },
      "category": "Bills and subscriptions",
      "dueDay": 5
    }
  ]
}
```

A bill that is not simply due every month on `dueDay` also has `schedule`,
its segments in date order (domain.md "Bill schedules"), each `{unit, every,
day?, anchor?, from?, until?}`; here the rent was due on the 5th until 10
March, and every second Friday from the 13th:

```json
"schedule": [
  { "unit": "month", "every": 1, "day": 5, "until": "2026-03-10" },
  { "unit": "week", "every": 2, "anchor": "2026-03-13", "from": "2026-03-13" }
]
```

A bill's payment that states an amount toward its due date (domain.md "Bill
parts") has `amount`, and `due` once the due date's amount was noted. Both are
written only for such payments. Payments that name one `ref` must all have an
`amount`, and those must not add up to more than the entry took.

A bill may also have `skips` (`[{ "dueOn", "skippedOn" }]`, the due dates
that will not be paid) and `carryFrom`, the day from which its open due
dates carry over into later cycles (docs/domain.md "Daily usable"). Without
`carryFrom`, import takes the latest day of the bundle's entries, payments
and skips, but no later than today, and export leaves it out when that would
say the same.

Repeating income and transfers are in `recurring`, written only when there
are any, so older builds read the bundles of those who have none. An entry
they name by `ref`; a date whose entry was undone is written as `open`.
Importing posts nothing: that is the scheduled job's, on a later run, and it
leaves alone every date the bundle lists.

```json
"recurring": [
  {
    "kind": "transfer",
    "from": "Wallet",
    "to": "Savings",
    "amount": { "amountMinor": 5000, "currency": "EUR" },
    "mode": "auto",
    "schedule": [{ "unit": "month", "every": 1, "day": 1 }],
    "since": "2026-03-01",
    "autoFrom": "2026-03-01",
    "dates": [{ "dueOn": "2026-03-01", "outcome": "skipped" }]
  }
]
```

What [statement imports](domain.md#statement-import) know entries by is in
`statementKeys`, written only when there are any:
`{account, transaction?, date, bankId? | print?}` with the day of the
statement's row, where `transaction` is an entry's
`ref` and its absence means the entry was deleted. Importing them lets a
restored ledger recognise the same statement. The list of imports and the
remembered CSV columns are not in a bundle.

Errors are problem details whose `errors[].path` is a JSON Pointer into the
bundle: `invalid_bundle`, `unsupported_bundle_version`, `invalid_reference`
(all collected, at most 100), or the refused item's usual code while
applying. Limits: 50 MB; 250,000 of each list that grows with use, such as
transactions, reconciliations and rates; 1,000 of each other list. A restore is
an import, so they stay far above any real ledger.
The plugin imports a bundle with the **Import export from vault** command and
in Settings → data. The command imports into a fresh database first and
replaces the device's data only when that succeeds.

### 5.2 Export

`GET /v1/export?format=` returns an attachment named
`allotr-export-<today>.<format>`:

- `json` (the default): the import bundle of §5.1, so an export imports
  back unchanged into an empty ledger. It holds the ledger as it stands:
  undone entries and the entries an edit replaced are left out with their
  undos, which leaves every balance and every day's figure as it was. An
  entry on a merged category is filed under the one it was merged into; an
  archived account, pool or ended budget whose name was reused becomes
  `"<name> (archived)"` or `"<name> (ended)"`; a
  `/` in a category name becomes `∕`; a bill payment for a day the bill is
  no longer due on is left out. Entries keep their time of day (`time`)
  and, within each day, the user's order. Lost on the way: undo history
  and `amended` markers, when entries were recorded, unused tags, category
  order and default accounts, cover that names a budget that has ended, and
  the start of a ledger that was not itself
  imported.
  A ledger over the import limits exports but does not import back.
- `csv`: one row per posting, every entry including undos, RFC 4180:
  `date, entry_id, kind, account, amount, currency, category, note, tags,
reverses_id, recorded_at, time, payee`, in the user's order within each day.
  A refund's `kind` is `refund`. System legs are `Expenses`, `Income`,
  `Equity:Opening` and `Equity:Conversion`; text starting with `= + - @`
  gets a leading `'` so spreadsheets do not run it.
- `beancount`: every entry including undos, with `id`, `kind`, `time` and
  `reverses` metadata. An entry with a payee has it in the payee position,
  with the note as narration (a refund with neither says `Refund`, and its
  expense legs are negative). Accounts are `Assets:`, `Assets:Receivable:`,
  `Liabilities:`, `Liabilities:Payable:` plus the account name, categories
  `Expenses:<Top>:<Child>` and `Income:…`, write-offs
  `Expenses:Write-off`, and `Equity:Opening-Balances` and
  `Equity:Conversion`; names are cleaned to letters, digits and dashes.
  Rates become `price` directives and budget switches
  `custom "allotr-budget-group"`. Every entry balances per currency, so no
  price annotations are needed.

## 6. Data

- One database per vault on each device; user-owned rows carry `user_id`,
  always the local user.
- Money: integer minor units plus an ISO 4217 code on every posting
  ([ADR 0010](adr/0010-multi-currency.md)).
- The ledger (`transactions`, `postings`) is append-only. Balances, cycles and
  reports are projections computed from it.
- Migrations are forward-only SQL files, built into the plugin and applied in
  one transaction on load. A database with a migration the build does not know
  is refused. Some tables from the server era stay, unused.
- The logical model is described in [domain.md](domain.md#data-model).

## 7. Configuration

There are no environment variables or secrets. Settings (locale, timezone,
default currency, payday, policies, themes) are kept in the database and travel
with the export. Per-device preferences (density, motion, device name) stay on
the device.

## 8. Scheduled jobs

While the plugin is loaded and its database open, on first use (after other
devices' data is looked at) and every 15 minutes:

1. **Auto-posting** (domain.md "Recurring entries"). One database transaction
   per template, so one failure does not stop the others. It does not run
   while another device's data waits for the user's choice.
2. **Reminders.** The `dueReminders` projection in `packages/core` says what is
   due today (bills due today or tomorrow and unpaid, IOUs due today and
   weekly while overdue, the weekly review once per ISO week), and each open
   date of a repeating entry is added; each is recorded once. Nothing is sent
   outside the app.

Neither runs while the database is being replaced by another copy (a restore
or an import into a fresh database waits for a run that had begun). Open views
are refreshed after a run that wrote. Figures are derived from the ledger, so
they are right whether or not the job has run.

## 9. Security and privacy

See [SECURITY.md](../SECURITY.md) for the threat model. Architectural rules:

- No telemetry; every outbound call is opt-in and listed in
  [privacy.md](privacy.md) ([ADR 0011](adr/0011-no-telemetry.md)).
- Files from the vault are untrusted input: an import is validated whole before
  anything changes.
- AI output is untrusted input: schema-validated and never committed without
  the rules in [domain.md](domain.md#ai-boundaries).

## 10. Repository layout

```
allotr/
├─ packages/  core/  parser/  shared/  store/
├─ apps/      obsidian/  (src/plugin, src/api, src/ui, harness, scripts)
├─ migrations/                 forward-only SQL
├─ testdata/  golden/  synthetic/          (private/ is git-ignored)
├─ docs/      PRD.md  architecture.md  domain.md  grammar.md  ui.md  adr/
└─ .github/   workflows/  ISSUE_TEMPLATE/
```

## 11. Testing

| Layer       | What                                                                                                        | Tool                           |
| ----------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Unit        | Money, dates, daily calculation, policies, UI models                                                        | Vitest                         |
| Property    | Random transaction sequences never break invariants                                                         | fast-check                     |
| Golden      | Input → expected JSON                                                                                       | Vitest file snapshots          |
| Integration | API in-process + sql.js + migrations                                                                        | Vitest                         |
| Replay      | Synthetic ledgers imported, then timed undo, edit and back-dated steps → expected figures                   | Vitest + `testdata/synthetic/` |
| Plugin      | The built plugin in a fake Obsidian: setup, entry, reload, devices, imports, layout, database compatibility | Playwright (`make e2e`)        |
