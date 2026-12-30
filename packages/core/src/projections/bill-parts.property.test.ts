import { addDays, money, type LocalDate } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cycleAllocation } from './allocation.ts';
import { billLeft, billPaid } from './bill-dues.ts';
import { availableOn, dailyFiguresOn } from './daily.ts';
import { paydayPlan } from './plan.ts';
import { billId, type Bill, type BillPayment } from './types.ts';
import { day, openingUsd, paycheck, settings, spend, view } from './testing.ts';

// Parts, entries that pay several bills, and their undos (docs/domain.md
// "Bill parts", ADR 0051). Made-up figures.

const start = day('2026-01-01');
const today = day('2026-01-25');
const RENT = 138_000;
const POWER = 6_400;
const dues = { rent: day('2026-01-10'), power: day('2026-01-20') };

type Line = Readonly<{ bill: 'rent' | 'power'; amount: number }>;
type Entry = Readonly<{ on: LocalDate; lines: readonly Line[] }>;

const lineArb = (bill: 'rent' | 'power', max: number) =>
  fc.record({
    bill: fc.constant(bill),
    amount: fc.integer({ min: 1, max }),
  });

const entryArb = fc.record({
  on: fc.integer({ min: 0, max: 24 }).map((n) => addDays(start, n)),
  lines: fc.oneof(
    fc.tuple(lineArb('rent', RENT)).map((l) => [...l]),
    fc.tuple(lineArb('power', POWER)).map((l) => [...l]),
    fc.tuple(lineArb('rent', RENT), lineArb('power', POWER)).map((l) => [...l]),
  ),
});

const entriesArb = fc.array(entryArb, { maxLength: 6 });

// Trims the lines so that no due date is paid more than it asks, and drops
// entries left with nothing.
function within(entries: readonly Entry[]): Entry[] {
  const left = { rent: RENT, power: POWER };
  return entries.flatMap((entry) => {
    const lines = entry.lines.flatMap((line) => {
      const amount = Math.min(line.amount, left[line.bill]);
      left[line.bill] -= amount;
      return amount === 0 ? [] : [{ bill: line.bill, amount }];
    });
    return lines.length === 0 ? [] : [{ on: entry.on, lines }];
  });
}

type Options = Readonly<{
  /** Entries undone: in the ledger no more, and their marks with them. */
  gone?: ReadonlySet<number>;
  /** Marks a one-line entry without a stated part, as a whole mark. */
  whole?: boolean;
}>;

function build(entries: readonly Entry[], options: Options = {}) {
  const live = entries
    .map((entry, i) => ({
      entry,
      txn: spend(
        entry.on,
        entry.lines.reduce((sum, l) => sum + l.amount, 0),
      ),
      i,
    }))
    .filter(({ i }) => options.gone?.has(i) !== true);
  const bill = (name: 'rent' | 'power', amount: number): Bill => ({
    id: billId(name),
    amount: money(amount, 'USD'),
    dueDay: Number(dues[name].slice(8)),
    carryFrom: start,
    payments: live.flatMap(({ entry, txn }) =>
      entry.lines
        .filter((line) => line.bill === name)
        .map((line): BillPayment => ({
          dueOn: dues[name],
          paidOn: entry.on,
          transactionId: txn.id,
          paid: money(line.amount, 'USD'),
          ...(options.whole === true
            ? {}
            : { part: money(line.amount, 'USD') }),
        })),
    ),
  });
  const bills = [bill('rent', RENT), bill('power', POWER)];
  return {
    bills,
    view: view(
      [
        openingUsd(start, 100_000),
        paycheck(start, 500_000),
        ...live.map((e) => e.txn),
      ],
      { settings: settings({ startedOn: start }), bills },
    ),
  };
}

const figures = (v: ReturnType<typeof build>['view']) => {
  const daily = dailyFiguresOn(v, today);
  const plan = paydayPlan(v, today);
  // Entry IDs differ from one build of a ledger to the next.
  const cycle = { ...daily.cycle, openedBy: null };
  return {
    daily: { ...daily, cycle },
    plan,
    allocation: cycleAllocation(v, today),
  };
};

