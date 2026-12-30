import { describe, expect, it } from 'vitest';
import { menuPlacement, menuPresentation } from './menu-placement.ts';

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

describe('menuPlacement', () => {
  it.each([
    ['bottom', 100, 'bottom start'],
    ['bottom', 900, 'bottom end'],
    ['top', 100, 'top start'],
    ['top', 900, 'top end'],
    ['bottom', 500, 'bottom start'],
  ] as const)('%s at %i opens %s', (side, centre, expected) => {
    expect(menuPlacement(side, centre, 500)).toBe(expected);
  });
});
