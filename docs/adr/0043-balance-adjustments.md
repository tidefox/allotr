# 0043. Balance adjustments are their own thing, never spending or income

- Status: Accepted
- Date: 2026-12-30

## Context

Reconciling an account posted the difference as an ordinary expense or income
in a category called "Unrecorded". People found that confusing, and totals
disagreed: some reports counted it as spending and others left it out, its
income side counted as earnings, and editing it, even just its note, turned
it into ordinary spending and dropped the reconciliation.

The money really is gone (or there), so balances must move. But nothing was
bought or earned.

## Decision

A difference posted by reconciling is a **balance adjustment**.

- It has no category. "Balance adjustment" is a label the interface and the
  exports show, not a stored category or note.
- It is never spending or income in any total. Reports that show a period's
  totals show the net of adjustments on a line of its own. Balances, net
  worth and history include it, so the daily number moves, but it is not
  spending of the day. The cycle allocation has a part for it.
- An entry is an adjustment because a reconciliation links to it, whatever
  category it carries. One rule in `core` decides, and every projection and
  total asks it.
- Editing its note, tags or time moves the link to the new version. Giving it
  a category explains the difference: it becomes an ordinary entry and the
  account stays reconciled (`reconciliations.explained`, migration 0029).
  Changing its amount, account or date, which needs a category, or deleting
  it, takes the reconciliation back. Going back to a version and restoring a
  deleted entry follow the same rules.
- Categories that only adjustments use (the old "Unrecorded" ones) are left
  out of category lists, pickers and exports.

## Alternatives considered

- **A category, as before, excluded by name or ID.** Categories can be
  renamed, merged and used by hand, so every total would depend on user data,
  and a picker would still offer it.
- **A system account and a new entry kind.** The clearest model for new data,
  but existing adjustments are committed entries, which are append-only.
  Covering them would mean rewriting history or keeping two rules.
- **The reconciliation's link** (chosen). It already exists, so old ledgers
  are covered without rewriting anything.

## Consequences

- Every new projection that totals spending or income has to leave
  adjustments out with the shared rule.
- The classification is derived from the reconciliations and the chain of
  edits, not stored on the entry.
- A bundle writes adjustments without a category, so older builds cannot
  import one that has them.
- An adjustment that was edited before this change already lost its link and
  stays an ordinary entry.
