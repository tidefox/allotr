# Rule: web UI

Accepted in [ADR 0041](../../docs/adr/0041-cube-grid-and-graphitefox.md),
[0027](../../docs/adr/0027-navigation-v3.md) and
[0028](../../docs/adr/0028-ui-foundation-v2.md). The full spec is
[docs/ui.md](../../docs/ui.md). Read it before you touch `apps/obsidian/src/ui`.

## Always

- Build components on **React Aria Components**, styled from theme role
  tokens (docs/ui.md §2.1). Do not add Radix, cmdk, Recharts, Motion or
  lucide-react.
- Use **only theme roles** for colour. No hex values, no alpha or `opacity`
  on surfaces (the scrollbar is the one exception), no `box-shadow` for
  depth, no `border-radius`.
- **All text is monospace** (Geist Mono). Mark content text (names, detail
  values, notes) with `font-ui`, the hook for a text font setting.
- **Size everything in cubes** (docs/ui.md §2.3): one cube is `--u`, a spacing
  unit is half of one (`h-6` is a line of text), and there are three text
  sizes. No px, no `text-[…]`. The root is `font-size: 100%` (ADR 0031).
  Never use CSS `zoom`.
- Lay out with **container queries** on the app frame (600 / 1000 for the
  shell, 720 / 1100 / 1500 for tile grids), not viewport media queries.
- **The phone structure is locked** (docs/ui.md §2.4): five fixed rows, and
  nothing scrolls or is swiped sideways, because Obsidian mobile owns that
  gesture. Do not change it without the maintainer's acceptance.
- **Panes are `canvas` with half a cube of `chrome` between them.** Grid,
  Stack and Split leave the gap; a pane draws no border. Groups inside a pane
  are split by a 2 px `chrome` line, and rows by nothing.
- **Bars and gauges are whole cubes**, lit in `text`. Use a state colour only
  when it means something, and always write the exact value beside the mark or
  in its accessible name.
- **An amount is never cut.** Its column is an `amountTrack`; names give way.
- **One line per row.** Truncate with an ellipsis. At narrow widths hide
  columns through the row's column template.
- **Every choice is an in-app menu** (popover at ≥ 600, bottom sheet below).
  Never render a native `<select>`, date, time or colour input.
- **No visible drag handles.** Reorder by dragging the item itself (long press
  on touch), with keyboard drag-and-drop and arrow buttons or menu items as
  alternatives.
- Format every amount with the one money formatter (symbol by default).
  **Never sum, convert or derive money in the web app.** If a screen needs a
  total, add it to the API (docs/ui.md §8). ADR 0030 allows only two
  exceptions: display ratios (a bar width, column height or share from a
  ratio of same-currency server figures, clamped by the shared helpers) and
  input aids (summing or splitting amounts the user typed, which the server
  validates). Neither is ever shown as an amount or sent as fact; a
  percentage shown as text comes from the server.
- Charts come from the in-house SVG kit: monotone curves, whole cubes, HTML
  labels, `role="img"` with a text summary.
- Motion is CSS only: instant tab switches, `snappy` for press feedback and
  floating panels, all respecting reduced motion.
- Icons are Remix Icon 4.5.0, compiled from the pinned package. Category icon
  keys stay as stored, mapped as in docs/ui.md §7.
- Customisation features from ADR 0029 (tab order, top bar, dashboard
  layout, layout sync, fonts, currency display) are **not** part of the
  rebuild PRs.

## Tests for any UI change

- Check new screens in the plugin harness at phone and desktop sizes, and a
  keyboard path through them.
- Update screenshot baselines on purpose only, and say why in the PR.
- Unit or property tests for any new pure helper (chart maths, column
  templates, formatter).