describe('bill parts', () => {
  it('lower the reserve by exactly what they lower the balance', async () => {
    await fc.assert(
      fc.property(entriesArb, (raw) => {
        const entries = within(raw);
        const paid = build(entries);
        const unpaid = build([]);
        for (let d = start; d <= today; d = addDays(d, 5)) {
          expect(availableOn(paid.view, d, today).amount).toEqual(
            availableOn(unpaid.view, d, today).amount,
          );
        }
        for (const bill of paid.bills) {
          const due = dues[bill.id as string as 'rent' | 'power'];
          expect(
            billLeft(bill, due, today).amountMinor +
              billPaid(bill, due, today).amountMinor,
          ).toBe(bill.amount.amountMinor);
        }
      }),
    );
  });

  it('count each amount once in the plan and the allocation', async () => {
    await fc.assert(
      fc.property(entriesArb, (raw) => {
        const { view: v } = build(within(raw));
        const { daily, plan, allocation } = figures(v);
        expect(plan.bills.amountMinor).toBe(RENT + POWER);
        expect(
          allocation.paidBills.amountMinor + allocation.reserved.amountMinor,
        ).toBe(RENT + POWER);
        expect(daily.reserved.amountMinor).toBe(
          allocation.reserved.amountMinor,
        );
      }),
    );
  });

  it('keep the plan agreeing with the allocation when overpaid', async () => {
    await fc.assert(
      fc.property(entriesArb, (entries) => {
        // Only what a user can record: nothing more once a due date is paid.
        const left = { rent: RENT, power: POWER };
        const possible = [...entries]
          .sort((a, b) => a.on.localeCompare(b.on))
          .filter((entry) => {
            if (entry.lines.some((l) => left[l.bill] <= 0)) return false;
            for (const l of entry.lines) left[l.bill] -= l.amount;
            return true;
          });
        const { view: v } = build(possible);
        const { plan, allocation } = figures(v);
        expect(plan.bills.amountMinor).toBe(
          allocation.paidBills.amountMinor + allocation.reserved.amountMinor,
        );
      }),
    );
  });

  it('give every figure back when they are all undone', async () => {
    await fc.assert(
      fc.property(entriesArb, (raw) => {
        const entries = within(raw);
        const gone = new Set(entries.map((_, i) => i));
        expect(figures(build(entries, { gone }).view)).toEqual(
          figures(build([]).view),
        );
      }),
    );
  });

  it('reopen just the amount of an entry that is undone', async () => {
    await fc.assert(
      fc.property(entriesArb, fc.nat(), (raw, pick) => {
        const entries = within(raw);
        if (entries.length === 0) return;
        const gone = pick % entries.length;
        const after = build(entries, { gone: new Set([gone]) });
        const before = build(entries);
        const back = (entries[gone] as Entry).lines.reduce(
          (sum, l) => sum + l.amount,
          0,
        );
        expect(
          figures(after.view).daily.reserved.amountMinor -
            figures(before.view).daily.reserved.amountMinor,
        ).toBe(back);
      }),
    );
  });

  it('give a whole payment the figures a one-line part gives', async () => {
    const whole = fc.record({
      rent: fc.integer({ min: RENT, max: RENT * 2 }),
      power: fc.integer({ min: POWER, max: POWER * 2 }),
      on: fc.integer({ min: 0, max: 24 }),
    });
    await fc.assert(
      fc.property(whole, ({ rent, power, on }) => {
        const entries: Entry[] = [
          { on: addDays(start, on), lines: [{ bill: 'rent', amount: rent }] },
          { on: addDays(start, on), lines: [{ bill: 'power', amount: power }] },
        ];
        const a = figures(build(entries).view);
        const b = figures(build(entries, { whole: true }).view);
        expect(a.plan).toEqual(b.plan);
        expect(a.allocation).toEqual(b.allocation);
        expect(a.daily.available).toEqual(b.daily.available);
        expect(a.daily.cycleBills).toEqual(b.daily.cycleBills);
      }),
    );
  });
});
