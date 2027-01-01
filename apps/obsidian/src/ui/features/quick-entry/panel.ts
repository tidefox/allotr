import {
  formatMoneyInput,
  type AccountView,
  type CategoryView,
  type CreateIouBody,
  type CreateTransactionBody,
  type Money,
  type PayeeView,
} from '@allotr/shared';
import {
  fillEven,
  positive,
  toSplitBody,
  type PersonDraft,
  type PersonError,
} from '@/features/ious/draft';
import { payeeCategory, payeeNamed } from '@/features/payees/model';
import {
  splitRemainder,
  toBody,
  type DraftErrors,
  type DraftField,
  type EntryKind,
  type QuickEntryDraft,
  type SplitLineDraft,
} from './draft.ts';
import type { LastUsed } from './last-used.ts';
import { newDraft, switchKind } from './options.ts';
import { usualFor, type Recent } from './recents.ts';
import { spreadsByDefault } from './spread.ts';

// The log panel's state (ADR 0041). `PanelInput` holds only what the user
// said; `resolve` fills the rest from what the payee brings, then what is
// usual for the note, else what was used last. So a suggestion follows what is
// typed, and never replaces a choice.

export interface PanelInput {
  readonly kind: EntryKind;
  readonly amount: string;
  readonly note: string;
  /** The payee's name; empty for none. Transfers have none. */
  readonly payee: string;
  /** Null until chosen; then the usual or last used one stands in. */
  readonly accountId: string | null;
  readonly toAccountId: string | null;
  readonly categoryId: string | null;
  /** YYYY-MM-DD and HH:MM; null for today and for the setting's default. */
  readonly day: string | null;
  readonly time: string | null;
  readonly received: string;
  readonly foreign: string;
  readonly foreignCurrency: string;
  readonly outside: boolean;
  /** Spread over the days left or not; null follows the category. */
  readonly spread: boolean | null;
  readonly tagIds: readonly string[];
  /** Two or more lines when the entry is split across categories. */
  readonly lines: readonly SplitLineDraft[];
  /** Null unless the bill is split with people. */
  readonly people: readonly PersonDraft[] | null;
  /** Also make a bill of it, due every month on this day. */
  readonly monthly: boolean;
}

export const blankInput: PanelInput = {
  kind: 'expense',
  amount: '',
  note: '',
  payee: '',
  accountId: null,
  toAccountId: null,
  categoryId: null,
  day: null,
  time: null,
  received: '',
  foreign: '',
  foreignCurrency: '',
  outside: false,
  spread: null,
  tagIds: [],
  lines: [],
  people: null,
  monthly: false,
};

/** Whether closing the panel would lose something typed. */
export function hasContent(input: PanelInput): boolean {
  return (
    input.amount !== '' ||
    input.note.trim() !== '' ||
    input.payee.trim() !== '' ||
    input.lines.length > 0 ||
    (input.people?.length ?? 0) > 0
  );
}

/** Keeps what every kind has; the rest belongs to the kind it was set for. */
export function withKind(input: PanelInput, kind: EntryKind): PanelInput {
  if (kind === input.kind) return input;
  return {
    ...blankInput,
    kind,
    amount: input.amount,
    note: input.note,
    payee: kind === 'transfer' ? '' : input.payee,
    accountId: input.accountId,
    day: input.day,
    time: input.time,
    tagIds: input.tagIds,
  };
}

export type Switch = 'people' | 'categories' | 'monthly' | 'outside' | 'spread';

/** The switches a kind has, in the order they show. */
export function switchesFor(kind: EntryKind): readonly Switch[] {
  if (kind === 'expense')
    return ['people', 'categories', 'spread', 'monthly', 'outside'];
  return kind === 'income' ? ['categories'] : [];
}

/**
 * Turns a switch over. A bill shared with people is one request that carries
 * one category and neither a foreign price, outside money nor a bill, so
 * those switches put each other out instead of being dropped on saving.
 * Neither a bill nor outside money is in the daily number's spending, so they
 * are not spread either. `byCategory` is what the category says: an entry
 * switched back to that follows it again.
 */
