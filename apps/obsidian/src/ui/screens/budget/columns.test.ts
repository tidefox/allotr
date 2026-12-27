import { money } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { moneyTrack, textTrack } from './columns.ts';

describe('textTrack', () => {
  it('is as wide as the longest text', () => {
    expect(textTrack(['9', '1,000'])).toBe('5ch');
  });
  it('is never narrower than asked', () => {
    expect(textTrack([], 4)).toBe('4ch');
    expect(textTrack(['12'], 4)).toBe('4ch');
  });
});

describe('moneyTrack', () => {
  it('measures the amounts as they are written', () => {
    expect(moneyTrack([money(123_456, 'USD'), money(-5, 'USD')])).toBe('9ch');
    expect(moneyTrack([money(1_234_567, 'JPY')])).toBe('10ch');
    expect(moneyTrack([money(1_234_567, 'KWD')])).toBe('13ch');
  });
  it('leaves out what has no amount', () => {
    expect(moneyTrack([null, undefined])).toBe('7ch');
  });
});
