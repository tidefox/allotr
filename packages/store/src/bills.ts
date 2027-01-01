import {
  billAmount,
  billDue,
  billPaid,
  billSchedule,
  changeSchedule,
  currentRhythm,
  cyclesOf,
  isDueDate,
  nextOpenDue,
  plainMonthlyDay,
  startSchedule,
  type Bill,
  type BillDueState,
  type Rhythm,
} from '@allotr/core';
import {
  addDays,
  localDate,
  formatMoney,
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
import {
  dropLapsedPayment,
  dueState,
  noteDue,
  noteIfReached,
  unlinkedByUndo,
} from './bill-links.ts';
import {
  loadBillRows,
  toBill,
  type BillRow,
  type LoadedBill,
} from './bill-rows.ts';
import { insertBillDismissal } from './bill-matches.ts';
import { newId } from './ids.ts';
import { storedSchedule } from './bill-schedule.ts';
import { scheduleWords } from './schedule-words.ts';
import { readLedgerSettings } from './ledger-settings.ts';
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

function toView(loaded: LoadedBill, today: LocalDate): BillView {
  const { bill, payments, skips } = loaded;
  // The due date after the latest payment reserves what the bill reserves
  // from now on.
  const latest = payments.at(-1)?.due_on;
  const schedule = scheduleOf(bill);
  const rhythm = scheduleView(schedule);
  // A part-paid due date is still the next one to pay.
  const core = toBill(loaded);
  const settled = new Set([
    ...payments
      .map((p) => localDate(p.due_on))
      .filter((dueOn) => billDue(core, dueOn).settled),
    ...skips.map((s) => localDate(s.due_on)),
  ]);
  const nextDueOn = nextOpenDue(schedule, today, settled);
  // What the next due date sets aside: what is left of it when part-paid,
  // else what the one after the latest payment would.
  const next =
    nextDueOn === null ? undefined : billDue(core, localDate(nextDueOn));
  return {
    id: bill.id,
    name: bill.name,
    amount: money(bill.amount_minor, bill.currency),
    price: priceOf(bill),
    reserve:
      next !== undefined && next.payments.length > 0
        ? money(
            next.amount.amountMinor -
              billPaid(core, localDate(nextDueOn ?? '')).amountMinor,
            bill.currency,
          )
        : billAmount(core, addDays(localDate(latest ?? '0001-01-01'), 1)),
    accountId: bill.account_id,
    categoryId: bill.category_id,
    dueDay: rhythm.day,
    schedule: rhythm,
    nextDueOn,
    active: bill.active === 1,
    payments: payments.map((payment) => ({
      dueOn: localDate(payment.due_on),
      paidOn: localDate(payment.paid_on),
      transactionId: payment.transaction_id,
      recorded: payment.recorded === 1,
      ...(payment.amount_minor === null || payment.currency === null
        ? {}
        : { amount: money(payment.amount_minor, payment.currency) }),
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
  return (await loadBillRows(db, userId, {})).map((row) => toView(row, today));
}

export async function getBill(
  db: Db,
  userId: string,
  id: string,
  now: Date,
): Promise<BillView> {
  const [found] = await loadBillRows(db, userId, { id });
  if (found === undefined) throw notFound();
  return toView(found, await userToday(db, userId, now));
}

/** Active bills with their payments, as the projections read them. */
export async function loadBills(db: Db, userId: string): Promise<Bill[]> {
  return (await loadBillRows(db, userId, { activeOnly: true })).map(toBill);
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
    const open = await partPaidDues(trx, userId, id);
    if (
      patch.amount !== undefined &&
      patch.amount.currency !== bill.currency &&
      open.length > 0
    ) {
      throw new RequestProblem(
        409,
        'bill_part_paid',
        `The bill due on ${open.join(', ')} is part-paid. Settle it or undo its parts, then change the currency.`,
      );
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
    // A lower amount may be one the parts have reached already.
    for (const dueOn of open) await noteIfReached(trx, userId, id, dueOn);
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

// The due dates that parts have paid toward without settling them.
async function partPaidDues(
  db: Db,
  userId: string,
  id: string,
): Promise<LocalDate[]> {
  const [found] = await loadBillRows(db, userId, { id });
  if (found === undefined) return [];
  const bill = toBill(found);
  return [...new Set(bill.payments.map((p) => p.dueOn))].filter(
    (dueOn) => !billDue(bill, dueOn).settled,
  );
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
  const open = new Set(await partPaidDues(db, userId, id));
  return {
    nextDueOn: nextOpenDue(
      next,
      today,
      new Set(settled.filter((due) => !open.has(due))),
    ),
  };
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
  /** This pays only a part: the due date stays open for the rest. */
  part?: boolean | undefined;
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

async function paymentBill(db: Db, userId: string, id: string) {
  const bill = await db
    .selectFrom('bills')
    .select([
      'id',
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
  return bill;
}

type PaymentBill = Awaited<ReturnType<typeof paymentBill>>;

async function checkNotSkipped(
  db: Db,
  userId: string,
  id: string,
  dueOn: LocalDate,
): Promise<void> {
  const skipped = await db
    .selectFrom('bill_skips')
    .select('id')
    .where('user_id', '=', userId)
    .where('bill_id', '=', id)
    .where('due_on', '=', dueOn)
    .executeTakeFirst();
  if (skipped !== undefined) {
    throw new RequestProblem(
      409,
      'bill_skipped',
      `The bill due on ${dueOn} is skipped. Take the skip back, then mark it paid.`,
    );
  }
}

function alreadyPaid(dueOn: LocalDate): RequestProblem {
  return new RequestProblem(
    409,
    'bill_already_paid',
    `The bill due on ${dueOn} is already marked paid.`,
  );
}

// A due date that can take a payment: one of the bill's, not skipped or
// settled. Returns where it stands.
async function payableDue(
  db: Db,
  userId: string,
  bill: PaymentBill,
  dueOn: LocalDate,
) {
  checkDueDate(dueOn, bill);
  await checkNotSkipped(db, userId, bill.id, dueOn);
  const state = await dueState(db, userId, bill.id, dueOn);
  if (state === undefined) throw notFound();
  if (state.settled) throw alreadyPaid(dueOn);
  return state;
}

type NewMark = Readonly<{
  billId: string;
  dueOn: LocalDate;
  paidOn: LocalDate;
  transactionId: string | null;
  recorded: boolean;
  /** Null marks the due date paid by the whole entry. */
  amount: Money | null;
  dueMinor?: number | null;
}>;

async function insertMark(
  db: Db,
  userId: string,
  mark: NewMark,
  now: Date,
): Promise<void> {
  try {
    await db
      .insertInto('bill_payments')
      .values({
        id: newId(),
        user_id: userId,
        bill_id: mark.billId,
        due_on: mark.dueOn,
        paid_on: mark.paidOn,
        transaction_id: mark.transactionId,
        recorded: mark.recorded ? 1 : 0,
        amount_minor: mark.amount?.amountMinor ?? null,
        currency: mark.amount?.currency ?? null,
        due_minor: mark.dueMinor ?? null,
        created_at: now.toISOString(),
      })
      .execute();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw alreadyPaid(mark.dueOn);
  }
}

// A stated share of an entry paid toward a due date. It settles the due date
// with what was paid so far, unless it is a part; a part settles it once the
// parts reach what it amounts to.
async function insertShare(
  db: Db,
  userId: string,
  state: BillDueState,
  mark: NewMark & { amount: Money },
  part: boolean,
  now: Date,
): Promise<void> {
  const before = state.payments.reduce(
    (sum, p) => sum + (p.paid?.amountMinor ?? 0),
    0,
  );
  const total = before + mark.amount.amountMinor;
  const settles = !part || total >= state.target.amountMinor;
  // What was undone no longer comes back once the due date is paid.
  if (settles) {
    await dropLapsedPayment(db, userId, mark.billId, mark.dueOn);
  }
  await insertMark(db, userId, mark, now);
  if (!part) await noteDue(db, userId, mark.billId, mark.dueOn, total);
  else if (settles) {
    await noteDue(
      db,
      userId,
      mark.billId,
      mark.dueOn,
      state.target.amountMinor,
    );
  }
}

// What an entry took from an account, in minor units.
async function tookFrom(
  db: Db,
  userId: string,
  transactionId: string,
  accountId: string,
): Promise<number> {
  const rows = await db
    .selectFrom('postings')
    .select('amount_minor')
    .where('user_id', '=', userId)
    .where('transaction_id', '=', transactionId)
    .where('account_id', '=', accountId)
    .where('amount_minor', '<', 0)
    .execute();
  return rows.reduce((sum, row) => sum - row.amount_minor, 0);
}

/** Marks a due date paid inside the caller's database transaction. */
export async function insertBillPayment(
  db: Db,
  userId: string,
  id: string,
  input: PayBill,
  now: Date,
): Promise<void> {
  const bill = await paymentBill(db, userId, id);
  const state = await payableDue(db, userId, bill, input.dueOn);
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
  // The whole entry settles a due date nothing was paid toward yet.
  const whole = input.part !== true && state.payments.length === 0;
  // A share states what was paid, which only an amount or an entry says.
  if (!whole && input.paid === undefined && input.transactionId === undefined) {
    throw new RequestProblem(
      400,
      'not_a_bill_payment',
      'Give the amount paid, or link the entry that paid it.',
    );
  }
  const recorded =
    input.paid === undefined
      ? null
      : await recordPayment(
          db,
          userId,
          bill,
          {
            ...input,
            paid: input.paid,
            paidOn,
            // The bill's price is that of a whole payment, not of a part.
            price: input.price ?? (whole ? priceOf(bill) : null) ?? undefined,
          },
          now,
        );
  const transactionId = recorded ?? input.transactionId ?? null;
  const mark = {
    billId: id,
    dueOn: input.dueOn,
    paidOn,
    transactionId,
    recorded: recorded !== null || input.recorded === true,
  };
  if (whole) {
    await dropLapsedPayment(db, userId, id, input.dueOn);
    await insertMark(db, userId, { ...mark, amount: null }, now);
    return;
  }
  const amountMinor =
    input.paid?.amountMinor ??
    (transactionId === null
      ? 0
      : await tookFrom(db, userId, transactionId, bill.account_id));
  if (amountMinor === 0) {
    throw new RequestProblem(
      400,
      'not_a_bill_payment',
      "That entry took nothing from the bill's account.",
    );
  }
  await insertShare(
    db,
    userId,
    state,
    { ...mark, amount: money(amountMinor, bill.currency) },
    input.part === true,
    now,
  );
}

/**
 * Restores a mark as a bundle has it: a whole one, or a share of its entry
 * with what the parts reached. Only the due date, a skip and the sum of an
 * entry's shares are checked, so that what a ledger held comes back as it was.
 */
export async function insertImportedPayment(
  db: Db,
  userId: string,
  id: string,
  input: Readonly<{
    dueOn: LocalDate;
    paidOn: LocalDate;
    transactionId?: string | undefined;
    recorded?: boolean | undefined;
    amount?: Money | undefined;
    due?: Money | undefined;
  }>,
  now: Date,
): Promise<void> {
  const bill = await paymentBill(db, userId, id);
  checkDueDate(input.dueOn, bill);
  await checkNotSkipped(db, userId, id, input.dueOn);
  const { amount, due, transactionId = null } = input;
  for (const value of [amount, due]) {
    if (value !== undefined && value.currency !== bill.currency) {
      throw new RequestProblem(
        400,
        'currency_mismatch',
        `The amount paid must be in the account's currency, ${bill.currency}.`,
      );
    }
  }
  if (amount !== undefined && transactionId !== null) {
    const shares = await db
      .selectFrom('bill_payments')
      .select('amount_minor')
      .where('user_id', '=', userId)
      .where('transaction_id', '=', transactionId)
      .execute();
    const total = shares.reduce(
      (sum, row) => sum + (row.amount_minor ?? 0),
      amount.amountMinor,
    );
    const took = await tookFrom(db, userId, transactionId, bill.account_id);
    if (total > took) {
      throw new RequestProblem(
        400,
        'amounts_do_not_match',
        "The amounts paid from this entry add up to more than it took from the bill's account. Lower them.",
      );
    }
  }
  await insertMark(
    db,
    userId,
    {
      billId: id,
      dueOn: input.dueOn,
      paidOn: input.paidOn,
      transactionId,
      recorded: input.recorded === true,
      amount: amount ?? null,
      dueMinor: due?.amountMinor ?? null,
    },
    now,
  );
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
  const { price } = input;
  return recordTransaction(
    db,
    userId,
    {
      kind: 'expense',
      accountId: bill.account_id,
      amount: input.paid,
      categoryId,
      ...(price === undefined ? {} : { foreignAmount: price }),
      // Its reserve already left the daily number.
      spread: false,
      occurredOn: input.paidOn,
      note: bill.name,
    },
    'api',
    now,
  );
}

/**
 * Marks one due date paid, or part of it, which releases that much of its
 * reserve from `paidOn`. The payment either records its entry (`paid`) or
 * links one already in the ledger, which then dates it unless `paidOn` is
 * given.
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

export type PayBillsLine = Readonly<{
  billId: string;
  dueOn: LocalDate;
  amount: Money;
  part?: boolean | undefined;
}>;

export type PayBills = Readonly<{
  lines: readonly PayBillsLine[];
  paidOn?: LocalDate | undefined;
  /** Links this entry instead of recording one. */
  transactionId?: string | undefined;
}>;

// The expense that pays several bills at once: one entry from their account,
// with a category line per bill category.
async function recordCombined(
  db: Db,
  userId: string,
  lines: readonly (PayBillsLine & { bill: PaymentBill })[],
  total: Money,
  paidOn: LocalDate,
  now: Date,
): Promise<string> {
  const byCategory = new Map<string, number>();
  for (const { bill, amount } of lines) {
    if (bill.category_id === null) {
      throw new RequestProblem(
        400,
        'category_required',
        `Give ${bill.name} a category to record the payment under.`,
      );
    }
    byCategory.set(
      bill.category_id,
      (byCategory.get(bill.category_id) ?? 0) + amount.amountMinor,
    );
  }
  const split = [...byCategory].map(([categoryId, minor]) => ({
    categoryId,
    amount: money(minor, total.currency),
  }));
  const [only] = split;
  const names = [...new Set(lines.map((line) => line.bill.name))].join(', ');
  return recordTransaction(
    db,
    userId,
    {
      kind: 'expense',
      accountId: lines[0]?.bill.account_id ?? '',
      amount: total,
      ...(split.length === 1 && only !== undefined
        ? { categoryId: only.categoryId }
        : { lines: split }),
      spread: false,
      occurredOn: paidOn,
      note: names.slice(0, 500),
    },
    'api',
    now,
  );
}

/**
 * One entry that pays several due dates, of one bill or several: recorded
 * with the marks, or one already in the ledger. The amounts add up to what
 * it took from the account, so it is bill payment and nothing else.
 */
export async function payBills(
  db: Kysely<DB>,
  userId: string,
  input: PayBills,
  now: Date,
): Promise<{ bills: BillView[]; transactionId: string }> {
  const paid = await db.transaction().execute(async (trx) => {
    const lines: (PayBillsLine & {
      bill: PaymentBill;
      state: BillDueState;
    })[] = [];
    const seen = new Set<string>();
    for (const line of input.lines) {
      const bill = await paymentBill(trx, userId, line.billId);
      const key = `${line.billId}|${line.dueOn}`;
      if (seen.has(key)) {
        throw new RequestProblem(
          400,
          'invalid_request',
          `${bill.name}, due ${line.dueOn}, is listed twice. Add its amounts into one line.`,
        );
      }
      seen.add(key);
      const state = await payableDue(trx, userId, bill, line.dueOn);
      if (line.amount.currency !== bill.currency) {
        throw new RequestProblem(
          400,
          'currency_mismatch',
          `The amount for ${bill.name} must be in its account's currency, ${bill.currency}.`,
        );
      }
      lines.push({ ...line, bill, state });
    }
    const [first] = lines;
    if (first === undefined) {
      throw new RequestProblem(
        400,
        'invalid_request',
        'Name at least one due date to pay.',
      );
    }
    if (lines.some((l) => l.bill.account_id !== first.bill.account_id)) {
      throw new RequestProblem(
        400,
        'bills_different_accounts',
        'These bills are paid from different accounts. Pay those of one account together and the others on their own.',
      );
    }
    const total = money(
      lines.reduce((sum, line) => sum + line.amount.amountMinor, 0),
      first.bill.currency,
    );
    let paidOn = input.paidOn;
    if (input.transactionId !== undefined) {
      for (const line of lines) {
        const on = await linkable(
          trx,
          userId,
          line.billId,
          input.transactionId,
        );
        paidOn ??= on;
      }
      const took = await tookFrom(
        trx,
        userId,
        input.transactionId,
        first.bill.account_id,
      );
      if (took !== total.amountMinor) {
        const { locale } = await readLedgerSettings(trx, userId);
        throw new RequestProblem(
          400,
          'amounts_do_not_match',
          `The amounts add up to ${formatMoney(total, locale)}, but the entry took ${formatMoney(money(took, total.currency), locale)}. Change them so that they add up to what it took.`,
        );
      }
    }
    const on = paidOn ?? (await userToday(trx, userId, now));
    const entry =
      input.transactionId ??
      (await recordCombined(trx, userId, lines, total, on, now));
    for (const line of lines) {
      await insertShare(
        trx,
        userId,
        line.state,
        {
          billId: line.billId,
          dueOn: line.dueOn,
          paidOn: on,
          transactionId: entry,
          recorded: input.transactionId === undefined,
          amount: line.amount,
        },
        line.part === true,
        now,
      );
    }
    return entry;
  });
  const ids = [...new Set(input.lines.map((line) => line.billId))];
  const bills: BillView[] = [];
  for (const id of ids) bills.push(await getBill(db, userId, id, now));
  return { bills, transactionId: paid };
}

/**
 * Settles a part-paid due date as it stands: what was paid is what it took,
 * and nothing more of it is reserved.
 */
export async function settleBill(
  db: Kysely<DB>,
  userId: string,
  id: string,
  dueOn: LocalDate,
  now: Date,
): Promise<BillView> {
  await db.transaction().execute(async (trx) => {
    await paymentBill(trx, userId, id);
    const state = await dueState(trx, userId, id, dueOn);
    if (state === undefined) throw notFound();
    if (state.settled) throw alreadyPaid(dueOn);
    const paid = state.payments.reduce(
      (sum, p) => sum + (p.paid?.amountMinor ?? 0),
      0,
    );
    if (paid === 0) {
      throw new RequestProblem(
        409,
        'bill_not_part_paid',
        `Nothing has been paid toward the bill due on ${dueOn}. Pay it, or skip it.`,
      );
    }
    await dropLapsedPayment(trx, userId, id, dueOn);
    await noteDue(trx, userId, id, dueOn, paid);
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
 * Undoes what paid a due date: it is reserved again. `transactionId` undoes
 * one part only. An entry that paid several due dates is bill payment as a
 * whole, so all of them open with it. An entry recorded with the marks is
 * undone too; a linked one stays, as does a recorded one with `keepEntry`.
 * An entry that stays is not suggested for those due dates again.
 */
export async function unpayBill(
  db: Kysely<DB>,
  userId: string,
  id: string,
  dueOn: LocalDate,
  now: Date,
  keepEntry = false,
  transactionId?: string,
): Promise<BillView> {
  await db.transaction().execute(async (trx) => {
    let query = trx
      .selectFrom('bill_payments')
      .select(['id', 'transaction_id', 'recorded'])
      .where('user_id', '=', userId)
      .where('bill_id', '=', id)
      .where('due_on', '=', dueOn)
      .where((eb) => eb.not(unlinkedByUndo));
    if (transactionId !== undefined) {
      query = query.where('transaction_id', '=', transactionId);
    }
    const payments = await query.execute();
    if (payments.length === 0) {
      await getBill(trx, userId, id, now);
      throw new RequestProblem(
        404,
        'payment_not_found',
        `The bill due on ${dueOn} is not marked paid.`,
      );
    }
    for (const payment of payments) {
      const entry = payment.transaction_id;
      if (entry === null) {
        await trx
          .deleteFrom('bill_payments')
          .where('user_id', '=', userId)
          .where('id', '=', payment.id)
          .execute();
        continue;
      }
      const marks = await trx
        .selectFrom('bill_payments')
        .select(['bill_id', 'due_on'])
        .where('user_id', '=', userId)
        .where('transaction_id', '=', entry)
        .execute();
      await trx
        .deleteFrom('bill_payments')
        .where('user_id', '=', userId)
        .where('transaction_id', '=', entry)
        .execute();
      if (payment.recorded === 0 || keepEntry) {
        for (const mark of marks) {
          await insertBillDismissal(
            trx,
            userId,
            mark.bill_id,
            { dueOn: localDate(mark.due_on), transactionId: entry },
            now,
          );
        }
      } else {
        await insertReversal(trx, userId, entry, undefined, now);
      }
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
  const state = await dueState(db, userId, id, input.dueOn);
  if (state !== undefined && state.payments.length > 0) {
    throw state.settled
      ? new RequestProblem(
          409,
          'bill_already_paid',
          `The bill due on ${input.dueOn} is already marked paid. Undo the payment to skip it.`,
        )
      : new RequestProblem(
          409,
          'bill_part_paid',
          `The bill due on ${input.dueOn} is part-paid. To leave the rest unpaid, settle it as it stands.`,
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
