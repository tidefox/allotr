# Allotr — UI reference

The plugin UI's design system, components, patterns and screens. "The server"
below means the in-process API. Decisions:
[ADR 0041](adr/0041-cube-grid-and-graphitefox.md) (visual language),
[0027](adr/0027-navigation-v3.md) (navigation),
[0028](adr/0028-ui-foundation-v2.md) (foundation),
[0029](adr/0029-ui-customisation.md) (customisation, later),
[0016](adr/0016-palette-themes.md) (themes).

The core promise shapes the whole layout: **left today** is the first thing
on every screen, and savings never count toward it.

## 1. Principles

1. **Terminal, not toy.** Flat, square, opaque. Everything is monospace, on
   the user's terminal palette, on a grid of cubes (§2.3).
2. **Panes and gaps.** Half a cube of `chrome` shows between panes; there are
   no lines around them. Panes stretch to fill the frame, so a gap is never a
   hole in the page.
3. **First things first.** The summary bar (left today · on-budget total ·
   pools) is on every screen; a phone shows its pools on the Dashboard only.
4. **One line per row.** Truncate with "…" and hide columns at narrow widths.
   Never wrap a row.
5. **Mouse-first, touch-friendly, keyboard-complete.** Every action has a
   pointer target, a touch path (long press for moving things) and a key.
6. **Menus, not pickers.** Every choice opens an in-app menu. Native
   `<select>`, date and colour pickers are never used.
7. **Draw the data in cubes.** Real axes, bars in whole cubes, monotone
   curves, and labels in HTML. A cube shows the shape; the exact value is
   always written beside the mark or in its accessible name.
8. **The server owns money.** The web app formats amounts, but every sum,
   balance, projection and series comes from the API (architecture §4).
   Two narrow exceptions (ADR 0030): a bar, column or share may be sized
   from a ratio of same-currency server figures, and a form may sum or
   split the amounts the user typed as an input aid. Neither result is
   ever shown as money or sent to the server as fact.
9. **Colour is never the only signal.** An amount carries its sign, and a
   transfer a ↔. Status carries text.

## 2. Tokens

### 2.1 Colour (theme roles, ADR 0016)

The interface uses only theme roles. The theme file format does not change
when a role is added: a file that does not set it still reads.

| Use                                                                                                 | Role                                                                                     |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Pane background | `canvas` |
| Gaps between panes, wells inside one (fields), the title bar of a sheet | `chrome` |
| Controls: buttons, menu buttons, chips, toggles; the reply line | `card` |
| Hover, and the unlit cubes of a gauge | `card-raised` |
| Selected row | `selection` |
| Unlit cubes and gridlines of a chart | `outline-variant` |
| Strong lines: axes, the edge of a popover, tree lines | `outline` |
| Primary text                                                                                        | `text`                                                                                   |
| Secondary text, labels, axis labels, units                                                          | `text-muted`                                                                             |
| Accent: selected tab, links, bare button labels, focus ring, primary action, the active pane's edge                    | `primary` (+ `on-primary` for text on it), `ring`                                        |
| The accent fill under the pointer                                                                   | `primary-hover` (+ `on-primary` for text on it)                                          |
| Money in / out / transfer                                                                           | `positive` / `negative` / `text` (text); `success` / `danger` / `info` (fills and marks) |
| Warnings, bills set aside (borders, marks and fills, never text); a budget bar at 90 % used or more | `warning`                                                                                |
| Left-today edge, figure and bar | `positive`, or `negative` below zero |
| Category, pool and chart series colours                                                             | `series-1` … `series-8`                                                                  |
| Calendar heat                                                                                       | `negative` mixed into `canvas` at 0–55 % (an opaque mix, never transparency)             |

Text may use only roles fitted for text (4.5:1): `text`, `text-muted`,
`primary`, `positive`, `negative` and the `on-*` roles. `info`, `success`,
`warning`, `danger`, `outline` and the series roles are fitted for non-text
contrast (3:1), so they colour borders, marks, bars and fills, never text.

`text-muted` is fitted on the page surfaces only (`canvas`, `chrome`,
`card`, `card-raised`), so it keeps the palette's dim tone instead of being
pushed towards `text` by the tinted roles. Text on a container tint or an
accent fill uses `text` or the matching `on-*` role, never `text-muted`.

`primary-hover` is optional: a theme that does not set it hovers in its own
`primary`. One that does has the colour fitted to `on-primary` (4.5:1), so
the text on an accent stays readable and no other role moves.

The default themes, Graphitefox Light and Dark (ADR 0041), set their own
roles in the family file: an ember `primary` and `ring` with a brighter
(dark) or deeper (light) ember for `primary-hover`, a green `hero-ok`, yellow
`warning` and `reserved`, and red `danger` and `negative`. Catppuccin also
sets its own roles; most other families keep the default role map.

Do not use translucency (`opacity` or alpha) for surfaces. Use opacity only
on an item while it is being dragged. The one translucent element is the
scrollbar (§3). The dim behind a sheet only looks like it: it is a
`backdrop-filter: brightness()` on the sheet's overlay (0.5 on dark themes,
0.65 on light ones), a filter on what is behind and not a surface with an
alpha, so no surface or text colour changes.

### 2.2 Type

Everything is Geist Mono, names and notes too. There are three sizes, and
hierarchy comes from the grey (`text`, `text-muted`) and the weight before the
size.

| Class         | Size / line (cubes) | Used for                                              |
| ------------- | ------------------- | ----------------------------------------------------- |
| `text-base`   | 1 ÷ 0.6 / 3         | Everything: a character is exactly one cube wide      |
| `text-big`    | 2.5 / 3             | Key figures, stats, the figure of a pane              |
| `text-figure` | 3 / 5               | Summary bar figures                                   |
| pixel face    | 5 tall              | Left today, the amount being entered, an entry's amount, the logo |

The pixel face draws digits, signs and separators 3 cubes wide and 5 tall
(`PixelAmount`). A currency sign and any other glyph it lacks stay type, an
amount that does not fit becomes type, and assistive technology always gets
the text.

Content text (names, notes, hints) carries `font-ui` or its alias
`font-sans`. Both are the interface face today; they are the hook for the text
font setting (ADR 0029).

