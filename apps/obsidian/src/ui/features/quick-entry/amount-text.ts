import { money } from '@allotr/shared';
import { formatMoney } from '@/lib/format-money';

// The text of the log panel's amount while it is typed. It is only ever
// regrouped, never rounded, cut or computed: what is on screen is what is
// parsed and saved.

const PLAIN = /^\d*(\.\d*)?$/;

function grouped(plain: string): string {
  const [whole = '', ...rest] = plain.split('.');
  const trimmed = whole.replace(/^0+(?=\d)/, '');
  const withCommas = trimmed.replace(/\B(?=(\d{3})+$)/g, ',');
  return [withCommas, ...rest].join('.');
}

/** Whether every comma stands where this file puts one. */
function isGrouped(text: string): boolean {
  const plain = text.replaceAll(',', '');
  return PLAIN.test(plain) && grouped(plain) === text;
}

export interface TypedAmount {
  readonly text: string;
  readonly caret: number;
}

/**
 * The amount after an edit: `next` with only digits, points and commas left,
 * and thousands grouped. A comma the user typed is left as it is, so `12,50`
 * stays an amount that does not read rather than turning into 1,250.
 */
export function typeAmount(
  previous: string,
  next: string,
  caret: number,
): TypedAmount {
  const clean = next.replace(/[^\d.,]/g, '');
  const at = next.slice(0, caret).replace(/[^\d.,]/g, '').length;
  const asIs = { text: clean, caret: at };
  const plain = clean.replaceAll(',', '');
  const commas = (text: string) => text.split(',').length - 1;
  if (!PLAIN.test(plain)) return asIs;
  if (!isGrouped(clean)) {
    // Pasted whole, or a comma of the user's own: keep what they wrote.
    if (!isGrouped(previous) || commas(clean) > commas(previous)) return asIs;
  }
  const text = grouped(plain);
  // The caret keeps the same digits and point before it.
  let before = clean.slice(0, at).replaceAll(',', '').length;
  before = Math.max(
    0,
    before - (plain.length - text.replaceAll(',', '').length),
  );
  let place = 0;
  for (let seen = 0; place < text.length && seen < before; place++)
    if (text[place] !== ',') seen++;
  return { text, caret: place };
}

/** The currency's sign, as amounts show it: `$`, `¥`, `KWD`. */
export function currencySign(currency: string, locale: string): string {
  return formatMoney(money(0, currency), 'symbol', locale)
    .replace(/[\d.,\s\u00a0\u202f]/g, '')
    .trim();
}
