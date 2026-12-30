import {
  matchStatement,
  pairByDate,
  lastUses,
  findLastUse,
  adjustmentEntries,
  type AccountEntry,
  type KeyKind,
  type KnownKey,
  type MatchedRow,
} from '@allotr/core';
import {
  addDays,
  csvMappingSchema,
  dateOrderSchema,
  decimalMarkSchema,
  localDate,
  localDateIn,
  money,
  statementRowSchema,
  STATEMENT_MATCH_DAYS,
  type CsvMapping,
  type CurrencyCode,
  type DateOrder,
  type DecimalMark,
  type LocalDate,
  type Money,
  type StatementDecision,
  type StatementImport,
  type StatementPreview,
  type StatementPreviewRow,
  type StatementResult,
  type StatementRow,
  type StatementUndo,
} from '@allotr/shared';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import type { DB } from './schema.ts';
import { findOwned, lastReconciled } from './accounts.ts';
import { adjustmentOnlyCategories, loadAdjustments } from './adjustments.ts';
import { isDomainError, RequestProblem } from './domain-errors.ts';
import { newId } from './ids.ts';
import { readLedgerSettings } from './ledger-settings.ts';
import {
  loadStanding,
  loadStatementKeys,
  saveStatementKey,
} from './statement-keys.ts';
import { userToday, type Db } from './store.ts';
import { loadView } from './today.ts';
import {
  batchReversal,
  editTransactionIn,
  recordTransaction,
  revertTransactionIn,
} from './transactions.ts';

// Importing a bank statement into one account (docs/domain.md "Statement
// import", ADR 0049). The file is read before this (packages/parser); here
// its rows are compared with the ledger, and the confirmed ones are written
// in one database transaction.

export type StatementTarget = Readonly<{ currency: CurrencyCode }>;

/** The account a statement goes into; it must be open. */
export async function statementTarget(
  db: Db,
  userId: string,
  accountId: string,
): Promise<StatementTarget> {
  const account = await findOwned(db, userId, accountId);
  if (account.archived === 1) {
    throw new RequestProblem(
      409,
      'account_archived',
      'This account is archived.',
    );
  }
  return { currency: account.currency as CurrencyCode };
}

const savedSchema = z.object({
  mapping: csvMappingSchema,
  dateOrder: dateOrderSchema.optional(),
  decimalMark: decimalMarkSchema.optional(),
});
export type SavedStatementMapping = z.infer<typeof savedSchema>;

/** What earlier imports into an account chose, by the columns' key. */
export async function savedStatementMappings(
  db: Db,
  userId: string,
  accountId: string,
): Promise<ReadonlyMap<string, SavedStatementMapping>> {
  const rows = await db
    .selectFrom('statement_mappings')
    .select(['columns_key', 'mapping'])
    .where('user_id', '=', userId)
    .where('account_id', '=', accountId)
    .execute();
  return new Map(
    rows.map((row) => [
      row.columns_key,
      savedSchema.parse(JSON.parse(row.mapping)),
    ]),
  );
}

export type StatementInput = Readonly<{
  accountId: string;
  rows: readonly StatementRow[];
  closing: Readonly<{ amount: Money; on: LocalDate }> | null;
  decisions?: readonly StatementDecision[] | undefined;
}>;

export type StatementCommit = StatementInput &
  Readonly<{
    /** Kept for the next file with the same columns. */
    remember?:
      | Readonly<{
          columnsKey: string;
          mapping: CsvMapping;
          dateOrder: DateOrder | null;
          decimalMark: DecimalMark | null;
        }>
      | undefined;
  }>;

type Offer = NonNullable<StatementPreviewRow['transferOffer']>;

type Planned = Readonly<{
  view: StatementPreviewRow;
  matched: MatchedRow;
  source: StatementRow;
  /** A chosen transfer entry that is not one that can be taken. */
  stale: boolean;
}>;

