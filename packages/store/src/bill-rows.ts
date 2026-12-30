import {
  billId,
  transactionId,
  type Bill,
  type BillPayment,
} from '@allotr/core';
import { localDate, money, type Money } from '@allotr/shared';
import { sql } from 'kysely';
import { storedSchedule } from './bill-schedule.ts';
import type { Db } from './store.ts';

// Reading bills with their payments and skips, as core takes them. Apart
// from the bill module so that the code that moves marks along with edited
// entries can read them too.

/** True for a payment mark whose linked entry is no longer in effect. */
export const unlinkedByUndo = sql<boolean>`EXISTS (
  SELECT 1 FROM transactions AS undo
  WHERE undo.user_id = bill_payments.user_id
    AND undo.reverses_id = bill_payments.transaction_id
)`;

export type BillRow = {
  id: string;
  name: string;
  amount_minor: number;
  currency: string;
  price_minor: number | null;
  price_currency: string | null;
  account_id: string;
  category_id: string | null;
  due_day: number;
  schedule: string | null;
  active: number;
  carry_from: string | null;
  created_at: string;
};

export type SkipRow = { bill_id: string; due_on: string; skipped_on: string };

type PaymentRow = {
  bill_id: string;
  due_on: string;
  paid_on: string;
  transaction_id: string | null;
  recorded: number;
  amount_minor: number | null;
  currency: string | null;
  due_minor: number | null;
};

// What a payment put toward its due date (what the entry took from the
// bill's account, or the stated part of it), and the foreign price the entry
// recorded.
type Taken = { paid: Money | null; price: Money | null };

export type LoadedBill = {
  bill: BillRow;
  payments: (PaymentRow & Taken)[];
  skips: SkipRow[];
};

export async function loadBillRows(
  db: Db,
  userId: string,
  filter: { id?: string; activeOnly?: boolean },
): Promise<LoadedBill[]> {
  let query = db
    .selectFrom('bills')
    .select([
      'id',
      'name',
      'amount_minor',
      'currency',
      'price_minor',
      'price_currency',
      'account_id',
      'category_id',
      'due_day',
      'schedule',
      'active',
      'carry_from',
      'created_at',
    ])
    .where('user_id', '=', userId);
  if (filter.id !== undefined) query = query.where('id', '=', filter.id);
  if (filter.activeOnly === true) query = query.where('active', '=', 1);
  const bills = await query.orderBy('due_day').orderBy('name').execute();
  if (bills.length === 0) return [];
  const payments = await db
    .selectFrom('bill_payments')
    .select([
      'bill_id',
      'due_on',
      'paid_on',
      'transaction_id',
      'recorded',
      'amount_minor',
      'currency',
      'due_minor',
    ])
    .where('user_id', '=', userId)
    .where(
      'bill_id',
      'in',
      bills.map((bill) => bill.id),
    )
    // A mark whose entry was undone or replaced does not count.
    .where((eb) => eb.not(unlinkedByUndo))
    .orderBy('due_on')
    .orderBy('paid_on')
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const taken = await takenBy(
    db,
    userId,
    payments.flatMap((p) =>
      p.transaction_id === null ? [] : [p.transaction_id],
    ),
  );
  const skips = await db
    .selectFrom('bill_skips')
    .select(['bill_id', 'due_on', 'skipped_on'])
    .where('user_id', '=', userId)
    .where(
      'bill_id',
      'in',
      bills.map((bill) => bill.id),
    )
    .orderBy('due_on')
    .execute();
  return bills.map((bill) => ({
    bill,
    skips: skips.filter((skip) => skip.bill_id === bill.id),
    payments: payments
      .filter((payment) => payment.bill_id === bill.id)
      .map((payment) => ({
        ...payment,
        ...paidBy(
          payment,
          takenFrom(bill, taken.get(payment.transaction_id ?? '')),
        ),
      })),
  }));
}

// A stated part is what was paid toward the due date. The entry's foreign
// price is that payment's only when the part is all the entry took.
function paidBy(payment: PaymentRow, taken: Taken): Taken {
  if (payment.amount_minor === null || payment.currency === null) return taken;
  return {
    paid: money(payment.amount_minor, payment.currency),
    price:
      taken.paid?.amountMinor === payment.amount_minor ? taken.price : null,
  };
}

type Posting = { account_id: string; amount_minor: number; currency: string };

// The postings of linked entries, by entry.
async function takenBy(
  db: Db,
  userId: string,
  ids: readonly string[],
): Promise<Map<string, Posting[]>> {
  const byEntry = new Map<string, Posting[]>();
  if (ids.length === 0) return byEntry;
  const postings = await db
    .selectFrom('postings')
    .select(['transaction_id', 'account_id', 'amount_minor', 'currency'])
    .where('user_id', '=', userId)
    .where('transaction_id', 'in', ids)
    .execute();
  for (const { transaction_id: id, ...posting } of postings) {
    byEntry.set(id, [...(byEntry.get(id) ?? []), posting]);
  }
  return byEntry;
}

// What an entry took from the bill's account, and the price it recorded in
// the bill's price currency: the category side, which only that side
// posts as a positive amount in that currency.
function takenFrom(bill: BillRow, postings: Posting[] | undefined): Taken {
  if (postings === undefined) return { paid: null, price: null };
  let paid = 0;
  let price = 0;
  for (const posting of postings) {
    if (posting.account_id === bill.account_id) paid -= posting.amount_minor;
    else if (
      posting.currency === bill.price_currency &&
      posting.amount_minor > 0
    ) {
      price += posting.amount_minor;
    }
  }
  return {
    paid: paid > 0 ? money(paid, bill.currency) : null,
    price:
      price > 0 && bill.price_currency !== null
        ? money(price, bill.price_currency)
        : null,
  };
}

export function toBill({ bill, payments, skips }: LoadedBill): Bill {
  return {
    id: billId(bill.id),
    amount: money(bill.amount_minor, bill.currency),
    dueDay: bill.due_day,
    schedule: storedSchedule(bill.schedule),
    variable: bill.price_minor !== null,
    carryFrom: bill.carry_from === null ? null : localDate(bill.carry_from),
    skips: skips.map((skip) => ({
      dueOn: localDate(skip.due_on),
      skippedOn: localDate(skip.skipped_on),
    })),
    payments: payments.map((payment): BillPayment => ({
      dueOn: localDate(payment.due_on),
      paidOn: localDate(payment.paid_on),
      transactionId:
        payment.transaction_id === null
          ? null
          : transactionId(payment.transaction_id),
      paid: payment.paid,
      ...(payment.amount_minor === null || payment.currency === null
        ? {}
        : { part: money(payment.amount_minor, payment.currency) }),
      ...(payment.due_minor === null || payment.currency === null
        ? {}
        : { due: money(payment.due_minor, payment.currency) }),
    })),
  };
}
