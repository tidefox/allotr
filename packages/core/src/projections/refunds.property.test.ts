import { addDays, localDate, money } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { expense, refund } from '../ledger/build.ts';
import { reinstate, reverse } from '../ledger/reverse.ts';
import { food } from '../ledger/testing.ts';
import {
  categoryId,
  transactionId,
  type Transaction,
} from '../ledger/types.ts';
import { budgetId, heldBy, type Budget } from './budgets.ts';
import { categoryTotalsBetween } from './category-summary.ts';
import { budgetFold, dailyFiguresOn } from './daily.ts';
import {
  categoryAmounts,
  refundable,
  refundAccount,
  shareRefund,
  type RefundLink,
} from './refunds.ts';
import {
  card,
  cash,
  chart,
  openingUsd,
  savings,
  settings,
  view,
} from './testing.ts';
import type { LedgerView } from './types.ts';

// Refund invariants over random histories of purchases, partial refunds,
// undos and restores (ADR 0045): category spending is purchases less live
// refunds, no purchase is refunded past its cost, balances follow, a budget
// counts a refund once, and the daily figures never go negative because of
// one. fast-check prints the seed of any failure.

const fun = categoryId('fun');
const march = localDate('2026-03-01');
const end = localDate('2026-05-31');

type Op =
  | { type: 'buy'; day: number; food: number; fun: number; from: number }
  | { type: 'refund'; pick: number; later: number; share: number; to: number }
  | { type: 'undo'; pick: number }
  | { type: 'restore'; pick: number };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    type: fc.constant('buy' as const),
    day: fc.nat(60),
    food: fc.integer({ min: 1, max: 50_000 }),
    fun: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 50_000 })),
    from: fc.nat(2),
  }),
  fc.record({
    type: fc.constant('refund' as const),
    pick: fc.nat(20),
    later: fc.oneof(fc.constant(0), fc.nat(45)),
    share: fc.integer({ min: 1, max: 100 }),
    to: fc.nat(2),
  }),
  fc.record({ type: fc.constant('undo' as const), pick: fc.nat(20) }),
  fc.record({ type: fc.constant('restore' as const), pick: fc.nat(20) }),
);

const accounts = [card, cash, savings] as const;

