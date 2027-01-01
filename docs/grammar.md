# Allotr — Command grammar

One grammar is used for the command line. It is
deterministic, works offline and never needs AI. When AI is enabled, lines the
grammar cannot parse are passed to the LLM, which returns a proposal for the
user to confirm ([domain.md](domain.md#ai-boundaries)).

All examples use made-up accounts and amounts.

**What is built.** `packages/parser` reads `entry`, `split`, `iou` (`owe:`) and
`transfer`, and `GET /v1/parse` serves it
([architecture.md](architecture.md#5-api)). `lend:`, `borrow:`, `from:`, `bal`,
`payday`, `rate`, `undo` and `?` are recognised and named, but not parsed yet.
The command line in the UI uses it ([ui.md](ui.md#3-shell)). Still planned:
batches of several lines, user aliases (until then a name resolves in full, by
its unique beginning or by its last word) and default accounts for spending
and income (until then the caller names one: the command line sends the one
chosen beside it, else the one last used).

## Syntax (v1)

```
entry     := amount ws category [ws "@" account [ws number]] [ws date]
             [ws time] [ws "!outside"] [ws ("!spread" | "!today")]
             [ws "#" tag]* [ws "//" note]
amount    := ("+" | "-") [symbol] number [ws code]     # -12.50 · -€45 · -45 EUR
split     := amount ws (category ws number)+           # -80 groceries 60 home 20
iou       := entry ws "owe:" name ws number            # part of an entry owed to me
                                                       # (a split bill: the rest is mine)
repay     := "+" number ws "from:" name [ws "@" account]
loan      := ("lend:" | "borrow:") name ws amount [ws "@" account] [ws date]
             [ws "due:" date] [ws "#" tag]* [ws "//" note]   # an IOU with no bill
transfer  := "=" number [ws code] ws account ">" account [ws number] [ws date]
balance   := "bal" [ws account [ws number]]            # query or reconcile
payday    := "payday" ws date
rate      := "rate" ws code [ws code] ws number        # manual exchange rate
undo      := "undo" [ws id]
query     := "?" text                                  # AI only
date      := dd "/" mm ["/" yyyy] | "today" | "yesterday" | "yday"
time      := hh ":" mm                                 # 24-hour, such as 08:15
code      := ISO 4217 alphabetic code, case-insensitive
```

- `-` is spending, `+` is income.
- `time` is when the entry happened, in the user's timezone. It is kept only
  when the user has entry times turned on (domain.md "Order within a day");
  otherwise it is dropped and the proposal says so.
- `owe:` records an IOU (domain.md "IOUs"): the entry is the whole payment,
  the number after the name is what that person owes, and the rest is the
  user's own share, an expense in the entry's category. `owe:` may repeat for
  more people. `from:` names a person, not an IOU: it settles that person's oldest
  open IOU first, the surplus going to the next, and fails if the amount is
  more than they owe.
- `lend:` and `borrow:` record an IOU with no bill (domain.md "IOUs"): the
  amount is unsigned, because it is neither spending nor income, and the whole
  amount is owed by or to the named person. There is no category. The prefix
  may repeat (`lend:alex 30 lend:sam 20`) to lend to several people from one
  entry, and `due:` sets the IOU's due date. Lending takes cash out of the
  account and borrowing brings it in, the same as the API (`/v1/ious`).
- `!outside` marks a spending entry as paid with money that was never the
  user's to budget, such as a gift (domain.md "Funding"). It is left out of
  the cycle's spending, pace and calendar heat, and shown apart in reports.
  It is only valid on spending: on income, a transfer, `lend:` or `borrow:`
  the line fails with the closest valid form. The marker's spelling is one
  constant in the parser.
- `!spread` takes a spending entry from every day left to payday instead of
  from its own day, and `!today` counts it against its day when its category
  says to spread (domain.md "Spread spending"). Without either the category
  decides. They go with spending in one category, `owe:` included, where they
  are about the user's own share. On income, a transfer or a split across
  categories the line fails.
- Names (accounts, categories) resolve through the user's aliases,
  case-insensitively.
- The number in `bal` is the bank's balance; for an account holding a debt
  it is the amount owed as the statement shows it (see domain.md
  "Reconciling a debt").

## Examples

```
-12.50 food                       spend $12.50 on Food from the default account
-4 coffee @card                   spend from Daily Card
-79 food @wallet 28/08            back-dated entry
-4 coffee 08:15                   with the time it happened
-80 groceries 60 home 20          split across two categories
-60 dinner owe:alex 30            paid $60; $30 is owed back by Alex
-39.83 shoes !outside             paid with a gift, so it is not cycle spending
-120 home !spread                 lowers each day to payday a little, not today
-9 home !today                    counts today, though Home is set to spread
lend:alex 50 @card                lent Alex $50 from Daily Card
lend:alex 50 due:15/11            the same, due back on 15 November
borrow:sam 80 @card               Sam lent me $80; reserved until I pay it back
+30 from:alex @card               Alex repays
+4000 salary                      paycheck (opens a new cycle)
=300 main>card                    transfer between accounts
=100 usd-card>eur-wallet 91.50    cross-currency transfer, both amounts recorded
-45 EUR food @card 49.20          €45 purchase charged as $49.20
bal card 65.18                    reconcile Daily Card against the bank
payday 25/10                      override the next payday
rate eur 1.09                     set a manual exchange rate
undo                              reverse the last entry
? food this cycle vs last         AI question
```

## Batches and dates

- A message with several lines logs a batch; each line is parsed on its own.
- A line without a date inherits the date of the previous dated line in the
  same message; otherwise it is today (in the user's timezone).
- A time is never inherited: a line without one has no time, or the current
  time when the user's setting fills it in.

## Defaults

- Spending without `@account` uses the category's default account, then the
  user's default spending account.
- Income without `@account` uses the default income account.
- An amount without a currency uses the account's currency. Ambiguous symbols
  (`$`, `¥`, `kr`) resolve to the user's default currency first; ISO codes are
  always exact.
- A foreign amount on an account in another currency asks for the charged
  amount unless it is given.

## Errors

A line that fails to parse is never committed. The reply names the
problem and shows the closest valid form, e.g.:

```
Couldn't read "-12.50 fod": unknown category "fod". Did you mean "food"?
```

## Tests

Every grammar rule has golden cases in `testdata/golden/` (input line →
expected JSON). Parse-error reports from users become new golden cases.
