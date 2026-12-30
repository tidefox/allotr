import { describe, expect, it } from 'vitest';
import { payeeNameSchema, spellingKey, tidyName } from './payees.ts';

describe('spellingKey', () => {
  it('ignores case, stray whitespace and compatibility forms', () => {
    expect(spellingKey('  Corner   Cafe ')).toBe('corner cafe');
    expect(spellingKey('CORNER CAFE')).toBe('corner cafe');
    // Full-width letters and a ligature, as a phone keyboard may give them.
    expect(spellingKey('\uff23\uff41\uff46\uff45')).toBe('cafe');
    expect(spellingKey('\ufb01sh')).toBe('fish');
  });

  it('has no key for a missing or blank text', () => {
    expect(spellingKey(null)).toBeNull();
    expect(spellingKey('  \t ')).toBeNull();
  });
});

describe('payeeNameSchema', () => {
  it('tidies a name and keeps its case', () => {
    expect(payeeNameSchema.parse('  Corner   Cafe ')).toBe('Corner Cafe');
    expect(tidyName('a\n b')).toBe('a b');
    expect(payeeNameSchema.safeParse('   ').success).toBe(false);
  });
});
