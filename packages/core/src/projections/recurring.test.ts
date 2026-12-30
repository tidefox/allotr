import { describe, expect, it } from 'vitest';
import { localDate, money } from '@allotr/shared';
import { accountId, categoryId, transactionId } from '../ledger/types.ts';
import { startSchedule } from './schedule.ts';
import {
  autoPostDates,
  matchRecurring,
  openRecurringDates,
  type ExpectedDate,
  type RecordedEntry,
} from './recurring.ts';

// Made-up figures: a 3,000.00 salary on the 25th and a weekly 50.00 transfer.

const day = (s: string) => localDate(s);
const eur = (n: number) => money(n, 'EUR');
const monthly = startSchedule(
  { unit: 'month', every: 1, day: 25, anchor: day('2026-01-25') },
  day('2026-01-25'),
);
const weekly = startSchedule(
  { unit: 'week', every: 1, anchor: day('2026-03-02') },
  day('2026-03-02'),
);

describe('open dates', () => {
  it('runs from `since` through today, leaving out handled ones', () => {
    expect(
      openRecurringDates(
        { schedule: monthly, since: day('2026-02-01') },
        new Set([day('2026-03-25')]),
        day('2026-04-25'),
      ),
    ).toEqual(['2026-02-25', '2026-04-25']);
  });

  it('has nothing before the first due date', () => {
    expect(
      openRecurringDates(
        { schedule: monthly, since: day('2026-01-01') },
        new Set(),
        day('2026-01-24'),
      ),
    ).toEqual([]);
  });
});

describe('dates to post', () => {
  const rule = {
    schedule: weekly,
    since: day('2026-03-02'),
    autoFrom: day('2026-03-02'),
  };

  it('are due ones not handled, at most the last three', () => {
    expect(autoPostDates(rule, new Set(), day('2026-03-01'))).toEqual([]);
    expect(autoPostDates(rule, new Set(), day('2026-03-02'))).toEqual([
      '2026-03-02',
    ]);
    expect(autoPostDates(rule, new Set(), day('2026-04-01'))).toEqual([
      '2026-03-16',
      '2026-03-23',
      '2026-03-30',
    ]);
  });

  it('never fills the window with older dates when newer ones are handled', () => {
    expect(
      autoPostDates(
        rule,
        new Set([day('2026-03-30'), day('2026-03-23')]),
        day('2026-04-01'),
      ),
    ).toEqual(['2026-03-16']);
  });

  it('starts where auto-posting was turned on', () => {
    expect(
      autoPostDates(
        { ...rule, autoFrom: day('2026-03-24') },
        new Set(),
        day('2026-04-01'),
      ),
    ).toEqual(['2026-03-30']);
  });
});

const account = accountId('a');
const savings = accountId('s');
const salaryCategory = categoryId('pay');

const salary = (
  dueOn: string,
  over: Partial<ExpectedDate> = {},
): ExpectedDate => ({
  recurringId: 'salary',
  dueOn: day(dueOn),
  schedule: monthly,
  kind: 'income',
  accountId: account,
  toAccountId: null,
  amount: eur(300_000),
  categoryId: salaryCategory,
  names: ['Acme'],
  ...over,
});

const entry = (
  id: string,
  on: string,
  over: Partial<RecordedEntry> = {},
): RecordedEntry => ({
  id: transactionId(id),
  on: day(on),
  createdAt: `${on}T00:00:00.000Z`,
  kind: 'income',
  accountId: account,
  toAccountId: null,
  amount: eur(300_000),
  categoryId: salaryCategory,
  names: [],
  ...over,
});

const matched = (entries: RecordedEntry[], dates: ExpectedDate[]) =>
  matchRecurring(entries, dates).map((m) => [m.dueOn, m.entryId]);

describe('an entry logged by hand', () => {
  it('matches by category or by name, with a close amount', () => {
    const due = [salary('2026-03-25')];
    expect(matched([entry('a', '2026-03-24')], due)).toEqual([
      ['2026-03-25', 'a'],
    ]);
    expect(
      matched(
        [
          entry('b', '2026-03-25', {
            categoryId: null,
            names: [' acme '],
            amount: eur(310_000),
          }),
        ],
        due,
      ),
    ).toEqual([['2026-03-25', 'b']]);
  });

  it.each([
    ['another account', { accountId: savings }],
    ['another kind', { kind: 'transfer' as const }],
    ['another currency', { amount: money(300_000, 'USD') }],
    ['an amount 11% off', { amount: eur(333_000) }],
    ['neither category nor name', { categoryId: null }],
  ])('does not match %s', (_, over) => {
    expect(
      matched([entry('a', '2026-03-25', over)], [salary('2026-03-25')]),
    ).toEqual([]);
  });

  it('is near the due date: 7 days early, 30 days late for a month', () => {
    const due = [salary('2026-03-25')];
    expect(matched([entry('a', '2026-03-18')], due)).toHaveLength(1);
    expect(matched([entry('a', '2026-03-17')], due)).toHaveLength(0);
    expect(matched([entry('a', '2026-04-24')], due)).toHaveLength(1);
    expect(matched([entry('a', '2026-04-25')], due)).toHaveLength(0);
  });

  it('keeps the window of a weekly one inside half a week early', () => {
    const due = [salary('2026-03-16', { schedule: weekly })];
    expect(matched([entry('a', '2026-03-09')], due)).toHaveLength(0);
    expect(matched([entry('a', '2026-03-13')], due)).toHaveLength(1);
    expect(matched([entry('a', '2026-03-23')], due)).toHaveLength(0);
  });

  it('pays one date, the nearest', () => {
    expect(
      matched(
        [entry('a', '2026-03-24')],
        [salary('2026-02-25'), salary('2026-03-25')],
      ),
    ).toEqual([['2026-03-25', 'a']]);
  });

  it('matches a transfer by its two accounts and amount', () => {
    const move = salary('2026-03-25', {
      kind: 'transfer',
      toAccountId: savings,
      categoryId: null,
      names: [],
    });
    const moved = entry('t', '2026-03-25', {
      kind: 'transfer',
      toAccountId: savings,
      categoryId: null,
    });
    expect(matched([moved], [move])).toHaveLength(1);
    expect(
      matched([{ ...moved, toAccountId: accountId('x') }], [move]),
    ).toHaveLength(0);
  });
});
