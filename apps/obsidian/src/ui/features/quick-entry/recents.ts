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
    };

const SHOWN = 6;
const SHOWN_CATEGORIES = 2;

/** Whether the text, or a word in it, starts with `query`. */
function startsAWord(text: string, query: string): boolean {
  const key = noteKey(text);
  return key.startsWith(query) || key.includes(` ${query}`);
}

/**
 * What the panel offers under the note: the recent ones while nothing is
 * typed, then the notes and categories that start with what is. Nothing once
 * the text is a note in full.
 */
export function suggestionsFor(
  note: string,
  recents: readonly Recent[],
  categories: readonly { readonly id: string; readonly label: string }[],
): Suggestion[] {
  const query = noteKey(note);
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
