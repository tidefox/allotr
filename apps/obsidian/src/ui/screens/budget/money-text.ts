import { MoneyError, parseMoney, type Money } from '@allotr/shared';

const locale = 'en';

/** What was typed as an amount, or null when it is not one. */
export function typedMoney(text: string, currency: string): Money | null {
  try {
    return parseMoney(text, currency, locale);
  } catch (caught) {
    if (!(caught instanceof MoneyError)) throw caught;
    return null;
  }
}

/** The same, when it has to be above zero. */
export function typedPositive(text: string, currency: string): Money | null {
  const amount = typedMoney(text, currency);
  return amount === null || amount.amountMinor <= 0 ? null : amount;
}
