import {
  accountId,
  adjustmentEntries,
  categoryAmounts,
  categoryId,
  fitsRefund,
  income,
  isRefund,
  liveRefunds,
  payeeId,
  refund,
  refundable,
  refundAccount,
  reverse,
  shareRefund,
  transactionId,
  type Chart,
  type LedgerView,
  type Refundable,
  type RefundLine,
  type RefundRefusal,
  type Transaction,
  type TransactionId,
} from '@allotr/core';
import {
  money,
  moneyToDecimal,
  type CreateRefundBody,
  type EditRefundBody,
  type EntryRefundsView,
  type LinkRefundBody,
  type LocalDate,
  type LocalTime,
  type Money,
  type RefundCandidatesView,
  type RefundOfView,
  type TransactionView,
} from '@allotr/shared';
import type { Kysely } from 'kysely';
import { RequestProblem } from './domain-errors.ts';
import { newId } from './ids.ts';
import { iouLinks } from './iou-links.ts';
import { readLedgerSettings } from './ledger-settings.ts';
import {
  insertRefundRow,
  lastRefundRows,
  refundRowsOf,
  retireRefundRow,
  type RefundRow,
} from './refund-rows.ts';
import type { DB } from './schema.ts';
import {
  ensureSystemAccounts,
  loadChart,
  loadLedger,
  newEntry,
  newTransactionId,
  userToday,
  type Db,
  type TransactionSource,
} from './store.ts';
import { loadView } from './today.ts';
import {
  byIdempotencyKey,
  checkTags,
  getTransaction,
  recordReplacement,
  storeTransaction,
  viewsByIds,
} from './transactions.ts';

// Refunds (ADR 0045, docs/domain.md "Refunds"): recording money back for a
// purchase, linking an income entry to one, and keeping each refund in step
// with its purchase through edits, restores and reverts. Core says what a
// refund is and what is left to refund; this module writes the entries,
// always as new ones, and the link beside them.

type Refusal =
  | RefundRefusal
  | 'refund_nothing_left'
  | 'refund_too_much'
  | 'refund_currency'
  | 'refund_lines'
  | 'refund_before_purchase';

const messages: Record<Refusal, string> = {
  purchase_missing: 'There is no such purchase.',
  purchase_undone: 'The purchase was deleted. Restore it first.',
  purchase_not_expense: 'Only an expense with your own share can be refunded.',
  purchase_adjustment:
    'A balance adjustment bought nothing, so it cannot be refunded.',
  purchase_foreign_currency:
    'This purchase was priced in another currency than the account paid. It cannot be refunded yet; record the money as income instead.',
  refund_nothing_left: 'This purchase has been refunded in full.',
  refund_too_much: 'That is more than can still be refunded.',
  refund_currency:
    'A refund has to be in the currency of the purchase. Choose an account in that currency.',
  refund_lines:
    'The lines must add up to the refund, each in a category of the purchase and no more than is left on it.',
  refund_before_purchase: 'A refund cannot be dated before its purchase.',
};

function refused(code: Refusal, detail?: string): RequestProblem {
  return new RequestProblem(
    code === 'purchase_missing' ? 404 : 422,
    code,
    detail ?? messages[code],
  );
}

const amountText = (amount: Money) =>
  `${moneyToDecimal(amount)} ${amount.currency}`;

const tooMuch = (left: Money) =>
  refused(
    'refund_too_much',
    `At most ${amountText(left)} of this purchase can still be refunded.`,
  );

function refundableOrThrow(
  view: LedgerView,
  purchaseId: string,
  except?: string,
): Refundable {
  const found = refundable(
    view,
    transactionId(purchaseId),
    except === undefined ? undefined : transactionId(except),
  );
  if (typeof found === 'string') throw refused(found);
  return found;
}

