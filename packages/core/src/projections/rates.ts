import {
  convert,
  convertInverse,
  money,
  type CurrencyCode,
  type LocalDate,
  type Money,
  type Rate,
} from '@allotr/shared';
import type { ExchangeRate, Figure } from './types.ts';

// Picks the rate for a day (ADR 0010): the latest one dated on or before it,
// quoted either way round. A missing rate gives null and the caller flags the
// currency; a rate is never guessed. Balances and plans are converted this
// way, at the day asked about; spending and income take the rate of their own
// day (ADR 0050, `convertSince` and valuation.ts).

/** One day's quote between two currencies, in the direction asked for. */
type Quote = Readonly<{ asOf: LocalDate; rate: Rate; direct: boolean }>;

type Pair = `${CurrencyCode}>${CurrencyCode}`;

// Per rate list: each pair's quotes, one a day, oldest first. Projections
// convert entry by entry, so the list is indexed once rather than filtered
// and sorted on every call. Rate lists are readonly.
const indexes = new WeakMap<
  readonly ExchangeRate[],
  Readonly<{ length: number; pairs: ReadonlyMap<Pair, readonly Quote[]> }>
>();

function indexOf(
  rates: readonly ExchangeRate[],
): ReadonlyMap<Pair, readonly Quote[]> {
  const known = indexes.get(rates);
  if (known?.length === rates.length) return known.pairs;
  const byDay = new Map<Pair, Map<LocalDate, Quote>>();
  const put = (pair: Pair, quote: Quote) => {
    const days = byDay.get(pair) ?? new Map<LocalDate, Quote>();
    byDay.set(pair, days);
    const prior = days.get(quote.asOf);
    // A direct quote wins over an inverse one of the same day.
    if (prior === undefined || (quote.direct && !prior.direct)) {
      days.set(quote.asOf, quote);
    }
  };
  for (const { base, quote, rate, asOf } of rates) {
    put(`${base}>${quote}`, { asOf, rate, direct: true });
    put(`${quote}>${base}`, { asOf, rate, direct: false });
  }
  const pairs = new Map(
    [...byDay].map(([pair, days]) => [
      pair,
      [...days.values()].sort((a, b) => a.asOf.localeCompare(b.asOf)),
    ]),
  );
  indexes.set(rates, { length: rates.length, pairs });
  return pairs;
}

/** How many of the quotes are dated on or before `date`. */
function upTo(quotes: readonly Quote[], date: LocalDate): number {
  let low = 0;
  let high = quotes.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const quote = quotes[mid];
    if (quote !== undefined && quote.asOf <= date) low = mid + 1;
    else high = mid;
  }
  return low;
}

function apply(quote: Quote, amount: Money, target: CurrencyCode): Money {
  return quote.direct
    ? convert(amount, quote.rate, target)
    : convertInverse(amount, quote.rate, target);
}

export function convertOn(
  rates: readonly ExchangeRate[],
  amount: Money,
  target: CurrencyCode,
  date: LocalDate,
): Money | null {
  if (amount.currency === target) return amount;
  const quotes = indexOf(rates).get(`${amount.currency}>${target}`) ?? [];
  const best = quotes[upTo(quotes, date) - 1];
  return best === undefined ? null : apply(best, amount, target);
}

/**
 * Converts what happened on `day`: at the latest rate dated on or before it,
 * else at the earliest later one up to `asOf`, the day asked about, so that
 * a first rate added after some spending does not leave the spending out
 * (ADR 0050). Null when neither exists.
 */
export function convertSince(
  rates: readonly ExchangeRate[],
  amount: Money,
  target: CurrencyCode,
  day: LocalDate,
  asOf: LocalDate,
): Money | null {
  if (amount.currency === target) return amount;
  const quotes = indexOf(rates).get(`${amount.currency}>${target}`) ?? [];
  const at = upTo(quotes, day);
  const before = quotes[at - 1];
  const later = quotes[at];
  const best =
    before ?? (later !== undefined && later.asOf <= asOf ? later : undefined);
  return best === undefined ? null : apply(best, amount, target);
}

/**
 * Adds up amounts in any currencies as one figure in `target`: each
 * currency is summed first and converted once. Currencies that sum to zero
 * need no rate; the others without one are left out and reported.
 */
export function totalOn(
  rates: readonly ExchangeRate[],
  amounts: Iterable<Money>,
  target: CurrencyCode,
  date: LocalDate,
): Figure {
  const sums = new Map<CurrencyCode, bigint>();
  for (const amount of amounts) {
    sums.set(
      amount.currency,
      (sums.get(amount.currency) ?? 0n) + BigInt(amount.amountMinor),
    );
  }
  let total = 0n;
  const missing: CurrencyCode[] = [];
  for (const [currency, sum] of [...sums].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (sum === 0n) continue;
    const converted = convertOn(
      rates,
      money(Number(sum), currency),
      target,
      date,
    );
    if (converted === null) missing.push(currency);
    else total += BigInt(converted.amountMinor);
  }
  return { amount: money(Number(total), target), missingRates: missing };
}
