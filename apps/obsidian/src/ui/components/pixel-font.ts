import { charsOf } from '@/lib/chars';
// The pixel face (ADR 0041): 3 x 5 glyphs, one cube a pixel. Each digit of a
// glyph is a row of three bits, the left pixel the highest. Figures and the
// logo's letters only; everything else on screen is type.

const FIGURES: Readonly<Record<string, string>> = {
  '0': '75557',
  '1': '26227',
  '2': '71747',
  '3': '71317',
  '4': '55711',
  '5': '74717',
  '6': '74757',
  '7': '71111',
  '8': '75757',
  '9': '75717',
  '−': '00700',
  '+': '02720',
};
/** Point and comma are one cube wide; the comma hangs below the line. */
const POINTS: Readonly<Record<string, string>> = {
  '.': '00001',
  ',': '000011',
};
const LETTERS: Readonly<Record<string, string>> = {
  A: '75755',
  L: '44447',
  O: '75557',
  T: '72222',
  R: '75655',
};

export type PixelGlyph = Readonly<{
  /** Cubes across. */
  width: number;
  /** The lit cubes as an SVG path, one unit a cube, five units tall. */
  path: string;
}>;

function draw(rows: string, width: number): PixelGlyph {
  let path = '';
  charsOf(rows).forEach((row, y) => {
    for (let x = 0; x < width; x++)
      if ((Number(row) >> (width - 1 - x)) & 1)
        path += `M${String(x)} ${String(y)}h1v1h-1z`;
  });
  return { width, path };
}

/** A figure's glyph: a digit, a sign, a point or a comma; else null. */
export function figureGlyph(char: string): PixelGlyph | null {
  const figure = FIGURES[char === '-' ? '−' : char];
  if (figure !== undefined) return draw(figure, 3);
  const point = POINTS[char];
  return point === undefined ? null : draw(point, 1);
}

/** A letter of the logo; null for any other. */
export function letterGlyph(char: string): PixelGlyph | null {
  const letter = LETTERS[char];
  return letter === undefined ? null : draw(letter, 3);
}

/** A stretch of a figure: one glyph, or text the pixel face does not have. */
export type PixelRun =
  | Readonly<{ kind: 'glyph'; glyph: PixelGlyph }>
  | Readonly<{ kind: 'type'; text: string }>;

/** `$34.52` as `$` in type, then five glyphs. Spaces only part the runs. */
export function pixelRuns(text: string): PixelRun[] {
  const runs: PixelRun[] = [];
  let typed = '';
  const flush = () => {
    const word = typed.trim();
    if (word !== '') runs.push({ kind: 'type', text: word });
    typed = '';
  };
  for (const char of text) {
    const glyph = figureGlyph(char);
    if (glyph === null) {
      typed += char;
      continue;
    }
    flush();
    runs.push({ kind: 'glyph', glyph });
  }
  flush();
  return runs;
}

/** How many cubes wide the runs draw, with a cube between them. */
export function pixelWidth(runs: readonly PixelRun[]): number {
  return runs.reduce(
    (sum, run, index) =>
      sum +
      (index === 0 ? 0 : 1) +
      (run.kind === 'glyph' ? run.glyph.width : charsOf(run.text).length),
    0,
  );
}
