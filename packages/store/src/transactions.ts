import {
  accountId,
  categoryId,
  dayNetTotals,
  edit,
  entryGroupKeys,
  expense,
  income,
  payeeId,
  balanceAdjustment,
  isRefund,
  reinstate,
  reverse,
  transactionId,
  transfer,
  type Chart,
  type PayeeId,
  type Transaction,
  type TransactionId,
} from '@allotr/core';
import type {
  CreateTransactionBody,
  EditTransactionBody,
  EntryNotice,
  DayOrderView,
  LocalDate,
  MoveTransactionBody,
  TransactionListView,
  TransactionSort,
  TransactionView,
  Funding,
  LocalTime,
} from '@allotr/shared';
import {
  balanceAdjustmentLabel,
  factEventTypes,
  isRank,
  localTime,
  money,
} from '@allotr/shared';
import { sql, type Kysely } from 'kysely';
import type { DB } from './schema.ts';
import { carryAdjustment, loadAdjustments, restoreKey } from './adjustments.ts';
import { carryBillPayment, unlinkedByUndo } from './bill-links.ts';
import { carryRecurring } from './recurring-links.ts';
import { recurringByEntry } from './recurring.ts';
import { decodeBase64Url, encodeBase64Url } from './base64url.ts';
import { atPath, RequestProblem } from './domain-errors.ts';
import {
  refuseIouEdit,
  refuseUndoWithPayments,
  restoreIouRows,
} from './iou-links.ts';
import { moveInDay, type DayCache } from './entry-order.ts';
import {
  entryPayee,
  findOrCreatePayee,
  payeeBook,
  payeeFamily,
} from './payees.ts';
import { appendFactEvent, atomically } from './events.ts';
import {
  carryRefunds,
  refundOfByEntry,
  refuseCrossRevert,
  refuseUndoWithRefunds,
  standingRefunds,
} from './refunds.ts';
import { carryWithdrawalLinks, linkViewsByEntry } from './withdrawal-links.ts';
import { readLedgerSettings } from './ledger-settings.ts';
import { aggregateGroups, aggregateTotals } from './transaction-totals.ts';
import { loadView } from './today.ts';
import { recordImpliedRate, releaseImpliedRate } from './rates.ts';
import {
  choiceOf,
  choicesOfEntry,
  loadCategorySpreads,
  spreadOf,
} from './spread.ts';
import { isUniqueViolation } from './sqlite-errors.ts';
import {
  appendTransaction,
  ensureSystemAccounts,
  loadChart,
  loadLedger,
  newEntry,
  newTransactionId,
  userToday,
  type Db,
  type TransactionSource,
} from './store.ts';

// Recording, listing, undoing and editing entries (FR-L1, FR-L4, FR-X3).
// Every write goes through core's builders inside one database
// transaction, so a refused entry writes nothing. Nothing is updated or
// deleted: undo is a reversal, edit is a reversal plus a new entry, and
// restoring an undone entry records a copy of it.

type Kind = TransactionView['kind'];

function notFound(): RequestProblem {
  return new RequestProblem(
    404,
    'transaction_not_found',
    'There is no such entry.',
  );
}

// ---------------------------------------------------------------- reading

type TransactionRow = {
  id: string;
  kind: string;
  occurred_on: string;
  occurred_time: string | null;
  created_at: string;
  sort_rank: string;
  source: string;
  client: string | null;
  category_id: string | null;
  note: string | null;
  payee_id: string | null;
  funding: string;
  reverses_id: string | null;
  fx_rate_implied: string | null;
  switch_account_id: string | null;
  switch_budget_group: string | null;
};

const transactionColumns = [
  'transactions.id',
  'transactions.kind',
  'transactions.occurred_on',
  'transactions.occurred_time',
  'transactions.created_at',
  'transaction_ranks.sort_rank',
  'transactions.source',
  'transactions.client',
  'transactions.category_id',
  'transactions.note',
  'transactions.payee_id',
  'transactions.funding',
  'transactions.reverses_id',
  'transactions.fx_rate_implied',
  'transactions.switch_account_id',
  'transactions.switch_budget_group',
] as const;

// A user's entries with their place in the day. Every entry has a rank row
// (migration 0014), so the inner join loses none.
function selectEntries(db: Db, userId: string) {
  return db
    .selectFrom('transactions')
    .innerJoin(
      'transaction_ranks',
      'transaction_ranks.transaction_id',
      'transactions.id',
    )
    .select(transactionColumns)
    .where('transactions.user_id', '=', userId);
}

const refundOf = (found: TransactionView['refundOf']) =>
  found === undefined ? {} : { refundOf: found };

const logged = (found: TransactionView['recurring']) =>
  found === undefined ? {} : { recurring: found };

const billDue = (due: string | undefined) =>
  due === undefined ? {} : { billDueOn: due as LocalDate };

// Only said when the entry paid stated amounts: parts, or several bills.
function billShares(
  payments:
    | readonly {
        bill_id: string;
        name: string;
        due_on: string;
        amount_minor: number | null;
        currency: string | null;
      }[]
    | undefined,
): Pick<TransactionView, 'billShares'> {
  const shares = (payments ?? []).flatMap((p) =>
    p.amount_minor === null || p.currency === null
      ? []
      : [
          {
            billId: p.bill_id,
            billName: p.name,
            dueOn: p.due_on as LocalDate,
            amount: money(p.amount_minor, p.currency),
          },
        ],
  );
  return shares.length === 0 ? {} : { billShares: shares };
}

