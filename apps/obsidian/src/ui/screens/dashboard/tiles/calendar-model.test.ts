import {
  localDate,
  money,
  type BillView,
  type CalendarView,
} from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import {
  calendarSpan,
  listRoom,
  marksOf,
  upcomingItems,
} from './calendar-model.ts';

const m = (n: number) => money(n, 'USD');
const day = (date: string, over: object = {}) => ({
  date: localDate(date),
  spent: null,
  heat: null,
  bills: [],
  payday: false,
  ious: [],
  ...over,
});
const labels = { payday: 'Payday', bill: 'Bill' };
const today = localDate('2026-03-10');

describe('upcomingItems', () => {
  it('lists unpaid bills, IOUs and payday from today on, with signs', () => {
    const calendar = {
      days: [
        day('2026-03-09', {
          bills: [{ billId: 'x', amount: m(1), paid: false }],
        }),
        day('2026-03-11', {
          bills: [
            { billId: 'b1', amount: m(1200), paid: false },
            { billId: 'b2', amount: m(500), paid: true },
          ],
          payday: true,
        }),
        day('2026-03-14', {
          ious: [
            {
              iouId: 'i1',
              person: 'Sam',
              direction: 'owed-to-me',
              outstanding: m(300),
            },
          ],
        }),
        day('2026-03-17', { payday: true }),
      ],
    } as unknown as CalendarView;
    const bills = [{ id: 'b1', name: 'Rent' }] as BillView[];
    const items = upcomingItems(calendar, bills, today, labels);
    expect(
      items.map((i) => [i.date, i.kind, i.label, i.amount?.amountMinor]),
    ).toEqual([
      ['2026-03-11', 'payday', 'Payday', undefined],
      ['2026-03-11', 'bill', 'Rent', -1200],
      ['2026-03-14', 'iou', 'Sam', 300],
      ['2026-03-17', 'payday', 'Payday', undefined],
    ]);
  });
});

describe('calendarSpan', () => {
  it('is the whole month, and the next 30 days past its end', () => {
    const span = calendarSpan(today);
    expect([span.month.from, span.month.to, span.to]).toEqual([
      '2026-03-01',
      '2026-03-31',
      '2026-04-09',
    ]);
  });

  it('ends with the month when that is later', () => {
    expect(calendarSpan(localDate('2026-03-01')).to).toBe('2026-03-31');
  });

  it('never asks for more than the 62 days the server allows', () => {
    const { month, to } = calendarSpan(localDate('2026-07-31'));
    const days = (Date.parse(to) - Date.parse(month.from)) / 86_400_000 + 1;
    expect(days).toBeLessThanOrEqual(62);
  });
});

describe('marksOf', () => {
  it('tells paid, late and coming bills apart, after the payday', () => {
    const bill = (paid: boolean) => ({ billId: 'b', amount: m(1), paid });
    const on = (date: string) =>
      marksOf(
        {
          date: localDate(date),
          payday: true,
          bills: [bill(true), bill(false)],
          ious: [],
        },
        today,
      );
    expect(on('2026-03-09')).toEqual(['payday', 'paid', 'late']);
    expect(on('2026-03-10')).toEqual(['payday', 'paid', 'bill']);
  });
});

describe('listRoom', () => {
  it('gives a longer month a shorter list', () => {
    expect([4, 5, 6].map(listRoom)).toEqual([5, 4, 3]);
  });
});
