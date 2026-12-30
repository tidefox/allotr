// Thumb maths for OverlayScrollbar, in px and whole cubes. No money.

/** The shortest thumb, in cubes: 24 px, a hit target of its own. */
const MIN_THUMB = 3;

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

/** Whether the content overflows, so a thumb is needed. */
export function overflows(viewport: number, content: number): boolean {
  return content > viewport + 1;
}

export type Thumb = Readonly<{
  /** The first cube it covers, from the top. */
  offset: number;
  /** How many cubes tall it is. */
  size: number;
}>;

/** The thumb in whole cubes of `cube` px, for a scroll position. */
export function thumbCubes(
  viewport: number,
  content: number,
  scrollTop: number,
  cube: number,
): Thumb {
  const track = Math.floor(viewport / cube);
  if (!overflows(viewport, content) || track < 1)
    return { offset: 0, size: Math.max(0, track) };
  // Always room to move by one cube, so the end looks different.
  const longest = Math.max(1, track - 1);
  const size = clamp(
    Math.round((viewport / content) * track),
    Math.min(MIN_THUMB, longest),
    longest,
  );
  const at = scrollTop / (content - viewport);
  return {
    offset: clamp(Math.round(at * (track - size)), 0, track - size),
    size,
  };
}

/**
 * Where a drag of `delta` px from `startTop` scrolls to. The content follows
 * the pointer exactly; only the thumb snaps to cubes.
 */
export function dragTo(
  viewport: number,
  content: number,
  thumb: Thumb,
  cube: number,
  startTop: number,
  delta: number,
): number {
  const range = content - viewport;
  const free = viewport - thumb.size * cube;
  if (range <= 0 || free <= 0) return 0;
  return clamp(startTop + (delta / free) * range, 0, range);
}
