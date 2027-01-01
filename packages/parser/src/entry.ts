import {
  money,
  type CurrencyCode,
  type LineProblemCode,
  type ParsedAccount,
  type ParsedName,
  type ParsedPerson,
} from '@allotr/shared';
import { currencyOf, readHead, type Head } from './amount.ts';
import {
  addMissing,
  addNotice,
  addPiece,
  addProblem,
  addUnknown,
  maxProblems,
  named,
  numberIn,
  readNumber,
  sumOf,
  type Draft,
  type LineCategory,
  type Span,
  type TypedNumber,
} from './draft.ts';
import {
  findClosest,
  findPartial,
  indexNames,
  type NameIndex,
} from './names.ts';
import {
  longestExact,
  maxPieces,
  nameProblem,
  parsedAccount,
  parsedName,
  readAccount,
  readMarker,
  readPerson,
  readTag,
  shapeOf,
  takeDate,
  takeTime,
  unexpectedWords,
  wordsFrom,
} from './pieces.ts';
import { joined, type Token } from './tokens.ts';

// `entry`, `split` and `iou` of docs/grammar.md: the lines that start with a
// `+` or a `-`. One pass over the words records what each is; the amounts
// are read afterwards, because their currency depends on the account.

type Kind = 'expense' | 'income';

/** The pieces after the category, in the order the grammar has them. */
type Tail =
  | 'account'
  | 'date'
  | 'time'
  | 'outside'
  | 'spread'
  | 'tag'
  | 'owe'
  | 'from'
  | 'note';
const order: readonly Tail[] = [
  'account',
  'date',
  'time',
  'outside',
  'spread',
  'tag',
  'owe',
];

// What each form takes. A split takes nothing after its shares, and a split
// bill keeps no funding (docs/domain.md "IOUs").
const allowed: Readonly<Record<'entry' | 'split' | 'owe', readonly Tail[]>> = {
  entry: ['account', 'date', 'time', 'outside', 'spread', 'tag', 'note'],
  split: [],
  owe: ['account', 'date', 'time', 'spread', 'tag', 'owe', 'note'],
};

type Share = {
  category: ParsedName | null;
  source: LineCategory | null;
  span: Span;
  number: TypedNumber | null;
};

type Seen = {
  readonly head: Head;
  readonly shares: Share[];
  account: Readonly<{ found: ParsedAccount | null; span: Span }> | null;
  charged: TypedNumber | null;
  readonly people: {
    person: ParsedPerson;
    span: Span;
    number: TypedNumber | null;
  }[];
  readonly tail: { piece: Tail; span: Span }[];
};

// --------------------------------------------------------------- category

type Categories = Readonly<{
  /** Those the sign allows. */
  usable: NameIndex<LineCategory>;
  others: NameIndex<LineCategory>;
}>;

function categoriesFor(draft: Draft, kind: Kind | null): Categories {
  const fits = (c: LineCategory) =>
    kind === null ? c.kind !== 'transfer' : c.kind === kind;
  const { categories } = draft.context;
  return {
    usable: indexNames(categories.filter(fits)),
    others: indexNames(categories.filter((c) => !fits(c))),
  };
}

