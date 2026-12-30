import { adjustmentEntries } from './adjustments.ts';
import { isRefund } from './refunds.ts';
import {
  money,
  type CurrencyCode,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import type { PayeeId, Transaction, TransactionId } from '../ledger/types.ts';
import type { LedgerView } from './types.ts';

// Top payees: what a period spent per payee, in each currency on its own.
// An entry's payee is the record it names (ADR 0044), never its note.
// Computed, never stored, and never summed across currencies, so no exchange
// rate is needed.
//
// What counts (docs/architecture.md, GET /v1/reports/payees):
// - Spending is what an entry posts to the expenses account, so an expense
//   counts, and so does a written-off loan, as in the category report.
//   Transfers, income and opening balances post nothing there and are left
//   out. A cover moves no money, so it has nothing to count.
// - A split is one entry: it adds 1 to the count and all its lines to the
//   total.
// - An entry that was undone, and its reversal, are both left out whatever
//   their dates, so an edit counts once, as the new entry. Entries posted by
//   reconciling are left out too: no one was paid.
// - Entries without a payee are not listed, but they are in `unnamed` and in
//   the currency's `total`.

/** What a payee id counts as now: renames and merges already followed. */
export type Payees = ReadonlyMap<
  PayeeId,
  Readonly<{ id: PayeeId; name: string }>
>;

/** One payee in one currency. */
export type PayeeTotal = Readonly<{
  payeeId: PayeeId;
  payee: string;
  /** Entries, not postings. */
  count: number;
  total: Money;
}>;

/** One currency's ranking. */
export type CurrencyPayees = Readonly<{
  currency: CurrencyCode;
  /** Net spending of every entry in the range, named or not, listed or not. */
  total: Money;
  /** The top payees, largest total first. */
  payees: readonly PayeeTotal[];
  /** Payees with spending that did not fit in `limit`. */
  more: number;
  /** Entries without a payee; null when there were none. */
  unnamed: Readonly<{ count: number; total: Money }> | null;
}>;

type Tally = { count: number; total: number };

const tally = (): Tally => ({ count: 0, total: 0 });

const byCode = (a: CurrencyCode, b: CurrencyCode) =>
  a < b ? -1 : a > b ? 1 : 0;

/**
 * The `limit` biggest payees per currency for entries dated from `from` to
 * `to`. Ranked by total, then count, then name, so the order is total and
 * stable. Payees whose net spending is not above zero (a refund booked
 * against them) are not listed. Currencies are in code order; one with no
 * spending is left out.
 */
export function topPayees(
  view: LedgerView,
  range: Readonly<{
    from: LocalDate;
    to: LocalDate;
    /** Only entries it accepts count (ADR 0039). */
    within?: ((t: Transaction) => boolean) | undefined;
  }>,
  limit: number,
  payees: Payees,
): CurrencyPayees[] {
  const undone = new Set<TransactionId>();
  for (const t of view.ledger) {
    if (t.reversesId !== null) {
      undone.add(t.id);
      undone.add(t.reversesId);
    }
  }
  const adjustments = adjustmentEntries(view);

  type Named = Tally & { id: PayeeId; name: string };
  type Group = { total: number; unnamed: Tally; payees: Map<PayeeId, Named> };
  const groups = new Map<CurrencyCode, Group>();
  for (const t of view.ledger) {
    if (t.occurredOn < range.from || t.occurredOn > range.to) continue;
    if (range.within?.(t) === false) continue;
    if (undone.has(t.id) || adjustments.has(t.id)) continue;
    const payee = t.payeeId === null ? undefined : payees.get(t.payeeId);
    const spent = new Map<CurrencyCode, number>();
    for (const p of t.postings) {
      if (view.chart.get(p.accountId)?.systemRole !== 'expenses') continue;
      spent.set(
        p.amount.currency,
        (spent.get(p.amount.currency) ?? 0) + p.amount.amountMinor,
      );
    }
    for (const [currency, amount] of spent) {
      const group = groups.get(currency) ?? {
        total: 0,
        unnamed: tally(),
        payees: new Map<PayeeId, Named>(),
      };
      groups.set(currency, group);
      group.total += amount;
      let into = group.unnamed;
      if (payee !== undefined) {
        const named = group.payees.get(payee.id) ?? {
          ...tally(),
          id: payee.id,
          name: payee.name,
        };
        group.payees.set(payee.id, named);
        into = named;
      }
      // A refund lowers the total; it is not another purchase.
      if (!isRefund(view.chart, t)) into.count += 1;
      into.total += amount;
    }
  }

  return [...groups]
    .sort(([a], [b]) => byCode(a, b))
    .map(([currency, group]) => {
      const ranked = [...group.payees.values()]
        .filter((p) => p.total > 0)
        .sort(
          (a, b) =>
            b.total - a.total ||
            b.count - a.count ||
            (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1),
        );
      return {
        currency,
        total: money(group.total, currency),
        payees: ranked.slice(0, limit).map((p) => ({
          payeeId: p.id,
          payee: p.name,
          count: p.count,
          total: money(p.total, currency),
        })),
        more: Math.max(0, ranked.length - limit),
        unnamed:
          group.unnamed.count === 0 && group.unnamed.total === 0
            ? null
            : {
                count: group.unnamed.count,
                total: money(group.unnamed.total, currency),
              },
      };
    })
    .filter((g) => g.total.amountMinor !== 0 || g.payees.length > 0);
}
