# Allotr — Domain model

The rules of the ledger. Code in `packages/core` implements this document;
when they disagree, fix one of them in the same PR. All amounts are made up.

## Glossary

| Term | Meaning |
|---|---|
| **Account** | A place money sits: a bank account, e-wallet or cash. Has one currency. |
| **Pool** | A named group of accounts with a switch for whether it counts toward the daily number. Every account is in one pool. The defaults are *Budget* (counts) and *Savings* (does not). |
| **Counted account** | An account whose pool counts toward the daily number (the *on-budget* group in the API). Spendable money. |
| **Savings** | Money in pools that do not count. Never in the daily number unless the user turns on `countSavingsInDaily` and the pool's own switch. |
| **Budget** | A planned amount per period on a category (a parent covers its children) or a tag. Virtual: tied to no account, nothing is moved. *Daily* budgets stay in the daily number; *set-aside* ones are held out of it. |
| **Buffer** | A set-aside budget with no category that only holds money and carries over. Every user has one. |
| **Free money** | Counted accounts less unpaid bills and less what set-aside budgets still hold. The daily number divides it by default. |
| **Spread spending** | An expense line the daily number takes from every day left to payday instead of from its own day. |
| **Ready to assign** | Income not yet allocated to a bill, a budget or savings. |
| **Cycle** | The period from one paycheck to the next (or a fixed period). |
| **Allocation** | The split of a paycheck into bills, allowance, savings and goals. |
| **Daily usable** | Free money ÷ days left in the cycle (the default mode). |
| **Goal** | A target amount on a savings pool or account, e.g. an emergency fund. |
| **Reconcile** | Compare an account with the bank's balance and post any difference. |
| **Balance adjustment** | The entry reconciling posts for a difference ([Balance adjustments](#balance-adjustments)). |
| **Note** | An entry's free text: what it is. |
| **Payee** | Who was paid, or who paid: an optional record on an expense or income entry, apart from the note ([Payees](#payees)). |
| **Posting** | One leg of a double-entry transaction. |
| **Proposal** | A transaction waiting for confirmation (from AI, import or a scoped token). |
| **IOU** | Money a person owes the user, or the user owes them, recorded by an entry and settled by repayments or a write-off. |

## Invariants

These are enforced in `core`, checked on every commit and covered by property
tests. They are **not** configurable.

1. Postings in a transaction sum to zero **per currency**.
2. Committed postings never change. Corrections are reversals that reference
   the original, plus a new transaction for edits.
3. A posting's currency equals its account's currency.
4. Amounts are integers in the currency's ISO 4217 minor unit. No floats.
5. Exactly one open cycle per user.
6. An allocation's total equals the income it allocates.
7. Every user-owned row belongs to exactly one user; no cross-user reads.
8. Figures are pure functions of the ledger and settings, so replaying the
   same ledger always gives the same numbers.

## Money and currency

- Every amount is `{ amountMinor: integer, currency: ISO 4217 code }`.
  `$12.50` is `{ 1250, "USD" }`; `¥1200` is `{ 1200, "JPY" }`; `KWD 1.500` is
  `{ 1500, "KWD" }`.
- Each account has one currency, fixed at creation.
- Each user has a **default (reporting) currency**, USD for new installs,
  switchable at any time without rewriting the ledger.
- Cross-currency transactions record both real amounts and balance through a
  conversion account:

```
transfer $100.00 from USD Card to EUR Wallet, received €91.50

  Assets:USD-Card          -100.00 USD
  Equity:Conversion         100.00 USD
  Equity:Conversion         -91.50 EUR
  Assets:EUR-Wallet          91.50 EUR
  implied rate 0.915 EUR/USD stored on the transaction
```

- Exchange rates are exact decimals, only used to **report** foreign amounts.
  Conversion rounds half to even at the target minor unit, once, when a figure
  is computed. A missing rate is flagged, never guessed. Which day's rate
  applies is in [What an entry cost](#what-an-entry-cost).
- A payment that states both amounts says what the rate was. When an expense
  or income with a foreign amount is saved and no rate between its two
  currencies is stored for its day (quoted either way round), that implied
  rate is stored with the source `implied`. A manual rate for the same day
  always wins and replaces it. Undoing, editing or deleting the entry takes
  the rate back unless another entry on that day implied it too. Rates are
  never invented from anything else, so a currency with no payment and no
  manual rate is still flagged.
- A rate is a positive decimal string: how many units of the target
  currency one unit of the source currency buys (`0.915` turns USD into
  EUR). `packages/shared` is the only code that parses, formats or converts
  money.

### What an entry cost

Spending and income are fixed on the day they happened; what is held or
planned is converted on the day asked about
([ADR 0050](adr/0050-entry-day-rates.md)).

| Figure | Rate |
|---|---|
| Spent, income, cost of an entry: budgets' spent, spent today, cycle spent, pace, weekly review, category reports and trends, calendar, day totals, cycle reports, payday income and suggestions, average expenses, paid bills | The entry's own day |
| Balances: available, free money, net worth, savings, goals, emergency fund saved, pools, credit, outstanding IOUs | The day asked about |
| Plans: budget amounts, reserved unpaid bills | The day asked about |

An entry's cost is decided in this order:

1. **The account is in the default currency:** the exact amount that left (or
   reached) it. A price in another currency does not change it.
2. **The price is in the default currency**, paid from or into a foreign
   account: exactly the price. No rate is looked up for this or the above.
3. **Otherwise** what left (or reached) the account, at the latest rate dated
   on or before the entry's day.
4. **No rate that old, but a later one up to the day asked about:** the
   earliest later one, so a first rate added afterwards does not leave the
   spending out.
5. **No rate:** left out and flagged.

The category lines of a split, and what people owe of a split bill, share the
entry's cost in proportion, exact to the minor unit: shares round down and
the units left go to the largest remainders, ties to the earlier line. An
undo is worth exactly what it undoes. Money that comes back follows what it
reverses:

- A **refund** takes back its share of what the purchase cost, per category,
  at the purchase's effective rate. A refund into an account in the default
  currency is the exact amount that arrived.
- A **repayment or write-off** of an IOU is worth its share of what the loan
  cost, so repaying it all, in one go or in parts, gives back exactly what
  the loan took.

So 100 EUR of dinner paid from a USD card that took $110 costs $110 for
good, and a 100 EUR purchase from a EUR wallet at 1.10 stays $110 when the
rate is 1.20; the wallet's balance is what moves.

## Accounts and double-entry

Balancing accounts follow standard double-entry practice
(`Income:Salary`, `Expenses:Food`, `Equity:Opening`, `Equity:Conversion`).
User-facing accounts are assets; `receivable` and `payable` kinds hold
debts the user has recorded as accounts. What people owe the user, and what
the user owes them, sit in the `Receivables` and `Payables` system accounts
(see IOUs).

| Action | Effect on daily usable |
|---|---|
| Spend from an on-budget account | Lowers it |
| Transfer between two on-budget accounts | None |
| Transfer on-budget → off-budget (saving) | Lowers it |
| Transfer off-budget → on-budget (savings withdrawal) | Raises it; flagged |
| Savings withdrawal linked to a purchase ([Withdrawal links](#withdrawal-links)) | The linked part: none, as if savings paid the purchase |
| Income into an on-budget account | Per the extra-income policy |
| Split bill: paid $90, your share $30, $60 owed to you | Spending is $30; the whole $90 leaves the counted accounts, so the day's start drops by $60 and $30 is spent. The $60 sits in Receivables |
| Lend $50 | Lowers the day's start by $50 (like saving it); not spending |
| Someone repays you $50 | Raises it by $50; not income |
| Borrow $50 | None: the cash is reserved until it is paid |
| Pay back $50 you owe | None: the reserve is released as the cash leaves |

### Order within a day

Entries on the same date have an order, which the user can change
([ADR 0025](adr/0025-entry-order-and-time.md)). Every list
and every projection that takes entries one by one, such as budget cover
("Per line, in time order") and the money free just before an entry, uses
this one order, so what the user sees and what the figures assume never
differ.

- **Default.** A new entry goes last in its day. An edit or a restored copy
  takes the place of the entry it replaces. An undo sits right after its
  entry.
- **Rearranging.** The user moves an entry within its day. Moving it to
  another day is an edit (a change of date), not a move. A move records
  nothing: the entry, its date and its postings stay as committed; only its
  place changes, kept apart from the entry so the ledger stays append-only.
  A move on a past day can change which budget covered a shortfall then, as
  a back-dated entry can.
- **Time of day (optional).** An entry may carry the time it happened,
  HH:MM in the user's timezone. Like the date, it is part of the entry and
  changes only through an edit. A timed entry goes right after the last
  entry timed no later than it. Timed entries always stay in time order: a
  move that would break it is refused, and the user changes or clears the
  time instead. Untimed entries go anywhere. When entry times are turned
  off, existing times are still shown and kept: whatever replaces an entry
  (an edit, a split, sharing it with people) has the replaced entry's time,
  also on another day, and a time the request sends is ignored.

## Events

Every change to a ledger is an event, and the ledger is the fold of its
events ([ADR 0032](adr/0032-local-mode-event-log.md),
[ADR 0033](adr/0033-event-model-merge.md)). This section covers the parts
that are in `packages/core`, `packages/shared` and `packages/store`. Only the
append-only facts are events so far; configuration entities follow.

- **Envelope.** `ledgerId`, `eventId`, `author`, `seq` (gapless per author,
  from 1), `hlc`, `schema` (the payload version, ADR 0035), `enc` (reserved,
  always null), `type` and `payload`. The Zod schema is
  `eventEnvelopeSchema` in `packages/shared`; payloads are checked by their
  event type's own schema.
- **Hybrid logical clock.** A reading is the time in ms, a counter and the
  node (the author id). `tick` gives the reading for a local event and
  `receive` the reading after a remote one; both take `now` as input and
  never read the clock, so a reading is always after everything its device
  has seen, even when device clocks disagree or go backwards. It is encoded
  as `<12 hex ms>-<4 hex counter>-<node>`, fixed-width, so strings compare
  with plain `<` in clock order (never `localeCompare`). `receive` refuses a
  remote reading more than `maxDriftMs` ahead of `now` (default one hour)
  with `hlc.drift`, so a clock set to the wrong year cannot drag every later
  reading after it.
- **Order.** The fold orders events by (`hlc`, `author`, `seq`);
  `compareEvents` is that total order.
- **Fact events.** Four types carry the facts of the ledger, each with the
  full payload and a `schema` (`packages/shared` `fact-events.ts`). It is 1,
  or 2 for an entry with a payee, whose payload has `payeeId`; without a payee
  the field is left out. A [refund](#refunds) is 3, and an entry with a
  line the user [chose](#spread-spending) for is 4, with `spread` on that
  posting. The link from a refund to
  its purchase is not an event.
  Field names are the column names in camelCase (`impliedRate` is
  `fx_rate_implied`), and every amount is an integer in minor units with its
  currency.
  - `transaction.recorded`: an entry that is not a reversal, with every
    `transactions` column (`kind`, `occurredOn`, `occurredTime`, `createdAt`,
    `source`, `client`, `categoryId`, `note`, `funding`, `idempotencyKey`,
    `impliedRate`, `switchAccountId`, `switchBudgetGroup`, and `payeeId` when
    it has one) and its `postings`
    in order: `id`, `accountId`, `amountMinor`, `currency`, `categoryId`. A
    posting's `position` is its index. Postings are stored as written and
    never recomputed.
  - `transaction.reversed`: the same payload for a `reversal` entry, whose
    `reversesId` says what it undoes. It is its own type so the merge rule
    below finds it.
  - `transaction.replaced`: `originalId`, `replacementId` and the
    `reversalId` written in the same edit (not a column; it lets a merge
    hold the replacement back with its reversal).
  - `transaction.tagged`: the `tagIds` an entry was created with.
  - Left out because they are derived: `user_id` (the ledger id names the
    owner), a posting's `position` (its index) and every figure computed
    from postings. The entry's place within its day (`transaction_ranks`), cover
    overrides, implied-rate links, IOU, bill-payment and withdrawal-link rows
    are other entities and have no events yet.
- **Folding facts.** `foldFacts` in `packages/core` is a pure function of a
  set of events. It deduplicates by `eventId` (the earliest in the order
  stands for the rest), applies events in the total order, and returns the
  rows of `transactions`, `postings`, `transaction_tags` and
  `transaction_replacements`. A second event for one entry id loses to the
  first, an entry is replaced at most once, and tags or replacements of an
  entry that is not in the set wait until it arrives. Of two reversals of
  one entry the lowest in the order wins; the other and the replacement
  recorded with it are held back and returned as `held` for the conflict
  inbox. An event with a newer `schema`, or a payload that does not fit its
  type, throws `FactError`.
- **The event log.** Table `events` (migration 0026) holds
  the envelope plus `user_id`, with unique keys on `event_id` and on
  (`ledger_id`, `author`, `seq`). Each write path appends its event in the
  same database transaction as the rows: `appendTransaction` (every entry,
  whatever creates it: API, reconcile, import, opening balances, IOUs),
  the tag insert of a new entry and `recordReplacement`. Entries written
  before migration 0026 have no events, so the log is complete only for later
  writes. Events are append-only like the rows.
- **Deterministic ids.** Writes no person typed use
  `uuidv5(ledgerId, "<job>:<key>:<period>")` (RFC 4122, SHA-1), so
  concurrent runs on several devices produce the same id and dedupe
  ([ADR 0034](adr/0034-ledger-identity.md)). It is synchronous and uses no
  Node API.
- **Ledger id and seeding.** Every user has one ledger, with a `ledger_id`
  (a UUID, unique, on `users`); existing users were given a random v4 one by
  migration 0024. A new user is seeded by `seedLedger` in `packages/store`,
  in code rather than SQL triggers, with the starter categories, the Budget
  and Savings pools and the Buffer with its first amount. The plugin runs it with the
  local user's row, in one transaction. Every seeded id is
  `deterministicId(ledgerId, key)`, so two devices seeding one ledger agree.
  The keys are permanent, since changing one changes the id:
  `starter-category:<parent name or empty>/<name>`, `pool:budget`,
  `pool:savings`, `budget:buffer`,
  `budget-amount:budget:buffer:<effective_on>` and
  `system-account:<role>:<currency>`. Rows seeded before this keep their
  random ids, as do system accounts created before it. Seeding skips rows
  that already exist.

## Pools

A pool (ADR 0021) is a named group of accounts. It has a kind, `spending`
or `savings`, and a `countsTowardDaily` switch. Every user starts with two
default pools: *Budget* (spending, counts) and *Savings* (savings, does not).
Users may add more, such as *Emergency*.

- An account is in exactly one pool on any day. Accounts follow the
  default pool of their budget group until moved into another pool.
- A move is effective from a date and recorded as a dated row, like the
  budget switch; it changes no entry. The latest change on or before a day
  decides that day's pool, whether it is a move or an on/off-budget switch.
  A back-dated move corrects past days through the same functions.
- A pool counts toward the daily number when its switch is on and, if it is
  a savings pool, the per-user setting `countSavingsInDaily` is on too
  (default off). One switch is never enough: savings are not counted by
  accident. The Budget pool always counts.
- An account counted on a day is *on-budget* for that day in every figure:
  the daily number, spending, cycle snapshots and the account totals.
  Switching an account on or off budget moves it into the default Budget
  or Savings pool.
- A pool holding accounts cannot be archived; the default pools cannot be
  archived at all.
- **Cycle figures.** For a pool that counts today, the API gives `start`
  (what its open accounts held just before the open cycle's first entry, accounts opened during the cycle included, as in a cycle snapshot's
  opening balances, plus the income they have received since, as the cycle
  allocation's start counts it; money back for an earlier day's purchase
  counts as income here) and `left` (what they hold now, ignoring
  entries dated after today). Both read the accounts in the pool today, so
  moving an account mid-cycle never looks like spending. The paycheck that
  opens a cycle is in both, so spending is what separates them; `left`
  exceeds `start` only when money came in another way, such as a transfer
  from savings or a refund, and a "left of" bar shows full then.
  Core gives them per currency; the API converts each once at today's
  rates, and lists currencies without a rate. Both are balances, so with
  foreign accounts they can differ from the cycle allocation, whose spending
  is at entry-day rates. Pools that do not count
  (savings by default) get `cycle: null`, so savings never appear as
  usable money.

## Goals

A goal (ADR 0021: goals stay earmarks on savings) is a target amount, and
optionally a date, on one savings pool or one account in a savings pool.

- Progress is what the target holds today, folded from the ledger and
  converted to the goal's currency at the latest rate; currencies without a
  rate are left out and listed. Nothing is moved, no posting carries a goal,
  and a goal never changes the daily number.
- A pool or account has at most one active goal, so two goals never count the
  same money twice. Active goal names are unique.
- The target and currency are fixed. The name, the amount and the date can
  change. A goal is archived, never deleted; restoring it fails while a newer
  goal holds its target.
- A goal is reached when the target holds at least its amount; remaining is
  then zero, never negative.
- `monthlyNeeded` is what to put aside each month to reach the target by its
  date: `remaining` over the calendar months from today's month to the
  target's month (October to March is 5), rounded up to the next minor unit
  so the goal is never short. The target's own month counts, so a date in the
  current month asks for all of `remaining` (1 month). It is null with no
  date, once the goal is reached, and when the date is before today.

## Credit limit and due day

A credit account (kind `liability`) may carry a limit, a due day and a
minimum payment. All are **display only**: they never change a balance, the
daily number or a reminder, and a due day or a minimum payment does **not**
create a bill. A user who wants a reminder adds a bill separately. Other kinds
cannot carry any of them (`credit_only`).

- `minPayment` is more than zero, in the account's currency. It is what the
  card asks for each month, as the owner entered it; nothing derives from it.
- Any account may carry a `subtype`: free text up to 100 characters, trimmed
  (for example "debit card"). It labels the account and means nothing to the
  ledger.

- `creditLimit` is more than zero, in the account's currency.
- A debt is a negative balance, so `creditAvailable` is the limit plus the
  balance: owing 400.00 on a 2,000.00 limit leaves 1,600.00. It is not
  clamped. Past the limit it is negative, and a card in credit (a positive
  balance) leaves more than the limit. It is null without a limit.
- `dueDay` is 1 to 31. `nextDueOn` is the next date on or after the user's
  today that falls on it; a month shorter than the day uses its last day, so
  day 31 is 28 February (29 in a leap year). Today counts: a card due today
  shows today's date.
- `totals.creditLimit` and `totals.creditAvailable` sum the same set of
  accounts, the open credit accounts that have a limit, converted once to the
  default currency at today's rates (missing rates are listed). A card with
  no limit is in the owed total but in neither of these, so available over
  limit is a fair bar.

## Look of pools and accounts

Pools and accounts have an optional `colour` (a chart series role,
`series-1` to `series-8`, never a hex value) and `icon` (a key from the
category icon set). They change only how the item is drawn. When null, the
web app uses the pool's place among the open pools for the colour and the
kind's icon, and an account follows its pool.

## Budgets

A budget (ADR 0021) is a planned amount per period on an expense category,
or on a tag. A budget on a parent category covers its children. Budgets are
**virtual**: they are tied to no account, nothing is ever moved between
accounts for them, and no posting carries a budget. Spent and left are
derived from the entries every time they are read, so a back-dated entry
corrects past and present figures through the same function.

- **One budget per entry.** An entry counts toward at most one budget: a tag
  budget wins over a category budget, and a child category over its parent.
  If an entry has two tags that both have a budget, the budget planned first
  wins. Each line of a split counts by its own category; a tag budget takes
  the whole entry. A merged category counts as the one it was merged into.
- **What counts.** Spending counted by a budget is the expense side of an
  entry paid from a counted account, less its undo (an undone entry counts as
  if it never happened). Spending paid from a savings account is a withdrawal,
  not budget spending. An entry counts what it
  [cost](#what-an-entry-cost), as for the daily number, and a currency without
  a rate is left out and flagged; the planned amounts are converted at the
  rate of the day asked about. Entries that pace leaves out (linked
  bill payments, balance adjustments) do not count: a bill was already
  reserved, and an adjustment is not spending.
- **Daily or set aside.** A daily budget stays in the daily number; its
  figures only show how the month is going. A set-aside budget holds what it
  has left out of free money, so planning one lowers the daily number by its
  amount and spending inside it leaves the daily number alone. New budgets
  are daily.
- **Periods.** Each budget has an amount per period. A period is the cycle
  (default) or a calendar month (a setting). `left = planned + carried in −
  spent`. An amount changed during a period applies to all of it and to later
  periods; periods that are over keep theirs. A budget counts from the period
  that holds the day it was started, until the period that holds the day it
  was ended.
- **Ending and deleting.** Ending a budget keeps it counting for the current
  period. A budget started in the current period can instead be **deleted**:
  it is removed as if it was never planned, along with the cover overrides
  and cover-order slot that named it. Once a closed period has used a budget
  it can only be ended, so past figures never change. The Buffer can do
  neither.
- **Leftover.** At the end of a period a budget's leftover either returns to
  free money (default for daily budgets) or carries into the next period
  (default for set-aside budgets). A carried leftover is never below zero: an
  overspend is not a debt of the budget.
- **Buffer.** Created for every user; set aside and carried over, and fixed
  that way. It starts with an amount of zero, and it only holds money. Until
  an amount is planned, its zero follows the user's default currency and its
  start is their local day, so setup can choose both after sign-up. An amount
  planned in a currency that is no longer the default is kept and converted
  when read, like any amount in another currency.
- **Overspending.** A budget never goes below zero. What its own budget
  could not pay is covered (see Cover and refill); `spent` still counts the
  whole entry, less any refund, and `overflow` is the part that went past.
- **Totals and cover used.** `/v1/budgets` adds `totals`: every budget's
  `planned`, `spent` and `left` added up once in the default currency (parent
  totals are not counted again, and the Buffer adds what it holds to `left`),
  and `coverUsed` on each budget: what each other source paid of its
  shortfall in the current period, per source in cover order, leaving out
  sources that paid nothing. Spending no budget counts (loans, entries in no
  budget) has no budget to list under, so the `coverUsed` of all budgets plus
  the cover of those lines is `covered.shortfall − covered.uncovered`. The
  period is the budget period, which is a calendar month when that is the
  setting.
- **Free money** = `available − Σ held`, where `held` is what each set-aside
  budget has left, floored at zero, and `available` is counted accounts less
  unpaid reserved bills.

Example: counted $5,000, Food $900 daily with $120 spent, Travel $300 set
aside with $100 spent, $50 spent outside any budget. Available is $4,730,
Travel still holds $200, free money is $4,530, and with 22 days left the
daily number is $205.90.

## IOUs

Money owed to or by a person (ADR 0024, FR-L6). People are free-text names,
with autocomplete from earlier ones, not contacts.

- **Ledger.** Lending posts to the `Receivables` system account (one per
  currency), borrowing to `Payables`, one posting per person. A split bill is
  one entry: the paying account pays the whole bill, the user's share is an
  expense in its category, and each other person's share is a receivable
  posting naming them. A repayment posts against the same accounts and names
  the IOUs it settles, and by how much, so postings still balance per
  currency. Entries stay `transfer` (lend, borrow, repay) and `expense`
  (split) in the ledger; the `ious` and `iou_settlements` tables say who owes
  what.
- **Entering.** The amount entered is the whole payment, as the bank shows
  it. Each person's share starts as an even split of the bill between them
  and the user (odd minor units stay with the user) and can be changed; the
  user's own share is what is left. When people owe all of it, the entry is
  a loan, not a split, and nothing is spending.
- **Splitting a logged expense.** A live expense in one category, in the
  account's currency and tied to no IOU, can be split with people after it
  was recorded. It is undone and replaced by one IOU entry with the same
  account, amount, date, note and tags, so the account's balance does not
  move; the own share keeps the expense's category unless another is chosen.
  The IOU entry is recorded as an edit of the expense, not a delete of it,
  so its withdrawal links follow while they fit the own share, and are
  dropped with a notice otherwise ([Withdrawal links](#withdrawal-links)).
- **Owed to the user** lowers free money from the day it is lent (the cash is
  gone, as with a transfer to savings) but is never spending: it is not in
  `spent_today`, not in `cycle_spent` or pace, not in the weekly review and not
  in category reports. Only the user's own share of a split bill is spending.
- **Cover.** What was lent is covered like a shortfall (free money, then the
  Buffer, then budgets, see Cover and refill), as spending counted by no
  budget. A repayment is a refill against the loan: it restores what the loan
  took from budgets in reverse order, never more than was taken or repaid,
  and the rest is free money again. It is worth its share of what the loan
  [cost](#what-an-entry-cost), so the two agree, and flagged when there is no
  rate. A refund of the expense share never
  refills a loan's cover, and a repayment never refills the share's.
- **Owed by the user** is reserved like a bill from the day it is recorded
  until it is paid: `available` is also reduced by the Payables balance, so
  borrowing leaves free money where it was, and paying it back releases the
  reserve as the cash leaves, with no effect on spending.
- **Settling.** A repayment names every IOU it settles with an amount of at
  most what is left, all one way and in the paying account's currency. An
  IOU is settled when nothing is left. A repayment that names a person but no
  IOU settles that person's oldest open IOU first (by the day it was
  recorded), the surplus going to the next one; more than they owe in total is
  refused. Undoing a repayment owes the amount again; an entry that lent or
  borrowed cannot be undone while a live payment settles it, and cannot be
  edited (undo it and record a new one). Restoring an undone lend or borrow
  brings its people back as new IOUs; restoring an undone repayment or
  write-off settles the same IOUs again, and is refused if one has since been
  undone or paid.
- **Overpaying.** A round-up or a tip can make a payment more than the IOUs
  take. The request then gives the whole payment (`paid`) and a category
  (`surplusCategoryId`); the IOUs are settled as above and the surplus is its
  own entry on the same day: income from a person who pays the user, an
  expense when the user pays. It is not a repayment, so it never refills
  budgets, and undoing the repayment leaves it (delete it like any entry).
  `paid` below what the IOUs take, or without a category, is refused.
- **Entries.** Every lend, borrow, repayment and write-off is an entry of its
  own, dated today unless another day is chosen; a repayment or write-off
  cannot be dated before the IOU it settles. Each can be undone right after it is saved and deleted later like any
  entry, which posts its undo; restoring brings it back as above. An IOU
  lists its live repayments and write-offs, settled ones included, and
  deleting an IOU deletes the entry that recorded it, with every person and
  any own share on that entry.
- **Due date and write-off.** An IOU may have a due date, and is overdue the
  day after it. Allotr *offers* to write off a debt to the user from `due date +
  iouWriteOffAfterDays` (default 90; the day it was recorded when there is no
  due date), the day `writeOffOfferedOn` reports, and reminds then. The user
  may write one off at any time. The remainder becomes an expense in a chosen category through
  Receivables. No cash moves, so it is not spending against the day and not
  covered, but it is an expense for category reports, and it lowers net
  worth. Reminders come with the scheduler (ADR 0024).
- **Net.** The list's `totals` carry `owedToMe`, `owedByMe` (each currency
  converted once to the default currency) and `net = owedToMe − owedByMe`,
  negative when the user owes more.
- **Net worth** counts receivables and payables by their sign.
- **Consistency.** For every currency the Receivables balance equals what the
  IOUs owed to the user have outstanding, and Payables equals what the user
  owes. All figures are computed from the ledger and these rows on read.

## Cover and refill

When spending passes what its budget has left, the shortfall is **covered**
automatically (ADR 0021), so an unplanned cost never leaves "where did the
rest come from" unanswered. Cover is computed from the ledger, the budgets and
the cover order each time it is read; it is never stored, and no money moves.

- **Cover order.** One list the user orders by dragging: by default free
  money, then the Buffer, then the other budgets in the order they were planned
  (a new budget is used last). Bills are never used. A budget a shortfall comes
  from is never the budget that overspent.
- **Per line, in time order.** A line first takes what its own budget has
  left. The shortfall goes down the cover order. Each source gives at most
  what it has: a budget its left (never below zero), free money what was free
  just before the entry, less what the entry already cost it. That is what
  the counted accounts hold after the entry, at today's rate, plus what the
  entry [cost](#what-an-entry-cost), so an entry is only short for what it
  left the accounts short, however rates moved since. What no source
  covers is *uncovered*: the daily number goes negative and the overspend
  policy applies (default: carry the deficit). Spending counted by no budget
  is all shortfall and goes down the same order.
- **Effect on the daily number.** Paying from free money, or from a daily
  budget (which sits inside free money), lowers the daily number. Paying from
  a set-aside budget's hold, including cover taken from a set-aside budget or
  the Buffer, does not: that money was already held out.
- **Identity.** For every line: own part + what the sources covered +
  uncovered = the line's amount.
- **Override.** The user may change the split of an entry's cover later. The
  choice is a setting on the entry (`cover_overrides`), not a ledger entry: the
  entry stays as recorded. Core caps each requested source at what it had, and
  any shortfall left goes down the cover order, so an override can never
  create money.
- **Refill.** Money coming back against an entry (a refund, an IOU
  repayment, see IOUs) restores what that entry's cover took from budgets, in
  reverse order, never more than was taken; the rest goes to free money. A
  refund also lowers the `spent` of the budget the entry counted for, never
  below what the entry cost: a $30 grocery entry refunded $10 shows $20
  spent. What went past the budget (`overflow`) is taken back first, so the
  budget's own part only shrinks once that is gone. Spent plus refunds is the
  net expense. An undone entry is simply gone: neither it nor its cover
  counts.
- **Refunds and periods.** A [refund](#refunds) into a counted account refills
  as above when it is dated in the same budget period as its purchase. In a
  later period nothing already counted changes, and `spent` of the current
  period stays. A budget that carries over gets back what it gave the purchase;
  a budget that does not gets nothing, and the money is free. A refund into an
  account that does not count refills nothing. Two examples, monthly periods:
  a daily Food budget of 300 that does not carry, 30 spent in March and
  refunded in April after 5 April spending, shows April spent 5 and 295 left;
  a set-aside budget of 300 that carries, 200 spent in March and 50 refunded
  in April, shows 450 left and nothing spent.
- **Preview.** Before saving, the log panel asks what an entry would take
  (`POST /v1/budgets/cover-preview`). Cover that reaches a set-aside budget or
  the Buffer, or is uncovered, is shown in a warning colour and needs a second
  tap to save.
- **Covered this period.** The status reports, for the current period, the
  total shortfall that needed cover and how it was covered, so cover stays
  visible.

Example: Food $900 is spent, free money is $10, the Buffer holds $200. A $50
grocery entry takes $10 from free money, $40 from the Buffer, and the Buffer
shows $160. Had the Buffer been empty, $40 would be uncovered and the daily
number would go negative.

## Payday plan and insights

All of these are computed from the ledger and settings when read.

- **Pay yourself first.** The setting `payYourselfFirst` is a fixed amount or
  a share of the paycheck (in hundredths of a percent). The savings line comes
  first in the payday sheet: a fixed amount never exceeds the paycheck, and a
  share is rounded down so the plan never promises more than there is. It
  becomes one transfer to a savings account when the sheet is confirmed.
- **Bills.** What the cycle's bills take: what is still reserved for them, as
  the daily number reserves it, plus every due date paid since the cycle
  opened, at the amount it took (or the bill's amount when it was marked paid
  without an entry). Parts add up, and each amount counts once
  ([Bill parts](#bill-parts)). Each due date counts once, in the cycle that gave its
  money: a skipped one, one paid before the cycle opened and one paid from
  savings count nothing. What is reserved is converted at today's rate, what
  was paid at the rate of the day it was paid. `income = savings + bills +
  toPlan`, and `toPlan` is below zero when savings and bills are more than the
  paycheck. The sheet then says by how much the plan passes the paycheck.
- **Payday sheet.** After the savings line and the bills, each budget in use is
  prefilled with this period's plan, or, when it has none, with the
  suggestion. Every
  expense category without a budget that has been spending is offered with a
  suggestion. A suggestion is the average spending of the category per cycle
  over up to the last three closed cycles, each entry at what it
  [cost](#what-an-entry-cost), rounded down. Linked bill payments, and refunds of them, are
  left out as budgets leave them out. Confirming sets the amounts from the current
  period on and plans the new budgets. Repeating the confirmation moves no
  second transfer: it carries an idempotency key for the cycle.
- **Emergency fund.** Target = `emergencyMonths` (3 by default) times average
  expenses per cycle over the same history, bill payments included; the usual
  three and six months are reported too. Saved = accounts that do not count toward the daily number.
  Progress is saved over target, capped at 100%. Without a closed cycle there
  is no history and the target is zero.
- **Net worth.** Every account, savings included, converted to the default
  currency at the rate of the day, with debts, receivables and payables
  counted by their sign. A daily series comes from one pass over the ledger
  and agrees with the figure for each day.
- **Weekly review.** The seven days ending today against the seven before,
  the three biggest categories, the daily figure, free money and where the
  budgets stand. Spending counts as for budgets: paid from counted accounts,
  without linked bill payments and balance adjustments, which have a line
  of their own.
- **Savings rate.** A cycle's change in savings over its earnings (income
  of class `earned` or `passive`, [Income classes](#income-classes)),
  in hundredths of a percent, rounded half to even (`savingsRate` on cycle
  summaries). It is negative when savings fell and null when the cycle had no
  income. The web app only formats it.

## Calendar

`calendar(view, from, to, today)` gives one row per day. `spent` is the
pace spending of the day (linked bill payments, balance adjustments and
outside-funded expenses are left out, as in the cycle charts), in the default currency as each
entry [cost](#what-an-entry-cost), and null after today. `heat` is `ceil(4 * spent / peak)` clamped to
1 to 4 for a day with spending, 0 for none, where `peak` is the most spent on
one day of the range. Bills are the due dates of each bill with whether that
due date was paid, skipped ones left out; payday is the day a paycheck opened a cycle and the open
cycle's expected payday; IOUs are unsettled ones by due date. A range is at
most 62 days.

## Daily usable

```
days_left        = max(1, cycle_end − today)          # today counts, payday doesn't
available(d)     = on_budget_balance(end of d) − unpaid_reserved_bills(d) − owed_by_me(d)
start_of_day     = available(today) + spent_today
today_allowance  = start_of_day / days_left
left_today       = today_allowance − spent_today
live_daily       = available(now) / days_left
```

- `on_budget_balance` is the balance of the counted accounts (see Pools).
  `owed_by_me` is what the user owes people (see IOUs), reserved like a bill.
- `spent_today` of a split bill leaves out what people owe back.
- The daily-number mode decides what is divided. With budgets, the default
  *free money* mode replaces `available` by `free = available − held`, and
  spending paid out of a set-aside budget's hold is neither part of the start
  of the day nor of `spent_today`, since that money was never in the daily
  number. *Counted − bills* keeps the formulas above and ignores budgets.
  *Daily budgets left* divides what the daily budgets have left, and only
  spending in those budgets counts against it. Without budgets the Buffer is
  empty and the first two modes give the same figures as before.
- "Today" is the user's local calendar day (home timezone by default).
- `today_allowance` is derived by entry date, not stored. A back-dated entry
  logged this morning corrects today's figure.
- The start of the day counts everything dated today except spending, so a
  paycheck that lands today is in today's allowance.
- `spent_today` is the on-budget side of today's entries that reach an
  Expenses account, less any undo. Moving money to savings lowers the
  allowance itself instead.
- [Spread](#spread-spending) lines are left out of `spent_today` too.
- Payments linked to a bill, and their undos, are left out of
  `spent_today` (and so out of `start_of_day`), the same entries pace
  leaves out. The bill's reserve already left `available`, so paying it
  changes neither `today_allowance` nor `left_today`.
- A [refund](#refunds) of a purchase dated the same day lowers `spent_today`
  (and `cycle_spent` and `pace_spent`) by its part, never below what the
  purchase counted: spending 30 and getting 10 back the same day is 20 spent.
  Any other refund is money coming in, like income dated today: it is in
  `available` and in the start of the day, and `spent_today` does not move.
  With 22 days left, 220 back for a purchase of last week raises today's
  allowance by 10, not by 220.
- Overspending today lowers tomorrow's allowance automatically.
- Daily figures round down, so they never promise more than is there; the
  spare minor units show up in later days.
- Accounts and bills in other currencies are converted to the default
  currency, each currency's total once, with the latest rate dated on or
  before the day (quoted either way round). A currency without a rate is
  left out and flagged. Spending is not summed this way: `spent_today`,
  `cycle_spent` and `pace_spent` add up what each entry
  [cost](#what-an-entry-cost). The identities above hold in the default
  currency.
- A bill is reserved from the day its cycle opens until the day it is
  paid or skipped, less any [parts](#bill-parts) paid toward it; payments name
  the due date they pay. A payment mark is not a
  ledger entry, but it always comes with one, so the reserve and the
  balance move together. Paying either records the entry, an expense of
  the amount paid from the bill's account under the bill's category and
  dated the day paid, or links an entry already in the ledger: one in
  effect that took money out of the bill's account and pays no other due
  date, whose date the payment then takes. Undoing the mark reserves the
  bill again; it undoes an entry it recorded, and keeps one it linked (a
  recorded one too, when only unlinking). Marks made before this rule may
  have no entry and stay as they are. A mark with an entry stands only while
  that entry does ([A mark and its entry](#a-mark-and-its-entry)).
- A due date left open **carries over**: it stays reserved, and due, in
  every later cycle until it is paid or skipped, and several months of one
  bill add up. Only due dates from the bill's *carry-over day* on do this,
  as older ones may have been paid without a mark: the day the bill was
  added, or, for a bill that was there before carry-over, the last day
  something was recorded. The open cycle's own due dates are reserved
  whatever that day is. Resuming a paused bill moves the carry-over day to
  today, so the due dates missed while it was paused stay gone. Changing its
  amount or [schedule](#bill-schedules) does not move it.
- When a bill is due is its [schedule](#bill-schedules). A weekly bill has
  several due dates in a cycle, and each is reserved, paid and skipped on its
  own; a yearly one is reserved only in the cycle it falls due in.
- While payday is overdue the open cycle reserves one day further each day,
  as the cycle runs: a due date past the expected payday is reserved from
  the day it falls due. Before payday, a bill due on payday belongs to the
  next cycle.
- A due date that will not be paid can be **skipped**, and the skip taken
  back. From the day it is skipped it is neither reserved nor due; the days
  before still show it reserved. A skip is not a payment. A paid due date
  cannot be skipped, and a skipped one cannot be paid until the skip is
  taken back.
- A bill may have a **price** in another currency than its account's, such
  as a subscription priced at $12.50 and paid from a THB account: the
  card's rate and fees change what each month takes. Such a bill reserves
  what the latest payment for an earlier due date took from the account,
  or its own amount, an estimate, until a payment has taken one. The price is shown, never
  converted into the reserve, and the paying entry records it as its
  foreign amount (FR-X3).
- A bill is *due* once a reserved due date is today or past and it is
  neither paid nor skipped; the Today view lists it until it is.
- `cycle_spent` is `spent_today`, with spread spending in it, summed from the
  day the cycle opened through today, each entry by the budget groups of its own day. Paying a bill
  counts as spending, because the reserve is released at the same time.
  A balance adjustment is never spending, here or anywhere.
- `pace_spent` is `cycle_spent` without [spread](#spread-spending) lines and
  without two kinds of entry, and without their undos: a payment linked to a bill's payment mark (the bill was
  already reserved) and an outside-funded expense
  ([Funding](#funding)). Both still lower `available`, as an adjustment
  does. A bill payment that is not linked to its mark still counts. The Today view's
  pace bar sets `pace_spent / (pace_spent + available)` against the share
  of the cycle's days gone, so paying a bill or reconciling never makes the
  pace look worse.
- **Pace difference.** `paceDiff` on `/v1/today` is the even pace by the end
  of today less everything spent so far, `pace_spent` plus what was
  [spread](#spread-spending): positive is under pace, negative over, zero on
  pace. The even pace divides everything there was to spend, that spending plus
  `available`, evenly over the cycle's days. So a purchase moves it the same
  way whether it was spread or not, and big purchases cannot hide behind a good
  day-to-day figure. It is rounded down, and is exactly the `pace` less the
  `cumulativeSpent` of today's row in `/v1/cycles/{openedOn}/days`, so the
  figures on screen agree. `days` runs to payday, or through today while payday
  is overdue.
- **The pace of one day.** `dailyPace` on each row of the days is what
  day-to-day spending (`spent`) is held against: that day's part of the even
  pace, less each spread amount in equal parts over the days from its own to the
  last. A day is over the pace when it cost more than it. A spread purchase
  never moves the days before it.
- **Back on pace.** When spending is over the pace, `catchUp` on `/v1/today`
  says what to keep to each day from tomorrow to be back on it: the pace less
  `over / days`. Afterwards a day is worth as much as the even pace again. It
  takes 7 days, or more when a day would otherwise fall below half the pace,
  and never goes past the cycle. When tomorrow's daily number is no more than
  that, the plan is to keep to the daily number until payday (`byNumber`). It
  is null when spending is not over the pace, or no day or money is left. It is
  advice: no other figure reads it.

  Example: 100 a day, 210 over the pace, 20 days left after today. 210 / 7 is
  30, so 70 a day for 7 days.
- **Allowance change.** `allowanceChange` on `/v1/today` is today's
  `todayAllowance` less the allowance the same projection gives for
  yesterday (`dailyFiguresOn` at yesterday's date): positive means today's
  number is higher. It is null on the first day of the ledger.
- **Spending forecast.** Each row of `/v1/cycles/{openedOn}/days` carries
  `forecast`, `forecastLow` and `forecastHigh`: from today's row on, where
  `cumulativeSpent` is heading, with an 80% range. Today's row equals
  `cumulativeSpent` in all three so the line starts on the real one; rows
  before today are null. The model is the usual short-horizon cash-flow
  forecast for daily outflows:
  1. *History.* Daily pace spending over the 42 full days before today,
     reaching back into earlier cycles but not before the ledger's first
     entry. Today's partial day counts only when there is no full day yet.
  2. *Winsorizing.* Days below the 5th or above the 95th percentile
     (nearest rank) are clamped to it, so one large purchase does not set
     the rate. With fewer than 20 days nothing is clamped.
  3. *Weekday profile.* With at least 28 days, each weekday's mean over the
     overall mean is a factor, pulled toward 1 by two pseudo-observations
     and scaled to average 1. Otherwise every factor is 1.
  4. *Level.* Simple exponential smoothing of the weekday-adjusted series
     with a 7-day half-life (α = 1 − 2^(−1/7)), started from the mean of
     its first week.
  5. *Path.* Each later day adds `max(0, level × that weekday's factor)`;
     `forecast` is the running total, rounded down.
  6. *Range.* σ² is the mean squared one-day-ahead error. After h days the
     total's variance is σ²·(h + h²·α/(2 − α)); the bounds are ±1.2816 σ
     (80%, two-sided), the lower one rounded down, never below today's
     figure or an earlier day's bound, the upper one rounded up.

  It reads only the user's own spending, not bills still to come.

Example: on-budget $1,800 after bills are reserved, 31 days left → $58.06/day.

## Spread spending

An expense line counts against its day or is *spread*
([ADR 0054](adr/0054-spread-spending.md)). Spreading suits
the odd larger purchase:

- A spread line is left out of `spent_today`. `available` has dropped by it
  all the same, so it lowers `start_of_day`, and with it `today_allowance`, by
  its share for each day left. `left_today` falls by that share, not by the
  whole price.
- Only the day it shows on changes: `available`, `free`, budgets, `live_daily`
  and the next day's allowance are the same either way. On the last day before
  payday there is one day to spread over, so it takes the whole price.
- It is left out of `pace_spent` and the forecast's history, like a paid bill,
  but the pace difference counts it.
  `cycle_spent`, budgets, category reports, the calendar and the weekly review
  count it in full.
- What a set-aside budget's hold pays was never in the daily number. Only the
  rest of the line is spread.
- A refund dated the day of its purchase follows the purchase's line: it
  lowers what is spread. Any other refund is money coming in, as always.
- `/v1/today` has `spreadToday` and `cycleSpread`, and the cover preview has
  the `allowance` before and after, with its `change`.

**Who decides.** What the user chose for the line (`postings.spread_choice`),
else its category as it is now: its own `spread`, else its parent's, else
against the day. So a change to a category reaches every entry in it that the
user did not choose for, in closed cycles too; moving or merging a category
does the same. An edit that does not say keeps the choice, and `null` takes it
back. Undo, restore and revert copy it. A payment of a bill and an
outside-funded expense do not follow their category: neither was in the day's
spending. Income and transfers cannot be spread. In a split bill only the user's own share can.

Example: 6,600 to spend with 22 days left is 300 a day. A spread purchase of
500 makes it 277 (6,100 / 22, rounded down), all of it still left today.
Against its day, it would leave today at −200, and tomorrow at 290
(6,100 / 21) either way.

## Matching a bill payment

A bill payment logged as a plain expense counts twice: the expense lowers
what is available and the bill stays reserved. With 1,000 on budget, a 200
rent reserved and the 200 logged by hand, available reads 600 until the entry
is linked to the due date, and 800 after. The app **suggests** such a link and
never makes it: the user confirms, or turns it down, and a turned-down pair of
entry and due date is not suggested again ([ADR 0047](adr/0047-bill-payment-matching.md)).

**Candidates** are live expenses with the user's own share in a category, not
dated ahead of today, that are not a refund or refunded, not a balance
adjustment, and tied to no bill or savings withdrawal. **Due dates** are the
open ones (neither paid nor skipped) of active bills that the current cycle
reserves, late ones of earlier cycles among them, or that fall within
`MATCH_DAYS_EARLY` days ahead.

An entry matches a due date when all of these hold:

- it took money from the bill's account;
- its date is from `MATCH_DAYS_EARLY` = **7** days before the due date to
  `MATCH_DAYS_LATE` = **31** days after it;
- and either the note or payee is the bill's name (case and spacing ignored)
  and the amount is **close** to what the due date reserves, or the category is
  the bill's and the amount is **exact**.

Close is within `MATCH_CLOSE_PERCENT` = **10** % of the reserve. For a bill
whose amount varies (one with a price) close also serves as exact. The amount
alone is never enough.

| Rent 200, due 5 March, paid from Everyday, category Housing | Suggested |
|---|---|
| 200, note "rent", 26 February to 5 April | yes |
| 220 or 180, payee "Rent" | yes, within 10 % |
| 200, category Housing, note "March" | yes |
| 201, category Housing, no name | no: not exact |
| 200, note "rent deposit", another category | no: the name is not the bill's |
| 200, nothing else in common | no: the amount alone |
| 200, note "Rent", from another account | no |
| 200, note "Rent", dated 6 April | no: too late |

Each entry gets at most one suggestion and each due date at most one. A match
by name goes before one by category, then the nearest due date, then the
oldest open one, then the exact amount; dates and IDs settle the rest.

A part-paid due date is matched by what is left of it. Parts and combinations
are never guessed: the user says so ([Bill parts](#bill-parts)).

**Limits.** An entry from another account than the bill's does not pay it.

### A mark and its entry

A mark that links an entry counts only while that entry is in effect:

| What happens to the entry | The mark |
|---|---|
| Edited, or reverted to an earlier version | moves to the new version, if that one took money from the bill's account or from the account the old one did; else the due date is open and the edit says so |
| Shared with people (an IOU) | moves to the split bill that replaces it |
| Changed to a transfer from the same account | moves, as a transfer can pay a bill |
| Changed to another account or to income | the due date is open |
| Deleted (undone) | the due date is open |
| Restored | counts again, unless the due date was paid or skipped meanwhile |
| Refunded | stays paid ([Refunds](#refunds)) |

Unlinking keeps the entry and opens the due date.

## Bill parts

A due date may be paid by several entries, and one entry may pay several due
dates, of one bill or several ([ADR 0051](adr/0051-bill-parts.md)). Each
payment either settles its due date outright or states an amount toward it.

A due date is **open**, **part-paid** or **settled**.

- Paying or linking one entry to an untouched due date settles it whatever the
  amount, as before: 58 settles a 64 estimate.
- A payment is a **part** only when the user says so. Rent 1,380 with a part of
  700 leaves 680 reserved, due, and late when it is late.
- It is settled once the parts reach the amount due, when a later payment is
  not marked as a part, or when the user says the parts were all of it.
  Paying more than is left settles it.
- The amount due of a settled due date is noted: changing the bill later does
  not reopen it. While it is part-paid it follows the bill's amount or
  estimate, and lowering that to what was paid settles it. The bill's currency
  cannot change meanwhile.
- A part-paid due date cannot be skipped. A schedule change keeps it, as it
  keeps a paid one.

**One entry, several due dates.** Each gets an amount above zero, the bills
share one account, and the amounts add up to exactly what the entry took from
it; anything else is refused. Recording such a payment makes one entry with a
line per category. Linking an existing entry leaves its categories alone. The
entry counts as bill payment as a whole.

**Undo.** Each part opens again on its own: deleting one entry reopens what it
paid. Undoing from the bill takes back every part of the due date, or one
entry's share of it; an entry that paid several due dates opens them all. An
entry the mark recorded is reversed, a linked one stays. Deleting a bill that
shared an entry leaves the other shares, and the whole entry still counts as
bills.

**Editing an entry** that paid a share keeps the share while the total stays
the same. An entry with one share carries it with the new amount. An entry
with several whose total changed pays none of them: the edit says so, and a
revert brings them back.

**Figures.** What is reserved for a due date is the amount due less what its
standing payments stated, so paying a part lowers available and the reserve by
the same amount. Every view of bills (today, calendar, timeline, reminders,
payday plan, allocation) shows what is left of an open
due date. What was paid converts at the rate of its day, what is still
reserved at today's ([ADR 0050](adr/0050-entry-day-rates.md)). A default price
is recorded only when a payment settles a due date on its own.

## Bill schedules

A bill is due every N weeks (N up to 52), months (up to 36) or years (up to
10), from a first due date; none fall before it
([ADR 0046](adr/0046-bill-schedules.md)).

- **Weeks** step exactly 7 × N days from the first date.
- **Months and years** keep the wanted day of the month and use the last day
  of a shorter one, without drifting: 31 January, 28 February, 31 March. A
  yearly 29 February is 28 February in common years.
- They are calendar dates; `core` reads no clock or time zone for them
  (`scheduleDates`, the one function every figure and list uses).
- **Changing** the schedule or the due day keeps what is open. Due dates up to
  today, and through the last one already paid or skipped, stay as they were:
  open ones stay reserved, payable and skippable. The new schedule applies
  after them. A calendar month that already had a due date gets no second one
  from a schedule in months or years.
  - Rent due on the 5th and unpaid, changed to the 25th on 10 March: 5 March
    stays to pay, and the next due date is 25 April.
  - The same change on 3 March: the 5th becomes 25 March.
  - Changed to the 25th on 3 March with 5 March already paid: the payment
    stays, and the next due date is 25 April.
  - Changed from the 30th to the 2nd on 5 July: July's new day has passed and
    the old one had not come, so July has none; the next is 2 August.
- A bill due every month on one day, as all were before schedules, is stored
  and exported as its day alone.
- Saving a little each cycle toward a yearly bill is not built in.

## Recurring entries

A template for an income (account, amount, category, and optionally a note,
payee and tags) or a transfer (two accounts, the amount, and what arrives when
the currencies differ) with a schedule like a bill's ([Bill
schedules](#bill-schedules)) and a mode
([ADR 0048](adr/0048-recurring-entries.md)). Repeating expenses are bills.

**Nothing expected is money.** Until a due date is logged it changes no
balance, daily number, budget, report or forecast, and no predicted payday.

| Mode | On a due date |
|---|---|
| `remind` (default) | It waits in "needs attention" and the reminder feed until it is logged (amount and day can be changed) or skipped. |
| `auto` | The scheduled job records it, dated the due date. |
| `off` | Paused: nothing waits. Resuming starts from that day. |

- **Due dates count from the day the template was added**, resumed or, for
  auto-posting, switched to `auto`. Earlier ones are not posted.
- **Auto-posting** records each date at most once, with the deterministic id
  and idempotency key of `recurring:<id>:<due date>`. It looks at the last
  `AUTO_CATCH_UP_DATES` = **3** due dates; older open ones are reminders.
- **Not auto-posted:** an income in a paycheck category, a transfer between
  currencies, a template with an archived account (which also cannot be
  logged), and any date that was ever logged, skipped, held back, undone or
  unlinked. A change that would make an `auto` transfer cross currencies is
  refused; one that is stored anyway, as an imported bundle can bring, is held
  back and its dates are asked for, like an imported paycheck template.
- **A template** can change; open dates log what it says now, and logged ones
  stay. A new schedule keeps open due dates, as for bills. Deleting it keeps
  the entries. Merged categories and payees are followed; a category a
  template uses is in use.

### Already logged

An entry covers a due date when it has the same kind, the same accounts and
currency, an amount within `MATCH_CLOSE_PERCENT` = 10 %, a date no more than
`MATCH_DAYS_EARLY` = 7 days before and `MATCH_DAYS_LATE` = 31 days after it,
and, for income, the same category, or a note or payee spelled like the
template's. A short schedule narrows the window: at most half the time to the
next date before, and short of the whole time after. An entry covers one date
at most. Adjustments, bill payments and entries that already log a date do not
count.

| Interest 12, into Everyday, category Other income, monthly on the 15th | Covers 15 March |
|---|---|
| 12, category Other income, 14 March | yes |
| 13, note "Interest" (the template's), another category, 2 April | yes |
| 12, another category, no name | no: the amount alone |
| 12, into another account | no |
| 15, category Other income | no: not close |

A covered date is not auto-posted; it waits with "logged?" and the user links
the entry, logs another anyway or skips. A link follows the entry as a bill
mark does ([A mark and its entry](#a-mark-and-its-entry)): deleting the entry
opens the date, and an edit that changes the kind or the accounts does too.

## Statement import

A CSV, OFX or QIF file from a bank is added to **one open account** of a ledger
in use (FR-I8, [ADR 0049](adr/0049-statement-import.md)). Every row is shown
first; nothing is written until the user confirms, and then all of it is
written in one database transaction or none of it is.

### Reading the file

| | |
|---|---|
| CSV | Comma, semicolon or tab, quoted fields, with or without column names. One signed amount, money in and money out, or an amount with a debit or credit marker. |
| OFX | 1.x (tags may be unclosed) and 2.x (XML); bank and card statements. `FITID` is the bank id. |
| QIF | Bank, cash and card sections. A split line is one entry with its total. |
| Encodings | UTF-8, UTF-16 with a byte order mark, Windows-1252. |
| Limits | 2 MB, 5,000 rows, 50 columns, 2,000 characters a field; a description is cut at 500. |

Amounts are parsed from text to minor units, never through floating point. The
columns of a CSV are proposed and confirmed by the user once, then remembered
for files with the same columns into the same account. Day or month first, and
the decimal mark, are asked when the file does not show which. A file that
states another currency than the account's, or holds several accounts, is
refused. A line that cannot be read is listed with its number and reason and
does not stop the others.

### What is already there

A row is compared with what every entry in effect did to the account: the sum
of its postings there, whatever the entry's kind. A transfer, a split, an IOU,
a refund and an auto-posted recurring entry all count; the opening balance and
[balance adjustments](#balance-adjustments) do not. In this order:

1. **Imported before.** The row's key is stored for this account. Certain, left
   out. If its entry has since been deleted, the row is shown as *undone* and
   left out, and the user can include it.
2. **Zero, or dated after today.** Left out.
3. **Already logged.** An entry with the same amount in this account, dated at
   most **4 days** away, that nothing shows to be another transaction (below).
   Rows and entries are paired one to one, nearest first. The user can say it
   is a different one; otherwise confirming stores the row's key on that entry
   too.
4. **Left out, unless the user includes it:** a bank id that an earlier line of
   the same file already used, a date before the account's opening day, or a
   date on or before its last reconciled day.
5. Otherwise **new**.

A key is the bank's id, or without one a fingerprint of date, amount and
description together with its count in the file, so two equal rows on one day
are two entries and an overlapping file adds neither again. It is stored with
the row's own date, stays with its entry through edits, reverts and restores,
and an entry may have several.

**A row the bank has changed.** Banks reword a payment once it clears, and
some number it anew on every download. An entry that has keys of the row's
kind, none of them in this file, is:

- another transaction, when no key's date is within the file's first to last
  row dates: the file does not cover it;
- possibly this row, worded or numbered otherwise, when a key's date is inside
  that range: the file should hold the old row and does not. The distance is
  measured from that date, and the review says the wording differs. On the
  file's first and last day, which a download may hold only part of, only a
  row of that same day can be the changed one.

Example. The user typed 4.50 on 3 March. A statement has two rows of 4.50 on
5 March: the first pairs with the typed entry (2 days), the second is new.
Importing that file again finds both keys and adds nothing. A later download
that calls the second one something else finds it as already logged. A file
that starts on 7 March and has 4.50 on the 8th adds it: it does not cover the
5th.

### What is recorded

An expense or income per row, dated as the file says, with the description as
its note ([ADR 0044](adr/0044-payees-and-notes.md)), no payee, and source
`import`. An expense or income needs a category: the one an earlier entry with
that note used, else the user chooses, for one row or for all rows that read
the same. Income is never suggested into the paycheck category; a user who
chooses it is told it starts a cycle.

A row can instead be a **transfer** with another open account of the same
currency. When that account already holds the opposite amount as a plain
expense or income within 4 days, it is offered: taking it edits that entry
into the transfer, keeping its date, note and tags. Importing the other
account's statement then finds the transfer as already logged.

A statement's **closing balance** is shown beside the balance the account would
have on that day, with the difference. No adjustment is made. Bills and
recurring entries see imported entries through their usual suggestions; the
import links nothing.

### Undo

An import is undone as a whole: its entries are deleted, and an entry it turned
into a transfer goes back. An entry changed since stays, and so does one that a
later repayment or refund depends on; the message counts them. The keys the
import stored are forgotten, so the file is new again and can be imported
another way. Entries that stay keep theirs, and so does one deleted on its own
before the undo, which is still shown as undone.

## Cycles

- A transaction in a *paycheck* income category opens a new cycle and closes
  the previous one with a snapshot (opening balances, income, allocation,
  spending by category, leftover, savings net change).
- `cycle_end` is the next payday predicted by the *payday rule* (see
  Policies; by default the configured day of month, shorter months using
  their last day), overridable at any time. From payday
  on, until a paycheck arrives, the cycle extends day by day; the day after
  payday it shows "payday overdue".
- A paycheck up to three days before payday opens the next cycle early, and
  that cycle runs to the payday after the one it came early for; one
  earlier in the cycle adds to it. Undoing a paycheck merges its cycle back.
- **A paycheck opens its cycle at its place in the day** ([ADR
  0039](adr/0039-cycle-cut-at-paycheck.md)). On the day a paycheck opens a
  cycle, entries ordered before it (the order in "Order within a day")
  belong to the cycle it closes; the paycheck and every entry after it
  belong to the new one. Every other day stays whole. Consequences:
  - The closed cycle's last day is the paycheck day (covered only up to the
    paycheck), and `lastDay` says so. Payday appears in both cycles' day
    rows, each with its own part; the closed cycle's row has the whole
    budget as its pace.
  - Opening balances of the new cycle, and the closed cycle's closing
    balances and leftover, are the balances just before the paycheck.
  - On payday, today's spending, cycle spending and the start of the day
    count only entries from the paycheck on, so the start of the day is
    free money just before the paycheck plus the paycheck.
  - An undo goes with the entry it undoes, so a pair never splits across the
    cut. Budget periods that follow the cycle, category and payee reports
    and the pool and allocation start figures split the same way.
  - Only the paycheck that *opens* a cycle cuts it. A second paycheck that
    adds to the open cycle, and undoing a paycheck, keep their rules. The
    first cycle has nothing before it to cut.
  - Moving an entry across the paycheck changes both cycles' figures but is
    not an amendment (a move records nothing in the ledger).
  - The transactions list takes `fromEntry` and `beforeEntry` (a
    paycheck's id) beside `from` and `to`, so a cycle's list starts at its
    paycheck and the one before it ends there. An undo is ordered by its
    own place in the day, not the entry it undoes.
- **Fixed-period mode** (monthly on day N, every two weeks, weekly) serves
  irregular income: income lands in *ready to assign* and funds each period.
- Until a paycheck opens a cycle, Today offers to record the first one (an
  income entry in the paycheck category, saved like any other entry). It is
  the only way to open a cycle.
- The first cycle opens on the day the user joined, from opening balances,
  or with an older paycheck from imported history. Back-dated spending never moves it.
- The first cycle opens on the day the user joined. An imported history
  with a paycheck starts on its earliest imported day instead, if that is
  earlier.
- Snapshots are computed from the ledger when read, never stored, so a
  back-dated entry amends a closed cycle's snapshot too.
- A closed cycle is *amended* when an entry dated in it was recorded after
  the paycheck that closed it. This covers new entries, undos and edits.
  The close is when the first paycheck dated that day was recorded, so
  editing the paycheck later does not hide an amendment. Entries imported
  together share one recording time, so they never count.
- A snapshot's opening balances include accounts opened during the cycle.
  An opening balance is money that was already there, so it is never
  counted as income or as savings.
- A snapshot's balances, leftover, savings change and adjustments are in the
  default currency at the rate on the cycle's last day (the day it closed,
  for a closed cycle). Its spending and income are what each entry
  [cost](#what-an-entry-cost). Spending by category counts every expense,
  whichever account paid it. Category reports and their trends follow the
  same rule.

## Income classes

An income category has a class. `earned` and `passive` (interest) are
*earnings*; `gift` and `refund` are *other inflows*. Only an income category
can be anything but `earned`, and the paycheck category is always `earned`.
A new subcategory takes its parent's class unless told otherwise. The starter
categories are Paycheck and Other income (`earned`), Interest (`passive`),
Tax refund (`refund`) and Gifts (`gift`); the user can change the class of
any income category. A merged category counts as the one it merged into.

- A cycle's `income`, the category summary's `incomeTotal` and the savings
  rate count earnings only. `otherInflows` and `otherInflowsTotal` carry the
  rest, and the summary lists their categories apart. The class
  `refund` is for money with no purchase in the ledger, such as a tax refund:
  it is an other inflow and is netted against nothing. Money back for a
  recorded purchase is a [refund](#refunds) of it instead.
- Balances, net worth, available money and the daily number never read the
  class: money is money. The extra-income policy is unaffected.
- The cycle allocation is a view of cash, so its `start` and `paycheck`
  still count every inflow ([Cycle allocation](#cycle-allocation)).
- An entry with no category is `earned`.

## Refunds

Money back for a purchase ([ADR 0045](adr/0045-linked-refunds.md)). It is an
`expense` entry whose Expenses postings are all negative, linked to its
purchase in `refund_links`; core's `isRefund` is the rule for what one is.

- **The cap.** Live refunds of a purchase never add up to more than the user's
  own cost of it (a split bill's share; never what people owe). An undone
  refund counts nowhere, and restoring it takes its amount again.
- **What it needs.** The purchase's currency, a day on or after the
  purchase's, and a purchase that was not priced in another currency than the
  account paid. Balance adjustments cannot be refunded. The refund takes the
  purchase's payee and funding; over a split it is shared in proportion to
  what is left on each line, by largest remainder, unless lines are given.
- **Value.** It takes back its share of what the purchase
  [cost](#what-an-entry-cost); into an account in the default currency, what
  arrived.
- **Spending.** It lowers its category on its own day: category reports,
  trends, cycle and month summaries, transaction totals and the payee report
  (which counts no extra entry for it). It is not income and never opens a
  cycle. A later period's category total may be below zero; the payday plan's
  averages and the weekly review's figures stop at zero.
- **Bills.** A refunded bill payment stays a payment; the bill is not due
  again.
- **Budgets.** See [Cover and refill](#cover-and-refill).
- **Daily number.** See [Daily usable](#daily-usable).
- **Keeping them together.** A purchase with a live refund cannot be deleted,
  or changed so that less than what was refunded is left; delete the refunds
  first. Other edits, splits, restores and reverts carry the link along, and
  replace a refund that no longer matches its purchase.
- **Income linked as a refund** is replaced by a refund with the same amount,
  day, account, note and tags, and can be unlinked into income again.

## Funding

An expense entry has a *funding*: `own` (the default) or `outside`, meaning
it was paid with money that was never the user's to budget, such as a gift
that was transferred in and then spent. Funding exists on expense entries
only; an undo (a reversal) is stored as `own` and follows the entry it
undoes, and an edit that does not say keeps the entry's funding, as do
restore and revert.

- An outside expense stays in the ledger. Balances, net worth, available
  money and the daily number never read the flag: the money is gone either
  way, and the gift that paid for it is already an other inflow
  ([Income classes](#income-classes)). `cycle_spent` and `spent_today`, which
  the daily number is built from, are unchanged.
- It is left out of `pace_spent`, the calendar's `spent` and heat, the
  cycle charts' series, the weekly review, a cycle's `spending`, and the
  category summary's `spending` totals, shares and trends, so the shares
  still add up. Nothing disappears: reports show it alongside, per
  category, as `outsideSpending` and `outsideByCategory` on the cycle and
  category summary and as `outsideSpent` on each calendar day (a mark, not
  heat). The pace chart has no outside series yet. The savings rate reads
  income and savings, so it is unaffected. The payday plan's category
  averages and the emergency-fund target read a cycle's `spending`, so they
  leave it out too.
- The cycle allocation is a view of cash, so its `spent` part still counts an
  outside expense ([Cycle allocation](#cycle-allocation)).
- The amounts never need to match: a gift of 4,000 and a purchase of 3,983
  leave 17 as plain cash, never earnings. A gift that covers part of a
  purchase is a split of the purchase, and only the gifted part is
  `outside`. A gift is not linked to the purchase it paid for.
- **Budgets.** An outside expense does not count against a budget, so it
  also leaves a set-aside budget's hold full. The setting
  `outsideConsumesBudgets` (off by default) counts it like any other
  expense. With it off and a set-aside budget in the same category, the hold
  stays, so the daily number can differ from the unflagged ledger; with no
  budgets, or the setting on, flagging never moves the daily number.
- The transactions list and its totals follow the entries shown and do not
  read the flag.

## Withdrawal links

A *withdrawal link* ties part of a savings withdrawal (a transfer from an
off-budget into an on-budget account) to an expense it paid for, so the
ledger can mirror a bank that shows a transfer in and a purchase while
only the part the user paid themselves counts against the budget
([ADR 0038](adr/0038-withdrawal-links.md)). It stores the two entries and
an amount with its currency, and never changes their postings.

- **Rule.** Everything built on the budget (the daily number,
  `spent_today`, `cycle_spent`, pace, budgets and cover, the cycle
  allocation, the calendar, the weekly review, the savings rate and the
  savings-withdrawal policy) reads the linked amount as if the expense had
  paid it straight from the savings account the withdrawal came from, and
  the withdrawal had not moved it. Balances, net worth, account history,
  reconciliation, exports and import matching read the real postings.
- Example: $300 moved from savings and a $340 purchase on the same day,
  linked for $300. The start of the day does not rise, `spent_today` gets
  $40, and the balances are the bank's.
- Withdrawal first, purchase later: the linked amount is held out of
  `available` until the purchase, like a reserved bill. Purchase first:
  the linked amount is not taken out of `available` until the withdrawal.
- The linked part is not a savings withdrawal: it is not flagged, does not
  lower the cycle's savings, and the tracked-debt policy ignores it.
  Category totals still show the whole expense.
- **Valid when** the withdrawal is a transfer in effect that leaves an
  off-budget account and enters an on-budget one on its date; the expense
  is in effect, paid from an on-budget account, `own` funding and not
  linked to a bill payment; the amount is positive and in the currency of
  both sides; and the links on each entry add up to no more than the
  withdrawal moved in or the expense's on-budget side. Links are
  many-to-many and the dates may come in either order.
- **How it is read.** `core` rewrites the ledger for the budget only: each
  valid link of amount C takes C off both postings of the withdrawal and
  off the expense's on-budget posting, and adds a posting of −C on the
  savings account the withdrawal left, so every entry still balances and
  keeps its id. The budget projections run on that view; balances, net
  worth, history, reconciliation and exports run on the real ledger. A link
  that stops being valid is dropped from the view, never an error, and the
  API refuses to add one that would be. Links are taken in id order when
  the sums on an entry would pass its cap.
- A transfer between currencies cannot be linked: the savings account that
  pays must hold the link's currency. Budgets count an expense only for the
  part the counted accounts paid, so a purchase part-paid from savings, with
  or without a link, counts for that part.
- Links can be added and removed at any time. Undoing either entry takes
  the link out of every figure; restoring brings it back while it is still
  valid. An edit carries the link to the replacement while it is still
  valid and drops it otherwise, with a notice. Restoring or reverting
  records a new entry with a new id, so the links move to it the same way.
  A link whose other entry is undone at that moment moves too and counts
  again when that entry is restored.

## Cycle allocation

How the open cycle's on-budget money divides, for the Today view's
allocation bar. Computed on every request from the ledger (`cycleAllocation`
in `core`), in the default currency.

```
start     = on_budget(just before the opening paycheck) + income since it opened
paycheck   = income since the cycle opened (any category, any account)
carried    = start − paycheck                              # what the cycle opened with
paid_bills = linked bill payments this cycle, less their undos
spent      = other spending this cycle, less undos        # cycle_spent − paid_bills
reserved   = unpaid bills reserved today
owed       = what the user owes people today              # reserved + owed = on_budget(today) − available(today)
free       = available(today)
went_in    = money that went into off-budget accounts and savings pools this cycle
savings_spent = min(went_in, purchases paid from off-budget accounts this cycle), at least 0
savings    = went_in − savings_spent
other      = start − paid_bills − savings − savings_spent − spent − reserved − owed − free
```

- `start` is the same opening balance and income a closed cycle's snapshot
  shows, so an account opened during the cycle counts from the start, not as
  income. Income counts whichever account it lands in.
- `paycheck` and `carried` split `start` for the allocation tile's subtitle.
  `carried` is `start − paycheck`, so the two always add up to `start`
  exactly. `carried` is negative when the accounts were overdrawn when the
  cycle opened.
- `went_in` is money that went into savings: what on-budget accounts gave
  to transfers that reach an off-budget account (entries that also touch
  Expenses or Income are spending or income, not savings), plus income paid
  straight into an off-budget account, which `start` counts too, plus the
  balance of an account the day it joined a savings pool, less that of one that left.
  It is negative when more came back from savings than went.
- `savings_spent` is what purchases paid from savings used up of it, less
  undos and refunds, without what people owe back. It is never more than went
  in: the rest was saved in earlier cycles, so this cycle never had it. It is
  left out when it is nothing; then `savings` is all that went in. The daily
  number, pace and budgets do not count such a purchase.

  Example: 1,000 goes into savings and a purchase of 5,000 is paid from them.
  `savings_spent` is 1,000 and `savings` is 0.
- `other` is what is left to explain: money lent (which lowers the allowance
  like a transfer, ADR 0024), borrowed cash, conversions and anything else
  that changed the on-budget total without being spent, saved or a bill.
  Often zero; it may be negative.
- `adjustments` is what balance adjustments took from on-budget accounts,
  negative when they added money. It is left out when there are none, and
  is in neither `paycheck` nor `spent`.
- `spent` leaves out the same linked bill payments pace leaves out, so
  `paid_bills + spent` equals `cycle_spent`.
- `owed` is the Payables balances turned positive, a part of its own so that
  what is set aside for bills is only bills. It is left out when nothing is
  owed. The top-level `reserved` of `/v1/today` is the two together, and
  `reservedBills` and `reservedIous` are the same two figures;
  `reservedBills` is `reserved − reservedIous`, so they add up exactly.
- `free` is `available`: budget holds are not taken off.
- `paycheck`, `paid_bills` and `spent` are what each entry
  [cost or brought in](#what-an-entry-cost); the other parts are converted
  one by one at today's rate. `start` is the sum of the parts, so they always
  add up to it exactly. What rates did to money held since it was spent or
  received, and conversion rounding, lands in `carried`. Currencies without a rate are left out
  and listed in `missingRates`. Any part can be negative (overspending).

## Policies

Per-user settings. The default is listed first.

| Policy | Default | Alternatives |
|---|---|---|
| Daily-number mode | Free money ÷ days left | Counted accounts − bills ÷ days left (ignores budgets) · daily budgets left ÷ days left |
| Budget period | Follows the cycle | Calendar month |
| Pay yourself first | None | A fixed amount or a percentage of the paycheck, set aside first at payday |
| Emergency fund target | 3 months of average expenses | 1 to 24 months |
| Cover order | Free money, the Buffer, then budgets in the order planned | A list the user orders by dragging; a per-entry override |
| Outside-funded spending and budgets | Does not count against budgets | Counts like any expense |
| Savings in the daily number | Off: savings pools never count | On: a savings pool whose own switch is on counts too |
| Bills | Reserve at payday | No reservation · dedicated off-budget bills account |
| Leftover at payday | Ask, default sweep to savings | Always carry · always sweep |
| Overspend at payday | Carry the deficit into the next cycle | Cover from savings · ask |
| Savings withdrawal | Visible, no debt | Tracked debt with repayment prompt · confirm first |
| Payday rule | Fixed day of month (the 1st until set), overridable | Last working day · manual · latest day of a window (not yet built) |
| Cycle mode | Paycheck | Fixed period |
| Second paycheck in a cycle | Ask (guess: new cycle within 3 days of payday) | Always new cycle · always add |
| Paycheck split | Fixed allowance, rest to savings | Fixed savings · percentage |
| Extra income | Ask, default spendable | Always spendable · hold until payday |
| Reconcile mismatch | Offer one-tap balance adjustment | Auto-adjust · flag only |
| Recurring transactions | Remind on due date | Auto-post · off |
| Entry times | Off: entries have a date only | Optional time on each entry · filled in with the current time for today's entries |
| Timezone while travelling | Home timezone | Follow device |
| Default currency | USD | Any ISO 4217 currency |

Each policy is a strategy in `core` with its own property tests; invariants
are shared by all strategies.

**Payday rule.** It predicts the payday when a cycle opens; a date set for
the open cycle always wins. `fixed` uses the configured day of the month.
`last-working-day` is the last Monday to Friday of the month; public
holidays are not known. `manual` predicts nothing: the user sets the
cycle's payday after each paycheck, and the configured day stands in until
they do. "Latest day of a window" is not built yet, as its meaning is still
open.

## Entry source

Every entry records how it reached the ledger: `source` is `api`, `import` or
`system`. For an `api` entry, `client` is `web` for the UI. Entries made before
the server was removed may read `chat` or plain `api`. Entries show the
combined value (`web`, `chat`, `api`, `import`, `system`) as `source`. It is
shown for information; nothing depends on it.

## Edge cases

| Case | Behaviour |
|---|---|
| Reversing the paycheck that opened the cycle | The cycle merges back into the previous one after a confirmation listing what is undone; the old snapshot is marked superseded. |
| Back-dated entry into a closed cycle | It belongs to the cycle of its date. That snapshot is recomputed and marked amended; the difference carries into the current cycle. Completed sweeps are not redone. |
| Archiving an account with a balance | Not allowed; the user transfers the balance or writes it off first. A write-off from an on-budget account counts as spending and a transfer to an off-budget account lowers the allowance, like any other entry; before either, the user is told how much today's figure drops, worked out by the same projection with the entry added. |
| Switching an account on/off-budget | Effective today, recorded as a dated system transaction; the account moves into the default Budget or Savings pool. |
| Moving an account into a pool | Effective from the chosen date (today by default), recorded as a dated row. No entry changes. |
| Deleting a category in use | Must be merged into another category. A budget on it ends with the period before; the budget of the other category, if any, counts its entries. |
| Editing any past entry | Reversal plus a new entry. A change of date or time is an edit too. The new entry records which one it replaced (`transaction_replacements`), so an edit is not a delete: the earlier version and its reversal are left out of lists, deleted entries shown or not, and are reached from the entry ("Edited", "Show the earlier version"). |
| Going back to an earlier version | An edit of the entry as it stands now, whose replacement is a copy of that version: same kind, date, category, note, tags and postings. Refused once the entry has been deleted; restore it first. |
| Deleting an entry | A reversal. The app calls it delete and hides the entry and its reversal from lists unless the user asks to see deleted entries. |
| Restoring a deleted entry | A new copy of it: same kind, date, category, note, tags and postings. The copy is stored with idempotency key `restore:<original id>`, so an entry is restored at most once. A reversal or budget switch cannot be restored. |
| Offline entries arriving late | Treated as back-dated entries; idempotency keys prevent duplicates. |
| Reconciling with a difference | The bank's balance is compared with the ledger's at the end of the chosen day. A match is recorded. A difference is only recorded once adjusted: a [balance adjustment](#balance-adjustments) dated that day. If the difference has dropped to zero by the time the adjustment is asked for (the missing entry was logged meanwhile), a match is recorded and nothing is posted. |
| Reconciling a debt | Statements show a debt as a positive amount owed, so that is what is asked for; it is compared as the negative balance, and a credit is a negative amount owed. An account holds a debt when it is a liability or payable, or its balance is below zero. |

## Payees

A payee is who was paid, or who paid, and is separate from the note
([ADR 0044](adr/0044-payees-and-notes.md)).

- Only expenses and income can have one, and none needs to. Transfers,
  balance adjustments, opening balances and lent or borrowed money have none;
  a bill shared with people keeps it when a part is the user's own spending.
  Paying a bill writes the bill's name as the note and sets no payee.
- A name is stored in NFKC form, trimmed, with single spaces, and is unique
  per user ignoring case (`spellingKey` in `packages/shared`, which compares
  notes the same way). A new name on an entry makes the payee; using an
  archived one brings it back.
- A payee may have a default category for expenses and one for income. A new
  entry is offered that, else the last category used with the payee, never
  over a chosen one.
- Entries store the payee's id. A rename, or a merge (the merged row stays,
  with `merged_into_id`, so its spelling leads to the other), shows on all
  past entries without rewriting one. A payee that entries name cannot be
  deleted.
- An edit keeps the payee unless it names another or removes it. A restore,
  a return to an earlier version and a split over categories keep it; an undo
  carries none.

## Balance adjustments

The entry reconciling posts for a difference (ADR 0043): an expense (bank
lower) or income (bank higher) in the ledger, with no category.

- **What makes one.** A reconciliation links to it
  (`reconciliations.adjustment_transaction_id`), whatever category it
  carries. Its earlier versions, while unexplained, and all their undos count
  too. `adjustmentEntries` in `core` is the one rule.
- **Totals.** It is never spending or income: not in category reports and
  trends, cycle summaries, the savings rate's income, transaction totals and
  groups, the payday plan and emergency fund averages, payees, the calendar,
  pace, budgets or the weekly review. Reports that show a period's totals
  give the net of adjustments apart, when there is any. Balances, net worth,
  history and the daily number include it; `spent_today` does not.
- **Search** matches its label, as it has no category to show.
- **Editing** the note, tags or time moves the reconciliation's link to the
  new version, in the same database transaction.
- **Giving it a category** explains it: an ordinary entry from then on, while
  the account stays reconciled as of that date
  (`reconciliations.explained`). Going back to the adjustment undoes that.
- **Changing its amount, account or date** needs a category and takes the
  reconciliation back, as does deleting it. Restoring it or going back to it
  brings the reconciliation back.
- **Old categories.** A category that only adjustments use (such as
  "Unrecorded") is left out of category lists, pickers and exports. One with
  any other entry, a subcategory, a budget or a bill stays.

## AI boundaries

- The LLM receives minimal context: account and category names, aliases,
  today's date and the figures it requests through tools.
- LLM output is validated against the same Zod schemas as any other input.
- The LLM never writes to the database. Its output becomes a **proposal**;
  the ledger is written only after the user confirms.
- Figures in answers always come from fresh tool calls in the same turn.
- `local-only` mode refuses cloud providers.

## Data model

Logical model; the SQL schema lives in `migrations/`.

- System accounts balance the other side of an entry: one per user, role
  and currency (`Expenses`, `Income`, `Equity:Opening`,
  `Equity:Conversion`, and `Receivables` and `Payables`, created the first
  time an IOU needs them). They have no budget group and are not shown as
  accounts. The balancing posting carries the category. A split (FR-L5)
  has one balancing posting per line, each with its category, in the
  currency of the category side; the lines add up to that side exactly,
  and the transaction itself has no category. A split income with a
  paycheck line opens a cycle.
- A budget switch is a system transaction with no postings: it moves
  `switch_account_id` into `switch_budget_group` from `occurred_on`.
- A reversal carries the date of the transaction it reverses, so figures
  for past days are corrected as well.
- A merged category keeps its row with `merged_into_id` set, so committed
  transactions never change.
- New users get the starter categories as ordinary rows, seeded in code
  (see Events, "Ledger id and seeding"): Food (Groceries,
  Eating out), Transport, Housing (Rent, Utilities), Bills and
  subscriptions, Health, Shopping, Fun, Other; Paycheck (the paycheck
  category), Other income, Interest and Tax refund. Users from before
  Interest and Tax refund were added get them too, unless they already have
  a category of that name.

```
users(id, name, locale, tz, default_currency, ledger_id, created_at)
api_tokens(id, user_id, name, scopes[], hash, last_used_at)
identities(id, user_id, platform, platform_user_id)
accounts(id, user_id, name, kind[asset|liability|receivable|payable|
         expense|income|equity], system_role[expenses|income|opening|
         conversion|receivables|payables], budget_group[on|off], currency,
         counterparty_id, archived, colour[series-1..8], icon,
         credit_limit_minor[liability only], due_day[1..31, liability only],
         min_payment_minor[liability only], subtype)
budgets(id, user_id, name, kind[category|tag|buffer], category_id, tag_id,
        mode[daily|set-aside], leftover[free|carry], started_on, ended_on)
budget_amounts(id, user_id, budget_id, effective_on, amount_minor, currency)
cover_overrides(id, user_id, transaction_id, position, source, amount_minor,
                currency)               -- a setting on the entry, not the ledger
ious(id, user_id, direction[owed-to-me|owed-by-me], person, amount_minor,
     currency, origin_transaction_id, due_on)   -- name and due date editable
iou_settlements(id, user_id, iou_id, transaction_id, kind[repayment|write-off],
                amount_minor, currency)         -- append-only
pools(id, user_id, name, kind[spending|savings], counts_toward_daily,
      default_for[on|off], position, archived, colour[series-1..8], icon)
pool_moves(id, user_id, account_id, pool_id, effective_on, created_at)
                                        -- append-only
payees(id, user_id, name, name_key, expense_category_id,
       income_category_id, merged_into_id, archived, created_at, updated_at)
categories(id, user_id, name, kind[expense|income|transfer], parent_id,
           default_account_id, is_paycheck, colour[series-1..8], icon[Lucide
           name from a fixed set], merged_into_id, spread[expense only; null
           follows the parent])
tags(id, user_id, name) · transaction_tags(user_id, transaction_id, tag_id)
aliases(id, user_id, alias, target_type, target_id)
transactions(id, user_id, kind, occurred_on, occurred_time, created_at,
             source, client, category_id, note, funding[own|outside; outside
             on expense entries only], reverses_id, idempotency_key,
             message_id, cycle_id, fx_rate_implied, switch_account_id,
             switch_budget_group, payee_id[expense and income only])
transaction_ranks(transaction_id, user_id, occurred_on, sort_rank,
                  updated_at)    # place within the day; the only row that
                                 # changes after an entry is committed
transaction_replacements(replacement_id, original_id, user_id)
                                 # which entry an edit replaced; append-only
events(event_id, user_id, ledger_id, author, seq, hlc, schema, enc, type,
       payload)                  # the event log; append-only (ADR 0033)
postings(id, user_id, transaction_id, account_id, amount_minor, currency,
         category_id, position,
         spread_choice[expense lines only; null follows the category])
cycles(id, user_id, opened_at, opened_by_txn, cycle_end, closed_at, snapshot)
allocations(id, cycle_id, kind, amount_minor, currency)
bills(id, user_id, name, amount_minor, currency, price_minor, price_currency,
      account_id, category_id, cadence, due_day, schedule, active, carry_from)
bill_payments(id, user_id, bill_id, due_on, paid_on, transaction_id, recorded,
              amount_minor, currency, due_minor)
bill_skips(id, user_id, bill_id, due_on, skipped_on)
bill_match_dismissals(user_id, bill_id, due_on, transaction_id)
                                 # suggestions turned down; not in the bundle
withdrawal_links(id, user_id, withdrawal_id, expense_id, amount_minor,
                 currency, created_at, removed_at)  -- a setting, not the ledger
recurring(id, user_id, kind, mode, account_id, to_account_id, amount_minor,
          currency, received_minor, received_currency, category_id, note,
          payee_id, schedule, since, auto_from)
recurring_tags(user_id, recurring_id, tag_id)
recurring_dates(user_id, recurring_id, due_on, outcome, transaction_id, auto)
statement_imports(id, user_id, account_id, created_at, undone_at)
statement_import_entries(user_id, import_id, transaction_id, original_id)
statement_keys(user_id, account_id, kind[bank|print], key, transaction_id,
               import_id, row_date)   # how a statement row is known again
statement_mappings(user_id, account_id, columns_key, mapping, updated_at)
goals(id, user_id, name, pool_id | account_id, target_minor, currency,
      target_on, archived)   -- progress is derived, never stored
counterparties(id, user_id, name)
fx_rates(id, user_id, base, quote, rate, as_of, source)
currencies(code, numeric, minor_unit, active)          -- ISO 4217, read-only
reconciliations(id, user_id, account_id, currency, on_date, stated_minor, computed_minor, adjustment_transaction_id, explained, created_at)
user_settings(user_id, key, value)
```
