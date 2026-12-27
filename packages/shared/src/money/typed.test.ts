import { describe, expect, it } from 'vitest';
import { currencyCode } from './currency.ts';
import { money } from './money.ts';
import { currencyForSymbol, isTypedNumber, readTypedAmount } from './typed.ts';

describe('isTypedNumber', () => {
  it.each(['12', '1,234.50', '12.', '.5', '١٢٫٥', "1'000"])(
    'takes %j',
    (text) => {
      expect(isTypedNumber(text)).toBe(true);
    },
  );
  it.each(['', '.', '-12', '$12', '12k', '1 2', '1/2'])(
    'refuses %j',
    (text) => {
      expect(isTypedNumber(text)).toBe(false);
    },
  );
});

describe('readTypedAmount', () => {
  it.each([
    ['12.50', 'USD', 'en-US', 1250],
    ['1,234.5', 'USD', 'en-US', 123450],
    ['12.50', 'EUR', 'de-DE', 1250],
    ['12,50', 'EUR', 'de-DE', 1250],
    ['1.234', 'EUR', 'de-DE', 123400],
    ['1.000', 'EUR', 'de-DE', 100000],
    ['1.000', 'JPY', 'de-DE', 1000],
    ['1,234', 'KWD', 'de-DE', 1234],
    ['1200', 'JPY', 'en-US', 1200],
    ['1.500', 'KWD', 'en-US', 1500],
    ['١٢٫٥٠', 'EGP', 'ar-EG', 1250],
  ])('reads %j %s in %s', (text, currency, locale, minor) => {
    expect(readTypedAmount(text, currency, locale)).toEqual({
      ok: true,
      amount: money(minor, currency),
    });
  });

  it.each([
    ['12,50', 'USD', 'en-US', 'invalid'],
    ['12.', 'USD', 'en-US', 'invalid'],
    ['.5', 'USD', 'en-US', 'invalid'],
    ['-5', 'USD', 'en-US', 'invalid'],
    ['1.000', 'USD', 'en-US', 'too-many-decimals'],
    ['12.345', 'USD', 'en-US', 'too-many-decimals'],
    ['12.5', 'JPY', 'en-US', 'too-many-decimals'],
    ['90071992547409.92', 'USD', 'en-US', 'too-large'],
  ])('refuses %j %s in %s: %s', (text, currency, locale, reason) => {
    expect(readTypedAmount(text, currency, locale)).toEqual({
      ok: false,
      reason,
      readings: [],
    });
  });

  it('asks when the grammar and the locale read it differently', () => {
    expect(readTypedAmount('1.234', 'KWD', 'de-DE')).toEqual({
      ok: false,
      reason: 'ambiguous',
      readings: [money(1234, 'KWD'), money(1_234_000, 'KWD')],
    });
  });
});

describe('currencyForSymbol', () => {
  const of = (symbol: string, ...preferred: string[]) =>
    currencyForSymbol(symbol, 'en-US', preferred.map(currencyCode));

  it('knows a symbol only one currency has', () => {
    expect(of('€')).toEqual({ kind: 'currency', currency: 'EUR' });
    expect(of('zł')).toEqual({ kind: 'currency', currency: 'PLN' });
  });

  it('takes the first preferred currency that uses a shared symbol', () => {
    expect(of('$', 'EUR', 'CAD', 'USD')).toMatchObject({ currency: 'CAD' });
    expect(of('¥', 'CNY')).toMatchObject({ currency: 'CNY' });
    expect(of('kr', 'SEK')).toMatchObject({ currency: 'SEK' });
  });

  it('does not choose a dollar for someone who has none', () => {
    expect(of('$', 'EUR')).toMatchObject({ kind: 'ambiguous' });
    expect(of('¥')).toMatchObject({ kind: 'ambiguous' });
  });

  it('reads £ as the pound unless another one is preferred', () => {
    expect(of('£', 'USD')).toMatchObject({ currency: 'GBP' });
    expect(of('£', 'FKP')).toMatchObject({ currency: 'FKP' });
  });

  it.each(['', 'x', 'EUR', '--'])('knows no currency for %j', (symbol) => {
    expect(of(symbol, 'EUR')).toEqual({ kind: 'unknown' });
  });
});
