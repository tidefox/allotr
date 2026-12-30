import {
  categoryId,
  lastPayeeCategories,
  payeeId,
  type Payees,
} from '@allotr/core';
import {
  spellingKey,
  tidyName,
  type CreatePayeeBody,
  type EntryPayee,
  type PayeeView,
  type UpdatePayeeBody,
} from '@allotr/shared';
import type { Kysely } from 'kysely';
import type { DB } from './schema.ts';
import { forgetRefundIncome } from './refund-rows.ts';
import { RequestProblem } from './domain-errors.ts';
import { newId } from './ids.ts';
import type { Db } from './store.ts';
import { loadView } from './today.ts';

// Payees (ADR 0044). An entry stores a payee's id; renaming the record, or
// merging it into another, shows on every entry without rewriting one. A
// merged payee keeps its row, so its spelling still finds the payee.

type Kind = 'expense' | 'income';

type Row = Readonly<{
  id: string;
  name: string;
  name_key: string;
  expense_category_id: string | null;
  income_category_id: string | null;
  merged_into_id: string | null;
  archived: number;
}>;

function notFound(): RequestProblem {
  return new RequestProblem(404, 'payee_not_found', 'There is no such payee.');
}

function nameTaken(): RequestProblem {
  return new RequestProblem(
    409,
    'payee_name_taken',
    'Another payee already has this name. Merge them to make them one.',
  );
}

/** Every payee of the user, merged and archived ones too, by name. */
export function payeeRows(db: Db, userId: string): Promise<Row[]> {
  return db
    .selectFrom('payees')
    .select([
      'id',
      'name',
      'name_key',
      'expense_category_id',
      'income_category_id',
      'merged_into_id',
      'archived',
    ])
    .where('user_id', '=', userId)
    .orderBy('name_key')
    .execute();
}

/** What every payee id counts as now: renames and merges followed. */
export function payeeBookOf(rows: readonly Row[]): Payees {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return new Map(
    rows.map((row) => {
      const now = byId.get(row.merged_into_id ?? row.id) ?? row;
      return [payeeId(row.id), { id: payeeId(now.id), name: now.name }];
    }),
  );
}

export async function payeeBook(db: Db, userId: string): Promise<Payees> {
  return payeeBookOf(await payeeRows(db, userId));
}

/** The payee a stored id stands for now, as an entry shows it. */
export function entryPayee(book: Payees, id: string | null): EntryPayee | null {
  const found = id === null ? undefined : book.get(payeeId(id));
  return found === undefined ? null : { id: found.id, name: found.name };
}

/** The ids whose entries count under the payee this name spells. */
export async function payeeFamily(
  db: Db,
  userId: string,
  name: string,
): Promise<string[]> {
  const rows = await payeeRows(db, userId);
  const key = spellingKey(name);
  const found = rows.find((row) => row.name_key === key);
  if (found === undefined) return [];
  const target = found.merged_into_id ?? found.id;
  return rows
    .filter((row) => row.id === target || row.merged_into_id === target)
    .map((row) => row.id);
}

/** Inserts a payee under a name no payee has. */
async function insertPayee(
  db: Db,
  userId: string,
  name: string,
  now: Date,
): Promise<string> {
  const id = newId();
  const at = now.toISOString();
  const tidy = tidyName(name);
  await db
    .insertInto('payees')
    .values({
      id,
      user_id: userId,
      name: tidy,
      name_key: spellingKey(tidy) ?? '',
      created_at: at,
      updated_at: at,
    })
    .execute();
  return id;
}

/**
 * The payee an entry that names one is filed under, inside the caller's
 * transaction: the known one this spells, brought back if it was archived,
 * else a new one.
 */
export async function findOrCreatePayee(
  db: Db,
  userId: string,
  name: string,
  now: Date,
): Promise<string> {
  const row = await db
    .selectFrom('payees')
    .select(['id', 'merged_into_id'])
    .where('user_id', '=', userId)
    .where('name_key', '=', spellingKey(name) ?? '')
    .executeTakeFirst();
  if (row === undefined) return insertPayee(db, userId, name, now);
  const target = row.merged_into_id ?? row.id;
  await db
    .updateTable('payees')
    .set({ archived: 0, updated_at: now.toISOString() })
    .where('user_id', '=', userId)
    .where('id', '=', target)
    .where('archived', '=', 1)
    .execute();
  return target;
}

