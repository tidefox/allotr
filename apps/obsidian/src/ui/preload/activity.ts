/** How long after a key or a touch the user still counts as at it. */
export const QUIET_MS = 1500;

const EVENTS = ['keydown', 'input', 'pointerdown', 'wheel', 'touchmove'];

/** Whether the user did something on `target` a moment ago. */
export function trackActivity(
  target: EventTarget,
  now: () => number,
): Readonly<{ active: () => boolean; dispose: () => void }> {
  let last = -Infinity;
  const mark = () => {
    last = now();
  };
  const options = { capture: true, passive: true };
  for (const name of EVENTS) target.addEventListener(name, mark, options);
  return {
    active: () => now() - last < QUIET_MS,
    dispose() {
      for (const name of EVENTS)
        target.removeEventListener(name, mark, options);
    },
  };
}
