/** The least height of the dashboard's first row, in cubes. */
export const CYCLE_ROWS = 40;

/**
 * The height of the dashboard's first two rows, in px. With room for all
 * three the page does not scroll; else the first two fill the pane, or need
 * more, and the whole third row is below. There is never a scroll of a few
 * pixels.
 */
export function firstScreen({
  pane,
  second,
  third,
  cube,
}: Readonly<{
  pane: number;
  second: number;
  third: number;
  cube: number;
}>): number {
  // Half a cube between two rows.
  const gap = cube / 2;
  const least = CYCLE_ROWS * cube + gap + second;
  const all = Math.floor(pane - gap - third);
  return least <= all ? all : Math.max(pane, least);
}
