import type { Db } from './store.ts';

// Spread spending (ADR 0054): whether the daily number takes an expense line
// from every day left or from its own day.

/**
 * What `categoryId` says for a new entry: its own setting, else its parent's,
 * else against the day. Pass the category an entry is filed under, after
 * merges are followed.
 */
export async function categorySpreads(
  db: Db,
  userId: string,
  categoryId: string,
): Promise<boolean> {
  const row = await db
    .selectFrom('categories as c')
    .leftJoin('categories as parent', (join) =>
      join
        .onRef('parent.id', '=', 'c.parent_id')
        .onRef('parent.user_id', '=', 'c.user_id'),
    )
    .select(['c.spread', 'parent.spread as parent_spread'])
    .where('c.user_id', '=', userId)
    .where('c.id', '=', categoryId)
    .executeTakeFirst();
  return (row?.spread ?? row?.parent_spread ?? 0) === 1;
}

/** Each category a stored entry spends in, and whether that part is spread. */
export async function spreadOfEntry(
  db: Db,
  userId: string,
  id: string,
): Promise<ReadonlyMap<string, boolean>> {
  const rows = await db
    .selectFrom('postings')
    .leftJoin('categories', (join) =>
      join
        .onRef('categories.id', '=', 'postings.category_id')
        .onRef('categories.user_id', '=', 'postings.user_id'),
    )
    .select([
      'postings.category_id',
      'categories.merged_into_id',
      'postings.spread',
    ])
    .where('postings.user_id', '=', userId)
    .where('postings.transaction_id', '=', id)
    .where('postings.category_id', 'is not', null)
    .execute();
  return new Map(
    rows.map((row) => [
      row.merged_into_id ?? row.category_id ?? '',
      row.spread === 1,
    ]),
  );
}
