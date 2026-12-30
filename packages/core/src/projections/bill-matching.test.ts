import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { expense, transfer } from '../ledger/build.ts';
import { food, meta } from '../ledger/testing.ts';
import { reverse } from '../ledger/reverse.ts';
import { categoryId, transactionId } from '../ledger/types.ts';
import {
  dismissalKey,
  matchBillPayments,
  openDueDates,
  payingEntries,
  paymentEvidence,
  type OpenDue,
  type PayingEntry,
} from './bill-matching.ts';
import { card, cash, chart, day, openingUsd, spend, view } from './testing.ts';
import { billId, type Bill } from './types.ts';

// Made-up figures: a 200.00 rent due on 5 March.

const housing = categoryId('housing');

const rent: OpenDue = {
  billId: billId('rent'),
  dueOn: day('2026-03-05'),
  name: 'Rent',
  accountId: card,
  categoryId: housing,
  amount: money(20_000, 'USD'),
  variable: false,
};

type Says = Partial<
  Omit<PayingEntry, 'id' | 'took' | 'on'> & { amount: number }
>;

function entry(id: string, on: string, says: Says = {}): PayingEntry {
  const { amount = 20_000, ...rest } = says;
  return {
    id: transactionId(id),
    on: day(on),
    createdAt: `${on}T12:00:00.000Z`,
    note: null,
    payee: null,
    categoryId: null,
    took: new Map([[card, money(amount, 'USD')]]),
    ...rest,
  };
}

const suggested = (e: PayingEntry, due: OpenDue = rent) =>
  paymentEvidence(e, due) !== null;

describe('paymentEvidence', () => {
  it.each([
    ['the name and the amount', { note: 'rent' }, true],
    ['the name as payee, spelt loosely', { payee: '  RENT ' }, true],
    [
      'the name and an amount 10 % over',
      { note: 'Rent', amount: 22_000 },
      true,
    ],
    [
      'the name and an amount 10 % under',
      { note: 'Rent', amount: 18_000 },
      true,
    ],
    [
      'the name and an amount 11 % over',
      { note: 'Rent', amount: 22_200 },
      false,
    ],
    ['the category and the exact amount', { categoryId: housing }, true],
    [
      'the category and a close amount',
      { categoryId: housing, amount: 20_100 },
      false,
    ],
    ['the amount alone', {}, false],
    ['the amount and another category', { categoryId: food }, false],
    ['the name inside a longer note', { note: 'rent deposit' }, false],
  ] as const)('%s: %o', (_, says, expected) => {
    expect(suggested(entry('a', '2026-03-05', says))).toBe(expected);
  });

  it.each([
    ['2026-02-25', false],
    ['2026-02-26', true],
    ['2026-04-05', true],
    ['2026-04-06', false],
  ])('takes an entry of %s: %s', (on, expected) => {
    expect(suggested(entry('a', on, { note: 'Rent' }))).toBe(expected);
  });

  it('wants the bill’s account', () => {
    const paid = entry('a', '2026-03-05', { note: 'Rent' });
    expect(
      suggested({ ...paid, took: new Map([[cash, money(20_000, 'USD')]]) }),
    ).toBe(false);
  });

  it('takes a close amount with the category when the amount varies', () => {
    const varying = { ...rent, variable: true };
    const says = { categoryId: housing, amount: 20_900 };
    expect(suggested(entry('a', '2026-03-05', says), varying)).toBe(true);
    expect(suggested(entry('a', '2026-03-05', says))).toBe(false);
  });
});

