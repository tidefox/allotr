# 0048. Expected income and transfers are not money until they are logged

- Status: Accepted
- Date: 2026-12-30

## Context

Income and transfers that repeat had to be typed every time, and nothing said
when one was missing (FR-L10). Writing them without asking has two risks: the
same money recorded twice, and figures that count money which has not arrived.

## Decision

A **recurring entry** is a template for an income or a transfer, with a bill
schedule (ADR 0046) and a mode: `remind` (default), `auto` or `off` (paused).
Repeating expenses stay bills. The rules are in domain.md "Recurring entries".

**Nothing expected is counted.** No balance, daily number, budget, report or
forecast reads a template or an open date.

**What became of a due date** is one row in `recurring_dates` (migration
0034): `logged` with its entry, `skipped`, or `open` (the user has to decide).
A date with any row is never auto-posted. As with bill payments (ADR 0047), a
`logged` row counts only while its entry is in effect, and follows an edit,
revert or restore in the same database transaction.

**Posting once.** An auto-posted entry has the deterministic id and
idempotency key of `recurring:<id>:<due date>` (ADR 0034), and its row is
written in the same transaction. Only the last **3** due dates are caught up;
older ones are reminders.

**Before posting, look.** An entry with the same kind and accounts, an equal
or close amount, a date near the due date and, for income, the same category
or name holds the date back. The user links it, logs another anyway or skips.

**A paycheck is never auto-posted**, because it opens a cycle and starts the
payday plan. Nor is a transfer between currencies, whose received amount is
not known.

Saving such a template is refused, and the job checks again what is stored, so
an import cannot get around it.

**The job waits** while the database is being replaced, and while another
device's data waits for the user's choice.

## Alternatives considered

- **A recurring entry as a negative bill.** Bills reserve money. Reserving
  income would count money that is not there.
- **Post everything that was missed.** After months away this writes many
  entries at once, some of which did not happen.
- **Link a matching entry without asking.** A wrong link hides a due date.

## Consequences

- Changing a template changes what open dates will log; logged ones stay.
- A date whose entry was undone, or that was unlinked, is only reminded of.
- The job runs only while the plugin is loaded and its database open.
- Two devices that both post before they sync each hold the entry under the
  same id. Today they meet as two snapshots, the user keeps one, and the entry
  is there once. Merging events (ADR 0033) is not built, and the ledger id in
  the deterministic id is not yet shared between devices.
- An entry typed after a date was auto-posted is not detected.
