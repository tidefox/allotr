import {
  accountId,
  autoPostDates,
  billSchedule as scheduleOrMonthly,
  categoryId,
  changeSchedule,
  currentRhythm,
  deterministicId,
  matchRecurring,
  nextOpenDue,
  openRecurringDates,
  payeeId,
  recordedEntries,
  startSchedule,
  isDueDate,
  MATCH_DAYS_EARLY,
  type ExpectedDate,
  type RecordedEntry,
  type Rhythm,
} from '@allotr/core';
import {
  addDays,
  billScheduleSchema,
  localDate,
  money,
  type BillSchedule,
  type BillScheduleInput,
  type CreateRecurringBody,
  type CreateTransactionBody,
  type LocalDate,
  type LogRecurringBody,
  type Money,
  type RecurringKindView,
  type RecurringMode,
  type RecurringPreviewBody,
  type RecurringView,
  type UpdateRecurringBody,
} from '@allotr/shared';
import type { Kysely } from 'kysely';
import type { DB } from './schema.ts';
import { RequestProblem } from './domain-errors.ts';
import { newId } from './ids.ts';
import { entryPayee, findOrCreatePayee, payeeBook } from './payees.ts';
import { lapsedByUndo } from './recurring-links.ts';
import { ledgerIdOf, userToday, type Db } from './store.ts';
import { loadView } from './today.ts';
import {
  byIdempotencyKey,
  checkTags,
  recordTransaction,
  resolveCategory,
} from './transactions.ts';

// Repeating income and transfers (docs/domain.md "Recurring entries", ADR
// 0048). A template and its due dates: nothing here is money, and only
// logging a date, by the user or by `postRecurring`, records an entry.

export type Outcome = 'logged' | 'skipped' | 'open';

/** A template as it is stored, before it has an id. */
export type NewRecurring = Readonly<{
  kind: RecurringKindView;
  mode: RecurringMode;
  accountId: string;
  toAccountId: string | null;
  amount: Money;
  received: Money | null;
  categoryId: string | null;
  note: string | null;
  payee: string | null;
  tagIds: readonly string[];
  schedule: BillSchedule;
  since: LocalDate;
  autoFrom: LocalDate;
}>;

function notFound(): RequestProblem {
  return new RequestProblem(
    404,
    'recurring_not_found',
    'There is no such repeating entry.',
  );
}

const refuse = (status: 400 | 404 | 409, code: string, message: string) =>
  new RequestProblem(status, code, message);

type Row = Readonly<{
  id: string;
  kind: string;
  mode: string;
  account_id: string;
  to_account_id: string | null;
  amount_minor: number;
  currency: string;
  received_minor: number | null;
  received_currency: string | null;
  category_id: string | null;
  note: string | null;
  payee_id: string | null;
  schedule: string;
  since: string;
  auto_from: string;
  created_at: string;
}>;

type DateRow = Readonly<{
  recurring_id: string;
  due_on: string;
  outcome: string;
  transaction_id: string | null;
  auto: number;
  /** SQLite's truth value. */
  lapsed: unknown;
}>;

function templateRows(db: Db, userId: string): Promise<Row[]> {
  return db
    .selectFrom('recurring')
    .select([
      'id',
      'kind',
      'mode',
      'account_id',
      'to_account_id',
      'amount_minor',
      'currency',
      'received_minor',
      'received_currency',
      'category_id',
      'note',
      'payee_id',
      'schedule',
      'since',
      'auto_from',
      'created_at',
    ])
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
}

function dateRows(db: Db, userId: string): Promise<DateRow[]> {
  return db
    .selectFrom('recurring_dates')
    .select([
      'recurring_id',
      'due_on',
      'outcome',
      'transaction_id',
      'auto',
      lapsedByUndo.as('lapsed'),
    ])
    .where('user_id', '=', userId)
    .orderBy('due_on')
    .execute();
}

// What each category counts as now, and whether it marks paychecks: a
// category merged into a paycheck category still does.
async function categoryFacts(db: Db, userId: string) {
  const rows = await db
    .selectFrom('categories')
    .select(['id', 'merged_into_id', 'is_paycheck'])
    .where('user_id', '=', userId)
    .execute();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const canonical = (id: string): string => byId.get(id)?.merged_into_id ?? id;
  const isPaycheck = (id: string): boolean =>
    byId.get(id)?.is_paycheck === 1 ||
    byId.get(canonical(id))?.is_paycheck === 1;
  return { canonical, isPaycheck };
}

