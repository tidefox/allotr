import type {
  CreateRefundBody,
  EditRefundBody,
  LinkRefundBody,
  TransactionView,
} from '@allotr/shared';
import { queryOptions, skipToken } from '@tanstack/react-query';
import { call } from './api.ts';
import { endpoints } from './endpoints.ts';

// Refunds (ADR 0045): money back for a purchase. One changes what an entry
// does to the figures and what the purchase shows, so it refreshes what any
// new entry does: `entryQueryKeys` in ledger.ts.

/**
 * What a purchase was refunded and can still be. Under `transactions`, so a
 * new entry refreshes it; waits until `enabled`.
 */
export function entryRefundsQuery(id: string, enabled: boolean) {
  return queryOptions({
    queryKey: ['transactions', 'entry', id, 'refunds'],
    queryFn: enabled
      ? () => call(endpoints.entryRefunds, { params: { id } })
      : skipToken,
  });
}

/** The purchases an income entry could be the refund of. */
export function refundCandidatesQuery(id: string, enabled: boolean) {
  return queryOptions({
    queryKey: ['transactions', 'entry', id, 'refund-candidates'],
    queryFn: enabled
      ? () => call(endpoints.refundCandidates, { params: { id } })
      : skipToken,
  });
}

export function createRefund(body: CreateRefundBody, idempotencyKey: string) {
  return call(endpoints.createRefund, {
    body,
    headers: { 'idempotency-key': idempotencyKey },
  });
}

export function editRefund(id: string, body: EditRefundBody) {
  return call(endpoints.editRefund, { params: { id }, body });
}

export function linkRefund(body: LinkRefundBody) {
  return call(endpoints.linkRefund, { body });
}

export function unlinkRefund(id: string) {
  return call(endpoints.unlinkRefund, { params: { id } });
}

/** A purchase as a refund names it: its payee, else note, else category. */
export function purchaseTitle(
  refundOf: NonNullable<TransactionView['refundOf']>,
  categories: ReadonlyMap<string, string>,
  fallback: string,
): string {
  return (
    refundOf.payee ??
    refundOf.note ??
    categories.get(refundOf.categoryIds[0] ?? '') ??
    fallback
  );
}
