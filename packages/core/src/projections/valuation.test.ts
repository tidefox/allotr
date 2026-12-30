import { money, parseRate, type CurrencyCode } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { expense, income, opening, refund } from '../ledger/build.ts';
import { lend, repayment, writeOffReceivable } from '../ledger/ious.ts';
import { food, meta, salary } from '../ledger/testing.ts';
import { accountId, categoryId, type Transaction } from '../ledger/types.ts';
import { cycleAllocation } from './allocation.ts';
import { budgetStatus } from './budget-status.ts';
import { budgetId } from './budgets.ts';
import { categoryTotalsBetween } from './category-summary.ts';
import { budgetFold, dailyFiguresOn } from './daily.ts';
import { iouId, type Iou, type IouSettlement } from './ious.ts';
import { paydayPlan } from './plan.ts';
import type { RefundLink } from './refunds.ts';
import {
  card,
  chart,
  day,
  settings,
  usd,
  view,
  wallet,
  must,
} from './testing.ts';
import { billId, type ExchangeRate, type LedgerView } from './types.ts';
import { valuationOf } from './valuation.ts';

// What an entry cost is fixed on its own day (ADR 0050). Made-up figures.

const fun = categoryId('fun');
const transit = categoryId('transit');
const dollars = (n: number) => money(n, 'USD');
const euros = (n: number) => money(n, 'EUR');
const today = day('2026-03-20');

const rate = (asOf: string, value: string): ExchangeRate => ({
  base: 'EUR' as CurrencyCode,
  quote: usd,
  rate: parseRate(value),
  asOf: day(asOf),
});
/** EUR 1 is $1.10 from 1 March and $1.20 from 10 March. */
const rates = [rate('2026-03-01', '1.10'), rate('2026-03-10', '1.20')];

const openings = [
  opening(chart, meta('2026-03-01'), {
    accountId: card,
    amount: dollars(100_000),
  }),
  opening(chart, meta('2026-03-01'), {
    accountId: wallet,
    amount: euros(100_000),
  }),
];

function asView(
  entries: readonly Transaction[],
  overrides: Partial<LedgerView> = {},
): LedgerView {
  return view([...openings, ...entries], {
    rates,
    settings: settings({ startedOn: day('2026-03-01') }),
    budgets: {
      budgets: [
        {
          id: budgetId('food'),
          name: 'Food',
          target: { kind: 'category', categoryId: food },
          mode: 'daily',
          leftover: 'free',
          startedOn: day('2026-03-01'),
          endedOn: null,
          amounts: [{ from: day('2026-03-01'), amount: dollars(90_000) }],
        },
      ],
      categories: new Map([[food, { parent: null, mergedInto: null }]]),
      entryTags: new Map(),
    },
    ...overrides,
  });
}

const spentOn = (v: LedgerView) =>
  budgetStatus(v, today).lines[0]?.spent.amountMinor;

const reported = (v: LedgerView) =>
  categoryTotalsBetween(
    v,
    { from: day('2026-03-01'), to: today, asOf: today },
    'expenses',
  );

const costs = (v: LedgerView, entry: Transaction) =>
  valuationOf(v, today).values(entry);

/** The value of the entry's category and people legs, added up. */
const cost = (v: LedgerView, entry: Transaction) =>
  costs(v, entry).reduce<bigint>((sum, value, i) => {
    const account = chart.get(must(entry.postings[i]).accountId);
    return account?.systemRole === 'expenses' ||
      account?.systemRole === 'receivables'
      ? sum + (value ?? 0n)
      : sum;
  }, 0n);

const buy = (on: string, amount: number, account = wallet) =>
  expense(chart, meta(on), {
    accountId: account,
    amount: account === wallet ? euros(amount) : dollars(amount),
    categoryId: food,
  });

