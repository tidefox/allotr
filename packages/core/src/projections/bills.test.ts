import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { calendar } from './calendar.ts';
import { dailyFiguresOn } from './daily.ts';
import { dueReminders } from './reminders.ts';
import { billId, type Bill } from './types.ts';
import { day, openingUsd, paycheck, settings, view } from './testing.ts';

// Unpaid due dates stay reserved until paid or skipped (docs/domain.md
// "Daily usable"). Made-up figures.

const bill = (overrides: Partial<Bill> = {}): Bill => ({
  id: billId('rent'),
  amount: money(80_000, 'USD'),
  dueDay: 30,
  payments: [],
  carryFrom: day('2026-03-01'),
  ...overrides,
});

describe('an unpaid due date', () => {
  it('stays reserved after the next paycheck opens a cycle', () => {
    const figures = dailyFiguresOn(
      view(
        [openingUsd('2026-03-01', 200_000), paycheck('2026-04-01', 200_000)],
        {
          settings: settings({ startedOn: day('2026-03-01') }),
          bills: [bill()],
        },
      ),
      day('2026-04-02'),
    );
    expect(figures.available.amountMinor).toBe(240_000);
    expect(figures.billsDue.map((b) => b.dueOn)).toEqual(['2026-03-30']);
  });

  it('is reserved from the day it falls due while payday is overdue', () => {
    const input = view([openingUsd('2026-03-01', 300_000)], {
      settings: settings({ startedOn: day('2026-03-01'), paydayDay: 25 }),
      bills: [bill({ amount: money(100_000, 'USD'), dueDay: 27 })],
    });
    for (const [today, reserved, due] of [
      ['2026-03-26', 0, []],
      ['2026-03-27', 100_000, ['2026-03-27']],
      ['2026-03-28', 100_000, ['2026-03-27']],
    ] as const) {
      const figures = dailyFiguresOn(input, day(today));
      expect(figures.reserved.amountMinor, today).toBe(reserved);
      expect(
        figures.billsDue.map((b) => b.dueOn),
        today,
      ).toEqual(due);
    }
  });
});

describe('a skipped due date', () => {
  const input = view([openingUsd('2026-03-01', 200_000)], {
    settings: settings({ startedOn: day('2026-03-01') }),
    bills: [
      bill({
        skips: [{ dueOn: day('2026-03-30'), skippedOn: day('2026-03-20') }],
      }),
    ],
  });

  it('is left off the calendar and is not reminded', () => {
    const { days } = calendar(
      input,
      day('2026-03-30'),
      day('2026-03-30'),
      day('2026-03-30'),
    );
    expect(days[0]?.bills).toEqual([]);
    expect(dueReminders(input, day('2026-03-30')).map((r) => r.kind)).toEqual([
      'weekly_review',
    ]);
  });

  it('is still reserved on the days before the skip', () => {
    expect(dailyFiguresOn(input, day('2026-03-19')).reserved.amountMinor).toBe(
      80_000,
    );
    expect(dailyFiguresOn(input, day('2026-03-20')).reserved.amountMinor).toBe(
      0,
    );
  });
});
