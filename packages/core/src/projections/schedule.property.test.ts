import {
  addDays,
  daysBetween,
  lastDayOfMonth,
  money,
  nextDayOfMonth,
  type BillSchedule,
  type LocalDate,
} from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dailyFiguresOn } from './daily.ts';
import {
  changeSchedule,
  currentRhythm,
  isDueDate,
  monthlyOn,
  nextOpenDue,
  plainMonthlyDay,
  scheduleDates,
  startSchedule,
  type Rhythm,
} from './schedule.ts';
import { day, openingUsd, paycheck, settings, view } from './testing.ts';
import { billId, type Bill } from './types.ts';

// Properties of bill schedules (docs/domain.md "Bill schedules"), over made-up
// dates.

const origin = day('2027-01-01');
const dateArb = fc.integer({ min: 0, max: 900 }).map((n) => addDays(origin, n));

const rhythmArb: fc.Arbitrary<Rhythm> = fc.oneof(
  fc.record({
    unit: fc.constant('week' as const),
    every: fc.integer({ min: 1, max: 8 }),
    anchor: dateArb,
  }),
  fc.record({
    unit: fc.constantFrom('month' as const, 'year' as const),
    every: fc.integer({ min: 1, max: 4 }),
    day: fc.integer({ min: 1, max: 31 }),
    anchor: dateArb,
  }),
);

const newScheduleArb = fc.oneof(
  fc.integer({ min: 1, max: 31 }).map(monthlyOn),
  fc
    .tuple(rhythmArb, dateArb)
    .map(([rhythm, first]) => startSchedule(rhythm, first)),
);

const END = addDays(origin, 3000);
const all = (schedule: BillSchedule) =>
  scheduleDates(schedule, { from: origin, to: END });
const monthKey = (date: string) => date.slice(0, 7);

type Op =
  | Readonly<{ kind: 'wait'; days: number }>
  | Readonly<{ kind: 'settle'; place: number }>
  | Readonly<{ kind: 'change'; rhythm: Rhythm; in: number | null }>;

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant('wait' as const),
    days: fc.integer({ min: 1, max: 90 }),
  }),
  fc.record({
    kind: fc.constant('settle' as const),
    place: fc.nat({ max: 5 }),
  }),
  fc.record({
    kind: fc.constant('change' as const),
    rhythm: rhythmArb,
    in: fc.option(fc.integer({ min: -40, max: 120 })),
  }),
);

/**
 * Runs the operations as a user would: time only moves on, and a due date is
 * paid or skipped by its place among the next open ones. `check` sees every
 * change.
 */
function run(
  start: BillSchedule,
  ops: readonly Op[],
  check: (
    before: BillSchedule,
    after: BillSchedule,
    today: LocalDate,
    settled: readonly LocalDate[],
  ) => void = () => undefined,
) {
  let schedule = start;
  let today = origin;
  const settled = new Set<LocalDate>();
  for (const op of ops) {
    if (op.kind === 'wait') {
      today = addDays(today, op.days);
    } else if (op.kind === 'settle') {
      const open = scheduleDates(schedule, {
        from: origin,
        to: addDays(today, 200),
      }).filter((d) => !settled.has(d));
      const due = open[op.place];
      if (due !== undefined) settled.add(due);
    } else {
      const first = op.in === null ? undefined : addDays(today, op.in);
      const after = changeSchedule(
        schedule,
        { rhythm: op.rhythm, first },
        today,
        [...settled],
      );
      check(schedule, after, today, [...settled]);
      schedule = after;
    }
  }
  return { schedule, today, settled };
}

const historyArb = fc.record({
  start: newScheduleArb,
  ops: fc.array(opArb, { maxLength: 14 }),
});

