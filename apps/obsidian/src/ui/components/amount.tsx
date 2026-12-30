import type { Money } from '@allotr/shared';
import {
  formatMoney,
  formatSigned,
  type CurrencyDisplay,
} from '@/lib/format-money';
import { toneClass, valueTone } from '@/lib/value-tone';
import { cn } from '@/lib/utils';

// An amount in a row (docs/ui.md §4). The sign always comes with the colour,
// so meaning never rests on colour alone (principle 9); a transfer has no sign
// and says so with ↔. It formats what the server produced; it never adds or
// converts.

export type AmountKind = 'expense' | 'income' | 'transfer' | 'change' | 'plain';

export function Amount({
  amount,
  kind = 'plain',
  mode = 'symbol',
  locale,
  className,
}: {
  /** Signed as stored: expenses negative, income positive. */
  amount: Money;
  kind?: AmountKind;
  mode?: CurrencyDisplay;
  locale?: string;
  className?: string;
}) {
  const text =
    kind === 'income' || kind === 'change'
      ? formatSigned(amount, mode, locale)
      : formatMoney(amount, mode, locale).replace('-', '−');
  const tone =
    kind === 'plain'
      ? 'neutral'
      : valueTone(
          amount.amountMinor,
          kind === 'transfer' ? 'transfer' : undefined,
        );
  return (
    <span
      className={cn(
        'whitespace-nowrap font-num',
        kind !== 'plain' && toneClass[tone],
        className,
      )}
    >
      {kind === 'transfer' ? <span aria-hidden="true">↔ </span> : null}
      {text}
    </span>
  );
}
