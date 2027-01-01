# 0054. Spending can be spread to payday

- Status: Accepted
- Date: 2027-01-01

## Context

The daily number answers "what can I spend today". An occasional larger
purchase, such as something for the home, uses up today and makes it look like
a failure, though the money was there for the whole cycle. Leaving such
purchases out of the number would be wrong the other way: the money is gone,
and the number would promise it again.

## Decision

- An expense line either counts against its day (the default, as before) or is
  *spread*. A spread line is left out of `spent_today`, so it comes out of the
  start of the day: today's allowance and that of every day left to payday drop
  a little, and today's own spending does not move.
- No line can be left out of the daily number altogether.
- A category says which: spread, against today, or, for a subcategory, the same
  as its parent. Its entries follow it as it is now, those already logged
  included.
- The user can choose for one entry instead: a switch in the log panel and the
  edit form, and `!spread` or `!today` in a typed line. Only that choice is
  stored (`postings.spread_choice`), and no change to a category moves it.
- Before saving, the log panel shows the daily number before and after.
- Spread spending is left out of day-to-day spending and of what the forecast
  learns from, like a paid bill. The pace figure counts it: left out, large
  spread purchases made a cycle that was over its pace look under it.
  Cycle spending, budgets, category reports, the calendar and the weekly review
  count it in full.
- It lowers what a single day is held against from its own day on, never for the
  days before it.
- Over the pace, the dashboard says what to keep to each day to be back on it in
  about a week. This is advice, and the daily
  number does not change.
- Money a set-aside budget pays was never in the daily number, so only the rest
  of a line is spread. A refund on the purchase's day follows its line.
- There is no other length to spread over, and nothing is carried past payday.
- An entry event with a choice on a line has `schema` 4. Others keep theirs.

Not chosen: a list of categories the number ignores (it would promise money
that is spent), and fixing what the category said on each entry as it is logged
(a change would then need every old entry edited by hand).

## Consequences

- The day after, the number is the same whether a purchase was spread or not.
  Spreading changes which day shows it, never how much there is. A property
  test holds this.
- The later in the cycle, the less it helps: on the last day a spread purchase
  lowers the number by all of it.
- Changing a category rewrites what past days and closed cycles show, such as
  their pace and days over it. Balances and budgets do not change.
- Marking everything as spread would empty "spent today", so the dashboard
  shows what was spread today and in this cycle.
- An older build cannot read a schema 4 event, or a bundle that has the new
  fields. All devices need the new build before the first choice is made.
