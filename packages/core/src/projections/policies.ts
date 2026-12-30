import {
  money,
  type BillSchedule,
  type CurrencyCode,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import { billLeft, isPaid } from './bill-dues.ts';
import { monthlyOn, scheduleDates } from './schedule.ts';
import type { Bill } from './types.ts';

export { billAmount } from './bill-dues.ts';

// Per-user behaviour as strategies (docs/domain.md "Policies"). M1 ships the
// defaults only; M4 adds the alternatives behind the same interfaces.

/** Days from `from` up to, not including, `to`. */
export type DateWindow = Readonly<{ from: LocalDate; to: LocalDate }>;

export interface BillsStrategy {
  /** Bill money still set aside at the end of `date`, per currency. */
  reserved(
    bills: readonly Bill[],
    cycle: DateWindow,
    date: LocalDate,
  ): ReadonlyMap<CurrencyCode, bigint>;
}

/** What happens to a cycle's leftover or deficit at payday. */
export type Settlement = Readonly<{
  /** Stays in the on-budget accounts for the next cycle. */
  carried: Money;
  /** Moved out of the budget, such as a sweep to savings. */
  swept: Money;
}>;

export interface LeftoverStrategy {
  /** `leftover` is zero or more. */
  atPayday(leftover: Money): Settlement;
}

export interface OverspendStrategy {
  /** `deficit` is below zero. */
  atPayday(deficit: Money): Settlement;
}

/** Leave a reconcile difference reported only, or post it now. */
export type ReconcileAction = 'report' | 'adjust';

export interface ReconcileStrategy {
  /**
   * What happens to a difference between the bank's balance and the
   * ledger's; `requested` is true when the user asked for the adjustment.
   */
  onDifference(requested: boolean): ReconcileAction;
}

export type Policies = Readonly<{
  bills: BillsStrategy;
  leftover: LeftoverStrategy;
  overspend: OverspendStrategy;
  reconcile: ReconcileStrategy;
}>;

/** The days in a window that fall on a day of the month. */
export function dueDates(dueDay: number, window: DateWindow): LocalDate[] {
  return scheduleDates(monthlyOn(dueDay), window);
}

/** A bill's due dates: its schedule, or every month on its due day. */
export function billSchedule(
  bill: Pick<Bill, 'dueDay' | 'schedule'>,
): BillSchedule {
  return bill.schedule ?? monthlyOn(bill.dueDay);
}

/**
 * The due dates a cycle's window holds for a bill: its own, and those from
 * `carryFrom` on that earlier cycles left behind. Which of them are still
 * open is `isSettled`.
 */
export function billDueDates(bill: Bill, window: DateWindow): LocalDate[] {
  const carry = bill.carryFrom ?? window.from;
  return scheduleDates(billSchedule(bill), {
    from: carry < window.from ? carry : window.from,
    to: window.to,
  });
}

/** Whether a due date was paid or skipped by the end of `date`. */
export function isSettled(
  bill: Bill,
  due: LocalDate,
  date: LocalDate,
): boolean {
  return (
    isPaid(bill, due, date) ||
    (bill.skips?.some((s) => s.dueOn === due && s.skippedOn <= date) ?? false)
  );
}

/**
 * Default: every bill due in the cycle is set aside when the cycle opens and
 * released on the day it is paid or skipped, part by part when it is paid in
 * parts. An unpaid one stays set aside
 * in the cycles after it.
 */
export const reserveAtPayday: BillsStrategy = {
  reserved(bills, cycle, date) {
    const totals = new Map<CurrencyCode, bigint>();
    for (const bill of bills) {
      for (const due of billDueDates(bill, cycle)) {
        if (isSettled(bill, due, date)) continue;
        const { currency, amountMinor } = billLeft(bill, due, date);
        totals.set(
          currency,
          (totals.get(currency) ?? 0n) + BigInt(amountMinor),
        );
      }
    }
    return totals;
  },
};

function carryAll(amount: Money): Settlement {
  return { carried: amount, swept: money(0, amount.currency) };
}

/** Default: the leftover stays on budget and raises the next cycle. */
export const leftoverStays: LeftoverStrategy = { atPayday: carryAll };

/** Default: the deficit carries into the next cycle and lowers it. */
export const carryDeficit: OverspendStrategy = { atPayday: carryAll };

/**
 * Default: a difference is reported, with a one-tap balance
 * adjustment posted only when the user asks for it.
 */
export const offerAdjustment: ReconcileStrategy = {
  onDifference: (requested) => (requested ? 'adjust' : 'report'),
};

export const defaultPolicies: Policies = {
  bills: reserveAtPayday,
  leftover: leftoverStays,
  overspend: carryDeficit,
  reconcile: offerAdjustment,
};
