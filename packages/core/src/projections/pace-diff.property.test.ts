import { addDays, localDate, money } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cycleOn, cyclesOf } from './cycles.ts';
import { dailyFiguresOn } from './daily.ts';
import { cycleDays, paceToday } from './series.ts';
import { paycheck, spend, viewFrom } from './testing.ts';

// The pace difference is the closed form of today's row in the cycle days:
// even pace less pace and spread spending, so the three figures on screen agree.

const opened = localDate('2026-04-01');

type Spent = readonly [day: number, amount: number, spread?: boolean];

function viewOf(entries: readonly Spent[]) {
  return viewFrom('2026-04-01', [
    paycheck('2026-04-01', 300_000),
    ...entries.map(([n, amount, spread]) => {
      const t = spend(addDays(opened, n), amount);
      return spread === true
        ? {
            ...t,
            postings: t.postings.map((p) =>
              p.categoryId === null ? p : { ...p, spread: true as const },
            ),
          }
        : t;
    }),
  ]);
}

function diffOn(entries: readonly Spent[], offset: number) {
  const v = viewOf(entries);
  const today = addDays(opened, offset);
  const cycle = cycleOn(cyclesOf(v, today), today);
  const f = dailyFiguresOn(v, today);
  const diff = paceToday(f).diff;
  const row = cycleDays(v, cycle, today).days.find((d) => d.date === today);
  const spent = money(
    f.paceSpent.amountMinor + f.cycleSpread.amountMinor,
    'USD',
  );
  return { diff, row, spent };
}

describe('paceToday', () => {
  it('is positive when spending is under the even pace', () => {
    // 3 000.00 over 30 days is 100.00 a day: the pace by day 10 is 1 000.00.
    // Spending exactly that is on pace.
    expect(diffOn([[0, 100_000]], 9).diff).toEqual(money(0, 'USD'));
    expect(diffOn([[0, 50_000]], 9).diff.amountMinor).toBe(50_000);
  });

  it('is negative when spending runs ahead of the pace', () => {
    expect(diffOn([[0, 200_000]], 9).diff.amountMinor).toBe(-100_000);
  });

  it('is a day of pace before anything is spent', () => {
    // 300 000 over 30 days; on day 1 the pace is 10 000.
    expect(diffOn([], 0).diff).toEqual(money(10_000, 'USD'));
  });

  it('rounds the pace down, as the cycle days do', () => {
    // 100 over 30 days is 3.33 a day: by day 1 the pace is 3 (minor units).
    const v = viewFrom('2026-04-01', [paycheck('2026-04-01', 100)]);
    const today = opened;
    const f = dailyFiguresOn(v, today);
    const diff = paceToday(f).diff;
    expect(diff.amountMinor).toBe(3);
  });

  it('equals the pace less the spending of today in the cycle days (property)', async () => {
    await fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.integer({ min: 0, max: 29 }),
            fc.integer({ min: 1, max: 40_000 }),
            fc.boolean(),
          ),
          { maxLength: 12 },
        ),
        fc.integer({ min: 0, max: 29 }),
        (entries, offset) => {
          const todayEntries = entries.filter(([n]) => n <= offset);
          const { diff, row, spent } = diffOn(todayEntries, offset);
          expect(row?.cumulativeSpent).toEqual(spent);
          expect(diff.amountMinor).toBe(
            (row?.pace.amountMinor ?? 0) - spent.amountMinor,
          );
        },
      ),
    );
  });

  it('counts a spread purchase as it does any other', () => {
    for (const offset of [9, 20, 29]) {
      expect(
        diffOn(
          [
            [3, 20_000],
            [9, 90_000, true],
          ],
          offset,
        ).diff,
      ).toEqual(
        diffOn(
          [
            [3, 20_000],
            [9, 90_000],
          ],
          offset,
        ).diff,
      );
    }
  });

  it('takes a spread purchase off the single days it is spread over only', () => {
    const plain: Spent[] = [[3, 20_000]];
    const today = addDays(opened, 20);
    const rows = (v: ReturnType<typeof viewOf>) =>
      cycleDays(v, cycleOn(cyclesOf(v, today), today), today).days;
    const before = rows(viewOf(plain));
    const after = rows(viewOf([...plain, [20, 9_000, true]]));
    // 10 days are left, so 90.00 is 9.00 off each of them.
    after.forEach((row, at) => {
      const was = before[at];
      expect(row.dailyPace.amountMinor).toBe(
        (was?.dailyPace.amountMinor ?? 0) - (at < 20 ? 0 : 900),
      );
      expect(row.pace).toEqual(was?.pace);
    });
    expect(after[20]?.cumulativeSpent).toEqual(money(29_000, 'USD'));
    expect(after[20]?.spent).toEqual(money(0, 'USD'));
  });
});

