import type { Money } from '@allotr/shared';
import { formatMoney } from '@/lib/format-money';

// Every row of a list is its own grid, so a column as wide as its content
// would start at a different place in each one. These tracks are measured
// over the whole list: a character is one cube wide, so the longest text
// decides, nothing is cut and the column is straight.

/** The track that holds the longest of `texts`, at least `least` wide. */
export function textTrack(texts: readonly string[], least = 0): string {
  const longest = texts.reduce(
    (n, text) => Math.max(n, Array.from(text).length),
    0,
  );
  return `${String(Math.max(least, longest))}ch`;
}

/** The track of a column of amounts, as `Amount` writes them. */
export function moneyTrack(
  amounts: readonly (Money | null | undefined)[],
  least = 7,
): string {
  return textTrack(
    amounts.map((amount) =>
      amount == null ? '' : formatMoney(amount, 'symbol', 'en'),
    ),
    least,
  );
}
