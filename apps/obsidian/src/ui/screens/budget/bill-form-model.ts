import {
  addDays,
  isLocalDate,
  lastDayOfMonth,
  MAX_SCHEDULE_EVERY,
  type AccountView,
  type BillScheduleInput,
  type BillScheduleView,
  type CreateBillBody,
  type LocalDate,
  type Money,
  type ScheduleUnit,
} from '@allotr/shared';
import {
  parseBillAmount,
  type AmountError,
} from '@/features/settings/bill-draft.ts';

// The create-bill sheet's text turned into the API body. The server still
// validates everything; this only places errors next to fields.

/** The schedules offered by name; `custom` asks how often. */
export const REPEATS = {
  week: { unit: 'week', every: 1 },
  fortnight: { unit: 'week', every: 2 },
  month: { unit: 'month', every: 1 },
  quarter: { unit: 'month', every: 3 },
  year: { unit: 'year', every: 1 },
} as const satisfies Record<string, { unit: ScheduleUnit; every: number }>;

export type Repeat = keyof typeof REPEATS | 'custom';

export interface ScheduleDraft {
  readonly repeat: Repeat;
  /** `custom` only: how many, as typed, and of what. */
  readonly every: string;
  readonly unit: ScheduleUnit;
  /** The first or next due date, as YYYY-MM-DD. */
  readonly first: string;
  /** The date is being typed rather than picked. */
  readonly typing: boolean;
  /** The wanted day of the month, when not the day of `first`. */
  readonly day: number | null;
}

export interface BillDraft extends ScheduleDraft {
  readonly name: string;
  readonly accountId: string;
  /** As typed, in the paying account's currency. */
  readonly amount: string;
  /** An expense category id, or empty for none. */
  readonly categoryId: string;
  /** Currency the bill is priced in when it is not the account's; empty for none. */
  readonly priceCurrency: string;
  /** As typed, in `priceCurrency`. */
  readonly price: string;
  /** Inactive bills are not reserved. */
  readonly active: boolean;
}

export type BillField =
  'name' | 'accountId' | 'amount' | 'price' | 'every' | 'first';
export type BillErrors = Partial<
  Record<
    BillField,
    'required' | 'account' | 'same' | 'every' | 'date' | AmountError
  >
>;

export type BillResult =
  | { ok: true; body: CreateBillBody; price: Money | null }
  | { ok: false; errors: BillErrors };

/** The account a new bill starts on: the first open on-budget one. */
export function defaultBillAccount(accounts: readonly AccountView[]): string {
  return (
    accounts.find((a) => !a.archived && a.budgetGroup === 'on')?.id ??
    accounts.find((a) => !a.archived)?.id ??
    ''
  );
}

/** A new bill's schedule fields: every month, from today. */
export function newScheduleDraft(today: LocalDate | undefined): ScheduleDraft {
  return {
    repeat: 'month',
    every: '2',
    unit: 'month',
    first: today ?? '',
    typing: false,
    day: null,
  };
}

/** The fields of a bill's schedule, with its next due date. */
export function scheduleDraftOf(
  schedule: BillScheduleView,
  nextDueOn: LocalDate | null,
): ScheduleDraft {
  const named = Object.entries(REPEATS).find(
    ([, r]) => r.unit === schedule.unit && r.every === schedule.every,
  );
  return {
    repeat: (named?.[0] as Repeat | undefined) ?? 'custom',
    every: String(schedule.every),
    unit: schedule.unit,
    first: nextDueOn ?? '',
    typing: false,
    day: schedule.day,
  };
}

export function unitOf(draft: ScheduleDraft): ScheduleUnit {
  return draft.repeat === 'custom' ? draft.unit : REPEATS[draft.repeat].unit;
}

/**
 * The days of the month a date can stand for: a month's last day, when the
 * month is short, may mean any later day too. Empty when the date says it.
 */
export function dayChoices(draft: ScheduleDraft): number[] {
  const first = draft.first.trim();
  if (unitOf(draft) === 'week' || !isLocalDate(first)) return [];
  const day = Number(first.slice(8, 10));
  if (first !== lastDayOfMonth(first) || day === 31) return [];
  return Array.from({ length: 32 - day }, (_, i) => day + i);
}

/** The next 31 days, the dates the form offers before one is typed. */
export function comingDays(today: LocalDate): LocalDate[] {
  return Array.from({ length: 31 }, (_, i) => addDays(today, i));
}

export function toSchedule(
  draft: ScheduleDraft,
):
  | { ok: true; schedule: BillScheduleInput }
  | { ok: false; errors: BillErrors } {
  const errors: BillErrors = {};
  const unit = unitOf(draft);
  const every =
    draft.repeat === 'custom'
      ? Number(draft.every.trim())
      : REPEATS[draft.repeat].every;
  if (!Number.isInteger(every) || every < 1 || every > MAX_SCHEDULE_EVERY[unit])
    errors.every = 'every';
  const first = draft.first.trim();
  if (!isLocalDate(first)) errors.first = 'date';
  if (errors.every !== undefined || !isLocalDate(first))
    return { ok: false, errors };
  const choices = dayChoices(draft);
  const day =
    draft.day !== null && choices.includes(draft.day) ? draft.day : null;
  return {
    ok: true,
    schedule: { unit, every, first, ...(day === null ? {} : { day }) },
  };
}

export function toBillBody(
  draft: BillDraft,
  accounts: readonly AccountView[],
  locale: string,
): BillResult {
  const errors: BillErrors = {};
  const name = draft.name.trim();
  if (name === '') errors.name = 'required';
  const account = accounts.find((a) => a.id === draft.accountId);
  if (account === undefined) errors.accountId = 'account';
  const amount = parseBillAmount(draft.amount, account?.currency ?? '', locale);
  if (!amount.ok) errors.amount = amount.error;
  const priced = draft.priceCurrency !== '';
  const price = priced
    ? parseBillAmount(draft.price, draft.priceCurrency, locale)
    : null;
  if (price !== null && !price.ok) errors.price = price.error;
  if (priced && draft.priceCurrency === account?.currency)
    errors.price = 'same';
  const schedule = toSchedule(draft);
  if (!schedule.ok) Object.assign(errors, schedule.errors);
  if (
    !amount.ok ||
    !schedule.ok ||
    account === undefined ||
    Object.keys(errors).length > 0
  )
    return { ok: false, errors };
  return {
    ok: true,
    price: price?.ok ? price.amount : null,
    body: {
      name,
      accountId: account.id,
      amount: amount.amount,
      ...(draft.categoryId === '' ? {} : { categoryId: draft.categoryId }),
      ...(price?.ok ? { price: price.amount } : {}),
      schedule: schedule.schedule,
    },
  };
}
