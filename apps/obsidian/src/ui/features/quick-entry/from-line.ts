import {
  formatMoneyInput,
  type CreateIouBody,
  type CreateTransactionBody,
  type Money,
  type ParsedLineView,
} from '@allotr/shared';
import { blankInput, type PanelBody, type PanelInput } from './panel.ts';

// What a typed line (GET /v1/parse) turns into: the request that logs it when
// it is `ready`, or the log panel filled with everything it understood. Only
// what was typed counts as chosen; a default the parser filled in stays a
// suggestion in the panel.

/** Whether the piece was typed, not filled in. */
function typed(line: ParsedLineView, field: 'date' | 'time'): boolean {
  return line.pieces.some((piece) => piece.field === field);
}

/** The request for a line that is complete; null for any other. */
export function bodyFromLine(line: ParsedLineView): PanelBody | null {
  const { amount, account, toAccount, category } = line;
  if (line.status !== 'ready' || amount === null || account === null)
    return null;
  const shared = {
    // The server decides what today is; the time is the setting's.
    ...(line.date !== null && typed(line, 'date')
      ? { occurredOn: line.date }
      : {}),
    ...(line.note === null ? {} : { note: line.note }),
    ...(line.tags.length === 0
      ? {}
      : { tagIds: line.tags.map((tag) => tag.id) }),
  };
  const time = line.time === null ? {} : { occurredTime: line.time };

  if (line.kind === 'transfer') {
    if (toAccount === null) return null;
    const body: CreateTransactionBody = {
      kind: 'transfer',
      fromAccountId: account.id,
      toAccountId: toAccount.id,
      sent: amount,
      ...(line.received === null ? {} : { received: line.received }),
      ...shared,
      ...time,
    };
    return { type: 'entry', body };
  }
  if (line.kind === null) return null;

  if (line.people.length > 0) {
    const people = line.people.flatMap(({ name, amount: owes }) =>
      name === null || owes === null ? [] : [{ person: name, amount: owes }],
    );
    if (people.length !== line.people.length || line.ownShare === null)
      return null;
    if (line.ownShare.amountMinor > 0 && category === null) return null;
    const body: CreateIouBody = {
      direction: 'owed-to-me',
      accountId: account.id,
      people,
      ...(line.ownShare.amountMinor === 0 || category === null
        ? {}
        : {
            ownShare: {
              amount: line.ownShare,
              categoryId: category.id,
              ...(line.spread === null ? {} : { spread: line.spread }),
            },
          }),
      ...shared,
    };
    return { type: 'iou', body };
  }

  const lines = line.lines.flatMap((part) =>
    part.category === null || part.amount === null
      ? []
      : [{ categoryId: part.category.id, amount: part.amount }],
  );
  if (lines.length !== line.lines.length) return null;
  if (lines.length === 0 && category === null) return null;
  const body: CreateTransactionBody = {
    kind: line.kind,
    accountId: account.id,
    amount,
    ...(lines.length > 0 || category === null
      ? { lines }
      : { categoryId: category.id }),
    ...(line.foreignAmount === null
      ? {}
      : { foreignAmount: line.foreignAmount }),
    ...(line.kind === 'expense' && line.funding !== null
      ? { funding: line.funding }
      : {}),
    ...(line.kind === 'expense' && line.spread !== null
      ? { spread: line.spread }
      : {}),
    ...shared,
    ...time,
  };
  return { type: 'entry', body };
}

/** The log panel with everything the line says so far. */
export function inputFromLine(
  line: ParsedLineView,
  locale: string,
): PanelInput {
  const text = (amount: Money | null) =>
    amount === null ? '' : formatMoneyInput(amount, locale);
  const chosen = (match: { id: string; match: string } | null) =>
    match === null || match.match === 'default' ? null : match.id;
  const words = line.unknown.map((word) => word.text).join(' ');
  return {
    ...blankInput,
    kind: line.kind ?? 'expense',
    amount: text(line.amount),
    // A note logged before is written the way it was then.
    note:
      line.lastUsed?.match === 'exact'
        ? line.lastUsed.note
        : (line.note ?? words),
    accountId: chosen(line.account),
    toAccountId: chosen(line.toAccount),
    categoryId: line.category?.id ?? null,
    day: line.date !== null && typed(line, 'date') ? line.date : null,
    time: line.time !== null && typed(line, 'time') ? line.time : null,
    received: text(line.received),
    foreign: text(line.foreignAmount),
    foreignCurrency: line.foreignAmount?.currency ?? '',
    outside: line.funding === 'outside',
    spread: line.spread,
    tagIds: line.tags.map((tag) => tag.id),
    // A split needs two lines to edit; one share typed so far gets a second.
    lines:
      line.lines.length === 0
        ? []
        : [
            ...line.lines.map((part) => ({
              categoryId: part.category?.id ?? '',
              amount: text(part.amount),
            })),
            ...(line.lines.length === 1
              ? [{ categoryId: '', amount: '' }]
              : []),
          ],
    people:
      line.people.length === 0
        ? null
        : line.people.map((person) => ({
            person: person.name ?? '',
            amount: text(person.amount),
            dueOn: '',
            edited: person.amount !== null,
          })),
  };
}

/** What the panel can take over from a line that is not complete. */
export function canOpenPanel(line: ParsedLineView): boolean {
  return line.status !== 'empty' && line.status !== 'unsupported';
}

/**
 * True when the only trouble is a category that is missing or unknown, so
 * Enter can go on to choosing one, with the unknown words as the note.
 */
export function needsOnlyCategory(line: ParsedLineView): boolean {
  return (
    line.kind !== null &&
    line.kind !== 'transfer' &&
    line.amount !== null &&
    line.category === null &&
    line.lines.length === 0 &&
    line.missing.every((field) => field === 'category') &&
    line.problems.every((problem) => problem.code === 'unknown-category')
  );
}
