import {
  billAmount,
  billId,
  billSchedule,
  changeSchedule,
  currentRhythm,
  cyclesOf,
  isDueDate,
  nextOpenDue,
  plainMonthlyDay,
  startSchedule,
  transactionId,
  type Bill,
  type BillPayment,
  type Rhythm,
} from '@allotr/core';
import {
  addDays,
  localDate,
  money,
  type BillSchedule,
  type BillScheduleInput,
  type BillScheduleView,
  type BillSchedulePreviewBody,
  type BillView,
  type LocalDate,
  type Money,
} from '@allotr/shared';
import type { Kysely } from 'kysely';
import type { DB } from './schema.ts';
import { RequestProblem } from './domain-errors.ts';
import { isUniqueViolation } from './sqlite-errors.ts';
import { insertReversal, recordTransaction } from './transactions.ts';
import { userToday, type Db } from './store.ts';
import { loadAdjustments } from './adjustments.ts';
import { dropLapsedPayment, unlinkedByUndo } from './bill-links.ts';
import { insertBillDismissal } from './bill-matches.ts';
import { newId } from './ids.ts';
import { storedSchedule } from './bill-schedule.ts';
import { scheduleWords } from './schedule-words.ts';
import { loadView } from './today.ts';

// Bills, only as far as the daily figure needs them (docs/domain.md "Daily
// usable"): each active bill due in the cycle is reserved from the day the
// cycle opens until a due date is paid or skipped, in later cycles too. A
// bill with a price in another currency reserves what its latest payment
// took, and marking it paid can record the entry. When a bill is due is its
// schedule (docs/domain.md "Bill schedules").

function notFound(): RequestProblem {
  return new RequestProblem(404, 'bill_not_found', 'There is no such bill.');
}

type BillRow = {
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

type SkipRow = { bill_id: string; due_on: string; skipped_on: string };

type PaymentRow = {
  bill_id: string;
  due_on: string;
  paid_on: string;
  transaction_id: string | null;
  recorded: number;
};

// What a linked entry took from the bill's account, and the foreign price
// it recorded.
type Taken = { paid: Money | null; price: Money | null };

type Loaded = {
  bill: BillRow;
  payments: (PaymentRow & Taken)[];
  skips: SkipRow[];
};

async function rowsOf(
  db: Db,
  userId: string,
  filter: { id?: string; activeOnly?: boolean },
): Promise<Loaded[]> {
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
    .select(['bill_id', 'due_on', 'paid_on', 'transaction_id', 'recorded'])
    .where('user_id', '=', userId)
    .where(
      'bill_id',
      'in',
      bills.map((bill) => bill.id),
    )
    // A mark whose entry was undone or replaced does not count.
    .where((eb) => eb.not(unlinkedByUndo))
    .orderBy('due_on')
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
        ...takenFrom(bill, taken.get(payment.transaction_id ?? '')),
      })),
  }));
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

function toBill({ bill, payments, skips }: Loaded): Bill {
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
    })),
  };
}

function priceOf(
  bill: Pick<BillRow, 'price_minor' | 'price_currency'>,
): Money | null {
  return bill.price_minor === null || bill.price_currency === null
    ? null
    : money(bill.price_minor, bill.price_currency);
}

function scheduleOf(bill: {
  due_day: number;
  schedule: string | null;
}): BillSchedule {
  return billSchedule({
    dueDay: bill.due_day,
    schedule: storedSchedule(bill.schedule),
  });
}

function scheduleView(schedule: BillSchedule): BillScheduleView {
  const { unit, every, day, anchor } = currentRhythm(schedule);
  return { unit, every, day: day ?? null, anchor: anchor ?? null };
}