const scheduleOf = (column: string): BillSchedule =>
  scheduleOrMonthly({
    dueDay: 1,
    schedule: billScheduleSchema.parse(JSON.parse(column)),
  });

// A date something was done with: skipped, or logged by an entry that stands.
const settled = (d: DateRow) =>
  d.outcome === 'skipped' || (d.outcome === 'logged' && !d.lapsed);

type State = Readonly<{
  row: Row;
  schedule: BillSchedule;
  categoryId: string | null;
  blocked: RecurringView['blocked'];
  dates: readonly DateRow[];
  handled: ReadonlySet<LocalDate>;
  touched: ReadonlySet<LocalDate>;
  /** Due dates that wait, the pending auto-posts among them. */
  open: readonly LocalDate[];
  /** Due dates auto-posting is about to record. */
  pending: ReadonlySet<LocalDate>;
}>;

/** Every template with its open dates and the entries that look like them. */
async function loadState(db: Db, userId: string, now: Date) {
  const rows = await templateRows(db, userId);
  const today = await userToday(db, userId, now);
  const [dates, tags, accounts, categories, payees, { view }] =
    await Promise.all([
      dateRows(db, userId),
      db
        .selectFrom('recurring_tags')
        .select(['recurring_id', 'tag_id'])
        .where('user_id', '=', userId)
        .orderBy('tag_id')
        .execute(),
      db
        .selectFrom('accounts')
        .select(['id', 'archived', 'currency'])
        .where('user_id', '=', userId)
        .execute(),
      categoryFacts(db, userId),
      payeeBook(db, userId),
      loadView(db, userId),
    ]);
  const archived = new Set(
    accounts.filter((a) => a.archived === 1).map((a) => a.id),
  );
  const currencies = new Map(accounts.map((a) => [a.id, a.currency]));
  // What arrives is then not known, whatever was stored.
  const crossed = (row: Row) =>
    row.to_account_id !== null &&
    (row.received_currency !== null ||
      currencies.get(row.to_account_id) !== currencies.get(row.account_id));
  const states = rows.map((row): State => {
    const schedule = scheduleOf(row.schedule);
    const own = dates.filter((d) => d.recurring_id === row.id);
    const handled = new Set(
      own.filter(settled).map((d) => localDate(d.due_on)),
    );
    const touched = new Set(own.map((d) => localDate(d.due_on)));
    const category =
      row.category_id === null ? null : categories.canonical(row.category_id);
    const blocked =
      archived.has(row.account_id) || archived.has(row.to_account_id ?? '')
        ? ('account_archived' as const)
        : row.mode === 'auto' &&
            row.category_id !== null &&
            categories.isPaycheck(row.category_id)
          ? ('paycheck' as const)
          : row.mode === 'auto' && crossed(row)
            ? ('currencies' as const)
            : null;
    const since = localDate(row.since);
    const open =
      row.mode === 'off'
        ? []
        : openRecurringDates({ schedule, since }, handled, today);
    const pending = new Set(
      row.mode === 'auto' && blocked === null
        ? autoPostDates(
            { schedule, since, autoFrom: localDate(row.auto_from) },
            touched,
            today,
          )
        : [],
    );
    return {
      row,
      schedule,
      categoryId: category,
      blocked,
      dates: own,
      handled,
      touched,
      open,
      pending,
    };
  });

  const payeeName = (id: string | null) => entryPayee(payees, id)?.name ?? null;
  const taken = new Set<string>(
    dates.flatMap((d) =>
      settled(d) && d.transaction_id !== null ? [d.transaction_id] : [],
    ),
  );
  for (const bill of view.bills) {
    for (const payment of bill.payments) {
      if (payment.transactionId != null) taken.add(payment.transactionId);
    }
  }
  const entries: RecordedEntry[] = recordedEntries(
    view,
    taken,
    (id) => categoryId(categories.canonical(id)),
    new Map(
      [...payees].map(([id, payee]) => [payeeId(id), payee.name] as const),
    ),
  );
  // Dates a little ahead compete too, so an early entry is theirs.
  const expected = states.flatMap((s): ExpectedDate[] => {
    if (s.row.mode === 'off') return [];
    const names = [s.row.note, payeeName(s.row.payee_id)].flatMap(
      (n) => n ?? [],
    );
    return openRecurringDates(
      { schedule: s.schedule, since: localDate(s.row.since) },
      s.handled,
      addDays(today, MATCH_DAYS_EARLY),
    ).map((dueOn) => ({
      recurringId: s.row.id,
      dueOn,
      schedule: s.schedule,
      kind: s.row.kind as RecurringKindView,
      accountId: accountId(s.row.account_id),
      toAccountId:
        s.row.to_account_id === null ? null : accountId(s.row.to_account_id),
      amount: money(s.row.amount_minor, s.row.currency),
      categoryId: s.categoryId === null ? null : categoryId(s.categoryId),
      names,
    }));
  });
  const matches = new Map(
    matchRecurring(entries, expected).map((m) => [
      `${m.recurringId}|${m.dueOn}`,
      m.entryId as string,
    ]),
  );
  return { states, today, tags, matches, entries, payeeName, taken, view };
}

