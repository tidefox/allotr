import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { amountChars } from './amount-width.ts';

describe('amountChars', () => {
  it('measures the longest amount as it is written', () => {
    const amounts = [money(100, 'USD'), null, money(13_800_000, 'KWD')];
    expect(amountChars(amounts)).toBe('KWD 13,800.000'.length);
    expect(amountChars([money(100, 'JPY')], 9)).toBe(9);
    expect(amountChars([])).toBe(0);
  });
});
