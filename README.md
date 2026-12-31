<div align="center">

# Allotr

**A budget inside Obsidian that answers one question:<br>how much can I spend today?**

[![CI](https://github.com/tidefox/allotr/actions/workflows/ci.yml/badge.svg)](https://github.com/tidefox/allotr/actions/workflows/ci.yml)
[![Status: in development](https://img.shields.io/badge/status-in%20development-orange)](#status)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![No telemetry](https://img.shields.io/badge/telemetry-none-success)](docs/privacy.md)

<img src="docs/images/dashboard-desktop.png" alt="The dashboard: $46.56 left today, spending per day against an even pace, budgets, the next seven days and where the paycheck went" width="100%">

</div>

## The idea

Your bank balance is a poor guide to what you can spend. Rent is in there, and
so is the money you meant to save. Allotr takes those out and divides the rest
by the days until you are paid again:

```
  money in your spending accounts
− bills still to pay
− what you owe people
− what you have set aside
= free money  ÷  days until payday  =  what you can spend a day
```

Savings are kept apart and **never** count unless you say so. Spend less today
and tomorrow's number goes up; spend more and it goes down.

## A look around

Everything in these pictures is made up.

<table>
  <tr>
    <td width="50%"><img src="docs/images/log-desktop.png" alt="Logging $42.80 at a noodle shop: the panel shows the usual account and that $22.26 would be left today"></td>
    <td width="50%"><img src="docs/images/budget-desktop.png" alt="Budgets with spent and left bars, and which budget covered an overspend"></td>
  </tr>
  <tr>
    <td align="center"><b>Log</b> · see what is left before you save</td>
    <td align="center"><b>Budget</b> · what is left, and what covered what</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/reports-desktop.png" alt="Reports: spending by category against budgets, top payees and spending per day"></td>
    <td width="50%" align="center"><img src="docs/images/dashboard-phone.png" alt="The dashboard on a phone, light theme" width="46%"> <img src="docs/images/log-phone.png" alt="Logging an entry on a phone, dark theme" width="46%"></td>
  </tr>
  <tr>
    <td align="center"><b>Reports</b> · categories, payees and pace</td>
    <td align="center"><b>Phone</b> · the same app in Obsidian mobile</td>
  </tr>
</table>

## What it does

**Budgets from paycheck to paycheck**

- A cycle runs from one payday to the next, not from the first of the month.
- Bills are reserved before their due date. Budgets cover a category or a tag
  without moving any money.
- When a budget runs out, the shortfall is taken from the places you chose, in
  your order. Bills are never touched.
- Savings goals, an emergency fund, money lent and borrowed, and split bills.
- A payday sheet divides a new paycheck in one step.

**Quick to log**

- Type a line on any screen, or open the log panel with `n`.
- The panel remembers the usual account and category for a payee.

```
-12.50 food                    spend from the account you used last
-4 coffee @card                spend from a named account
-80 groceries 60 home 20       split across two categories
-60 dinner owe:alex 30         Alex owes you half
=300 main>card                 move money between accounts
```

**Books you can trust**

- A double-entry ledger underneath. An edit or a delete is a reversal, so
  earlier versions are kept and can be restored.
- A late entry corrects every figure it affects, closed cycles included.
- Every ISO 4217 currency, with both real amounts kept when you pay in another
  one.

**Yours**

- No server, no account and **no network requests**.
- The ledger is saved into your vault, so the sync you already use carries it
  between devices.
- Export to JSON, CSV or Beancount, and import a JSON export.
- Light and dark themes, well-known terminal palettes, and an editor for your
  own.

**What it does not do:** connect to your bank, share a budget between people, or
track investments.

## Status

> [!WARNING]
> Allotr is in active development and has no release yet. Expect breaking
> changes, and do not let it hold the only copy of your finances.

[What comes next](docs/PRD.md#9-what-comes-next) is in the product
requirements.

## Install

Releases will appear on the
[releases page](https://github.com/tidefox/allotr/releases). Until the first
one, build the plugin yourself. You need Node.js 24, make and git.

```sh
git clone https://github.com/tidefox/allotr.git
cd allotr
corepack enable
make build
```

1. Copy the folder `docs/drafts/obsidian/build/allotr` into
   `<your vault>/.obsidian/plugins/`.
2. In Obsidian, open **Settings › Community plugins** and turn on **Allotr**.
3. Run **Allotr: Open** from the command palette. Setup asks for your accounts
   and payday, and then shows your first number.

It needs Obsidian 1.13 or later, on desktop or mobile.

## Your data

Allotr saves a full copy of the ledger in `Allotr/devices/` in your vault, with
dated backups. **These files are not encrypted.** Anyone who can read the vault
can read them, so do not publish it or keep it in a public repository.
[Privacy](docs/privacy.md) lists every place your data is kept.

## Documentation

| | |
|---|---|
| [Product requirements](docs/PRD.md) | What each feature must do, and what is built |
| [Domain model](docs/domain.md) | How money, cycles and budgets work |
| [Command grammar](docs/grammar.md) | Everything the command line reads |
| [Architecture](docs/architecture.md) | How the plugin fits together |
| [UI reference](docs/ui.md) | The design system and every screen |
| [Decisions](docs/adr/) | Why it is built this way |

## Contributing

Bug reports, ideas and pull requests are welcome; start with
[CONTRIBUTING.md](CONTRIBUTING.md). Never include real financial data in an
issue or a pull request. Report security problems
[privately](SECURITY.md).

## Name and brand

"Allotr" and its logo identify this project. You are welcome to fork the code
under the MIT license. If your fork changes behaviour and is distributed or
hosted for others, please give it a different name and logo so users can tell
the projects apart.

## License

[MIT](LICENSE)

The plugin bundles the JetBrains Mono and IBM Plex Sans Thai typefaces and
a few currency signs from Geist Mono, all under the SIL Open Font License 1.1. Other third-party licences are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
