import type { ParsedAccount } from '@allotr/shared';
import { currencyOf, readHead } from './amount.ts';
import {
  addMissing,
  addPiece,
  addProblem,
  maxProblems,
  numberIn,
  readNumber,
  type Draft,
  type LineAccount,
  type Span,
  type TypedNumber,
} from './draft.ts';
import { findExact, findPartial } from './names.ts';
import {
  nameProblem,
  parsedAccount,
  readMarker,
  shapeOf,
  takeDate,
  unexpectedWords,
  wordsFrom,
} from './pieces.ts';
import { joined, splitAtArrows, type Token } from './tokens.ts';

// `transfer := "=" number [ws code] ws account ">" account [ws number]
//              [ws date]`

type Side = Readonly<{ account: ParsedAccount | null; count: number }>;

/**
 * Reads the account at `at`, from at most `most` words. `whole` is for the
 * side before the arrow, where every word must belong to the name.
 */
function readSide(
  draft: Draft,
  tokens: readonly Token[],
  at: number,
  most: number,
  whole: boolean,
  field: 'account' | 'to-account',
): Side {
  const spanOf = (count: number) =>
    joined(draft.line, tokens.slice(at, at + count));
  const settle = (
    items: readonly LineAccount[],
    match: 'name' | 'prefix' | 'last-word',
    count: number,
  ): Side => {
    const span = spanOf(count);
    const [item, second] = items;
    if (item === undefined || second !== undefined) {
      nameProblem(
        draft,
        'unknown-account',
        'ambiguous-account',
        draft.accounts,
        { items, span },
        '',
      );
      return { account: null, count };
    }
    addPiece(draft, field, span);
    return { account: parsedAccount(item, match), count };
  };

  if (whole) {
    const { text } = spanOf(most);
    const exact = findExact(draft.accounts, text);
    if (exact.length > 0) return settle(exact, 'name', most);
    const partial = findPartial(draft.accounts, text);
    return settle(partial?.items ?? [], partial?.match ?? 'name', most);
  }
  // The most words win, and a full name before a shortened one.
  const limit = Math.min(draft.accounts.longest, tokens.length - at);
  for (let count = limit; count > 0; count -= 1) {
    const { text } = spanOf(count);
    const exact = findExact(draft.accounts, text);
    if (exact.length > 0) return settle(exact, 'name', count);
    const partial = count <= most ? findPartial(draft.accounts, text) : null;
    if (partial !== null) return settle(partial.items, partial.match, count);
  }
  return settle([], 'name', most);
}

