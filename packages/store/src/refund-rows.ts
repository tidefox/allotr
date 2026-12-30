import { transactionId, type RefundLink } from '@allotr/core';
import type { Db } from './store.ts';

// The rows behind refunds (ADR 0045): which purchase a refund entry gives
// money back for. A link is a setting beside the two entries, so moving or
// unlinking it sets `removed_at` and keeps the row.

export type RefundRow = Readonly<{
  id: string;
  refundId: string;
  purchaseId: string;
  /** What the refund was before it was linked, when it was an income. */
  incomeCategoryId: string | null;
  incomePayeeId: string | null;
  removed: boolean;
}>;

function select(db: Db, userId: string) {
  return db
    .selectFrom('refund_links')
    .select([
      'id',
      'refund_id as refundId',
      'purchase_id as purchaseId',
      'income_category_id as incomeCategoryId',
      'income_payee_id as incomePayeeId',
      'removed_at',
    ])
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .orderBy('id');
}

const rowOf = ({
  removed_at,
  ...row
}: Omit<RefundRow, 'removed'> & { removed_at: string | null }): RefundRow => ({
  ...row,
  removed: removed_at !== null,
});

/** Every active link of the user, as core reads them. */
export async function loadRefundLinks(
  db: Db,
  userId: string,
): Promise<RefundLink[]> {
  const rows = await select(db, userId)
    .where('removed_at', 'is', null)
    .execute();
  return rows.map((row) => ({
    refundId: transactionId(row.refundId),
    purchaseId: transactionId(row.purchaseId),
  }));
}

/** Every active link of the user. */
export async function activeRefundRows(
  db: Db,
  userId: string,
): Promise<RefundRow[]> {
  const rows = await select(db, userId)
    .where('removed_at', 'is', null)
    .execute();
  return rows.map(rowOf);
}

/**
 * The active links with any of these entries on either side. For a few
 * entries: a statement takes 32,766 values, and each is named twice.
 */
export async function refundRowsOf(
  db: Db,
  userId: string,
  ids: readonly string[],
): Promise<RefundRow[]> {
  if (ids.length === 0) return [];
  const rows = await select(db, userId)
    .where('removed_at', 'is', null)
    .where((eb) =>
      eb.or([eb('refund_id', 'in', ids), eb('purchase_id', 'in', ids)]),
    )
    .execute();
  return rows.map(rowOf);
}

/**
 * The last link each of these entries had as a refund, retired ones too, so
 * an earlier version still says what it refunded.
 */
export async function lastRefundRows(
  db: Db,
  userId: string,
  refundIds: readonly string[],
): Promise<Map<string, RefundRow>> {
  if (refundIds.length === 0) return new Map();
  const rows = await select(db, userId)
    .where('refund_id', 'in', refundIds)
    .execute();
  const found = new Map<string, RefundRow>();
  for (const row of rows.map(rowOf)) {
    if (!row.removed || !found.has(row.refundId)) found.set(row.refundId, row);
  }
  return found;
}

export async function insertRefundRow(
  db: Db,
  userId: string,
  row: Readonly<{
    id: string;
    refundId: string;
    purchaseId: string;
    incomeCategoryId?: string | null;
    incomePayeeId?: string | null;
  }>,
  now: Date,
): Promise<void> {
  await db
    .insertInto('refund_links')
    .values({
      id: row.id,
      user_id: userId,
      refund_id: row.refundId,
      purchase_id: row.purchaseId,
      income_category_id: row.incomeCategoryId ?? null,
      income_payee_id: row.incomePayeeId ?? null,
      created_at: now.toISOString(),
    })
    .execute();
}

export async function retireRefundRow(
  db: Db,
  userId: string,
  id: string,
  now: Date,
): Promise<void> {
  await db
    .updateTable('refund_links')
    .set({ removed_at: now.toISOString() })
    .where('user_id', '=', userId)
    .where('id', '=', id)
    .execute();
}

/** Lets go of a category or payee only an unlink would have used. */
export async function forgetRefundIncome(
  db: Db,
  userId: string,
  column: 'income_category_id' | 'income_payee_id',
  id: string,
): Promise<void> {
  await db
    .updateTable('refund_links')
    .set({ [column]: null })
    .where('user_id', '=', userId)
    .where(column, '=', id)
    .execute();
}
