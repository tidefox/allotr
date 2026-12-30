import { adjustmentEntries } from './adjustments.ts';
import {
  addDays,
  money,
  type CurrencyCode,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import { budgetView } from './withdrawal-links.ts';
import { accountBalances } from '../ledger/balances.ts';
import type { Transaction } from '../ledger/types.ts';
import { cycleOn, cycleSpan, cyclesOf, type CycleSpan } from './cycles.ts';
import { defaultPoolSetup, poolCounts, poolsOn, type PoolId } from './pools.ts';
import { liveRefunds } from './refunds.ts';
import type { LedgerView } from './types.ts';

// Pool figures for the open cycle (docs/domain.md "Pools"): what a counted
// pool's open accounts had to work with this cycle and what they hold now.
// Amounts stay per currency; converting to the default currency is the
// caller's job (ADR 0010). Savings and other pools that do not count get no
// figures, so nothing here can be added to the daily number by accident.

export type PoolCycleFigure = Readonly<{
  /** Per currency, sorted by code; zero sums are left out. */
  start: readonly Money[];
  left: readonly Money[];
}>;

function perCurrency(
  balances: ReadonlyMap<string, Money>,
  ids: readonly string[],
): Money[] {
  const sums = new Map<CurrencyCode, bigint>();
  for (const id of ids) {
    const balance = balances.get(id);
    if (balance === undefined) continue;
    sums.set(
      balance.currency,
      (sums.get(balance.currency) ?? 0n) + BigInt(balance.amountMinor),
    );
  }
  return [...sums]
    .filter(([, sum]) => sum !== 0n)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, sum]) => money(Number(sum), currency));
}

// The entries `start` reads: the ledger as it stood just before the cycle's
// first entry (its paycheck, on a day it cut), plus the income recorded since, as the cycle
// allocation's start counts it. An account opened during the cycle brings
// money that was already there, so its opening entry (and any undo of it)
// is moved onto that day, as in the cycle snapshot. An income entry keeps
// its date; an undo of one is income too, so the pair nets to nothing.
function startLedger(
  view: LedgerView,
  span: CycleSpan,
  openedOn: LocalDate,
): Transaction[] {
  const day = addDays(openedOn, -1);
  const inCycle = span.has;
  const openings = new Set(
    view.ledger
      .filter((t) => t.kind === 'opening' && inCycle(t))
      .map((t) => t.id),
  );
  const isIncome = (t: Transaction) =>
    t.postings.some(
      (p) => view.chart.get(p.accountId)?.systemRole === 'income',
    );
  // An adjustment corrects what there was to work with; it is not spending.
  const adjustments = adjustmentEntries(view);
  // A refund of an earlier day's purchase is money in, as income is.
  const dayOf = new Map(view.ledger.map((t) => [t.id, t.occurredOn]));
  const moneyBack = new Set(
    liveRefunds(view)
      .filter(
        ({ refund, purchaseId }) =>
          purchaseId === null || dayOf.get(purchaseId) !== refund.occurredOn,
      )
      .map(({ refund }) => refund.id),
  );
  return view.ledger.flatMap((t) => {
    if (span.before(t)) return [t];
    if (!inCycle(t)) return [];
    const opens =
      openings.has(t.id) ||
      (t.reversesId !== null && openings.has(t.reversesId));
    if (opens) return [{ ...t, occurredOn: day }];
    return isIncome(t) || adjustments.has(t.id) || moneyBack.has(t.id)
      ? [t]
      : [];
  });
}

/**
 * For each pool that counts toward the daily number today, what its open
 * accounts had to work with this cycle and what they hold now. `start` is
 * their balance at the end of the day before the cycle opened plus the
 * income they received since, so a paycheck on the opening day is in both
 * figures and spending is what separates them. Both read the same accounts
 * (those in the pool today), so moving an account between pools mid-cycle
 * never looks like spending. `left` exceeds `start` only when money came in
 * from outside the pool another way, such as a transfer from savings or a
 * refund. A back-dated entry or move changes the figures through the same
 * function.
 */
export function poolCycleFigures(
  input: LedgerView,
  today: LocalDate,
): ReadonlyMap<PoolId, PoolCycleFigure> {
  const view = budgetView(input);
  const setup = view.pools ?? defaultPoolSetup;
  const cycles = cyclesOf(view, today);
  const cycle = cycleOn(cycles, today);
  const span = cycleSpan(view.ledger, cycles, cycle, today);
  const startBalances = accountBalances(
    startLedger(view, span, cycle.openedOn),
  );
  const nowBalances = accountBalances(view.ledger, today);
  const members = new Map<PoolId, string[]>();
  for (const [id, pool] of poolsOn(view, today)) {
    if (view.chart.get(id)?.archived === true) continue;
    members.set(pool, [...(members.get(pool) ?? []), id]);
  }
  return new Map(
    setup.pools
      .filter((pool) =>
        poolCounts(pool, view.settings.countSavingsInDaily === true),
      )
      .map((pool) => {
        const ids = members.get(pool.id) ?? [];
        return [
          pool.id,
          {
            start: perCurrency(startBalances, ids),
            left: perCurrency(nowBalances, ids),
          },
        ] as const;
      }),
  );
}
