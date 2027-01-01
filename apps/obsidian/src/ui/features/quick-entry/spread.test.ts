import type { CategoryView } from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { spreadsByDefault } from './spread.ts';

const category = (
  id: string,
  spread: boolean | null,
  parentId: string | null = null,
): CategoryView => ({
  id,
  name: id,
  kind: 'expense',
  parentId,
  isPaycheck: false,
  incomeClass: 'earned',
  spread,
  position: 1,
  colour: null,
  icon: null,
  mergedIntoId: null,
});

describe('spreadsByDefault', () => {
  const all = [
    category('home', true),
    category('tools', null, 'home'),
    category('soap', false, 'home'),
    category('food', null),
  ];
  it.each([
    ['home', true],
    ['tools', true],
    ['soap', false],
    ['food', false],
    ['', false],
  ])('%s: %s', (id, expected) => {
    expect(spreadsByDefault(all, id)).toBe(expected);
  });
});