type Loaded = Awaited<ReturnType<typeof loadState>>;

async function viewsOf(
  db: Db,
  userId: string,
  loaded: Loaded,
): Promise<RecurringView[]> {
  const { states, today, tags, matches, entries, payeeName } = loaded;
  const found = [...new Set(matches.values())];
  const notes =
    found.length === 0
      ? []
      : await db
          .selectFrom('transactions')
          .select(['id', 'note', 'payee_id'])
          .where('user_id', '=', userId)
          .where('id', 'in', found)
          .execute();
  const matchView = (id: string | undefined) => {
    const entry = entries.find((e) => e.id === id);
    const said = notes.find((n) => n.id === id);
    return entry === undefined
      ? null
      : {
          id: entry.id,
          occurredOn: entry.on,
          note: said?.note ?? null,
          payee: payeeName(said?.payee_id ?? null),
          amount: entry.amount,
        };
  };
  return states.map((s): RecurringView => {
    const { row } = s;
    const { unit, every, day, anchor } = currentRhythm(s.schedule);
    return {
      id: row.id,
      kind: row.kind as RecurringKindView,
      mode: row.mode as RecurringMode,
      accountId: row.account_id,
      toAccountId: row.to_account_id,
      amount: money(row.amount_minor, row.currency),
      received:
        row.received_minor === null || row.received_currency === null
          ? null
          : money(row.received_minor, row.received_currency),
      categoryId: s.categoryId,
      note: row.note,
      payee: payeeName(row.payee_id),
      tagIds: tags
        .filter((t) => t.recurring_id === row.id)
        .map((t) => t.tag_id),
      schedule: { unit, every, day: day ?? null, anchor: anchor ?? null },
      nextDueOn:
        row.mode === 'off'
          ? null
          : nextOpenDue(
              s.schedule,
              today > row.since ? today : localDate(row.since),
              s.handled,
            ),
      blocked: s.blocked,
      open: s.open.flatMap((dueOn) => {
        const match = matches.get(`${row.id}|${dueOn}`);
        // About to be posted: nothing to ask.
        return s.pending.has(dueOn) && match === undefined
          ? []
          : [{ dueOn, match: matchView(match) }];
      }),
      handled: s.dates
        .filter(settled)
        .slice(-6)
        .reverse()
        .map((d) => ({
          dueOn: localDate(d.due_on),
          outcome: d.outcome as 'logged' | 'skipped',
          transactionId: d.transaction_id,
          auto: d.auto === 1,
        })),
      createdAt: row.created_at,
    };
  });
}

export async function listRecurring(
  db: Kysely<DB>,
  userId: string,
  now: Date,
): Promise<RecurringView[]> {
  return db.transaction().execute(async (trx) => {
    return viewsOf(trx, userId, await loadState(trx, userId, now));
  });
}

async function getRecurring(
  db: Db,
  userId: string,
  id: string,
  now: Date,
): Promise<RecurringView> {
  const views = await viewsOf(db, userId, await loadState(db, userId, now));
  const found = views.find((v) => v.id === id);
  if (found === undefined) throw notFound();
  return found;
}

