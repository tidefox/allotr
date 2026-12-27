import { describe, expect, it } from 'vitest';
import { figureWidth } from './cycle-figures.tsx';

describe('figureWidth', () => {
  const figure = { id: 'a', label: 'spent', figure: '$661.75' };

  it('counts a big character as one and a half cubes', () => {
    expect(figureWidth(figure)).toBe(11);
    expect(figureWidth({ ...figure, figure: '4', of: '/21' })).toBe(6);
  });

  it('takes the label when that is longer', () => {
    expect(figureWidth({ ...figure, label: 'free until payday' })).toBe(17);
  });

  it('leaves room for the cube before a figure', () => {
    expect(figureWidth({ ...figure, cube: true })).toBe(13);
  });
});
