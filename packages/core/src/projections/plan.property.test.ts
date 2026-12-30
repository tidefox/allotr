import { addDays, localDate, money } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { expense } from '../ledger/build.ts';
import { food } from '../ledger/testing.ts';
import { cycleAllocation } from './allocation.ts';
import { transactionId, type Transaction } from '../ledger/types.ts';
import {
  emergencyFund,
  netWorthChange,
  netWorthOn,
  netWorthSeries,
  paydayPlan,
  savingsLine,
  weeklyReview,
} from './plan.ts';
import { dueDates } from './policies.ts';
import {
  card,
  chart,
  openingUsd,
  paycheck,
  savings,
  spend,
  view,
} from './testing.ts';
import { billId, type Bill } from './types.ts';

// Invariants of the payday plan and insights over random ledgers: savings
// lines never exceed the paycheck, net worth is the sum of the accounts on
// every day, and the emergency fund never reports more progress than 100%.

const start = localDate('2026-02-18');
const fixed: readonly Transaction[] = [
  openingUsd('2026-02-18', 300_000, card),
  openingUsd('2026-02-18', 90_000, savings),
  paycheck('2026-03-01', 200_000),
  paycheck('2026-04-01', 200_000),
  paycheck('2026-05-01', 200_000),
];

const spendArb = fc.record({
  offset: fc.nat(100),
  amount: fc.integer({ min: 1, max: 80_000 }),
  account: fc.constantFrom(card, savings),
});

function ledgerOf(
  spends: readonly { offset: number; amount: number; account: typeof card }[],
) {
  return [
    ...fixed,
    ...spends.map((s, i) =>
      expense(
        chart,
        {
          id: transactionId(`s${String(i).padStart(4, '0')}`),
          occurredOn: addDays(start, s.offset),
          createdAt: `2026-06-01T00:00:00.${String(i).padStart(3, '0')}Z`,
        },
        {
          accountId: s.account,
          amount: money(s.amount, 'USD'),
          categoryId: food,
        },
      ),
    ),
  ];
}

const todayArb = fc.nat(110).map((n) => addDays(start, n));