function toView(loaded: Loaded, today: LocalDate): BillView {
  const { bill, payments, skips } = loaded;
  // The due date after the latest payment reserves what the bill reserves
  // from now on.
  const latest = payments.at(-1)?.due_on;
  const schedule = scheduleOf(bill);
  const rhythm = scheduleView(schedule);
  const settled = new Set(
    [...payments, ...skips].map((s) => localDate(s.due_on)),
  );
  return {
    id: bill.id,
    name: bill.name,
    amount: money(bill.amount_minor, bill.currency),
    price: priceOf(bill),
    reserve: billAmount(
      toBill(loaded),
      addDays(localDate(latest ?? '0001-01-01'), 1),
    ),
    accountId: bill.account_id,
    categoryId: bill.category_id,
    dueDay: rhythm.day,
    schedule: rhythm,
    nextDueOn: nextOpenDue(schedule, today, settled),
    active: bill.active === 1,
    payments: payments.map((payment) => ({
      dueOn: localDate(payment.due_on),
      paidOn: localDate(payment.paid_on),
      transactionId: payment.transaction_id,
      recorded: payment.recorded === 1,
      paid: payment.paid,
      price: payment.price,
    })),
    skips: skips.map((skip) => ({
      dueOn: localDate(skip.due_on),
      skippedOn: localDate(skip.skipped_on),
    })),
    createdAt: bill.created_at,
  };
}

export async function listBills(
  db: Db,
  userId: string,
  now: Date,
): Promise<BillView[]> {
  const today = await userToday(db, userId, now);
  return (await rowsOf(db, userId, {})).map((row) => toView(row, today));
}

export async function getBill(
  db: Db,
  userId: string,
  id: string,
  now: Date,
): Promise<BillView> {
  const [found] = await rowsOf(db, userId, { id });
  if (found === undefined) throw notFound();
  return toView(found, await userToday(db, userId, now));
}

/** Active bills with their payments, as the projections read them. */
export async function loadBills(db: Db, userId: string): Promise<Bill[]> {
  return (await rowsOf(db, userId, { activeOnly: true })).map(toBill);
}

// A bill is paid from an open user account, in that account's currency; a
// price is in another one.
async function checkAccount(
  db: Db,
  userId: string,
  accountId: string,
  amount: Money,
  price: Money | null,
): Promise<void> {
  const account = await db
    .selectFrom('accounts')
    .select(['currency', 'archived'])
    .where('user_id', '=', userId)
    .where('id', '=', accountId)
    .where('system_role', 'is', null)
    .executeTakeFirst();
  if (account === undefined) {
    throw new RequestProblem(
      404,
      'account_not_found',
      'There is no such account.',
    );
  }
  if (account.archived === 1) {
    throw new RequestProblem(
      409,
      'account_archived',
      'The account is archived. Choose an open account.',
    );
  }
  if (amount.currency !== account.currency) {
    throw new RequestProblem(
      400,
      'currency_mismatch',
      `The amount must be in the account's currency, ${account.currency}.`,
    );
  }
  if (price?.currency === account.currency) {
    throw new RequestProblem(
      400,
      'price_same_currency',
      `The price must be in another currency than the account's, ${account.currency}.`,
    );
  }
}

// A bill's payments are recorded under one of the user's expense categories.
async function checkCategory(
  db: Db,
  userId: string,
  categoryId: string,
): Promise<void> {
  const category = await db
    .selectFrom('categories')
    .select('kind')
    .where('user_id', '=', userId)
    .where('id', '=', categoryId)
    .where('merged_into_id', 'is', null)
    .executeTakeFirst();
  if (category?.kind !== 'expense') {
    throw new RequestProblem(
      400,
      'invalid_category',
      'Choose one of your expense categories.',
    );
  }
}

// The day the open cycle began: from it on a due date can still be reserved
// (docs/domain.md "Daily usable").
async function openCycleStart(
  db: Db,
  userId: string,
  today: LocalDate,
): Promise<LocalDate> {
  const { view } = await loadView(db, userId);
  return cyclesOf(view, today).at(-1)?.openedOn ?? today;
}

// The wanted rhythm of a request, and the first due date.
function rhythmOf(input: BillScheduleInput): Rhythm {
  const { unit, every, first, day } = input;
  return {
    unit,
    every,
    anchor: first,
    ...(unit === 'week' ? {} : { day: day ?? Number(first.slice(8, 10)) }),
  };
}