describe('matchBillPayments', () => {
  const april: OpenDue = { ...rent, dueOn: day('2026-04-05') };

  it('suggests one entry for a due date and one due date for an entry', () => {
    const entries = [
      entry('a', '2026-03-04', { note: 'Rent' }),
      entry('b', '2026-03-06', { note: 'Rent' }),
    ];
    expect(matchBillPayments(entries, [rent])).toEqual([
      { billId: 'rent', dueOn: '2026-03-05', entryId: 'a' },
    ]);
    expect(matchBillPayments(entries.slice(0, 1), [april, rent])).toEqual([
      { billId: 'rent', dueOn: '2026-03-05', entryId: 'a' },
    ]);
  });

  it('takes the nearest due date, then the oldest open one', () => {
    const weekly = ['2026-03-03', '2026-03-10', '2026-03-17'].map((on) => ({
      ...rent,
      dueOn: day(on),
    }));
    const to = (on: string) =>
      matchBillPayments([entry('a', on, { note: 'Rent' })], weekly)[0]?.dueOn;
    expect(to('2026-03-11')).toBe('2026-03-10');
    expect(to('2026-03-14')).toBe('2026-03-17');
    // Ten days after the first and three after the second.
    expect(to('2026-03-13')).toBe('2026-03-10');
    const twoWeeks = [weekly[0], weekly[2]].filter((d) => d !== undefined);
    expect(
      matchBillPayments(
        [entry('a', '2026-03-10', { note: 'Rent' })],
        twoWeeks,
      )[0]?.dueOn,
    ).toBe('2026-03-03');
  });

  it('puts a named match before a nearer one by category', () => {
    const named = entry('a', '2026-03-09', { note: 'Rent' });
    const near = entry('b', '2026-03-05', { categoryId: housing });
    expect(matchBillPayments([near, named], [rent])[0]?.entryId).toBe('a');
  });

  it('leaves a dismissed pair out, and offers the next entry', () => {
    const entries = [
      entry('a', '2026-03-05', { note: 'Rent' }),
      entry('b', '2026-03-07', { note: 'Rent' }),
    ];
    const no = dismissalKey({
      billId: rent.billId,
      dueOn: rent.dueOn,
      entryId: transactionId('a'),
    });
    expect(matchBillPayments(entries, [rent], new Set([no]))).toEqual([
      { billId: 'rent', dueOn: '2026-03-05', entryId: 'b' },
    ]);
  });
});

describe('payingEntries', () => {
  const ids = (...ledger: Parameters<typeof view>[0]) =>
    payingEntries(view(ledger)).map((e) => e.id);

  it('takes live expenses only', () => {
    const paid = spend('2026-03-01', 20_000);
    const gone = spend('2026-03-02', 20_000);
    const undo = reverse(chart, [gone], gone.id, {
      id: transactionId('undo'),
      createdAt: '2026-03-02T13:00:00.000Z',
      note: null,
    });
    const moved = transfer(chart, meta('2026-03-03'), {
      fromId: card,
      toId: cash,
      sent: money(20_000, 'USD'),
    });
    expect(
      ids(openingUsd('2026-02-18', 100_000), paid, gone, undo, moved),
    ).toEqual([paid.id]);
  });

  it('leaves out adjustments, bill payments and refunded purchases', () => {
    const [a, b, c] = [1, 2, 3].map(() =>
      expense(chart, meta('2026-03-01'), {
        accountId: card,
        amount: money(500, 'USD'),
        categoryId: food,
      }),
    );
    if (a === undefined || b === undefined || c === undefined)
      throw new Error();
    const bill: Bill = {
      id: billId('x'),
      amount: money(500, 'USD'),
      dueDay: 1,
      payments: [
        {
          dueOn: day('2026-03-01'),
          paidOn: day('2026-03-01'),
          transactionId: b.id,
        },
      ],
    };
    const found = payingEntries(
      view([a, b, c], {
        bills: [bill],
        reconcileAdjustments: new Set([a.id]),
      }),
    );
    expect(found.map((e) => e.id)).toEqual([c.id]);
  });
});

describe('openDueDates', () => {
  const bill: Bill = {
    id: billId('rent'),
    amount: money(20_000, 'USD'),
    dueDay: 5,
    carryFrom: day('2026-02-18'),
    payments: [],
  };
  const says = {
    id: bill.id,
    name: 'Rent',
    accountId: card,
    categoryId: null,
  };
  const dues = (today: string, over: Partial<Bill> = {}) =>
    openDueDates(
      view([openingUsd('2026-02-18', 100_000)], {
        bills: [{ ...bill, ...over }],
      }),
      [says],
      day(today),
    ).map((d) => d.dueOn);

  it('holds the reserved ones, late ones among them, and no paid one', () => {
    expect(dues('2026-02-27')).toEqual(['2026-03-05']);
    expect(dues('2026-02-25')).toEqual([]);
    expect(
      dues('2026-03-06', {
        payments: [{ dueOn: day('2026-03-05'), paidOn: day('2026-03-05') }],
      }),
    ).toEqual([]);
  });
});
