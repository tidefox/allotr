import type { KeyboardEvent } from 'react';

// Arrow keys inside a grid of buttons (the categories and days of the log
// panel). The buttons stay ordinary buttons; the arrows only save the Tabs.

type Box = Readonly<{ left: number; top: number }>;

/** The button the arrow leads to, by where the buttons are; null for none. */
export function gridTarget(
  boxes: readonly Box[],
  from: number,
  key: string,
): number | null {
  if (key === 'Home') return boxes.length > 0 ? 0 : null;
  if (key === 'End') return boxes.length > 0 ? boxes.length - 1 : null;
  if (key === 'ArrowRight') return from + 1 < boxes.length ? from + 1 : null;
  if (key === 'ArrowLeft') return from > 0 ? from - 1 : null;
  const here = boxes[from];
  if (here === undefined) return null;
  const down = key === 'ArrowDown';
  if (!down && key !== 'ArrowUp') return null;
  // The nearest row that way, then the closest column in it.
  const rows = boxes
    .map((box, index) => ({ box, index }))
    .filter(({ box }) =>
      down ? box.top > here.top + 1 : box.top < here.top - 1,
    );
  if (rows.length === 0) return null;
  const top = down
    ? Math.min(...rows.map(({ box }) => box.top))
    : Math.max(...rows.map(({ box }) => box.top));
  const [nearest] = rows
    .filter(({ box }) => Math.abs(box.top - top) <= 1)
    .sort(
      (a, b) =>
        Math.abs(a.box.left - here.left) - Math.abs(b.box.left - here.left),
    );
  return nearest?.index ?? null;
}

/**
 * The key handler of the grid's container. A letter goes to the next button
 * whose text starts with it.
 */
export function onGridKeyDown(event: KeyboardEvent<HTMLElement>): void {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const buttons = [
    ...event.currentTarget.querySelectorAll<HTMLElement>('button'),
  ];
  const from = buttons.findIndex((button) => button === event.target);
  if (from === -1) return;
  let to = gridTarget(
    buttons.map((button) => button.getBoundingClientRect()),
    from,
    event.key,
  );
  if (to === null && /^\p{L}$/u.test(event.key)) {
    const letter = event.key.toLowerCase();
    const starts = (index: number) =>
      buttons[index]?.textContent.trim().toLowerCase().startsWith(letter);
    to =
      buttons
        .map((_, step) => (from + 1 + step) % buttons.length)
        .find((index) => starts(index) === true) ?? null;
  }
  if (to === null) return;
  event.preventDefault();
  event.stopPropagation();
  buttons[to]?.focus();
}