/** Views for transaction rows, with their postings, tags and undo. */
async function views(
  db: Db,
  userId: string,
  rows: readonly TransactionRow[],
): Promise<TransactionView[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const [
    postings,
    tags,
    reversals,
    restores,
    replacements,
    payments,
    links,
    adjustments,
    payees,
    refunds,
    recurring,
    spreads,
  ] = await Promise.all([
    db
      .selectFrom('postings')
      .innerJoin('accounts', 'accounts.id', 'postings.account_id')
      .select([
        'postings.transaction_id',
        'postings.account_id',
        'postings.amount_minor',
        'postings.currency',
        'postings.category_id',
        'postings.spread_choice',
        'accounts.system_role',
      ])
      .where('postings.user_id', '=', userId)
      .where('postings.transaction_id', 'in', ids)
      .orderBy('postings.transaction_id')
      .orderBy('postings.position')
      .execute(),
    db
      .selectFrom('transaction_tags')
      .select(['transaction_id', 'tag_id'])
      .where('user_id', '=', userId)
      .where('transaction_id', 'in', ids)
      .orderBy('tag_id')
      .execute(),
    db
      .selectFrom('transactions')
      .select(['id', 'reverses_id'])
      .where('user_id', '=', userId)
      .where('reverses_id', 'in', ids)
      .execute(),
    db
      .selectFrom('transactions')
      .select(['id', 'idempotency_key'])
      .where('user_id', '=', userId)
      .where('idempotency_key', 'in', ids.map(restoreKey))
      .execute(),
    db
      .selectFrom('transaction_replacements')
      .select(['replacement_id', 'original_id'])
      .where('user_id', '=', userId)
      .where((eb) =>
        eb.or([eb('replacement_id', 'in', ids), eb('original_id', 'in', ids)]),
      )
      .execute(),
    db
      .selectFrom('bill_payments')
      .innerJoin('bills', 'bills.id', 'bill_payments.bill_id')
      .select([
        'bill_payments.transaction_id',
        'bill_payments.bill_id',
        'bill_payments.due_on',
        'bill_payments.amount_minor',
        'bill_payments.currency',
        'bills.name',
      ])
      .where('bill_payments.user_id', '=', userId)
      .where('bill_payments.transaction_id', 'in', ids)
      .where((eb) => eb.not(unlinkedByUndo))
      .orderBy('bill_payments.due_on')
      .orderBy('bills.name')
      .orderBy('bill_payments.id')
      .execute(),
    linkViewsByEntry(db, userId, ids),
    loadAdjustments(db, userId),
    payeeBook(db, userId),
    refundOfByEntry(db, userId, ids),
    recurringByEntry(db, userId, ids),
    loadCategorySpreads(db, userId),
  ]);
  const group = <T extends { transaction_id: string }>(items: T[]) => {
    const map = new Map<string, T[]>();
    for (const item of items) {
      map.set(item.transaction_id, [
        ...(map.get(item.transaction_id) ?? []),
        item,
      ]);
    }
    return map;
  };
  const legs = group(postings);
  const tagsOf = group(tags);
  const undoneBy = new Map(reversals.map((r) => [r.reverses_id, r.id]));
  const restoredBy = new Map(restores.map((r) => [r.idempotency_key, r.id]));
  const replaces = new Map(
    replacements.map((r) => [r.replacement_id, r.original_id]),
  );
  const replacedBy = new Map(
    replacements.map((r) => [r.original_id, r.replacement_id]),
  );
  const paid = new Map<string | null, typeof payments>();
  for (const payment of payments) {
    const found = paid.get(payment.transaction_id);
    if (found === undefined) paid.set(payment.transaction_id, [payment]);
    else found.push(payment);
  }

  const adjusts = (id: string) => adjustments.has(transactionId(id));
  // Money that was never in the daily number, and a bill's payment, whose
  // reserve already left it, are not spread whatever their category says.
  const lineSpread = (
    row: (typeof rows)[number],
    line: (typeof postings)[number],
  ) => {
    if (line.system_role !== 'expenses' || line.category_id === null) return {};
    const { spread, spreadChoice } = spreadOf(
      choiceOf(line.spread_choice),
      row.funding !== 'outside' &&
        !paid.has(row.id) &&
        !adjusts(row.id) &&
        spreads(line.category_id),
    );
    return {
      ...(spread ? { spread: true as const } : {}),
      ...(spreadChoice === undefined ? {} : { spreadChoice }),
    };
  };
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind as Kind,
    occurredOn: row.occurred_on as LocalDate,
    occurredTime: row.occurred_time as TransactionView['occurredTime'],
    createdAt: row.created_at,
    sortRank: row.sort_rank,
    source: (row.client ?? row.source) as TransactionView['source'],
    ...(adjusts(row.id) ? { adjustment: true as const } : {}),
    categoryId: adjusts(row.id) ? null : row.category_id,
    note: row.note,
    payee: entryPayee(payees, row.payee_id),
    funding: row.funding as TransactionView['funding'],
    postings: (legs.get(row.id) ?? []).map((p) => ({
      accountId: p.account_id,
      systemRole:
        p.system_role as TransactionView['postings'][number]['systemRole'],
      amount: { amountMinor: p.amount_minor, currency: p.currency },
      categoryId: adjusts(row.id) ? null : p.category_id,
      ...lineSpread(row, p),
    })) as TransactionView['postings'],
    reversesId: row.reverses_id,
    reversedById: undoneBy.get(row.id) ?? null,
    restoredById: restoredBy.get(restoreKey(row.id)) ?? null,
    replacesId: replaces.get(row.id) ?? null,
    replacedById: replacedBy.get(row.id) ?? null,
    impliedRate: row.fx_rate_implied as TransactionView['impliedRate'],
    budgetSwitch:
      row.switch_account_id === null
        ? null
        : {
            accountId: row.switch_account_id,
            budgetGroup: row.switch_budget_group as 'on' | 'off',
          },
    tagIds: (tagsOf.get(row.id) ?? []).map((t) => t.tag_id),
    billId: paid.get(row.id)?.[0]?.bill_id ?? null,
    billName: paid.get(row.id)?.[0]?.name ?? null,
    ...billDue(paid.get(row.id)?.[0]?.due_on),
    ...billShares(paid.get(row.id)),
    withdrawalLinks: links.get(row.id) ?? [],
    ...refundOf(refunds.get(row.id)),
    ...logged(recurring.get(row.id)),
  }));
}

export async function viewsByIds(
  db: Db,
  userId: string,
  ids: readonly string[],
): Promise<TransactionView[]> {
  const rows = await selectEntries(db, userId)
    .where('transactions.id', 'in', ids)
    .execute();
  const found = await views(db, userId, rows);
  return ids.flatMap((id) => found.filter((view) => view.id === id));
}

export async function getTransaction(
  db: Db,
  userId: string,
  id: string,
): Promise<TransactionView> {
  const [view] = await viewsByIds(db, userId, [id]);
  if (view === undefined) throw notFound();
  return view;
}

export type ListFilter = Readonly<{
  from?: LocalDate | undefined;
  to?: LocalDate | undefined;
  fromEntry?: string | undefined;
  beforeEntry?: string | undefined;
  accountId?: readonly string[] | undefined;
  categoryId?: readonly string[] | undefined;
  tagId?: string | undefined;
  q?: string | undefined;
  payee?: string | undefined;
  type?: 'expense' | 'income' | 'transfer' | undefined;
  undone?: 'show' | 'hide' | undefined;
  group?: 'none' | 'day' | 'category' | undefined;
  sort?: TransactionSort | undefined;
  limit: number;
  cursor?: string | undefined;
}>;

