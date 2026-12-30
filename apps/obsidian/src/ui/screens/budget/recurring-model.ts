import {
  formatMoneyInput,
  isLocalDate,
  lastDayOfMonth,
  localDate,
  type AccountView,
  type CategoryView,
  type CreateRecurringBody,
  type LocalDate,
  type RecurringMode,
  type RecurringView,
  type TransactionView,
} from '@allotr/shared';
import {
  parseBillAmount,
  type AmountError,
} from '@/features/settings/bill-draft.ts';
import {
  newScheduleDraft,
  scheduleDraftOf,
  toSchedule,
  type ScheduleDraft,
} from './bill-form-model.ts';

// The repeating entry sheet's text turned into the API body. The server still
// validates everything; this only places errors next to fields.

export interface RecurringDraft extends ScheduleDraft {
  readonly kind: 'income' | 'transfer';
  /** An income's account, or the one a transfer leaves. */
  readonly accountId: string;
  readonly toAccountId: string;
  /** As typed, in `accountId`'s currency. */
  readonly amount: string;
  /** As typed, in the destination's currency, when that differs. */
  readonly received: string;
  readonly categoryId: string;
  readonly payee: string;
  readonly note: string;
  readonly tagIds: readonly string[];
  readonly mode: RecurringMode;
}

export type RecurringField =
  | 'accountId'
  | 'toAccountId'
  | 'amount'
  | 'received'
  | 'categoryId'
  | 'every'
  | 'first';
export type RecurringErrors = Partial<
  Record<
    RecurringField,
    'account' | 'same' | 'category' | 'every' | 'date' | AmountError
  >
>;

const openAccount = (accounts: readonly AccountView[], group?: 'on' | 'off') =>
  accounts.find(
    (a) => !a.archived && (group === undefined || a.budgetGroup === group),
  )?.id;

export function newRecurringDraft(
  accounts: readonly AccountView[],
  today: LocalDate | undefined,
): RecurringDraft {
  const accountId = openAccount(accounts, 'on') ?? openAccount(accounts) ?? '';
  return {
    ...newScheduleDraft(today),
    kind: 'income',
    accountId,
    toAccountId:
      openAccount(accounts, 'off') ??
      accounts.find((a) => !a.archived && a.id !== accountId)?.id ??
      '',
    amount: '',
    received: '',
    categoryId: '',
    payee: '',
    note: '',
    tagIds: [],
    mode: 'remind',
  };
}

export function recurringDraftOf(
  item: RecurringView,
  locale: string,
): RecurringDraft {
  return {
    ...scheduleDraftOf(item.schedule, item.nextDueOn),
    kind: item.kind,
    accountId: item.accountId,
    toAccountId: item.toAccountId ?? '',
    amount: formatMoneyInput(item.amount, locale),
    received:
      item.received === null ? '' : formatMoneyInput(item.received, locale),
    categoryId: item.categoryId ?? '',
    payee: item.payee ?? '',
    note: item.note ?? '',
    tagIds: item.tagIds,
    mode: item.mode,
  };
}

/** The first monthly date after `from` that is not before `today`. */
export function nextMonthly(from: LocalDate, today: LocalDate): LocalDate {
  const day = Number(from.slice(8, 10));
  let month = Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)) - 1;
  for (;;) {
    month += 1;
    const year = String(Math.floor(month / 12)).padStart(4, '0');
    const prefix = `${year}-${String((month % 12) + 1).padStart(2, '0')}-`;
    const last = Number(lastDayOfMonth(localDate(`${prefix}01`)).slice(8, 10));
    // A shorter month uses its last day.
    const date = localDate(
      `${prefix}${String(Math.min(day, last)).padStart(2, '0')}`,
    );
    if (date >= today) return date;
  }
}

