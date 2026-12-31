# 0053. Two typefaces, and raised surfaces inside panes

- Status: Accepted
- Date: 2026-12-31
- Amends: [0041](0041-cube-grid-and-graphitefox.md) ("One typeface"; wells on `chrome`)

## Context

Daily use of the cube grid showed two problems.

- **One monospace face cuts names short.** A name takes a whole cube per
  character, so category names and notes end in "…" beside empty room. The
  face also has no Thai, and the version we bundled had no baht sign, so a
  system font drew it wider than its cell and the last digit was cut.
- **One black does five jobs.** `chrome` is the gap between panes, the
  background of text fields, and also of details, suggestions and calendar
  days. A block of facts looks like a hole in its pane, and a suggestion looks
  like a field.

## Decision

- **Numbers and labels are set in JetBrains Mono.** One character is still
  exactly one cube wide, so the grid does not change.
- **Names, notes and hints are set in IBM Plex Sans Thai,** which covers Latin
  and Thai. Amounts, dates and times never are.
- **A character that a face lacks comes from a bundled face,** never from the
  system, when the interface itself uses it. The currency signs `฿ ₪ ₱ ₴ ₹`
  come from two small subsets of Geist Mono.
- **All bundled faces share one set of vertical metrics,** set in CSS, so rows
  stay whole cubes and baselines line up. The font files are not modified.
- **All faces are under the SIL Open Font License 1.1** and ship in the plugin
  with their licence texts. Nothing is downloaded (ADR 0011).
- **A new surface, `raised`, lies halfway between a pane and a control.**
  Details, title bars of sheets, the log panel's bars and calendar days use
  it. It is computed from `canvas` and `card`, so the theme file format does
  not change and every theme has it.
- **`chrome` means a gap or a place to type,** and nothing else.

## Consequences

- Names are cut less often. Their letters no longer line up from row to row;
  amounts still do.
- The plugin carries more font data than before.
- Notes in scripts neither face covers still use a system font.
- Contrast of text on `raised` is tested for every bundled theme.
- The text font setting (ADR 0029) keeps its hook, with a new default.