describe('an entry’s cost', () => {
  it('is what left an account in the default currency', () => {
    // EUR 100 on a USD card that took $110, seen when EUR 1 is $1.20.
    const dinner = expense(chart, meta('2026-03-05'), {
      accountId: card,
      amount: dollars(11_000),
      foreignAmount: euros(10_000),
      categoryId: food,
    });
    const v = asView([dinner]);
    expect(spentOn(v)).toBe(11_000);
    expect(reported(v).totals).toEqual([
      { categoryId: food, amount: dollars(11_000) },
    ]);
    expect(dailyFiguresOn(v, today).cycleSpent).toEqual(dollars(11_000));
    // No rate is looked up at all.
    expect(reported({ ...v, rates: [] })).toEqual(reported(v));
  });

  it('is converted at the rate of its day otherwise', () => {
    const v = asView([buy('2026-03-05', 10_000), buy('2026-03-15', 10_000)]);
    const later = { ...v, rates: [...rates, rate('2026-03-18', '1.30')] };
    expect(spentOn(later)).toBe(11_000 + 12_000);
    expect(reported(later).totals[0]?.amount).toEqual(dollars(23_000));
  });

  it('shares a paid amount over a split so the lines add up', () => {
    const split = expense(chart, meta('2026-03-05'), {
      accountId: card,
      amount: dollars(1_000),
      foreignAmount: euros(300),
      lines: [
        { categoryId: food, amount: euros(100) },
        { categoryId: fun, amount: euros(100) },
        { categoryId: transit, amount: euros(100) },
      ],
    });
    expect(reported(asView([split])).totals.map((t) => t.amount)).toEqual([
      dollars(334),
      dollars(333),
      dollars(333),
    ]);
  });

  it('takes the first later rate when none is as old as the entry', () => {
    const early = buy('2026-03-05', 10_000);
    const v = asView([early], {
      rates: [rate('2026-03-08', '1.15'), rate('2026-03-12', '1.20')],
    });
    expect(spentOn(v)).toBe(11_500);
    // A rate dated after the day asked about is not known yet.
    expect(valuationOf(v, day('2026-03-07')).values(early).includes(null)).toBe(
      true,
    );
  });

  it('is left out and flagged without any rate', () => {
    const v = asView([buy('2026-03-05', 10_000)], { rates: [] });
    expect(spentOn(v)).toBe(0);
    expect(reported(v)).toEqual({ totals: [], missingRates: ['EUR'] });
    expect(budgetStatus(v, today).missingRates).toEqual(['EUR']);
  });

  it('does not leave free money short because rates fell since', () => {
    const all = buy('2026-03-05', 100_000);
    const v = view([must(openings[1]), all], {
      rates: [rate('2026-03-01', '1.10'), rate('2026-03-10', '1.00')],
      settings: settings({ startedOn: day('2026-03-01') }),
      budgets: must(asView([]).budgets),
    });
    const line = budgetFold(v, today)?.spend[0];
    expect(line?.amount).toBe(110_000n);
    // $900 from the budget and the rest from free money, which held it.
    expect(line?.own).toBe(90_000n);
    expect(line?.covers).toEqual([{ source: 'free', amount: 20_000n }]);
    expect(line?.uncovered).toBe(0n);
    expect(budgetStatus(v, today).free).toEqual(dollars(0));
  });
});

