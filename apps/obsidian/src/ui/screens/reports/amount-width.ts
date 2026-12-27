import type { Money } from '@allotr/shared';
import { formatMoney } from '@/lib/format-money';

/**
 * The characters in the longest of `amounts`, at least `least`. Each row is a
 * grid of its own, so a column only lines up down a list when every row gives
 * it the same room.
 */
export function amountChars(
  amounts: readonly (Money | null)[],
  least = 0,
): number {
  return amounts.reduce(
    (most, amount) =>
      amount === null
        ? most
        : Math.max(most, [...formatMoney(amount, 'symbol', 'en')].length),
    least,
  );
}