type Entry = Readonly<{
  id: string;
  accountId: string;
  date: LocalDate;
  amountMinor: number;
  kind: string;
  note: string | null;
}>;

// What every entry in effect did to the user's accounts.
async function accountEntries(
  db: Db,
  userId: string,
  accountIds: readonly string[],
  from: LocalDate,
  to: LocalDate,
  /** Entries to include whatever their date. */
  also: readonly string[] = [],
): Promise<Entry[]> {
  if (accountIds.length === 0) return [];
  const rows = await db
    .selectFrom('postings as p')
    .innerJoin('transactions as t', 't.id', 'p.transaction_id')
    .select([
      't.id',
      'p.account_id as accountId',
      't.occurred_on as date',
      't.kind',
      't.note',
      sql<number>`sum(p.amount_minor)`.as('amountMinor'),
    ])
    .where('p.user_id', '=', userId)
    .where('p.account_id', 'in', [...accountIds])
    .where((eb) => {
      const dated = eb.and([
        eb('t.occurred_on', '>=', from),
        eb('t.occurred_on', '<=', to),
      ]);
      return also.length === 0 ? dated : eb.or([dated, eb('t.id', 'in', also)]);
    })
    .where('t.reverses_id', 'is', null)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('transactions as u')
            .select('u.id')
            .whereRef('u.user_id', '=', 't.user_id')
            .whereRef('u.reverses_id', '=', 't.id'),
        ),
      ),
    )
    .groupBy(['t.id', 'p.account_id'])
    .orderBy('t.occurred_on')
    .orderBy('t.created_at')
    .orderBy('t.id')
    .execute();
  return rows.map((row) => ({ ...row, date: row.date as LocalDate }));
}

/**
 * The expenses and income that could be one side of a transfer: one account
 * and one category, tied to no one and nothing else, and not a paycheck.
 */
async function plainEntries(
  db: Db,
  userId: string,
  entries: readonly Entry[],
): Promise<Entry[]> {
  const ids = entries.map((e) => e.id);
  if (ids.length === 0) return [];
  const [postings, ious, settled, refunds, adjustments] = await Promise.all([
    db
      .selectFrom('postings')
      .leftJoin('categories', 'categories.id', 'postings.category_id')
      .select(['postings.transaction_id as id', 'categories.is_paycheck'])
      .where('postings.user_id', '=', userId)
      .where('postings.transaction_id', 'in', ids)
      .execute(),
    db
      .selectFrom('ious')
      .select('origin_transaction_id as id')
      .where('user_id', '=', userId)
      .execute(),
    db
      .selectFrom('iou_settlements')
      .select('transaction_id as id')
      .where('user_id', '=', userId)
      .execute(),
    db
      .selectFrom('refund_links')
      .select(['refund_id', 'purchase_id'])
      .where('user_id', '=', userId)
      .execute(),
    loadAdjustments(db, userId),
  ]);
  const tied = new Set<string>([
    ...ious.map((r) => r.id),
    ...settled.map((r) => r.id),
    ...refunds.flatMap((r) => [r.refund_id, r.purchase_id]),
    ...adjustments,
  ]);
  const legs = new Map<string, number>();
  for (const p of postings) {
    legs.set(p.id, (legs.get(p.id) ?? 0) + 1);
    if (p.is_paycheck === 1) tied.add(p.id);
  }
  return entries.filter(
    (e) =>
      (e.kind === 'expense'
        ? e.amountMinor < 0
        : e.kind === 'income' && e.amountMinor > 0) &&
      legs.get(e.id) === 2 &&
      !tied.has(e.id),
  );
}

type Plan = Readonly<{
  rows: Planned[];
  currency: CurrencyCode;
  openedOn: LocalDate;
}>;