export function toggle(
  input: PanelInput,
  name: Switch,
  categoryId: string,
  byCategory = false,
): PanelInput {
  switch (name) {
    case 'people':
      return input.people !== null
        ? { ...input, people: null }
        : {
            ...input,
            people: [],
            payee: '',
            lines: [],
            monthly: false,
            outside: false,
            foreign: '',
            foreignCurrency: '',
            time: null,
          };
    case 'categories':
      return input.lines.length > 0
        ? {
            ...input,
            lines: [],
            categoryId: input.lines[0]?.categoryId || null,
          }
        : {
            ...input,
            people: null,
            monthly: false,
            lines: [
              { categoryId, amount: '' },
              { categoryId: '', amount: '' },
            ],
          };
    case 'monthly':
      return input.monthly
        ? { ...input, monthly: false }
        : {
            ...input,
            monthly: true,
            people: null,
            lines: [],
            outside: false,
            spread: null,
          };
    case 'outside':
      return input.outside
        ? { ...input, outside: false }
        : {
            ...input,
            outside: true,
            people: null,
            monthly: false,
            spread: null,
          };
    case 'spread': {
      const now =
        !input.outside && !input.monthly && (input.spread ?? byCategory);
      return {
        ...input,
        spread: !now === byCategory ? null : !now,
        outside: false,
        monthly: false,
      };
    }
  }
}

export interface PanelContext {
  readonly accounts: readonly AccountView[];
  readonly categories: readonly CategoryView[];
  readonly recents: readonly Recent[];
  readonly payees: readonly PayeeView[];
  readonly lastUsed: LastUsed;
  readonly today: string;
  /** The time an entry for today gets when the setting fills it in. */
  readonly now: string | null;
  /** The command line's account, when one is chosen there. */
  readonly intoAccountId: string | null;
  readonly locale: string;
}

/** Where a value the user did not choose comes from. */
export type Source = 'usual' | 'last' | null;

export interface Resolved {
  readonly draft: QuickEntryDraft;
  readonly accountFrom: Source;
  readonly toAccountFrom: Source;
  readonly categoryFrom: Source;
}

/**
 * The entry as it stands: what the user chose, then what is usual for the
 * note, then what was used last. A category is only ever taken from the payee
 * or else the note: the last one used says nothing about a new one, so it is
 * offered first in the list instead.
 */
export function resolve(input: PanelInput, context: PanelContext): Resolved {
  const open = context.accounts.filter((a) => !a.archived).map((a) => a.id);
  const known = (id: string | null | undefined) =>
    id != null && open.includes(id) ? id : undefined;
  const fresh = newDraft(context);
  const base =
    input.kind === 'expense' ? fresh : switchKind(fresh, input.kind, context);
  const usual = usualFor(input.note, context.recents);
  const last = context.lastUsed[input.kind];

  const chosen =
    known(input.accountId) ??
    (input.kind === 'transfer' ? undefined : known(context.intoAccountId));
  const accountId = chosen ?? known(usual?.accountId) ?? base.accountId;
  const accountFrom: Source =
    chosen !== undefined
      ? null
      : accountId === usual?.accountId
        ? 'usual'
        : accountId === last?.accountId
          ? 'last'
          : null;

  let toAccountId = '';
  let toAccountFrom: Source = null;
  if (input.kind === 'transfer') {
    const others = open.filter((id) => id !== accountId);
    const pick = (id: string | null | undefined) =>
      id != null && others.includes(id) ? id : undefined;
    const to = pick(input.toAccountId);
    toAccountId =
      to ??
      pick(usual?.toAccountId) ??
      pick(base.toAccountId) ??
      others[0] ??
      '';
    if (to === undefined && toAccountId !== '')
      toAccountFrom =
        toAccountId === usual?.toAccountId
          ? 'usual'
          : toAccountId === last?.toAccountId
            ? 'last'
            : null;
  }

  const split = input.lines.length > 0;
  const fromPayee =
    input.kind === 'transfer'
      ? undefined
      : payeeCategory(
          payeeNamed(context.payees, input.payee),
          input.kind,
          new Set(
            context.categories
              .filter((c) => c.kind === input.kind && c.mergedIntoId === null)
              .map((c) => c.id),
          ),
        );
  const suggested = fromPayee ?? usual?.categoryId ?? '';
  const today = input.day === null || input.day === context.today;
  const time =
    input.people !== null
      ? ''
      : (input.time ?? (today ? (context.now ?? '') : ''));
  return {
    draft: {
      kind: input.kind,
      amount: input.amount,
      accountId,
      toAccountId,
      received: input.received,
      foreign: input.foreign,
      foreignCurrency: input.foreignCurrency,
      categoryId: split ? '' : (input.categoryId ?? suggested),
      lines: input.lines,
      tagIds: input.tagIds,
      note: input.note,
      payee: input.payee,
      occurredOn: input.day ?? '',
      occurredTime: time,
      funding: input.outside ? 'outside' : 'own',
      ...(input.spread === null ? {} : { spread: input.spread }),
    },
    accountFrom,
    toAccountFrom,
    categoryFrom:
      !split && input.categoryId === null && suggested !== '' ? 'usual' : null,
  };
}

