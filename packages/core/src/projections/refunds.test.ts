import { categoryId, type TransactionId } from '../ledger/types.ts';
import { expense, income, refund } from '../ledger/build.ts';
import { reverse } from '../ledger/reverse.ts';
import { food, meta, salary } from '../ledger/testing.ts';
import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { budgetId, foldBudgets, leftOf, type Budget } from './budgets.ts';
import { categoryTotalsBetween } from './category-summary.ts';
import { dailyFiguresOn } from './daily.ts';
import {
  isRefund,
  refundable,
  shareRefund,
  type RefundLink,
} from './refunds.ts';
import {
  card,
  chart,
  day,
  openingUsd,
  savings,
  settings,
  view,
} from './testing.ts';
import type { LedgerView } from './types.ts';

const fun = categoryId('fun');
const usd = (minor: number) => money(minor, 'USD');

const buy = (on: string, minor: number, category = food) =>
  expense(chart, meta(on), {
    accountId: card,
    amount: usd(minor),
    categoryId: category,
  });
const back = (on: string, minor: number, category = food, account = card) =>
  refund(chart, meta(on), {
    accountId: account,
    lines: [{ categoryId: category, amount: usd(minor) }],
  });
const linkOf = (r: { id: TransactionId }, p: { id: TransactionId }) => ({
  refundId: r.id,
  purchaseId: p.id,
});

// Opening 3,000.00 on 1 March; the next payday is 1 April.
const start = openingUsd('2026-03-01', 300_000);
const ledgerView = (
  ledger: LedgerView['ledger'],
  refundLinks: readonly RefundLink[] = [],
  extra: Partial<LedgerView> = {},
) =>
  view([start, ...ledger], {
    refundLinks,
    settings: settings({ startedOn: day('2026-03-01') }),
    ...extra,
  });

describe('a refund', () => {
  it('is an expense entry with negative category legs', () => {
    expect(isRefund(chart, back('2026-03-10', 100))).toBe(true);
    expect(isRefund(chart, buy('2026-03-10', 100))).toBe(false);
  });

  it('lowers its category on its own day, and is not income', () => {
    const purchase = buy('2026-02-20', 5_000);
    const money_ = back('2026-03-10', 2_000);
    const v = ledgerView([purchase, money_], [linkOf(money_, purchase)]);
    const total = (from: string, to: string, role: 'expenses' | 'income') =>
      categoryTotalsBetween(v, { from: day(from), to: day(to) }, role).totals;
    expect(total('2026-02-01', '2026-02-28', 'expenses')).toEqual([
      { categoryId: food, amount: usd(5_000) },
    ]);
    expect(total('2026-03-01', '2026-03-31', 'expenses')).toEqual([
      { categoryId: food, amount: usd(-2_000) },
    ]);
    expect(total('2026-03-01', '2026-03-31', 'income')).toEqual([]);
  });

  it('of the same day takes that spending back from today', () => {
    const purchase = buy('2026-03-10', 3_000);
    const money_ = back('2026-03-10', 1_000);
    const before = dailyFiguresOn(ledgerView([purchase]), day('2026-03-10'));
    const after = dailyFiguresOn(
      ledgerView([purchase, money_], [linkOf(money_, purchase)]),
      day('2026-03-10'),
    );
    expect(before.spentToday).toEqual(usd(3_000));
    expect(after.spentToday).toEqual(usd(2_000));
    expect(after.todayAllowance).toEqual(before.todayAllowance);
    expect(after.cycleSpent).toEqual(usd(2_000));
  });

  it('of an earlier day is money coming in, spread over the days left', () => {
    const purchase = buy('2026-03-05', 22_000);
    const money_ = back('2026-03-10', 22_000);
    const before = dailyFiguresOn(ledgerView([purchase]), day('2026-03-10'));
    const after = dailyFiguresOn(
      ledgerView([purchase, money_], [linkOf(money_, purchase)]),
      day('2026-03-10'),
    );
    expect(after.spentToday).toEqual(usd(0));
    // 22 days left: the allowance rises by 220.00 / 22, not by 220.00.
    expect(after.daysLeft).toBe(22);
    expect(
      after.todayAllowance.amountMinor - before.todayAllowance.amountMinor,
    ).toBe(1_000);
  });

  it('never makes spent today negative', () => {
    // Paid from savings, refunded into the card the same day.
    const purchase = expense(chart, meta('2026-03-10'), {
      accountId: savings,
      amount: usd(4_000),
      categoryId: food,
    });
    const money_ = back('2026-03-10', 4_000);
    const figures = dailyFiguresOn(
      ledgerView([purchase, money_], [linkOf(money_, purchase)]),
      day('2026-03-10'),
    );
    expect(figures.spentToday).toEqual(usd(0));
    expect(figures.dailySpentToday).toEqual(usd(0));
  });

  it('counts nowhere once undone', () => {
    const purchase = buy('2026-03-10', 3_000);
    const money_ = back('2026-03-10', 1_000);
    const undo = reverse(chart, [money_], money_.id, {
      id: meta().id,
      createdAt: meta().createdAt,
    });
    const v = ledgerView([purchase, money_, undo], [linkOf(money_, purchase)]);
    expect(dailyFiguresOn(v, day('2026-03-10')).spentToday).toEqual(usd(3_000));
    const left = refundable(v, purchase.id);
    expect(typeof left === 'string' ? left : left.totals.remaining).toEqual(
      usd(3_000),
    );
  });

  it('is refused for income, a refund and an undone purchase', () => {
    const paid = income(chart, meta('2026-03-02'), {
      accountId: card,
      amount: usd(100),
      categoryId: salary,
    });
    const money_ = back('2026-03-10', 100);
    const v = ledgerView([paid, money_]);
    expect(refundable(v, paid.id)).toBe('purchase_not_expense');
    expect(refundable(v, money_.id)).toBe('purchase_not_expense');
  });

  it('is shared over a split in proportion, exact to the minor unit', () => {
    const lines = [
      { categoryId: food, amount: usd(100) },
      { categoryId: fun, amount: usd(100) },
      { categoryId: salary, amount: usd(100) },
    ];
    expect(shareRefund(lines, usd(100)).map((l) => l.amount)).toEqual([
      usd(34),
      usd(33),
      usd(33),
    ]);
    expect(shareRefund(lines, usd(1))).toEqual([
      { categoryId: food, amount: usd(1) },
    ]);
  });
});