async function openingDay(
  db: Db,
  userId: string,
  accountId: string,
  timeZone: string,
): Promise<LocalDate> {
  const opening = await db
    .selectFrom('postings as p')
    .innerJoin('transactions as t', 't.id', 'p.transaction_id')
    .select('t.occurred_on')
    .where('p.user_id', '=', userId)
    .where('p.account_id', '=', accountId)
    .where('t.kind', '=', 'opening')
    .where('t.reverses_id', 'is', null)
    .orderBy('t.occurred_on')
    .executeTakeFirst();
  if (opening !== undefined) return localDate(opening.occurred_on);
  const account = await db
    .selectFrom('accounts')
    .select('created_at')
    .where('user_id', '=', userId)
    .where('id', '=', accountId)
    .executeTakeFirstOrThrow();
  return localDateIn(new Date(account.created_at), timeZone);
}

async function plan(
  db: Db,
  userId: string,
  input: StatementInput,
  now: Date,
): Promise<Plan> {
  const { accountId } = input;
  const { currency } = await statementTarget(db, userId, accountId);
  const rows = z.array(statementRowSchema).parse(input.rows);
  if (rows.some((r) => r.amount.currency !== currency)) {
    throw new RequestProblem(
      400,
      'currency_mismatch',
      `Every amount must be in ${currency}.`,
    );
  }
  const { timeZone } = await readLedgerSettings(db, userId);
  const today = await userToday(db, userId, now);
  const openedOn = await openingDay(db, userId, accountId, timeZone);
  const reconciledOn =
    (await lastReconciled(db, userId)).get(accountId) ?? null;

  const dates = rows.map((r) => r.date).sort();
  const first = addDays(dates[0] ?? today, -STATEMENT_MATCH_DAYS);
  const last = addDays(dates.at(-1) ?? today, STATEMENT_MATCH_DAYS);

  const standing = await loadStanding(db, userId);
  const stored = await loadStatementKeys(db, userId, accountId);
  const kinds = new Map<string, Map<KeyKind, LocalDate[]>>();
  const known: KnownKey[] = stored.map((k) => {
    const at = k.transactionId === null ? null : standing(k.transactionId);
    const entryId = at === null || at.undone ? null : at.id;
    if (entryId !== null) {
      const byKind = kinds.get(entryId) ?? new Map<KeyKind, LocalDate[]>();
      byKind.set(k.kind, [...(byKind.get(k.kind) ?? []), k.rowDate]);
      kinds.set(entryId, byKind);
    }
    return { kind: k.kind, key: k.key, entryId };
  });

  const adjustments = await loadAdjustments(db, userId);
  // An entry with a key for a day the file covers, wherever it is dated now.
  const covered = [...kinds].flatMap(([id, byKind]) =>
    [...byKind.values()].some((days) =>
      days.some((day) => day >= first && day <= last),
    )
      ? [id]
      : [],
  );
  const mine = (
    await accountEntries(db, userId, [accountId], first, last, covered)
  ).filter((e) => e.kind !== 'opening' && !adjustments.has(e.id as never));
  const entries: AccountEntry[] = mine.map((e) => ({
    id: e.id,
    date: e.date,
    amountMinor: e.amountMinor,
    keys: kinds.get(e.id) ?? new Map<KeyKind, LocalDate[]>(),
  }));
  const matched = matchStatement(rows, {
    known,
    entries,
    openedOn,
    reconciledOn,
    today,
  });

  // The other side of a transfer may be logged already, as spending or
  // income of another account.
  const others = await db
    .selectFrom('accounts')
    .select('id')
    .where('user_id', '=', userId)
    .where('system_role', 'is', null)
    .where('archived', '=', 0)
    .where('currency', '=', currency)
    .where('id', '<>', accountId)
    .execute();
  const otherIds = new Set(others.map((a) => a.id));
  const offered = (
    await plainEntries(
      db,
      userId,
      await accountEntries(db, userId, [...otherIds], first, last),
    )
  ).filter(
    // It must not add to this account where its balance is settled.
    (e) =>
      e.date >= openedOn &&
      e.date <= today &&
      (reconciledOn === null || e.date > reconciledOn),
  );
  const open = matched.flatMap(({ match }, index) => {
    const row = rows[index];
    return row !== undefined && match.kind === 'new'
      ? [{ index, date: row.date, amountMinor: -row.amount.amountMinor }]
      : [];
  });
  const pairs = pairByDate(open, offered);
  const offeredById = new Map(offered.map((e) => [e.id, e]));

  const { view } = await loadView(db, userId);
  const uses = lastUses(view.chart, view.ledger, adjustmentEntries(view));
  const hidden = await adjustmentOnlyCategories(db, userId);
  const categories = await db
    .selectFrom('categories')
    .select(['id', 'kind', 'is_paycheck', 'merged_into_id'])
    .where('user_id', '=', userId)
    .execute();
  const byId = new Map(categories.map((c) => [c.id, c]));
  const current = (id: string | null | undefined) => {
    let row = id == null ? undefined : byId.get(id);
    if (row?.merged_into_id != null) row = byId.get(row.merged_into_id);
    return row === undefined || hidden.has(row.id) ? undefined : row;
  };

  const decisions = new Map(input.decisions?.map((d) => [d.row, d]) ?? []);
  const noteOf = new Map(mine.map((e) => [e.id, e]));
  const claimed = new Set<string>();
  const planned = rows.map((source, index): Planned => {
    const item = matched[index] as MatchedRow;
    const { match } = item;
    const decision = decisions.get(index);
    const status =
      match.kind === 'new'
        ? 'new'
        : match.kind === 'left-out'
          ? 'left-out'
          : 'logged';
    const certain = match.kind === 'imported';
    const includable =
      match.kind === 'new' ||
      match.kind === 'probable' ||
      (match.kind === 'left-out' && match.includable);
    let action: StatementPreviewRow['action'] =
      match.kind === 'new' ? 'add' : status === 'logged' ? 'same' : 'skip';
    const asked = decision?.action;
    if (
      (asked === 'add' && includable) ||
      (asked === 'skip' && !certain) ||
      (asked === 'same' && match.kind === 'probable')
    ) {
      action = asked;
    }

    const kind = source.amount.amountMinor < 0 ? 'expense' : 'income';
    const transferAccountId =
      decision?.transferAccountId !== undefined &&
      otherIds.has(decision.transferAccountId)
        ? decision.transferAccountId
        : null;
    let transferEntryId: string | null = null;
    let stale =
      action === 'add' &&
      decision?.transferAccountId !== undefined &&
      transferAccountId === null;
    if (decision?.transferEntryId !== undefined && action === 'add') {
      const chosen = offeredById.get(decision.transferEntryId);
      if (
        chosen !== undefined &&
        chosen.accountId === transferAccountId &&
        chosen.amountMinor === -source.amount.amountMinor &&
        !claimed.has(chosen.id)
      ) {
        claimed.add(chosen.id);
        transferEntryId = chosen.id;
      } else {
        stale = true;
      }
    }

    let category = null as ReturnType<typeof current> | null;
    if (transferAccountId === null) {
      const chosen = current(decision?.categoryId);
      if (chosen?.kind === kind) category = chosen;
      else {
        const found = findLastUse(uses, kind, source.description);
        const suggested = current(found?.use.categoryId);
        // Income is never filed as a paycheck unless the user says so: it
        // would start a cycle.
        if (suggested?.kind === kind && suggested.is_paycheck === 0) {
          category = suggested;
        }
      }
    }
    const entry =
      match.kind === 'imported' || match.kind === 'probable'
        ? noteOf.get(match.entryId)
        : undefined;
    const offerId = pairs.get(index);
    const other = offerId === undefined ? undefined : offeredById.get(offerId);
    const offer: Offer | null =
      other === undefined
        ? null
        : {
            accountId: other.accountId,
            entryId: other.id,
            date: other.date,
            note: other.note,
          };
    return {
      source,
      matched: item,
      stale,
      view: {
        row: index,
        line: source.line,
        date: source.date,
        amount: source.amount,
        description: source.description,
        status,
        certain,
        changed: match.kind === 'probable' && match.changed,
        reason: match.kind === 'left-out' ? match.reason : null,
        includable,
        action,
        entry:
          entry === undefined
            ? null
            : { id: entry.id, date: entry.date, note: entry.note },
        categoryId: category?.id ?? null,
        transferAccountId,
        transferEntryId,
        transferOffer: offer,
        startsCycle: category?.is_paycheck === 1,
      },
    };
  });
  return { rows: planned, currency, openedOn };
}

