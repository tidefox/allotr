# 0051. A bill payment says how much of an entry paid which due date

- Status: Accepted
- Date: 2026-12-30

## Context

A due date was paid by one mark or not at all ([ADR 0047](0047-bill-payment-matching.md)).
Rent paid in two transfers, or one card payment that covered two bills, could
not be recorded: the second transfer counted as spending while the bill stayed
reserved in full, or the bill was marked paid and the rest was forgotten.

## Decision

**One record for both.** A bill payment row says that an entry paid an amount
toward one bill's due date. A due date may have several rows, and an entry may
have several.

- A row **without an amount** settles its due date whatever was paid. This is
  what every mark before this decision is, and what linking or recording one
  payment for an untouched due date still writes. Nothing changes for a ledger
  that only pays in full.
- A row **with an amount** is a share. A due date is settled once its shares
  reach the amount due; until then it is part-paid, and what is left is
  reserved, due and late as the whole was. A payment is a part only when the
  user says so: otherwise it settles the due date.
- **Settling notes the amount due** on the row, so a later change of the
  bill's amount or estimate does not reopen it. "That was all of it" notes what
  was paid.
- One entry's shares add up to exactly what it took from the account, so it is
  entirely bill payment, and budgets and pace leave it out as a whole.
- A share stands only while its entry does (ADR 0047), and each on its own.
  When an edit changes the total of an entry with several shares, none is
  guessed at: all open and the edit says so.
- A part-paid due date cannot be skipped. Skipping means "not paid at all";
  "that was all of it" leaves the rest unpaid.

Suggestions stay as they were, and also pair an entry with what is left of a
part-paid due date. Parts and combinations are never guessed.

The rules in full are in domain.md "Bill parts". Migration 0036 rebuilds
`bill_payments`, which had one row per due date.

In the export bundle a share has `amount`, and `due` once noted. Both are
written only for shares, so a ledger without them exports as before. A build
from before this refuses a bundle that has them, and refuses a database with
migration 0036, and in both cases changes nothing (ADR 0035).

## Alternatives considered

- **A separate table of parts** beside the old marks. Two places would say
  whether a due date is paid, and every read would have to join them.
- **Always store amounts**, filling old marks from their entries. Figures of
  old ledgers would depend on the migration reading them right, and a plain
  mark would stop meaning "paid, whatever it cost", which is what a bill with
  an estimate needs.
- **Settle by comparing with the amount due at read time.** A raised estimate
  would reopen months that were paid.
- **Treat any smaller payment as a part.** A bill that comes in under its
  estimate would stay partly reserved.
- **Let one entry be partly bill and partly spending.** Every budget, pace and
  report rule that leaves bill payments out would have to work per amount.
- **Scale the shares when the entry's amount changes.** The result would be
  amounts nobody entered.

## Consequences

- What is reserved for a due date is the amount due less its shares. Paying a
  part lowers what is available and the reserve by the same amount.
- Code that asks whether a due date is paid has to add up its rows
  (`core` `bill-dues.ts`), not look for one.
- A bundle or vault with parts needs this version or a later one on every
  device.
- One entry cannot pay bills of different accounts, and paying across
  currencies is as limited as before.
