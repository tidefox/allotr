// Pure helpers for what is drawn in whole cubes (docs/ui.md §4). They size
// marks from fractions the server's figures give; no money is computed here.

/** Clamps a fraction to 0..1; NaN and infinities that are not usable become 0. */
export function clampFraction(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** A fraction as a CSS percentage with two decimals. */
export function percent(value: number): string {
  return `${String(Math.round(clampFraction(value) * 10000) / 100)}%`;
}

/** From this share of a budget used, its bar warns (docs/ui.md §4). */
export const NEAR_LIMIT = 0.9;

/**
 * True when a bar is full enough to warn: at least 90 % used. Over budget
 * is the server's call (`over`) and is drawn `negative`, not by this.
 */
export function isNearLimit(fraction: number): boolean {
  return clampFraction(fraction) >= NEAR_LIMIT;
}

/**
 * How many of `total` cubes each part gets: as near its share of the whole as
 * whole cubes allow, at least one for a part above zero while there is room,
 * and `total` in all. Parts are compared with each other, so they need not
 * add up to 1. All zero when no part is above zero.
 */
export function cubeShares(
  fractions: readonly number[],
  total: number,
): number[] {
  const parts = fractions.map((f) => (Number.isFinite(f) && f > 0 ? f : 0));
  const largest = Math.max(0, ...parts);
  if (largest === 0 || total <= 0) return parts.map(() => 0);
  // Relative to the largest part, so the sum cannot overflow or vanish.
  const sizes = parts.map((f) => f / largest);
  const sum = sizes.reduce((a, b) => a + b, 0);
  const exact = sizes.map((size) => (size / sum) * total);
  const cubes = exact.map((n, i) =>
    parts[i] === 0 ? 0 : Math.max(1, Math.floor(n)),
  );
  const count = () => cubes.reduce((a, b) => a + b, 0);
  const byNeed = exact
    .map((n, index) => ({ index, need: n - (cubes[index] ?? 0) }))
    .filter(({ index }) => parts[index] !== 0)
    .sort((a, b) => b.need - a.need || a.index - b.index);
  // Hand out what rounding down left, the largest remainder first.
  for (let i = 0; count() < total; i = (i + 1) % byNeed.length)
    cubes[byNeed[i]?.index ?? 0] = (cubes[byNeed[i]?.index ?? 0] ?? 0) + 1;
  // Take back what the one-cube minimum added, from the longest part.
  while (count() > total) {
    const longest = cubes.indexOf(Math.max(...cubes));
    cubes[longest] = (cubes[longest] ?? 1) - 1;
  }
  return cubes;
}

/** The part that holds cube `at`, counting from 0; -1 past the last one. */
export function partAt(cubes: readonly number[], at: number): number {
  let end = 0;
  for (const [index, count] of cubes.entries()) {
    end += count;
    if (at >= 0 && at < end) return index;
  }
  return -1;
}

/**
 * The largest type size that holds a figure of `chars` characters in `width`
 * cubes: a character is 1.8 cubes wide at `figure`, 1.5 at `big` and 1 at
 * `base`. An amount steps down instead of being cut.
 */
export function figureSize(
  chars: number,
  width: number,
): 'text-figure' | 'text-big' | 'text-base' {
  if (chars * 1.8 <= width) return 'text-figure';
  return chars * 1.5 <= width ? 'text-big' : 'text-base';
}