const uncategorised = (rows: readonly Planned[]) =>
  rows.filter(
    ({ view }) =>
      view.action === 'add' &&
      view.transferAccountId === null &&
      view.categoryId === null,
  ).length;

async function balanceOn(
  db: Db,
  userId: string,
  accountId: string,
  on: LocalDate,
): Promise<number> {
  const row = await db
    .selectFrom('postings as p')
    .innerJoin('transactions as t', 't.id', 'p.transaction_id')
    .select(sql<number>`coalesce(sum(p.amount_minor), 0)`.as('total'))
    .where('p.user_id', '=', userId)
    .where('p.account_id', '=', accountId)
    .where('t.occurred_on', '<=', on)
    .executeTakeFirstOrThrow();
  return row.total;
}

/** What an import of these rows would do. Writes nothing. */
export async function previewStatement(
  db: Kysely<DB>,
  userId: string,
  input: StatementInput,
  now: Date,
): Promise<Pick<StatementPreview, 'rows' | 'counts' | 'closing'>> {
  return db.transaction().execute(async (trx) => {
    const { rows, currency } = await plan(trx, userId, input, now);
    const views = rows.map((r) => r.view);
    let closing: StatementPreview['closing'] = null;
    if (input.closing !== null) {
      const { on, amount } = input.closing;
      let total = await balanceOn(trx, userId, input.accountId, on);
      for (const view of views) {
        if (view.action !== 'add') continue;
        // A transfer taken over keeps the other entry's date.
        const date =
          view.transferEntryId === null
            ? view.date
            : (view.transferOffer?.date ?? view.date);
        if (date <= on) total += view.amount.amountMinor;
      }
      closing = {
        on,
        stated: amount,
        account: money(total, currency),
        difference: money(amount.amountMinor - total, currency),
      };
    }
    const count = (status: StatementPreviewRow['status']) =>
      views.filter((v) => v.status === status).length;
    return {
      rows: views,
      counts: {
        new: count('new'),
        logged: count('logged'),
        leftOut: count('left-out'),
        toAdd: views.filter((v) => v.action === 'add').length,
        uncategorised: uncategorised(rows),
      },
      closing,
    };
  });
}