/** Whether the entry is spread as it stands: as said, else by category. */
export function isSpread(
  input: PanelInput,
  draft: QuickEntryDraft,
  categories: readonly CategoryView[],
): boolean {
  if (input.kind !== 'expense' || input.outside || input.monthly) return false;
  return input.spread ?? spreadsByCategory(draft, categories);
}

/** What the chosen category says, or every one of a split. */
export function spreadsByCategory(
  draft: QuickEntryDraft,
  categories: readonly CategoryView[],
): boolean {
  const chosen = (
    draft.lines.length > 0
      ? draft.lines.map((line) => line.categoryId)
      : [draft.categoryId]
  ).filter((id) => id !== '');
  return (
    chosen.length > 0 && chosen.every((id) => spreadsByDefault(categories, id))
  );
}

/** The one line without an amount: it takes what the others leave. */
export function restLine(draft: QuickEntryDraft): number | null {
  const blank = draft.lines.flatMap((line, index) =>
    line.amount.trim() === '' ? [index] : [],
  );
  return blank.length === 1 ? (blank[0] ?? null) : null;
}

/** Fills that line in, as long as there is something left for it. */
export function withRest(
  draft: QuickEntryDraft,
  context: Pick<PanelContext, 'accounts' | 'locale'>,
): QuickEntryDraft {
  const rest = restLine(draft);
  if (rest === null) return draft;
  const left = splitRemainder(draft, context);
  if (left === null || left.amountMinor <= 0) return draft;
  const amount = formatMoneyInput(left, context.locale);
  return {
    ...draft,
    lines: draft.lines.map((line, index) =>
      index === rest ? { ...line, amount } : line,
    ),
  };
}

export type PanelBody =
  | { readonly type: 'entry'; readonly body: CreateTransactionBody }
  | { readonly type: 'iou'; readonly body: CreateIouBody };

/** Where a refused entry has to be corrected. */
export type PanelProblem =
  | { readonly at: 'draft'; readonly errors: DraftErrors }
  | {
      readonly at: 'people';
      readonly errors: Readonly<Record<number, PersonError>>;
      readonly reason: 'none' | 'person' | 'exceeds';
    }
  /** A bill is known by its name, so a monthly entry needs a note. */
  | { readonly at: 'note' };

export type PanelResult =
  | { readonly ok: true; readonly request: PanelBody }
  | { readonly ok: false; readonly problem: PanelProblem };

/** The request the panel would send, or what is missing. */
export function toRequest(
  input: PanelInput,
  draft: QuickEntryDraft,
  context: Pick<PanelContext, 'accounts' | 'locale'>,
): PanelResult {
  const built = toBody(withRest(draft, context), context);
  if (!built.ok)
    return { ok: false, problem: { at: 'draft', errors: built.errors } };
  if (input.monthly && draft.note.trim() === '')
    return { ok: false, problem: { at: 'note' } };
  if (input.people === null)
    return { ok: true, request: { type: 'entry', body: built.body } };
  if (input.people.length === 0)
    return {
      ok: false,
      problem: { at: 'people', errors: {}, reason: 'none' },
    };
  const shared = toSplitBody(
    built.body,
    fillEven(input.people, billOf(draft, context), context.locale),
    context.locale,
  );
  return shared.ok
    ? { ok: true, request: { type: 'iou', body: shared.body } }
    : {
        ok: false,
        problem: {
          at: 'people',
          errors: shared.errors,
          reason: shared.total === 'exceeds' ? 'exceeds' : 'person',
        },
      };
}

/** The whole bill, or null while the amount does not read as money. */
export function billOf(
  draft: QuickEntryDraft,
  context: Pick<PanelContext, 'accounts' | 'locale'>,
): Money | null {
  const account = context.accounts.find((a) => a.id === draft.accountId);
  return account === undefined
    ? null
    : positive(draft.amount, account.currency, context.locale);
}

/** The first field with an error, in the panel's own order. */
export function firstError(
  draft: QuickEntryDraft,
  errors: DraftErrors,
): DraftField | null {
  const order: DraftField[] = [
    'amount',
    'categoryId',
    'accountId',
    'toAccountId',
    'received',
    'foreign',
    'payee',
    ...draft.lines.flatMap(
      (_, i) =>
        [
          `lines.${String(i)}.categoryId`,
          `lines.${String(i)}.amount`,
        ] as DraftField[],
    ),
    'lines',
    'occurredOn',
    'occurredTime',
  ];
  return order.find((field) => errors[field] !== undefined) ?? null;
}
