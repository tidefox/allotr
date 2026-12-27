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
    <span
      aria-hidden="true"
      className="pointer-events-none absolute z-10 w-max max-w-full bg-card px-2 text-text"
      style={{
        left: `${String(share * 100)}%`,
        bottom: `calc(var(--u) * ${String(bottom)})`,
        transform: `translateX(${String(-share * 100)}%)`,
      }}
    >
      {children}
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
