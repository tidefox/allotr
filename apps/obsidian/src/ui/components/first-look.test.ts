import { describe, expect, it } from 'vitest';
import { firstLook } from './first-look.ts';

describe('firstLook', () => {
  it('fills a new page until the user does something', () => {
    const look = firstLook('/', true);
    expect(look.fills()).toBe(true);
    look.touch();
    expect(look.fills()).toBe(false);
  });

  it('does not fill a page that was there before', () => {
    expect(firstLook('/', false).fills()).toBe(false);
  });
});