// The two columns of a schedule: no JSON when it reads as plain monthly
// from `since` on.
function columnsOf(
  schedule: BillSchedule,
  since: LocalDate,
  settled: readonly LocalDate[],
): { due_day: number; schedule: string | null } {
  const plain = plainMonthlyDay(schedule, since, settled);
  if (plain !== null) return { due_day: plain, schedule: null };
  const { day, anchor } = currentRhythm(schedule);
  // A weekly schedule has no day of the month; the column only orders.
  return {
    due_day: day ?? Number((anchor ?? since).slice(8, 10)),
    schedule: JSON.stringify(schedule),
  };
}

export type CreateBill = Readonly<{
  name: string;
  amount: Money;
  price?: Money | undefined;
  accountId: string;
  categoryId?: string | undefined;
  /** Every month on this day; give this or `schedule`. */
  dueDay?: number | undefined;
  schedule?: BillScheduleInput | undefined;
}>;

/** Inserts a bill inside the caller's database transaction. */
export async function insertBill(
  db: Db,
  userId: string,
  input: CreateBill & {
    active?: boolean | undefined;
    /** Unpaid due dates carry over from this day; today when omitted. */
    carryFrom?: LocalDate | undefined;
    /** A whole schedule, as a bundle has it. */
    history?: BillSchedule | undefined;
  },
  now: Date,
): Promise<string> {
  const id = newId();
  const today = await userToday(db, userId, now);
  let due: { due_day: number; schedule: string | null };
  if (input.schedule !== undefined) {
    due = columnsOf(
      startSchedule(rhythmOf(input.schedule), input.schedule.first),
      await openCycleStart(db, userId, today),
      [],
    );
  } else if (input.dueDay !== undefined) {
    due = {
      due_day: input.dueDay,
      schedule:
        input.history === undefined ? null : JSON.stringify(input.history),
    };
  } else {
    throw new RequestProblem(
      400,
      'invalid_request',
      'Give a due day or a schedule.',
    );
  }
  await checkAccount(
    db,
    userId,
    input.accountId,
    input.amount,
    input.price ?? null,
  );
  if (input.categoryId !== undefined) {
    await checkCategory(db, userId, input.categoryId);
  }
  const at = now.toISOString();
  await db
    .insertInto('bills')
    .values({
      id,
      user_id: userId,
      name: input.name,
      amount_minor: input.amount.amountMinor,
      currency: input.amount.currency,
      price_minor: input.price?.amountMinor ?? null,
      price_currency: input.price?.currency ?? null,
      account_id: input.accountId,
      category_id: input.categoryId ?? null,
      ...due,
      active: input.active === false ? 0 : 1,
      carry_from: input.carryFrom ?? today,
      created_at: at,
      updated_at: at,
    })
    .execute();
  return id;
}

export async function createBill(
  db: Kysely<DB>,
  userId: string,
  input: CreateBill,
  now: Date,
): Promise<BillView> {
  const id = await db
    .transaction()
    .execute((trx) => insertBill(trx, userId, input, now));
  return getBill(db, userId, id, now);
}

export type UpdateBill = Readonly<{
  name?: string | undefined;
  amount?: Money | undefined;
  price?: Money | null | undefined;
  dueDay?: number | undefined;
  schedule?: BillScheduleInput | undefined;
  accountId?: string | undefined;
  categoryId?: string | null | undefined;
  active?: boolean | undefined;
}>;

