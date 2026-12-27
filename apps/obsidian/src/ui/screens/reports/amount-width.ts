import type { Money } from '@allotr/shared';
import { formatMoney } from '@/lib/format-money';
import { charsOf } from '@/lib/chars';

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
        : Math.max(most, charsOf(formatMoney(amount, 'symbol', 'en')).length),
    least,
  );
}