async function findRow(db: Db, userId: string, id: string): Promise<Row> {
  const row = (await templateRows(db, userId)).find((r) => r.id === id);
  if (row === undefined) throw notFound();
  return row;
}

// The accounts of a template: the user's own, in the amounts' currencies.
export async function checkRecurringAccounts(
  db: Db,
  userId: string,
  template: Pick<
    NewRecurring,
    'kind' | 'accountId' | 'toAccountId' | 'amount' | 'received'
  >,
  options: Readonly<{ open: boolean }>,
): Promise<{ crossCurrency: boolean }> {
  const find = async (id: string) => {
    const account = await db
      .selectFrom('accounts')
      .select(['currency', 'archived'])
      .where('user_id', '=', userId)
      .where('id', '=', id)
      .where('system_role', 'is', null)
      .executeTakeFirst();
    if (account === undefined) {
      throw refuse(404, 'account_not_found', 'There is no such account.');
    }
    if (options.open && account.archived === 1) {
      throw refuse(
        409,
        'account_archived',
        'The account is archived. Choose an open account.',
      );
    }
    return account;
  };
  const from = await find(template.accountId);
  const mustBe = (amount: Money, currency: string) => {
    if (amount.currency !== currency) {
      throw refuse(
        400,
        'currency_mismatch',
        `The amount must be in the account's currency, ${currency}.`,
      );
    }
  };
  mustBe(template.amount, from.currency);
  if (template.kind === 'income') return { crossCurrency: false };
  if (template.toAccountId === null) {
    throw refuse(400, 'invalid_request', 'Choose where the money goes.');
  }
  if (template.toAccountId === template.accountId) {
    throw refuse(400, 'same_account', 'Choose two different accounts.');
  }
  const to = await find(template.toAccountId);
  const crossCurrency = to.currency !== from.currency;
  if (crossCurrency) {
    if (template.received === null) {
      throw refuse(
        400,
        'received_required',
        `Say what arrives, in ${to.currency}.`,
      );
    }
    mustBe(template.received, to.currency);
  } else if (template.received !== null) {
    throw refuse(
      400,
      'received_not_allowed',
      'Both accounts have one currency, so what is sent is what arrives.',
    );
  }
  return { crossCurrency };
}

async function checkAuto(
  db: Db,
  userId: string,
  template: Pick<NewRecurring, 'mode' | 'categoryId'>,
  crossCurrency: boolean,
): Promise<void> {
  if (template.mode !== 'auto') return;
  if (
    template.categoryId !== null &&
    (await categoryFacts(db, userId)).isPaycheck(template.categoryId)
  ) {
    throw refuse(
      400,
      'recurring_paycheck_auto',
      'A paycheck is not posted by itself, because it starts a new cycle and your payday plan. Choose remind.',
    );
  }
  if (crossCurrency) {
    throw refuse(
      400,
      'recurring_currencies_auto',
      'A transfer between currencies is not posted by itself, because what arrives is not known. Choose remind.',
    );
  }
}

const rhythmOf = (input: BillScheduleInput): Rhythm => ({
  unit: input.unit,
  every: input.every,
  anchor: input.first,
  ...(input.unit === 'week'
    ? {}
    : { day: input.day ?? Number(input.first.slice(8, 10)) }),
});

/** Inserts a template inside the caller's database transaction. */
export async function insertRecurring(
  db: Db,
  userId: string,
  template: NewRecurring,
  now: Date,
): Promise<string> {
  const id = newId();
  const at = now.toISOString();
  const payee =
    template.payee === null
      ? null
      : await findOrCreatePayee(db, userId, template.payee, now);
  await db
    .insertInto('recurring')
    .values({
      id,
      user_id: userId,
      kind: template.kind,
      mode: template.mode,
      account_id: template.accountId,
      to_account_id: template.toAccountId,
      amount_minor: template.amount.amountMinor,
      currency: template.amount.currency,
      received_minor: template.received?.amountMinor ?? null,
      received_currency: template.received?.currency ?? null,
      category_id: template.categoryId,
      note: template.note,
      payee_id: payee,
      schedule: JSON.stringify(template.schedule),
      since: template.since,
      auto_from: template.autoFrom,
      created_at: at,
      updated_at: at,
    })
    .execute();
  await setTags(db, userId, id, template.tagIds);
  return id;
}

