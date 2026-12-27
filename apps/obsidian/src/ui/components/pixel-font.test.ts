import { describe, expect, it } from 'vitest';
import {
  figureGlyph,
  letterGlyph,
  pixelRuns,
  pixelWidth,
} from './pixel-font.ts';

const shape = (text: string) =>
  pixelRuns(text).map((run) =>
    run.kind === 'type' ? run.text : run.glyph.width,
  );

describe('pixel face', () => {
  it('draws every digit, both signs, the point and the comma', () => {
    for (const char of '0123456789+−-.,')
      expect(figureGlyph(char), char).not.toBeNull();
    expect(figureGlyph('-')).toEqual(figureGlyph('−'));
  });

  it('has the letters of the logo, for the logo only', () => {
    for (const char of 'ALLOTR') expect(letterGlyph(char), char).not.toBeNull();
    expect(figureGlyph('A')).toBeNull();
  });

  it('lights the cubes of a glyph', () => {
    expect(figureGlyph('−')?.path).toBe('M0 2h1v1h-1zM1 2h1v1h-1zM2 2h1v1h-1z');
  });
});

describe('pixelRuns', () => {
  it('keeps the currency sign as type', () => {
    expect(shape('$34.52')).toEqual(['$', 3, 3, 1, 3, 3]);
    expect(shape('−$3.90')).toEqual([3, '$', 3, 1, 3, 3]);
  });

  it('keeps codes and signs the face lacks as type', () => {
    // A no-break space is what the formatter puts after a code.
    expect(shape('KWD\u00a012.345')).toEqual(['KWD', 3, 3, 1, 3, 3, 3]);
    expect(shape('12,50 €')).toEqual([3, 3, 1, 3, 3, '€']);
    expect(shape('AED 5')).toEqual(['AED', 3]);
  });

  it('measures what it draws', () => {
    expect(pixelWidth(pixelRuns('$34.52'))).toBe(19);
    expect(pixelWidth(pixelRuns(''))).toBe(0);
  });
});
