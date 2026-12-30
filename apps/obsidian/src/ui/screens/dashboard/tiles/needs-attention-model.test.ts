import {
  currencyCode,
  localDate,
  money,
  type RecurringView,
  type ReminderView,
} from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { attentionFolded, attentionItems } from './needs-attention-model.ts';

const base = {
  today: localDate('2026-03-10'),
  overdue: false,
  billsDue: [],
  missingRates: [],
};

const reminder = (
  id: string,
  kind: ReminderView['kind'],
  readAt: string | null = null,
): ReminderView => ({
  id,
  kind,
  title: `title ${id}`,
  body: `body ${id}`,
  url: '/budget/ious',
  createdAt: '2026-03-10T08:00:00.000Z',
  readAt,
});

describe('attentionItems', () => {
  it('is empty when nothing needs attention', () => {
    expect(attentionItems(base, [])).toEqual([]);
  });

  it('orders bills, payday, rates, then reminders', () => {
    const items = attentionItems(
      {
        ...base,
        overdue: true,
        missingRates: [currencyCode('EUR')],
        billsDue: [
          {
            billId: 'b1',
            name: 'Rent',
            dueOn: localDate('2026-03-10'),
            amount: money(90000, 'USD'),
            price: null,
          },
        ],
      },
      [reminder('r1', 'iou_overdue')],
    );
    expect(items.map((i) => i.kind)).toEqual([
      'bill-due',
      'payday-overdue',
      'missing-rate',
      'reminder',
    ]);
    expect(items[0]).toMatchObject({ today: true, name: 'Rent' });
  });

  it('puts the most days late first, then bills due today', () => {
    const bill = (billId: string, dueOn: string) => ({
      billId,
      name: `Bill ${billId}`,
      dueOn: localDate(dueOn),
      amount: money(1000, 'USD'),
      price: null,
    });
    const items = attentionItems(
      {
        ...base,
        overdue: true,
        billsDue: [
          bill('today', '2026-03-10'),
          bill('two', '2026-03-08'),
          bill('five', '2026-03-05'),
          bill('also-today', '2026-03-10'),
        ],
      },
      [],
    );
    expect(items.map((i) => i.id)).toEqual([
      'bill-five-2026-03-05',
      'bill-two-2026-03-08',
      'bill-today-2026-03-10',
      'bill-also-today-2026-03-10',
      'payday-overdue',
    ]);
  });

  it('marks a bill from an earlier day as not due today', () => {
    const [item] = attentionItems(
      {
        ...base,
        billsDue: [
          {
            billId: 'b1',
            name: 'Phone',
            dueOn: localDate('2026-03-08'),
            amount: money(4000, 'USD'),
            price: null,
          },
        ],
      },
      [],
    );
    expect(item).toMatchObject({ kind: 'bill-due', today: false });
  });

  it('leaves out read reminders and bill reminders', () => {
    const items = attentionItems(base, [
      reminder('r1', 'bill_due'),
      reminder('r2', 'iou_due', '2026-03-10T09:00:00.000Z'),
      reminder('r3', 'weekly_review'),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ reminderId: 'r3' });
  });
});

describe('attentionFolded', () => {
  it('follows the width until a choice is stored', () => {
    expect(attentionFolded('auto', 390)).toBe(true);
    expect(attentionFolded('auto', 599)).toBe(true);
    expect(attentionFolded('auto', 600)).toBe(false);
    expect(attentionFolded('auto', 1440)).toBe(false);
  });

  it('keeps a stored choice at any width', () => {
    expect(attentionFolded('open', 390)).toBe(false);
    expect(attentionFolded('folded', 1440)).toBe(true);
  });
});

describe('repeating entries that wait', () => {
  const item = (id: string, days: string[]) =>
    ({
      id,
      open: days.map((dueOn) => ({ dueOn: localDate(dueOn), match: null })),
    }) as unknown as RecurringView;

  it('lists each date after the bills, oldest first, without its reminder', () => {
    const items = attentionItems(
      {
        today: localDate('2026-03-20'),
        overdue: true,
        billsDue: [],
        missingRates: [],
      },
      [
        {
          id: 'n',
          kind: 'recurring_due',
          title: 'Interest',
          body: 'x',
          url: '/budget/bills',
          createdAt: '2026-03-15T00:00:00.000Z',
          readAt: null,
        },
      ],
      [item('a', ['2026-03-18']), item('b', ['2026-03-01', '2026-03-19'])],
    );
    expect(items.map((i) => i.id)).toEqual([
      'recurring-b-2026-03-01',
      'recurring-a-2026-03-18',
      'recurring-b-2026-03-19',
      'payday-overdue',
    ]);
  });
});
