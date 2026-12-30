import type { TransactionId, TransactionKind } from '../ledger/types.ts';
import type { LedgerView } from './types.ts';

// Which entries are balance adjustments (ADR 0043). An entry is one because
// a reconciliation links to it, whatever category it carries, so every
// projection and every total asks here rather than looking at categories.

/** What a version of an entry says about itself. */
export type AdjustmentHistory = Readonly<{
  /** The entry this one replaced in an edit, or restored; undefined for none. */
  previousOf: (id: TransactionId) => TransactionId | undefined;
  /** Its category, or that of any of its lines; null for none. */
  categoryOf: (id: TransactionId) => string | null;
  kindOf: (id: TransactionId) => TransactionKind | undefined;
}>;

/**
 * The versions of the entry `linked` (newest) to oldest, the entry it was
 * first recorded as last.
 */
export function entryLineage(
  linked: TransactionId,
  previousOf: AdjustmentHistory['previousOf'],
): TransactionId[] {
  const chain = [linked];
  const seen = new Set<TransactionId>(chain);
  for (let id = previousOf(linked); id !== undefined; id = previousOf(id)) {
    if (seen.has(id)) break;
    seen.add(id);
    chain.push(id);
  }
  return chain;
}

/**
 * Whether a version of an adjustment is still one: the same kind of entry,
 * with no category or the one the adjustment was first recorded under.
 * Giving it another category explains it, and it counts as an ordinary
 * entry. `lineage` is the adjustment's, newest first.
 */
export function isAdjustmentVersion(
  id: TransactionId,
  lineage: readonly TransactionId[],
  history: AdjustmentHistory,
): boolean {
  const [linked] = lineage;
  const first = lineage.at(-1);
  if (linked === undefined || first === undefined) return false;
  const category = history.categoryOf(id);
  return (
    history.kindOf(id) === history.kindOf(linked) &&
    (category === null || category === history.categoryOf(first))
  );
}

/**
 * Every adjustment among the entries: those reconciliations link to, and
 * their earlier versions that were still unexplained. Their undos are
 * added by `adjustmentEntries`.
 */
export function adjustmentVersions(
  linked: Iterable<TransactionId>,
  history: AdjustmentHistory,
): Set<TransactionId> {
  const found = new Set<TransactionId>();
  for (const id of linked) {
    const lineage = entryLineage(id, history.previousOf);
    found.add(id);
    for (const version of lineage) {
      if (isAdjustmentVersion(version, lineage, history)) found.add(version);
    }
  }
  return found;
}

/** The adjustments of a view, and their undos. */
export function adjustmentEntries(
  view: Pick<LedgerView, 'ledger' | 'reconcileAdjustments'>,
): ReadonlySet<TransactionId> {
  const found = new Set(view.reconcileAdjustments ?? []);
  for (const t of view.ledger) {
    if (t.reversesId !== null && found.has(t.reversesId)) found.add(t.id);
  }
  return found;
}
