import type { CurrencyCode, LocalDate, Money } from '@allotr/shared';
import type { AccountId, Transaction } from '../ledger/types.ts';
import type { LedgerView } from './types.ts';
import {
  count,
  figureOf,
  valuationOf,
  valued,
  type Valued,
} from './valuation.ts';

// The ledger's day totals (spec §11.2): what a day's entries did to the
// user's own accounts, in the default currency at what each entry cost or
// brought in (ADR 0050). Postings on system accounts (income, expenses,
// equity) are left out, so spending counts against the day, income for it, a
// transfer between the user's accounts nets to nothing, and an undo cancels
// its entry. With an account, only that account's postings count, as a list
// filtered by it shows; with several, the postings of any of them count.

export type DayTotal = Readonly<{
  date: LocalDate;
  net: Money;
  /** Currencies without a rate to the default one, left out. */
  missingRates: readonly CurrencyCode[];
}>;

/** One total per day that has entries, newest first. */
export function dayNetTotals(
  view: LedgerView,
  /** Entries of `view.ledger`. */
  entries: readonly Transaction[],
  /** The day asked about. */
  asOf: LocalDate,
  accounts?: readonly AccountId[],
): DayTotal[] {
  const valuation = valuationOf(view, asOf);
  const byDay = new Map<LocalDate, Valued>();
  for (const entry of entries) {
    const total = byDay.get(entry.occurredOn) ?? valued();
    byDay.set(entry.occurredOn, total);
    for (const [i, posting] of entry.postings.entries()) {
      const owner = view.chart.get(posting.accountId);
      if (owner === undefined || owner.systemRole !== null) continue;
      if (accounts !== undefined && !accounts.includes(posting.accountId)) {
        continue;
      }
      count(
        total,
        valuation.values(entry)[i] ?? null,
        posting.amount.currency,
        BigInt(posting.amount.amountMinor),
      );
    }
  }
  return [...byDay]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, total]) => {
      const figure = figureOf(total, valuation.currency);
      return {
        date,
        net: figure.amount,
        missingRates: [...figure.missingRates],
      };
    });
}