/** Reads a category at `at`. Returns the words used, 0 for none. */
function readCategory(
  draft: Draft,
  categories: Categories,
  tokens: readonly Token[],
  at: number,
  shares: Share[],
): number {
  const token = tokens[at];
  if (token === undefined || /^[@#!]/.test(token.text)) return 0;
  const spanOf = (count: number) =>
    joined(draft.line, tokens.slice(at, at + count));
  const add = (
    item: LineCategory | null,
    match: 'name' | 'prefix' | 'last-word',
    span: Span,
  ) => {
    if (item !== null) addPiece(draft, 'category', span);
    shares.push({
      category: item === null ? null : parsedName(item, match),
      source: item,
      span,
      number: null,
    });
  };
  const report = (items: readonly LineCategory[], span: Span) => {
    nameProblem(
      draft,
      'unknown-category',
      'ambiguous-category',
      categories.usable,
      { items, span },
      '',
    );
    add(null, 'name', span);
  };

  // A shortened name has to stand alone: "green basket" is not "Greens".
  // It is read before a shorter full name, so that "home o" is on its way
  // to "Home office" even when "Home" exists.
  const count = wordsFrom(tokens, at);
  const span = spanOf(count);
  const exact = longestExact(draft, categories.usable, tokens, at);
  const partial =
    exact !== null && exact.count >= count
      ? null
      : findPartial(categories.usable, span.text);
  if (partial !== null) {
    const [item, second] = partial.items;
    if (item !== undefined && second === undefined) {
      add(item, partial.match, span);
    } else {
      report(partial.items, span);
    }
    return count;
  }
  if (exact !== null) {
    const [item, second] = exact.items;
    const name = spanOf(exact.count);
    if (item !== undefined && second === undefined) add(item, 'name', name);
    else report(exact.items, name);
    return exact.count;
  }
  if (count === 0) return 0;
  const other = longestExact(draft, categories.others, tokens, at);
  if (other?.count === count) {
    const close = named(findClosest(categories.usable, span.text));
    addProblem(draft, 'category-kind', span, close[0]?.text ?? null, close);
    add(null, 'name', span);
    return count;
  }
  report([], span);
  addUnknown(draft, span);
  return count;
}

// ------------------------------------------------------------------ words

function readWords(
  draft: Draft,
  tokens: readonly Token[],
  head: Head,
  categories: Categories,
): Seen {
  const seen: Seen = {
    head,
    shares: [],
    account: null,
    charged: null,
    people: [],
    tail: [],
  };
  const { result } = draft;
  let stage = -1;
  /** What the word just before was, for the numbers that belong to it. */
  let before: 'category' | 'account' | null = null;
  const once = new Set<Tail>();

  /** Notes where a piece stands; false when it is there already. */
  const place = (piece: Tail, span: Span): boolean => {
    seen.tail.push({ piece, span });
    if (piece !== 'tag' && piece !== 'owe' && piece !== 'from') {
      if (once.has(piece)) {
        addProblem(draft, 'repeated', span, '');
        return false;
      }
      once.add(piece);
    }
    const now = order.indexOf(piece);
    if (now === -1) return true;
    if (now < stage) addProblem(draft, 'out-of-order', span);
    stage = Math.max(stage, now);
    return true;
  };

  let at = head.next;
  while (at < tokens.length && result.problems.length < maxProblems) {
    const token = tokens[at];
    if (token === undefined) break;
    const last = seen.shares.at(-1);
    if (last === undefined || last.number !== null) {
      const count = readCategory(draft, categories, tokens, at, seen.shares);
      if (count > 0) {
        const share = seen.shares.at(-1);
        if (stage >= 0 && share?.category != null) {
          addProblem(draft, 'out-of-order', share.span);
        }
        at += count;
        before = 'category';
        continue;
      }
    }

    const previous = before;
    before = null;
    switch (shapeOf(token)) {
      case 'word': {
        const count = wordsFrom(tokens, at);
        unexpectedWords(
          draft,
          joined(draft.line, tokens.slice(at, at + count)),
        );
        at += count;
        continue;
      }
      case 'number': {
        const number = numberIn(token);
        if (previous === 'category' && last !== undefined) last.number = number;
        else if (previous === 'account') seen.charged = number;
        else addProblem(draft, 'unexpected-number', token);
        break;
      }
      case 'account': {
        // Placed first, so that a second account is not read at all.
        if (once.has('account')) {
          place('account', token);
          break;
        }
        const { account, span, count } = readAccount(draft, tokens, at);
        place('account', span);
        seen.account = { found: account, span };
        if (account !== null) addPiece(draft, 'account', span);
        at += count;
        before = 'account';
        continue;
      }
      case 'date':
        if (place('date', token)) takeDate(draft, token);
        break;
      case 'time':
        if (place('time', token)) takeTime(draft, token);
        break;
      case 'marker': {
        const marker = readMarker(draft, token);
        if (marker === 'outside') {
          if (!place('outside', token)) break;
          result.funding = 'outside';
          addPiece(draft, 'funding', token);
        } else if (marker !== null && place('spread', token)) {
          result.spread = marker === 'spread';
          addPiece(draft, 'spread', token);
        }
        break;
      }
      case 'tag': {
        const { span, count, known } = readTag(draft, tokens, at);
        if (known) place('tag', span);
        at += count;
        continue;
      }
      case 'owe': {
        const { person, span, count } = readPerson(draft, tokens, at);
        const next = tokens[at + count];
        const number = next === undefined ? null : numberIn(next);
        if (person.name !== null) addPiece(draft, 'person', span);
        if (number === null) addMissing(draft, 'person-amount');
        seen.people.push({ person, span, number });
        const used = number === null ? count : count + 1;
        place('owe', joined(draft.line, tokens.slice(at, at + used)));
        at += used;
        continue;
      }
      case 'from':
        place('from', token);
        break;
    }
    at += 1;
  }
  return seen;
}

// ------------------------------------------------------------------ sense

/** The account of the line: named, the category's, or the user's default. */
function resolveAccount(draft: Draft, seen: Seen): ParsedAccount | null {
  if (seen.account !== null) return seen.account.found;
  const { context } = draft;
  const [share, second] = seen.shares;
  const wanted = [
    second === undefined ? (share?.source?.defaultAccountId ?? null) : null,
    context.defaultAccountId,
  ];
  for (const id of wanted) {
    const account = context.accounts.find((a) => a.id === id);
    if (account !== undefined) return parsedAccount(account, 'default');
  }
  addMissing(draft, 'account');
  return null;
}

/** Reads the amount, and the charged amount when the price is foreign. */
function readAmounts(
  draft: Draft,
  seen: Seen,
): Readonly<{ currency: CurrencyCode; foreign: boolean }> {
  const { result, context } = draft;
  const { head, charged } = seen;
  const own = result.account?.currency ?? null;
  const typed = currencyOf(draft, head, own);
  const currency =
    typed === null || typed === 'unknown'
      ? (own ?? context.defaultCurrency)
      : typed;
  const foreign = own !== null && currency !== own;
  const price =
    head.number === null || typed === 'unknown'
      ? null
      : readNumber(draft, head.number, currency, 'amount');
  if (price !== null) addPiece(draft, 'amount', head.span);

  if (!foreign) {
    result.amount = price;
    if (charged === null) return { currency, foreign };
    // Without the account, or the currency of the price, there is no
    // telling what this number is.
    if (own === null) addProblem(draft, 'needs-account', charged.token);
    else if (typed !== 'unknown') {
      addProblem(draft, 'unexpected-number', charged.token);
    }
    return { currency, foreign };
  }
  result.foreignAmount = price;
  if (charged === null) {
    addMissing(draft, 'charged-amount');
    return { currency, foreign };
  }
  result.amount = readNumber(draft, charged, own, 'charged-amount');
  if (result.amount !== null) addPiece(draft, 'charged-amount', charged.token);
  return { currency, foreign };
}

function readShares(
  draft: Draft,
  seen: Seen,
  currency: CurrencyCode,
  foreign: boolean,
): void {
  const { result } = draft;
  const { shares } = seen;
  const [only, second] = shares;
  const total = foreign ? result.foreignAmount : result.amount;
  if (only === undefined) {
    addMissing(draft, 'category');
    return;
  }
  const amounts = shares.map(({ number }) => {
    if (number === null) return null;
    const amount = readNumber(draft, number, currency, 'split-line');
    if (amount !== null) addPiece(draft, 'line-amount', number.token);
    return amount;
  });
  const whole =
    only.number === null ||
    (total !== null && amounts[0]?.amountMinor === total.amountMinor);
  // One category that takes it all is not a split.
  if (second === undefined && whole) {
    result.category = only.category;
    return;
  }

  result.form = 'split';
  result.lines = shares.map(({ category }, i) => ({
    category,
    amount: amounts[i] ?? null,
  }));
  const used = new Set<string>();
  for (const { category, span } of shares) {
    if (category === null) continue;
    if (used.has(category.id)) addProblem(draft, 'repeated', span);
    used.add(category.id);
  }
  const extra = shares[maxPieces];
  if (extra !== undefined) addProblem(draft, 'too-many', extra.span);
  if (total === null) return;
  const left = BigInt(total.amountMinor) - sumOf(amounts);
  if (left >= 0n) result.unassigned = money(Number(left), currency);
  if (left < 0n) {
    const last = shares.findLast(({ number }) => number !== null);
    if (last?.number != null) {
      addProblem(draft, 'split-mismatch', last.number.token);
    }
  } else if (left > 0n || shares.some(({ number }) => number === null)) {
    addMissing(draft, 'split-line');
  }
}

function readPeople(draft: Draft, seen: Seen, foreign: boolean): void {
  const { result, context } = draft;
  const { people, head } = seen;
  if (people.length === 0) return;
  if (result.form === 'entry') result.form = 'owe';
  const currency = result.account?.currency ?? context.defaultCurrency;
  result.people = people.map(({ person, number }) => {
    if (number === null) return person;
    const amount = readNumber(draft, number, currency, 'person-amount');
    if (amount !== null) addPiece(draft, 'person-amount', number.token);
    return { ...person, amount };
  });
  const names = new Set<string>();
  people.forEach(({ person: { name }, span }) => {
    if (name === null) return;
    const key = name.toLowerCase();
    if (names.has(key)) addProblem(draft, 'repeated', span);
    names.add(key);
  });
  const extra = people[maxPieces];
  if (extra !== undefined) addProblem(draft, 'too-many', extra.span);
  // What people owe is in the account's currency, so the price must be too.
  if (foreign && head.number !== null) {
    addProblem(draft, 'foreign-not-allowed', head.span);
    return;
  }
  if (result.amount === null || people.some((p) => p.number === null)) return;
  const own =
    BigInt(result.amount.amountMinor) -
    sumOf(result.people.map(({ amount }) => amount));
  if (own >= 0n) result.ownShare = money(Number(own), currency);
  else {
    const last = people.findLast(({ number }) => number !== null);
    if (last?.number != null) {
      addProblem(draft, 'owed-exceeds-total', last.number.token);
    }
  }
}

/** Refuses the pieces this form or kind does not take. */
function checkTail(draft: Draft, seen: Seen): void {
  const { form, kind } = draft.result;
  if (form !== 'entry' && form !== 'split' && form !== 'owe') return;
  for (const { piece, span } of seen.tail) {
    const fits =
      allowed[form].includes(piece) &&
      (kind !== 'income' ||
        (piece !== 'outside' && piece !== 'spread' && piece !== 'owe'));
    if (fits) continue;
    const code: LineProblemCode = `${piece}-not-allowed`;
    addProblem(draft, code, span, '');
  }
}

function settleTime(draft: Draft): void {
  const { result, context } = draft;
  const { entryTimes, today, now } = context;
  if (result.time !== null) {
    if (result.form === 'owe') addNotice(draft, 'time-not-kept');
    else if (entryTimes === 'off') addNotice(draft, 'time-dropped');
    else return;
    result.time = null;
    return;
  }
  // The setting fills in the time of today's entries (ADR 0025), unless one
  // was typed and could not be read.
  const typed =
    result.missing.includes('time') ||
    result.problems.some(({ code }) => code === 'invalid-time');
  if (
    entryTimes === 'prefill-now' &&
    result.form !== 'owe' &&
    result.date === today &&
    !typed
  ) {
    result.time = now;
  }
}

/**
 * Reads a line that starts with `typedSign`. `kind` is null when the sign is
 * missing, which is a problem already recorded.
 */
export function parseEntry(
  draft: Draft,
  tokens: readonly Token[],
  kind: Kind | null,
  typedSign: string,
  note: Span | null,
): void {
  const { result, context } = draft;
  result.form = 'entry';
  result.kind = kind;
  result.date = context.today;
  if (kind === 'expense') result.funding = 'own';

  const categories = categoriesFor(draft, kind);
  // `-12 pen`: PEN is a currency, unless Pen is a category and no other
  // word is left to be one.
  const isCode = (index: number) => {
    const exact = longestExact(draft, categories.usable, tokens, index);
    return (
      exact === null || (exact.count === 1 && wordsFrom(tokens, index + 1) > 0)
    );
  };
  const head = readHead(
    draft,
    tokens,
    typedSign,
    kind === 'income' ? '+' : '-',
    isCode,
  );
  const seen = readWords(draft, tokens, head, categories);
  if (note !== null) seen.tail.push({ piece: 'note', span: note });

  result.account = resolveAccount(draft, seen);
  const { currency, foreign } = readAmounts(draft, seen);
  readShares(draft, seen, currency, foreign);
  readPeople(draft, seen, foreign);
  checkTail(draft, seen);
  if (kind === 'income') {
    result.funding = null;
    result.spread = null;
  }
  settleTime(draft);
}