async function setTags(
  db: Db,
  userId: string,
  id: string,
  tagIds: readonly string[],
): Promise<void> {
  await db
    .deleteFrom('recurring_tags')
    .where('user_id', '=', userId)
    .where('recurring_id', '=', id)
    .execute();
  if (tagIds.length === 0) return;
  await db
    .insertInto('recurring_tags')
    .values(
      tagIds.map((tagId) => ({
        user_id: userId,
        recurring_id: id,
        tag_id: tagId,
      })),
    )
    .execute();
}

export async function createRecurring(
  db: Kysely<DB>,
  userId: string,
  body: CreateRecurringBody,
  now: Date,
): Promise<RecurringView> {
  return db.transaction().execute(async (trx) => {
    const today = await userToday(trx, userId, now);
    const mode = body.mode;
    const shared = {
      mode,
      amount: body.amount,
      note: body.note ?? null,
      tagIds: await checkTags(trx, userId, body.tagIds ?? []),
      schedule: startSchedule(rhythmOf(body.schedule), body.schedule.first),
      since: today,
      autoFrom: today,
    };
    const template: NewRecurring =
      body.kind === 'income'
        ? {
            ...shared,
            kind: 'income',
            accountId: body.accountId,
            toAccountId: null,
            received: null,
            categoryId: await resolveCategory(
              trx,
              userId,
              body.categoryId,
              'income',
            ),
            payee: body.payee ?? null,
          }
        : {
            ...shared,
            kind: 'transfer',
            accountId: body.fromAccountId,
            toAccountId: body.toAccountId,
            received: body.received ?? null,
            categoryId: null,
            payee: null,
          };
    const { crossCurrency } = await checkRecurringAccounts(
      trx,
      userId,
      template,
      {
        open: true,
      },
    );
    await checkAuto(trx, userId, template, crossCurrency);
    const id = await insertRecurring(trx, userId, template, now);
    return getRecurring(trx, userId, id, now);
  });
}

// The schedule after a change made today: dates up to today, and any handled,
// stay (ADR 0046).
async function rescheduled(
  db: Db,
  userId: string,
  row: Row,
  input: BillScheduleInput,
  today: LocalDate,
): Promise<BillSchedule> {
  const handled = (await dateRows(db, userId))
    .filter((d) => d.recurring_id === row.id)
    .map((d) => localDate(d.due_on));
  return changeSchedule(
    scheduleOf(row.schedule),
    { rhythm: rhythmOf(input), first: input.first },
    today,
    handled,
  );
}