export function parseTransfer(
  draft: Draft,
  words: readonly Token[],
  note: Span | null,
): void {
  const { result, context } = draft;
  result.form = 'transfer';
  result.kind = 'transfer';
  result.date = context.today;

  const [first, ...rest] = words;
  const tokens = first === undefined ? [] : [first, ...splitAtArrows(rest)];
  const arrow = tokens.findIndex(({ text }) => text === '>');
  // `=100 eur wallet>card`: EUR, unless an account has that name.
  const isCode = (index: number) => {
    if (tokens[index + 1]?.text === '>') return false;
    const end = arrow > index ? arrow : index + 1;
    const { text } = joined(draft.line, tokens.slice(index, end));
    return findExact(draft.accounts, text).length === 0;
  };
  const head = readHead(draft, tokens, '=', '=', isCode);

  let at = head.next;
  let received: TypedNumber | null = null;
  const sides: Span[] = [];
  const before = arrow - at;
  if (arrow > at) {
    const side = readSide(draft, tokens, at, before, true, 'account');
    result.account = side.account;
    at += side.count;
  } else if (arrow === -1) {
    const most = wordsFrom(tokens, at);
    if (most > 0) {
      const side = readSide(draft, tokens, at, most, false, 'account');
      result.account = side.account;
      at += side.count;
    } else addMissing(draft, 'account');
    addMissing(draft, 'to-account');
  } else addMissing(draft, 'account');

  if (arrow !== -1 && at === arrow) {
    const token = tokens[arrow];
    const [left, right] = [tokens[arrow - 1], tokens[arrow + 1]];
    at = arrow + 1;
    const most = Math.max(1, wordsFrom(tokens, at));
    if (
      right === undefined ||
      shapeOf(right) === 'date' ||
      right.text === '>'
    ) {
      addMissing(draft, 'to-account');
    } else {
      const side = readSide(draft, tokens, at, most, false, 'to-account');
      result.toAccount = side.account;
      const span = joined(draft.line, tokens.slice(at, at + side.count));
      sides.push(span);
      at += side.count;
      const next = tokens[at];
      received = next === undefined ? null : numberIn(next);
      if (received !== null) at += 1;
    }
    // The grammar has no space around the arrow.
    if (token !== undefined) {
      const gap = {
        start:
          left === undefined || arrow === head.next ? token.start : left.end,
        end: right === undefined ? token.end : right.start,
      };
      if (gap.end - gap.start > 1) {
        addProblem(draft, 'space-around-arrow', gap, '>');
      }
    }
  }

  let dated = false;
  while (at < tokens.length && result.problems.length < maxProblems) {
    const token = tokens[at];
    if (token === undefined) break;
    at += 1;
    const shape = shapeOf(token);
    if (shape === 'word') {
      const count = Math.max(1, wordsFrom(tokens, at - 1));
      unexpectedWords(
        draft,
        joined(draft.line, tokens.slice(at - 1, at - 1 + count)),
      );
      at += count - 1;
    } else if (shape === 'date') {
      if (dated) addProblem(draft, 'repeated', token, '');
      else takeDate(draft, token);
      dated = true;
    } else if (shape === 'number') {
      addProblem(draft, 'unexpected-number', token);
    } else if (shape === 'marker') {
      const marker = readMarker(draft, token);
      if (marker !== null) {
        addProblem(
          draft,
          marker === 'outside' ? 'outside-not-allowed' : 'spread-not-allowed',
          token,
          '',
        );
      }
    } else {
      addProblem(draft, `${shape}-not-allowed`, token, '');
    }
  }
  if (note !== null) addProblem(draft, 'note-not-allowed', note, '');

  // --- sense
  const { account, toAccount } = result;
  const typed = currencyOf(draft, head, account?.currency ?? null);
  if (head.symbol !== '' && head.number !== null && typed !== 'unknown') {
    // `=€100`: the grammar has only a code here.
    const code = typed === null ? '' : ` ${typed}`;
    addProblem(
      draft,
      'symbol-not-allowed',
      head.number.token,
      `=${head.number.digits}${code}`,
    );
  }
  const own = account?.currency ?? null;
  const currency =
    typed === null || typed === 'unknown'
      ? (own ?? context.defaultCurrency)
      : typed;
  if (own !== null && currency !== own && head.number !== null) {
    addProblem(draft, 'currency-mismatch', head.codeToken ?? head.number.token);
  }
  if (head.number !== null && typed !== 'unknown') {
    result.amount = readNumber(draft, head.number, currency, 'amount');
    if (result.amount !== null) addPiece(draft, 'amount', head.span);
  }
  const [to] = sides;
  if (account !== null && account.id === toAccount?.id && to !== undefined) {
    addProblem(draft, 'same-account', to);
  }
  if (own === null || toAccount === null) {
    if (received !== null) addProblem(draft, 'needs-account', received.token);
  } else if (toAccount.currency === own) {
    if (received !== null) {
      addProblem(draft, 'unexpected-number', received.token, '');
    }
  } else if (received === null) {
    addMissing(draft, 'received-amount');
  } else {
    result.received = readNumber(
      draft,
      received,
      toAccount.currency,
      'received-amount',
    );
    if (result.received !== null) {
      addPiece(draft, 'received-amount', received.token);
    }
  }
}
