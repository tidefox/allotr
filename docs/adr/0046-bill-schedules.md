# 0046. A bill has a schedule, and changing it keeps what is open

- Status: Accepted
- Date: 2026-12-30

## Context

A bill could only be due monthly, on one day. Weekly, fortnightly, quarterly
and yearly bills could not be recorded. And moving a bill's due day restarted
its carry-over, so a due date still unpaid from an earlier cycle silently
stopped being reserved.

## Decision

**A schedule** is every N weeks, months or years, from a first due date. Weeks
step exactly 7 × N days. Months and years keep the wanted day of the month and
use a shorter month's last day. One function in `core` gives the due dates,
and everything that reads them asks it. Reserving is unchanged: every due date
in the cycle and every open earlier one, so a weekly bill is reserved several
times in a cycle and a yearly one only in the cycle it falls due in. Payments
and skips are per due date.

**A change** keeps the due dates up to today, and through the last one already
paid or skipped, as they were. The new rhythm holds after them. A calendar
month that already had a due date gets no second one from a rhythm in months
or years.

**Storage.** `bills.schedule` (migration 0032) holds dated segments, each a
rhythm with the days it holds for. It is empty for a bill due every month on
`due_day`, which is every bill from before and any change that reads the same.
It is one column, written whole, rather than a table of its own: a bill has few
segments, they are only read together, and nothing queries across them.

**Formats.** The bundle (version 1) has an optional `schedule` on a bill,
written only when the column is set.

## Alternatives considered

- **Move the carry-over day, as before.** Simple, but open due dates are lost.
- **Record each due date as a row.** Nothing to recompute, but rows would have
  to be made ahead by a job, and several devices would make them differently.
- **A general recurrence rule** (nth weekday, several days a month). More than
  bills have needed, and much harder to say in words.

## Consequences

- Setting aside a little each cycle toward a yearly bill is not done: it is
  reserved whole in the cycle it falls due in. A set-aside budget can cover it.
- Moving a bill to an earlier day of the month after that day has passed leaves
  the month without a due date, as the old one had not yet come. The form says
  the next due date before saving.
- A correction of a mistake is a change like any other: a due date that has
  passed stays open until it is skipped.
- A plain ledger still opens in older builds. A bundle with a `schedule` does
  not.