describe('a price in the default currency', () => {
  // $50 paid from the EUR wallet, which gave EUR 45.20: a manual rate of
  // 1.10 for the day would make that $49.72.
  const priced = () =>
    expense(chart, meta('2026-03-05'), {
      accountId: wallet,
      amount: euros(4_520),
      foreignAmount: dollars(5_000),
      categoryId: food,
    });

  it('counts exactly, whatever the day’s rate says', () => {
    const bought = priced();
    const v = asView([bought]);
    expect(spentOn(v)).toBe(5_000);
    expect(cost(v, bought)).toBe(5_000n);
    expect(dailyFiguresOn(v, today).cycleSpent).toEqual(dollars(5_000));
    expect(cycleAllocation(v, today).spent).toEqual(dollars(5_000));
    expect(budgetFold(v, today)?.spend[0]?.uncovered).toBe(0n);
  });

  it('needs no rate at all', () => {
    const v = asView([priced()], { rates: [] });
    expect(spentOn(v)).toBe(5_000);
    expect(reported(v)).toEqual({
      totals: [{ categoryId: food, amount: dollars(5_000) }],
      missingRates: [],
    });
    expect(dailyFiguresOn(v, today).cycleSpent).toEqual(dollars(5_000));
  });

  it('keeps each line of a split', () => {
    const split = expense(chart, meta('2026-03-05'), {
      accountId: wallet,
      amount: euros(4_520),
      foreignAmount: dollars(5_000),
      lines: [
        { categoryId: food, amount: dollars(1_234) },
        { categoryId: fun, amount: dollars(3_766) },
      ],
    });
    expect(reported(asView([split])).totals.map((t) => t.amount)).toEqual([
      dollars(3_766),
      dollars(1_234),
    ]);
  });

  it('is cancelled exactly by a full refund', () => {
    // The wallet cannot hold dollars, so the refund is into the dollar card.
    const bought = priced();
    const back = refund(chart, meta('2026-03-15'), {
      accountId: card,
      lines: [{ categoryId: food, amount: dollars(5_000) }],
    });
    const v = asView([bought, back], {
      refundLinks: [{ refundId: back.id, purchaseId: bought.id }],
    });
    expect(reported(v).totals).toEqual([]);
    expect(spentOn(v)).toBe(0);
  });

  it('counts income exactly too', () => {
    const pay = income(chart, meta('2026-03-05'), {
      accountId: wallet,
      amount: euros(4_520),
      foreignAmount: dollars(5_000),
      categoryId: salary,
    });
    expect(
      categoryTotalsBetween(
        asView([pay]),
        { from: day('2026-03-01'), to: today, asOf: today },
        'income',
      ).totals,
    ).toEqual([{ categoryId: salary, amount: dollars(5_000) }]);
  });

  it('is what a bill paid with it takes from the payday plan', () => {
    const paid = priced();
    const v = asView([paid], {
      bills: [
        {
          id: billId('subscription'),
          amount: euros(4_520),
          dueDay: 5,
          payments: [
            {
              dueOn: day('2026-03-05'),
              paidOn: day('2026-03-05'),
              transactionId: paid.id,
              paid: euros(4_520),
            },
          ],
        },
      ],
    });
    expect(paydayPlan(v, today).bills).toEqual(dollars(5_000));
    expect(cycleAllocation(v, today).paidBills).toEqual(dollars(5_000));
  });
});

describe('refunds', () => {
  const purchase = () =>
    expense(chart, meta('2026-03-05'), {
      accountId: wallet,
      amount: euros(1_001),
      lines: [
        { categoryId: food, amount: euros(334) },
        { categoryId: fun, amount: euros(667) },
      ],
    });
  const back = (into: typeof card, amount: number, category = food) =>
    refund(chart, meta('2026-03-15'), {
      accountId: into,
      lines: [{ categoryId: category, amount: euros(amount) }],
    });
  const linked = (of: Transaction, refunds: readonly Transaction[]) =>
    asView([of, ...refunds], {
      refundLinks: refunds.map((r): RefundLink => ({
        refundId: r.id,
        purchaseId: of.id,
      })),
    });

  it('give back what the purchase cost, whole or in parts', () => {
    const bought = purchase();
    const parts = [
      back(wallet, 111),
      back(wallet, 111),
      back(wallet, 112),
      back(wallet, 667, fun),
    ];
    const v = linked(bought, parts);
    expect(reported(v).totals).toEqual([]);
    expect(parts.reduce((sum, r) => sum + cost(v, r), 0n)).toBe(
      -cost(v, bought),
    );
    // One part alone comes back at the purchase's rate, not the day's.
    const half = back(wallet, 334);
    expect(cost(linked(bought, [half]), half)).toBe(-367n);
  });

  it('into the default currency are what arrived', () => {
    const bought = purchase();
    const dollarsBack = refund(chart, meta('2026-03-15'), {
      accountId: card,
      lines: [{ categoryId: food, amount: dollars(400) }],
    });
    const arrived = expense(chart, meta('2026-03-05'), {
      accountId: card,
      amount: dollars(1_101),
      foreignAmount: euros(1_001),
      categoryId: food,
    });
    const v = linked(arrived, [dollarsBack]);
    expect(cost(v, dollarsBack)).toBe(-400n);
    expect(cost(linked(bought, []), bought)).toBe(1_101n);
  });
});