Interface labels are lower case, as a terminal shows them: navigation,
sub-tabs, tile titles and subtitles, summary and status labels ("left
today", "this cycle", "cover order"). Menu items, sentences, names and
codes keep their usual case.

### 2.3 Scale and sizes

One **cube** is `--u`, 0.5 rem (8 px at the usual root size, ADR 0031), and
every size follows from it. Tailwind's spacing unit is half a cube, so `h-6`
is a line of text, `p-2` a cube and `gap-1` the gap between panes. Sizes that
differ by frame have names:

| Token (utility)                              | Cubes (≥ 600) | Phone (< 600)            |
| -------------------------------------------- | ------------- | ------------------------ |
| Row (`h-row`)                                | 3             | 5                        |
| Button, chip, toggle (`h-hit`)               | 3             | 5, or 4 in a row or title |
| Field (`h-field`)                            | 4             | 5                        |
| Tile title line (`h-bar`)                    | 4             | 4                        |
| Title strip, sidebar row (`h-strip`)         | 4             | 5                        |
| Command line (`h-cmd`)                       | 5             | 5                        |
| Status line (`h-status`)                     | 3             | —                        |
| Tab bar (`h-tab`)                            | —             | 6                        |
| Summary bar (`h-topbar`)                     | 11            | 11, then 4 per pool row  |
| Side padding of a pane (`px-pad`)            | 2             | 1.5                      |
| Gap between panes (`gap-1`)                  | 0.5           | 0.5                      |
| Bar, gauge                                   | 1             | 1                        |
| Icon (`size-4`)                              | 2             | 2                        |

A sheet takes the sizes of the app's frame, not of its own width. Typed
fields are at least 16 px on touch, so iOS does not zoom.

The rendered minimum interactive size must stay ≥ 24 × 24 CSS px (WCAG 2.2
target size), which is one line of text.

### 2.4 Breakpoints (container queries on the app frame)

| Width   | Navigation      | Notes                                                              |
| ------- | --------------- | ------------------------------------------------------------------ |
| < 600   | bottom tab bar  | top bar on two rows; extra columns hidden; menus are bottom sheets |
| 600–999 | rail, 7 cubes | icons only; status line on; menus are popovers |
| ≥ 1000 | sidebar, 27 cubes | list + detail split; top bar shows payday; the sidebar shows the accounts |

#### Phone structure (locked)

The phone's structure is settled. Change it only when the maintainer accepts a
new structure, and then together with this section and the harness check that
holds it (`harness/phone.mjs`).

1. **Rows, top to bottom:** summary bar · title strip · content · command line ·
   tab bar. Only the content scrolls, and only up and down.
2. **Nothing scrolls or is swiped sideways,** on any screen or sheet. On
   Obsidian mobile that gesture opens the left or right sidebar, and the app
   does not take it over. Content that does not fit wraps, drops a column or
   ends in "…".
3. **Summary bar:** left today and the on-budget total on every screen; the
   pools row on the Dashboard only.
4. **Title strip:** all of a screen's sub-tabs in view at once, down to 360 px.
   A screen has at most five on a phone; a sixth folds into the tab that links
   to it, as `cover order` does into `budgets`.
5. **Tab bar:** dash · accts · txns · budget · reports. Settings is the gear.
6. **Dashboard:** needs attention · today's entries · budgets · this cycle, then
   the rest in the desktop order.
7. **Sheets** stay on the screen, at most 84 % of the height, with the title
   and close button fixed and the body scrolling.

Tile grids: 1 column below 720, 2 from 720, 3 from 1100. With the "auto"
column setting, 4 from 1500.

## 3. Shell

```
┌ sidebar ┬ summary bar: left today │ on-budget total │ pools ⊞ │ payday ┐
│ logo    │ (height = logo block)                                         │
├─────────┼ title strip: icon name │ sub-tabs │ … actions │ ⚙ (phone)      │
│ nav row │ (nav rows = title strip height)                               │
│ nav row │ content: tiles                                                │
│ …       │                                                               │
├─────────┼ command line: › input … hints │ [account ▾] │ [+ new] (filled) │
│ settings│ (settings row = command line height, same top edge)           │
└ status line: MODE │ cycle │ payday │ currency │ key hints │ ● synced ───┘
```

The pieces share one grid with half a cube between them, so the edges line up
by construction. In the sidebar the accounts fill the room between the
navigation and settings.

- **Summary bar.** Panes in order: left today (fixed first) · on-budget total ·
  pools · payday (≥ 1000). Each links to its screen.
  - A pane is a label line, a figure five cubes tall and a bar.
  - **Left today:** the figure in pixels, `positive` with a `positive` edge
    (`negative` below zero), and a bar of what is left of the allowance.
    Beside the label: `of $55.20`, `· spent $18.40` and the change from
    yesterday.
  - **On-budget total:** the bar shows what is left of the cycle's on-budget
    start. The pane's `title` has the start, the bills set aside and the free
    money.
  - **Figures are never cut.** A figure steps down a size when it does not
    fit. A part beside a label is dropped whole, the last one first.
  - **Pools:** the pool's own icon (else one for its kind) in its colour (the
    stored one, else the series at its place among the open pools), name, a
    `positive` cube if it counts toward the daily number, and balance, muted
    when it does not count. The name gives way, never the amount. From 600 px
    they share one pane, up to three rows high, with `+2 more` when not all
    fit. Below 600 px they show on the Dashboard only, two to a row (one when
    its amount is long).
  - **Payday** (≥ 1000): days left (`14d`), the date and a bar of the days
    left; `payday overdue` when it has passed. Days are counted from dates.
- **Title strip.**
  - The screen's icon (in `primary`) and name, then its sub-tabs (selected =
    filled `primary`), the screen's own controls (search, period, filter with
    a count badge) or, on the dashboard, a context line:
    `fri oct 09 · week 41 · payday fri oct 23` (no week on a phone). Each is a
    pane of its own. The layout button comes with the dashboard layout editor
    (ADR 0029, later).
  - On phones the label is hidden and a gear opens Settings.
  - **Nothing in the shell scrolls sideways.** On Obsidian mobile that swipe
    opens the left or right sidebar, so the sub-tabs always fit: on a phone
    they share the strip's width and the screen icon beside them goes, and a
    label that still has no room ends in "…". A phone has no `cover order`
    tab: `order` in Budgets opens it, and Budgets stays selected.
- **Command line.**
  - `›` prompt and an input for the grammar ([grammar.md](grammar.md)).
  - Key hints (≥ 600): `/ focus · ⏎ log`.
  - An account menu: a pane with a wallet icon, the account's name (hidden on
    phones) and ▴, named "Account to log into".
  - A filled **+ new** menu: expense, income, transfer, split with people,
    payday, bill, IOU. Expense, income and transfer open a form in a bottom
    sheet over the quick entry draft; the "into" account and "transfer from
    here" preset its account. An expense can still be spread over categories
    with its `split across categories` lines. **Split with people** records
    a new expense shared with people: the amount is the whole bill, each
    person owes an even share until typed, and the server keeps the rest as
    the user's own share (one IOU request). Payday and IOU open the Budget
    screen's sheets. **Bill** opens a create-bill sheet (name, paying account,
    amount, due day of the month from a menu, optional category); the Bills
    tab has the same `+ bill`.
  - **Reply line:** right above the command line, over the content. After
    logging it shows the amount, category, account, "left today" and **undo**
    for 5 s; a typed line that cannot be read gets its answer there for 8 s.
- **Navigation.** Phone: a bar fixed to the bottom, five equal buttons, icon
  and short label (dash, accts, txns, budget, reports). Rail: icons only.
  Each link is named in full for assistive technology. Sidebar: the logo in
  pixels, then rows with icon, full label and key number; settings at the
  foot. Selected = filled `primary`.
- **Accounts in the sidebar** (≥ 1000): the accounts that count today and the
  savings, each group under its total, and the net worth at the foot. Every
  figure is the server's. An account opens its detail; long names end in "…".
- **Status line** (≥ 600): mode block (filled, the current screen:
  `DASH`, `BUDGET`…), `cycle 15/28`, the payday where the summary bar has no
  room for it, currency code, key hints, and on the right the sync state with
  the time of the last refresh (`synced 12:31`).