// Date orders page on (date, place in the day, id); amount orders add the
// entry's size in front, as text.
type Cursor = readonly string[];

const amountOrders = new Set<TransactionSort>(['amount-desc', 'amount-asc']);

function encodeCursor(row: SortedRow, sort: TransactionSort): string {
  const tail = [row.occurred_on, row.sort_rank, row.id];
  const cursor: Cursor = amountOrders.has(sort)
    ? [String(row.sort_amount), ...tail]
    : tail;
  return encodeBase64Url(JSON.stringify(cursor));
}

function decodeCursor(text: string, sort: TransactionSort): Cursor {
  try {
    const value: unknown = JSON.parse(decodeBase64Url(text));
    const parts = amountOrders.has(sort) ? 4 : 3;
    if (
      Array.isArray(value) &&
      value.length === parts &&
      value.every((part) => typeof part === 'string') &&
      // Cursors from before entries had ranks held a timestamp here.
      isRank(value[parts - 2] ?? '') &&
      (parts === 3 || /^\d+$/.test(value[0] ?? ''))
    ) {
      return value;
    }
  } catch {
    // Reported below.
  }
  throw new RequestProblem(
    400,
    'invalid_cursor',
    'The page cursor is invalid.',
  );
}

// The category, its subcategories and every category merged into them.
async function categoryFamily(
  db: Db,
  userId: string,
  ids: readonly string[],
): Promise<string[]> {
  const rows = await db
    .selectFrom('categories')
    .select(['id', 'parent_id', 'merged_into_id'])
    .where('user_id', '=', userId)
    .execute();
  for (const id of ids) {
    if (!rows.some((row) => row.id === id)) {
      throw new RequestProblem(
        404,
        'category_not_found',
        'There is no such category.',
      );
    }
  }
  const family = new Set(ids);
  for (const row of rows) {
    if (row.parent_id !== null && ids.includes(row.parent_id)) {
      family.add(row.id);
    }
  }
  for (const row of rows) {
    if (row.merged_into_id !== null && family.has(row.merged_into_id)) {
      family.add(row.id);
    }
  }
  return [...family];
}

async function checkTagExists(
  db: Db,
  userId: string,
  id: string,
): Promise<void> {
  const row = await db
    .selectFrom('tags')
    .select('id')
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (row === undefined) {
    throw new RequestProblem(404, 'tag_not_found', 'There is no such tag.');
  }
}

// Payees whose name now (a merge followed) matches a search.
const named = (userId: string, pattern: string) =>
  sql`select p.id from payees as p left join payees as now on now.id = p.merged_into_id where p.user_id = ${userId} and coalesce(now.name, p.name) like ${pattern} escape '\\'`;

/** Entries newest first, by date, then time of entry, then ID. */
// The entries a filter matches, before paging.
async function matching(db: Db, userId: string, filter: ListFilter) {
  const adjustments = [...(await loadAdjustments(db, userId))];
  let query = selectEntries(db, userId);
  if (filter.from !== undefined) {
    query = query.where('transactions.occurred_on', '>=', filter.from);
  }
  if (filter.to !== undefined)
    query = query.where('transactions.occurred_on', '<=', filter.to);
  // A paycheck cuts its day (ADR 0039): bound by an entry's place in its day.
  for (const [id, op] of [
    [filter.fromEntry, '>='],
    [filter.beforeEntry, '<'],
  ] as const) {
    if (id === undefined) continue;
    const place = await db
      .selectFrom('transaction_ranks')
      .select(['occurred_on', 'sort_rank'])
      .where('user_id', '=', userId)
      .where('transaction_id', '=', id)
      .executeTakeFirst();
    if (place === undefined) throw notFound();
    query = query.where(
      sql<boolean>`(transactions.occurred_on, transaction_ranks.sort_rank) ${sql.raw(op)} (${place.occurred_on}, ${place.sort_rank})`,
    );
  }
  if (filter.accountId !== undefined) {
    const accounts = filter.accountId;
    query = query.where((eb) =>
      eb.or([
        eb('switch_account_id', 'in', accounts),
        // A list built once. As `exists` per entry, SQLite would walk every
        // posting of the account each time.
        eb(
          'transactions.id',
          'in',
          eb
            .selectFrom('postings')
            .select('postings.transaction_id')
            .where('postings.user_id', '=', userId)
            .where('postings.account_id', 'in', accounts),
        ),
      ]),
    );
  }
  // A split's lines are on its postings; a transfer's category only on
  // the entry itself.
  if (filter.categoryId !== undefined) {
    const family = await categoryFamily(db, userId, filter.categoryId);
    query = query.where('transactions.id', 'not in', adjustments);
    query = query.where((eb) =>
      eb.or([
        eb('category_id', 'in', family),
        eb.exists(
          eb
            .selectFrom('postings')
            .select('postings.id')
            .whereRef('postings.transaction_id', '=', 'transactions.id')
            .where('postings.user_id', '=', userId)
            .where('postings.category_id', 'in', family),
        ),
      ]),
    );
  }
  // Undos are stored without tags or a note, so they match through the
  // entry they undo; account and category are copied onto them already.
  if (filter.tagId !== undefined) {
    await checkTagExists(db, userId, filter.tagId);
    const tag = filter.tagId;
    query = query.where((eb) =>
      eb.exists(
        eb
          .selectFrom('transaction_tags')
          .select('transaction_tags.tag_id')
          .where('transaction_tags.user_id', '=', userId)
          .where('transaction_tags.tag_id', '=', tag)
          .where((inner) =>
            inner.or([
              inner(
                'transaction_tags.transaction_id',
                '=',
                inner.ref('transactions.id'),
              ),
              inner(
                'transaction_tags.transaction_id',
                '=',
                inner.ref('transactions.reverses_id'),
              ),
            ]),
          ),
      ),
    );
  }
  // An edit's earlier version and its undo are history, not deletes: they
  // are listed in neither view, only reached from the entry.
  query = query.where((eb) =>
    eb.not(
      eb.exists(
        eb
          .selectFrom('transaction_replacements as replaced')
          .select('replaced.original_id')
          .where('replaced.user_id', '=', userId)
          .where((inner) =>
            inner.or([
              inner('replaced.original_id', '=', inner.ref('transactions.id')),
              inner(
                'replaced.original_id',
                '=',
                inner.ref('transactions.reverses_id'),
              ),
            ]),
          ),
      ),
    ),
  );
  if (filter.undone === 'hide') {
    query = query.where((eb) =>
      eb.and([
        eb('kind', '!=', 'reversal'),
        eb.not(
          eb.exists(
            eb
              .selectFrom('transactions as undo')
              .select('undo.id')
              .where('undo.user_id', '=', userId)
              .whereRef('undo.reverses_id', '=', 'transactions.id'),
          ),
        ),
      ]),
    );
  }
  if (filter.q !== undefined) {
    const pattern = `%${filter.q.replace(/[\\%_]/g, '\\$&')}%`;
    // An adjustment has no category to read, so it is found by its label.
    const labelled = balanceAdjustmentLabel
      .toLowerCase()
      .includes(filter.q.toLowerCase());
    query = query.where((eb) =>
      eb.or([
        ...(labelled ? [eb('transactions.id', 'in', adjustments)] : []),
        sql<boolean>`transactions.note like ${pattern} escape '\\'`,
        sql<boolean>`transactions.payee_id in (${named(userId, pattern)})`,
        eb.exists(
          eb
            .selectFrom('transactions as original')
            .select('original.id')
            .whereRef('original.id', '=', 'transactions.reverses_id')
            .where('original.user_id', '=', userId)
            .where(
              sql<boolean>`(original.note like ${pattern} escape '\\' or original.payee_id in (${named(userId, pattern)}))`,
            ),
        ),
      ]),
    );
  }
  // The ids the payee report counts under this name, so "same payee" lists
  // exactly the entries counted under it. Notes are not looked at.
  if (filter.payee !== undefined) {
    const family = await payeeFamily(db, userId, filter.payee);
    query = query.where((eb) =>
      family.length === 0
        ? eb.val(false)
        : eb.or([
            eb('transactions.payee_id', 'in', family),
            eb.exists(
              eb
                .selectFrom('transactions as original')
                .select('original.id')
                .whereRef('original.id', '=', 'transactions.reverses_id')
                .where('original.user_id', '=', userId)
                .where('original.payee_id', 'in', family),
            ),
          ]),
    );
  }
  // Spending and income are read from the postings, as `totals` reads
  // them, so the types' spent figures add up to the unfiltered one. An
  // undo posts the same legs negated, so it matches with its entry.
  if (filter.type === 'transfer') {
    query = query.where((eb) =>
      eb.or([
        eb('kind', '=', 'transfer'),
        eb.exists(
          eb
            .selectFrom('transactions as original')
            .select('original.id')
            .whereRef('original.id', '=', 'transactions.reverses_id')
            .where('original.user_id', '=', userId)
            .where('original.kind', '=', 'transfer'),
        ),
      ]),
    );
  } else if (filter.type !== undefined) {
    const role = filter.type === 'expense' ? 'expenses' : 'income';
    // An adjustment is neither spending nor income.
    query = query.where('transactions.id', 'not in', adjustments);
    query = query.where((eb) =>
      eb.exists(
        eb
          .selectFrom('postings')
          .innerJoin('accounts', 'accounts.id', 'postings.account_id')
          .select('postings.id')
          .whereRef('postings.transaction_id', '=', 'transactions.id')
          .where('postings.user_id', '=', userId)
          .where('accounts.user_id', '=', userId)
          .where('accounts.system_role', '=', role),
      ),
    );
  }
  return query;
}