describe('schedule dates', () => {
  it('are strictly increasing and never drift', async () => {
    await fc.assert(
      fc.property(rhythmArb, dateArb, (rhythm, first) => {
        const dates = all(startSchedule(rhythm, first));
        dates.forEach((date, at) => {
          const previous = dates[at - 1];
          expect(date >= first).toBe(true);
          if (previous !== undefined) expect(date > previous).toBe(true);
          if (rhythm.unit === 'week') {
            const anchor = rhythm.anchor ?? first;
            expect(
              Math.abs(daysBetween(anchor, date)) % (7 * rhythm.every),
            ).toBe(0);
            if (previous !== undefined) {
              expect(daysBetween(previous, date)).toBe(7 * rhythm.every);
            }
          } else {
            const last = Number(lastDayOfMonth(date).slice(8));
            expect(Number(date.slice(8))).toBe(Math.min(rhythm.day ?? 0, last));
          }
        });
      }),
    );
  });

  it('do not depend on the window they are asked through', async () => {
    await fc.assert(
      fc.property(
        historyArb,
        fc.tuple(dateArb, dateArb, dateArb),
        ({ start, ops }, three) => {
          const [from, middle, to] = [...three].sort() as [
            LocalDate,
            LocalDate,
            LocalDate,
          ];
          const { schedule } = run(start, ops);
          const whole = scheduleDates(schedule, { from, to });
          expect([
            ...scheduleDates(schedule, { from, to: middle }),
            ...scheduleDates(schedule, { from: middle, to }),
          ]).toEqual(whole);
          for (const date of whole) {
            expect(isDueDate(schedule, date)).toBe(true);
          }
        },
      ),
    );
  });

  it('match every month on a day as it has always been counted', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 31 }), dateArb, (on, from) => {
        const to = addDays(from, 400);
        const expected: LocalDate[] = [];
        let due = nextDayOfMonth(addDays(from, -1), on);
        while (due < to) {
          expected.push(due);
          due = nextDayOfMonth(due, on);
        }
        expect(scheduleDates(monthlyOn(on), { from, to })).toEqual(expected);
      }),
    );
  });
});

describe('changing a schedule', () => {
  it('never loses a due date that was due, paid or skipped', async () => {
    await fc.assert(
      fc.property(historyArb, ({ start, ops }) => {
        run(start, ops, (before, after, today, settled) => {
          const through = { from: origin, to: addDays(today, 1) };
          expect(scheduleDates(after, through)).toEqual(
            scheduleDates(before, through),
          );
          for (const due of settled) {
            expect(isDueDate(after, due), due).toBe(true);
          }
        });
      }),
      { numRuns: 500 },
    );
  });

  it('gives no month a second due date in months or years', async () => {
    await fc.assert(
      fc.property(historyArb, ({ start, ops }) => {
        const { schedule } = run(start, ops);
        const dates = all(schedule);
        schedule.forEach((segment) => {
          if (segment.unit === 'week') return;
          for (const date of all([segment])) {
            expect(
              dates.filter((d) => d < date && monthKey(d) === monthKey(date)),
              date,
            ).toEqual([]);
          }
        });
      }),
      { numRuns: 500 },
    );
  });

  it('gives a next due date on the new schedule', async () => {
    await fc.assert(
      fc.property(historyArb, ({ start, ops }) => {
        const { schedule, today, settled } = run(start, ops);
        const next = nextOpenDue(schedule, today, settled);
        expect(next).not.toBeNull();
        expect(next !== null && isDueDate(schedule, next)).toBe(true);
        expect(schedule.length).toBeGreaterThan(0);
        expect(currentRhythm(schedule).until).toBeUndefined();
      }),
    );
  });
});

describe('a plain monthly bill', () => {
  const bill = (
    patch: Partial<Bill>,
    dueDay: number,
    amount: number,
  ): Bill => ({
    id: billId('rent'),
    amount: money(amount, 'USD'),
    dueDay,
    carryFrom: origin,
    payments: [],
    ...patch,
  });
  const ledger = [openingUsd(origin, 100_000_000), paycheck(origin, 1000)];
  const figures = (subject: Bill, today: LocalDate, paydayDay: number) =>
    dailyFiguresOn(
      view(ledger, {
        settings: settings({ startedOn: origin, paydayDay }),
        bills: [subject],
      }),
      today,
    );

  it('gives the same figures with its schedule written out', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 31 }),
        fc.integer({ min: 1, max: 31 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 0, max: 200 }),
        (dueDay, paydayDay, amount, offset) => {
          const today = addDays(origin, offset);
          expect(
            figures(
              bill({ schedule: monthlyOn(dueDay) }, dueDay, amount),
              today,
              paydayDay,
            ),
          ).toEqual(figures(bill({}, dueDay, amount), today, paydayDay));
        },
      ),
    );
  });

  it('is recognised only when its due dates read the same', async () => {
    await fc.assert(
      fc.property(historyArb, dateArb, ({ start, ops }, since) => {
        const { schedule, settled } = run(start, ops);
        const on = plainMonthlyDay(schedule, since, [...settled]);
        if (on === null) return;
        const window = { from: since, to: END };
        expect(scheduleDates(monthlyOn(on), window)).toEqual(
          scheduleDates(schedule, window),
        );
      }),
    );
  });
});