- **Scrollbar.** The native bar is hidden. A see-through column of `text`
  cubes, one cube wide, lies over the right edge and takes no width. It is
  drawn only when there is more to see.
  - It moves in whole cubes and is at least three long. It can be dragged, and
    a click on the track scrolls a page. The pane itself stays focusable, so
    the keys scroll it.
  - Its opacity is the least that stands out 3:1 from a pane: 36 % at rest,
    52 % under the pointer and 68 % while dragged on dark themes; 46, 62 and
    78 % on light ones. Forced colours draw it solid.
  - On touch it shows only while the pane moves and never takes a tap.
  - A scrolling pane inside a page that scrolls too keeps its bar one cube in,
    beside the page's.

## 4. Components

| Component                | Spec                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tile** (`pane`) | `canvas`. A title line four cubes tall with the title (semibold) and a muted subtitle on one truncated line, and actions on the right, where a button is `bare`. The body is padded to line up with the title; a list whose rows run to the edges takes `px-0`. The screen's active pane (`primary`) has a half-cube `primary` edge down its left. A tile spans 1 or 2 columns, `w3` (3 columns from 1500 px, the full width below) or the full width, and 1 or 2 rows (`h2`, from two columns). |
| **Grid / Stack / Split** | Half a cube between their children. Grid: fixed column counts as in §2.4, `dense` flow, tiles stretch per row, the last row fills to the bottom. Stack: vertical, the last child grows. Split: list and detail 1.7 : 1 (≥ 1000), the list alone below; `even` shares the width 1.6 : 1 from 1000 and stacks both below. `fill` (Accounts, Transactions, IOUs) makes the pair fill the content height from 1000 px, and a tile with `scroll` keeps its title line fixed while its body scrolls under a scrollbar (a focusable, named region); below 1000 px both are inert and the page scrolls. |
| **Toolbar** | A pane of controls over a screen's panes: the period, layers or filter chips. Wraps on a phone. |
| **Row** | One line, `h-row` tall, no lines between rows; groups are split by a 2 px `chrome` line. Hover and selection (`selection`) span the full tile width. Hierarchy: names in `text`; secondary cells (time, category, account, reconcile status) in `text-muted`. Columns come from a per-row template with tablet and phone variants; hidden columns are removed, not wrapped. An amount's column is an `amountTrack`: it lines up down the list and grows for a long amount, which is never cut. |
| **Tree row** | A lead column three cubes wide: a fold handle (▾ / ▸, keyboard expandable) on parents, or `├` / `└` in `outline` on children. Parents are bold and show the server's `parents` totals (never summed in the browser). React Aria `Tree`. |
| **Amount** | `−$14.00` in `negative`, `+$2,140.00` in `positive`, `↔ $150.00` in `text`. Always one formatter (§5.1). |
| **Pixel amount** | The largest figure of a pane, five cubes tall, in the pixel face (§2.2). `Figure` is the same line in type. |
| **Button** | `plain` on `card` (`pay`, `edit`); `primary` filled, one per form or strip; `danger` with a `negative` label; `bare` a `primary` label on the pane, for title lines and links (`all`, `history`). An icon goes before the label, a muted `[e]` key hint after it. `ButtonLink` is the same for a link. |
| **Menu button** | On `card`: muted label, value, ▾; with no value the label shows alone (`sort ▾`). Short of room, the label gives way before the value. Opens a menu. The strip variant is a full-height pane (icon, value or label, an arrow to where the menu opens unless left out, an optional filled count); the icon variant is `⋮` alone, named by its label; the row variant is a whole settings row. |
| **Field** | A `chrome` well with a 2 px line at its foot: `ring` when focused, `negative` when wrong. The label is above it, the error in words below. |
| **Toggle group** | Segments on `card`, side by side. The pressed one is filled `primary`. Wraps on a phone. |
| **Tag** | A word in the colour of what it means: `9d late` in `negative`, `✓ paid` in `positive`, `3d` muted. `warning` is fitted for marks, not text, so it colours a cube before a `text` label. |
| **Chip** | A filter chip on `card`: a muted kind, the value and a remove (×) button. Lives in the toolbar above a list. |
| **Menu** | React Aria `Menu` inside a `Popover` (≥ 600; `canvas` with an `outline` edge, since it lies over other panes) or a bottom sheet (< 600) with a title and a close button. Sections with muted headers, radio and checkbox items with a ✓, nested groups with fold handles, key hints on the right. Items are one row tall. Arrow keys move, → / ← fold, Esc closes. A long menu scrolls under the scrollbar. A menu re-anchors to the same control after a re-render. |
| **Sheet**                | A bottom sheet up to 84 % of the height and 68 cubes wide: a title bar on `chrome` that stays, and a `canvas` body that scrolls. Used for menus and for details below 1000 px. The page behind is dimmed (§2.1). The panel slides and the dim fades on the same ease-in-out curve and duration (`--ease-sheet` `cubic-bezier(0.65, 0, 0.35, 1)`, `--dur-sheet` 300 ms), on the way in and on the way out. Clicking the dimmed area closes it. A sheet that its screen drops while it is open (most are mounted only while open) leaves an inert copy of itself that plays the same exit, so every sheet slides out.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Bar** | One row of whole cubes: lit cubes in `text`, the rest `card-raised`; any value above zero lights at least one. A 2 px `primary` tick at even pace (days elapsed ÷ period length) reaches half a cube past the bar. A state colour only when it means something: `positive` for money left, `warning` at 90 % used or more, `negative` over budget. |
| **Share bar** | Parts of a whole, every cube filled, up to three rows tall and filled down each column. Every part that is not zero has at least one cube. Used for pools, categories and IOUs. |
| **Allocation**           | Stacked bar of the cycle's on-budget money: bills paid · to savings · spent · other · bills set aside · free to spend. "Other" is what the other parts do not explain (money lent, conversions) and may be negative; like any negative part it has an empty share. A share bar three rows tall, then a line per part: a cube in its colour, label, amount (free money in `positive`) and share; the last line reads "on-budget left $X of $Y". Fills: bills paid `outline`, savings and spent series colours, set aside `reserved`, free `success`. Hovering a bar segment or a line keeps that part at full colour and steps the other cubes back toward `canvas` (an opaque mix).                                                                                                                                                                                                                                                  |
| **Stats** | Up to four figures, each in its own pane (2 × 2 on a phone): a muted label, the figure (a size smaller when it would be cut), a muted sub-line and an optional bar. Only a figure that means something takes a colour. A stat can be hidden on a phone or given a full row there, so the list is not pushed down. |
| **Key figures** | One line of up to 4 label-over-figure pairs, each as wide as its content (4 cubes apart) and truncated with "…". |
| **Formula line**         | The daily number as a sum: `on-budget $1,240.00 − bills $412.00 = free $828.00 ÷ 15 days = $55.20/day`. On a phone one row: the working ends in "…" and the daily number after it is never cut.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Chart**                | A y-axis label column, then a plot with 1 px gridlines, then x labels. SVG marks in a 0–100 viewBox with `preserveAspectRatio="none"` and `vector-effect: non-scaling-stroke`. Lines use monotone cubic interpolation. An area fill mixes the series colour into `canvas` at 16 % (opaque). The end point is a square marker with an HTML value label. An optional dashed reference line (even pace), which can end in a marker and label like a series, and a dotted `outline` "today" line. End labels sit right of a point in the left 70 % and above-left further right; an end label that another line carries on from sits above the point instead (above-left when there is room, else above-right). A series can carry a `band`, a range filled at 10 % behind its line, with highs past the top held at the edge so the range never rescales the axis. A legend line below names the marks (solid, dashed, tick, band). A chart takes a design height (×0.75 on phone, ×1.75 at ≥ 1000 and ×2 at ≥ 1400 px) and can grow to fill its tile. Hover (or touch) snaps to the nearest real data point, never a value read off the smoothed curve, and shows a marker, a crosshair and the series' own `hoverLabels` text (for example `Oct 12 · $34.00/day`); a series without labels has no hover. A series can be `dashed` for a projection. |
| **Columns**              | Bar columns with value labels above, x labels below, and a 1 px baseline.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Sparkline**            | 20–28 px tall, monotone line, no axes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Timeline**             | A band 14 cubes tall: a cycle-day axis with weekly ticks and the dates along the bottom. Events (a cube and a label such as `Rent $950`) alternate above and below on two levels: bills (`warning`, paid ones muted), payday (`positive`). A 2 px `text` "today" marker and a 3 px elapsed fill (`primary`). Labels are hidden on phone.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Calendar**             | A 7-column month grid. Day cells show the day number, marks (b bill, i IOU, $ payday) and the spent amount over a heat fill. Each sits on a small opaque `canvas` chip so the text keeps its contrast at any heat. Blank `canvas` cells pad the first and last weeks. Today is outlined in `primary` and the picked day in `text`. Every day has a text label and there is a table view.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Summary line**         | `14 entries · spent $1,201.60 · income $2,140.00 · net +$938.40`. The figures come from the server.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Reply line** | On `card`, above the command line (§3). After logging (`ResultLine`): ✓, category icon, amount, account, "left today", **undo**. |
| **Skeleton**             | Content-shaped skeleton tiles while loading, never page spinners (kept from 0022).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Category icon**        | A Remix glyph (§7) in the category's series colour, two cubes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## 5. Patterns