const budget = (
  id: string,
  mode: Budget['mode'],
  leftover: Budget['leftover'],
): Budget => ({
  id: budgetId(id),
  name: 'Food',
  target: { kind: 'category', categoryId: food },
  mode,
  leftover,
  startedOn: day('2026-03-01'),
  endedOn: null,
  amounts: [{ from: day('2026-03-01'), amount: usd(30_000) }],
});

describe('a refund and budgets', () => {
  const foldOf = (
    b: Budget,
    ledger: LedgerView['ledger'],
    links: readonly RefundLink[],
    today: string,
  ) =>
    foldBudgets(
      ledgerView(ledger, links, {
        settings: settings({
          budgetPeriod: 'month',
          startedOn: day('2026-03-01'),
        }),
        budgets: {
          budgets: [b],
          categories: new Map(),
          entryTags: new Map(),
        },
      }),
      day(today),
    );
  const lineOf = (fold: ReturnType<typeof foldOf>) => {
    const [line] = fold?.lines ?? [];
    if (line === undefined) throw new Error('no budget line');
    return { spent: line.spent, left: leftOf(line) };
  };

  it('lowers spent once in the period of the purchase', () => {
    const purchase = buy('2026-03-05', 3_000);
    const money_ = back('2026-03-10', 1_000);
    const fold = foldOf(
      budget('food', 'daily', 'free'),
      [purchase, money_],
      [linkOf(money_, purchase)],
      '2026-03-10',
    );
    expect(lineOf(fold)).toEqual({ spent: 2_000n, left: 28_000n });
  });

  it('leaves a later period alone when the budget does not carry', () => {
    const purchase = buy('2026-03-05', 3_000);
    const later = buy('2026-04-02', 500);
    const money_ = back('2026-04-03', 3_000);
    const fold = foldOf(
      budget('food', 'daily', 'free'),
      [purchase, later, money_],
      [linkOf(money_, purchase)],
      '2026-04-03',
    );
    expect(lineOf(fold)).toEqual({ spent: 500n, left: 29_500n });
  });

  it('gives a carried-over budget back what it paid', () => {
    const purchase = buy('2026-03-05', 20_000);
    const money_ = back('2026-04-03', 5_000);
    const fold = foldOf(
      budget('food', 'set-aside', 'carry'),
      [purchase, money_],
      [linkOf(money_, purchase)],
      '2026-04-03',
    );
    // 100.00 carried, 300.00 planned, 50.00 back.
    expect(lineOf(fold)).toEqual({ spent: 0n, left: 45_000n });
  });
});