export async function updateBill(
  db: Kysely<DB>,
  userId: string,
  id: string,
  patch: UpdateBill,
  now: Date,
): Promise<BillView> {
  await db.transaction().execute(async (trx) => {
    const bill = await trx
      .selectFrom('bills')
      .select([
        'account_id',
        'amount_minor',
        'currency',
        'price_minor',
        'price_currency',
        'due_day',
        'schedule',
        'active',
        'carry_from',
      ])
      .where('user_id', '=', userId)
      .where('id', '=', id)
      .executeTakeFirst();
    if (bill === undefined) throw notFound();
    // Carrying over starts again today when a bill is resumed, so the due
    // dates missed while it was paused stay gone. A new schedule leaves it:
    // what is open stays open.
    const today = await userToday(trx, userId, now);
    const carryFrom =
      patch.active === true && bill.active === 0 ? today : undefined;
    const due = await changedDue(trx, userId, id, bill, patch, {
      today,
      carryFrom:
        carryFrom ??
        (bill.carry_from === null ? null : localDate(bill.carry_from)),
    });
    // The amount, the price and the account must agree on the currencies,
    // whichever of them changes.
    if (
      patch.amount !== undefined ||
      patch.accountId !== undefined ||
      patch.price !== undefined
    ) {
      await checkAccount(
        trx,
        userId,
        patch.accountId ?? bill.account_id,
        patch.amount ?? money(bill.amount_minor, bill.currency),
        patch.price === undefined ? priceOf(bill) : patch.price,
      );
    }
    if (patch.categoryId !== undefined && patch.categoryId !== null) {
      await checkCategory(trx, userId, patch.categoryId);
    }
    await trx
      .updateTable('bills')
      .set({
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(patch.amount === undefined
          ? {}
          : {
              amount_minor: patch.amount.amountMinor,
              currency: patch.amount.currency,
            }),
        ...(patch.price === undefined
          ? {}
          : {
              price_minor: patch.price?.amountMinor ?? null,
              price_currency: patch.price?.currency ?? null,
            }),
        ...due,
        ...(patch.accountId === undefined
          ? {}
          : { account_id: patch.accountId }),
        ...(patch.categoryId === undefined
          ? {}
          : { category_id: patch.categoryId }),
        ...(patch.active === undefined ? {} : { active: patch.active ? 1 : 0 }),
        ...(carryFrom === undefined ? {} : { carry_from: carryFrom }),
        updated_at: now.toISOString(),
      })
      .where('user_id', '=', userId)
      .where('id', '=', id)
      .execute();
  });
  return getBill(db, userId, id, now);
}

// The due dates of the bill's payments and skips.
async function settledDues(
  db: Db,
  userId: string,
  id: string,
): Promise<LocalDate[]> {
  const rows = await db
    .selectFrom('bill_payments')
    .select('due_on')
    .where('user_id', '=', userId)
    .where('bill_id', '=', id)
    .where((eb) => eb.not(unlinkedByUndo))
    .union(
      db
        .selectFrom('bill_skips')
        .select('due_on')
        .where('user_id', '=', userId)
        .where('bill_id', '=', id),
    )
    .execute();
  return rows.map((row) => localDate(row.due_on));
}

// The schedule after a change of due day or schedule; `schedule` itself when
// the patch changes neither.
function patched(
  schedule: BillSchedule,
  patch: UpdateBill,
  today: LocalDate,
  settled: readonly LocalDate[],
): BillSchedule {
  if (patch.schedule !== undefined) {
    const rhythm = rhythmOf(patch.schedule);
    const change = { rhythm, first: patch.schedule.first };
    return changeSchedule(schedule, change, today, settled);
  }
  if (patch.dueDay === undefined) return schedule;
  const current = currentRhythm(schedule);
  if (current.unit === 'week') {
    throw new RequestProblem(
      400,
      'not_monthly',
      `The bill is due ${scheduleWords(current)}, not on a day of the month. Change its schedule instead.`,
    );
  }
  const rhythm = { ...current, day: patch.dueDay };
  return changeSchedule(schedule, { rhythm }, today, settled);
}

async function changedDue(
  db: Db,
  userId: string,
  id: string,
  bill: { due_day: number; schedule: string | null },
  patch: UpdateBill,
  days: { today: LocalDate; carryFrom: LocalDate | null },
): Promise<{ due_day?: number; schedule?: string | null }> {
  const before = scheduleOf(bill);
  const settled = await settledDues(db, userId, id);
  const after = patched(before, patch, days.today, settled);
  if (after === before) return {};
  const opened = await openCycleStart(db, userId, days.today);
  const { carryFrom } = days;
  const since = carryFrom !== null && carryFrom < opened ? carryFrom : opened;
  return columnsOf(after, since, settled);
}