- **Primary action** sits in the tile title bar (`+ budget`) or the command
  line (**+ new**). Rare actions go in a `⋮` menu. Actions on one item go in
  the detail pane or sheet, with icons.
- **Truncation.** Names, labels and subtitles end in "…". Amounts never
  truncate. Columns drop instead, in this order: account, then category,
  then time. A status tag (`25d late`) outranks the account and the category,
  and on a phone the category follows the payee as a muted suffix.
- **List + detail.** Selecting a row updates the detail pane (≥ 1000) or opens
  a sheet (< 1000). The selection is in the URL (`?entry=`, `?account=`).
  - From 1000 px the first row is selected when nothing is: the first
    account (not a pool header), the first entry of the first day, the first
    person. The URL is replaced, so Back does not stop on the unselected
    address. Below 1000 px nothing is selected for you, because a selection
    opens a sheet.
  - It happens once per list: the screen opening, or a new sub-tab, period,
    sort or filter that leaves nothing selected. A selection that is cleared
    afterwards stays cleared (there is no Esc to clear one; a deleted entry
    leaves the "pick" placeholder), and a selection already in the URL, or
    kept across a filter change, is never replaced.
  - From 1000 px the screen fills the content height and the page does not
    scroll. What sits above the pair (the account stats, the chip bar) stays
    put. The list's title bar stays and only its body scrolls (day headers
    stay sticky in it); the detail pane stays and, if it is taller than the
    pane, only its body scrolls.
  - A selection change (the first row, the keyboard, a link from another
    screen) scrolls the open row into view in the list, nearest edge.
- **Order.** What comes first is what the user acts on or holds most.
  - Sections and tiles: the daily number first, then what needs attention,
    today's entries, budgets and the week ahead; the cycle's allocation and
    the slower figures after. On a phone the Budget screen puts the budgets
    before the allocation.
  - Rows: an order the user set (category `position`, the cover order, drag
    and drop) is kept. An order that is only the creation order is
    re-sorted by significance: accounts in a pool by balance, the largest
    first (credit by what is owed, the most first; balances in different
    currencies stay in their own runs); budgets as daily, then set-aside,
    then the Buffer, each in the user's category order; needs attention by
    urgency; IOUs by how late or how soon due. Pools, goals, bills and
    Reports lists keep the server's order.
  - Columns: the figure to act on comes last and heaviest. A budget row
    shows `left` on every width and `spent` before it from 600 px; a phone
    transaction row is icon, payee with a muted category, amount.
- **Filters.** A filter menu with type (radio), category tree (checkbox, where
  a parent sets all its children) and accounts (checkbox). Active filters
  show as chips and in the button's count badge. Period, group by and sort
  are separate menus. A payee filter (`?payee=`, the key the payee report
  ranks by) is set by the Reports › Summary payee rows and shows as a chip.
- **Moving items.** No visible handles. Drag the item itself (a row, a tab,
  a tile's title bar) with a mouse. On touch, long-press for 400 ms (with a
  short vibration where supported), then drag. Arrow buttons or "move
  earlier / later" menu items do the same without dragging. Use React Aria
  drag-and-drop for keyboard and screen readers.
- **Empty states** say what will appear and how to add the first one, in a
  blank tile.
- **Focus** is a 2 px `ring` inset outline on every interactive element.
- **Motion** (ADR 0028): instant tab switches. Press and toggle feedback and
  menu entry on `snappy`. Sheets slide and dim on `--ease-sheet` /
  `--dur-sheet`, in and out. Reduced motion turns these into short
  crossfades or nothing (`--dur-sheet` becomes 0).
- **Keyboard map.** `1`–`5` destinations (in tab order), `[` `]` sub-tabs,
  `/` command line, `,` Settings, `f` filter (Transactions), `Esc` closes.
  Menus use arrow keys, Enter, → / ←.

### 5.1 Money and currency display

All amounts go through one formatter. It takes the amount's own currency and
the display setting: symbol (default, `$12.50`, `€18.00`), ISO code
(`USD 12.50`), or symbol with the code for other currencies. Axis labels use a
short form (`$1.5k`). The formatter only formats. It never adds, converts or
rounds amounts for display totals.

## 6. Screens

Data sources are `/v1` paths. Items marked **(API +)** need an additive API
change (§8).

### Dashboard `/`

Default tiles, in order: this cycle (2 × 2) · needs attention · today's
entries · budgets · next 7 days · cycle allocation (`w3`) · pools ·
emergency fund · net worth (2 wide). On a phone this cycle comes after the
budgets, its chart is lower and the formula line is one row that never
cuts the daily number. While a user is held to two-factor
enrolment no tile mounts: the screen shows a note and a link to the account
settings, so no ledger read is made that the server would refuse.