export async function updateRecurring(
  db: Kysely<DB>,
  userId: string,
  id: string,
  body: UpdateRecurringBody,
  now: Date,
): Promise<RecurringView> {
  return db.transaction().execute(async (trx) => {
    const row = await findRow(trx, userId, id);
    const today = await userToday(trx, userId, now);
    const income = row.kind === 'income';
    const wrong = income
      ? [body.fromAccountId, body.toAccountId, body.received]
      : [body.accountId, body.categoryId, body.payee];
    if (wrong.some((field) => field !== undefined)) {
      throw refuse(
        400,
        'invalid_request',
        `That field does not belong to a repeating ${row.kind}.`,
      );
    }
    const mode = body.mode ?? (row.mode as RecurringMode);
    const next = {
      kind: row.kind as RecurringKindView,
      mode,
      accountId: body.accountId ?? body.fromAccountId ?? row.account_id,
      toAccountId: body.toAccountId ?? row.to_account_id,
      amount: body.amount ?? money(row.amount_minor, row.currency),
      received:
        body.received !== undefined
          ? body.received
          : row.received_minor === null || row.received_currency === null
            ? null
            : money(row.received_minor, row.received_currency),
      categoryId:
        body.categoryId === undefined
          ? row.category_id
          : await resolveCategory(trx, userId, body.categoryId, 'income'),
    };
    const resumed = row.mode === 'off' && mode !== 'off';
    const moved =
      next.accountId !== row.account_id ||
      next.toAccountId !== row.to_account_id;
    const { crossCurrency } = await checkRecurringAccounts(trx, userId, next, {
      open: moved || resumed,
    });
    // Editing something else is not refused for a category that became the
    // paycheck one meanwhile; auto-posting it is held back anyway. No change
    // leaves an auto-posted transfer between currencies.
    const asked = body.mode !== undefined || body.categoryId !== undefined;
    await checkAuto(
      trx,
      userId,
      asked ? next : { mode: next.mode, categoryId: null },
      crossCurrency,
    );
    const payee =
      body.payee === undefined
        ? row.payee_id
        : body.payee === null
          ? null
          : await findOrCreatePayee(trx, userId, body.payee, now);
    await trx
      .updateTable('recurring')
      .set({
        mode,
        account_id: next.accountId,
        to_account_id: next.toAccountId,
        amount_minor: next.amount.amountMinor,
        currency: next.amount.currency,
        received_minor: next.received?.amountMinor ?? null,
        received_currency: next.received?.currency ?? null,
        category_id: next.categoryId,
        note: body.note === undefined ? row.note : body.note,
        payee_id: payee,
        ...(body.schedule === undefined
          ? {}
          : {
              schedule: JSON.stringify(
                await rescheduled(trx, userId, row, body.schedule, today),
              ),
            }),
        // Resuming starts from today; so does turning auto-posting on.
        ...(resumed ? { since: today } : {}),
        ...(resumed || (mode === 'auto' && row.mode !== 'auto')
          ? { auto_from: today }
          : {}),
        updated_at: now.toISOString(),
      })
      .where('user_id', '=', userId)
      .where('id', '=', id)
      .execute();
    if (body.tagIds !== undefined) {
      await setTags(trx, userId, id, await checkTags(trx, userId, body.tagIds));
    }
    return getRecurring(trx, userId, id, now);
  });
}

/** Removes the template and what became of its dates. Entries stay. */
export async function deleteRecurring(
  db: Kysely<DB>,
  userId: string,
  id: string,
): Promise<void> {
  const done = await db
    .deleteFrom('recurring')
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (done.numDeletedRows === 0n) throw notFound();
}

export async function previewRecurringSchedule(
  db: Kysely<DB>,
  userId: string,
  body: RecurringPreviewBody,
  now: Date,
): Promise<{ nextDueOn: LocalDate | null }> {
  const today = await userToday(db, userId, now);
  if (body.recurringId === undefined) {
    const schedule = startSchedule(
      rhythmOf(body.schedule),
      body.schedule.first,
    );
    return { nextDueOn: nextOpenDue(schedule, today, new Set()) };
  }
  const row = await findRow(db, userId, body.recurringId);
  const schedule = await rescheduled(db, userId, row, body.schedule, today);
  const handled = (await dateRows(db, userId))
    .filter((d) => d.recurring_id === row.id && settled(d))
    .map((d) => localDate(d.due_on));
  return { nextDueOn: nextOpenDue(schedule, today, new Set(handled)) };
}

/** Writes what became of a due date, over whatever it said before. */
export async function setRecurringDate(
  db: Db,
  userId: string,
  date: Readonly<{
    recurringId: string;
    dueOn: LocalDate;
    outcome: Outcome;
    transactionId?: string | null | undefined;
    auto?: boolean | undefined;
  }>,
  now: Date,
): Promise<void> {
  const values = {
    outcome: date.outcome,
    transaction_id: date.transactionId ?? null,
    auto: date.auto === true ? 1 : 0,
  };
  await db
    .insertInto('recurring_dates')
    .values({
      ...values,
      user_id: userId,
      recurring_id: date.recurringId,
      due_on: date.dueOn,
      created_at: now.toISOString(),
    })
    .onConflict((conflict) =>
      conflict.columns(['recurring_id', 'due_on']).doUpdateSet(values),
    )
    .execute();
}