type CategoryRow = { id: string; kind: string; merged_into_id: string | null };

function categoryRows(db: Db, userId: string): Promise<CategoryRow[]> {
  return db
    .selectFrom('categories')
    .select(['id', 'kind', 'merged_into_id'])
    .where('user_id', '=', userId)
    .execute();
}

/** A default category as it is filed now: merges followed. */
async function defaultCategory(
  db: Db,
  userId: string,
  id: string,
  kind: Kind,
): Promise<string> {
  const rows = await categoryRows(db, userId);
  const given = rows.find((row) => row.id === id);
  const now = rows.find(
    (row) => row.id === (given?.merged_into_id ?? given?.id),
  );
  if (now?.kind !== kind) {
    throw new RequestProblem(
      400,
      'invalid_category',
      `Choose one of your ${kind} categories.`,
    );
  }
  return now.id;
}

/** Views of the payees that are not merged away. */
async function views(
  db: Db,
  userId: string,
  keep: (row: Row) => boolean,
): Promise<PayeeView[]> {
  const rows = await payeeRows(db, userId);
  const shown = rows.filter((row) => row.merged_into_id === null && keep(row));
  if (shown.length === 0) return [];
  const [categories, used, { view }] = await Promise.all([
    categoryRows(db, userId),
    db
      .selectFrom('transactions')
      .select('payee_id')
      .distinct()
      .where('user_id', '=', userId)
      .where('payee_id', 'is not', null)
      .execute(),
    loadView(db, userId),
  ]);
  const book = payeeBookOf(rows);
  const merged = new Map(categories.map((c) => [c.id, c.merged_into_id]));
  const current = (id: string | null | undefined) =>
    id == null ? null : (merged.get(id) ?? id);
  const inUse = new Set(
    used.flatMap((row) => entryPayee(book, row.payee_id)?.id ?? []),
  );
  const last = lastPayeeCategories(view.ledger, book);
  return shown.map((row) => {
    const id = payeeId(row.id);
    const lastOf = (kind: Kind) => {
      const found = last[kind].get(id);
      return found === undefined ? null : current(categoryId(found));
    };
    return {
      id: row.id,
      name: row.name,
      expenseCategoryId: current(row.expense_category_id),
      incomeCategoryId: current(row.income_category_id),
      lastExpenseCategoryId: lastOf('expense'),
      lastIncomeCategoryId: lastOf('income'),
      archived: row.archived === 1,
      inUse: inUse.has(row.id),
    };
  });
}

export function listPayees(
  db: Db,
  userId: string,
  includeArchived: boolean,
): Promise<PayeeView[]> {
  return views(db, userId, (row) => includeArchived || row.archived === 0);
}

async function getPayee(
  db: Db,
  userId: string,
  id: string,
): Promise<PayeeView> {
  const [view] = await views(db, userId, (row) => row.id === id);
  if (view === undefined) throw notFound();
  return view;
}

/** A payee of the user that has not been merged away. */
async function findActive(db: Db, userId: string, id: string): Promise<Row> {
  const rows = await payeeRows(db, userId);
  const row = rows.find((r) => r.id === id && r.merged_into_id === null);
  if (row === undefined) throw notFound();
  return row;
}

/** Sets the given default categories and archive flag. */
export async function setPayeeDetails(
  db: Db,
  userId: string,
  id: string,
  input: UpdatePayeeBody,
  now: Date,
): Promise<void> {
  const category = async (value: string | null, kind: Kind) =>
    value === null ? null : defaultCategory(db, userId, value, kind);
  const changes = {
    ...(input.expenseCategoryId === undefined
      ? {}
      : {
          expense_category_id: await category(
            input.expenseCategoryId,
            'expense',
          ),
        }),
    ...(input.incomeCategoryId === undefined
      ? {}
      : {
          income_category_id: await category(input.incomeCategoryId, 'income'),
        }),
    ...(input.archived === undefined
      ? {}
      : { archived: input.archived ? 1 : 0 }),
  };
  await db
    .updateTable('payees')
    .set({ ...changes, updated_at: now.toISOString() })
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .execute();
}