/** The form a logged income or transfer is repeated with: monthly. */
export function draftFromRepeated(
  entry: TransactionView,
  accounts: readonly AccountView[],
  today: LocalDate,
  locale: string,
): RecurringDraft {
  const from = entry.postings.find((p) => p.amount.amountMinor < 0);
  const into = entry.postings.find((p) => p.amount.amountMinor > 0);
  const transfer = entry.kind === 'transfer';
  const account = transfer ? from : into;
  const amount = account?.amount;
  const crossed =
    transfer && into !== undefined && into.amount.currency !== amount?.currency;
  return {
    ...newRecurringDraft(accounts, today),
    first: nextMonthly(entry.occurredOn, today),
    // Where that month is shorter, the day of the entry is still meant.
    day: Number(entry.occurredOn.slice(8, 10)),
    kind: transfer ? 'transfer' : 'income',
    accountId: account?.accountId ?? '',
    ...(transfer ? { toAccountId: into?.accountId ?? '' } : {}),
    amount:
      amount === undefined
        ? ''
        : formatMoneyInput(
            { ...amount, amountMinor: Math.abs(amount.amountMinor) },
            locale,
          ),
    received: crossed ? formatMoneyInput(into.amount, locale) : '',
    categoryId: entry.categoryId ?? '',
    payee: entry.payee?.name ?? '',
    note: entry.note ?? '',
    tagIds: entry.tagIds,
  };
}

/** Why auto-posting cannot be chosen, when it cannot. */
export function autoRefusal(
  draft: RecurringDraft,
  accounts: readonly AccountView[],
  categories: readonly CategoryView[],
): 'paycheck' | 'currencies' | null {
  if (draft.kind === 'income')
    return categories.find((c) => c.id === draft.categoryId)?.isPaycheck
      ? 'paycheck'
      : null;
  const currency = (id: string) => accounts.find((a) => a.id === id)?.currency;
  return currency(draft.accountId) === currency(draft.toAccountId)
    ? null
    : 'currencies';
}

export function toRecurringBody(
  draft: RecurringDraft,
  accounts: readonly AccountView[],
  locale: string,
):
  | { ok: true; body: CreateRecurringBody }
  | { ok: false; errors: RecurringErrors } {
  const errors: RecurringErrors = {};
  const transfer = draft.kind === 'transfer';
  const account = accounts.find((a) => a.id === draft.accountId);
  const into = accounts.find((a) => a.id === draft.toAccountId);
  if (account === undefined) errors.accountId = 'account';
  if (transfer && into === undefined) errors.toAccountId = 'account';
  if (transfer && draft.toAccountId === draft.accountId)
    errors.toAccountId = 'same';
  const amount = parseBillAmount(draft.amount, account?.currency ?? '', locale);
  if (!amount.ok) errors.amount = amount.error;
  const crossed = transfer && into?.currency !== account?.currency;
  const received = crossed
    ? parseBillAmount(draft.received, into?.currency ?? '', locale)
    : null;
  if (received !== null && !received.ok) errors.received = received.error;
  if (!transfer && draft.categoryId === '') errors.categoryId = 'category';
  const schedule = toSchedule(draft);
  if (!schedule.ok) {
    if (schedule.errors.every !== undefined) errors.every = 'every';
    if (!isLocalDate(draft.first.trim())) errors.first = 'date';
  }
  if (!amount.ok || !schedule.ok || Object.keys(errors).length > 0)
    return { ok: false, errors };
  const note = draft.note.trim();
  const payee = draft.payee.trim();
  const shared = {
    amount: amount.amount,
    mode: draft.mode,
    schedule: schedule.schedule,
    ...(note === '' ? {} : { note }),
    ...(draft.tagIds.length === 0 ? {} : { tagIds: [...draft.tagIds] }),
  };
  return {
    ok: true,
    body: transfer
      ? {
          kind: 'transfer',
          fromAccountId: draft.accountId,
          toAccountId: draft.toAccountId,
          ...(received?.ok ? { received: received.amount } : {}),
          ...shared,
        }
      : {
          kind: 'income',
          accountId: draft.accountId,
          categoryId: draft.categoryId,
          ...(payee === '' ? {} : { payee }),
          ...shared,
        },
  };
}

/** What to call one: its note, its payee, or what it is made of. */
export function recurringName(
  item: Pick<
    RecurringView,
    'kind' | 'note' | 'payee' | 'categoryId' | 'accountId' | 'toAccountId'
  >,
  accounts: readonly Pick<AccountView, 'id' | 'name'>[],
  categories: readonly Pick<CategoryView, 'id' | 'name'>[],
): string {
  if (item.note !== null) return item.note;
  if (item.payee !== null) return item.payee;
  const account = (id: string | null) =>
    accounts.find((a) => a.id === id)?.name ?? '';
  return item.kind === 'transfer'
    ? `${account(item.accountId)} → ${account(item.toAccountId)}`
    : (categories.find((c) => c.id === item.categoryId)?.name ??
        account(item.accountId));
}