| Tile                    | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Data                                                                                                                                                                                                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| this cycle (2 × 2)      | Key figures (spent day-to-day, which leaves bills out; even pace; `under pace` / `over pace` with the server's `paceDiff` as an unsigned amount (`on pace` at zero); days over of days so far), a spent-vs-even-pace chart (nice y ticks, weekly x ticks with today, a dotted today line, end labels on both lines, a dotted forecast line from today using the server's `forecast` with its 80% range from `forecastLow`/`forecastHigh` as a band behind it, the hover giving both) with its legend line, and the formula line built from server figures only: on-budget − bills (− owed) = free (− set aside) ÷ days = daily, then `cover used $X budget ← source` for each of the first two (budget, source) pairs the server lists (`+N more cover` for the rest); `[history]` opens Reports › cycles | `/v1/today` (`paceDiff`), `/v1/cycles/{openedOn}/days`, `/v1/budgets` (`coverUsed`)                                                                                                                                                                                               |
| needs attention         | Tag (`today` / `Nd late` for a due bill, `payday`, `rate`, `review`, `iou`), text, `[action]` (the weekly review's `[open]` opens its sheet), `[⋮]`; `[mark all read]` in the title bar while a reminder is unread. Items run most urgent first: bills by days late (the latest first), bills due today, payday, missing rates, then reminders. With no items the tile is not rendered. A fold toggle (the tree row's chevron, `aria-expanded`) at the right of the title bar keeps only the bar: the count, then the most urgent item's tag and text, truncated. Folded by default under 600 px and open from 600 px; a choice made with the toggle is remembered on this device (`allotr.attention`)                             | `/v1/today` attention items, `/v1/reminders`                                                                                                                                                                                                                                      |
| today's entries         | Time, category icon, payee then `·` and its category in a smaller muted type (an entry with neither is named by its kind), amount; an IOU lent or repaid is a transfer with one own side, so it shows its direction and amount like any entry; the title bar shows the count and `spentToday`                                                                                                                                                                                                                                                                                                                                                                                                                       | `/v1/transactions?on=today`, `/v1/today`                                                                                                                                                                                                                                          |
| cycle allocation (`w3`) | Allocation component; `other` shows only when it is not zero. The title bar shows `paycheck $X + carried $Y`; `[plan next payday]` opens the payday plan sheet                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `/v1/today` `allocation` (`paycheck` and `carried`, which add up to `start`; six parts: paid bills, savings, spent, set aside, free, other; each part's `shareBp`, its share of `start` in basis points, is what the legend prints; bar widths are a ratio of two server figures) |
| budgets                 | A compact, borderless category tree: fold handle or tree line, icon, name (`set aside` muted on set-aside budgets), a bar with the period's even-pace tick (none on set-aside budgets), spent (muted; from 600 px), left (semibold, and the only figure on a phone; a budget past what it had shows its `overflow` with a minus sign); parent rows are bold throughout; a budget bar at 90 % used or more fills `warning`; a pace legend line; `[all]`                                                                                                                                                                                                                                                      | `/v1/budgets` (`parents`: totals per parent category; `period` for the pace tick)                                                                                                                                                                                                 |
| next 7 days             | Every day from today, `sat 10` style; days with nothing show `·`; bill, IOU and payday rows with an icon and amount; `[calendar]` opens Reports › calendar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `/v1/reports/calendar`                                                                                                                                                                                                                                                            |
| pools                   | Pool rows (the pool's icon, else its kind's, in its colour; name, a `daily` checkbox, balance; bold when the pool counts), then a share bar; the title bar shows on-budget; `[manage]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `/v1/pools` (`shareBp` per pool), `/v1/today` `onBudget`                                                                                                                                                                                                                          |
| emergency fund          | Figure, `of target · share`, bar, then covers, this cycle and at this rate (`full in N cycles`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `/v1/insights/emergency-fund` (`addedThisCycle`, `cyclesToTarget`)                                                                                                                                                                                                                |
| net worth (2 wide)      | Figure and change on one line, area chart over the open cycle (the API's shortest window is a week, so a younger cycle shows that week and says so)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `/v1/insights/net-worth` (`change`)                                                                                                                                                                                                                                               |

### Accounts `/accounts[/on-budget|/off-budget|/credit]`

- Stats (on a phone only net worth and credit owed share the first row;
  savings is hidden, and reconcile shows on a row of its own only when an
  account needs a look), each with an icon and a lower-case label: net worth (primary; the
  server's `change` over the open cycle below it, as on the dashboard) ·
  savings & invest (the off-budget total; the number of savings accounts) ·
  credit owed (`totals.creditOwed` on `/v1/accounts`, signed and in
  `negative` while money is owed; the number of credit accounts) · reconcile
  (how many accounts the server flags `reconcileDue`, never reconciled or not
  for 30 days, with a small muted `need a look`; the first one's name and
  since when). Nothing is summed in the browser. When a credit account has a limit,
  the credit stat's sub-line adds `limit $X` (the server's
  `totals.creditLimit`) and a "left of" bar of `totals.creditAvailable` ÷
  `totals.creditLimit` (the cards with a limit only). A minimum payment is
  stored per account (`minPayment`, shown in the account detail), but the
  design's `min $X due oct 22` in this stat needs a server total over the
  cards and their earliest due date, which the API does not send yet, so the
  stat omits it.
- A list tile (`accounts`, subtitle `N accounts in M pools` over the whole
  ledger) with 46 px tree rows: pools → accounts, each pool folding. Credit
  accounts are their own group below the pools and appear only under All
  and Credit; On budget and Off budget show the pools of that kind.
- A pool header row is semibold: fold handle, the pool's icon (its stored
  one, else its kind's) in its colour (stored, else by its place among the
  open pools, as in the top bar), the
  name with a muted `● daily`, `off-budget` or `owed`, a bar of the cycle
  money left on pools that count (from 600 px; the server's `cycle.left` ÷
  `cycle.start`), the pool's balance (the credit total for credit) and
  `[+]`, which opens the new-account sheet. The credit group's note reads
  `owed · limit $X` when a card has a limit, and its bar is the free share
  of that limit.
- The list tile's title bar has `[+ account]`, which opens a sheet with the
  name, currency, whether it counts toward today (on budget) or is savings
  (off budget) and an optional opening balance. The new account opens.
- Accounts in a pool run by balance, the largest first; credit accounts by
  what is owed, the most first.
- Each account row: kind icon (or the account's own icon; muted, or in the
  account's own colour when it has one), name, sparkline in the account's or
  pool's colour (`negative` below zero; the last 30 days, fetched when the row scrolls
  into view; from 600 px), `✓ oct 05` reconciled date, or a muted `unreconciled` tag when never (from 1000 px),
  balance (`negative` below zero), `[⋮]` (reconcile, transfer from here,
  rename, move to another pool, archive). The open account is
  `?account=ID`; it shows beside the list from 1000 px and in a sheet named
  after it below.
- Detail: the `account` tile (primary edge, the account's icon, the type as
  subtitle), or the same content bare in the sheet. The name with its icon
  in the account's or pool's colour and the balance (26 px), for a credit
  account with a limit a "left of" bar and `$X free of $Y` (the server's
  `creditAvailable` ÷ `creditLimit`), a 30-day balance chart
  growing to fill the pane (area in the pool's colour, axis from zero), a
  key-value list (pool and whether it counts toward daily, type and
  currency, the credit limit and the next due date for a credit account that
  has them, reconciled date and whether it needs a look), `recent` (newest
  5: date, category icon, payee, amount; `[all entries]` opens
  `/transactions?accounts=ID&period=all`), then `[✓ reconcile]`
  `[⇆ transfer]` `[✎ edit]` and `[⋮]` (move to another pool,
  archive). `[✎ edit]` (and `edit` in the row menu) opens one sheet: the name,
  the colour and icon pickers (Auto first) and, for a credit account, the
  limit, the payment due day and the minimum payment, and any account's
  subtype. They are shown only; a due day or minimum payment creates no
  bill, and the sheet says so. The new-account sheet offers a type, account or credit; a credit account also takes the limit and
  due day and minimum payment there, and any account takes a free-text
  subtype (it replaces the kind in the detail's type line). Receivable and
  payable accounts come only from IOUs.
- Data: `/v1/accounts`, `/v1/pools`, `/v1/accounts/{id}/history`,
  `/v1/transactions?account=`, `/v1/insights/net-worth`.

### Transactions `/transactions`

- The title strip holds search (borderless, full height; it matches the
  note, so the placeholder says "search notes"), a period strip button and a
  filter strip button (the word `filter` and a filled count when filters are
  on). Below 600 px they show only their icons.
- Chip bar for active filters, full width above the list and detail, on
  `chrome`: a filter icon, one chip per filter (a muted kind, `type`,
  `category` or `account`, then the value) and `[clear all]`.
- The `entries` tile: the period as its subtitle, `group day ▾` and `sort ▾`
  bordered menus in its title bar. A summary line (`totals`: count, spent,
  income in `positive`, net; values bold, one block per currency, no
  separators, wrapping on phones), then day headers (lower-case
  `fri oct 09` semibold in `text`, `· today` in `primary` on the user's
  today, the day total from `dayTotals` over exactly the filtered accounts
  in its tone (`negative` or `positive` by sign); sticky, a `line2` rule
  under each), or groups by category (`groups`, with each row's `groupKeys`
  saying which groups it is counted in, so a split shows under each of its
  categories), or none.
- Rows: time (from 600 px),
  category icon, payee (with a `bill` tag from `billId` / `billName`),
  muted `parent ›` category (from 600 px, 16ch below 1000 px and 18ch from
  there; on a phone it follows the payee as a muted `·` suffix), muted
  account (from 1000 px), amount, right-aligned. The selected
  row has the `card-raised` fill, a 3 px `primary` edge and a semibold payee.
- The sort menu sends `sort=date-desc|date-asc|amount-desc|amount-asc`; it is in
  the URL (`?sort=`, default left out). By amount the list is flat (no day
  headers or totals) and same-day reordering is off, as it is for `date-asc`.
  The filter menu takes several accounts and categories (comma-separated
  `accountId` and `categoryId`).
- Detail (`GET /v1/transactions/{id}`): an `entry` tile with the primary
  edge beside the list from 1000 px; below, a sheet titled with the payee
  that holds the same body. Icon and payee with the amount (20 px) on one
  line, then a key-value list (muted keys, values right-aligned): date
  (`fri oct 09 · 12:30`), category (icon and path), account, budget (name
  and what was left after this entry, one row per budget line, from
  `budget.lines[].leftAfter`; no bar, since the budget's amount and spent
  are not sent), cover (`budget.lines[].covers` and what was not covered,
  or `none`), source, history (`earlier version`, `edited since`,
  `deleted since`, `brought back as`, or `—`).
  Below: a withdrawal-links section (see **Withdrawal links** below), the
  versions with `[go back to this]` when there is history, the
  newest three other entries from the same payee (date, account, amount;
  any date; `first time` when none; a `[see all]` link opens
  `/transactions?payee=…&type=expense&period=all`), then a ruled action row:
  edit · split · split with people · cover · move up · move down · delete
  (restore on a deleted entry).
- Lists over 200 rows are virtualised.
- Moving within a day: when grouped by day, rows of a day with more than one
  entry can be dragged (long press on touch) to change their place; there is
  no visible handle. The drag key appears on focus, and the detail has
  `[move up]` and `[move down]`. The day that continues on an unloaded page
  is not movable. With a search or a payee, type, account or category filter
  on, moving is off (drag and the buttons, which say why): the list may hide
  entries of a day, so a visible neighbour is not the neighbour in time. The
  server refuses a move that would break the time order
  of timed entries. A move never changes a date.
- Split with people: an expense in a category has `[split with people]` in its
  detail. A sheet takes each person's name (with names used before as taps)
  and amount, filled as an even share until typed; the server keeps the rest
  as the user's share and replaces the entry (an undo plus the split).

- Withdrawal links ([ADR 0038](adr/0038-withdrawal-links.md)): an expense
  has a **Paid from savings** section and a savings withdrawal (a transfer
  the server names so) has **Paid for**; an entry with neither role and no
  links shows none. Each link is a row (date, the other entry's note and
  accounts, amount, `[open]`, `[remove]`); a link that does not count is
  muted with a `not counting` tag and the reason on a line below. `[remove]`
  asks first, inline. `[Paid from savings…]` / `[Paid for…]` opens a sheet
  listing the entries the server offers (`GET
/v1/transactions/{id}/withdrawal-links/candidates`: within 14 days, with
  room left), one to choose; the amount is prefilled with the server's
  `room` and may be lowered (an input aid; the server refuses what does not
  fit, and its code is shown as a message). With no candidates the section
  says so instead of showing the button. The list tags an entry with a link
  that counts (`from savings` on the expense, `for a purchase` on the
  withdrawal). After an edit or a revert, a link the server could not carry
  over is said at the top of the new entry until dismissed. Linking or
  removing refreshes entries, Today, accounts and budgets.

### Budget `/budget/…`

| Sub-tab     | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| budgets     | From 1000 px a scrolling list (2 of 3 parts) beside one budget; one column below, the budget in a sheet. List: budgets (the period's dates; `[+ budget]`): the category tree with fold handles, whole-cube bars with the even-pace tick, `spent of planned` muted from 600 px and what is left; `[+ sub]` on a parent; daily budgets, then a `set aside` line with its total over the set-aside ones and the Buffer; the server's totals in muted rows (left in all budgets, daily budgets left, spent outside any budget, free) and the pace legend · cycle allocation. Beside it: the open budget (what is left, its bar, spent, covers, what happens to the leftover, its latest entries with `[all entries]`, `[edit]`, `[⋮]`) · cover this period: one row per source that covered an entry (`/v1/budgets/covers`), then `next in line`, the first three in the cover order with what each has left; `[order]` |
| pools       | Two columns from 720 px; an odd last pool fills its row. One tile per pool (the primary edge when it counts; `[move]` and `[⋮]` › Edit, Add an account): the balance, for a pool with a cycle a bar with `X left of Y this cycle`, the `counts toward daily` checkbox (fixed on for the Budget pool) and its accounts (kind icon, name, sparkline, balance; a row opens the account) · "how the daily number works" (full width): the dashboard's formula line. `[+ pool]` sits in the title strip                                                                                                                                                                                                                                                                                                                                                                                                                  |
| bills       | This cycle (its dates; the timeline, full width; on a phone after `waiting`) · waiting (what is held back; `[+ bill]`): date or `3d late`, category icon, name with its account from 600 px, `in 2d`, amount, `[pay]`, which pays the planned amount today · paid (the paid total; the same rows with `paid`) · not due this cycle · paused. The columns run through every list. From 1000 px one bill is open beside the lists, in a sheet below: amount, due date, `[pay $X]` or `[undo]` and `[show entry]`, its terms and past payments, `[pause]` / `[resume]`, `[edit]`                                                                                                                                                                                                                                                                                                                                       |
| goals       | One tile per goal (`[+ add]` moves money into it; `[⋮]` › Edit, Archive): the saved figure, a bar, `N% of $X · $Y to go` (the server's `progressBp`, rounded down), where it is held, its date and the server's `monthlyNeeded`, and until it is reached the chart from today to the target (y from zero). The tiles fill every row whatever their number: a full row for one, two by two for four, three to a row with a last row of two when one would be left alone. `[+ goal]` sits in the title strip, and in the empty state                                                                                                                                                                                                                                                                                                                                                                                  |
| ious        | Owed to you (the total; `[+ lent]`) · you owe (the total, and under the rows the server's signed `net` when money is owed both ways; `[+ borrowed]`) · settled. One row per person, direction and currency: name (`2 open`), `due oct 20` or `9d late`, the server's per-person figure (`personOpen`, `positive` or `negative`) and the button that settles it, `[got it]` or `[pay back]`; late first, then the soonest due, then by name. One direction or currency is never set against another. From 1000 px one person is open beside the lists, in a sheet below: what is open with the same button (and `[write off]` once the server offers it), then each loan with its payments, what is still owed, and `[⋮]` › Due date, Write off, Delete entry; a payment has `[delete]`                                                                                                                                             |
| cover order | Side by side from 1000 px, stacked below. Cover order (primary edge): one line of text, then numbered rows (icon, name with a muted `set aside`, what it has left) with `[↑]` `[↓]`; rows also drag, by pointer or keyboard · try it: an amount, a budget and an account, and a preview of what would pay for it **(server preview: `/v1/budgets/cover-preview`)**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

**Sheets.** Each asks for the two or three things that matter; the rest sits
behind a `▸ more` line that says what it is set to (`more Everyday · no
category`), so nothing is decided unseen. A field's error is under the field,
which gets the focus. Dates are a menu of the usual answers with the day each
one means (`in a week · oct 22`); its last choice, `on a date…`, opens a field.

| Sheet       | Asks for                                                                                        | Behind `more`                                                |
| ----------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| budget      | category, amount, daily or set aside                                                            | name, what happens to the leftover                           |
| bill        | name, amount, day of the month                                                                  | account, category, amount in the bill's own currency, paused |
| goal        | name, target, where it is held, by when                                                         |                                                              |
| pool        | name, spending or savings (fixed once made)                                                     | colour and icon                                              |
| move money  | amount, from, to; what arrived when the currencies differ                                       | date                                                         |
| new IOU     | lent or borrowed, person (with names used before), amount                                       | due date, account, date, note                                |
| repay       | the amount, filled in with what is still owed; a category for anything over it                  | account, date                                                |
| payday plan | one amount per budget, filled in by the server; empty leaves a budget as it is, zero is refused | the accounts the savings move between                        |

The weekly review has no fields: spent, the week before, left today, the
largest categories as shares of the week, and how many budgets are over. It
opens from its "needs attention" item; the payday plan from the new menu and
from `[plan next payday]` on the cycle allocation.

### Reports `/reports/…`

A toolbar under the sub-tabs on summary, trends and plan: the
period menu (this cycle · last cycle · this month · last month; a custom
range is not built) and the dates it covers, `sep 25 – oct 22 · day 15/28`
(the day count only for a running period). Calendar has the layer toggles in
that place; cycles has no toolbar. The panes sit in one stack; the last tile grows to fill the screen. Columns are 8 px apart with the
value on each column, a 1 px baseline and muted labels, and grow with the tile
from their design height (`--h`).

| Sub-tab  | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| summary  | Stats (spent with `incl. $X bills`, income in `positive`, saved as the cycle's rate with a bar, daily average against the daily number) · by category (14 px share bar, tree rows like the budget rows with the even-pace tick and a pace legend, `[expand all]`; 2 wide) · top payees **(API +)** · spending per day (columns with a value on each, over the daily number in `negative`, a legend, 3 wide)                                                                                                |
| trends   | Category trends (multi-line chart with end labels and a legend, 2 wide; a category that dwarfs the others stays out of the scale and is named under it) · this period against the average per category (`avg $X` from the server's `average`, a sparkline, `↑ 12%` / `↓ 12%` from the server's `changeBp`, rounded to a whole percent for display; `↑ more` / `↓ less` where the server sends none), then total spent per cycle (the running one in orange) **(API +: per-category series across cycles)** |
| plan     | Budget vs actual (the budget rows without actions, 2 wide) · savings rate per cycle (columns) · net worth (area chart, 3 wide)                                                                                                                                                                                                                                                                                                                                                                             |
| calendar | Toolbar: layer toggles (spending heat, bills & dues) and the mark legend · month grid (heat fill, `b` `i` `$` marks, value per day; `[‹] [›] [table]` in its title bar) beside the picked day's list, 1.6 : 1 from 1000 px                                                                                                                                                                                                                                                                                 |
| cycles   | Spent and saved per cycle (columns, side by side from 720 px) · past cycles table (cycle, spent, saved in `positive`, rate)                                                                                                                                                                                                                                                                                                                                                                                |

### Settings `/settings/…`

money (default currency, display mode **(planned, 0029)**, payday rule,
budget period, daily number, exchange rates) · categories (a tree with fold,
drag, `[+ sub]`, rename, icon & colour, move under, merge, archive) ·
policies · app (palette, interface: density, fonts **(planned)**, motion, key
hints; notifications: opt in to Web Push on this device, off until asked,
with a test; tabs, top bar and layouts **(planned)**) · account (sign-in, two-factor,
sessions, invites) · data (export, import, delete account).

Value rows are capped at 45rem so a value stays near its label on a wide
screen. Every sub-tab opens with one full-width tile (`money`, `categories`,
`policies`, `data`, `account`) of one-line value rows: a muted label, the
value on the right and a faint `▾`. The whole row is the control and opens a
menu (choices; the explanation is the menu's first line) or a form sheet. A
setting that is planned shows a `planned` tag and no control. Tiles for the
rest (exchange rates, tags, import, two-factor, sessions, instance, invites,
delete account) are stacked below in the same row style. There are no inline
native controls.

`categories` is one tile: a short intro, then each kind's tree with the
mockup's row (fold, icon, name with `N sub`, `budget $X` or `rolls up`,
`[+ sub]`, `[⋮]`); income and transfer trees follow under their own heading
with their own `[+ category]`. `app` is two columns: the palette list (a
mode toggle, an accent picker, then a
radio row and a swatch strip per palette, your own palettes with edit,
download and delete, `[import]` and `[editor]` in the title) beside a stack of
`tabs`, `top bar` and `layouts` tiles (planned, a one-line note) and
`interface` (a `kv` list: density and motion as segmented toggles, key hints
and shortcuts as checks), then notifications.

The **accent** is a device preference: `theme` (the palette's own), one of
the palette's eight hues as a swatch, or a typed `#rrggbb`. It moves
`primary`, its container, the dashboard figure and the focus ring, and the
resolver fits contrast as for any palette. A palette that sets its own
`primary` (Graphitefox, Catppuccin and the Allotr palettes) keeps it; the
picker is then shown disabled with a note. The choice is cached with the role
colours so `theme-init.js` paints it before first paint.

## 7. Category icon map

Stored keys (`categoryIcons` in `@allotr/shared`) stay unchanged. The web app
renders these Remix Icon 4.5.0 glyphs (`-line` variants):

| Key          | Remix            | Key             | Remix           | Key                | Remix               |
| ------------ | ---------------- | --------------- | --------------- | ------------------ | ------------------- |
| banknote     | money-dollar-box | baby            | parent          | beer               | beer                |
| bike         | riding           | book-open       | book-open       | briefcase          | briefcase-4         |
| bus          | bus              | car             | car             | circle-dollar-sign | money-dollar-circle |
| coffee       | cup              | credit-card     | bank-card       | dumbbell           | run                 |
| film         | film             | fuel            | gas-station     | gamepad-2          | gamepad             |
| gift         | gift             | graduation-cap  | graduation-cap  | hand-coins         | hand-coin           |
| heart-pulse  | heart-pulse      | house           | home-4          | landmark           | bank                |
| laptop       | macbook          | lightbulb       | lightbulb-flash | music              | music-2             |
| paw-print    | bear-smile       | percent         | percent         | piggy-bank         | safe-2              |
| pill         | capsule          | plane           | plane           | receipt            | bill                |
| repeat       | repeat           | scissors        | scissors-cut    | shirt              | t-shirt             |
| shopping-bag | shopping-bag     | shopping-basket | shopping-basket | smartphone         | smartphone          |
| sparkles     | sparkling        | tag             | price-tag-3     | ticket             | ticket              |
| train-front  | train            | tree-pine       | tree            | trending-up        | line-chart          |
| umbrella     | umbrella         | utensils        | restaurant-2    | utensils-crossed   | restaurant          |
| wallet       | wallet-3         | wifi            | wifi            | wrench             | tools               |

Interface icons (destinations, tile titles, actions) are chosen from the same
set and compiled with them.

## 8. API additions the screens need

Each is an additive `/v1` change ([ADR 0013](adr/0013-api-versioning.md)),
with the figure computed in `packages/core` as a pure function and covered by
property tests:

1. **Cycle allocation**: the cycle's on-budget start split into paid bills,
   moved to savings, spent, bills set aside and free (on `/v1/today`). **Shipped**, with an `other` part for what the five do
   not explain.
2. **Pool cycle figures**: per on-budget pool, its cycle start and what is
   left (on `/v1/pools`). **Shipped.**
3. **Transaction totals**: count, spent, income and net for the filtered set,
   plus per-day (or per-group) totals (on `/v1/transactions`).
   Shipped as `totals` and, with `group=day|category`, `groups`: per currency,
   never converted or summed across currencies. The filter menu's type radio
   is `type=expense|income|transfer`, and "same payee" is `payee=` (the
   report's own key, so it lists exactly the entries a payee was counted
   for). Totals are added up by the database, not by loading the filtered
   entries. Follow-ups, all shipped: `dayTotals` nets exactly the filtered
   accounts; `sort=`; `billId` / `billName` on every entry; `groupKeys` per
   row; the detail's `budget` figures; and on `/v1/reports/categories`
   `spendingTotal`, `incomeTotal`, `days`, `dailyAverage` (over the days so
   far) and `saved`.
4. **Top payees** for a period (count and total) (`/v1/reports/payees`).
5. **Category series across cycles** for trends (on `/v1/reports/categories`
   with a range).
6. **Interface preferences** for account-wide layouts (planned, ADR 0029).
7. **Dashboard figures.** Shipped: the allocation's `savings` (only money
   moved to savings) and `other` parts, `reservedBills` and `reservedIous`
   on `/v1/today`; `parents` totals on `/v1/budgets`; `addedThisCycle` and
   `cyclesToTarget` on the emergency fund; `change` on net worth; and on
   `/v1/accounts` `reconcileDue` per account and `totals.creditOwed`.
   Printed shares are server figures in basis points: `allocation.shareBp`
   per part and `shareBp` per group and child on `/v1/reports/categories`
   (largest-remainder rounding, so they add up to 10 000). Bar widths stay a
   ratio of two server figures (§6).
