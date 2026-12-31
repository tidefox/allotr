import {
  spellingKey,
  type AccountView,
  type CategoryView,
  type Money,
  type TransactionView,
} from '@allotr/shared';
import type { EntryKind } from './draft.ts';

// The notes of earlier entries and how the latest entry of each was filed.
// The log panel offers them, and takes the usual account and category of the
// note that is typed from them (ADR 0041, ADR 0044).

export interface Recent {
  readonly note: string;
  /** What left or reached the account, without a sign, in its currency. */
  readonly amount: Money;
  /** Null when the entry was split or its category cannot be used. */
  readonly categoryId: string | null;
  /** Null when the account is archived. */
  readonly accountId: string | null;
  /** Where a transfer went; null for the rest. */
  readonly toAccountId: string | null;
}

/** Two spellings of one note compare the same; a blank one is ''. */
const noteKey = (note: string) => spellingKey(note) ?? '';

/**
 * The latest entry per note, in the order given (newest first). Entries that
 * paid a bill stay out: the bill is paid from the bill, not logged again.
 */
export function recentNotes(
  transactions: readonly TransactionView[],
  kind: EntryKind,
  accounts: readonly AccountView[],
  categories: readonly CategoryView[],
): Recent[] {
  const open = new Set(accounts.filter((a) => !a.archived).map((a) => a.id));
  const usable = new Set(
    categories
      .filter((c) => c.kind === kind && c.mergedIntoId === null)
      .map((c) => c.id),
  );
  const seen = new Map<string, Recent>();
  for (const entry of transactions) {
    if (entry.kind !== kind || entry.reversedById !== null) continue;
    if (entry.note === null || entry.billId !== null) continue;
    // A balance adjustment is not something to log again.
    if (entry.adjustment === true) continue;
    const key = noteKey(entry.note);
    if (key === '' || seen.has(key)) continue;
    const own = entry.postings.filter((p) => p.systemRole === null);
    const out = own.find((p) => p.amount.amountMinor < 0);
    const into = own.find((p) => p.amount.amountMinor > 0);
    const main = kind === 'income' ? into : out;
    if (main === undefined) continue;
    const known = (id: string | undefined) =>
      id !== undefined && open.has(id) ? id : null;
    seen.set(key, {
      note: entry.note.trim(),
      amount: {
        ...main.amount,
        amountMinor: Math.abs(main.amount.amountMinor),
      },
      categoryId:
        entry.categoryId !== null && usable.has(entry.categoryId)
          ? entry.categoryId
          : null,
      accountId: known(main.accountId),
      toAccountId: kind === 'transfer' ? known(into?.accountId) : null,
    });
  }
  return [...seen.values()];
}

/** The latest entry with exactly this note. */
export function usualFor(
  note: string,
  recents: readonly Recent[],
): Recent | undefined {
  const key = noteKey(note);
  return key === ''
    ? undefined
    : recents.find((recent) => noteKey(recent.note) === key);
}

export type Suggestion =
  | { readonly type: 'note'; readonly recent: Recent }
  | {
      readonly type: 'category';
      readonly id: string;
      readonly label: string;
      /** Offered before anything is typed: it sets the category and no more. */
      readonly chip?: true;
    };

const SHOWN = 6;
const SHOWN_CATEGORIES = 2;

/**
 * The categories offered before anything is typed: the last one used, then
 * the most used over these entries (newest first), ties by the latest use.
 * `categories` are those that can be chosen for the kind. A transfer has none.
 */
export function categoryChips(
  transactions: readonly TransactionView[],
  kind: EntryKind,
  categories: readonly { readonly id: string }[],
  lastId: string | undefined,
): string[] {
  if (kind === 'transfer') return [];
  const usable = new Set(categories.map(({ id }) => id));
  // Insertion order is the order of latest use.
  const uses = new Map<string, number>();
  for (const entry of transactions) {
    if (entry.kind !== kind || entry.reversedById !== null) continue;
    // Bills are paid from the bill, and an adjustment is not logged again.
    if (entry.billId !== null || entry.adjustment === true) continue;
    const id = entry.categoryId;
    if (id === null || !usable.has(id)) continue;
    uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  const often = [...uses].sort(([, a], [, b]) => b - a).map(([id]) => id);
  const first = lastId !== undefined && usable.has(lastId) ? [lastId] : [];
  return [...new Set([...first, ...often])].slice(0, SHOWN);
}

/** What the phone's category grid holds: two rows of three. */
const GRID = 6;

/**
 * The categories in the phone's grid, which stays at two rows: the chips, then
 * the others in their own order, `taken` cells fewer. The chosen one is always
 * among them. `more` when some are left out: that takes a cell too.
 */
export function gridCategories(
  chips: readonly string[],
  all: readonly string[],
  chosenId: string,
  taken = 0,
): { ids: string[]; more: boolean } {
  const known = new Set(all);
  const order = [...new Set([...chips, ...all])].filter((id) => known.has(id));
  const more = order.length > GRID - taken;
  const ids = order.slice(0, Math.max(1, GRID - taken - (more ? 1 : 0)));
  if (known.has(chosenId) && !ids.includes(chosenId))
    ids[ids.length - 1] = chosenId;
  return { ids, more };
}

/** Whether the text, or a word in it, starts with `query`. */
function startsAWord(text: string, query: string): boolean {
  const key = noteKey(text);
  return key.startsWith(query) || key.includes(` ${query}`);
}

/**
 * What the panel offers under the note: while nothing is typed the category
 * `chips`, or the recent notes when there are no chips to speak of (a
 * transfer); then the notes and categories that start with what is. Nothing
 * once the text is a note in full.
 */
export function suggestionsFor(
  note: string,
  recents: readonly Recent[],
  categories: readonly { readonly id: string; readonly label: string }[],
  chips?: readonly string[],
): Suggestion[] {
  const query = noteKey(note);
  if (query === '' && chips !== undefined)
    return chips.flatMap((id) => {
      const found = categories.find((category) => category.id === id);
      return found === undefined
        ? []
        : [{ type: 'category', id, label: found.label, chip: true } as const];
    });
  if (query === '')
    return recents
      .slice(0, SHOWN)
      .map((recent) => ({ type: 'note', recent }) as const);
  if (usualFor(note, recents) !== undefined) return [];
  const notes = recents
    .filter((recent) => startsAWord(recent.note, query))
    .slice(0, SHOWN - SHOWN_CATEGORIES)
    .map((recent) => ({ type: 'note', recent }) as const);
  const found = categories
    .filter(({ label }) =>
      startsAWord(label.slice(label.lastIndexOf('/') + 1), query),
    )
    .slice(0, SHOWN - notes.length)
    .map(({ id, label }) => ({ type: 'category', id, label }) as const);
  return [...notes, ...found];
}
