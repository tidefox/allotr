import type { LocalDate } from '@allotr/shared';
import type { Chart } from '../ledger/chart.ts';
import { compareEntries } from '../ledger/order.ts';
import type {
  AccountId,
  CategoryId,
  Transaction,
  TransactionId,
} from '../ledger/types.ts';
import { payeeKey } from './payees.ts';

// How a payee was filed the last time: a hint for the command line, which
// offers it and never uses it by itself. As in the payee report, an entry's
// payee is its note.

type Kind = 'expense' | 'income';

export type LastUse = Readonly<{
  /** The payee as that entry has it. */
  note: string;
  on: LocalDate;
  /** Null for a split, which has no one category. */
  categoryId: CategoryId | null;
  accountId: AccountId | null;
}>;

/** The latest entry of every payee, the most recent payee first. */
export type LastUses = Readonly<Record<Kind, ReadonlyMap<string, LastUse>>>;

/**
 * Reads the whole ledger once. Entries that were undone, with their undos,
 * are left out, so an edited entry counts as it is now.
 */
export function lastUses(
  chart: Chart,
  ledger: readonly Transaction[],
  /** Balance adjustments: no one was paid, so none is a last use. */
  adjustments: ReadonlySet<TransactionId> = new Set(),
): LastUses {
  const undone = new Set<TransactionId>();
  for (const { id, reversesId } of ledger) {
    if (reversesId === null) continue;
    undone.add(id);
    undone.add(reversesId);
  }
  const uses = {
    expense: new Map<string, LastUse>(),
    income: new Map<string, LastUse>(),
  };
  const latestFirst = ledger
    .filter((t) => t.note !== null && !undone.has(t.id))
    .sort((a, b) => compareEntries(b, a));
  for (const t of latestFirst) {
    if (t.kind !== 'expense' && t.kind !== 'income') continue;
    if (adjustments.has(t.id)) continue;
    const key = payeeKey(t.note);
    if (key === null || t.note === null || uses[t.kind].has(key)) continue;
    const own = t.postings.find(
      (p) => chart.get(p.accountId)?.systemRole === null,
    );
    uses[t.kind].set(key, {
      note: t.note,
      on: t.occurredOn,
      categoryId: t.categoryId,
      accountId: own?.accountId ?? null,
    });
  }
  return uses;
}

/** The shortest text that is looked up as the beginning of a payee. */
const minPrefix = 2;

/**
 * The last use of the payee this text names, else of the most recent payee
 * that begins with it.
 */
export function findLastUse(
  uses: LastUses,
  kind: Kind,
  text: string,
): Readonly<{ use: LastUse; match: 'exact' | 'prefix' }> | null {
  const key = payeeKey(text);
  if (key === null) return null;
  const exact = uses[kind].get(key);
  if (exact !== undefined) return { use: exact, match: 'exact' };
  if (key.length < minPrefix) return null;
  for (const [payee, use] of uses[kind]) {
    if (payee.startsWith(key)) return { use, match: 'prefix' };
  }
  return null;
}
