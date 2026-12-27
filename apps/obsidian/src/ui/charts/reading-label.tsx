/**
 * The value being read, on `card` over the plot. It slides from its left end
 * to its right one across the plot, so it never leaves it. Assistive
 * technology hears it from `ReadingStatus`.
 */
export function ReadingLabel({
  share,
  bottom,
  children,
}: {
  /** How far across the plot the value is, 0..1. */
  share: number;
  /** The label's lower edge, in cubes from the bottom of the plot. */
  bottom: number;
  children: string;
}) {
  return (
    // `safe`: one of several lines goes down over the plot, never up over
    // what stands above it.
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col [justify-content:safe_flex-end]"
      style={{ bottom: `calc(var(--u) * ${String(bottom)})` }}
    >
      <span
        className="relative w-max max-w-full bg-card px-2 text-text"
        style={{
          left: `${String(share * 100)}%`,
          transform: `translateX(${String(-share * 100)}%)`,
        }}
      >
        {children}
      </span>
    </span>
  );
}

/** Says the value being read; outside the plot, whose children are a picture. */
export function ReadingStatus({ children }: { children: string | undefined }) {
  return (
    <span role="status" aria-live="polite" className="sr-only">
      {children}
    </span>
  );
}
