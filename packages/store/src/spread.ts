import type { Db } from './store.ts';

// Spread spending (ADR 0054): whether the daily number takes an expense line
// from every day left or from its own day. A posting keeps only what the user
// chose for it; the rest follow their category as it is now.

/**
 * Whether spending in a category is spread: its own setting, else its
 * parent's, else not. Merges are followed.
 */
export async function loadCategorySpreads(
  db: Db,
  userId: string,
): Promise<(categoryId: string) => boolean> {
  const rows = await db
    .selectFrom('categories')
    .select(['id', 'parent_id', 'merged_into_id', 'spread'])
    .where('user_id', '=', userId)
    .execute();
  const byId = new Map(rows.map((row) => [row.id, row]));
  return (categoryId) => {
    let row = byId.get(categoryId);
    // Merges form a chain at worst; the bound guards against a bad cycle.
    for (let hops = 0; hops < 8 && row?.merged_into_id != null; hops += 1) {
      row = byId.get(row.merged_into_id);
    }
    const parent = row?.parent_id == null ? undefined : byId.get(row.parent_id);
    return (row?.spread ?? parent?.spread ?? 0) === 1;
  };
}

/** What an entry line does, and what the user chose for it, if anything. */
export function spreadOf(
  choice: boolean | null | undefined,
  byCategory: boolean,
): { spread: boolean; spreadChoice?: boolean } {
  return choice == null
    ? { spread: byCategory }
    : { spread: choice, spreadChoice: choice };
}

/** A stored choice: 1, 0 or null for none. */
export function choiceOf(stored: number | null): boolean | undefined {
  return stored === null ? undefined : stored === 1;
}

/** What the user chose for each category a stored entry spends in. */
export async function choicesOfEntry(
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
      'postings.spread_choice',
    ])
    .where('postings.user_id', '=', userId)
    .where('postings.transaction_id', '=', id)
    .where('postings.spread_choice', 'is not', null)
    .execute();
  return new Map(
    rows.map((row) => [
      row.merged_into_id ?? row.category_id ?? '',
      row.spread_choice === 1,
    ]),
  );
}