type SortedRow = TransactionRow & { sort_amount: number };

// The entry's size: its largest posting magnitude, in minor units.
const sizeOf = sql<number>`coalesce((select max(abs(p.amount_minor)) from postings p where p.transaction_id = transactions.id), 0)`;

export async function listTransactions(
  db: Db,
  userId: string,
  filter: ListFilter,
  now: Date,
): Promise<TransactionListView> {
  const sort = filter.sort ?? 'date-desc';
  const matched = await matching(db, userId, filter);
  let query = matched.select(sizeOf.as('sort_amount'));
  const ascending = sort === 'date-asc';
  if (filter.cursor !== undefined) {
    const cursor = decodeCursor(filter.cursor, sort);
    const [amount, occurredOn, sortRank, id] =
      cursor.length === 4 ? cursor : [undefined, ...cursor];
    const after = ascending
      ? sql<boolean>`(transactions.occurred_on, transaction_ranks.sort_rank, transactions.id) > (${occurredOn}, ${sortRank}, ${id})`
      : sql<boolean>`(transactions.occurred_on, transaction_ranks.sort_rank, transactions.id) < (${occurredOn}, ${sortRank}, ${id})`;
    if (amount === undefined) {
      query = query.where(after);
    } else {
      const amountAfter =
        sort === 'amount-desc'
          ? sql<boolean>`${sizeOf} < ${Number(amount)}`
          : sql<boolean>`${sizeOf} > ${Number(amount)}`;
      query = query.where(
        sql<boolean>`(${amountAfter} or (${sizeOf} = ${Number(amount)} and ${after}))`,
      );
    }
  }
  if (amountOrders.has(sort)) {
    query = query.orderBy(sizeOf, sort === 'amount-asc' ? 'asc' : 'desc');
  }
  const direction = ascending ? 'asc' : 'desc';
  const rows = (await query
    .orderBy('transactions.occurred_on', direction)
    .orderBy('transaction_ranks.sort_rank', direction)
    .orderBy('transactions.id', direction)
    .limit(filter.limit + 1)
    .execute()) as SortedRow[];
  const pageRows = rows.slice(0, filter.limit);
  const page = await views(db, userId, pageRows);
  const lastRow = pageRows.at(-1);
  const grouping = filter.group ?? 'none';
  const ids = matched.clearSelect().select('transactions.id');
  const adjustments = [...(await loadAdjustments(db, userId))];
  const [dayTotals, totals, groups, chart] = await Promise.all([
    dayTotalsFor(db, userId, filter, page, now),
    aggregateTotals(db, userId, ids, adjustments),
    grouping === 'none'
      ? Promise.resolve([])
      : aggregateGroups(db, userId, ids, grouping, adjustments),
    grouping === 'none' ? Promise.resolve(undefined) : loadChart(db, userId),
  ]);
  return {
    transactions: page.map((view) => ({
      ...view,
      groupKeys:
        chart === undefined || grouping === 'none'
          ? []
          : entryGroupKeys(
              chart,
              {
                occurredOn: view.occurredOn,
                adjustment: view.adjustment,
                categoryId:
                  view.categoryId === null ? null : categoryId(view.categoryId),
                postings: view.postings.map((posting) => ({
                  accountId: accountId(posting.accountId),
                  amount: posting.amount,
                  categoryId:
                    posting.categoryId === null
                      ? null
                      : categoryId(posting.categoryId),
                })),
              },
              grouping,
            ),
    })),
    nextCursor:
      rows.length > filter.limit && lastRow !== undefined
        ? encodeCursor(lastRow, sort)
        : null,
    dayTotals,
    totals,
    groups,
  };
}

