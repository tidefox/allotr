# 0045. A refund belongs to its purchase and lowers that category's spending

- Status: Accepted
- Date: 2026-12-30

## Context

A shop refund could only be recorded as income. It never lowered what its
category spent, and it gave the budget nothing back. Money returned for a
purchase is not money earned: it undoes part of an expense that already
happened, possibly in an earlier period whose figures the user has seen.

## Decision

**The entry.** A refund is an entry of kind `expense` whose Expenses postings
are all negative: the money arrives in a user account and comes off the
purchase's categories. Core's `isRefund` is the one rule that says so. A
table, `refund_links`, names the purchase each refund gives money back for.
The refund carries the purchase's payee and funding.

**What it may be.** A purchase is a live expense with the user's own share in
a category; a split bill's share counts, what people owe does not. Refunds of
one purchase never add up to more than that share. A refund is in the
purchase's currency, into any account of that currency, and is dated on or
after the purchase. A purchase priced in another currency than the account
paid cannot be refunded yet. A balance adjustment cannot be refunded. An
outside-funded purchase has outside-funded refunds. A bill payment can be
refunded; the bill stays paid. Over a split purchase a refund is shared in
proportion to what is left on each line (largest remainder), unless the lines
are given.

**Where it counts.** A refund lowers spending in its category **on its own
day**. It is not income: not in earnings, other inflows or the savings rate,
and it never opens a cycle. Past periods do not change, so a period's
category total can be below zero when more came back than was spent in it.

**Budgets.** In the budget period of the purchase it refills what the
purchase's cover took, in reverse order, and lowers `spent`. In a later
period, nothing already counted is rewritten: a budget that carries over gets
back what it gave, and the rest is free money.

**The daily number.** A refund of a purchase dated the same day cancels its
part of that day's spending. Any other refund is money coming in, like income:
it is spread over the days left, and today's spending does not move.

**Keeping them together.** A purchase with a live refund is not deleted. An
edit, split, restore or revert of either entry moves the link in the same
database transaction, and a refund that no longer matches its purchase is
replaced by one that does, or the change is refused. Committed entries never
change. Links are not fact events: like withdrawal links (ADR 0038) they are
settings beside the facts, so they do not travel between devices yet. A
refund's recorded event uses fact schema 3, so an older build that receives
one turns read-only (ADR 0035) instead of mistaking it for spending.

**Linking income.** An income entry can become the refund of a purchase: it is
reversed and replaced by a refund of the same amount, day, account, note and
tags. The link remembers its income category and payee, so it can be unlinked.

The income class `refund` stays for money with no purchase in the ledger, such
as a tax refund. Existing entries are left as they are.

## Alternatives

- **A new transaction kind.** The `kind` column has a `CHECK` that only a
  table rebuild can change, and funding and payees already work for expenses.
- **Income with a link.** Every place that reads income would have had to
  leave linked entries out, and the category would be an income category.
- **Netting the purchase itself.** It would rewrite periods the user has
  already seen, and lose when the money arrived.

## Consequences

- Category reports, trends, cycle and month summaries, transaction totals and
  the payee report are net of refunds by the refund's day.
- Code that means "money spent" must not take `kind = expense` alone to mean
  it: a refund is one too.
- Refunds in another currency than the purchase need a later decision.