/** The next due date a schedule would give, before it is saved. */
export async function previewBillSchedule(
  db: Db,
  userId: string,
  input: BillSchedulePreviewBody,
  now: Date,
): Promise<{ nextDueOn: LocalDate | null }> {
  const today = await userToday(db, userId, now);
  const { billId: id, schedule } = input;
  if (id === undefined) {
    const next = startSchedule(rhythmOf(schedule), schedule.first);
    return { nextDueOn: nextOpenDue(next, today, new Set()) };
  }
  const bill = await db
    .selectFrom('bills')
    .select(['due_day', 'schedule'])
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (bill === undefined) throw notFound();
  const settled = await settledDues(db, userId, id);
  const next = patched(scheduleOf(bill), { schedule }, today, settled);
  return { nextDueOn: nextOpenDue(next, today, new Set(settled)) };
}

/** Deletes a bill and its payments; the ledger keeps every entry. */
export async function deleteBill(
  db: Db,
  userId: string,
  id: string,
): Promise<void> {
  const result = await db
    .deleteFrom('bills')
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (result.numDeletedRows === 0n) throw notFound();
}

export type PayBill = Readonly<{
  dueOn: LocalDate;
  paidOn?: LocalDate | undefined;
  transactionId?: string | undefined;
  /** The linked entry was recorded with the mark (import). */
  recorded?: boolean | undefined;
  /** Records an expense for this amount from the bill's account. */
  paid?: Money | undefined;
  price?: Money | undefined;
  categoryId?: string | undefined;
}>;

function checkDueDate(
  dueOn: LocalDate,
  bill: { due_day: number; schedule: string | null },
): void {
  const schedule = scheduleOf(bill);
  if (isDueDate(schedule, dueOn)) return;
  throw new RequestProblem(
    400,
    'not_a_due_date',
    `The bill is not due on ${dueOn}; it is due ${scheduleWords(currentRhythm(schedule))}.`,
  );
}

/** Marks a due date paid inside the caller's database transaction. */
export async function insertBillPayment(
  db: Db,
  userId: string,
  id: string,
  input: PayBill,
  now: Date,
): Promise<void> {
  const bill = await db
    .selectFrom('bills')
    .select([
      'name',
      'due_day',
      'schedule',
      'account_id',
      'currency',
      'price_minor',
      'price_currency',
      'category_id',
    ])
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (bill === undefined) throw notFound();
  checkDueDate(input.dueOn, bill);
  const skipped = await db
    .selectFrom('bill_skips')
    .select('id')
    .where('user_id', '=', userId)
    .where('bill_id', '=', id)
    .where('due_on', '=', input.dueOn)
    .executeTakeFirst();
  if (skipped !== undefined) {
    throw new RequestProblem(
      409,
      'bill_skipped',
      `The bill due on ${input.dueOn} is skipped. Take the skip back, then mark it paid.`,
    );
  }
  if (input.transactionId !== undefined) {
    const entry = await db
      .selectFrom('transactions')
      .select('id')
      .where('user_id', '=', userId)
      .where('id', '=', input.transactionId)
      .executeTakeFirst();
    if (entry === undefined) {
      throw new RequestProblem(
        404,
        'transaction_not_found',
        'There is no such entry.',
      );
    }
  }
  const paidOn = input.paidOn ?? (await userToday(db, userId, now));
  await dropLapsedPayment(db, userId, id, input.dueOn);
  const recorded =
    input.paid === undefined
      ? null
      : await recordPayment(
          db,
          userId,
          bill,
          { ...input, paid: input.paid, paidOn },
          now,
        );
  try {
    await db
      .insertInto('bill_payments')
      .values({
        id: newId(),
        user_id: userId,
        bill_id: id,
        due_on: input.dueOn,
        paid_on: paidOn,
        transaction_id: recorded ?? input.transactionId ?? null,
        recorded: recorded !== null || input.recorded === true ? 1 : 0,
        created_at: now.toISOString(),
      })
      .execute();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new RequestProblem(
      409,
      'bill_already_paid',
      `The bill due on ${input.dueOn} is already marked paid.`,
    );
  }
}