describe('catching up', () => {
  const on = (entries: readonly Spent[], offset: number) => {
    const v = viewOf(entries);
    return paceToday(dailyFiguresOn(v, addDays(opened, offset))).catchUp;
  };

  it('is not needed on or under the pace, nor possible on the last day', () => {
    expect(on([[0, 50_000]], 9)).toBeNull();
    expect(on([[0, 100_000]], 9)).toBeNull();
    expect(on([[29, 290_000]], 29)).toBeNull();
  });

  it('takes a week when that leaves half the pace or more', () => {
    // 210.00 over at 100.00 a day: 30.00 less for 7 days.
    expect(on([[0, 121_000]], 9)).toEqual({
      perDay: money(7_000, 'USD'),
      days: 7,
      until: '2026-04-17',
      byNumber: false,
    });
  });

  it('leaves it to the daily number when that is enough', () => {
    // 700.00 over with 9 days to go: it takes all of them, as the number does.
    expect(on([[0, 280_000]], 20)).toEqual({
      perDay: money(2_222, 'USD'),
      days: 9,
      until: '2026-04-30',
      byNumber: true,
    });
    // 200.00 over: a week at less than the number's 77.77.
    expect(on([[0, 230_000]], 20)?.perDay).toEqual(money(7_142, 'USD'));
  });

  it('makes up for what was spread, as for spending it on the day', () => {
    const spent: Spent[] = [[9, 121_000, true]];
    const v = viewOf(spent);
    const pace = paceToday(dailyFiguresOn(v, addDays(opened, 9)));
    expect(pace.diff).toEqual(money(-21_000, 'USD'));
    expect(pace.catchUp).toEqual(on([[9, 121_000]], 9));
    // Kept to, a day is worth 100.00 again.
    const after = viewOf([
      ...spent,
      ...Array.from({ length: 7 }, (_, i): Spent => [10 + i, 7_000]),
    ]);
    expect(dailyFiguresOn(after, addDays(opened, 17)).todayAllowance).toEqual(
      money(10_000, 'USD'),
    );
  });

  it('has no plan with nothing left to spend', () => {
    expect(on([[0, 300_000]], 9)).toBeNull();
  });

  it('takes longer rather than less than half the pace', () => {
    // 500.00 over: 10 days at 50.00.
    expect(on([[0, 150_000]], 9)).toEqual({
      perDay: money(5_000, 'USD'),
      days: 10,
      until: '2026-04-20',
      byNumber: false,
    });
  });

  it('is back on pace when it is kept to (property)', async () => {
    await fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.integer({ min: 0, max: 28 }),
            fc.integer({ min: 1, max: 60_000 }),
            fc.boolean(),
          ),
          { maxLength: 8 },
        ),
        fc.integer({ min: 0, max: 28 }),
        (entries, offset) => {
          const past = entries.filter(([n]) => n <= offset);
          const plan = on(past, offset);
          if (plan === null) return;
          const v = viewOf([
            ...past,
            ...Array.from({ length: plan.days }, (_, i): Spent => [
              offset + 1 + i,
              plan.perDay.amountMinor,
            ]).filter(([, amount]) => amount > 0),
          ]);
          const then = paceToday(dailyFiguresOn(v, plan.until));
          expect(then.diff.amountMinor).toBeGreaterThanOrEqual(0);
        },
      ),
    );
  });
});
