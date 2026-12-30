import {
  money,
  type AccountView,
  type CategoryView,
  type EntryBudgetLineView,
  type Money,
  type TransactionView,
} from '@allotr/shared';
import { isEditable } from '@/features/ledger/edit-draft';
import { ledgerRows, type LedgerRow } from '@/features/ledger/rows';
import { categoryTitle } from '@/lib/entry-categories';

export type CoverLine = EntryBudgetLineView;

// What the detail pane shows of one entry, and which actions it offers. Pure:
// every figure is the server's, and nothing here adds or converts money.

export interface EntryPart {
  /** `Food › Groceries`. */
  name: string;
  /** For a split, or when the price was in another currency than the account. */
  amount: Money | null;
}

export interface EntrySide {
  role: 'from' | 'into' | 'to';
  name: string;
  /** What arrived, when a transfer changed the currency. */
  received: Money | null;
}

export interface EntryDetailModel {
  row: LedgerRow;
  /** The payee's name now, when the entry has one. */
  payee: string | null;
  /** The category with its parent, or every line of a split with its amount. */
  parts: EntryPart[];
  /** The account it left or came into; both for a transfer. */
  sides: EntrySide[];
  deleted: boolean;
  edited: boolean;
  /** Replaced by a newer version, so this one is history. */
  superseded: boolean;
  canEdit: boolean;
  canSplit: boolean;
  /** A logged expense in a category can be split with people. */
  canIou: boolean;
  canCover: boolean;
  canDelete: boolean;
  canRestore: boolean;
  /** A live refund, edited with its own sheet. */
  canEditRefund: boolean;
}

/** "Parent › Child" for a single category, else the entry's own title. */
export function categoryPath(
  entry: TransactionView,
  categories: readonly CategoryView[],
): string | null {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const own =
    entry.categoryId === null ? undefined : byId.get(entry.categoryId);
  if (own === undefined) return categoryTitle(entry, names) ?? null;
  return pathOf(own, byId);
}

function pathOf(
  category: CategoryView,
  byId: ReadonlyMap<string, CategoryView>,
): string {
  const parent =
    category.parentId === null ? undefined : byId.get(category.parentId);
  return parent === undefined
    ? category.name
    : `${parent.name} › ${category.name}`;
}

const flip = (m: Money): Money => money(-m.amountMinor, m.currency);

/** The entry's categories as the server booked them, a split line by line. */
export function entryParts(
  entry: TransactionView,
  categories: readonly CategoryView[],
): EntryPart[] {
  const single = entry.categoryId !== null;
  const byId = new Map(categories.map((c) => [c.id, c]));
  const own = entry.postings.find((p) => p.systemRole === null);
  // An expense books its lines positive; an income and a refund negative.
  const incoming = entry.kind === 'income' || entry.refundOf !== undefined;
  const parts = entry.postings.flatMap((posting) => {
    if (posting.categoryId === null) return [];
    const category = byId.get(posting.categoryId);
    if (category === undefined) return [];
    const foreign = posting.amount.currency !== own?.amount.currency;
    return [
      {
        name: pathOf(category, byId),
        amount:
          single && !foreign
            ? null
            : incoming
              ? flip(posting.amount)
              : posting.amount,
      },
    ];
  });
  if (parts.length > 0) return parts;
  const path = categoryPath(entry, categories);
  return path === null ? [] : [{ name: path, amount: null }];
}

/** Where the money left and where it arrived. */
export function entrySides(
  entry: TransactionView,
  row: LedgerRow,
): EntrySide[] {
  const [first, second] = row.accounts;
  if (first === undefined) return [];
  if (second === undefined) {
    const into = row.amount !== null && row.amount.amountMinor > 0;
    return [{ role: into ? 'into' : 'from', name: first, received: null }];
  }
  const arrived = entry.postings.find(
    (p) => p.systemRole === null && p.amount.amountMinor > 0,
  )?.amount;
  return [
    { role: 'from', name: first, received: null },
    {
      role: 'to',
      name: second,
      received:
        arrived === undefined || arrived.currency === row.amount?.currency
          ? null
          : arrived,
    },
  ];
}

/**
 * The largest of these amounts, for the width of a bar only (ADR 0030): one
 * in another currency than the open entry's does not compare.
 */
export function largestOf(
  amount: Money | null,
  rows: readonly { readonly amount: Money | null }[],
): number {
  return [amount, ...rows.map((r) => r.amount)]
    .filter((m) => m !== null && m.currency === amount?.currency)
    .reduce((n, m) => Math.max(n, Math.abs(m?.amountMinor ?? 0)), 0);
}

export function entryDetail(
  entry: TransactionView,
  accounts: readonly AccountView[],
  categories: readonly CategoryView[],
): EntryDetailModel {
  const [row] = ledgerRows([entry], accounts, categories);
  if (row === undefined) throw new Error('ledgerRows returned no row');
  const deleted = entry.reversedById !== null;
  const superseded = entry.replacedById !== null;
  const live = !deleted && !superseded;
  const real = entry.kind !== 'reversal' && entry.kind !== 'budget_switch';
  const editable = live && isEditable(entry);
  const refund = entry.refundOf !== undefined;
  return {
    row,
    payee: entry.payee?.name ?? null,
    parts: entryParts(entry, categories),
    sides: entrySides(entry, row),
    deleted,
    edited: entry.replacesId !== null,
    superseded,
    canEdit: editable,
    canSplit: editable && entry.kind !== 'transfer',
    canIou: editable && entry.kind === 'expense' && entry.categoryId !== null,
    canCover:
      live && entry.kind === 'expense' && entry.adjustment !== true && !refund,
    canEditRefund: live && refund,
    canDelete: live && real,
    // Only an undone entry that was not already brought back.
    canRestore: deleted && real && entry.restoredById === null,
  };
}

/** The covers a line shows: sources that paid, in the cover order. */
export function coverParts(line: CoverLine): CoverLine['covers'] {
  return line.covers.filter((c) => c.amount.amountMinor !== 0);
}

/** Does the line show anything beyond the entry's own budget paying? */
export function isCovered(line: CoverLine): boolean {
  return (
    coverParts(line).length > 0 ||
    line.uncovered.amountMinor !== 0 ||
    line.overridden
  );
}

/** The first line that has cover to look at or change; the sheet edits it. */
export function coverLine(
  lines: readonly CoverLine[] | undefined,
): CoverLine | undefined {
  return lines?.find(isCovered);
}
