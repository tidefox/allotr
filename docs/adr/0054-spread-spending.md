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
- The choice is stored on the posting (`postings.spread`). A category holds
  only the default for new entries: spread, against today, or, for a
  subcategory, the same as its parent. Changing a category changes no entry.
- One entry can differ from its category: a switch in the log panel and the
  edit form, and `!spread` or `!today` in a typed line.
- Before saving, the log panel shows the daily number before and after.
- Like a paid bill, spread spending is left out of pace and the forecast.
  Cycle spending, budgets, category reports, the calendar and the weekly review
  count it in full.
- Money a set-aside budget pays was never in the daily number, so only the rest
  of a line is spread. A refund on the purchase's day follows its line.
- There is no other length to spread over, and nothing is carried past payday.
- An entry event with a spread line has `schema` 4. Others keep theirs.

Not chosen: a list of categories the number ignores (it would promise money
that is spent), and working the flag out from the category on reading (changing
a setting would rewrite past days).

## Consequences

- The day after, the number is the same whether a purchase was spread or not.
  Spreading changes which day shows it, never how much there is. A property
  test holds this.
- The later in the cycle, the less it helps: on the last day a spread purchase
  lowers the number by all of it.
- Marking everything as spread would empty "spent today", so the dashboard
  shows what was spread today and in this cycle.
- An older build cannot read a schema 4 event, or a bundle that has the new
  fields. All devices need the new build before the first entry is spread.
