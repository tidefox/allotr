import {
  type LineProblemCode,
  type NameMatch,
  type ParsedAccount,
  type ParsedName,
  type ParsedPerson,
} from '@allotr/shared';
import {
  addMissing,
  addPiece,
  addProblem,
  addUnknown,
  atEnd,
  named,
  numberIn,
  type Draft,
  type LineAccount,
  type Span,
} from './draft.ts';
import {
  dateWords,
  looksLikeDate,
  looksLikeTime,
  readDate,
  readTime,
  type Reading,
} from './dates.ts';
import {
  findByWord,
  findClosest,
  findExact,
  findPartial,
  indexNames,
  type Found,
  type NameIndex,
  type Named,
} from './names.ts';
import { joined, type Token } from './tokens.ts';

// The pieces after the amount: names, dates, times and markers.

/**
 * Marks spending paid with money that was never the user's to budget
 * (docs/domain.md "Funding"). Its spelling is provisional.
 */
export const outsideMarker = '!outside';

/**
 * Spread over the days left, or counted against its own day, whatever the
 * category says (docs/domain.md "Spread spending").
 */
export const spreadMarker = '!spread';
export const todayMarker = '!today';

export type Marker = 'outside' | 'spread' | 'today';
const markers: ReadonlyMap<string, Marker> = new Map([
  [outsideMarker, 'outside'],
  [spreadMarker, 'spread'],
  [todayMarker, 'today'],
]);

/** The most tags, people or shares an entry can have. */
export const maxPieces = 20;
const maxName = 100;

export type Shape =
  | 'account'
  | 'tag'
  | 'marker'
  | 'owe'
  | 'from'
  | 'number'
  | 'date'
  | 'time'
  | 'word';

export function shapeOf(token: Token): Shape {
  const { text } = token;
  if (text.startsWith('@')) return 'account';
  if (text.startsWith('#')) return 'tag';
  if (text.startsWith('!')) return 'marker';
  if (/^owe:/i.test(text)) return 'owe';
  if (/^from:/i.test(text)) return 'from';
  if (numberIn(token) !== null) return 'number';
  if (looksLikeDate(text)) return 'date';
  if (looksLikeTime(text)) return 'time';
  return 'word';
}

/** How many plain words follow each other from `from` on. */
export function wordsFrom(tokens: readonly Token[], from: number): number {
  let count = 0;
  for (const token of tokens.slice(from)) {
    if (shapeOf(token) !== 'word') break;
    count += 1;
  }
  return count;
}

/** The longest run of words from `from` on that is somebody's full name. */
export function longestExact<T extends Named>(
  draft: Draft,
  index: NameIndex<T>,
  tokens: readonly Token[],
  from: number,
): Readonly<{ items: readonly T[]; count: number }> | null {
  const most = Math.min(index.longest, tokens.length - from);
  for (let count = most; count > 0; count -= 1) {
    const { text } = joined(draft.line, tokens.slice(from, from + count));
    const items = findExact(index, text);
    if (items.length > 0) return { items, count };
  }
  return null;
}

type NameResult<T> = Readonly<{
  /** What was found: one item, or why there is none. */
  item: T | null;
  match: NameMatch;
  /** More than one when the text is shared. */
  items: readonly T[];
  span: Span;
  /** Tokens used. */
  count: number;
}>;

/**
 * Reads a name that follows a sigil (`@`, `#`). The words after it belong
 * to the name only when together they name something.
 */
function readName<T extends Named>(
  draft: Draft,
  index: NameIndex<T>,
  tokens: readonly Token[],
  at: number,
  skip: number,
): NameResult<T> {
  const first = tokens[at];
  if (first === undefined) throw new RangeError('No name to read.');
  const words = 1 + wordsFrom(tokens, at + 1);
  const most = Math.min(index.longest, tokens.length - at);
  // The most words win, and a full name before a shortened one, so that
  // "@home o" is on its way to "Home office" even when "Home" exists.
  for (let count = most; count > 0; count -= 1) {
    const span = joined(draft.line, tokens.slice(at, at + count));
    const typed = span.text.slice(skip);
    const exact = findExact(index, typed);
    const found: Found<T> | null =
      exact.length > 0
        ? { items: exact, match: 'name' }
        : count <= words
          ? findPartial(index, typed)
          : null;
    if (found === null) continue;
    const { items, match } = found;
    const [item] = items;
    return {
      item: items.length === 1 && item !== undefined ? item : null,
      match,
      items,
      span,
      count,
    };
  }
  return { item: null, match: 'name', items: [], span: first, count: 1 };
}

export const parsedAccount = (
  { id, name, currency }: LineAccount,
  match: NameMatch,
): ParsedAccount => ({ id, name, currency, match });

export const parsedName = (
  { id, name }: Named,
  match: NameMatch,
): ParsedName => ({ id, name, match });

/** Records that a name is unknown or shared, with what it may have meant. */
export function nameProblem(
  draft: Draft,
  unknown: LineProblemCode,
  ambiguous: LineProblemCode,
  index: NameIndex<Named>,
  result: Readonly<{ items: readonly Named[]; span: Span }>,
  sigil: string,
): void {
  const text = draft.line.slice(result.span.start, result.span.end);
  const shared = result.items.length > 0;
  const candidates = named(
    shared ? result.items : findClosest(index, text.slice(sigil.length)),
    sigil,
  );
  addProblem(
    draft,
    shared ? ambiguous : unknown,
    result.span,
    candidates[0]?.text ?? null,
    candidates,
  );
}

export type AccountResult = Readonly<{
  account: ParsedAccount | null;
  span: Span;
  count: number;
}>;