/** The lines of a new or edited refund of `amount`. */
function linesFor(
  found: Refundable,
  amount: Money,
  asked: readonly RefundLine[] | undefined,
): readonly RefundLine[] {
  if (amount.currency !== found.currency) throw refused('refund_currency');
  if (found.totals.remaining.amountMinor === 0) {
    throw refused('refund_nothing_left');
  }
  if (amount.amountMinor > found.totals.remaining.amountMinor) {
    throw tooMuch(found.totals.remaining);
  }
  if (asked === undefined) return shareRefund(found.remaining, amount);
  const sum = asked.reduce((total, l) => total + l.amount.amountMinor, 0);
  if (
    sum !== amount.amountMinor ||
    asked.some(
      (l) => l.amount.currency !== found.currency || l.amount.amountMinor <= 0,
    ) ||
    !fitsRefund(found.remaining, asked)
  ) {
    throw refused('refund_lines');
  }
  return asked;
}

const toLines = (lines: NonNullable<CreateRefundBody['lines']>): RefundLine[] =>
  lines.map((l) => ({
    categoryId: categoryId(l.categoryId),
    amount: l.amount,
  }));

/** The stored columns of an entry that a refund copies or keeps. */
async function columnsOf(db: Db, userId: string, id: string) {
  return db
    .selectFrom('transactions')
    .select(['funding', 'idempotency_key'])
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

async function tagsOf(db: Db, userId: string, id: string): Promise<string[]> {
  const rows = await db
    .selectFrom('transaction_tags')
    .select('tag_id')
    .where('user_id', '=', userId)
    .where('transaction_id', '=', id)
    .execute();
  return rows.map((row) => row.tag_id);
}

async function store(
  db: Db,
  userId: string,
  transaction: Transaction,
  tagIds: readonly string[],
  options: Readonly<{
    key?: string | null;
    source?: TransactionSource;
    placeAfter?: TransactionId | undefined;
    /** The entry whose funding the new one has. */
    purchaseId: string;
  }>,
): Promise<void> {
  const { funding } = await columnsOf(db, userId, options.purchaseId);
  await storeTransaction(
    db,
    userId,
    transaction,
    tagIds,
    options.key ?? null,
    options.source ?? 'api',
    options.placeAfter,
    funding === 'outside' ? 'outside' : 'own',
  );
}

/** Reverses `original` and records `replacement` in its place. */
async function replace(
  db: Db,
  userId: string,
  chart: Chart,
  original: Transaction,
  replacement: Transaction,
  tagIds: readonly string[],
  /** Whose funding the replacement has; null for an income. */
  purchaseId: string | null,
  now: Date,
): Promise<void> {
  const reversal = reverse(
    chart,
    await loadLedger(db, userId, chart),
    original.id,
    { id: newTransactionId(), createdAt: now.toISOString() },
  );
  await storeTransaction(db, userId, reversal, [], null, 'api');
  if (purchaseId === null) {
    await storeTransaction(
      db,
      userId,
      replacement,
      tagIds,
      null,
      'api',
      original.id,
    );
  } else {
    await store(db, userId, replacement, tagIds, {
      purchaseId,
      placeAfter: original.id,
    });
  }
  await recordReplacement(
    db,
    userId,
    original.id,
    replacement.id,
    reversal.id,
    now,
  );
}

async function moveRow(
  db: Db,
  userId: string,
  row: RefundRow,
  to: Readonly<{ refundId?: string; purchaseId?: string }>,
  now: Date,
): Promise<RefundRow> {
  const next = { ...row, ...to, id: newId() };
  await retireRefundRow(db, userId, row.id, now);
  await insertRefundRow(db, userId, next, now);
  return next;
}

/** When a refund's entry is dated, and the time it may carry. */
function refundMeta(
  input: Readonly<{
    occurredOn: LocalDate;
    time: LocalTime | null | undefined;
    note: string | null;
    purchase: Transaction;
  }>,
  now: Date,
) {
  if (input.occurredOn < input.purchase.occurredOn) {
    throw refused('refund_before_purchase');
  }
  return newEntry(
    now,
    input.occurredOn,
    input.note,
    input.time ?? null,
    input.purchase.payeeId,
  );
}

/** A request's time counts only while the user has entry times on. */
async function askedTime(
  db: Db,
  userId: string,
  time: LocalTime | undefined,
): Promise<LocalTime | null> {
  const { entryTimes } = await readLedgerSettings(db, userId);
  return entryTimes === 'off' ? null : (time ?? null);
}

export type NewRefund = CreateRefundBody &
  Readonly<{
    /** An import's time is kept whatever the setting. */
    importedTime?: LocalTime | undefined;
    wasIncome?: Readonly<{ categoryId: string; payeeId: string | null }>;
  }>;

/** Records a refund inside the caller's transaction. */
export async function recordRefundIn(
  db: Db,
  userId: string,
  body: NewRefund,
  options: Readonly<{
    key: string | null;
    source: TransactionSource;
    placeAfter?: TransactionId | undefined;
  }>,
  now: Date,
): Promise<string> {
  const { view } = await loadView(db, userId);
  const found = refundableOrThrow(view, body.purchaseId);
  const amount = body.amount ?? found.totals.remaining;
  const lines = linesFor(
    found,
    amount,
    body.lines === undefined ? undefined : toLines(body.lines),
  );
  const { purchase } = found;
  const account =
    body.accountId === undefined
      ? refundAccount(view.chart, purchase)?.accountId
      : accountId(body.accountId);
  const chart = await ensureSystemAccounts(
    db,
    userId,
    await loadChart(db, userId),
    [found.currency],
    now,
  );
  if (account === undefined || chart.get(account) === undefined) {
    throw new RequestProblem(
      404,
      'account_not_found',
      'There is no such account.',
    );
  }
  if (chart.get(account)?.currency !== found.currency) {
    throw refused('refund_currency');
  }
  const meta = refundMeta(
    {
      occurredOn: body.occurredOn ?? (await userToday(db, userId, now)),
      time:
        body.importedTime ?? (await askedTime(db, userId, body.occurredTime)),
      note: body.note === undefined || body.note === '' ? null : body.note,
      purchase,
    },
    now,
  );
  const entry = refund(chart, meta, { accountId: account, lines });
  const tagIds =
    body.tagIds === undefined
      ? await tagsOf(db, userId, purchase.id)
      : await checkTags(db, userId, body.tagIds);
  await store(db, userId, entry, tagIds, {
    key: options.key,
    source: options.source,
    placeAfter: options.placeAfter,
    purchaseId: purchase.id,
  });
  await insertRefundRow(
    db,
    userId,
    {
      id: newId(),
      refundId: entry.id,
      purchaseId: purchase.id,
      incomeCategoryId: body.wasIncome?.categoryId ?? null,
      incomePayeeId: body.wasIncome?.payeeId ?? null,
    },
    now,
  );
  return entry.id;
}

/**
 * Records a refund of a purchase. With an idempotency key, a repeat returns
 * the entry the key first created.
 */
export async function createRefund(
  db: Kysely<DB>,
  userId: string,
  body: CreateRefundBody,
  idempotencyKey: string | undefined,
  now: Date,
): Promise<{ transaction: TransactionView; replayed: boolean }> {
  const key = idempotencyKey ?? null;
  const done = await db.transaction().execute(async (trx) => {
    if (key !== null) {
      const earlier = await byIdempotencyKey(trx, userId, key);
      if (earlier !== undefined) return { id: earlier.id, replayed: true };
    }
    const id = await recordRefundIn(
      trx,
      userId,
      body,
      { key, source: 'api' },
      now,
    );
    return { id, replayed: false };
  });
  return {
    transaction: await getTransaction(db, userId, done.id),
    replayed: done.replayed,
  };
}

/** The live refund `id` and its link, or a refusal. */
async function liveRefund(db: Db, userId: string, id: string) {
  const { view } = await loadView(db, userId);
  const entry = liveRefunds(view).find((r) => r.refund.id === id)?.refund;
  const row = (await refundRowsOf(db, userId, [id])).find(
    (r) => r.refundId === id,
  );
  if (entry === undefined || row === undefined) {
    throw new RequestProblem(
      404,
      'refund_not_found',
      'There is no such refund.',
    );
  }
  return { view, entry, row };
}

/** Replaces a refund with one as the request describes; the rest is kept. */
export async function editRefund(
  db: Kysely<DB>,
  userId: string,
  id: string,
  body: EditRefundBody,
  now: Date,
): Promise<TransactionView> {
  const nextId = await db.transaction().execute(async (trx) => {
    const { view, entry, row } = await liveRefund(trx, userId, id);
    const found = refundableOrThrow(view, row.purchaseId, id);
    const own = refundAccount(view.chart, entry);
    if (own === null) throw new Error('a refund has an account side');
    const amount = body.amount ?? own.amount;
    const current = categoryAmounts(view.chart, entry);
    const kept =
      amount.amountMinor === own.amount.amountMinor &&
      amount.currency === own.amount.currency &&
      fitsRefund(found.remaining, current)
        ? current
        : undefined;
    const lines = linesFor(
      found,
      amount,
      body.lines === undefined ? kept : toLines(body.lines),
    );
    const account =
      body.accountId === undefined ? own.accountId : accountId(body.accountId);
    const chart = await loadChart(trx, userId);
    if (chart.get(account)?.currency !== found.currency) {
      throw refused('refund_currency');
    }
    const meta = refundMeta(
      {
        occurredOn: body.occurredOn ?? entry.occurredOn,
        time:
          body.occurredTime === undefined
            ? entry.occurredTime
            : await askedTime(trx, userId, body.occurredTime),
        note:
          body.note === undefined
            ? entry.note
            : body.note === ''
              ? null
              : body.note,
        purchase: found.purchase,
      },
      now,
    );
    const next = refund(chart, meta, { accountId: account, lines });
    const tagIds =
      body.tagIds === undefined
        ? await tagsOf(trx, userId, id)
        : await checkTags(trx, userId, body.tagIds);
    await replace(trx, userId, chart, entry, next, tagIds, row.purchaseId, now);
    await moveRow(trx, userId, row, { refundId: next.id }, now);
    return next.id;
  });
  return getTransaction(db, userId, nextId);
}

// ------------------------------------------------- linking an income entry

const cannotLink = (detail: string) =>
  new RequestProblem(422, 'refund_not_linkable', detail);

/** Why an income entry cannot become a refund, or null. */
async function incomeRefusal(
  db: Db,
  userId: string,
  view: LedgerView,
  entry: Transaction,
): Promise<string | null> {
  if (
    entry.kind !== 'income' ||
    view.ledger.some((t) => t.reversesId === entry.id)
  ) {
    return 'Only a live income entry can be linked as a refund.';
  }
  if (adjustmentEntries(view).has(entry.id)) {
    return 'A balance adjustment is not money back.';
  }
  if (entry.categoryId === null) {
    return 'A split income cannot be linked. Give it one category first.';
  }
  if (view.paycheckCategories.has(entry.categoryId)) {
    return 'A paycheck opens a cycle and cannot be a refund.';
  }
  if (new Set(entry.postings.map((p) => p.amount.currency)).size > 1) {
    return 'An income in another currency than its account cannot be linked.';
  }
  const links = await iouLinks(db, userId, entry.id);
  if (links.origin || links.settles) {
    return 'This entry belongs to money lent or borrowed.';
  }
  return null;
}

/** Turns an income entry into the refund of a purchase (ADR 0045). */
export async function linkRefund(
  db: Kysely<DB>,
  userId: string,
  body: LinkRefundBody,
  now: Date,
): Promise<TransactionView> {
  const nextId = await db.transaction().execute(async (trx) => {
    const { view } = await loadView(trx, userId);
    const entry = view.ledger.find((t) => t.id === body.incomeId);
    if (entry === undefined) {
      throw new RequestProblem(
        404,
        'transaction_not_found',
        'There is no such entry.',
      );
    }
    const why = await incomeRefusal(trx, userId, view, entry);
    if (why !== null) throw cannotLink(why);
    const found = refundableOrThrow(view, body.purchaseId);
    const own = refundAccount(view.chart, entry);
    if (own === null || entry.categoryId === null) {
      throw new Error('an income has an account side and a category');
    }
    const lines = linesFor(found, own.amount, undefined);
    const chart = await ensureSystemAccounts(
      trx,
      userId,
      await loadChart(trx, userId),
      [found.currency],
      now,
    );
    const meta = refundMeta(
      {
        occurredOn: entry.occurredOn,
        time: entry.occurredTime,
        note: entry.note,
        purchase: found.purchase,
      },
      now,
    );
    const next = refund(chart, meta, { accountId: own.accountId, lines });
    await replace(
      trx,
      userId,
      chart,
      entry,
      next,
      await tagsOf(trx, userId, entry.id),
      found.purchase.id,
      now,
    );
    await insertRefundRow(
      trx,
      userId,
      {
        id: newId(),
        refundId: next.id,
        purchaseId: found.purchase.id,
        incomeCategoryId: entry.categoryId,
        incomePayeeId: entry.payeeId,
      },
      now,
    );
    return next.id;
  });
  return getTransaction(db, userId, nextId);
}

/** Turns a linked refund back into the income it was. */
export async function unlinkRefund(
  db: Kysely<DB>,
  userId: string,
  id: string,
  now: Date,
): Promise<TransactionView> {
  const nextId = await db.transaction().execute(async (trx) => {
    const { view, entry, row } = await liveRefund(trx, userId, id);
    const own = refundAccount(view.chart, entry);
    const category =
      row.incomeCategoryId === null
        ? undefined
        : await trx
            .selectFrom('categories')
            .select(['id', 'merged_into_id'])
            .where('user_id', '=', userId)
            .where('id', '=', row.incomeCategoryId)
            .executeTakeFirst();
    if (own === null || category === undefined) {
      throw new RequestProblem(
        409,
        'refund_not_unlinkable',
        'This refund was not an income entry before. Delete it instead.',
      );
    }
    const chart = await ensureSystemAccounts(
      trx,
      userId,
      await loadChart(trx, userId),
      [own.amount.currency],
      now,
    );
    const next = income(
      chart,
      newEntry(
        now,
        entry.occurredOn,
        entry.note,
        entry.occurredTime,
        row.incomePayeeId === null ? null : payeeId(row.incomePayeeId),
      ),
      {
        accountId: own.accountId,
        amount: own.amount,
        categoryId: categoryId(category.merged_into_id ?? category.id),
      },
    );
    await replace(
      trx,
      userId,
      chart,
      entry,
      next,
      await tagsOf(trx, userId, id),
      null,
      now,
    );
    await retireRefundRow(trx, userId, row.id, now);
    return next.id;
  });
  return getTransaction(db, userId, nextId);
}

// --------------------------------------- keeping refunds with a purchase

const hasRefunds = (detail: string) =>
  new RequestProblem(409, 'has_refunds', detail);

/** A purchase with a live refund is not deleted. */
export async function refuseUndoWithRefunds(
  db: Db,
  userId: string,
  id: string,
): Promise<void> {
  const { view } = await loadView(db, userId);
  if (liveRefunds(view).some((r) => r.purchaseId === id)) {
    throw hasRefunds(refundedMessage);
  }
}

const refundedMessage =
  'This purchase has been refunded. Delete its refunds first, then delete it.';

/**
 * The refunds standing now, for undoing many entries without reading the
 * ledger for each: `undone` takes a refund out once its entry is undone.
 */
export async function standingRefunds(db: Db, userId: string) {
  const { view } = await loadView(db, userId);
  const purchaseOf = new Map<string, string>();
  const count = new Map<string, number>();
  for (const { refund, purchaseId } of liveRefunds(view)) {
    if (purchaseId === null) continue;
    purchaseOf.set(refund.id, purchaseId);
    count.set(purchaseId, (count.get(purchaseId) ?? 0) + 1);
  }
  return {
    hasAny: (purchaseId: string) => (count.get(purchaseId) ?? 0) > 0,
    refusal: () => hasRefunds(refundedMessage),
    undone(id: string) {
      const purchaseId = purchaseOf.get(id);
      if (purchaseId === undefined) return;
      purchaseOf.delete(id);
      count.set(purchaseId, (count.get(purchaseId) ?? 1) - 1);
    },
  };
}

const sameLines = (a: readonly RefundLine[], b: readonly RefundLine[]) => {
  const key = (lines: readonly RefundLine[]) =>
    lines
      .map((l) => `${l.categoryId}:${String(l.amount.amountMinor)}`)
      .sort()
      .join('|');
  return key(a) === key(b);
};

/**
 * Makes every live refund of a purchase match it: its categories, payee and
 * funding, and never more than its cost. A refund that no longer matches is
 * replaced; one that cannot is refused, which rolls the change back. Returns
 * the new id of each refund it replaced.
 */
async function conform(
  db: Db,
  userId: string,
  purchaseId: string,
  now: Date,
): Promise<Map<string, string>> {
  const replaced = new Map<string, string>();
  const { view } = await loadView(db, userId);
  const refunds = liveRefunds(view).filter((r) => r.purchaseId === purchaseId);
  if (refunds.length === 0) return replaced;
  const found = refundable(view, transactionId(purchaseId));
  if (found === 'purchase_undone') throw refused('purchase_undone');
  if (typeof found === 'string') {
    throw hasRefunds(
      `This purchase has been refunded, and the change would leave nothing to refund. Delete its refunds first. ${messages[found]}`,
    );
  }
  const { purchase, currency, totals } = found;
  if (totals.refunded.amountMinor > totals.cost.amountMinor) {
    throw hasRefunds(
      `${amountText(totals.refunded)} of this purchase has been refunded. Keep your own share at least that, or delete a refund first.`,
    );
  }
  const own = await columnsOf(db, userId, purchaseId);
  const left = found.cost.map((line) => ({ ...line }));
  for (const { refund: entry } of refunds) {
    const side = refundAccount(view.chart, entry);
    if (side === null) continue;
    if (side.amount.currency !== currency) {
      throw hasRefunds(
        'This purchase has been refunded in its old currency. Delete its refunds first.',
      );
    }
    if (entry.occurredOn < purchase.occurredOn) {
      throw hasRefunds(
        `This purchase was refunded on ${entry.occurredOn}. It cannot be dated after that; delete the refund first.`,
      );
    }
    const current = categoryAmounts(view.chart, entry);
    const lines = fitsRefund(left, current)
      ? current
      : shareRefund(
          left.filter((l) => l.amount.amountMinor > 0),
          side.amount,
        );
    for (const line of lines) {
      const rest = left.find((l) => l.categoryId === line.categoryId);
      if (rest !== undefined) {
        rest.amount = money(
          rest.amount.amountMinor - line.amount.amountMinor,
          currency,
        );
      }
    }
    const theirs = await columnsOf(db, userId, entry.id);
    if (
      sameLines(lines, current) &&
      entry.payeeId === purchase.payeeId &&
      theirs.funding === own.funding
    ) {
      continue;
    }
    const chart = await loadChart(db, userId);
    const next = refund(
      chart,
      newEntry(
        now,
        entry.occurredOn,
        entry.note,
        entry.occurredTime,
        purchase.payeeId,
      ),
      { accountId: side.accountId, lines },
    );
    await replace(
      db,
      userId,
      chart,
      entry,
      next,
      await tagsOf(db, userId, entry.id),
      purchaseId,
      now,
    );
    const row = (await refundRowsOf(db, userId, [entry.id])).find(
      (r) => r.refundId === entry.id,
    );
    if (row !== undefined) {
      await moveRow(db, userId, row, { refundId: next.id }, now);
    }
    replaced.set(entry.id, next.id);
  }
  return replaced;
}

async function refuseOverCap(
  db: Db,
  userId: string,
  purchaseId: string,
  refundId: string,
): Promise<void> {
  const { view } = await loadView(db, userId);
  const found = refundableOrThrow(view, purchaseId, refundId);
  const entry = view.ledger.find((t) => t.id === refundId);
  const side = entry === undefined ? null : refundAccount(view.chart, entry);
  if (
    side !== null &&
    side.amount.amountMinor > found.totals.remaining.amountMinor
  ) {
    throw tooMuch(found.totals.remaining);
  }
}

/**
 * Keeps refunds with the entry that takes `fromId`'s place in an edit, split,
 * restore or revert, whether it is the purchase or a refund. Run it after
 * `toId` is stored, in the same transaction. Returns the id that stands for
 * `toId` afterwards: a restored or reverted refund is replaced again when its
 * purchase has changed since.
 */
export async function carryRefunds(
  db: Db,
  userId: string,
  fromId: string,
  toId: string,
  now: Date,
): Promise<string> {
  const rows = await refundRowsOf(db, userId, [fromId]);
  let result = toId;
  for (const row of rows) {
    if (row.refundId === fromId) {
      // A restored or reverted refund takes its amount again.
      await refuseOverCap(db, userId, row.purchaseId, toId);
      await moveRow(db, userId, row, { refundId: toId }, now);
      const replaced = await conform(db, userId, row.purchaseId, now);
      result = replaced.get(toId) ?? toId;
    } else {
      await moveRow(db, userId, row, { purchaseId: toId }, now);
    }
  }
  if (rows.some((row) => row.purchaseId === fromId)) {
    await conform(db, userId, toId, now);
  }
  return result;
}

/** A revert cannot turn a refund into income or back: unlink or link does. */
export async function refuseCrossRevert(
  db: Db,
  userId: string,
  currentId: string,
  versionId: string,
): Promise<void> {
  const chart = await loadChart(db, userId);
  const ledger = await loadLedger(db, userId, chart);
  const [a, b] = [currentId, versionId].map((id) => {
    const entry = ledger.find((t) => t.id === id);
    return entry !== undefined && isRefund(chart, entry);
  });
  if (a !== b) {
    throw new RequestProblem(
      409,
      'refund_revert',
      a === true
        ? 'That version was not a refund yet. Unlink the refund instead.'
        : 'That version was a refund. Link the entry to the purchase again instead.',
    );
  }
}

// ---------------------------------------------------------------- reading

/** The purchase each refund among these entries gave money back for. */
export async function refundOfByEntry(
  db: Db,
  userId: string,
  ids: readonly string[],
): Promise<Map<string, RefundOfView>> {
  const rows = await lastRefundRows(db, userId, ids);
  const found = new Map<string, RefundOfView>();
  if (rows.size === 0) return found;
  const purchases = [...new Set([...rows.values()].map((r) => r.purchaseId))];
  const [entries, postings] = await Promise.all([
    db
      .selectFrom('transactions as t')
      .leftJoin('payees as p', 'p.id', 't.payee_id')
      .leftJoin('payees as now', 'now.id', 'p.merged_into_id')
      .select([
        't.id',
        't.occurred_on',
        't.note',
        'p.name as payee',
        'now.name as payeeNow',
      ])
      .where('t.user_id', '=', userId)
      .where('t.id', 'in', purchases)
      .execute(),
    db
      .selectFrom('postings')
      .select(['transaction_id', 'category_id'])
      .where('user_id', '=', userId)
      .where('transaction_id', 'in', purchases)
      .where('category_id', 'is not', null)
      .orderBy('position')
      .execute(),
  ]);
  for (const row of rows.values()) {
    const purchase = entries.find((e) => e.id === row.purchaseId);
    if (purchase === undefined) continue;
    found.set(row.refundId, {
      purchaseId: purchase.id,
      occurredOn: purchase.occurred_on as LocalDate,
      note: purchase.note,
      payee: purchase.payeeNow ?? purchase.payee,
      categoryIds: [
        ...new Set(
          postings
            .filter((p) => p.transaction_id === purchase.id)
            .map((p) => p.category_id ?? ''),
        ),
      ],
      canUnlink: row.incomeCategoryId !== null,
    });
  }
  return found;
}

/** What a purchase was refunded, and what can still be. */
export async function entryRefunds(
  db: Db,
  userId: string,
  id: string,
): Promise<EntryRefundsView> {
  await getTransaction(db, userId, id);
  const { view } = await loadView(db, userId);
  const found = refundable(view, transactionId(id));
  const refunds = liveRefunds(view)
    .filter((r) => r.purchaseId === id)
    .flatMap(({ refund: entry }) => {
      const side = refundAccount(view.chart, entry);
      return side === null
        ? []
        : [
            {
              id: entry.id,
              occurredOn: entry.occurredOn,
              amount: side.amount,
            },
          ];
    });
  if (typeof found === 'string') {
    return {
      transactionId: id,
      refundable: false,
      cost: null,
      refunded: null,
      remaining: null,
      accountId: null,
      refunds,
    };
  }
  return {
    transactionId: id,
    refundable: found.totals.remaining.amountMinor > 0,
    cost: found.totals.cost,
    refunded: found.totals.refunded,
    remaining: found.totals.remaining,
    accountId: refundAccount(view.chart, found.purchase)?.accountId ?? null,
    refunds,
  };
}

const CANDIDATES = 50;

/** The purchases an income entry can be linked to as their refund. */
export async function refundCandidates(
  db: Db,
  userId: string,
  incomeId: string,
): Promise<RefundCandidatesView> {
  await getTransaction(db, userId, incomeId);
  const { view } = await loadView(db, userId);
  const none = { transactionId: incomeId, candidates: [] };
  const entry = view.ledger.find((t) => t.id === incomeId);
  if (
    entry === undefined ||
    (await incomeRefusal(db, userId, view, entry)) !== null
  ) {
    return none;
  }
  const side = refundAccount(view.chart, entry);
  if (side === null) return none;
  const { amount } = side;
  const taken = new Map<string, number>();
  for (const { refund: given, purchaseId } of liveRefunds(view)) {
    const back = refundAccount(view.chart, given);
    if (purchaseId === null || back === null) continue;
    taken.set(
      purchaseId,
      (taken.get(purchaseId) ?? 0) + back.amount.amountMinor,
    );
  }
  const undone = new Set(view.ledger.map((t) => t.reversesId));
  const adjustments = adjustmentEntries(view);
  const fits = view.ledger
    .flatMap((t) => {
      if (
        t.kind !== 'expense' ||
        undone.has(t.id) ||
        adjustments.has(t.id) ||
        t.occurredOn > entry.occurredOn ||
        isRefund(view.chart, t) ||
        t.postings.some((p) => p.amount.currency !== amount.currency)
      ) {
        return [];
      }
      const cost = categoryAmounts(view.chart, t).reduce(
        (sum, line) => sum + line.amount.amountMinor,
        0,
      );
      const left = cost - (taken.get(t.id) ?? 0);
      return left >= amount.amountMinor ? [{ entry: t, left }] : [];
    })
    .sort(
      (a, b) =>
        b.entry.occurredOn.localeCompare(a.entry.occurredOn) ||
        b.entry.createdAt.localeCompare(a.entry.createdAt),
    )
    .slice(0, CANDIDATES);
  const views = await viewsByIds(
    db,
    userId,
    fits.map((f) => f.entry.id),
  );
  return {
    transactionId: incomeId,
    candidates: views.map((transaction) => ({
      transaction,
      remaining: money(
        fits.find((f) => f.entry.id === transaction.id)?.left ?? 0,
        amount.currency,
      ),
    })),
  };
}