export async function createPayee(
  db: Kysely<DB>,
  userId: string,
  input: CreatePayeeBody,
  now: Date,
): Promise<PayeeView> {
  const id = await db.transaction().execute(async (trx) => {
    const key = spellingKey(input.name);
    const rows = await payeeRows(trx, userId);
    if (rows.some((row) => row.name_key === key)) throw nameTaken();
    const created = await insertPayee(trx, userId, input.name, now);
    await setPayeeDetails(
      trx,
      userId,
      created,
      {
        expenseCategoryId: input.expenseCategoryId,
        incomeCategoryId: input.incomeCategoryId,
      },
      now,
    );
    return created;
  });
  return getPayee(db, userId, id);
}

// Renames inside the caller's transaction. The name of a payee merged into
// this one can be taken back: that alias then keeps the name given up.
async function rename(
  db: Db,
  userId: string,
  row: Row,
  name: string,
  now: Date,
): Promise<void> {
  const tidy = tidyName(name);
  const key = spellingKey(tidy) ?? '';
  const other = (await payeeRows(db, userId)).find(
    (r) => r.name_key === key && r.id !== row.id,
  );
  if (other !== undefined && other.merged_into_id !== row.id) throw nameTaken();
  const set = (id: string, values: { name: string; name_key: string }) =>
    db
      .updateTable('payees')
      .set({ ...values, updated_at: now.toISOString() })
      .where('user_id', '=', userId)
      .where('id', '=', id)
      .execute();
  // Out of the way first: two payees never share a key, even for a moment.
  if (other !== undefined) {
    await set(other.id, { name: other.name, name_key: `\n${other.id}` });
  }
  await set(row.id, { name: tidy, name_key: key });
  if (other !== undefined) {
    await set(other.id, { name: row.name, name_key: row.name_key });
  }
}

export async function updatePayee(
  db: Kysely<DB>,
  userId: string,
  id: string,
  input: UpdatePayeeBody,
  now: Date,
): Promise<PayeeView> {
  await db.transaction().execute(async (trx) => {
    const row = await findActive(trx, userId, id);
    if (input.name !== undefined) {
      await rename(trx, userId, row, input.name, now);
    }
    await setPayeeDetails(trx, userId, id, input, now);
  });
  return getPayee(db, userId, id);
}

/**
 * Deletes a payee no entry names, or merges it into `mergeInto`, after which
 * its entries count under that one.
 */
export async function deletePayee(
  db: Kysely<DB>,
  userId: string,
  id: string,
  mergeInto: string | undefined,
  now: Date,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await findActive(trx, userId, id);
    if (mergeInto !== undefined) {
      const rows = await payeeRows(trx, userId);
      const target = rows.find(
        (r) => r.id === mergeInto && r.merged_into_id === null,
      );
      if (target === undefined || target.id === id) {
        throw new RequestProblem(
          400,
          'invalid_merge_target',
          'Merge it into another payee.',
        );
      }
      // Earlier merges into this payee follow it, so every redirect is a
      // single step.
      await trx
        .updateTable('payees')
        .set({ merged_into_id: target.id, updated_at: now.toISOString() })
        .where('user_id', '=', userId)
        .where((eb) =>
          eb.or([eb('id', '=', id), eb('merged_into_id', '=', id)]),
        )
        .execute();
      return;
    }
    const [view] = await views(trx, userId, (row) => row.id === id);
    if (view?.inUse === true) {
      throw new RequestProblem(
        409,
        'payee_in_use',
        'Entries name this payee. Merge it into another, or archive it.',
      );
    }
    // A repeating entry only fills the payee in, so it does not keep one.
    await trx
      .updateTable('recurring')
      .set({ payee_id: null })
      .where('user_id', '=', userId)
      .where('payee_id', 'in', (eb) =>
        eb
          .selectFrom('payees')
          .select('id')
          .where('user_id', '=', userId)
          .where((inner) =>
            inner.or([inner('id', '=', id), inner('merged_into_id', '=', id)]),
          ),
      )
      .execute();
    for (const alias of await trx
      .selectFrom('payees')
      .select('id')
      .where('user_id', '=', userId)
      .where((eb) => eb.or([eb('id', '=', id), eb('merged_into_id', '=', id)]))
      .execute()) {
      await forgetRefundIncome(trx, userId, 'income_payee_id', alias.id);
    }
    // Its unused aliases go first: they point at it.
    await trx
      .deleteFrom('payees')
      .where('user_id', '=', userId)
      .where('merged_into_id', '=', id)
      .execute();
    await trx
      .deleteFrom('payees')
      .where('user_id', '=', userId)
      .where('id', '=', id)
      .execute();
  });
}