// Oldest first, and within a day in the file's order, whichever way round
// the file lists its days.
function inLedgerOrder(rows: readonly Planned[]): Planned[] {
  const newestFirst =
    (rows[0]?.source.date ?? '') > (rows.at(-1)?.source.date ?? '');
  const ordered = newestFirst ? [...rows].reverse() : [...rows];
  return ordered.sort((a, b) =>
    a.source.date < b.source.date ? -1 : a.source.date > b.source.date ? 1 : 0,
  );
}

async function record(
  trx: Db,
  userId: string,
  accountId: string,
  { view }: Planned,
  now: Date,
): Promise<Readonly<{ id: string; originalId: string | null }>> {
  const { description, date, amount } = view;
  const note = description === '' ? {} : { note: description };
  const size = money(Math.abs(amount.amountMinor), amount.currency);
  const other = view.transferAccountId;
  if (other !== null) {
    const out = amount.amountMinor < 0;
    const sides = {
      kind: 'transfer' as const,
      fromAccountId: out ? accountId : other,
      toAccountId: out ? other : accountId,
      sent: size,
    };
    const originalId = view.transferEntryId;
    if (originalId === null) {
      const id = await recordTransaction(
        trx,
        userId,
        { ...sides, ...note, occurredOn: date },
        'import',
        now,
      );
      return { id, originalId: null };
    }
    const entry = await trx
      .selectFrom('transactions')
      .select(['occurred_on', 'note'])
      .where('user_id', '=', userId)
      .where('id', '=', originalId)
      .executeTakeFirstOrThrow();
    const tags = await trx
      .selectFrom('transaction_tags')
      .select('tag_id')
      .where('user_id', '=', userId)
      .where('transaction_id', '=', originalId)
      .execute();
    const [, id] = await editTransactionIn(
      trx,
      userId,
      originalId,
      {
        ...sides,
        occurredOn: localDate(entry.occurred_on),
        ...(entry.note === null ? note : { note: entry.note }),
        tagIds: tags.map((t) => t.tag_id),
      },
      now,
    );
    return { id, originalId };
  }
  const id = await recordTransaction(
    trx,
    userId,
    {
      kind: amount.amountMinor < 0 ? 'expense' : 'income',
      accountId,
      amount: size,
      categoryId: view.categoryId ?? '',
      ...note,
      occurredOn: date,
    },
    'import',
    now,
  );
  return { id, originalId: null };
}