/**
 * The net total of every matching entry on each day the page shows, not
 * only the entries on this page, so a day split across pages still shows
 * its whole total (spec §11.2).
 */
async function dayTotalsFor(
  db: Db,
  userId: string,
  filter: ListFilter,
  page: readonly TransactionView[],
  now: Date,
): Promise<TransactionListView['dayTotals']> {
  const days = [...new Set(page.map((view) => view.occurredOn))];
  if (days.length === 0) return [];
  const [rows, { view }, today] = await Promise.all([
    (await matching(db, userId, filter))
      .where('transactions.occurred_on', 'in', days)
      .execute(),
    loadView(db, userId),
    userToday(db, userId, now),
  ]);
  const matched = new Set(rows.map((row) => row.id));
  return dayNetTotals(
    view,
    view.ledger.filter((entry) => matched.has(entry.id)),
    today,
    // Only the filtered accounts' own postings count; none, the whole ledger.
    filter.accountId?.map(accountId),
  ).map((total) => ({
    date: total.date,
    net: total.net,
    missingRates: [...total.missingRates],
  }));
}

// ---------------------------------------------------------------- writing

const categoryKinds = {
  expense: 'expense',
  income: 'income',
  transfer: 'transfer',
} as const;

// The category an entry is filed under. A merged category files under the
// one it was merged into, so a queued offline entry still lands.
export async function resolveCategory(
  db: Db,
  userId: string,
  id: string,
  kind: keyof typeof categoryKinds,
): Promise<string> {
  const row = await db
    .selectFrom('categories as c')
    .leftJoin('categories as target', 'target.id', 'c.merged_into_id')
    .select([
      sql<string>`coalesce(target.id, c.id)`.as('id'),
      sql<string>`coalesce(target.kind, c.kind)`.as('kind'),
    ])
    .where('c.user_id', '=', userId)
    .where('c.id', '=', id)
    .executeTakeFirst();
  if (row?.kind !== categoryKinds[kind]) {
    throw new RequestProblem(
      400,
      'invalid_category',
      `Choose one of your ${categoryKinds[kind]} categories.`,
    );
  }
  return row.id;
}

export async function checkTags(
  db: Db,
  userId: string,
  tagIds: readonly string[],
): Promise<string[]> {
  const unique = [...new Set(tagIds)];
  if (unique.length === 0) return unique;
  const found = await db
    .selectFrom('tags')
    .select('id')
    .where('user_id', '=', userId)
    .where('id', 'in', unique)
    .execute();
  if (found.length !== unique.length) {
    throw new RequestProblem(
      400,
      'unknown_tag',
      'One of the tags does not exist.',
    );
  }
  return unique;
}

function currenciesOf(body: EditTransactionBody) {
  return body.kind === 'transfer'
    ? [body.sent.currency, ...(body.received ? [body.received.currency] : [])]
    : [
        body.amount.currency,
        ...(body.foreignAmount ? [body.foreignAmount.currency] : []),
      ];
}

/** Builds (but does not store) the entry a request describes. */
async function build(
  db: Db,
  userId: string,
  body: EditTransactionBody,
  now: Date,
  // The time to record while entry times are off (ADR 0025 decision 8):
  // none for a new entry, an import's own, or the time the replaced entry
  // already has.
  timeWhenOff: LocalTime | null = null,
  // An expense or income with no category is a balance adjustment's: kept
  // by an edit of one, and brought in by an import.
  asAdjustment = false,
  // The payee of the entry an edit replaces, kept when the body names none.
  keptPayee: PayeeId | null = null,
  // What was chosen in the entry an edit replaces, by category, kept when the
  // body does not say.
  keptSpread: ReadonlyMap<string, boolean> = new Map(),
): Promise<{
  transaction: Transaction;
  chart: Chart;
  tagIds: string[];
  funding: Funding | undefined;
}> {
  const chart = await ensureSystemAccounts(
    db,
    userId,
    await loadChart(db, userId),
    currenciesOf(body),
    now,
  );
  const tagIds = await checkTags(db, userId, body.tagIds ?? []);
  // The request's time counts only when the user has entry times on, so a
  // client that always sends one (such as a chat parser) follows the setting.
  const { entryTimes } = await readLedgerSettings(db, userId);
  const entry = newEntry(
    now,
    body.occurredOn ?? (await userToday(db, userId, now)),
    body.note,
    entryTimes === 'off' ? timeWhenOff : (body.occurredTime ?? null),
  );
  if (body.kind === 'transfer') {
    const category =
      body.categoryId === undefined
        ? null
        : await resolveCategory(db, userId, body.categoryId, 'transfer');
    const transaction = transfer(chart, entry, {
      fromId: accountId(body.fromAccountId),
      toId: accountId(body.toAccountId),
      sent: body.sent,
      ...(body.received === undefined ? {} : { received: body.received }),
      categoryId: category === null ? null : categoryId(category),
    });
    return { transaction, chart, tagIds, funding: undefined };
  }
  if (
    asAdjustment &&
    body.categoryId === undefined &&
    body.lines === undefined
  ) {
    if (typeof body.payee === 'string') {
      throw new RequestProblem(
        400,
        'adjustment_has_no_payee',
        'A balance adjustment has no payee. Choose a category first.',
      );
    }
    if (body.amount.amountMinor <= 0 || body.foreignAmount !== undefined) {
      throw new RequestProblem(
        400,
        'invalid_category',
        `Choose one of your ${body.kind} categories.`,
      );
    }
    const sign = body.kind === 'expense' ? -1 : 1;
    const transaction = balanceAdjustment(chart, entry, {
      accountId: accountId(body.accountId),
      difference: money(sign * body.amount.amountMinor, body.amount.currency),
    });
    return { transaction, chart, tagIds, funding: undefined };
  }
  const payee =
    body.payee === undefined
      ? keptPayee
      : body.payee === null
        ? null
        : payeeId(await findOrCreatePayee(db, userId, body.payee, now));
  const make = body.kind === 'expense' ? expense : income;
  const kind = body.kind;
  // Outside money was never in the daily number to begin with.
  const byCategory = await loadCategorySpreads(db, userId);
  const spreads = (category: string, line?: boolean | null) => {
    if (body.kind !== 'expense') return {};
    const said = line === undefined ? body.spread : line;
    return spreadOf(
      said === undefined ? keptSpread.get(category) : said,
      body.funding !== 'outside' && byCategory(category),
    );
  };
  const only =
    body.lines === undefined
      ? await resolveCategory(db, userId, body.categoryId ?? '', kind)
      : null;
  const side =
    body.lines === undefined || only !== null
      ? {
          categoryId: categoryId(only ?? ''),
          ...spreads(only ?? ''),
        }
      : {
          lines: await Promise.all(
            body.lines.map(async (line, index) => {
              try {
                const id = await resolveCategory(
                  db,
                  userId,
                  line.categoryId,
                  kind,
                );
                return {
                  categoryId: categoryId(id),
                  amount: line.amount,
                  ...spreads(id, line.spread),
                };
              } catch (error) {
                if (!(error instanceof RequestProblem)) throw error;
                throw atPath(error, `/lines/${String(index)}/categoryId`);
              }
            }),
          ),
        };
  const transaction = make(
    chart,
    { ...entry, payeeId: payee },
    {
      accountId: accountId(body.accountId),
      amount: body.amount,
      ...side,
      ...(body.foreignAmount === undefined
        ? {}
        : { foreignAmount: body.foreignAmount }),
    },
  );
  return {
    transaction,
    chart,
    tagIds,
    funding: body.kind === 'expense' ? body.funding : undefined,
  };
}

