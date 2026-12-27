import { formatMoneyInput, money, parseMoney } from '@allotr/shared';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { currencySign, typeAmount } from './amount-text.ts';

/** Types a text one character at a time, always at the end. */
const typeAll = (text: string) =>
  Array.from(text).reduce((before, char) => {
    const next = before + char;
    return typeAmount(before, next, next.length).text;
  }, '');

describe('typeAmount', () => {
  it.each([
    ['8.40', '8.40'],
    ['1234567.89', '1,234,567.89'],
    ['0012', '12'],
    ['0.5', '0.5'],
    ['.5', '.5'],
    ['1,234', '1,234'],
  ])('groups %s as %s', (typed, shown) => {
    expect(typeAll(typed)).toBe(shown);
  });

  it('never turns a decimal comma into thousands', () => {
    expect(typeAll('12,50')).toBe('12,50');
    expect(() => parseMoney('12,50', 'USD', 'en')).toThrow();
  });

  it('drops letters and signs and keeps the caret by its digit', () => {
    expect(typeAmount('', '-$1234', 6)).toEqual({ text: '1,234', caret: 5 });
    // "1,234" with a 9 typed after the 1.
    expect(typeAmount('1,234', '19,234', 2)).toEqual({
      text: '19,234',
      caret: 2,
    });
    // Deleting the 1 of "1,234" leaves "234", not ",234".
    expect(typeAmount('1,234', ',234', 0)).toEqual({ text: '234', caret: 0 });
  });

  it('shows every amount so that it reads back as the same amount', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2 ** 48 }),
        fc.constantFrom('USD', 'JPY', 'KWD'),
        (minor, currency) => {
          const amount = money(minor, currency);
          const shown = typeAll(formatMoneyInput(amount, 'en'));
          expect(parseMoney(shown, currency, 'en')).toEqual(amount);
        },
      ),
    );
  });
});

it('knows the sign of a currency', () => {
  expect(currencySign('USD', 'en')).toBe('$');
  expect(currencySign('JPY', 'en')).toBe('¥');
  expect(currencySign('KWD', 'en')).toBe('KWD');
});
