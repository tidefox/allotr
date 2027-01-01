# Allotr — Product Requirements Document

| | |
|---|---|
| Status | Current |
| Owner | @tidefox |
| Last updated | 2027-01-01 |
| Related | [Architecture](architecture.md) · [Domain](domain.md) · [Grammar](grammar.md) · [ADRs](adr/) |

This document says **what** Allotr must do and **why**. How it is built is in
[architecture.md](architecture.md); the reasoning behind hard-to-reverse
choices is in the [ADRs](adr/). All amounts and names are made up.

Requirement IDs are permanent. Gaps in the numbering are requirements that were
removed when Allotr became an Obsidian plugin
([ADR 0040](adr/0040-plugin-only.md)).

---

## 1. Problem

People who budget from paycheck to paycheck want one answer: **how much can I
spend today without eating into savings or bill money?**

Common approaches fail in predictable ways:

| # | Failure | Consequence |
|---|---|---|
| P1 | "Safe to spend" is computed from the **total balance**, savings included | Savings quietly become spending money |
| P2 | Logs and dashboards are kept separately | Two sources of truth that drift apart |
| P3 | Balances are copied by hand from bank apps | Tedious, error-prone, soon abandoned |
| P4 | Budget periods are calendar months or hard-coded dates | Breaks when payday moves or a month has 31 days |
| P5 | Money moved out of savings is not visible | Savings are raided without noticing |
| P6 | Entering a transaction takes many taps | Logging stops within weeks |
| P7 | People log in batches, often days later | Back-dated entries distort "today" figures |
| P8 | Many banks offer no export or API | Anything depending on bank sync fails |
| P9 | Hosted apps own the data and send telemetry | Privacy-minded users cannot use them |

## 2. Product vision

A ledger inside your own notes vault, where logging a transaction takes one
line of text and the answer comes back immediately:

```
-12.50 food
✓ -$12.50 Food · Daily Card
Today left: $27.50 · $40.00/day for 24 days
```

The core rule: **daily usable money comes only from on-budget accounts minus
money set aside for bills. Savings are never included.**

## 3. Users

| Persona | Description | Primary needs |
|---|---|---|
| **Paycheck budgeter** (primary) | Salaried, paid once a month, several bank accounts and e-wallets, one savings account. Logs from a phone, often in the evening. | Fast entry, one trustworthy daily number, savings kept separate |
| **Irregular earner** | Freelance or variable income, no fixed payday. | Fixed-period budgets funded from income already received |
| **Multi-currency user** | Holds money in more than one currency (travel, remote work, family abroad). | Real amounts preserved, reports in a chosen currency |
| **Several-device user** | Uses the same vault on a phone and a computer, synced by a tool of their choice. | The same ledger everywhere, nothing lost when two devices disagree |

## 4. Goals and non-goals

### Goals

| ID | Goal |
|---|---|
| G1 | Record a transaction in under 5 seconds from a phone. |
| G2 | Show today's usable budget until the next payday, from spendable money only. |
| G3 | Keep spendable money and savings strictly separate; every movement between them is visible. |
| G4 | Be correct by construction: double-entry, integer minor units, enforced and tested invariants. |
| G6 | Users own their data: full export, no telemetry. |
| G7 | Work well on phone, foldable, tablet and desktop. |
| G10 | Support every ISO 4217 currency with a switchable default currency. |

### Non-goals

- Bank sync, open banking or screen scraping.
- A server, accounts, sign-in or multi-user instances.
- Shared or household budgets.
- BNPL and loans (the data model allows them later).
- Investments, securities and crypto assets.
- Unrealised exchange-rate gain/loss accounting.
- A standalone web or native app.
- Tax filing.

## 5. Principles

1. **One number before detail.** Every screen leads with its key figure.
2. **Policies are configurable, invariants are not.** Behaviour choices are
   settings with sensible defaults; money correctness is fixed.
3. **Deterministic first, AI second.** A grammar parser handles most input;
   AI only proposes, never commits by itself.
4. **Private by default.** No telemetry; every outbound call is opt-in.
5. **No shame.** Overspending is shown with the way back, not an alarm.

## 6. Functional requirements

Priority: **M** = must, **S** = should, **C** = could. State: **Built**,
**Planned**, or **Partly** where only some of it exists.