describe('repayments of a loan', () => {
  const loan = () =>
    lend(chart, meta('2026-03-05'), {
      accountId: wallet,
      owed: [euros(333), euros(668)],
    });
  const pay = (amount: number) =>
    repayment(chart, meta('2026-03-15'), {
      accountId: wallet,
      direction: 'owed-to-me',
      amount: euros(amount),
    });

  const withLoan = (
    lent: Transaction,
    settled: readonly (readonly [Transaction, IouSettlement['kind']])[],
  ) => {
    const iou: Iou = {
      id: iouId('i1'),
      direction: 'owed-to-me',
      person: 'Sam',
      amount: euros(1_001),
      originId: lent.id,
      recordedOn: day('2026-03-05'),
      dueOn: null,
      settlements: settled.map(([t, kind], i) => ({
        id: `s${String(i)}`,
        transactionId: t.id,
        kind,
        amount: euros(Math.abs(must(t.postings[0]).amount.amountMinor)),
        on: t.occurredOn,
        at: t.createdAt,
      })),
    };
    return asView([lent, ...settled.map(([t]) => t)], {
      ious: { ious: [iou], writeOffAfterDays: 90 },
    });
  };

  it('restore exactly what the loan took', () => {
    const lent = loan();
    const parts = [pay(100), pay(450), pay(451)];
    const v = withLoan(
      lent,
      parts.map((t) => [t, 'repayment'] as const),
    );
    expect(cost(v, lent)).toBe(1_101n);
    expect(parts.reduce((sum, t) => sum + cost(v, t), 0n)).toBe(-1_101n);
    const fold = must(budgetFold(v, today));
    expect(fold.spend[0]?.amount).toBe(1_101n);
    expect(
      fold.refills.reduce(
        (sum, r) => r.restored.reduce((s, x) => s + x.amount, sum + r.toFree),
        0n,
      ),
    ).toBe(1_101n);
  });

  it('value a write-off at the loan’s rate too', () => {
    const lent = loan();
    const some = pay(500);
    const rest = writeOffReceivable(chart, meta('2026-03-15'), {
      amount: euros(501),
      categoryId: fun,
    });
    const v = withLoan(lent, [
      [some, 'repayment'],
      [rest, 'write-off'],
    ]);
    expect(cost(v, some)).toBe(-550n);
    expect(reported(v).totals).toEqual([
      { categoryId: fun, amount: dollars(551) },
    ]);
  });
});

describe('an entry two accounts paid', () => {
  it('shares its cost per account, however many postings say it', () => {
    // KWD 3,408.951 at 3.25, part of it from savings in three amounts. Shared
    // out posting by posting, the card's part would differ by a cent.
    const dinar = (n: number) => money(n, 'KWD');
    const whole = expense(chart, meta('2026-03-05'), {
      accountId: accountId('card-KWD'),
      amount: dinar(3_408_951),
      categoryId: food,
    });
    const paidWith = (savings: readonly number[]): Transaction => ({
      ...whole,
      postings: [
        ...whole.postings.map((p, i) =>
          i === 0
            ? {
                ...p,
                amount: dinar(savings.reduce((a, b) => a + b, -3_408_951)),
              }
            : p,
        ),
        ...savings.map((n) => ({
          accountId: accountId('savings-KWD'),
          amount: dinar(-n),
          categoryId: null,
        })),
      ],
    });
    const values = (entry: Transaction) =>
      valuationOf(
        view([entry], {
          rates: [
            {
              base: 'KWD' as CurrencyCode,
              quote: usd,
              rate: parseRate('3.25'),
              asOf: day('2026-03-01'),
            },
          ],
        }),
        today,
      ).values(entry);
    const one = values(paidWith([1_257_614]));
    const three = values(paidWith([1_154_532, 20_616, 82_466]));
    expect(three[0]).toBe(one[0]);
    expect(three.slice(2).reduce((sum: bigint, v) => sum + (v ?? 0n), 0n)).toBe(
      one[2],
    );
  });
});
