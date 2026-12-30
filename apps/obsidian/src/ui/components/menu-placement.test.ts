import { describe, expect, it } from 'vitest';
import { menuPresentation } from './menu-placement.ts';

describe('menuPresentation', () => {
  it.each([
    [0, 'sheet'],
    [599, 'sheet'],
    [600, 'popover'],
    [1440, 'popover'],
  ] as const)('%i px is a %s', (width, expected) => {
    expect(menuPresentation(width)).toBe(expected);
  });
});
