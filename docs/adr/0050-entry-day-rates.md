# 0050. Spending is converted at the rate of its own day

- Status: Accepted
- Date: 2026-12-30

## Context

[ADR 0010](0010-multi-currency.md) converts every foreign amount at display
time, with the rate of the day asked about. That is right for money still
held, and wrong for money already spent. A EUR 100 dinner paid from a USD
card when a euro was $1.10 took $110 from the card; once the rate is 1.20 a
budget showed it as $120. Past spending moved with every new rate, and figures
that converted on different days disagreed about the same entry.

## Decision

Spending and income are converted **once, at the rate of the day they
happened**. Balances and plans keep the rate of the day asked about. ADR 0010
is otherwise unchanged: real amounts are stored, rates are manual or implied,
and nothing converted is written to the ledger.

1. An amount already known in the default currency counts exactly, with no rate
   lookup: what moved if the account is in it, else the price if that is
   stated in it (a price paid from a foreign account). Both sides of the entry
   share that one figure, so category lines and what people owe of a split
   bill add up: shares round down, and the units left go to the largest
   remainders, ties to the earlier line.
2. Otherwise the amount that moved is converted at the latest rate dated on or
   before the entry's day.
3. With no rate that old but a later one up to the day asked about, the
   earliest later one applies. No rate at all: left out and flagged.
4. What reverses an entry follows it. An undo is its exact negative. A refund
   takes back its share of the purchase's cost, per category, except that one
   into a default-currency account is what arrived. A repayment or write-off
   of an IOU is its share of the loan's cost. Shares are taken from a running
   total, so parts always add up to the whole.
5. Balances (available, free money, net worth, savings, goals, emergency fund,
   pools, outstanding IOUs) and plans (budget amounts, reserved unpaid bills)
   use the rate of the day asked about. What rates do to held money shows in
   free money, not in spending.
6. Income follows the same rule as spending. Otherwise a cycle's income and
   spending would be measured on different days, and the savings rate and the
   allocation would not be coherent.
7. In the cycle allocation the paycheck, paid bills and spending are entry-day
   values, the rest is converted today, and `start` is their sum. The drift
   between the two lands in `carried`.
8. Free money just before an entry, which cover reads, is what the accounts
   hold after it at today's rate plus what the entry cost. An entry is
   uncovered only for what it actually left the accounts short.

One function in `core` values entries, and every surface that totals spending
or income asks it.

## Alternatives considered

- **Today's rate everywhere (ADR 0010 as it was).** Simple, but history moves
  and does not match what the bank took.
- **Store the converted amount with the entry.** Fixes the figure, but it
  would be in one default currency, which can change, and could disagree with
  the ledger.
- **A rate for each entry, stored when it is saved.** The same problem, and
  old entries would need one made up for them.
- **No fallback to a later rate.** Stricter, but anyone who added their first
  rate after spending would lose that spending from their figures.

## Consequences

- **Past figures shift once** for ledgers with foreign spending or income:
  closed cycles, reports, trends and budget periods now show what each entry
  cost. A ledger with one currency does not change.
- Adding a rate dated after an entry never changes its cost, if it already
  had a rate or was paid or priced in the default currency. Adding, correcting or
  removing a rate on or before its day still does.
- A carried budget leftover is now stable across rate changes on the spending
  side; the planned amount still follows today's rate.
- A foreign balance can drift from what its entries cost, so "opening plus
  income less spending" no longer equals a balance in the default currency.
  The pools' cycle figures are balances and can differ from the allocation.
- A category split in a foreign currency shares the converted total rather
  than converting each line, so a line can differ by a minor unit from before.
- A bill marked paid without an entry counts at the rate of the day it was
  marked paid.
- No stored data changes, and there is no migration.
