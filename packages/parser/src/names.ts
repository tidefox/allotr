import type { NameMatch } from '@allotr/shared';

// Finding the account, category, tag or person a typed name means. Until
// there are aliases (FR-I3), a name is its full text, a unique beginning of
// it, or its last word; case never matters, and a hyphen can stand for a
// space so that a name of several words can be typed as one.

export type Named = Readonly<{ id: string; name: string }>;

type Entry<T> = Readonly<{
  item: T;
  /** Compared first, so that `usd-card` and `usd card` can both exist. */
  exact: string;
  key: string;
  words: readonly string[];
}>;

export type NameIndex<T extends Named> = Readonly<{
  entries: readonly Entry<T>[];
  /** The most words any name has. */
  longest: number;
}>;

export type Found<T> = Readonly<{
  items: readonly T[];
  match: Exclude<NameMatch, 'default'>;
}>;

const plain = (text: string) =>
  text
    .normalize('NFKC')
    // Direction marks, joiners and emoji variation selectors.
    .replace(/[\p{Cf}\ufe0e\ufe0f]/gu, '')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();

const keyOf = (exact: string) =>
  exact.replace(/[\s\-_\u2010\u2011]+/gu, ' ').trim();

/** Names longer than this are never typed by hand. */
const MAX_TYPED = 120;

export function indexNames<T extends Named>(items: readonly T[]): NameIndex<T> {
  const entries = items.map((item) => {
    const exact = plain(item.name);
    const key = keyOf(exact);
    return { item, exact, key, words: key.split(' ') };
  });
  return {
    entries,
    longest: Math.max(
      1,
      ...entries.map(({ exact }) => exact.split(' ').length),
    ),
  };
}

/** The items with exactly this name; several when they share it. */
export function findExact<T extends Named>(
  index: NameIndex<T>,
  text: string,
): readonly T[] {
  if (text.length > MAX_TYPED) return [];
  const exact = plain(text);
  const key = keyOf(exact);
  if (key === '') return [];
  const same = index.entries.filter((entry) => entry.exact === exact);
  const found =
    same.length > 0 ? same : index.entries.filter((entry) => entry.key === key);
  return found.map(({ item }) => item);
}

/**
 * The items this is the beginning or the last word of. Both count alike: a
 * text that begins one name and ends another names neither.
 */
export function findPartial<T extends Named>(
  index: NameIndex<T>,
  text: string,
): Found<T> | null {
  if (text.length > MAX_TYPED) return null;
  const key = keyOf(plain(text));
  if (key === '') return null;
  const starts = index.entries.filter((entry) => entry.key.startsWith(key));
  const ends = index.entries.filter(
    (entry) => entry.words.at(-1) === key && !starts.includes(entry),
  );
  const items = [...starts, ...ends].map(({ item }) => item);
  if (items.length === 0) return null;
  return { items, match: starts.length > 0 ? 'prefix' : 'last-word' };
}

/** The items whose first or last whole word is this one. */
export function findByWord<T extends Named>(
  index: NameIndex<T>,
  text: string,
): readonly T[] {
  const key = keyOf(plain(text));
  if (key === '' || text.length > MAX_TYPED) return [];
  return index.entries
    .filter(({ words }) => words[0] === key || words.at(-1) === key)
    .map(({ item }) => item);
}

/**
 * Edits (insert, delete, replace, swap two neighbours) from `a` to `b`, or
 * null when there are more than `limit`.
 */
export function editDistance(
  a: string,
  b: string,
  limit: number,
): number | null {
  if (Math.abs(a.length - b.length) > limit) return null;
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const same = a.charAt(i - 1) === b.charAt(j - 1);
      let cost = Math.min(
        (previous[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + (same ? 0 : 1),
      );
      if (
        i > 1 &&
        j > 1 &&
        a.charAt(i - 1) === b.charAt(j - 2) &&
        a.charAt(i - 2) === b.charAt(j - 1)
      ) {
        cost = Math.min(cost, (before[j - 2] ?? 0) + 1);
      }
      row.push(cost);
    }
    if (Math.min(...row) > limit) return null;
    before = previous;
    previous = row;
  }
  const distance = previous[b.length] ?? 0;
  return distance <= limit ? distance : null;
}

/** How many slips a word of this length may have and still be recognised. */
const slips = (length: number) => (length <= 4 ? 1 : length <= 8 ? 2 : 3);

/**
 * The items spelled most like the text, compared with the whole name and
 * with its first and last word; empty when none is close.
 */
export function findClosest<T extends Named>(
  index: NameIndex<T>,
  text: string,
): readonly T[] {
  const key = keyOf(plain(text));
  if (key.length < 2 || key.length > 40) return [];
  let best = slips(key.length);
  let items: T[] = [];
  for (const { item, key: name, words } of index.entries) {
    for (const target of new Set([
      name,
      words[0] ?? name,
      words.at(-1) ?? name,
    ])) {
      const distance = editDistance(key, target, best);
      // A different word of the same length is not a slip.
      if (distance === null || distance >= Math.min(key.length, target.length))
        continue;
      if (distance < best) {
        best = distance;
        items = [];
      }
      if (!items.includes(item)) items.push(item);
    }
  }
  return items;
}