/** The funding of a stored entry; `own` for one that is not an expense. */
async function fundingOf(db: Db, userId: string, id: string): Promise<Funding> {
  const row = await db
    .selectFrom('transactions')
    .select('funding')
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .executeTakeFirst();
  return row?.funding === 'outside' ? 'outside' : 'own';
}

/** The payee id a stored entry has, if any. */
async function payeeOf(
  db: Db,
  userId: string,
  id: string,
): Promise<PayeeId | null> {
  const row = await db
    .selectFrom('transactions')
    .select('payee_id')
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .executeTakeFirst();
  const stored = row?.payee_id ?? null;
  return stored === null ? null : payeeId(stored);
}

/** The time of day a stored entry has, if any. */
async function timeOf(
  db: Db,
  userId: string,
  id: string,
): Promise<LocalTime | null> {
  const row = await db
    .selectFrom('transactions')
    .select('occurred_time')
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .executeTakeFirst();
  const time = row?.occurred_time ?? null;
  return time === null ? null : localTime(time);
}

/** Stores a built entry and its tags inside the caller's transaction. */
export async function storeTransaction(
  db: Db,
  userId: string,
  transaction: Transaction,
  tagIds: readonly string[],
  idempotencyKey: string | null,
  source: TransactionSource,
  placeAfter?: TransactionId,
  funding?: Funding,
  days?: DayCache,
): Promise<void> {
  await appendTransaction(db, userId, transaction, {
    source,
    idempotencyKey,
    ...(placeAfter === undefined ? {} : { placeAfter }),
    ...(funding === undefined ? {} : { funding }),
    ...(days === undefined ? {} : { days }),
  });
  if (transaction.reversesId !== null) {
    await releaseImpliedRate(db, userId, transaction.reversesId);
  } else {
    await recordImpliedRate(
      db,
      userId,
      transaction,
      new Date(transaction.createdAt),
    );
  }
  if (tagIds.length === 0) return;
  // Rows and event commit together, even if `db` is not yet in a transaction.
  await atomically(db, async (trx) => {
    await trx
      .insertInto('transaction_tags')
      .values(
        tagIds.map((tagId) => ({
          user_id: userId,
          transaction_id: transaction.id,
          tag_id: tagId,
        })),
      )
      .execute();
    await appendFactEvent(
      trx,
      userId,
      factEventTypes.tagged,
      { transactionId: transaction.id, tagIds: [...tagIds] },
      new Date(transaction.createdAt),
    );
  });
}

/** Builds and stores an entry inside the caller's database transaction. */
export async function recordTransaction(
  db: Db,
  userId: string,
  body: CreateTransactionBody,
  source: TransactionSource,
  now: Date,
  placeAfter?: TransactionId,
  asAdjustment = false,
  // For a write no person typed: its derived id and idempotency key.
  derived?: Readonly<{ id: string; key: string }>,
): Promise<string> {
  const built = await build(
    db,
    userId,
    body,
    now,
    source === 'import' ? (body.occurredTime ?? null) : null,
    asAdjustment,
  );
  const { tagIds, funding } = built;
  const transaction =
    derived === undefined
      ? built.transaction
      : { ...built.transaction, id: transactionId(derived.id) };
  await storeTransaction(
    db,
    userId,
    transaction,
    tagIds,
    derived?.key ?? null,
    source,
    placeAfter,
    funding,
  );
  return transaction.id;
}

export async function byIdempotencyKey(
  db: Db,
  userId: string,
  key: string,
): Promise<TransactionView | undefined> {
  const row = await db
    .selectFrom('transactions')
    .select('id')
    .where('user_id', '=', userId)
    .where('idempotency_key', '=', key)
    .executeTakeFirst();
  return row === undefined ? undefined : getTransaction(db, userId, row.id);
}

/**
 * Records an entry. With an idempotency key, a repeat returns the entry
 * the key first created instead of recording another (docs/domain.md
 * "Edge cases": offline entries arriving late).
 */
export async function createTransaction(
  db: Kysely<DB>,
  userId: string,
  body: CreateTransactionBody,
  idempotencyKey: string | undefined,
  now: Date,
): Promise<{ transaction: TransactionView; replayed: boolean }> {
  const key = idempotencyKey ?? null;
  try {
    const id = await db.transaction().execute(async (trx) => {
      if (key !== null) {
        const earlier = await byIdempotencyKey(trx, userId, key);
        if (earlier !== undefined) return null;
      }
      const { transaction, tagIds, funding } = await build(
        trx,
        userId,
        body,
        now,
      );
      await storeTransaction(
        trx,
        userId,
        transaction,
        tagIds,
        key,
        'api',
        undefined,
        funding,
      );
      return transaction.id;
    });
    if (id !== null) {
      return {
        transaction: await getTransaction(db, userId, id),
        replayed: false,
      };
    }
  } catch (error) {
    // A concurrent request with the same key won the race.
    if (key === null || !isUniqueViolation(error)) throw error;
  }
  const earlier =
    key === null ? undefined : await byIdempotencyKey(db, userId, key);
  if (earlier === undefined) throw notFound();
  return { transaction: earlier, replayed: true };
}