// A date of the template that nothing was done with yet.
async function openDate(
  db: Db,
  userId: string,
  id: string,
  dueOn: LocalDate,
): Promise<Row> {
  const row = await findRow(db, userId, id);
  if (dueOn < row.since || !isDueDate(scheduleOf(row.schedule), dueOn)) {
    throw refuse(
      400,
      'not_a_due_date',
      'This repeating entry is not due that day.',
    );
  }
  const found = (await dateRows(db, userId)).find(
    (d) => d.recurring_id === id && d.due_on === dueOn && settled(d),
  );
  if (found !== undefined) {
    throw refuse(
      409,
      found.outcome === 'skipped'
        ? 'recurring_skipped'
        : 'recurring_already_logged',
      found.outcome === 'skipped'
        ? 'That date is skipped. Take the skip back first.'
        : 'That date is already logged.',
    );
  }
  return row;
}

type Values = Readonly<{
  amount?: Money | undefined;
  received?: Money | undefined;
  occurredOn: LocalDate;
}>;

// The entry a template records.
async function entryBody(
  db: Db,
  userId: string,
  row: Row,
  values: Values,
): Promise<CreateTransactionBody> {
  const [tags, payees] = await Promise.all([
    db
      .selectFrom('recurring_tags')
      .select('tag_id')
      .where('user_id', '=', userId)
      .where('recurring_id', '=', row.id)
      .orderBy('tag_id')
      .execute(),
    payeeBook(db, userId),
  ]);
  const payee = entryPayee(payees, row.payee_id)?.name;
  const common = {
    occurredOn: values.occurredOn,
    ...(row.note === null ? {} : { note: row.note }),
    ...(tags.length === 0 ? {} : { tagIds: tags.map((t) => t.tag_id) }),
  };
  const amount = values.amount ?? money(row.amount_minor, row.currency);
  if (row.kind === 'income') {
    return {
      kind: 'income',
      accountId: row.account_id,
      amount,
      categoryId: row.category_id ?? '',
      ...(payee === undefined ? {} : { payee }),
      ...common,
    };
  }
  const received =
    values.received ??
    (row.received_minor === null || row.received_currency === null
      ? undefined
      : money(row.received_minor, row.received_currency));
  return {
    kind: 'transfer',
    fromAccountId: row.account_id,
    toAccountId: row.to_account_id ?? '',
    sent: amount,
    ...(received === undefined ? {} : { received }),
    ...common,
  };
}

/**
 * Logs a due date: links the entry that already recorded it, or records the
 * template, with another amount or day when given.
 */
export async function logRecurring(
  db: Kysely<DB>,
  userId: string,
  id: string,
  dueOn: LocalDate,
  body: LogRecurringBody,
  now: Date,
): Promise<string> {
  return db.transaction().execute(async (trx) => {
    const row = await openDate(trx, userId, id, dueOn);
    let transactionId: string;
    if ('transactionId' in body) {
      transactionId = body.transactionId;
      await checkLinkable(trx, userId, row, transactionId, now);
    } else {
      await checkRecurringAccounts(
        trx,
        userId,
        {
          kind: row.kind as RecurringKindView,
          accountId: row.account_id,
          toAccountId: row.to_account_id,
          amount: body.amount ?? money(row.amount_minor, row.currency),
          received:
            body.received ??
            (row.received_minor === null || row.received_currency === null
              ? null
              : money(row.received_minor, row.received_currency)),
        },
        { open: true },
      );
      transactionId = await recordTransaction(
        trx,
        userId,
        await entryBody(trx, userId, row, {
          amount: body.amount,
          received: body.received,
          occurredOn: body.occurredOn ?? dueOn,
        }),
        'api',
        now,
      );
    }
    await setRecurringDate(
      trx,
      userId,
      { recurringId: id, dueOn, outcome: 'logged', transactionId },
      now,
    );
    return transactionId;
  });
}

// An entry can log a date when it is of the template's kind between its
// accounts, in effect, and tied to no bill or other date. Its amount and day
// are the user's to judge.
async function checkLinkable(
  db: Db,
  userId: string,
  row: Row,
  transactionId: string,
  now: Date,
): Promise<void> {
  const { entries } = await loadState(db, userId, now);
  const entry = entries.find((e) => e.id === transactionId);
  if (
    entry === undefined ||
    entry.kind !== row.kind ||
    entry.accountId !== row.account_id ||
    entry.toAccountId !== row.to_account_id
  ) {
    throw refuse(
      409,
      'recurring_entry_not_fit',
      `Choose a ${row.kind} between the same accounts that is in effect and logs nothing else.`,
    );
  }
}