// The expense a payment records: what it took from the bill's account, the
// price it paid in the bill's price currency, under the bill's category.
async function recordPayment(
  db: Db,
  userId: string,
  bill: {
    name: string;
    account_id: string;
    currency: string;
    price_minor: number | null;
    price_currency: string | null;
    category_id: string | null;
  },
  input: PayBill & { paid: Money; paidOn: LocalDate },
  now: Date,
): Promise<string> {
  if (input.paid.currency !== bill.currency) {
    throw new RequestProblem(
      400,
      'currency_mismatch',
      `The amount paid must be in the account's currency, ${bill.currency}.`,
    );
  }
  const categoryId = input.categoryId ?? bill.category_id;
  if (categoryId === null) {
    throw new RequestProblem(
      400,
      'category_required',
      'Choose the category to record the payment under.',
    );
  }
  const price = input.price ?? priceOf(bill) ?? undefined;
  return recordTransaction(
    db,
    userId,
    {
      kind: 'expense',
      accountId: bill.account_id,
      amount: input.paid,
      categoryId,
      ...(price === undefined ? {} : { foreignAmount: price }),
      occurredOn: input.paidOn,
      note: bill.name,
    },
    'api',
    now,
  );
}

/**
 * Marks one due date paid, which releases its reserve from `paidOn`. The
 * payment either records its entry (`paid`) or links one already in the
 * ledger, which then dates it unless `paidOn` is given.
 */
export async function payBill(
  db: Kysely<DB>,
  userId: string,
  id: string,
  input: PayBill,
  now: Date,
): Promise<BillView> {
  await db.transaction().execute(async (trx) => {
    const linked =
      input.transactionId === undefined
        ? undefined
        : await linkable(trx, userId, id, input.transactionId);
    await insertBillPayment(
      trx,
      userId,
      id,
      { ...input, paidOn: input.paidOn ?? linked },
      now,
    );
  });
  return getBill(db, userId, id, now);
}

// An entry a payment can link: one in effect that took money out of the
// bill's account and pays no other due date. Returns the entry's date.
async function linkable(
  db: Db,
  userId: string,
  billId: string,
  transactionId: string,
): Promise<LocalDate> {
  const bill = await db
    .selectFrom('bills')
    .select('account_id')
    .where('user_id', '=', userId)
    .where('id', '=', billId)
    .executeTakeFirst();
  if (bill === undefined) throw notFound();
  const entry = await db
    .selectFrom('transactions')
    .select(['occurred_on', 'reverses_id'])
    .where('user_id', '=', userId)
    .where('id', '=', transactionId)
    .executeTakeFirst();
  if (entry === undefined) {
    throw new RequestProblem(
      404,
      'transaction_not_found',
      'There is no such entry.',
    );
  }
  const undone = await db
    .selectFrom('transactions')
    .select('id')
    .where('user_id', '=', userId)
    .where('reverses_id', '=', transactionId)
    .executeTakeFirst();
  if (entry.reverses_id !== null || undone !== undefined) {
    throw new RequestProblem(
      409,
      'transaction_undone',
      'That entry was undone, or undoes another; link the entry that paid the bill.',
    );
  }
  const adjustments: ReadonlySet<string> = await loadAdjustments(db, userId);
  if (adjustments.has(transactionId)) {
    throw new RequestProblem(
      400,
      'not_a_bill_payment',
      'That entry is a balance adjustment. Give it a category first.',
    );
  }
  const outflow = await db
    .selectFrom('postings')
    .select('id')
    .where('user_id', '=', userId)
    .where('transaction_id', '=', transactionId)
    .where('account_id', '=', bill.account_id)
    .where('amount_minor', '<', 0)
    .executeTakeFirst();
  if (outflow === undefined) {
    throw new RequestProblem(
      400,
      'not_a_bill_payment',
      "That entry took nothing from the bill's account.",
    );
  }
  const taken = await db
    .selectFrom('bill_payments')
    .select('id')
    .where('user_id', '=', userId)
    .where('transaction_id', '=', transactionId)
    .executeTakeFirst();
  if (taken !== undefined) {
    throw new RequestProblem(
      409,
      'transaction_already_linked',
      'That entry already pays a bill.',
    );
  }
  return localDate(entry.occurred_on);
}