8. **Figures shown as amounts.** Shipped: `paceDiff` and the allocation's
   `paycheck` / `carried` on `/v1/today`; `totals` and per-budget `coverUsed`
   on `/v1/budgets`; `totals.net` on `/v1/ious`; `monthlyNeeded` on goals;
   and `average` per group and `totalAverage` on the `series` of
   `/v1/reports/categories`. Each is a server figure the screens print as
   it is; the browser only compares or drops a sign.
9. **Look and credit details.** Shipped: `colour` and `icon` on pools and
   accounts (null falls back to the pool's place among the open pools, and
   for an account to its pool; credit stays `negative`); `creditLimit`,
   `creditAvailable`, `dueDay` and `nextDueOn` on credit accounts, with
   `totals.creditLimit` and `totals.creditAvailable` on `/v1/accounts`; and
   `progressBp` on goals, which replaces the percentage the goal tile worked
   out in the browser (ADR 0030). A due day is informational and creates no
   bill. A minimum payment is stored (`minPayment`, display only) with a
   free-text account `subtype`, but the credit stat's `min $X due …` still
   lacks a server total (sum of minimum payments and the earliest due date).
10. **Household name.** The design's "name · household" line is dropped by
    decision: the sidebar shows the user's name only.

## 9. Accessibility

- WCAG 2.2 AA. Every role pair is fitted by the theme resolver.
- Charts have a text label (`role="img"` with a summary) and a table
  alternative where there are many values (the calendar has a table view).
- Trees, menus, lists and drag-and-drop use React Aria semantics. Reordering
  works by keyboard.
- Truncated text has its full value available (a title or the detail view).
- Reduced motion and forced-colours mode keep everything usable. Structure
  never depends on colour or shadow.

## 10. Testing

- Playwright at 390 × 844, 820 × 1180 and 1440 × 900 for the shell and each
  destination: axe checks, keyboard paths, and screenshot comparisons.
- Alignment checks: the logo block bottom equals the summary bar bottom, nav
  rows equal the title strip height, the settings row top equals the command
  line top.
- Unit and property tests for the chart maths (scales, monotone paths never
  overshoot), the money formatter, and the column templates per breakpoint.
- `pnpm --filter @allotr/obsidian shots` (after a build) takes pictures of
  every screen and the main overlays of the built plugin, in four sizes, dark
  and light, with a made-up ledger and a fixed clock; `--only`, `--size` and
  `--scheme` narrow it. `openDemo` in `apps/obsidian/harness/demo.mjs` opens
  the same page for a script that plays through a change.
- Synthetic data only.
