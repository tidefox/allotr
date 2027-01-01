# src/ui

[docs/ui.md](../../../../docs/ui.md) is the full spec: tokens, components,
patterns and every screen. These are the points most often missed.

## Money

- Never sum, convert or derive money here. If a screen needs a total, add it to
  the API. ADR 0030 allows two exceptions: the size of a bar or column, and
  adding or splitting amounts the user is typing.
- Format amounts with the one money formatter. An amount is never cut off; the
  name beside it gives way.

## Layout

- **The phone structure is locked** (docs/ui.md §2.4). Nothing scrolls or
  swipes sideways, because Obsidian mobile uses that gesture for its sidebars.
  Changing it needs the maintainer's agreement.
- Size in cubes with the spacing scale, not px or `text-[…]`. Never use CSS
  `zoom`.
- Use container queries on the app frame, not viewport media queries.
- Separate panes with half a cube of `chrome`, not borders. One line per row,
  cut with an ellipsis.

## Look

- Colour comes only from theme roles: no hex values and no alpha (the scrollbar
  is the one exception), no shadows, no rounded corners.
- Bars and gauges fill whole cubes, with the exact value written beside them or
  in the accessible name.
- Motion is CSS only, uses the `--dur-*` tokens and respects reduced motion.
  Navigation, selection and hover never move, and an entry never plays a whole
  plot again (docs/ui.md §5).

## Controls

- Build on React Aria Components. Charts come from the in-house SVG kit and
  icons from the compiled Remix Icon set; do not add another library for these.
- Every choice opens an in-app menu. Never render a native `<select>`, date,
  time or colour input.
- Things are reordered by dragging the item itself, with a keyboard and a menu
  alternative. No drag handles.

## Checking

Look at the change in the plugin harness at phone and desktop sizes, and go
through it with the keyboard. `pnpm --filter @allotr/obsidian shots` takes
pictures of every screen after a build.
