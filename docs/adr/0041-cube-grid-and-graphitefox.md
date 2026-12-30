# 0041. Visual language v4: a cube grid, one log panel and the Graphitefox theme

- Status: Accepted
- Date: 2026-12-27
- Supersedes: [0026](0026-visual-language-v3.md) (visual language v3)
- Amends: [0027](0027-navigation-v3.md) ("Adding"), [0028](0028-ui-foundation-v2.md) (Geist for content text; exact chart marks), [0031](0031-interface-scale.md) (sizes come from the cube)

## Context

In daily use the terminal interface of ADR 0026 has two problems:

- **Surfaces are too alike.** Panes, bars, buttons and nested panes differ by a 1 px seam and almost no contrast (canvas against chrome measures 1.07:1 in the default dark theme).
- **Logging is a form.** "+ new" lists seven kinds of entry, each opening its own form of equal boxes, and the amount looks like every other field.

A clickable prototype went through three rounds before this decision.

## Decision

- **The cube is the unit.** One cube is 8 px (0.5 rem) and one character wide. A line of text is three cubes tall. Sizes and gaps are whole or half cubes. The user can choose 7, 8 or 9 px.
- **The grid gives way to people.** Touch rows are five cubes tall on a phone, inputs are at least 16 px there, and labels stay type rather than pixels.
- **Panes are separated by gaps, not lines.** Half a cube of `chrome` shows between panes. Edges are square and fills are flat and opaque, as before. Controls sit on `card`, wells on `chrome`, and hover on `card-raised`.
- **Figures and data are cubes.** The day's amount, the entry amount and the logo use a 3 × 5 pixel face. Bars, gauges and columns fill whole cubes, with the exact value written beside them or in their label.
- **One typeface.** Everything is Geist Mono by default, including names and notes. The planned text font setting (ADR 0029) still lets a user choose another face for content text.
- **The frame stays.** Summary bar, title strip, tiles, command line, status line, `1`–`5` and the locked phone rows are unchanged.
- **One log panel replaces "+ new".**
  - It rises out of the command line at every width and holds spent, got and moved.
  - The amount comes first and is the largest thing on screen. It has no box.
  - The account starts at the usual one for that payee, else the one last used.
  - Splitting with people or categories and repeating are switches inside it, not separate forms.
  - The summary bar shows what the entry would leave before it is saved.
- **The scrollbar is a see-through column of cubes.**
  - It lies over the right edge, takes no width, moves in whole cubes and has square edges. It is drawn only when there is more to see.
  - It is the one translucent element. Its opacity is the least that stands out 3:1 from a pane, and it is stronger under the pointer and while dragged.
  - On touch it shows only while the pane moves, and it never takes a tap.
- **Less-used actions move to the command palette** (`:`, or the `›` button on a phone).
- **Graphitefox is the default theme,** light and dark.
  - It ships as its own family of theme files (ADR 0016). The file format does not change.
  - Its colours are derived from the Emberfox palette, tuned by hand and then locked. Each token records where it comes from, and a golden test pins the result.
  - One role is added, `primary-hover`, which defaults to `primary`, so existing theme files stay valid.

## Consequences

- Anyone who never chose a theme moves to Graphitefox. The other themes stay in the picker.
- Every screen is restyled again. Routes, the in-process API, stored data and the grammar do not change.
- Whole cubes round a bar to the nearest cube, so bars show shape and the text carries precision. This replaces "bars are drawn to their exact width".
- Monospace names are wider than proportional ones, so long names are cut sooner.
- docs/ui.md and `.agent/rules/ui.md` change with the work: tiles have gaps, and the seam rules go.
- Work lands in this order: theme, frame, log panel, then one screen at a time.
