# 0047. A bill payment is suggested, and stands only while its entry does

- Status: Accepted
- Date: 2026-12-30

## Context

A bill's payment logged as a plain expense counted twice: the expense lowered
what is available and the bill stayed reserved until someone marked the due
date paid. The API could link an entry, but nothing offered it.

A linked mark also outlived its entry. After an edit the due date stayed paid
by the replaced version, and after a delete it stayed paid by nothing.

## Decision

**Suggest, never link.** One pure rule in `core` pairs live expenses with open
due dates (domain.md "Matching a bill payment"). It needs the bill's account, a
date near the due date, and the bill's name with a close amount or its category
with the exact one. Each entry and each due date gets at most one suggestion.
Only the user links, because linking changes the figures.

**Turned-down suggestions** are kept in `bill_match_dismissals` (migration
0033): bill, due date and entry, with composite foreign keys. They follow an
edit of the entry. They are not in the JSON bundle: losing them only brings a
question back.

**A mark stands only while its entry does.** A mark whose linked entry has
been undone or replaced is not a payment: every read leaves it out, in the
same transaction that undid the entry, so no path can forget to release it.
The row stays until its due date is paid or skipped anew, which is how a
restore or revert brings it back. An edit, split, restore or revert moves the
mark to the new version when that one still paid the bill. A refund does not
undo its purchase, so a refunded payment stays (ADR 0045).

The same migration moves marks that edits had left behind to the version that
stands, when it still paid from the same account. Marks of deleted entries
stop counting.

## Alternatives considered

- **Link a confident match at once.** One wrong link moves the daily number
  without the user knowing why.
- **Delete the mark when its entry is undone.** Simple, but a restore could not
  bring it back, and every path that replaces an entry would have to remember.
- **Keep the due date paid**, as before. The reserve is released for money that
  was never spent.

## Consequences

- Deleting an entry that paid a bill lowers what is available by the reserve
  again, and the bill shows as due.
- Code that reads `bill_payments` has to leave out lapsed marks.
- Paying a due date in parts, one entry paying several, and paying from another
  account than the bill's are not supported.
- File import can ask the same rule about the entries it brings in.