/**
 * Undoes a payment: the due date is reserved again. An entry recorded with
 * the mark is undone too; a linked one stays, as does a recorded one with
 * `keepEntry`. An entry that stays is not suggested for that due date again.
 */
export async function unpayBill(
  db: Kysely<DB>,
  userId: string,
  id: string,
  dueOn: LocalDate,
  now: Date,
  keepEntry = false,
): Promise<BillView> {
  await db.transaction().execute(async (trx) => {
    const payment = await trx
      .selectFrom('bill_payments')
      .select(['id', 'transaction_id', 'recorded'])
      .where('user_id', '=', userId)
      .where('bill_id', '=', id)
      .where('due_on', '=', dueOn)
      .where((eb) => eb.not(unlinkedByUndo))
      .executeTakeFirst();
    if (payment === undefined) {
      await getBill(trx, userId, id, now);
      throw new RequestProblem(
        404,
        'payment_not_found',
        `The bill due on ${dueOn} is not marked paid.`,
      );
    }
    await trx
      .deleteFrom('bill_payments')
      .where('user_id', '=', userId)
      .where('id', '=', payment.id)
      .execute();
    if (payment.transaction_id === null) return;
    if (payment.recorded === 0 || keepEntry) {
      await insertBillDismissal(
        trx,
        userId,
        id,
        { dueOn, transactionId: payment.transaction_id },
        now,
      );
    } else {
      await insertReversal(trx, userId, payment.transaction_id, undefined, now);
    }
  });
  return getBill(db, userId, id, now);
}

/**
 * Marks a due date as one that will not be paid, inside the caller's database
 * transaction: it is no longer reserved or due from `skippedOn` (today when
 * omitted). It is not a payment.
 */
export async function insertBillSkip(
  db: Db,
  userId: string,
  id: string,
  input: Readonly<{ dueOn: LocalDate; skippedOn?: LocalDate | undefined }>,
  now: Date,
): Promise<void> {
  const bill = await db
    .selectFrom('bills')
    .select(['due_day', 'schedule'])
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (bill === undefined) throw notFound();
  checkDueDate(input.dueOn, bill);
  await dropLapsedPayment(db, userId, id, input.dueOn);
  const paid = await db
    .selectFrom('bill_payments')
    .select('id')
    .where('user_id', '=', userId)
    .where('bill_id', '=', id)
    .where('due_on', '=', input.dueOn)
    .executeTakeFirst();
  if (paid !== undefined) {
    throw new RequestProblem(
      409,
      'bill_already_paid',
      `The bill due on ${input.dueOn} is already marked paid. Undo the payment to skip it.`,
    );
  }
  try {
    await db
      .insertInto('bill_skips')
      .values({
        id: newId(),
        user_id: userId,
        bill_id: id,
        due_on: input.dueOn,
        skipped_on: input.skippedOn ?? (await userToday(db, userId, now)),
        created_at: now.toISOString(),
      })
      .execute();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new RequestProblem(
      409,
      'bill_already_skipped',
      `The bill due on ${input.dueOn} is already skipped.`,
    );
  }
}

export async function skipBill(
  db: Kysely<DB>,
  userId: string,
  id: string,
  dueOn: LocalDate,
  now: Date,
): Promise<BillView> {
  await db
    .transaction()
    .execute((trx) => insertBillSkip(trx, userId, id, { dueOn }, now));
  return getBill(db, userId, id, now);
}

/** Takes a skip back: the due date is reserved again. */
export async function unskipBill(
  db: Kysely<DB>,
  userId: string,
  id: string,
  dueOn: LocalDate,
  now: Date,
): Promise<BillView> {
  const result = await db
    .deleteFrom('bill_skips')
    .where('user_id', '=', userId)
    .where('bill_id', '=', id)
    .where('due_on', '=', dueOn)
    .executeTakeFirst();
  if (result.numDeletedRows === 0n) {
    await getBill(db, userId, id, now);
    throw new RequestProblem(
      404,
      'skip_not_found',
      `The bill due on ${dueOn} is not skipped.`,
    );
  }
  return getBill(db, userId, id, now);
}