/** Stores the reversal of an entry inside the caller's transaction. */
export async function insertReversal(
  db: Db,
  userId: string,
  id: string,
  note: string | undefined,
  now: Date,
  /** Set by a change that records a new version and carries the refunds. */
  carriesRefunds = false,
): Promise<string> {
  if (!carriesRefunds) await refuseUndoWithRefunds(db, userId, id);
  await refuseUndoWithPayments(db, userId, id);
  const chart = await loadChart(db, userId);
  const ledger = await loadLedger(db, userId, chart);
  const reversal = reverse(chart, ledger, transactionId(id), {
    id: newTransactionId(),
    createdAt: now.toISOString(),
    note: note ?? null,
  });
  await storeTransaction(db, userId, reversal, [], null, 'api');
  return reversal.id;
}

/**
 * `insertReversal` for many entries in the caller's database transaction:
 * the ledger and each day are read once. The same checks apply to each
 * entry. Entries must have stood when this was made. After writing entries
 * any other way, call `forgetDays`.
 */
export async function batchReversal(
  trx: Db,
  userId: string,
  now: Date,
): Promise<
  Readonly<{
    reverse: (id: string) => Promise<void>;
    forgetDays: () => void;
  }>
> {
  const chart = await loadChart(trx, userId);
  const ledger = await loadLedger(trx, userId, chart);
  const byId = new Map(ledger.map((t) => [t.id as string, t]));
  const refunds = await standingRefunds(trx, userId);
  const days: DayCache = new Map();
  const reverseOne = async (id: string) => {
    if (refunds.hasAny(id)) throw refunds.refusal();
    await refuseUndoWithPayments(trx, userId, id);
    const original = byId.get(id);
    const reversal = reverse(
      chart,
      original === undefined ? [] : [original],
      transactionId(id),
      { id: newTransactionId(), createdAt: now.toISOString(), note: null },
    );
    await storeTransaction(
      trx,
      userId,
      reversal,
      [],
      null,
      'api',
      undefined,
      undefined,
      days,
    );
    refunds.undone(id);
  };
  return {
    reverse: reverseOne,
    forgetDays: () => {
      days.clear();
    },
  };
}

/** Undoes an entry with a reversal that carries its date (FR-L4). */
export async function reverseTransaction(
  db: Kysely<DB>,
  userId: string,
  id: string,
  note: string | undefined,
  now: Date,
): Promise<TransactionView> {
  const reversalId = await db
    .transaction()
    .execute((trx) => insertReversal(trx, userId, id, note, now));
  return getTransaction(db, userId, reversalId);
}

/**
 * Brings back an undone entry as a copy with the same date, category,
 * note, tags and postings.
 */
export async function restoreTransaction(
  db: Kysely<DB>,
  userId: string,
  id: string,
  now: Date,
): Promise<TransactionView> {
  const key = restoreKey(id);
  const copyId = await db.transaction().execute(async (trx) => {
    const earlier = await byIdempotencyKey(trx, userId, key);
    if (earlier !== undefined) {
      throw new RequestProblem(
        409,
        'already_restored',
        'This entry has already been restored.',
      );
    }
    const chart = await loadChart(trx, userId);
    const ledger = await loadLedger(trx, userId, chart);
    const copy = reinstate(chart, ledger, transactionId(id), {
      id: newTransactionId(),
      createdAt: now.toISOString(),
    });
    const tags = await trx
      .selectFrom('transaction_tags')
      .select('tag_id')
      .where('user_id', '=', userId)
      .where('transaction_id', '=', id)
      .execute();
    await storeTransaction(
      trx,
      userId,
      copy,
      tags.map((t) => t.tag_id),
      key,
      'api',
      transactionId(id),
      await fundingOf(trx, userId, id),
    );
    await restoreIouRows(trx, userId, id, copy.id, now);
    // The copy has a new id; the links follow it (ADR 0038, ADR 0047). The
    // bill mark first: a bill payment takes no withdrawal link.
    await carryBillPayment(trx, userId, id, copy.id);
    await carryRecurring(trx, userId, id, copy.id);
    await carryWithdrawalLinks(trx, userId, id, copy.id, now);
    await carryAdjustment(trx, userId, id, copy.id);
    return carryRefunds(trx, userId, id, copy.id, now);
  });
  return getTransaction(db, userId, copyId);
}

/**
 * Notes that `replacementId` took the place of `originalId` in an edit,
 * inside the caller's transaction, so the original's undo is not listed
 * as a delete.
 */
export async function recordReplacement(
  db: Db,
  userId: string,
  originalId: string,
  replacementId: string,
  reversalId: string,
  now: Date,
): Promise<void> {
  await atomically(db, async (trx) => {
    await trx
      .insertInto('transaction_replacements')
      .values({
        replacement_id: replacementId,
        original_id: originalId,
        user_id: userId,
      })
      .execute();
    await appendFactEvent(
      trx,
      userId,
      factEventTypes.replaced,
      { originalId, replacementId, reversalId },
      now,
    );
  });
}

/** An expense or income filed under nothing. */
function isUncategorised(entry: Transaction): boolean {
  return (
    (entry.kind === 'expense' || entry.kind === 'income') &&
    entry.categoryId === null &&
    entry.postings.every((p) => p.categoryId === null)
  );
}

// An adjustment stays without a category only while it moves the same
// account by the same amount on the same day; anything else takes the
// reconciliation back, and the entry then needs a category.
function checkSameAdjustment(
  ledger: readonly Transaction[],
  originalId: string,
  replacement: Transaction,
): void {
  const effect = (entry: Transaction | undefined) =>
    JSON.stringify([
      entry?.kind,
      entry?.occurredOn,
      entry?.postings.map((p) => [p.accountId, p.amount]),
    ]);
  if (effect(ledger.find((t) => t.id === originalId)) === effect(replacement)) {
    return;
  }
  throw new RequestProblem(
    400,
    'adjustment_needs_category',
    'Choose a category to change the amount, account or date of a balance adjustment, or delete it and reconcile again.',
  );
}

type EditedTransaction = {
  reversal: TransactionView;
  replacement: TransactionView;
  /** Side effects to tell the user about, such as a dropped link. */
  notices: EntryNotice[];
};

// A refund's amount is money back, which this request would record as money
// spent; it has its own edit.
async function refuseRefundEdit(
  db: Db,
  userId: string,
  id: string,
): Promise<void> {
  const chart = await loadChart(db, userId);
  const ledger = await loadLedger(db, userId, chart);
  const entry = ledger.find((t) => t.id === id);
  if (entry !== undefined && isRefund(chart, entry)) {
    throw new RequestProblem(
      409,
      'is_refund',
      'This entry is a refund. Edit it as a refund, or delete it.',
    );
  }
}

