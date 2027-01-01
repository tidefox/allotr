import type {
  BillSchedulePreviewBody,
  CreateBillBody,
  CreateBillDismissalBody,
  CreateBillPaymentBody,
  CreateCombinedBillPaymentBody,
  CreateCategoryBody,
  CreateRateBody,
  LocalDate,
  UpdateBillBody,
  UpdateCategoryBody,
  UpdateLedgerSettingsBody,
  UpdatePayeeBody,
  CreateRecurringBody,
  LogRecurringBody,
  RecurringPreviewBody,
  UpdateRecurringBody,
} from '@allotr/shared';
import {
  queryOptions,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { call } from './api.ts';
import { endpoints } from './endpoints.ts';

// Settings writes shared by the sections of the settings view.

/** Every figure depends on these: the cycle, the currency, bills, rates. */
export const figureQueryKeys = [
  ['settings', 'ledger'],
  ['today'],
  ['accounts'],
] as const;

export async function invalidate(
  queryClient: QueryClient,
  keys: readonly QueryKey[],
): Promise<void> {
  await Promise.all(
    keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}

export function updateLedgerSettings(body: UpdateLedgerSettingsBody) {
  return call(endpoints.updateLedgerSettings, { body });
}

/** Category and tag names show on entries, so those lists change too. */
export const categoryQueryKeys = [['categories'], ['transactions']] as const;
/** How a category counts changes every figure: all of them, so any key. */
export const categorySpreadQueryKeys = [[]] as const;
export const tagQueryKeys = [['tags'], ['transactions']] as const;

export function createCategory(body: CreateCategoryBody) {
  return call(endpoints.createCategory, { body });
}

export function updateCategory(id: string, body: UpdateCategoryBody) {
  return call(endpoints.updateCategory, { params: { id }, body });
}

/** A category that entries use needs `mergeInto`. */
export async function deleteCategory(id: string, mergeInto?: string) {
  await call(endpoints.deleteCategory, {
    params: { id },
    query: { mergeInto },
  });
}

export const payeeQueryKeys = [
  ['payees'],
  ['transactions'],
  ['today'],
] as const;

export function updatePayee(id: string, body: UpdatePayeeBody) {
  return call(endpoints.updatePayee, { params: { id }, body });
}

/** A payee that entries name needs `mergeInto`. */
export async function deletePayee(id: string, mergeInto?: string) {
  await call(endpoints.deletePayee, {
    params: { id },
    query: { mergeInto },
  });
}

export function createTag(name: string) {
  return call(endpoints.createTag, { body: { name } });
}

export function renameTag(id: string, name: string) {
  return call(endpoints.renameTag, { params: { id }, body: { name } });
}

export const billsQuery = queryOptions({
  queryKey: ['bills'],
  queryFn: () => call(endpoints.bills),
});

/**
 * Repeating income and transfers. Under ['today'], so that any new or changed
 * entry asks again what is waiting and what looks logged already.
 */
export const recurringQuery = queryOptions({
  queryKey: ['today', 'recurring'],
  queryFn: () => call(endpoints.recurring),
});

export function previewRecurringSchedule(body: RecurringPreviewBody) {
  return call(endpoints.previewRecurringSchedule, { body });
}

export function createRecurring(body: CreateRecurringBody) {
  return call(endpoints.createRecurring, { body });
}

export function updateRecurring(id: string, body: UpdateRecurringBody) {
  return call(endpoints.updateRecurring, { params: { id }, body });
}

export async function deleteRecurring(id: string) {
  await call(endpoints.deleteRecurring, { params: { id } });
}

/** Records the entry of a due date, or with `transactionId` links one. */
export function logRecurring(
  id: string,
  dueOn: LocalDate,
  body: LogRecurringBody,
) {
  return call(endpoints.logRecurring, { params: { id, dueOn }, body });
}

export async function skipRecurring(id: string, dueOn: LocalDate) {
  await call(endpoints.skipRecurring, { params: { id, dueOn } });
}

/** Takes back a skip, or unlinks the entry that logged the date. */
export async function reopenRecurring(id: string, dueOn: LocalDate) {
  await call(endpoints.reopenRecurring, { params: { id, dueOn } });
}

export const ratesQuery = queryOptions({
  queryKey: ['rates'],
  queryFn: () => call(endpoints.rates),
});

/** Bills and rates feed the reserve and the conversions in every figure. */
export const billQueryKeys = [['bills'], ...figureQueryKeys] as const;
export const rateQueryKeys = [['rates'], ...figureQueryKeys] as const;

export function previewBillSchedule(body: BillSchedulePreviewBody) {
  return call(endpoints.previewBillSchedule, { body });
}

export function createBill(body: CreateBillBody) {
  return call(endpoints.createBill, { body });
}

export function updateBill(id: string, body: UpdateBillBody) {
  return call(endpoints.updateBill, { params: { id }, body });
}

export async function deleteBill(id: string) {
  await call(endpoints.deleteBill, { params: { id } });
}

/**
 * Marks a due date paid, today unless `paidOn` says otherwise; its reserve
 * is released. With `paid`, it also records the expense.
 */
export function payBill(id: string, body: CreateBillPaymentBody) {
  return call(endpoints.payBill, { params: { id }, body });
}

/** One entry that pays several due dates. */
export function payBills(body: CreateCombinedBillPaymentBody) {
  return call(endpoints.payBills, { body });
}

/** Settles a part-paid due date as it stands. */
export function settleBill(id: string, dueOn: LocalDate) {
  return call(endpoints.settleBill, { params: { id, dueOn } });
}

export function unpayBill(
  id: string,
  dueOn: LocalDate,
  /** Leaves an entry recorded with the mark: it is only unlinked. */
  keepEntry = false,
  /** Undoes only what this entry paid, not every part of the due date. */
  transactionId?: string,
) {
  return call(endpoints.unpayBill, {
    params: { id, dueOn },
    query: {
      ...(keepEntry ? { keepEntry: 'true' as const } : {}),
      ...(transactionId === undefined ? {} : { transactionId }),
    },
  });
}

/**
 * Logged expenses that look like bill payments. Under ['today'] so any new
 * or changed entry, and any change to a bill, asks again.
 */
export const billMatchesQuery = queryOptions({
  queryKey: ['today', 'bill-matches'],
  queryFn: () => call(endpoints.billMatches),
});

export const billCandidatesQuery = (id: string, dueOn: LocalDate) =>
  queryOptions({
    queryKey: ['today', 'bill-candidates', id, dueOn],
    queryFn: () =>
      call(endpoints.billCandidates, { params: { id }, query: { dueOn } }),
  });

export async function dismissBillMatch(
  id: string,
  body: CreateBillDismissalBody,
) {
  await call(endpoints.dismissBillMatch, { params: { id }, body });
}

/** Marks a due date as one that will not be paid; its reserve is released. */
export function skipBill(id: string, dueOn: LocalDate) {
  return call(endpoints.skipBill, { params: { id }, body: { dueOn } });
}

export function unskipBill(id: string, dueOn: LocalDate) {
  return call(endpoints.unskipBill, { params: { id, dueOn } });
}

/** A rate for a pair and day that already has one replaces it. */
export function createRate(body: CreateRateBody) {
  return call(endpoints.createRate, { body });
}

export async function deleteRate(id: string) {
  await call(endpoints.deleteRate, { params: { id } });
}
