<div align="center">

# Allotr

**A personal finance ledger inside Obsidian that answers one question:<br>how much can I spend today?**

[![Status: in development](https://img.shields.io/badge/status-in%20development-orange)](#project-status)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node.js 24 LTS](https://img.shields.io/badge/node-24%20LTS-339933?logo=nodedotjs&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](docs/adr/0003-typescript-node-stack.md)
[![No telemetry](https://img.shields.io/badge/telemetry-none-success)](docs/adr/0011-no-telemetry.md)

<img src="docs/images/dashboard-desktop.png" alt="The Allotr dashboard: left today, this cycle against an even pace, cycle allocation and budgets" width="100%">

</div>

> [!WARNING]
> **Allotr is in active development.** There is no release and no upgrade
> guarantee yet. Expect breaking changes, and do not rely on it for your only
> copy of your finances.

The name comes from *allotment*: every unit of money has a job.

## The idea

Most budgeting apps compute "safe to spend" from your total balance, so money
you meant to save quietly becomes spending money. Allotr keeps spendable money
and savings apart:

```
daily usable = (on-budget balance − bills set aside) ÷ days until payday
```

Savings live in off-budget accounts and **never** count toward the daily
number. You open the app and see one figure: what is left for today.

## Screenshots

All screenshots show made-up data.

<table>
  <tr>
    <td width="50%"><img src="docs/images/budget-desktop.png" alt="Budget screen with budgets, spent and left bars, and the cover order"></td>
    <td width="50%"><img src="docs/images/reports-desktop.png" alt="Reports summary with a category tree, top payees and spending per day"></td>
  </tr>
  <tr>
    <td align="center"><b>Budget</b> · budgets, set-asides and the cover order</td>
    <td align="center"><b>Reports</b> · category tree, payees and daily spending</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/accounts-desktop.png" alt="Accounts grouped into a spending pool and a savings pool, with net worth"></td>
    <td width="50%" align="center"><img src="docs/images/dashboard-phone.png" alt="The dashboard on a phone, light theme" width="46%"></td>
  </tr>
  <tr>
    <td align="center"><b>Accounts</b> · pools, balances and net worth</td>
    <td align="center"><b>Phone</b> · the same app, inside Obsidian mobile</td>
  </tr>
</table>

## Features

**Ledger you can trust**

- Double-entry, append-only ledger. Money is stored as integer minor units
  with a currency on every amount, and each currency balances on its own.
- Edits and deletes post reversals; nothing is ever removed, and earlier
  versions can be restored.
- Back-dated entries, even into closed cycles, correct every affected figure.
- All ISO 4217 currencies, a switchable default currency, and cross-currency
  entries that record both real amounts.

**Budgeting that matches how you get paid**

- **Paycheck cycles** instead of calendar months, with a predicted next
  payday you can override.
- **Pools and budgets**: group accounts into pools (Budget counts toward the
  daily number, Savings does not) and plan amounts per category, tag or
  period without moving any money.
- **Cover**: when a budget runs out, the shortfall is covered in an order you
  choose (free money, then a Buffer, then other budgets), and bills are never
  touched.
- **Bills** reserved ahead of their due date, **savings goals** on top of
  off-budget accounts, and **IOUs** for money lent or borrowed, including
  split bills.
- A **payday sheet** to allocate a paycheck in one step, plus an emergency
  fund target, net worth over time and a weekly review.

**An interface that feels like a terminal**

- An Obsidian plugin for desktop and mobile, with light, dark and community
  palettes fitted to WCAG 2.2 AA contrast.
- A command line on every screen for quick entry, and in-app menus instead of
  native pickers.
- Reports with a category tree, trends, a plan view, a spending-and-bills
  calendar and a history of closed cycles.

**Local and private**

- No server and no account. The ledger lives on your device and is saved into
  your vault, so your own sync tool carries it between devices.
- Reminders for bills, IOUs and the weekly review, inside the plugin.
- Export all your data as JSON, CSV or Beancount, and import a JSON export.
- **No telemetry, ever** ([ADR 0011](docs/adr/0011-no-telemetry.md)).

## Build and install

There is no published release yet. You need Node.js 24 and
[pnpm](https://pnpm.io) (via `corepack enable`).

```sh
git clone <repository-url> allotr
cd allotr
corepack enable
make build
```

The build writes the plugin to `docs/drafts/obsidian/build/allotr/`. Copy that
folder to `<vault>/.obsidian/plugins/` and enable it in Obsidian.

## Layout

```
packages/core      domain, policies, invariants: pure, no I/O
packages/parser    the command grammar: a typed line in, fields and problems out
packages/shared    Zod schemas, money and currency utilities
packages/store     ledger persistence, imports, exports, reports
apps/obsidian      the plugin: Obsidian integration, in-process API, React UI
```

## Documentation

| Doc | What is in it |
|---|---|
| [Product requirements](docs/PRD.md) | What each feature must do |
| [Architecture](docs/architecture.md) | Components and flows |
| [Domain model](docs/domain.md) | Money, accounts, cycles, policies |
| [Grammar](docs/grammar.md) | The entry command language |
| [UI design system](docs/ui.md) | Tokens, components, patterns and screens |
| [Decisions](docs/adr/) | Accepted Architecture Decision Records |
| [Privacy](docs/privacy.md) | What leaves your device |

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). In short: branch from `dev`, use
Conventional Commits, sign off your commits (`git commit -s`), link an issue,
and never include real financial or personal data. AI coding agents should
start with [AGENTS.md](AGENTS.md).

Security issues: see [SECURITY.md](SECURITY.md).

## Name and brand

"Allotr" and its logo identify this project. You are welcome to fork the code
under the MIT license. If your fork changes behaviour and is distributed or
hosted for others, please give it a different name and logo so users can tell
the projects apart.

## License

[MIT](LICENSE)

The plugin bundles the Geist and Geist Mono typefaces, licensed under the SIL
Open Font License 1.1. Other third-party licences are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