/** Plays the operations as the store would, refusing what it refuses. */
function play(ops: readonly Op[]) {
  let count = 0;
  const meta = (occurredOn: string) => {
    count += 1;
    const n = String(count).padStart(4, '0');
    return {
      id: transactionId(`t${n}`),
      occurredOn: localDate(occurredOn),
      createdAt: `2026-03-01T00:00:00.${n.slice(1)}Z`,
    };
  };
  const ledger: Transaction[] = [
    openingUsd('2026-03-01', 1_000_000, card),
    openingUsd('2026-03-01', 1_000_000, cash),
    openingUsd('2026-03-01', 1_000_000, savings),
  ];
  const links: RefundLink[] = [];
  /** Purchases and refunds that stand, and those that were undone. */
  const live: Transaction[] = [];
  const undone: Transaction[] = [];
  const purchaseOf = (t: Transaction) =>
    links.find((l) => l.refundId === t.id)?.purchaseId;
  const ledgerView = (): LedgerView =>
    view(ledger, {
      refundLinks: links,
      settings: settings({ budgetPeriod: 'month', startedOn: march }),
    });

  for (const op of ops) {
    if (op.type === 'buy') {
      const lines = [
        { categoryId: food, amount: money(op.food, 'USD') },
        ...(op.fun === 0
          ? []
          : [{ categoryId: fun, amount: money(op.fun, 'USD') }]),
      ];
      const entry = expense(chart, meta(addDays(march, op.day)), {
        accountId: accounts[op.from] ?? card,
        ...(lines.length === 1
          ? { amount: money(op.food, 'USD'), categoryId: food }
          : { amount: money(op.food + op.fun, 'USD'), lines }),
      });
      ledger.push(entry);
      live.push(entry);
    } else if (op.type === 'refund') {
      const purchases = live.filter((t) => purchaseOf(t) === undefined);
      const purchase = purchases[op.pick % Math.max(purchases.length, 1)];
      if (purchase === undefined) continue;
      const found = refundable(ledgerView(), purchase.id);
      if (typeof found === 'string') throw new Error(found);
      const left = found.totals.remaining.amountMinor;
      if (left === 0) continue;
      const amount = money(Math.ceil((left * op.share) / 100), 'USD');
      const entry = refund(
        chart,
        meta(addDays(purchase.occurredOn, op.later)),
        {
          accountId: accounts[op.to] ?? card,
          lines: shareRefund(found.remaining, amount),
        },
      );
      ledger.push(entry);
      links.push({ refundId: entry.id, purchaseId: purchase.id });
      live.push(entry);
    } else if (op.type === 'undo') {
      const target = live[op.pick % Math.max(live.length, 1)];
      if (target === undefined) continue;
      // A purchase with a live refund stays.
      if (live.some((t) => purchaseOf(t) === target.id)) continue;
      const n = meta(target.occurredOn);
      ledger.push(reverse(chart, ledger, target.id, n));
      live.splice(live.indexOf(target), 1);
      undone.push(target);
    } else {
      const target = undone[op.pick % Math.max(undone.length, 1)];
      if (target === undefined) continue;
      const of = purchaseOf(target);
      if (of !== undefined) {
        // The refund's amount has to be free again, on a purchase that stands.
        const found = refundable(ledgerView(), of);
        if (found === 'purchase_undone') continue;
        if (typeof found === 'string') throw new Error(found);
        const back = refundAccount(chart, target)?.amount.amountMinor ?? 0;
        if (back > found.totals.remaining.amountMinor) continue;
      }
      const copy = reinstate(chart, ledger, target.id, meta(target.occurredOn));
      ledger.push(copy);
      undone.splice(undone.indexOf(target), 1);
      live.push(copy);
      if (of !== undefined) {
        links.push({ refundId: copy.id, purchaseId: of });
      } else {
        // As the store does, its refunds' links follow it.
        links.forEach((l, i) => {
          if (l.purchaseId === target.id) {
            links[i] = { ...l, purchaseId: copy.id };
          }
        });
      }
    }
  }
  return { ledger, live, purchaseOf, view: ledgerView() };
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

const budget = (leftover: Budget['leftover']): Budget => ({
  id: budgetId('food'),
  name: 'Food',
  target: { kind: 'category', categoryId: food },
  mode: leftover === 'carry' ? 'set-aside' : 'daily',
  leftover,
  startedOn: march,
  endedOn: null,
  amounts: [{ from: march, amount: money(40_000, 'USD') }],
});

const opsArb = fc.array(opArb, { maxLength: 30 });

describe('refunds over random histories', () => {
  it('keep spending, the cap and balances right', async () => {
    await fc.assert(
      fc.property(opsArb, (ops) => {
        const { live, purchaseOf, view: v } = play(ops);
        const purchases = live.filter((t) => purchaseOf(t) === undefined);
        const refunds = live.filter((t) => purchaseOf(t) !== undefined);
        const cost = (entries: readonly Transaction[], category?: string) =>
          sum(
            entries.flatMap((t) =>
              categoryAmounts(chart, t)
                .filter(
                  (l) => category === undefined || l.categoryId === category,
                )
                .map((l) => l.amount.amountMinor),
            ),
          );
        const spent = new Map(
          categoryTotalsBetween(
            v,
            { from: march, to: addDays(end, 60) },
            'expenses',
          ).totals.map((t) => [t.categoryId, t.amount.amountMinor]),
        );
        for (const category of [food, fun]) {
          expect(spent.get(category) ?? 0).toBe(
            cost(purchases, category) - cost(refunds, category),
          );
          expect(spent.get(category) ?? 0).toBeGreaterThanOrEqual(0);
        }
        for (const purchase of purchases) {
          const given = refunds.filter((r) => purchaseOf(r) === purchase.id);
          for (const category of [food, fun]) {
            expect(cost(given, category)).toBeLessThanOrEqual(
              cost([purchase], category),
            );
          }
        }
        for (const account of accounts) {
          const held = sum(
            v.ledger.flatMap((t) =>
              t.postings
                .filter((p) => p.accountId === account)
                .map((p) => p.amount.amountMinor),
            ),
          );
          const out = sum(
            purchases.flatMap((t) =>
              t.postings
                .filter((p) => p.accountId === account)
                .map((p) => p.amount.amountMinor),
            ),
          );
          const backIn = sum(
            refunds.flatMap((t) =>
              t.postings
                .filter((p) => p.accountId === account)
                .map((p) => p.amount.amountMinor),
            ),
          );
          expect(held).toBe(1_000_000 + out + backIn);
        }
      }),
    );
  });

  it('count once in budgets and never leave nonsense', async () => {
    await fc.assert(
      fc.property(
        opsArb,
        fc.constantFrom('free' as const, 'carry' as const),
        fc.nat(91),
        (ops, leftover, at) => {
          const played = play(ops);
          const today = addDays(march, at);
          const withBudget = (v: LedgerView): LedgerView => ({
            ...v,
            budgets: {
              budgets: [budget(leftover)],
              categories: new Map(),
              entryTags: new Map(),
            },
          });
          const v = withBudget(played.view);
          const fold = budgetFold(v, today);
          for (const line of fold?.lines ?? []) {
            expect(line.spent >= 0n).toBe(true);
            expect(heldBy(line) >= 0n).toBe(true);
          }
          const figures = dailyFiguresOn(v, today);
          expect(figures.spentToday.amountMinor).toBeGreaterThanOrEqual(0);
          expect(figures.cycleSpent.amountMinor).toBeGreaterThanOrEqual(0);
          expect(figures.dailySpentToday.amountMinor).toBeGreaterThanOrEqual(0);

          // Refunding all of one more purchase on its own day changes nothing.
          const extra = expense(
            chart,
            {
              id: transactionId('x1'),
              occurredOn: today,
              createdAt: '2026-06-01T00:00:00.000Z',
            },
            { accountId: card, amount: money(1_234, 'USD'), categoryId: food },
          );
          const backAgain = refund(
            chart,
            {
              id: transactionId('x2'),
              occurredOn: today,
              createdAt: '2026-06-01T00:00:00.001Z',
            },
            {
              accountId: card,
              lines: [{ categoryId: food, amount: money(1_234, 'USD') }],
            },
          );
          const both = withBudget({
            ...played.view,
            ledger: [...played.view.ledger, extra, backAgain],
            refundLinks: [
              ...(played.view.refundLinks ?? []),
              { refundId: backAgain.id, purchaseId: extra.id },
            ],
          });
          expect(dailyFiguresOn(both, today)).toEqual(figures);
          expect(budgetFold(both, today)?.lines).toEqual(fold?.lines);
        },
      ),
      { numRuns: 300 },
    );
  });
});