### 6.1 Ledger and accounts

| ID | Requirement | Pri | State |
|---|---|---|---|
| FR-L1 | Record expenses, income and transfers in a double-entry, append-only ledger. | M | Built |
| FR-L2 | Accounts are **on-budget** (spendable) or **off-budget** (savings); any account can be switched, effective from that day. Superseded in part by FR-L11. | M | Built |
| FR-L3 | Each account has one ISO 4217 currency, fixed at creation. | M | Built |
| FR-L4 | Correcting or deleting an entry posts a reversal (plus a new entry for edits); nothing is removed from the ledger. A deleted entry is hidden from lists and can be restored as a copy. An edit is not a delete: earlier versions are reached from the entry, not listed with deleted entries, and the user can go back to one. | M | Built |
| FR-L5 | Split one transaction across several categories. | M | Built |
| FR-L6 | Track money owed to or by a person (IOUs), with free-text names and autocomplete. A split bill is one entry for the whole payment: each other person's share is owed (an even split by default, editable) and the rest is the user's share, an expense; an expense already logged can be split later. Money owed to the user lowers free money but is never spending, is covered like a shortfall and refilled by repayments; money the user owes is reserved like a bill until paid. Due dates, and a write-off after a configurable time that turns the remainder into an expense in a chosen category. | S | Built |
| FR-L7 | Categories: editable starter set with two levels; free-form tags. Each category has a colour (a chart series role, so every theme fits its contrast) and an icon from a fixed set; a subcategory follows its parent unless it has its own. The UI shows them in entry rows, the category chart and the settings list. | M | Built |
| FR-L8 | Archive an account only at zero balance, offering a transfer or write-off. | M | Built |
| FR-L9 | Reconcile any account against the bank's balance, with a one-tap balance adjustment for the difference that is never spending or income. | M | Built |
| FR-L10 | Recurring income and transfers with remind (default), auto-post or off (repeating expenses are bills). Nothing expected counts until logged; one already logged by hand is offered, not posted again; a paycheck and a transfer between currencies are never auto-posted. | S | Built |
| FR-L11 | Pools: named groups of accounts, each with a switch for counting toward the daily number. Defaults are Budget (counts) and Savings (does not); an account is in one pool, effective from a date. A savings pool counts only when the user also turns on a setting, off by default. | M | Built |
| FR-L12 | Budgets: a planned amount per period (cycle by default, calendar month by setting) on a category, a parent category or a tag. Virtual: tied to no account, nothing moved. Each is daily or set aside, with its leftover returned to free money or carried over. An entry counts toward at most one budget (tag, then child category, then parent). A Buffer budget exists by default. | M | Built |

### 6.2 Cycles and daily budget