/** `"@" account` */
export function readAccount(
  draft: Draft,
  tokens: readonly Token[],
  at: number,
): AccountResult {
  const token = tokens[at];
  if (token === undefined || token.text === '@') {
    addMissing(draft, 'account');
    return { account: null, span: token ?? { start: 0, end: 0 }, count: 1 };
  }
  const found = readName(draft, draft.accounts, tokens, at, 1);
  if (found.item === null) {
    nameProblem(
      draft,
      'unknown-account',
      'ambiguous-account',
      draft.accounts,
      found,
      '@',
    );
    return { account: null, span: found.span, count: found.count };
  }
  return {
    account: parsedAccount(found.item, found.match),
    span: found.span,
    count: found.count,
  };
}

/** `"#" tag`. Returns the tokens used. */
export function readTag(
  draft: Draft,
  tokens: readonly Token[],
  at: number,
): Readonly<{ span: Span; count: number; known: boolean }> {
  const token = tokens[at];
  if (token === undefined || token.text === '#') {
    addMissing(draft, 'tag');
    return { span: token ?? { start: 0, end: 0 }, count: 1, known: false };
  }
  const found = readName(draft, draft.tags, tokens, at, 1);
  const { item, match, span, count } = found;
  if (item === null) {
    nameProblem(draft, 'unknown-tag', 'ambiguous-tag', draft.tags, found, '#');
    return { span, count, known: false };
  }
  addPiece(draft, 'tag', span);
  const { tags } = draft.result;
  if (!tags.some((tag) => tag.id === item.id)) {
    tags.push(parsedName(item, match));
    if (tags.length === maxPieces + 1) addProblem(draft, 'too-many', span);
  }
  return { span, count, known: true };
}

/** `"!outside"`, `"!spread"` or `"!today"`, when it is there in full. */
export function readMarker(draft: Draft, token: Token): Marker | null {
  const text = token.text.toLowerCase();
  const marker = markers.get(text);
  if (marker !== undefined) return marker;
  if (
    atEnd(draft, token) &&
    [...markers.keys()].some((name) => name.startsWith(text))
  ) {
    addMissing(draft, 'marker');
  } else {
    const [like] = findClosest(markerNames, text);
    addProblem(draft, 'unknown-marker', token, like?.name ?? outsideMarker);
  }
  return null;
}

/**
 * `"owe:" name`. People are free text, so a new name is fine; a known one is
 * recognised in full or by its whole first or last word. Anything shorter
 * only gives a suggestion: it would decide who owes the money.
 */
export function readPerson(
  draft: Draft,
  tokens: readonly Token[],
  at: number,
): Readonly<{ person: ParsedPerson; span: Span; count: number }> {
  const token = tokens[at];
  const nobody = { name: null, known: false, suggestion: null, amount: null };
  if (token === undefined) {
    return { person: nobody, span: { start: 0, end: 0 }, count: 1 };
  }
  const skip = 'owe:'.length;
  if (token.text.length === skip) {
    addMissing(draft, 'person');
    return { person: nobody, span: token, count: 1 };
  }
  const { people } = draft;
  const most = Math.min(people.longest, tokens.length - at);
  for (let count = most; count > 0; count -= 1) {
    const span = joined(draft.line, tokens.slice(at, at + count));
    const typed = span.text.slice(skip);
    const exact = findExact(people, typed);
    const found = exact.length > 0 ? exact : findByWord(people, typed);
    const [item] = found;
    if (found.length === 1 && item !== undefined) {
      const person = { ...nobody, name: item.name, known: true };
      return { person, span, count };
    }
  }
  const name = token.text.slice(skip);
  if (name.length > maxName) addProblem(draft, 'too-long', token);
  const [like] = findPartial(people, name)?.items ?? findClosest(people, name);
  return {
    person: { ...nobody, name, suggestion: like?.name ?? null },
    span: token,
    count: 1,
  };
}

function report<T>(
  draft: Draft,
  token: Token,
  field: 'date' | 'time',
  reading: Reading<T>,
): T | null {
  if (reading.kind === 'ok') return reading.value;
  if (reading.kind === 'partial') {
    addMissing(draft, field);
    return null;
  }
  const code =
    field === 'time'
      ? 'invalid-time'
      : reading.kind === 'ambiguous'
        ? 'ambiguous-date'
        : 'invalid-date';
  addProblem(
    draft,
    code,
    token,
    reading.suggestion,
    reading.candidates.map((text) => ({ text, id: null })),
  );
  return null;
}

/** Records the date; null while it cannot be read. */
export function takeDate(draft: Draft, token: Token): boolean {
  const { today } = draft.context;
  const reading = readDate(token.text, today, atEnd(draft, token));
  draft.result.date = report(draft, token, 'date', reading);
  if (draft.result.date === null) return false;
  addPiece(draft, 'date', token);
  return true;
}

export function takeTime(draft: Draft, token: Token): boolean {
  const reading = readTime(token.text, atEnd(draft, token));
  draft.result.time = report(draft, token, 'time', reading);
  if (draft.result.time === null) return false;
  addPiece(draft, 'time', token);
  return true;
}

const markerNames = indexNames(
  [...markers.keys()].map((name) => ({ id: name, name })),
);

const keywords = indexNames(
  [...dateWords, outsideMarker, spreadMarker].map((name) => ({
    id: name,
    name,
  })),
);

/** Words where the grammar has none. They may well be the payee. */
export function unexpectedWords(draft: Draft, span: Token): void {
  const [like] =
    findPartial(keywords, span.text)?.items ?? findClosest(keywords, span.text);
  addProblem(draft, 'unexpected-word', span, like?.name ?? null);
  addUnknown(draft, span);
}
