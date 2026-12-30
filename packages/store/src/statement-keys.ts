import type { KeyKind } from '@allotr/core';
import type { LocalDate } from '@allotr/shared';
import { previousVersions } from './adjustments.ts';
import type { Db } from './store.ts';

// What the ledger remembers of imported statement rows (ADR 0049). A key
// names the entry its row was first tied to. Which version of it stands is
// worked out when read, from the edits and restores since, so no write path
// has to carry it along.

export type StoredKey = Readonly<{
  accountId: string;
  kind: KeyKind;
  key: string;
  /** As stored. */
  transactionId: string | null;
  importId: string | null;
  /** The day the statement's row gave. */
  rowDate: LocalDate;
}>;

/** The version of an entry that stands, and whether it was deleted. */
export type Standing = Readonly<{ id: string; undone: boolean }>;

export async function loadStanding(
  db: Db,
  userId: string,
): Promise<(id: string) => Standing> {
  const [previous, reversals] = await Promise.all([
    previousVersions(db, userId),
    db
      .selectFrom('transactions')
      .select('reverses_id')
      .where('user_id', '=', userId)
      .where('reverses_id', 'is not', null)
      .execute(),
  ]);
  const next = new Map<string, string>();
  for (const [later, earlier] of previous) next.set(earlier, later);
  const undone = new Set(reversals.map((r) => r.reverses_id));
  return (id) => {
    let current = id;
    const seen = new Set([id]);
    for (
      let later = next.get(current);
      later !== undefined && !seen.has(later);
      later = next.get(current)
    ) {
      current = later;
      seen.add(later);
    }
    return { id: current, undone: undone.has(current) };
  };
}

export async function loadStatementKeys(
  db: Db,
  userId: string,
  accountId?: string,
): Promise<StoredKey[]> {
  let query = db
    .selectFrom('statement_keys')
    .select([
      'account_id',
      'kind',
      'key',
      'transaction_id',
      'import_id',
      'row_date',
    ])
    .where('user_id', '=', userId);
  if (accountId !== undefined) {
    query = query.where('account_id', '=', accountId);
  }
  const rows = await query
    .orderBy('account_id')
    .orderBy('kind')
    .orderBy('key')
    .execute();
  return rows.map((row) => ({
    accountId: row.account_id,
    kind: row.kind as KeyKind,
    key: row.key,
    transactionId: row.transaction_id,
    importId: row.import_id,
    rowDate: row.row_date as LocalDate,
  }));
}

/** Remembers a row, taking over one whose entry was undone. */
export async function saveStatementKey(
  db: Db,
  userId: string,
  key: StoredKey,
): Promise<void> {
  const values = {
    transaction_id: key.transactionId,
    import_id: key.importId,
    row_date: key.rowDate,
  };
  await db
    .insertInto('statement_keys')
    .values({
      user_id: userId,
      account_id: key.accountId,
      kind: key.kind,
      key: key.key,
      ...values,
    })
    .onConflict((conflict) =>
      conflict
        .columns(['user_id', 'account_id', 'kind', 'key'])
        .doUpdateSet(values),
    )
    .execute();
}