describe('plan properties', () => {
  it('never sets aside more than the paycheck, or less than nothing', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5_000_000 }),
        fc.integer({ min: 0, max: 5_000_000 }),
        fc.integer({ min: 0, max: 10_000 }),
        (income, fixedAmount, basisPoints) => {
          for (const rule of [
            { kind: 'fixed' as const, amount: money(fixedAmount, 'USD') },
            { kind: 'percent' as const, basisPoints },
          ]) {
            const line = savingsLine(rule, money(income, 'USD')).amountMinor;
            expect(line >= 0 && line <= income).toBe(true);
          }
        },
      ),
    );
  });

  it('keeps net worth at the sum of the accounts on every day', async () => {
    await fc.assert(
      fc.property(
        fc.array(spendArb, { maxLength: 10 }),
        todayArb,
        (spends, today) => {
          const v = view(ledgerOf(spends));
          const { points } = netWorthSeries(v, start, today);
          expect(points).toHaveLength(
            Math.round((Date.parse(today) - Date.parse(start)) / 86_400_000) +
              1,
          );
          for (const p of points) {
            expect(p.amount).toEqual(netWorthOn(v, p.date).amount);
          }
        },
      ),
    );
  });

  it('splits the paycheck into savings, bills and what is left to plan', async () => {
    await fc.assert(
      fc.property(
        fc.array(spendArb, { maxLength: 10 }),
        todayArb,
        fc.integer({ min: 0, max: 10_000 }),
        (spends, today, basisPoints) => {
          const v = view(ledgerOf(spends), {
            settings: {
              ...view([]).settings,
              payYourselfFirst: { kind: 'percent', basisPoints },
            },
          });
          const plan = paydayPlan(v, today);
          expect(
            plan.savings.amountMinor +
              plan.bills.amountMinor +
              plan.toPlan.amountMinor,
          ).toBe(plan.income.amountMinor);
        },
      ),
    );
  });

  it('takes for bills what the allocation shows paid and still reserved', async () => {
    const billArb = fc.record({
      amount: fc.integer({ min: 1, max: 90_000 }),
      dueDay: fc.integer({ min: 1, max: 28 }),
      // Days after the start of each payment, from the card, of the due
      // date of that month.
      paid: fc.array(fc.option(fc.nat(100), { nil: null }), {
        maxLength: 4,
      }),
    });
    await fc.assert(
      fc.property(
        fc.array(billArb, { maxLength: 4 }),
        todayArb,
        (specs, today) => {
          const payments: Transaction[] = [];
          const bills = specs.map((spec, i): Bill => {
            const due = dueDates(spec.dueDay, {
              from: start,
              to: addDays(start, 130),
            });
            return {
              id: billId(`b${String(i)}`),
              amount: money(spec.amount, 'USD'),
              dueDay: spec.dueDay,
              carryFrom: start,
              payments: spec.paid.flatMap((offset, n) => {
                const dueOn = due[n];
                if (offset === null || dueOn === undefined) return [];
                const paidOn = addDays(start, offset);
                const entry = spend(paidOn, spec.amount, food, card);
                payments.push(entry);
                return [
                  {
                    dueOn,
                    paidOn,
                    transactionId: entry.id,
                    paid: money(spec.amount, 'USD'),
                  },
                ];
              }),
            };
          });
          const v = view([...ledgerOf([]), ...payments], { bills });
          const plan = paydayPlan(v, today);
          const allocation = cycleAllocation(v, today);
          expect(plan.bills.amountMinor).toBe(
            allocation.paidBills.amountMinor + allocation.reserved.amountMinor,
          );
        },
      ),
    );
  });

  it('keeps emergency progress within 100% and the target at months of expenses', async () => {
    await fc.assert(
      fc.property(
        fc.array(spendArb, { maxLength: 10 }),
        todayArb,
        (spends, today) => {
          const fund = emergencyFund(view(ledgerOf(spends)), today);
          expect(
            fund.progressBasisPoints >= 0 && fund.progressBasisPoints <= 10_000,
          ).toBe(true);
          expect(fund.target.amountMinor).toBe(
            fund.monthlyExpenses.amountMinor * fund.months,
          );
          expect(fund.targetHigh.amountMinor).toBe(
            fund.targetLow.amountMinor * 2,
          );
        },
      ),
    );
  });

  it('reaches the target in whole cycles at the rate of this cycle, or says nothing', async () => {
    await fc.assert(
      fc.property(
        fc.array(spendArb, { maxLength: 10 }),
        todayArb,
        (spends, today) => {
          const fund = emergencyFund(view(ledgerOf(spends)), today);
          const { saved, target, addedThisCycle: added } = fund;
          if (fund.cyclesToTarget === null) {
            expect(target.amountMinor <= 0 || added.amountMinor <= 0).toBe(
              true,
            );
          } else if (saved.amountMinor >= target.amountMinor) {
            expect(fund.cyclesToTarget).toBe(0);
          } else {
            const n = fund.cyclesToTarget;
            expect(
              saved.amountMinor + n * added.amountMinor,
            ).toBeGreaterThanOrEqual(target.amountMinor);
            expect(
              saved.amountMinor + (n - 1) * added.amountMinor,
            ).toBeLessThan(target.amountMinor);
          }
        },
      ),
    );
  });

  it('measures net worth change as today less the day before the window', async () => {
    await fc.assert(
      fc.property(
        fc.array(spendArb, { maxLength: 10 }),
        todayArb,
        fc.integer({ min: 1, max: 60 }),
        (spends, today, days) => {
          const v = view(ledgerOf(spends));
          const { change } = netWorthChange(v, today, days);
          expect(change.amountMinor).toBe(
            netWorthOn(v, today).amount.amountMinor -
              netWorthOn(v, addDays(today, -days)).amount.amountMinor,
          );
        },
      ),
    );
  });

  it('is the same whatever order the ledger arrives in', async () => {
    await fc.assert(
      fc.property(
        fc.array(spendArb, { maxLength: 10 }),
        todayArb,
        (spends, today) => {
          const v = view(ledgerOf(spends));
          const r = { ...v, ledger: [...v.ledger].reverse() };
          expect(weeklyReview(r, today)).toEqual(weeklyReview(v, today));
          expect(emergencyFund(r, today)).toEqual(emergencyFund(v, today));
          expect(paydayPlan(r, today)).toEqual(paydayPlan(v, today));
        },
      ),
    );
  });
});