export async function skipRecurring(
  db: Kysely<DB>,
  userId: string,
  id: string,
  dueOn: LocalDate,
  now: Date,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await openDate(trx, userId, id, dueOn);
    await setRecurringDate(
      trx,
      userId,
      { recurringId: id, dueOn, outcome: 'skipped' },
      now,
    );
  });
}

/**
 * Takes back a skip, or unlinks the entry of a logged date; the entry stays.
 * The date is open again, and is never auto-posted.
 */
export async function reopenRecurring(
  db: Kysely<DB>,
  userId: string,
  id: string,
  dueOn: LocalDate,
  now: Date,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await findRow(trx, userId, id);
    const found = (await dateRows(trx, userId)).find(
      (d) => d.recurring_id === id && d.due_on === dueOn && settled(d),
    );
    if (found === undefined) {
      throw refuse(
        404,
        'recurring_date_not_handled',
        'That date is not logged or skipped.',
      );
    }
    await setRecurringDate(
      trx,
      userId,
      { recurringId: id, dueOn, outcome: 'open' },
      now,
    );
  });
}

export type PostSummary = Readonly<{
  posted: number;
  /** Dates left to ask about, as an entry looks to have recorded them. */
  held: number;
}>;

/**
 * Records the auto-posted dates that are due (docs/domain.md "Recurring
 * entries"). Safe to run as often as wanted: each date is posted at most once,
 * under an id and idempotency key derived from the template and the date, and
 * only when nothing was ever done with that date. One template's failure
 * leaves the others.
 */
export async function postRecurring(
  db: Kysely<DB>,
  userId: string,
  now: Date,
  onError: (error: unknown, recurringId: string) => void = () => undefined,
): Promise<PostSummary> {
  let posted = 0;
  let held = 0;
  const due = await db
    .selectFrom('recurring')
    .select('id')
    .where('user_id', '=', userId)
    .where('mode', '=', 'auto')
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  for (const { id } of due) {
    try {
      const done = await db.transaction().execute(async (trx) => {
        const { states, matches } = await loadState(trx, userId, now);
        const state = states.find((s) => s.row.id === id);
        if (state === undefined) return { posted: 0, held: 0 };
        const ledgerId = await ledgerIdOf(trx, userId);
        const counts = { posted: 0, held: 0 };
        for (const dueOn of [...state.pending].sort()) {
          if (matches.has(`${id}|${dueOn}`)) {
            await setRecurringDate(
              trx,
              userId,
              { recurringId: id, dueOn, outcome: 'open' },
              now,
            );
            counts.held += 1;
            continue;
          }
          const key = `recurring:${id}:${dueOn}`;
          const earlier = await byIdempotencyKey(trx, userId, key);
          const transactionId =
            earlier?.id ??
            (await recordTransaction(
              trx,
              userId,
              await entryBody(trx, userId, state.row, { occurredOn: dueOn }),
              'system',
              now,
              undefined,
              false,
              { id: deterministicId(ledgerId, key), key },
            ));
          await setRecurringDate(
            trx,
            userId,
            {
              recurringId: id,
              dueOn,
              outcome: 'logged',
              transactionId,
              auto: true,
            },
            now,
          );
          if (earlier === undefined) counts.posted += 1;
        }
        return counts;
      });
      posted += done.posted;
      held += done.held;
    } catch (error) {
      onError(error, id);
    }
  }
  return { posted, held };
}

/** For the transaction views: the date each entry logged. */
export async function recurringByEntry(
  db: Db,
  userId: string,
  ids: readonly string[],
): Promise<Map<string, { id: string; dueOn: LocalDate; auto: boolean }>> {
  const rows = await db
    .selectFrom('recurring_dates')
    .select(['recurring_id', 'due_on', 'auto', 'transaction_id'])
    .where('user_id', '=', userId)
    .where('transaction_id', 'in', ids)
    .where((eb) => eb.not(lapsedByUndo))
    .execute();
  return new Map(
    rows.map((row) => [
      row.transaction_id ?? '',
      {
        id: row.recurring_id,
        dueOn: row.due_on as LocalDate,
        auto: row.auto === 1,
      },
    ]),
  );
}
