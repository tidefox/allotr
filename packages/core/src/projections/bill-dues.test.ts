import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { billAmount, billDue, billLeft } from './bill-dues.ts';
import { openDueDates } from './bill-matching.ts';
import { dailyFiguresOn } from './daily.ts';
import { dueReminders } from './reminders.ts';
import { billId, type Bill, type BillPayment } from './types.ts';
import { day, openingUsd, settings, view } from './testing.ts';

// One due date paid in parts (docs/domain.md "Bill parts"). Made-up figures.

const usd = (minor: number) => money(minor, 'USD');
const jan = day('2026-01-10');
const feb = day('2026-02-10');

const part = (dueOn: typeof jan, minor: number, due?: number): BillPayment => ({
  dueOn,
  paidOn: dueOn,
  paid: usd(minor),
  part: usd(minor),
  ...(due === undefined ? {} : { due: usd(due) }),
});

const rent = (
  payments: readonly BillPayment[],
  overrides: Partial<Bill> = {},
): Bill => ({
  id: billId('rent'),
  amount: usd(138_000),
  dueDay: 10,
  carryFrom: day('2026-01-01'),
  payments,
  ...overrides,
});

describe('a due date paid in parts', () => {
  it('stays open with what is left', () => {
    const bill = rent([part(jan, 70_000)]);
    expect(billDue(bill, jan).settled).toBe(false);
    expect(billLeft(bill, jan, jan)).toEqual(usd(68_000));
    expect(billAmount(bill, jan)).toEqual(usd(138_000));
  });

  it('is settled once the parts reach it, at what they took', () => {
    const bill = rent([part(jan, 70_000), part(jan, 70_000)]);
    expect(billDue(bill, jan).settled).toBe(true);
    expect(billAmount(bill, jan)).toEqual(usd(140_000));
    expect(billLeft(bill, jan, jan)).toEqual(usd(0));
  });

  it('keeps the noted amount when the bill changes', () => {
    const paid = [part(jan, 70_000, 138_000), part(jan, 68_000, 138_000)];
    const dearer = rent(paid, { amount: usd(150_000) });
    expect(billDue(dearer, jan).settled).toBe(true);
    const oneGone = rent(paid.slice(0, 1), { amount: usd(150_000) });
    expect(billLeft(oneGone, jan, jan)).toEqual(usd(68_000));
  });

  it('sets a variable bill by what the settled due date took', () => {
    const variable = (payments: readonly BillPayment[]) =>
      rent(payments, { variable: true, amount: usd(6_400) });
    expect(billAmount(variable([part(jan, 3_000)]), feb)).toEqual(usd(6_400));
    expect(
      billAmount(variable([part(jan, 3_000), part(jan, 3_500)]), feb),
    ).toEqual(usd(6_500));
  });

  it('shows as due, is reminded of and matched with what is left', () => {
    const today = day('2026-01-09');
    const early = {
      ...part(jan, 70_000),
      paidOn: today,
    };
    const v = view([openingUsd('2026-01-01', 500_000)], {
      settings: settings({ startedOn: day('2026-01-01') }),
      bills: [rent([early])],
    });
    expect(dailyFiguresOn(v, jan).billsDue).toEqual([
      {
        billId: 'rent',
        dueOn: jan,
        amount: usd(68_000),
        partPaid: usd(70_000),
      },
    ]);
    expect(dueReminders(v, today)[0]).toMatchObject({
      kind: 'bill_due',
      amount: usd(68_000),
    });
    const [due] = openDueDates(
      v,
      [
        {
          id: billId('rent'),
          name: 'Rent',
          accountId: 'card-USD' as never,
          categoryId: null,
        },
      ],
      today,
    );
    expect(due?.amount).toEqual(usd(68_000));
  });
});