| ID | Requirement | Pri | State |
|---|---|---|---|
| FR-C1 | A paycheck opens a new cycle; the previous cycle is closed and snapshotted. | M | Built |
| FR-C2 | Next payday is predicted from a configured day of month and can be overridden at any time. | M | Built |
| FR-C3 | Fixed-period cycle mode (monthly, every two weeks, weekly) for irregular income. | S | Planned |
| FR-C4 | Daily usable = (on-budget balance − unpaid reserved bills) ÷ days left, derived from the ledger by entry date. A bill is due every N weeks, months or years from a first date, and stays reserved, across cycles, until that due date is paid or skipped; changing its schedule keeps what is already open. With budgets, the default divides free money instead (FR-C11). | M | Built |
| FR-C5 | Show "left today" (based on the allowance at the start of the day) and the live daily figure. | M | Built |
| FR-C6 | Back-dated entries, including into closed cycles, correct all affected figures automatically. | M | Built |
| FR-C7 | Payday allocation: bills, spending allowance, savings and goals must add up to the income before confirming. | M | Partly |
| FR-C8 | Allocation strategies: fixed allowance (default), fixed savings amount, percentage. | M | Partly |
| FR-C9 | Configurable policies for bills, leftover, overspending, savings withdrawals, extra income, second paychecks and reconciliation (see [domain.md](domain.md#policies)). | M | Partly |
| FR-C10 | Savings goals as earmarks on the off-budget total, with progress. | S | Built |
| FR-C11 | The daily number has three modes: free money ÷ days left (default), counted accounts − bills ÷ days left, or daily budgets left ÷ days left. | M | Built |
| FR-C12 | Cover: when spending passes what its budget has left, the shortfall is covered automatically in the user's cover order (free money, then the Buffer, then budgets from lowest priority up; bills never). The daily number goes negative only when everything is used. The log panel previews the cover, with a second tap when it reaches set-aside money; the user can change an entry's cover later; refunds and repayments refill what the cover took, in reverse order. | M | Built |
| FR-C13 | Payday sheet: the savings line first (a fixed amount or a percentage of the paycheck), then what the cycle's bills take, then budgets prefilled from this period or suggested from average spending per category over past cycles, confirmed in one step. | M | Built |
| FR-C14 | Emergency fund target (3 to 6 months of average expenses) with progress, net worth with a daily series, and weekly review figures. | S | Built |
| FR-C15 | Income classes: an income category is earned, passive, a gift or a refund. Reports and the savings rate count earnings; gifts and refunds are shown as other inflows. Balances and the daily number are unchanged. | M | Built |
| FR-C16 | Expense funding: an expense paid with outside money, such as a gift, is flagged `outside`. It stays in the ledger and balances but is left out of a cycle's spending, pace and calendar heat, and is shown apart in reports. It counts against budgets only when a setting says so. | M | Built |
| FR-C17 | Withdrawal links: part of a savings withdrawal can be linked to the expense it paid for ([ADR 0038](adr/0038-withdrawal-links.md)). Entries and balances stay as the bank shows them; the budget reads the linked amount as if savings had paid the expense, so the daily number moves only by what the user paid themselves. Links are added and removed at any time, follow undo, restore and edit, and travel in the export bundle. | M | Built |
| FR-C18 | Refunds: money back for a purchase is recorded against it, in part or in full, and lowers that category's spending on the day it arrives ([ADR 0045](adr/0045-linked-refunds.md)). It is not income. An income entry can be linked to a purchase and unlinked. | M | Built |
| FR-C19 | A bill payment logged as a plain expense is suggested for the open due date it looks like, never linked by itself: after logging, on the due date, on the entry and on the bills list. A turned-down suggestion does not return. A due date stays paid only while its entry does. | M | Built |
| FR-C20 | A due date can be paid in parts, and one entry can pay several due dates, of one bill or several, with amounts that add up to it ([ADR 0051](adr/0051-bill-parts.md)). What is left of a part-paid due date stays reserved and due. A payment is a part only when the user says so. | M | Built |
| FR-C21 | An expense can be spread ([ADR 0054](adr/0054-spread-spending.md)): it lowers the daily number for every day left to payday instead of using up today. A category says whether its entries are, those already logged included, and one entry can differ. The pace counts spread spending. Over it, the dashboard says what to keep to each day to be back on it, apart from the daily number. The log panel shows the daily number before and after. Cycle spending, budgets and reports count it in full; no spending is ever left out of the daily number. | M | Built |

### 6.3 Input

| ID | Requirement | Pri | State |
|---|---|---|---|
| FR-I1 | One command grammar ([grammar.md](grammar.md)) for the command line. Entries, splits, split bills and transfers are parsed (`GET /v1/parse`); the command line reads a line while it is typed and logs it on Enter. The other forms are only recognised, and the command line says what to do instead. | M | Partly |
| FR-I2 | Multi-line messages log a batch; lines without a date inherit the previous line's date. | M | Planned |
| FR-I3 | User-editable aliases for accounts and categories. | M | Planned |
| FR-I4 | Quick entry: one log panel for spending, income and transfers. It suggests the usual account and category of a note, or those of an optional payee, holds splits, people, repeating, gift money, a foreign price and tags as switches, and opens filled in from a typed line (Tab). | M | Built |
| FR-I8 | Import CSV, OFX and QIF with column mapping, duplicate detection and review before commit ([domain.md](domain.md#statement-import)). | S | Built |

### 6.4 AI (optional)

| ID | Requirement | Pri | State |
|---|---|---|---|
| FR-A1 | AI is off by default and enabled with one toggle; the plugin is fully usable without it. | M | Planned |
| FR-A2 | Any OpenAI-compatible provider, plus native providers; a local-only mode refuses cloud providers. | M | Planned |
| FR-A3 | When the grammar fails, the LLM proposes a structured entry; the user confirms. | M | Planned |
| FR-A4 | Assistant panel that can query, add entries and run what-if simulations; changes are proposals to confirm. | S | Planned |
| FR-A6 | Conversation sessions with compression, visible notes and configurable retention. | C | Planned |

### 6.5 Interface

| ID | Requirement | Pri | State |
|---|---|---|---|
| FR-W1 | Dashboard (the home view, `/`): this cycle (spent against even pace, the daily-number formula), needs attention, today's entries, cycle allocation, budgets, calendar, pools, emergency fund and net worth. A summary bar on every screen shows left today, the on-budget total and the pools. | M | Built |
| FR-W2 | Destinations Dashboard, Accounts, Transactions, Budget and Reports, plus Settings. Sub-tabs are routes: Accounts (all, on-budget, off-budget, credit), Budget (budgets, pools, bills, goals, IOUs, cover order), Reports (summary, trends, plan, calendar, cycles), Settings (money, categories, policies, app, data). Reports show per-category summaries as a tree (parents roll up their subcategories) per payday cycle or calendar month. | M | Built |
| FR-W3 | Runs as an Obsidian view on desktop and mobile, laid out by the view's own width, including pop-out windows. Phones get a square tab bar above Obsidian's own bar; from 600 px an icon rail, from 1000 px a sidebar and list-plus-detail views. A command line with a **+ log** button and a command palette are on every screen. Tab switches are instant. | M | Built |
| FR-W5 | Palette themes with a role map, fitted to WCAG 2.2 AA contrast; shipped palette families; custom themes by editor or import from common palette and terminal colour formats. | S | Built |
| FR-W7 | Setup reaches a first daily number in about three minutes. | M | Built |
| FR-W8 | Terminal visual language ([ADR 0041](adr/0041-cube-grid-and-graphitefox.md)): flat, square, opaque panes on a grid of cubes with half a cube between them; monospace throughout; bars and gauges in whole cubes with the exact value in text; one-line rows that truncate; every choice in an in-app menu; value colour (negative red, positive green, transfers blue) always with a sign; currency symbol on every amount; skeleton loading. | M | Built |
| FR-W9 | Budget tab: budgets with spent and left bars (daily or set aside), the cover order as a list that can be dragged or moved from the keyboard, pools with their daily switch, and bills. The log panel shows the cover ("takes $X from Food"), with a warning mark, and asks for a second tap when it reaches set-aside money or the Buffer; an expense's cover split can be changed afterwards. The Dashboard shows budgets, pools and what cover paid this period. The UI only displays the API's figures. | M | Built |
| FR-W10 | Payday sheet (savings line first, budgets prefilled or suggested, one tap to confirm), a weekly review card shown once a week and dismissible, emergency fund and net worth cards, and a Plan tab in Reports with budget against actual, savings rate per cycle and net worth over time. Settings for the budget period, daily-number mode, pay yourself first and the fund target. | S | Built |
| FR-W11 | IOUs: an IOUs section in Budget (lend, borrow, repay, edit a due date, write off at any time, with the write-off highlighted once the configured days have passed), splitting an expense with people from the log panel (the typed amount is the whole bill, the rest is the user's own share), and Dashboard needs-attention items for overdue IOUs and write-offs on offer. | S | Built |
| FR-W12 | A calendar in Reports: one month grid with two layers that can be switched on and off, both on by default. Spending heat shows what each day spent (darker is more; payments linked to a bill are not counted) and bills and dues shows bills, payday and IOU due dates. Every day carries a text label, a table shows the same days, and a tap on a day lists its entries. The Dashboard shows this month and what is due next, and Budget → bills shows the cycle as a timeline. | S | Built |
| FR-W13 | Interface customisation after the rebuild ([ADR 0029](adr/0029-ui-customisation.md)): tab order, summary bar items and pools, dashboard tile layout, layouts saved per device or per account, text and interface fonts, currency shown as symbol or code. | C | Planned |

### 6.6 Currency

| ID | Requirement | Pri | State |
|---|---|---|---|
| FR-X1 | All ISO 4217 currencies with correct minor units. | M | Built |
| FR-X2 | Per-user default (reporting) currency; USD for new installs; switchable without rewriting the ledger. | M | Built |
| FR-X3 | Cross-currency transfers and purchases record both real amounts. | M | Built |
| FR-X4 | Exchange rates entered manually (built) or fetched from an opt-in provider (planned); missing rates are flagged, never guessed. | M | Partly |
| FR-X5 | Spending and income are converted once, at the rate of the day they happened; balances and plans at the day asked about ([ADR 0050](adr/0050-entry-day-rates.md)). | M | Built |

### 6.7 Data and reminders

| ID | Requirement | Pri | State |
|---|---|---|---|
| FR-U3 | Users can export all their data, and import a JSON export. | M | Built |
| FR-U4 | Export to CSV and Beancount. | M | Built |
| FR-U8 | Reminders for bills due, IOUs due or overdue (weekly) and the weekly review, made once each while the plugin is loaded and shown in an in-app feed. | S | Built |

### 6.8 Vault and devices

| ID | Requirement | Pri | State |
|---|---|---|---|
| FR-V1 | After each change the ledger is saved to the vault, one folder per device, so any sync tool can carry it ([architecture.md §4](architecture.md#4-flows)). | M | Built |
| FR-V2 | A newer copy from another device is taken without asking when it was built on this device's data; when both changed, the user chooses. Data is never replaced without a copy being kept first. | M | Built |
| FR-V3 | The user can restore an earlier copy from the device or the vault, and export a copy outside the vault. | M | Built |
| FR-V4 | Devices merge each other's changes from an event log, with a conflict inbox ([ADR 0032](adr/0032-local-mode-event-log.md), [0033](adr/0033-event-model-merge.md)). | S | Planned |

## 7. Non-functional requirements

| ID | Area | Requirement |
|---|---|---|
| NFR-1 | Correctness | Ledger invariants are enforced in the core and covered by property tests; no floating-point money. |
| NFR-3 | Privacy | No telemetry. Every outbound call is opt-in, minimal and listed in [privacy.md](privacy.md). |
| NFR-4 | Security | Threat model and controls in [SECURITY.md](../SECURITY.md). |
| NFR-5 | Reliability | A save that is cut short leaves the previous file intact; a refused import leaves the data as it was. |
| NFR-6 | Data safety | Dated copies in the vault, tested by restoring the newest one, and safety copies on the device; a newer database is never opened by an older build. |
| NFR-7 | Portability | One plugin build for desktop and mobile; no Node.js APIs at run time. |
| NFR-8 | Accessibility | WCAG 2.2 AA; keyboard navigation; reduced-motion support. |
| NFR-9 | Internationalisation | Locale, timezone and currency settings; UI text translatable. |
| NFR-10 | Upgrades | Any earlier database upgrades to the latest build in one step (forward-only migrations). |
| NFR-12 | Speed | Obsidian's launch runs only a small shell; everything else loads when Allotr is first opened, behind a loading screen. Opening and listing entries take time in proportion to the ledger at most, never to its square. |

## 8. Success metrics

| Metric | Target |
|---|---|
| Time to log an entry (phone, quick entry) | Median < 5 s |
| Grammar parse success on the golden test set | 100% of golden cases |
| Time from first run to first daily number | < 3 minutes |
| Reconciliation drift after one cycle of use | Explained or adjusted for every account |
| Outbound requests from a default install | Zero |

## 9. What comes next

Version 0.1.0 will be the first release: everything marked **Built** above. It is
out as a release candidate. After it:

1. The event log in the vault and merging between devices (FR-V4).
2. The rest of the grammar: the forms that are only recognised, batches of
   lines and aliases (FR-I1 to FR-I3).
3. Optional AI.

## 10. Risks

| Risk | Mitigation |
|---|---|
| Logging fatigue | One-line entry, batches, reminders, reconcile as an escape hatch |
| A sync tool loses or duplicates files | One writer per folder, verified writes, ancestry checks, copies before any replacement |
| A published vault exposes the ledger | Say so plainly; encryption slot reserved ([ADR 0036](adr/0036-local-data-encryption.md)) |
| Too many settings | Policies isolated as strategies with their own tests; invariants shared |
| Personal data in the public repo | Synthetic fixtures only; ignored private test folder; secret scanning |
| Exchange-rate gaps | Real amounts always stored; missing rates flagged in the UI |
| Scope creep | Non-goals, ADRs for new scope |
