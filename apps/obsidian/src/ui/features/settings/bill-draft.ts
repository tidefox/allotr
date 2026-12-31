import {
  money,
  MoneyError,
  parseMoney,
  type Money,
  type TransactionView,
} from '@allotr/shared';

// Turning the bill and rate forms' text into API values. The server still
// validates everything; this only gives errors next to the field.

export type AmountError = 'required' | 'invalid' | 'decimals' | 'positive';

export function parseBillAmount(
  text: string,
  currency: string,
  locale: string,
): { ok: true; amount: Money } | { ok: false; error: AmountError } {
  if (text.trim() === '') return { ok: false, error: 'required' };
  try {
    const amount = parseMoney(text, currency, locale);
    return amount.amountMinor > 0
      ? { ok: true, amount }
      : { ok: false, error: 'positive' };
  } catch (error) {
    if (!(error instanceof MoneyError)) throw error;
    return {
      ok: false,
      error: error.code === 'money.too_many_decimals' ? 'decimals' : 'invalid',
    };
  }
}

/** "1,0856" or "1.0856" as the API's decimal string, or null. */
export function parseRate(text: string): string | null {
  const rate = text.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(rate)) return null;
  return /[1-9]/.test(rate) ? rate : null;
}

/** An entry a payment can link, and what it took from the bill's account. */
export type LinkCandidate = { entry: TransactionView; took: Money };

/**
 * The entries a bill's payment can link, newest first: those in effect
 * that took money out of `accountId` and pay no bill yet (`linked`). The
 * server checks the same.
 */
export function linkCandidates(
  entries: readonly TransactionView[],
  accountId: string,
  linked: ReadonlySet<string>,
): LinkCandidate[] {
  const candidates: LinkCandidate[] = [];
  for (const entry of entries) {
    if (entry.reversesId !== null || entry.reversedById !== null) continue;
    if (linked.has(entry.id)) continue;
    const out = entry.postings.filter(
      (p) => p.accountId === accountId && p.amount.amountMinor < 0,
    );
    const first = out[0];
    if (first === undefined) continue;
    const minor = out.reduce((sum, p) => sum - p.amount.amountMinor, 0);
    candidates.push({ entry, took: money(minor, first.amount.currency) });
  }
  return candidates;
}
