import { chars } from '@/components/row-columns';
import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { moneyTrack, textTrack } from './columns.ts';

describe('textTrack', () => {
  it('is as wide as the longest text', () => {
    expect(textTrack(['9', '1,000'])).toBe(chars(5));
  });
  it('is never narrower than asked', () => {
    expect(textTrack([], 4)).toBe(chars(4));
    expect(textTrack(['12'], 4)).toBe(chars(4));
  });
});

describe('moneyTrack', () => {
  it('measures the amounts as they are written', () => {
    expect(moneyTrack([money(123_456, 'USD'), money(-5, 'USD')])).toBe(
      chars(9),
    );
    expect(moneyTrack([money(1_234_567, 'JPY')])).toBe(chars(10));
    expect(moneyTrack([money(1_234_567, 'KWD')])).toBe(chars(13));
  });
  it('leaves out what has no amount', () => {
    expect(moneyTrack([null, undefined])).toBe(chars(7));
  });
});