/**
 * Writes a confirmed import in one database transaction, after working out
 * again what the ledger has: a preview is not trusted, and confirming twice
 * adds nothing twice.
 */
export async function commitStatement(
  db: Kysely<DB>,
  userId: string,
  input: StatementCommit,
  now: Date,
): Promise<StatementResult> {
  return db.transaction().execute(async (trx) => {
    const { accountId } = input;
    const { rows } = await plan(trx, userId, input, now);
    if (rows.some((r) => r.stale)) {
      throw new RequestProblem(
        409,
        'statement_stale',
        'The ledger changed since the review. Check the rows again.',
      );
    }
    const missing = uncategorised(rows);
    if (missing > 0) {
      throw new RequestProblem(
        400,
        'statement_category_needed',
        `Choose a category for ${String(missing)} rows, or leave them out.`,
      );
    }
    const at = now.toISOString();
    const { remember } = input;
    if (remember !== undefined) {
      const mapping = JSON.stringify({
        mapping: remember.mapping,
        ...(remember.dateOrder === null
          ? {}
          : { dateOrder: remember.dateOrder }),
        ...(remember.decimalMark === null
          ? {}
          : { decimalMark: remember.decimalMark }),
      });
      await trx
        .insertInto('statement_mappings')
        .values({
          user_id: userId,
          account_id: accountId,
          columns_key: remember.columnsKey,
          mapping,
          updated_at: at,
        })
        .onConflict((conflict) =>
          conflict
            .columns(['user_id', 'account_id', 'columns_key'])
            .doUpdateSet({ mapping, updated_at: at }),
        )
        .execute();
    }
    const adding = inLedgerOrder(rows.filter((r) => r.view.action === 'add'));
    const same = rows.filter(
      (r) => r.view.action === 'same' && r.matched.match.kind === 'probable',
    );
    if (adding.length === 0 && same.length === 0) {
      return { importId: null, added: 0, matched: 0 };
    }
    const importId = newId();
    await trx
      .insertInto('statement_imports')
      .values({
        id: importId,
        user_id: userId,
        account_id: accountId,
        created_at: at,
        undone_at: null,
      })
      .execute();
    const remembered = async (row: Planned, transactionId: string) => {
      await saveStatementKey(trx, userId, {
        accountId,
        ...row.matched.key,
        transactionId,
        importId,
        rowDate: row.source.date,
      });
    };
    for (const row of same) {
      const { match } = row.matched;
      if (match.kind === 'probable') await remembered(row, match.entryId);
    }
    for (const row of adding) {
      const { id, originalId } = await record(trx, userId, accountId, row, now);
      await trx
        .insertInto('statement_import_entries')
        .values({
          user_id: userId,
          import_id: importId,
          transaction_id: id,
          original_id: originalId,
        })
        .execute();
      await remembered(row, id);
    }
    return { importId, added: adding.length, matched: same.length };
  });
}

