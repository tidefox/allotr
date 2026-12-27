import { charsOf } from '@/lib/chars';
// How the summary's figures share the width (docs/ui.md §6): as many to a row
// as fit without cutting any, in rows that differ by one at most, so no pane
// is left over on a row of its own by accident.

/**
 * How many of `count` figures each row holds with at most `perRow` in one.
 * A shorter row comes first: the leading figure gets the room.
 */
export function statRows(count: number, perRow: number): number[] {
  if (count <= 0) return [];
  const rows = Math.ceil(count / Math.max(1, perRow));
  const least = Math.floor(count / rows);
  const short = rows - (count % rows);
  return Array.from({ length: rows }, (_, i) =>
    i < short ? least : least + 1,
  );
}

/** Cubes of padding in a pane, both sides together. */
const PADDING = 4;
const PHONE_PADDING = 3;

/**
 * The cubes a figure's pane needs: its longest line. A character of type is
 * one cube wide, a big figure's one and a half.
 */
export function statWidth(
  label: string,
  figure: string,
  sub: string | undefined,
  phone = false,
): number {
  return (
    (phone ? PHONE_PADDING : PADDING) +
    Math.max(
      charsOf(label).length,
      Math.ceil(charsOf(figure).length * 1.5),
      charsOf(sub ?? '').length,
    )
  );
}
