import { describe, expect, it } from 'vitest';
import { cn } from './utils.ts';

describe('cn', () => {
  it('keeps a text size next to a text colour', () => {
    expect(cn('text-big', 'text-text-muted')).toBe('text-big text-text-muted');
    expect(cn('text-figure text-primary')).toBe('text-figure text-primary');
  });
  it('lets a later size or colour win', () => {
    expect(cn('text-base', 'text-big')).toBe('text-big');
    expect(cn('text-text', 'text-primary')).toBe('text-primary');
  });
  it('knows the named sizes', () => {
    expect(cn('px-pad', 'px-0')).toBe('px-0');
    expect(cn('min-h-row', 'min-h-field')).toBe('min-h-field');
  });
});

describe('cn and line heights', () => {
  it('keeps a line height set after the size', () => {
    expect(cn('text-big', 'leading-none')).toBe('text-big leading-none');
  });
});