/** The imports that can still be undone, newest first. */
export async function listStatementImports(
  db: Db,
  userId: string,
): Promise<StatementImport[]> {
  const rows = await db
    .selectFrom('statement_imports as i')
    .innerJoin('statement_import_entries as e', 'e.import_id', 'i.id')
    .select([
      'i.id',
      'i.account_id as accountId',
      'i.created_at as createdAt',
      sql<number>`count(*)`.as('entries'),
    ])
    .where('i.user_id', '=', userId)
    .where('i.undone_at', 'is', null)
    .groupBy('i.id')
    .orderBy('i.created_at', 'desc')
    .orderBy('i.id')
    .limit(5)
    .execute();
  return rows;
}

/**
 * Takes an import back in one step: its entries are deleted, and entries it
 * turned into transfers go back to what they were. One changed since stays.
 */
export async function undoStatementImport(
  db: Kysely<DB>,
  userId: string,
  importId: string,
  now: Date,
): Promise<StatementUndo> {
  return db.transaction().execute(async (trx) => {
    const found = await trx
      .selectFrom('statement_imports')
      .select('undone_at')
      .where('user_id', '=', userId)
      .where('id', '=', importId)
      .executeTakeFirst();
    if (found === undefined) {
      throw new RequestProblem(
        404,
        'import_not_found',
        'There is no such import.',
      );
    }
    if (found.undone_at !== null) {
      throw new RequestProblem(
        409,
        'import_already_undone',
        'This import has been undone already.',
      );
    }
    const entries = await trx
      .selectFrom('statement_import_entries')
      .select(['transaction_id as id', 'original_id as originalId'])
      .where('user_id', '=', userId)
      .where('import_id', '=', importId)
      .orderBy(sql`rowid`, 'desc')
      .execute();
    // Read once, not once an entry: a whole ledger each time would take a
    // long import minutes to undo.
    const standing = await loadStanding(trx, userId);
    const reversals = await batchReversal(trx, userId, now);
    let undone = 0;
    let kept = 0;
    // Entries that keep their keys: changed since, or deleted by themselves.
    const remembered = new Set<string>();
    for (const { id, originalId } of entries) {
      const at = standing(id);
      if (at.undone || at.id !== id) {
        if (originalId === null || !at.undone) remembered.add(at.id);
        if (!at.undone) kept += 1;
        continue;
      }
      try {
        if (originalId === null) {
          await reversals.reverse(id);
        } else {
          // It writes entries of its own, so the batch reads days again.
          const [, copy] = await revertTransactionIn(
            trx,
            userId,
            originalId,
            now,
          ).finally(reversals.forgetDays);
          // An earlier import that recorded it still knows it as its own.
          await trx
            .updateTable('statement_import_entries')
            .set({ transaction_id: copy })
            .where('user_id', '=', userId)
            .where('transaction_id', '=', originalId)
            .execute();
        }
        undone += 1;
      } catch (error) {
        // A refund or a repayment hangs on it: the user decides about those.
        if (!isDomainError(error)) throw error;
        kept += 1;
        remembered.add(id);
      }
    }
    // The other keys this import stored are forgotten, so what it took back
    // is new to the next import of the file.
    const keys = await loadStatementKeys(trx, userId);
    for (const key of keys) {
      if (key.importId !== importId) continue;
      if (
        key.transactionId !== null &&
        remembered.has(standing(key.transactionId).id)
      ) {
        continue;
      }
      await trx
        .deleteFrom('statement_keys')
        .where('user_id', '=', userId)
        .where('account_id', '=', key.accountId)
        .where('kind', '=', key.kind)
        .where('key', '=', key.key)
        .execute();
    }
    await trx
      .updateTable('statement_imports')
      .set({ undone_at: now.toISOString() })
      .where('user_id', '=', userId)
      .where('id', '=', importId)
      .execute();
    return { undone, kept };
  });
}