/**
 * An edit inside the caller's database transaction: the reversal's id, the
 * replacement's, and what the user should be told.
 */
export async function editTransactionIn(
  trx: Db,
  userId: string,
  id: string,
  body: EditTransactionBody,
  now: Date,
): Promise<readonly [string, string, EntryNotice[]]> {
  await refuseIouEdit(trx, userId, id, 'edit');
  await refuseRefundEdit(trx, userId, id);
  const adjusting = (await loadAdjustments(trx, userId)).has(transactionId(id));
  const built = await build(
    trx,
    userId,
    body,
    now,
    await timeOf(trx, userId, id),
    adjusting,
    await payeeOf(trx, userId, id),
    await choicesOfEntry(trx, userId, id),
  );
  const ledger = await loadLedger(trx, userId, built.chart);
  const [reversal, replacement] = edit(
    built.chart,
    ledger,
    transactionId(id),
    { id: newTransactionId(), createdAt: now.toISOString() },
    built.transaction,
  );
  if (adjusting && isUncategorised(replacement)) {
    checkSameAdjustment(ledger, id, replacement);
  }
  await storeTransaction(trx, userId, reversal, [], null, 'api');
  // An edit that does not say keeps the entry's funding.
  const funding =
    replacement.kind === 'expense' && !isUncategorised(replacement)
      ? (built.funding ?? (await fundingOf(trx, userId, id)))
      : undefined;
  await storeTransaction(
    trx,
    userId,
    replacement,
    built.tagIds,
    null,
    'api',
    transactionId(id),
    funding,
  );
  await recordReplacement(trx, userId, id, replacement.id, reversal.id, now);
  const notices = [
    ...(await carryBillPayment(trx, userId, id, replacement.id)),
    ...(await carryRecurring(trx, userId, id, replacement.id)),
    ...(await carryWithdrawalLinks(trx, userId, id, replacement.id, now)),
  ];
  await carryAdjustment(trx, userId, id, replacement.id);
  await carryRefunds(trx, userId, id, replacement.id, now);
  return [reversal.id, replacement.id, notices] as const;
}

/** Replaces an entry: its reversal plus a new entry (FR-L4). */
export async function editTransaction(
  db: Kysely<DB>,
  userId: string,
  id: string,
  body: EditTransactionBody,
  now: Date,
): Promise<EditedTransaction> {
  const [reversalId, replacementId, notices] = await db
    .transaction()
    .execute((trx) => editTransactionIn(trx, userId, id, body, now));
  const [reversal, replacement] = await viewsByIds(db, userId, [
    reversalId,
    replacementId,
  ]);
  if (reversal === undefined || replacement === undefined) throw notFound();
  return { reversal, replacement, notices };
}

/** A revert inside the caller's database transaction, as `editTransactionIn`. */
export async function revertTransactionIn(
  trx: Db,
  userId: string,
  versionId: string,
  now: Date,
): Promise<readonly [string, string, EntryNotice[]]> {
  const version = await getTransaction(trx, userId, versionId);
  if (version.replacedById === null)
    throw new RequestProblem(
      409,
      'not_replaced',
      'This is not an earlier version of an edited entry.',
    );
  // The version that stands now: follow the edits forward.
  let current = await getTransaction(trx, userId, version.replacedById);
  for (let hops = 0; current.replacedById !== null; hops += 1) {
    if (hops > 10_000) throw new Error('edit chain does not end');
    current = await getTransaction(trx, userId, current.replacedById);
  }
  if (current.reversedById !== null)
    throw new RequestProblem(
      409,
      'entry_deleted',
      'The entry has been deleted since. Restore it first.',
    );
  await refuseIouEdit(trx, userId, current.id, 'edit');
  await refuseCrossRevert(trx, userId, current.id, versionId);
  const chart = await loadChart(trx, userId);
  const ledger = await loadLedger(trx, userId, chart);
  const meta = { id: newTransactionId(), createdAt: now.toISOString() };
  const reversal = reverse(chart, ledger, transactionId(current.id), meta);
  const copy = reinstate(chart, ledger, transactionId(versionId), {
    id: newTransactionId(),
    createdAt: meta.createdAt,
  });
  await storeTransaction(trx, userId, reversal, [], null, 'api');
  await storeTransaction(
    trx,
    userId,
    copy,
    version.tagIds,
    null,
    'api',
    transactionId(current.id),
    version.funding,
  );
  await recordReplacement(trx, userId, current.id, copy.id, reversal.id, now);
  const notices = [
    ...(await carryBillPayment(trx, userId, current.id, copy.id, versionId)),
    ...(await carryRecurring(trx, userId, current.id, copy.id, versionId)),
    ...(await carryWithdrawalLinks(trx, userId, current.id, copy.id, now)),
  ];
  await carryAdjustment(trx, userId, current.id, copy.id);
  const standing = await carryRefunds(trx, userId, current.id, copy.id, now);
  return [reversal.id, standing, notices] as const;
}

/**
 * Goes back to an earlier version of an edited entry: the current version
 * is replaced by a copy of the earlier one, as an edit, so it can be
 * undone or edited like any other (FR-L4).
 */
export async function revertTransaction(
  db: Kysely<DB>,
  userId: string,
  versionId: string,
  now: Date,
): Promise<EditedTransaction> {
  const [reversalId, copyId, notices] = await db
    .transaction()
    .execute((trx) => revertTransactionIn(trx, userId, versionId, now));
  const [reversal, replacement] = await viewsByIds(db, userId, [
    reversalId,
    copyId,
  ]);
  if (reversal === undefined || replacement === undefined) throw notFound();
  return { reversal, replacement, notices };
}

/**
 * Moves an entry within its day (docs/domain.md "Order within a day").
 * Nothing in the entry changes, only its place; figures that follow the
 * order, such as which budget covered a shortfall, follow it too.
 */
export async function moveTransaction(
  db: Kysely<DB>,
  userId: string,
  id: string,
  body: MoveTransactionBody,
  now: Date,
): Promise<DayOrderView> {
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .selectFrom('transactions')
      .select('occurred_on')
      .where('user_id', '=', userId)
      .where('id', '=', id)
      .executeTakeFirst();
    if (row === undefined) throw notFound();
    const occurredOn = row.occurred_on as LocalDate;
    const ids = await moveInDay(
      trx,
      userId,
      transactionId(id),
      occurredOn,
      body.afterId === null ? null : transactionId(body.afterId),
      now,
    );
    return { occurredOn, ids };
  });
}
