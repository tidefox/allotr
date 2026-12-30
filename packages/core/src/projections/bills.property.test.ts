import { addDays, money, type LocalDate } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { availableOn, dailyFiguresOn } from './daily.ts';
import { dueDates } from './policies.ts';
import { billId, type Bill, type LedgerView } from './types.ts';
import { day, openingUsd, paycheck, settings, view } from './testing.ts';

// Whatever paychecks open in between, a due date stays reserved until the day
// it is paid or skipped (docs/domain.md "Daily usable"). Made-up figures.

const start = day('2026-01-01');
const SPAN = 150;
const offsetArb = fc.integer({ min: 0, max: SPAN - 1 });

const caseArb = fc.record({
  dueDay: fc.integer({ min: 1, max: 31 }),
  paydayDay: fc.integer({ min: 1, max: 31 }),
  amount: fc.integer({ min: 1, max: 1_000_000 }),
  paychecks: fc.array(offsetArb, { maxLength: 8 }),
  today: offsetArb,
  /** Settles due dates, by their place in the bill's list. */
  settled: fc.uniqueArray(
    fc.record({
      due: fc.nat({ max: 4 }),
      on: offsetArb,
      skip: fc.boolean(),
    }),
    { maxLength: 4, selector: (s) => s.due },
  ),
});

type Case = typeof caseArb extends fc.Arbitrary<infer T> ? T : never;

function build(c: Case) {
  const today = addDays(start, c.today);
  // Past the last day, for a cycle that runs beyond it.
  const end = addDays(start, SPAN + 90);
  const dues = dueDates(c.dueDay, { from: start, to: end });
  const settled = new Map<LocalDate, { on: LocalDate; skip: boolean }>();
  for (const s of c.settled) {
    const due = dues[s.due];
    // Nothing is recorded as paid or skipped after today.
    if (due !== undefined && s.on <= c.today) {
      settled.set(due, { on: addDays(start, s.on), skip: s.skip });
    }
  }
  const billWith = (
    entries: ReadonlyMap<LocalDate, { on: LocalDate; skip: boolean }>,
  ): Bill => ({
    id: billId('rent'),
    amount: money(c.amount, 'USD'),
    dueDay: c.dueDay,
    carryFrom: start,
    payments: [...entries]
      .filter(([, s]) => !s.skip)
      .map(([dueOn, s]) => ({ dueOn, paidOn: s.on })),
    skips: [...entries]
      .filter(([, s]) => s.skip)
      .map(([dueOn, s]) => ({ dueOn, skippedOn: s.on })),
  });
  const viewWith = (bill: Bill): LedgerView =>
    view(
      [
        openingUsd(start, 100_000_000),
        ...c.paychecks.map((at) => paycheck(addDays(start, at), 1000)),
      ],
      {
        settings: settings({ startedOn: start, paydayDay: c.paydayDay }),
        bills: [bill],
      },
    );
  return { today, dues, settled, billWith, viewWith };
}

describe('unpaid due dates', () => {
  it('stay reserved until exactly the day they are paid or skipped', async () => {
    await fc.assert(
      fc.property(caseArb, fc.boolean(), offsetArb, (c, skip, onAt) => {
        const { today, dues, billWith, viewWith } = build(c);
        const due = dues.find((d) => d <= today);
        if (due === undefined) return;
        const on = addDays(start, onAt);
        const open = viewWith(billWith(new Map()));
        const closed = viewWith(billWith(new Map([[due, { on, skip }]])));
        for (let date = due; date <= today; date = addDays(date, 1)) {
          const released =
            availableOn(closed, date, today).amount.amountMinor -
            availableOn(open, date, today).amount.amountMinor;
          expect(released, date).toBe(date >= on ? c.amount : 0);
        }
      }),
    );
  });

  it('are what is reserved and what is listed as due', async () => {
    await fc.assert(
      fc.property(caseArb, (c) => {
        const { today, dues, settled, billWith, viewWith } = build(c);
        const figures = dailyFiguresOn(viewWith(billWith(settled)), today);
        const open = (due: LocalDate) => !settled.has(due);
        // Fallen due, whichever cycle that was in.
        const fallen = dues.filter((d) => d <= today && open(d));
        expect(figures.billsDue.map((b) => b.dueOn)).toEqual(fallen);
        // Still to come before the cycle ends.
        const ahead = dues.filter(
          (d) => d > today && d < figures.cycleEnd && open(d),
        );
        expect(figures.reserved.amountMinor).toBe(
          (fallen.length + ahead.length) * c.amount,
        );
        const listed = figures.cycleBills.filter(
          (b) => b.paidOn === null && b.skippedOn === null,
        );
        expect(listed.map((b) => b.dueOn)).toEqual([...fallen, ...ahead]);
      }),
    );
  });
});
