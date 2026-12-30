import { spellingKey, type LocalDate } from '@allotr/shared';
import type { Chart } from '../ledger/chart.ts';
import { compareEntries } from '../ledger/order.ts';
import type {
  AccountId,
  CategoryId,
  PayeeId,
  Transaction,
  TransactionId,
} from '../ledger/types.ts';
import type { Payees } from './payees.ts';
import { isRefund } from './refunds.ts';

// How things were filed the last time: by note, a hint for the command line,
// which offers it and never uses it by itself; and by payee, the category a
// chosen payee brings when it has no default (ADR 0044).

type Kind = 'expense' | 'income';

export type LastUse = Readonly<{
  /** The note as that entry has it. */
  note: string;
  on: LocalDate;
  /** Null for a split, which has no one category. */
  categoryId: CategoryId | null;
  accountId: AccountId | null;
}>;

/** The latest entry of every note, the most recent note first. */
export type LastUses = Readonly<Record<Kind, ReadonlyMap<string, LastUse>>>;

/**
 * Reads the whole ledger once. Entries that were undone, with their undos,
 * are left out, so an edited entry counts as it is now.
 */
export function lastUses(
  chart: Chart,
  ledger: readonly Transaction[],
  /** Balance adjustments: nothing was bought, so none is a last use. */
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
    // A refund is not a use of the note: nothing was bought.
    if (adjustments.has(t.id) || isRefund(chart, t)) continue;
    const key = spellingKey(t.note);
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

/** The category each payee was last filed under, per kind. */
export type PayeeCategories = Readonly<
  Record<Kind, ReadonlyMap<PayeeId, CategoryId>>
>;

/**
 * The category of the latest entry of every payee that has one (a split has
 * none). Undone entries are left out. An adjustment has no payee.
 */
export function lastPayeeCategories(
  ledger: readonly Transaction[],
  payees: Payees,
): PayeeCategories {
  const undone = new Set<TransactionId>();
  for (const { id, reversesId } of ledger) {
    if (reversesId === null) continue;
    undone.add(id);
    undone.add(reversesId);
  }
  const found = {
    expense: new Map<PayeeId, CategoryId>(),
    income: new Map<PayeeId, CategoryId>(),
  };
  const latestFirst = ledger
    .filter((t) => t.payeeId !== null && !undone.has(t.id))
    .sort((a, b) => compareEntries(b, a));
  for (const t of latestFirst) {
    if (t.kind !== 'expense' && t.kind !== 'income') continue;
    const payee = t.payeeId === null ? undefined : payees.get(t.payeeId);
    if (payee === undefined || t.categoryId === null) continue;
    if (!found[t.kind].has(payee.id)) found[t.kind].set(payee.id, t.categoryId);
  }
  return found;
}

/** The shortest text that is looked up as the beginning of a note. */
const minPrefix = 2;

/**
 * The last use of the note this text spells, else of the most recent note
 * that begins with it.
 */
export function findLastUse(
  uses: LastUses,
  kind: Kind,
  text: string,
): Readonly<{ use: LastUse; match: 'exact' | 'prefix' }> | null {
  const key = spellingKey(text);
  if (key === null) return null;
  const exact = uses[kind].get(key);
  if (exact !== undefined) return { use: exact, match: 'exact' };
  if (key.length < minPrefix) return null;
  for (const [note, use] of uses[kind]) {
    if (note.startsWith(key)) return { use, match: 'prefix' };
  }
  return null;
}
