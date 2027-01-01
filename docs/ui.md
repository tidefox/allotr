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

1. **Terminal, not toy.** Flat, square, opaque. Figures and labels are
   monospace, on the user's terminal palette, on a grid of cubes (§2.3).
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
8. **The server owns money.** The UI formats amounts, but every sum,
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
| Pane background                                                                                     | `canvas`                                                                                 |
| Gaps between panes and a place to type (fields), and nothing else                                   | `chrome`                                                                                 |
| Details, title bars of sheets, the bars of the log panel, calendar days                             | `raised`: halfway between `canvas` and `card`                                            |
| Controls: buttons, menu buttons, chips, toggles; the reply line                                     | `card`                                                                                   |
| Hover, and the unlit cubes of a gauge                                                               | `card-raised`                                                                            |
| Selected row                                                                                        | `selection`                                                                              |
| Unlit cubes of a chart: the field its marks stand on                                                | `outline-variant`, in Graphitefox mixed 40 : 60 with `card`                              |
| Strong lines: axes, the edge of a popover, tree lines                                               | `outline`                                                                                |
| Primary text                                                                                        | `text`                                                                                   |
| Secondary text, labels, axis labels, units                                                          | `text-muted`                                                                             |
| Accent: selected tab, links, bare button labels, focus ring, primary action, the active pane's edge | `primary` (+ `on-primary` for text on it), `ring`                                        |
| The accent fill under the pointer                                                                   | `primary-hover` (+ `on-primary` for text on it)                                          |
| Money in / out / transfer                                                                           | `positive` / `negative` / `text` (text); `success` / `danger` / `info` (fills and marks) |
| Warnings, bills set aside (borders, marks and fills, never text); a budget bar at 90 % used or more | `warning`                                                                                |
| Left-today edge, figure and bar                                                                     | `positive`, or `negative` below zero                                                     |
| Category, pool and chart series colours                                                             | `series-1` … `series-8`                                                                  |
| Today on a chart; a dashed line for a pace or a limit                                               | `primary`                                                                                |

Text may use only roles fitted for text (4.5:1): `text`, `text-muted`,
`primary`, `positive`, `negative` and the `on-*` roles. `info`, `success`,
`warning`, `danger`, `outline` and the series roles are fitted for non-text
contrast (3:1), so they colour borders, marks, bars and fills, never text.

`raised` is no role of a theme: it is computed, opaque, and tested to hold
`text` and `text-muted` at 4.5:1 in every bundled theme (ADR 0053).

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
on an item while it is being dragged, and for the 100 ms in which the command
palette opens or closes (§5). The one translucent element is the
scrollbar (§3). The dim behind a sheet only looks like it: it is a
`backdrop-filter: brightness()` on the sheet's overlay (0.5 on dark themes,
0.65 on light ones), a filter on what is behind and not a surface with an
alpha, so no surface or text colour changes.

### 2.2 Type

There are two typefaces (ADR 0053). Numbers and labels are JetBrains Mono
(`--font-num`, the default), where a character is exactly one cube wide.
Names, notes and hints are IBM Plex Sans Thai (`font-ui`), which covers Latin
and Thai; amounts, dates and times never are. There are three sizes, and
hierarchy comes from the grey (`text`, `text-muted`) and the weight before the
size.

| Class         | Size / line (cubes) | Used for                                                          |
| ------------- | ------------------- | ----------------------------------------------------------------- |
| `text-base`   | 1 ÷ 0.6 / 3         | Everything: a character is exactly one cube wide                  |
| `text-big`    | 2.5 / 3             | Key figures, stats, the figure of a pane                          |
| `text-figure` | 3 / 5               | Summary bar figures                                               |
| pixel face    | 5 tall              | Left today, the amount being entered, an entry's amount, the logo |

The pixel face draws digits, signs and separators 3 cubes wide and 5 tall
(`PixelAmount`). A currency sign and any other glyph it lacks stay type, an
amount that does not fit becomes type, and assistive technology always gets
the text.

Content text (names, notes, hints) carries `font-ui` or its alias
`font-sans`, the hook for the text font setting (ADR 0029). A `Tile`,
`DetailPane` or `Sheet` whose title is a name takes `named`; a `Fact` whose
value is a date or a number takes `figure`.

The faces are declared in `src/ui/fonts.css` under Allotr's own family names,
with one set of vertical metrics (`ascent-override: 102%`,
`descent-override: 30%`, `line-gap-override: 0%`), so rows stay whole cubes
and baselines line up across the two. A character a face lacks comes from
another bundled face, never from the system, when the interface itself uses
it: the currency signs `฿ ₪ ₱ ₴ ₹` from Geist
Mono, `✓` from Plex. A new symbol in the interface needs a
face that has it.

Interface labels are lower case, as a terminal shows them: navigation,
sub-tabs, tile titles and subtitles, summary and status labels ("left
today", "this cycle", "cover order"). Menu items, sentences, names and
codes keep their usual case.

### 2.3 Scale and sizes

One **cube** is `--u`, 0.5 rem (8 px at the usual root size, ADR 0031), and
every size follows from it. **Cube size** (settings, app) makes it 7, 8 or
9 px on this device: `data-cube` on the root sets `--u`, so the type, the
panes and the overlays grow and shrink together. Tailwind's spacing unit is half a cube, so `h-6`
is a line of text, `p-2` a cube and `gap-1` the gap between panes. A column of
text is sized in cubes too, with `chars(n)`, and never in CSS `ch`: WebKit
takes `ch` for half an em with these fonts and cuts the text. Sizes that
differ by frame have names:

| Token (utility)                      | Cubes (≥ 600) | Phone (< 600)                                                |
| ------------------------------------ | ------------- | ------------------------------------------------------------ |
| Row (`h-row`)                        | 3             | 5                                                            |
| Button, chip, toggle (`h-hit`)       | 3             | 5, or 4 in a row or title                                    |
| Field (`h-field`)                    | 4             | 5                                                            |
| Tile title line (`h-bar`)            | 4             | 4                                                            |
| Title strip, sidebar row (`h-strip`) | 4             | 5                                                            |
| Command line (`h-cmd`)               | 5             | 5                                                            |
| Status line (`h-status`)             | 3             | —                                                            |
| Tab bar (`h-tab`)                    | —             | 6                                                            |
| Summary bar (`h-topbar`)             | 11            | 11, then 7 for the pools (4 per line when they do not stack) |
| Side padding of a pane (`px-pad`)    | 2             | 1.5                                                          |
| Gap between panes (`gap-1`)          | 0.5           | 0.5                                                          |
| Bar, gauge                           | 1             | 1                                                            |
| Icon (`size-4`)                      | 2             | 2                                                            |

A sheet takes the sizes of the app's frame, not of its own width. Typed
fields are at least 16 px on touch, so iOS does not zoom.

The rendered minimum interactive size must stay ≥ 24 × 24 CSS px (WCAG 2.2
target size), which is one line of text. `h-row` and `h-hit` stop there when
the cube is 7 px.

### 2.4 Breakpoints (container queries on the app frame)

| Width   | Navigation        | Notes                                                                     |
| ------- | ----------------- | ------------------------------------------------------------------------- |
| < 600   | bottom tab bar    | top bar on two rows; extra columns hidden; menus are bottom sheets        |
| 600–999 | rail, 7 cubes     | icons only; status line on; menus are popovers                            |
| ≥ 1000  | sidebar, 27 cubes | list + detail split; top bar shows payday; the sidebar shows the accounts |

#### Phone structure (locked)

The phone's structure is settled. Change it only when the maintainer accepts a
new structure, and then together with this section and the harness check that
holds it (`harness/phone.mjs`).

1. **Rows, top to bottom:** summary bar · title strip · content · command line ·
   tab bar. Only the content scrolls, and only up and down. While a text field
   has the focus the tab bar is away, so the keyboard leaves more in view.
2. **Nothing scrolls or is swiped sideways,** on any screen or sheet. On
   Obsidian mobile that gesture opens the left or right sidebar, and the app
   does not take it over. Content that does not fit wraps, drops a column or
   ends in "…".
3. **Summary bar:** left today and the on-budget total on every screen; the
   pools row on the Dashboard only, up to four pools in one row.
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
├─────────┼ command line: › input … hints │ [account ▾] │ [+ log] (filled) │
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
    Beside the label: the change from yesterday, `of $55.20`, `· spent $18.40`
    and `· spread $90.00`, dropped from the end where there is no room.
  - **On-budget total:** its label shortens to `on-budget` where the whole
    label has no room. The bar shows what is left of the cycle's on-budget
    start. The pane's `title` has the start, the bills set aside and the free
    money.
  - **Figures are never cut.** A figure steps down a size when it does not
    fit. A part beside a label is dropped whole, the last one first.
  - **Pools:** the pool's own icon (else one for its kind) in its colour (the
    stored one, else the series at its place among the open pools), name, a
    `positive` cube if it counts toward the daily number, and balance, muted
    when it does not count. The name gives way, never the amount. From 600 px
    they share one pane, up to three rows high, with `+2 more` when not all
    fit. Below 600 px they show on the Dashboard only, up to four in one row:
    one or two as a line each, three or four with the name over the amount.
    More than four, or amounts too wide for that, wrap into lines of two (one
    when its amount is long).
  - **Payday** (≥ 1000): days left (`14d`), the date and a bar of the days
    left; `payday overdue` when it has passed. Days are counted from dates.
- **Title strip.**
  - The screen's icon (in `primary`) and name, then its sub-tabs (selected =
    filled `primary`), the screen's own controls (search, period, filter with
    a count badge) or, on the dashboard, a context line:
    `fri oct 09 · week 41 · payday fri oct 23` (no week on a phone). Each is a
    pane of its own. The layout button comes with the dashboard layout editor
    (ADR 0029, later).
  - From 600 px it ends with `commands [:]`, which opens the command palette.
  - On phones the label is hidden and a gear opens Settings.
  - **Nothing in the shell scrolls sideways.** On Obsidian mobile that swipe
    opens the left or right sidebar, so the sub-tabs always fit: on a phone
    they share the strip's width and the screen icon beside them goes, and a
    label that still has no room ends in "…". A phone has no `cover order`
    tab: `order` in Budgets opens it, and Budgets stays selected. The theme
    editor has `app` selected.
- **Command line.**
  - `›` and an input for the grammar ([grammar.md](grammar.md)); on a phone the
    `›` is the button of the command palette.
  - The line is one pane of one colour: the input has no line of its own at
    rest, and on focus the `ring` line runs along the bottom of the whole pane.
  - **Reading:** while a line is typed, what it means shows right above it:
    kind and amount, payee, category, account, day and so on, with shortened
    names in full. A line that is complete also says what it would leave
    today, from the same preview as the panel. After that come what is wrong, a button per correction,
    what is missing, and what Enter does.
  - **Enter** logs a line that is `ready`. A line that only lacks its category
    opens the log panel, with the words nobody knows as the note. A line
    with a mistake stays and says so. A shortened name is logged only once its
    full name was on screen. A category that is only a suggestion (`lastUsed`)
    is never saved from here; the panel shows it first.
  - **Tab** opens the log panel with everything that was understood. The line
    stays until its entry is logged, so closing the panel loses nothing.
  - A form that is recognised but not supported says what to do instead, with
    a button that goes there.
  - An account menu: a pane with a wallet icon, the account's name (hidden on
    phones) and ▴, named "Account to log into". Its default is `last used`.
  - A filled **+ log** button (`n`) opens the log panel.
  - **Reply line:** right above the command line, over the content. After
    logging it shows the amount, category, account, "left today" and **undo**
    for 5 s.
- **Log panel.** One panel for an `expense`, `income` and a `transfer`. It rises out of the
  command line at every width. The frame stays lit, everything else is dimmed.
  From 600 px it is as tall for each of the three, so they stay under the
  pointer (`harness/panes.mjs`).
  - **On a phone** it takes the whole screen, and with the keyboard up the
    amount, note, categories, accounts and button are all in view
    (`harness/quick-log.mjs`, on an iPhone's room over its keyboards). When
    the form is under 53 cubes tall the figure is drawn in single cubes and
    the rows are a cube lower. What differs there:
    - Categories are a grid of two rows of three in place of the button beside
      the note: the chips, then the others in their order, and `more…` for the
      whole list. The chosen one is always in it. While a note is typed, up
      to three matches come first. A transfer keeps the button.
    - Accounts are one row of at most four, as many as fit with whole
      balances; the last tile is `N more`.
    - The switches are behind `+ options`, which takes the focus off the field
      so the keyboard makes room; one that is on keeps them open.
    - The foot names the first budget an entry takes from and how many more,
      and all of them when it asks to confirm. `log it` is lit once the entry
      can be logged; before that it says what is missing.
    - Picking a category does not swap the number pad for the letters.
  - **Amount** first: the largest thing on screen, in pixel figures without a
    box, with the sign and tone of its kind. It takes typing at once. Letters
    go on to the note; `+`, `-` and `=` pick the kind while it is empty. It
    steps down in size and never cuts a digit. It takes no sums.
  - **Cursor:** a `text` block one cube wide and as tall as the figure, in
    a cube of its own after the last digit. Between digits it fills the joint;
    an amount too long for pixels has no joint, so there it is a thin line. It
    blinks in hard steps (1.06 s, on for the first half), stays solid for a
    moment after each key, and is solid with motion reduced or off. It never
    moves a digit.
  - **Note** (`note (optional)`), in the size of the text around it. The
    panel's fields are `card`, like the buttons beside them, not `chrome`. While it is empty, up to six category chips
    stand under it (icon and name, no amount): the one last used, then the
    most used over the latest 100 entries of the kind, ties by the latest use.
    Bill payments, adjustments and undone entries do not count. A chip sets
    only the category, never the account, amount or note; the chosen one is
    marked, and pressing it again clears it. A transfer has no chips and keeps
    its recent notes there; a split over categories has neither.
  - Once something is typed, the place holds the notes and categories that
    start with the text; arrows and Enter take one, as they do a chip.
  - A note brings the account and category of its latest entry, marked
    `usual here`. Else the account is the one `last used`. A new note gets no
    category. A choice of the user's is never replaced.
  - **Category** and **day** are buttons beside the note; each opens a tray in
    place of the chips and matches (the last twelve days, or a typed date and,
    when the setting has them, a time). Escape closes the tray first.
  - **Accounts** are tiles with the server's balances; a transfer has two rows
    and `swap`, and asks what arrives when the currencies differ.
  - **Switches**, in three columns under the chips': split with people (the amount is the whole bill, shares are
    even until typed, the rest is the user's), several categories (one blank
    share takes the rest), spread to payday, every month, gift money, other
    currency, payee, tags. **Spread to payday** is on by itself when the
    category says so, and follows it from then on unless the user changes it.
    **Payee** opens an optional field with the payees used before under it;
    closing it removes what was typed. A payee brings its default category,
    else the last one used with it, over the note's. Transfers and shared
    bills have none. A
    switch puts out those the API cannot save together with it.
  - **Every month** saves the entry, then a bill due on its day, then marks
    the bill paid by it: three requests, as the API has no single one. When a
    later one fails the entry stays, and the reply line says so with
    `try again`. Undo takes the bill away too.
  - **A logged bill payment** is asked about on the reply line after saving,
    when the server has a suggestion for that entry: `Looks like Rent, due
Mar 5. Mark it paid?` with `[mark paid]` and `[not this bill]` (which is
    remembered). It never delays saving, and leaving it alone changes nothing.
  - **Before it is saved** the summary bar and the panel's foot show what is
    left today, from the server's cover preview, and what it takes from which
    budget (`takes $18.50 from Buffer`). A spread entry adds what it does to
    each day left (`$79.26 → $72.11 a day, -$7.15 for 10d`). When that reaches money set aside,
    the button turns into `log anyway` and needs a second press. The API has
    no preview for income, transfers, several categories, gift money and bills;
    the foot says so and nothing is guessed. While the answer to a change is
    on its way the last figure of the same entry stays, muted; another entry's
    figure is never shown.
  - Enter goes on (amount, note, log); Ctrl or Cmd + Enter logs from anywhere.
    Closing keeps what was typed for the next time, with `start over`.
  - The panel closes as soon as an entry is submitted, so `n` and the next
    entry can be typed at once; entries are saved in the order typed. It comes
    back with the entry only when the user is needed: cover to confirm that was
    not on screen yet, or a refusal. When another form is open by then,
    the panel's foot says so, and the reply line keeps the entry until it is
    opened or dismissed: it never leaves by itself. An entry
    that comes back has the focus on its button, so `enter` tries again and `n`
    puts it on the reply line and starts the next one.
  - It shows at once and stands on the on-screen keyboard.
- **Command palette.** `:`, `commands` in the title strip (≥ 600), or `›` on a
  phone. Everything that can be created (also a bill, an IOU and the payday
  plan), undo of the last entry, every destination and sub-tab, and the
  switches for key hints, motion and single-key shortcuts (`motion full`,
  `reduced`, `off` or `system` once typed). Typing filters, the
  last item finds entries with the text. It hangs from the top, 84 cubes wide;
  on a phone it is a bottom sheet.
- **Navigation.** Phone: a bar fixed to the bottom, five equal buttons, icon
  and short label (dash, accts, txns, budget, reports). Rail: icons only.
  Each link is named in full for assistive technology. Sidebar: the logo in
  pixels, then rows with icon, full label and key number; settings at the
  foot. Selected = filled `primary`.
- **Accounts in the sidebar** (≥ 1000): the accounts that count today and the
  savings, each group under its total, and the net worth at the foot. Every
  figure is the server's. An account opens its detail; long names end in "…".
- **Content.** A new screen or sub-tab starts at the top; a filter or a
  selection keeps the place.
- **Status line** (≥ 600): mode block (filled, the current screen:
  `DASH`, `BUDGET`…; `LOG` and `COMMAND` while the panel or palette is open),
  `cycle 15/28`, the payday where the summary bar has no
  room for it, currency code, key hints, and on the right the sync state with
  the time of the last refresh (`synced 12:31`).
- **Scrollbar.** The native bar is hidden. A see-through column of `text`
  cubes, one cube wide, lies over the right edge and takes no width. It is
  drawn only when there is more to see, and hides at rest: it shows while the
  pane moves and while the mouse is over it.
  - It moves in whole cubes and is at least three long. It can be dragged, and
    a click on the track scrolls a page. The pane itself stays focusable, so
    the keys scroll it.
  - Its opacity is the least that stands out 3:1 from a pane: 36 % at rest,
    52 % under the pointer and 68 % while dragged on dark themes; 46, 62 and
    78 % on light ones. Forced colours draw it solid.
  - On touch it shows only while the pane moves and never takes a tap.
  - In a scrolling pane inside a page that scrolls too, the mouse shows the
    pane's bar and not the page's.
  - A pane that does not look like it scrolls (today's entries) has a line
    over its lower edge, `more below`, until its end is in view. A click on it
    scrolls a page.

## 4. Components

| Component                | Spec                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tile** (`pane`)        | `canvas`. A title line four cubes tall with the title (semibold) and a muted subtitle on one truncated line, and actions on the right, where a button is `bare`. The body is padded to line up with the title; a list whose rows run to the edges takes `px-0`. The screen's active pane (`primary`) has a half-cube `primary` edge down its left. A tile spans 1 or 2 columns, `w3` (3 columns from 1500 px, the full width below) or the full width, and 1 or 2 rows (`h2`, from two columns).                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Grid / Stack / Split** | Half a cube between their children. Grid: fixed column counts as in §2.4, `dense` flow, tiles stretch per row, the last row fills to the bottom. Stack: vertical, the last child grows. Split: list and detail 1.7 : 1 (≥ 1000), the list alone below; `even` shares the width 1.6 : 1 from 1000 and stacks both below. `fill` (Accounts, Transactions, IOUs) makes the pair fill the content height from 1000 px, and a tile with `scroll` keeps its title line fixed while its body scrolls under a scrollbar (a focusable, named region); below 1000 px both are inert and the page scrolls.                                                                                                                                                                                                                                                                                                                                   |
| **Toolbar**              | A pane of controls over a screen's panes: the period, layers or filter chips. Wraps on a phone.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Row**                  | One line, `h-row` tall, no lines between rows; groups are split by a 2 px `chrome` line. Hover and selection (`selection`) span the full tile width. Hierarchy: names in `text`; secondary cells (time, category, account, reconcile status) in `text-muted`. Columns come from a per-row template with tablet and phone variants; hidden columns are removed, not wrapped. An amount's column is an `amountTrack`: it lines up down the list and grows for a long amount, which is never cut.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Tree row**             | A lead column three cubes wide: a fold handle (▾ / ▸, keyboard expandable) on parents, or `├` / `└` in `outline` on children. Parents are bold and show the server's `parents` totals (never summed in the browser). React Aria `Tree`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Amount**               | `−$14.00` in `negative`, `+$2,140.00` in `positive`, `↔ $150.00` in `text`. Always one formatter (§5.1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Pixel amount**         | The largest figure of a pane, five cubes tall, in the pixel face (§2.2). `Figure` is the same line in type.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Button**               | `plain` on `card` (`pay`, `edit`); `primary` filled, one per form or strip; `danger` with a `negative` label; `bare` a `primary` label on the pane, for title lines and links (`all`, `history`). An icon goes before the label, a muted `[e]` key hint after it. `ButtonLink` is the same for a link.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Menu button**          | On `card`: muted label, value, ▾; with no value the label shows alone (`sort ▾`). Short of room, the label gives way before the value. Opens a menu. The strip variant is a full-height pane (icon, value or label, an arrow to where the menu opens unless left out, an optional filled count); the icon variant is `⋮` alone, named by its label; the row variant is a whole settings row.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Field**                | A `chrome` well (`card` in the log panel) with a 2 px line at its foot: `ring` when focused, `negative` when wrong. The label is above it, the error in words below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Toggle group**         | Segments on `card`, side by side. The pressed one is filled `primary`. Wraps on a phone.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Facts**                | What a detail pane says about its item: a `raised` block from edge to edge with one line per fact, a muted key and its value on the right, which wraps when it is long. A fact that is empty or goes without saying is left out. A section below it has a muted title with its link flush right, over the ends of the amounts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Tag**                  | A word in the colour of what it means: `9d late` in `negative`, `✓ paid` in `positive`, `3d` muted. `warning` is fitted for marks, not text, so it colours a cube before a `text` label.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Chip**                 | A filter chip on `card`: a muted kind, the value and a remove (×) button. Lives in the toolbar above a list.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Menu**                 | React Aria `Menu` inside a `Popover` (≥ 600; `canvas` with an `outline` edge, since it lies over other panes) or a bottom sheet (< 600) with a title and a close button. A popover grows towards the middle of the app (`start` for a button in its left half, `end` in its right half), because React Aria takes its right limit from the window, not from the app. Sections with muted headers, radio and checkbox items with a ✓, nested groups with fold handles, key hints on the right. Items are one row tall. Arrow keys move, → / ← fold, Esc closes. A long menu scrolls under the scrollbar. A menu re-anchors to the same control after a re-render.                                                                                                                                                                                                                                                                  |
| **Sheet**                | A bottom sheet up to 84 % of the height and 68 cubes wide: a title bar on `raised` that stays, and a `canvas` body that scrolls. Used for menus and for details below 1000 px. The page behind is dimmed (§2.1). The panel slides in whole cubes and the dim fades in the same 8 steps and duration (`--dur-overlay` 120 ms), on the way in and on the way out. Clicking the dimmed area closes it. A sheet that its screen drops while it is open (most are mounted only while open) leaves an inert copy of itself that plays the same exit, so every sheet slides out. It shows as soon as it opens, also when an input in it takes the focus on a phone, and it moves up with the on-screen keyboard.                                                                                                                                                                                                                           |
| **Bar**                  | One row of whole cubes: lit cubes in `text`, the rest `card-raised`; any value above zero lights at least one. A 2 px `primary` tick at even pace (days elapsed ÷ period length) reaches half a cube past the bar, with a 1 px `canvas` edge on both sides so it shows on lit cubes. A state colour only when it means something: `positive` for money left, `warning` at 90 % used or more, `negative` over budget.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Share bar**            | Parts of a whole, every cube filled, up to three rows tall and filled down each column. Every part that is not zero has at least one cube. Used for pools, categories and IOUs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Allocation**           | Stacked bar of the cycle's on-budget money: bills paid · to savings · spent · balance adjustments (only when there are any) · other · bills set aside · owed to people (only when something is) · free to spend. "Other" is what the other parts do not explain (money lent, conversions) and may be negative; like any negative part it has an empty share. A share bar three rows tall, then a line per part: a cube in its colour, label, amount (free money in `positive`) and share; the last line reads "on-budget left $X of $Y". Fills: bills paid `outline`, savings and spent series colours, set aside `reserved`, owed a series colour, free `success`. Hovering a bar segment or a line keeps that part at full colour and steps the other cubes back toward `canvas` (an opaque mix).                                                                                                                                                                                               |
| **Stats**                | Up to four figures, each in its own pane (2 × 2 on a phone): a muted label, the figure (a size smaller when it would be cut), a muted sub-line and an optional bar. Only a figure that means something takes a colour. A stat can be hidden on a phone or given a full row there, so the list is not pushed down.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Key figures**          | Up to 4 label-over-figure pairs, each as wide as its content (4 cubes apart). A pair that does not fit goes to the next line, so an amount is never cut.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Formula line**         | The daily number as a sum: `on-budget $1,240.00 − bills $412.00 = free $828.00 ÷ 15 days = $55.20/day`. On a phone one row: the working ends in "…" and the daily number after it is never cut.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Chart**                | A plot on a visible field of unlit cubes, with a column of y labels and x labels in type. A series with an `area` is drawn in cubes: a line of cubes over a faint area for a balance (`true`), or a filled area for a total that grows from zero (`solid`). `line` draws the line of cubes alone, for several series at once (trends). One without an `area` stays a thin monotone line: a few points far apart cannot be told apart in cubes. Its `band` (a forecast's 80 % range) is `card-raised` cubes, held at the top of the plot so it never rescales the axis; a `dashed` series beside one in cubes is `outline` cubes. `reference` is a dashed `primary` line (a pace, a limit), and `today` a brighter column. End labels move apart and x labels give way before they touch: the ends and today stay. It takes a design height (×0.75 on phone, ×1.75 at ≥ 1000 and ×2 at ≥ 1400 px) and can `grow` to fill its tile. |
| **Day columns**          | One column of cubes a day, against a dashed 2 px `primary` limit where one is given (Reports gives none, as each day has its own allowance: a day over it is `negative` throughout). Every cube is worth the same, the smallest of 1, 2, 2.5 or 5 × 10ⁿ minor units that fits the tallest day, and the plot tells its figures what that is. A day fills left to right and then up, with cubes over the limit in `negative` and today in `primary`; days ahead are a step brighter up to the limit. The width of a column follows the room, from one cube, and the day numbers thin out below three cubes a day.                                                                                                                                                                                                                                                                                                                   |
| **Columns**              | `text`, or `primary` for the running period. Up to twelve cubes wide, centred over their label, on their own unlit field, with the value on top. The top row can be part filled, so small differences show. A label that would touch another is left out; the reading and the accessible name have every value.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Reading a chart**      | Chart, Columns and Day columns work alike: the pointer, a tap (which stays until a tap elsewhere) or, from the keyboard, ← → Home End read one real value, never one between two points (a line chart reads every series at that x together), and Esc clears it. It is shown over the plot and announced. Each has a summary as its name, and Chart and Day columns a table.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Sparkline**            | A line of half cubes over a faint area, at least two cubes tall, no axes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Timeline**             | A band whose axis is one row of cubes: days gone in `text`, today in `primary`, days ahead unlit, with weekly dates along the bottom. Events (a cube against the axis and a label such as `Rent $950`) alternate above and below the axis: bills (`warning`, paid ones muted), payday (`positive`). Their labels take one of two lines on either side and never overlap; one with no room is counted by a neighbour (`Gym $32 +3`), and the accessible name still says them all. Payday is always labelled. Labels are hidden on phone. A date that would touch another is left out; the two ends stay.                                                                                                                                                                                                                                                                                                                           |
| **Calendar**             | A 7-column month grid of `raised` days. A day shows its number (today's on `primary`), what was spent, that amount as a bar of cubes against the busiest day of the month, and its bills, IOUs, outside money and payday by icon and word. The picked day is `selection`. The amounts show only when every one fits its cell, so none is cut. Every day has a text label and there is a table view.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Summary line**         | `14 entries · spent $1,201.60 · income $2,140.00 · net +$938.40`. The figures come from the server.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Reply line**           | On `card`, above the command line (§3). After logging (`ResultLine`): ✓, category icon, amount, account, "left today", **undo**.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Skeleton**             | Content-shaped skeleton tiles while loading, never page spinners (kept from 0022).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Category icon**        | A Remix glyph (§7) in the category's series colour, two cubes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## 5. Patterns

- **Primary action** sits in the tile title bar (`+ budget`) or the command
  line (**+ log**). Rare actions go in a `⋮` menu. Actions on one item go in
  the detail pane or sheet, in words without icons.
- **Truncation.** Names, labels and subtitles end in "…". Amounts never
  truncate. Columns drop instead, in this order: account, then category,
  then time. A status tag (`25d late`) outranks the account and the category,
  and on a phone the category follows the title as a muted suffix. The detail
  shows a name in full.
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
    transaction row is icon, title with a muted category, amount. A row's
    title is the payee, else the note, else the category or kind; under a
    payee the note follows, muted.
- **Filters.** A filter menu with type (radio), category tree (checkbox, where
  a parent sets all its children), accounts (checkbox) and a switch that
  lists deleted entries too. Active filters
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
- **Motion** (ADR 0028), CSS only. Nothing takes longer than 180 ms,
  overshoots or counts up. `harness/motion.mjs` checks all of it.
  - **At once, always:** destinations and the strip's sub-tabs, panes, moving
    through a list, focus and hover. Nothing in the layout moves for them.
  - **A key** (`--dur-press`, 50 ms): a button goes down one pixel. Rows, tabs
    and panes only change colour.
  - **What opens:** menus (`--dur-snap`, 100 ms, two steps); the command
    palette, in and out (100 ms, `--ease-tui-snap`), from 98 % of its size and
    faded, the one place opacity moves; sheets and the log panel, sliding in
    whole cubes and dimming in 8 steps, in and out (`--dur-overlay`, 120 ms).
  - **A toggle** (`day | total`): the fill slides over from the last choice in
    100 ms. What it chose is there at once.
  - **Plots and bars** (`--dur-data`, 180 ms at most): day columns and report
    columns rise a row of cubes at a time, 12 ms a row; bars and share bars
    fill from the left. Only as a page, or a period of it, is on screen for the
    first time, and only until the user presses something (`useFill`). Coming
    back to a page shows it at once.
  - **An entry** just logged here: its row is lit and steps back in 150 ms
    (`--dur-flash`), its cubes rise in their own day (120 ms) while the rest of
    the plot stands still, and the digits of `left today` that changed are
    drawn anew, a pixel row at a time. Only the real figure is ever shown. The
    digits change at once while an entry is still being typed.
  - **Reduced or off**, from the device, Settings or the palette
    (`motion off`): all of it is instant, and a button stays where it is.
- **Keyboard map.** `n` log panel, `/` command line, `:` command palette,
  `1`–`5` destinations (in tab order), `[` `]` sub-tabs, `,` Settings, `f`
  filter (Transactions), `Esc` closes. In Transactions `↑` `↓` `Home` `End`
  run through every day; from 1000 px they open the entry they reach, and `e`
  edits and `x` deletes the open one. Menus use arrow keys, Enter, → / ←. The
  single-key shortcuts can be turned off (Settings, App).

### 5.1 Money and currency display

All amounts go through one formatter. It takes the amount's own currency and
the display setting: symbol (default, `$12.50`, `€18.00`), ISO code
(`USD 12.50`), or symbol with the code for other currencies. Axis labels use a
short form (`$1.5k`). The formatter only formats. It never adds, converts or
rounds amounts for display totals.

### 5.2 Reading ahead

Moving to a main screen shows its content, not skeletons. The API runs on the
interface's own thread, so what is read ahead is read one query at a time and
never holds up the first screen, a move or typing.

- **About to open.** Hover, focus or touch on a link starts the reads of the
  screen it leads to, its sub-tab and its address included. A link to a
  screen's bare path reads the sub-tab it opens.
- **In the background.** Once the first screen is up and quiet, the other main
  screens are read one at a time, in the navigation's order and then Settings,
  each at its first sub-tab: code first, then data, a step for each idle
  moment. It waits while the user types, clicks or scrolls, while the window is
  hidden, while another request runs and until setup is done. It runs once for
  each open view.
- **How much.** First pages of lists only, and a read no screen shows is kept
  30 minutes. Sheets, details and the small trends beside a pool's accounts are
  read when they are shown.
- **After a write**, only what is on screen is read again; the rest is read
  again when its screen opens, which shows the earlier figures meanwhile.

## 6. Screens

Data sources are `/v1` paths. Items marked **(API +)** need an additive API
change (§8).

### Dashboard `/`

Tiles, in order: this cycle · needs attention · today's entries · budgets ·
calendar · cycle allocation · pools · emergency fund · net worth.

- From 1100 px there are three rows of three columns: this cycle (two wide)
  beside needs attention over today's entries; budgets, calendar and cycle
  allocation; pools, emergency fund and net worth. The first row takes the
  height that is left, and is never lower than 40 cubes. When all three rows
  fit, the page does not scroll. Otherwise the first two fill the screen and
  the whole third is below, so there is never a scroll of a few pixels.
- From 720 px there are two columns, with this cycle, cycle allocation and net
  worth across both. Needs attention and today's entries stand side by side,
  and entries take the row when nothing needs attention.
- On a phone this cycle comes after the budgets, so what to act on is in view
  first.

While a user is held to two-factor
enrolment no tile mounts: the screen shows a note and a link to the account
settings, so no ledger read is made that the server would refuse.

| Tile             | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Data                                                                                                                                                                                                                                                                                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| this cycle       | `day` or `total` in the title bar, remembered on this device (`allotr.cycle-view`), and `[history]`, which opens Reports › cycles. **day**: Day columns of day-to-day spending, which leaves bills out, against the even daily pace (the server's even pace for the end of the first day), with spent, `under pace` / `over pace` (`paceDiff` as an unsigned amount, which counts what was spread, `on pace` at zero), `days over pace` (days over that line, of days so far; Reports › summary counts by the same rule), what was `spread` when there is any (`cycleSpread`), over pace a line under the plot on how to get back on it (`catchUp`), free until payday (not on a phone) and what one cube is worth. The figures stand above or beside the days, whichever leaves a day more cubes; beside them the plot is at least as tall as they are. **total**: the running total, spread spending included, in cubes against the even pace, with today, the server's `forecast` in `outline` cubes to the last day and its 80% range (`forecastLow`/`forecastHigh`) behind it, and a legend. Under both, the working from server figures only: on-budget − bills (− owed) = free (− set aside = `dailyBase`) ÷ days, and at the right the daily number. A line never breaks between an operator and its amount; a phone shows only `dailyBase` ÷ days. Then `cover used $X budget ← source` for the first two pairs the server lists (`+N more cover` for the rest; not on a phone) | `/v1/today` (`paceDiff`, `available`, `dailyBase`), `/v1/cycles/{openedOn}/days`, `/v1/budgets` (`coverUsed`)                                                                                                                                                                                                      |
| needs attention  | Icon, name (a long one gives way) with its tag (`today` / `Nd late` for a due bill, `payday`, `rate`, `review`, `iou`), a bill's amount, `[action]` (the weekly review's `[open]` opens its sheet), `[⋮]`; a repeating entry's due date shows `due` / `Nd late` / `logged?`, `[log]` (or `[link]` for the entry that looks to be it), and in `⋮` `change and log…` (`log another anyway`), `skip` and `open`; `[mark all read]` in the title bar while a reminder is unread. Items run most urgent first: bills by days late (the latest first), bills due today, repeating entries (oldest first), payday, missing rates, then reminders. With no items the tile is not rendered. With many, from 1100 px, it scrolls inside its pane. A fold toggle (the tree row's chevron, `aria-expanded`) at the right of the title bar keeps only the bar: the count, then the most urgent item's tag and text, truncated. Folded by default under 600 px and open from 600 px; a choice made with the toggle is remembered on this device (`allotr.attention`)                                                                                                                                                                                         | `/v1/today` attention items, `/v1/reminders`, `/v1/recurring`                                                                                                                                                                                                                                                      |
| today's entries  | Time (blank when the entry has none, and no column when no entry has one), category icon, title then its category, muted, with a `·` between when there is a note too (an entry with neither is named by its kind), amount; an IOU lent or repaid is a transfer with one own side, so it shows its direction and amount like any entry; a category with no room goes whole, before the name gives way; the title bar shows the count and `spentToday`, `+ $X in bills` when bills were paid today (`billsPaidToday`) and `+ $X spread` (`spreadToday`); where these would be cut they take a line of their own below it. A row opens the entry in Transactions. From 1100 px the pane goes on with the days before, under a line per day, and scrolls inside                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `/v1/transactions` (today; before today), `/v1/today`                                                                                                                                                                                                                                                              |
| cycle allocation | Allocation component; `other` shows only when it is not zero, `balance adjustments` and `owed to people` only when there are any. Once a purchase was paid from savings, `to savings` becomes `spent from savings` and `kept in savings`. `paycheck $X + carried $Y` stands in the title bar, or under the parts in one column, where a title would cut it; `[plan next payday]` opens the payday plan sheet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `/v1/today` `allocation` (`paycheck` and `carried`, which add up to `start`; parts: paid bills, savings, spent, set aside, free, other and, when there are any, adjustments and owed; each part's `shareBp`, its share of `start` in basis points, is what the legend prints; bar widths are a ratio of two server figures) |
| budgets          | A compact, borderless category tree: fold handle or tree line, icon, name (`set aside` muted on set-aside budgets where the tile has room) — the rows share their columns: the name takes the free room up to the longest one before the bar does, and `set aside` goes before a name is cut, a bar with the period's even-pace tick (none on set-aside budgets), spent (muted; where the tile has room), left (semibold, and the only figure on a phone; a budget past what it had shows its `overflow` with a minus sign); parent rows are bold throughout; a budget bar at 90 % used or more fills `warning`; in a taller pane the rows share the room, up to five cubes each; the pace legend in the title bar; `[all]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `/v1/budgets` (`parents`: totals per parent category; `period` for the pace tick)                                                                                                                                                                                                                                  |
| calendar | This month as a grid of days: a cube for each thing due (payday `success`, bill `warning`, one not paid in time `negative`, a paid one `outline`, IOU `series-2`), today's number on `primary`, days gone without a fill. A day opens in Reports › calendar (`?day=`). Under it what is due next, past the month's end too (30 days), with date, icon, name and amount: fewer under a month of more weeks, so the tile stays about as tall, then `+N more`. In a taller pane the weeks share the room. `[open]` opens Reports › calendar | `/v1/reports/calendar` |
| pools            | Pool rows (the pool's icon, else its kind's, in its colour; name, a `daily` checkbox, balance; bold when the pool counts), then a share bar; the title bar shows on-budget; `[manage]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `/v1/pools` (`shareBp` per pool), `/v1/today` `onBudget`                                                                                                                                                                                                                                                           |
| emergency fund   | Figure, `of target · share`, bar, then covers, this cycle and at this rate (`full in N cycles`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `/v1/insights/emergency-fund` (`addedThisCycle`, `cyclesToTarget`)                                                                                                                                                                                                                                                 |
| net worth        | Figure and change on one line, area chart over the open cycle, from the balance it opened with, so the change is what the chart shows (the API's shortest window is a week, so a younger cycle shows that week and says so)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `/v1/insights/net-worth` (`change`)                                                                                                                                                                                                                                                                                |

### Accounts `/accounts[/on-budget|/off-budget|/credit]`

- Stats (a phone shows only net worth and credit owed, or net worth alone
  without a credit account): net worth (the
  server's `change` over the open cycle below it, as on the dashboard) ·
  savings (the off-budget total; the number of savings accounts) · credit
  owed (`totals.creditOwed` on `/v1/accounts`, signed and in `negative` while
  money is owed) · reconcile (how many accounts the server flags
  `reconcileDue`, never reconciled or not for 30 days; the first one's name
  and how many more). Nothing is summed in the browser. When a credit account
  has a limit, the credit stat has `limit $X` (`totals.creditLimit`) and a
  "left of" bar of `totals.creditAvailable` ÷ `totals.creditLimit` (the cards
  with a limit only).
- The `accounts` tile, the screen's active pane. Its subtitle counts the
  accounts and pools of the whole ledger; a phone reads `5 · 3 to reconcile`.
  `[+ account]` opens the new-account sheet, and the new account opens.
- Pools, then credit, are split by a `chrome` line. A group's header is one
  line: the name with a muted note (a `positive` cube and `counts today`,
  `off-budget`, or the credit group's `limit $X`), from 600 px a bar of the
  cycle money left on pools that count (the server's `cycle.left` ÷
  `cycle.start`; for credit the free share of the limit), the pool's balance
  (the credit total for credit) and a fold arrow. The whole line folds the
  group. Credit accounts appear only under All and Credit; On budget and Off
  budget show the pools of that kind.
- Accounts in a pool run by balance, the largest first; credit accounts by
  what is owed, the most first; equal ones in the order they were made.
- An account's row is five cubes tall and shares its header's columns: icon
  (its own, else its kind's) in the account's or pool's colour, name, a
  `warning` cube when it needs a look, balance line (`negative` below zero;
  the last 30 days, fetched when the row scrolls into view), the date it was
  last reconciled or `unreconciled` (from 1000 px), balance (`negative` below
  zero) and `[⋮]` (reconcile, transfer from here, edit, move to another pool,
  archive). The open account is `?account=ID`; it shows beside the list from
  1000 px and in a sheet below.
- A balance adjustment reads "Balance adjustment" where a category would
  stand. Totals of a period show the net of adjustments as a figure of its
  own when there is one (transaction totals, the summary's stats, the weekly
  review, the allocation). Editing one leaves the category empty to keep it
  an adjustment.
- Detail: the name in full with its icon, the balance in pixel figures, for a
  credit account with a limit a "left of" bar and `$X free of $Y` (the
  server's `creditAvailable` ÷ `creditLimit`), a 30-day balance chart (area
  in the pool's colour, axis from zero), then `[reconcile]` `[move money]`
  `[edit]` and `[⋮]` (move to another pool, archive). Below them the facts:
  pool and whether it counts toward today, type and currency, for a credit
  account that has them the limit, minimum payment and next due date, and
  when it was reconciled. Last `recent`, the newest 5 entries, with a link to
  `/transactions?accounts=ID&period=all` (`all entries`).
- `[edit]` opens one sheet: the name, the subtype, the colour and icon pickers
  (Auto first) and, for a credit account, the limit, the payment due day and
  the minimum payment. They are shown only; a due day or minimum payment
  creates no bill, and the sheet says so. The new-account sheet asks for the
  name, account or credit, the currency, an optional opening balance, whether
  it counts toward today, the same credit fields, and an optional subtype (it
  replaces the kind in the detail's type). Receivable and payable accounts
  come only from IOUs.
- Data: `/v1/accounts`, `/v1/pools`, `/v1/accounts/{id}/history`,
  `/v1/transactions?account=`, `/v1/insights/net-worth`.

### Transactions `/transactions`

- The title strip holds search (borderless, full height; it matches the
  note and the payee's name, and its placeholder is just "search"),
  a period strip button and a
  filter strip button (the word `filter` and a filled count when filters are
  on). Below 600 px they show only their icons. From 1000 px the types `all`,
  `expense`, `income` and `transfer` stand between them; narrower frames have them in
  the filter menu only.
- Chip bar for active filters, full width above the list and detail: a filter
  icon, one chip per filter (a muted kind, then the value) and `[clear all]`.
  A type that the strip already shows has no chip.
- The `entries` tile, the screen's active pane, with `group day ▾` and
  `sort ▾` in its title line. The server's `totals` follow the title in one
  muted line, `34 · spent … · income … · net …`, when it has room for them, and
  else stand below it, one line per currency. A phone's title has the period
  and the count.
- Days are split by a `chrome` line. A day's header sticks: `today` or
  `yesterday` before a muted date, or the lower-case date (`fri oct 09`, with
  the year when it is another one), and the muted day total from `dayTotals`
  over exactly the filtered accounts. The list also groups by category
  (`groups`, with each row's `groupKeys` saying which groups it is counted in,
  so a split shows under each of its categories), or not at all.
- Rows: time (blank without one), category icon, title (and, under a payee, the note) with its muted tags
  (`bill` from `billId` / `billName`, `from savings`, `for a purchase`), the
  category's own name (`Groceries +2` for a split; the full path is in the
  detail), account, amount. A transfer has `from → to` in place of category
  and account. Time and category show from 600 px and the account from
  1000 px; there is no time column when no listed entry has one, and the
  category and account are as wide as the longest listed, up to a limit; a phone has the category, or `from → to`, after the title. The
  amount column is as wide as the list's widest amount, so all columns line
  up from day to day, and the title gives way first. The open row has the
  `selection` fill.
- `show: deleted entries` in the filter menu (`?deleted=show`) also lists
  deleted entries and the undo of each, named `Deleted: …`. Both are muted,
  and a deleted entry is struck through and tagged `deleted`; opening it has
  restore. The figures stay the same, since the two cancel out, but the count
  includes them. `[clear all]` turns it off again.
- The sort menu sends `sort=date-desc|date-asc|amount-desc|amount-asc`; it is in
  the URL (`?sort=`, default left out). By amount the list is flat (no day
  headers or totals) and same-day reordering is off, as it is for `date-asc`.
  The filter menu takes several accounts and categories (comma-separated
  `accountId` and `categoryId`).
- Detail (`GET /v1/transactions/{id}`): an `entry` tile beside the list from
  1000 px, a sheet below. The amount in pixel figures and its tone, the title
  in full (`deleted`, `edited` or `earlier version` after it), the note under a
  payee, then the facts:
  when; category with its parent, or each category of a split with its
  amount, and the price when it was in another currency; the account `from`,
  `into` or both for a transfer, with what arrived in another currency; the
  rate; `outside money`; `spread to payday`; the bill; budget (its name and what was left after
  this entry, one line per budget, from `budget.lines[].leftAfter`; for what
  people owe, `$X owed to you`); cover, only when something was covered or
  left uncovered (`budget.lines[].covers`); the source, unless it was typed in
  here. The bill is named with the due date it pays (`Rent, due Mar 5`). An
  expense that pays none but has a suggestion asks above the facts (`Looks
like Rent, due Mar 5.` · `[mark paid]` `[not this bill]`).
- Its actions follow: edit · split · split with people · cover · unlink (from its bill; the
  entry stays) · paid from
  savings or paid for · delete, and `[⋮]` with move up and move down. A
  deleted entry has restore instead.
- Below them, each only when there is something to show: the withdrawal links,
  the history (the versions with `[go back]`, the newer version, the delete,
  the copy brought back), and `before at` the payee (only with one): the newest four other
  entries from there (any date) with a bar against the largest of them and
  this one, and `[see all]`, which opens
  `/transactions?payee=…&type=expense&period=all`.
- The forms of an entry (new, edit, split) start with the amount. A split has
  one line per category and people one line per person: the name, the amount
  and a remove button.
- A long list loads by page as it scrolls. Rows off screen are not painted,
  and a day draws again only when something in it changed.
- Moving within a day: when grouped by day, rows of a day with more than one
  entry can be dragged (long press on touch) to change their place; there is
  no visible handle. The drag key appears on focus, and the detail's
  `[⋮]` has `move up` and `move down`. The day that continues on an unloaded page
  is not movable. With a search or a payee, type, account or category filter
  on, or with deleted entries shown, moving is off (drag and the menu, which says why): the list may hide
  entries of a day, so a visible neighbour is not the neighbour in time. The
  server refuses a move that would break the time order
  of timed entries. A move never changes a date.
- Split with people: an expense in a category has `[split with people]` in its
  detail. A sheet takes each person's name (with names used before as taps)
  and amount, filled as an even share until typed; the server keeps the rest
  as the user's share and replaces the entry (an undo plus the split).

- Refunds ([ADR 0045](adr/0045-linked-refunds.md)): an expense with
  something left to refund has `[refund…]`, a sheet with the amount (all that
  is left), the day (today), the account that paid and a note. Its **refunds**
  section says `refunded $X of $Y` and lists them. A refund is listed as
  `Refund · <the purchase>`; its detail has `[edit]` (the same sheet),
  `[unlink]` when it was an income, delete, and a **refund of** row that opens
  the purchase. A live income with purchases it could belong to has
  `[refund of a purchase…]`, a sheet to choose one.
- Withdrawal links ([ADR 0038](adr/0038-withdrawal-links.md)): an expense
  that is linked has a **paid from savings** section and a savings withdrawal
  (a transfer the server names so) has **paid for**. Each link is a row (date,
  the other entry's note and accounts, amount, `[×]`) that opens the other
  entry; a link that does not count is
  muted with a `not counting` tag and the reason on a line below. `[×]`
  asks first, inline. `[paid from savings…]` / `[paid for…]` opens a sheet
  listing the entries the server offers (`GET
/v1/transactions/{id}/withdrawal-links/candidates`: within 14 days, with
  room left), one to choose (a single one is chosen already); the amount is prefilled with the server's
  `room` and may be lowered (an input aid; the server refuses what does not
  fit, and its code is shown as a message). With no candidates there is
  no button. The list tags an entry with a link
  that counts (`from savings` on the expense, `for a purchase` on the
  withdrawal). After an edit or a revert, a link the server could not carry
  over is said at the top of the new entry until dismissed. Linking or
  removing refreshes entries, Today, accounts and budgets.
- Repeating entries: a live income or transfer has `[repeat]`, which opens the
  repeating-entry sheet filled in from it, monthly from the next such day. One
  that logged a due date has a `repeats` fact (`posted by itself, due …` or
  `logged for …`).

### Budget `/budget/…`

| Sub-tab     | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| budgets     | From 1000 px a scrolling list (2 of 3 parts) beside one budget; one column below, the budget in a sheet. List: budgets (the period's dates; `[+ budget]`): the category tree with fold handles, whole-cube bars with the even-pace tick, `spent of planned` muted from 600 px and what is left; `[+ sub]` on a parent; daily budgets, then a `set aside` line with its total over the set-aside ones and the Buffer; the server's totals in muted rows (left in all budgets, daily budgets left, spent outside any budget, free) and the pace legend · cycle allocation. Beside it: the open budget (what is left, its bar, spent, covers, what happens to the leftover, its latest entries with `[all entries]`, `[edit]`, `[⋮]`) · cover this period: one row per source that covered an entry (`/v1/budgets/covers`), then `next in line`, the first three in the cover order with what each has left; `[order]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| pools       | Two columns from 720 px; an odd last pool fills its row. One tile per pool (the primary edge when it counts; `[move]` and `[⋮]` › Edit, Add an account): the balance, for a pool with a cycle a bar with `X left of Y this cycle`, the `counts toward daily` checkbox (fixed on for the Budget pool) and its accounts (kind icon, name, sparkline, balance; a row opens the account) · "how the daily number works" (full width): the dashboard's formula line. `[+ pool]` sits in the title strip                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| bills       | This cycle (its dates; the timeline, full width; on a phone after `waiting`) · waiting (what is held back; `[+ bill]`): date or `3d late`, category icon, name with, from 600 px, how often it repeats (`every 2 weeks on Friday`) and its account, `in 2d`, amount, `[pay]`, which pays the planned amount (or what is left of it) today; a part-paid row says `part paid` (in a narrow row the schedule gives way first, then the name) and has no `[skip]`; from 600 px a late row also has `[skip]`, and late due dates of earlier cycles are listed here but not on the timeline. A row with a suggestion says `logged Mar 3?` after the name (a `?` on a phone), and its button is `[link]` in place of `[pay]` · paid (the paid total; the same rows with `paid`) · skipped (the same rows with `skipped`) · not due this cycle · paused (both lead with the next due date, a paused one with none). The columns run through every list. From 1000 px one bill is open beside the lists, in a sheet below: amount, due date, `[pay $X]` (with a suggestion it reads `[record a new $X]`), for an open due date `already logged?` (likely entries first, marked `looks like it`, each with `[link]` and `[not this bill]`, then the 6 entries of the bill's account within 31 days of the due date that are closest to its amount, with `[link]`), for an open one also `[other amount…]` and a `[⋮]` with `Also pay…` (both open the pay sheet) and `Skip`, and once part-paid `$X paid, $Y left`, `That was all of it` in place of `Skip` in that menu, and its parts, each with `[show]` (an entry that paid several says which bills, and undo reopens them), a suggestion's entry that is smaller also `[link as a part]`, `[undo]` and `[show entry]` once paid, or `[undo skip]`, its terms (how often it repeats and the next due date) and past payments, `[pause]` / `[resume]`, `[edit]` · repeating income and transfers, last (`[+ repeat]`; next or oldest waiting date, icon, note, payee or category (a transfer's two accounts), how often and `remind` / `auto` / `paused` from 600 px, amount; a row opens its sheet: type when new, accounts, amount, category, schedule, `On its date`, note, payee and tags behind `more`, the logged and skipped dates with `[unlink]` or `[undo skip]`, `[delete]`) |
| goals       | One tile per goal (`[+ add]` moves money into it; `[⋮]` › Edit, Archive): the saved figure, a bar, `N% of $X · $Y to go` (the server's `progressBp`, rounded down), where it is held, its date and the server's `monthlyNeeded`, and until it is reached the chart from today to the target (y from zero). The tiles fill every row whatever their number: a full row for one, two by two for four, three to a row with a last row of two when one would be left alone. `[+ goal]` sits in the title strip, and in the empty state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ious        | Owed to you (the total; `[+ lent]`) · you owe (the total, and under the rows the server's signed `net` when money is owed both ways; `[+ borrowed]`) · settled. One row per person, direction and currency: name (`2 open`), `due oct 20` or `9d late`, the server's per-person figure (`personOpen`, `positive` or `negative`) and the button that settles it, `[got it]` or `[pay back]`; late first, then the soonest due, then by name. One direction or currency is never set against another. From 1000 px one person is open beside the lists, in a sheet below: what is open with the same button (and `[write off]` once the server offers it), then each loan with its payments, what is still owed, and `[⋮]` › Due date, Write off, Delete entry; a payment has `[delete]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| cover order | Side by side from 1000 px, stacked below. Cover order (primary edge): one line of text, then numbered rows (icon, name with a muted `set aside`, what it has left) with `[↑]` `[↓]`; rows also drag, by pointer or keyboard · try it: an amount, a budget and an account, and a preview of what would pay for it **(server preview: `/v1/budgets/cover-preview`)**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

**Sheets.** Each asks for the two or three things that matter; the rest sits
behind a `▸ more` line that says what it is set to (`more Everyday · no
category`), so nothing is decided unseen. A field's error is under the field,
which gets the focus. Dates are a menu of the usual answers with the day each
one means (`in a week · oct 22`); its last choice, `on a date…`, opens a field.

| Sheet       | Asks for                                                                                        | Behind `more`                                                |
| ----------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| budget      | category, amount, daily or set aside                                                            | name, what happens to the leftover                           |
| bill        | name, amount, repeats, first or next due date                                                   | account, category, amount in the bill's own currency, paused |
| goal        | name, target, where it is held, by when                                                         |                                                              |
| pool        | name, spending or savings (fixed once made)                                                     | colour and icon                                              |
| move money  | amount, from, to; what arrived when the currencies differ                                       | date                                                         |
| new IOU     | lent or borrowed, person (with names used before), amount                                       | due date, account, date, note                                |
| repay       | the amount, filled in with what is still owed; a category for anything over it                  | account, date                                                |
| payday plan | one amount per budget, filled in by the server; empty leaves a budget as it is, zero is refused | the accounts the savings move between                        |

The payday plan shows the paycheck, `to savings`, `bills` and `to plan`
(`negative` below zero; the savings and bills figures only when not zero). It
says, in `warning`, how much the budgets add up to beyond what there is to
plan, or, with less than nothing to plan, how much bills, savings and budgets
pass the paycheck by; an empty line counts what its budget has. Editing or
deleting an entry says which reconciled accounts it puts off their balance on
the day they were last reconciled. A new entry (in the log panel or a new
refund) says the same once its date is on or before that day, except for an
entry dated today, so logging on a day of reconciling does not repeat it. In
the log panel two accounts share one line. All
are advice and never stop a save.

The pay sheet has one amount per due date, prefilled with what is left. A lower
amount offers `all of it` (the default) or `a part`. `also pay, in one entry`
lists the other open due dates of the same account with `[add]`, and the
button reads `pay $X`, the sum of what is typed. An entry that paid several
due dates, or a part, lists each as `bill  Rent, due Mar 5 · $X`. Linking an
existing entry to several bills is left to the API.

The bill sheet's `Repeats` offers every week, every 2 weeks, every month,
every 3 months, every year and `custom…` (a number of weeks, months or years).
The date is a menu of the next 31 days, or typed. When it is the last day of a
short month, a `Day of the month` menu says whether a later day is meant. Under
it stands the next due date saving would give, from the server, and on an edit
that due dates up to today stay as they were.

The weekly review has no fields: spent, the week before, left today, the
largest categories as shares of the week, and how many budgets are over. It
opens from its "needs attention" item; the payday plan from the new menu and
from `[plan next payday]` on the cycle allocation.

### Reports `/reports/…`

A toolbar under the sub-tabs on summary, trends and plan: the
period menu (this cycle · last cycle · this month · last month; a custom
range is not built) and the dates it covers, `sep 25 – oct 22 · day 15/28`
(the day count only for a running period). Calendar has the layer toggles in
that place; cycles has no toolbar. The panes sit in one stack; the last tile
grows to fill the screen, and a tile left alone on a grid row takes all of it.
Columns are `text`, with the running period in `primary` and named in a
legend. Amounts in a list take the room of the longest one, so bars line up.

| Sub-tab  | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| summary  | Stats (spent with `$X in bills`, income in `positive`, saved as the cycle's rate with a bar, daily average against the daily number; other inflows and outside spending when there is any), as many to a row as fit whole, in rows that differ by one at most; on a phone a figure alone on its row has its sub-line beside the label · by category (share bar, tree rows like the budget rows with the even-pace tick and a pace legend, `collapse all`; 2 wide; a phone drops the budget column; with no subcategories there is no room for fold handles) · top payees (with none in the period, a note that a payee is optional and how to add one) · spending per day (day columns as on the Dashboard: `text` cubes, a day over the even daily pace in `negative` (the Dashboard's rule; a month has no pace and marks none), today in `primary`, days ahead unlit; beside them `days over pace` and what one cube is worth) |
| trends   | Category trends (lines of cubes with end labels in a column beside the plot and a legend, 2 wide; a category that dwarfs the others stays out of the scale and is named under it) · this period against the average per category (`avg $X` from the server's `average`, a sparkline in one column down the list, `↑ 12%` / `↓ 12%` from the server's `changeBp`, rounded to a whole percent for display; `↑ more` / `↓ less` where the server sends none), then total spent per period                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| plan     | Budget vs actual (the budget rows without actions, 2 wide) · savings rate per cycle (columns) · net worth (area chart, full width)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| calendar | Toolbar: layer toggles (day spending, bills & dues), what the icons mean and that bill payments are not in day spending (under the month on a phone) · month grid (the day, what it cost and a bar of cubes; under it each bill, IOU and outside-money mark as an icon and name, and `payday`; a bill's icon is `warning` while due, with its name in `text`; the whole mark is `negative` once past and muted when paid; `[‹] [›] [table]` in its title bar) beside the picked day's list, 1.6 : 1 from 1000 px. A phone keeps the icons only, says `pay`, and shows no amount unless every one fits                                                                                                                                                                                                                                                                                                                             |
| cycles   | Spent and saved per cycle (columns, side by side from 720 px) · past cycles table (cycle, spent, saved in `positive`, rate). A row too narrow for both dates names a cycle by the day it opened                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### Setup `/setup`

What a new ledger opens with: one question per step, in one pane. A bar of
cubes and `Step n of 5: …`, the question in `text-big`, one line on why, the
controls, then `Continue`, `Skip this step` and, on the far side, `Back`.
Controls are 5 cubes tall at every width.

The steps are currency (with the time zone and language of the device below
it), payday, spending accounts, savings and bills. The form for an account or
a bill folds into `+ another …` once one is added, so what comes next is to
continue. Each step is saved when it is left, a new step starts at its top,
and going back keeps what was typed. The end is the first daily number in
pixels. `Skip the rest of setup` stays at the foot, and an import finishes
setup too.

### Settings `/settings/…`

money (default currency, language, time zone, payday rule, budget period,
daily number, exchange rates) · categories (a tree with fold, drag, `+ sub`,
rename, icon & colour, move under, merge, archive; tags; payees) · policies · app
(interface and palette) · data (export, statement import, import).

Every sub-tab is two panes: side by side from 1000 px, one above the other
below. The first holds the tab's own settings, the second what goes with them
(exchange rates; the other kinds, the tags and the payees; tags; palettes; import). A
2 px `chrome` line splits groups of rows inside a pane.

A **value row** is one line: a muted label, the value on the right and a
faint `▾`. The whole row is the control and opens a menu (choices; the
explanation is the menu's first line) or a form sheet. A **control row**
keeps its control in view, with an optional muted line on what it does; the
control moves below the label when there is no room. There are no inline
native controls. What is only planned (ADR 0029) is one muted line at the
foot of `interface`, never a row.

`categories` is the expense tree: fold, icon, name with `N sub`, `budget $X`
or `rolls up`, `+ sub` and `⋮`, each in its own column. Income, transfers,
tags and payees are panes of their own beside it. `daily number` in an
expense row's `⋮` says whether its entries count against their day or are
spread to payday, except those the user chose for; the row is tagged `spread`, or `today` when a subcategory
differs from its parent. A payee row is its name,
its default categories and `⋮`: rename, default categories, merge, archive,
and delete while no entry names it. There is no add button: a payee is made
on an entry.

`app` has `interface` (cube size, density and motion as toggles; key hints,
shortcuts, vibration and celebrations as checks; a phone leaves out the two
for a keyboard), all kept on this device,
and `palette`: mode, accent, then the themes. The themes are listed by
family, light flavours on the left and dark ones on the right, because each
scheme has a slot of its own; the heading says which one is on screen. A row
is a button: the theme's own `canvas` with a cube each of its main roles, and
the flavour's name, with `selection`, a check mark and semibold when it is in
use. Your own themes come first, with edit, download and delete. `import` and
`editor` are in the title.

The **theme editor** lists the palette and the roles, with the preview and the
contrast verdict in view beside them from 1000 px and the save buttons at the
foot. A role shows its lowest ratio, `✓ 4.53:1 on Raised card`, or every
failure with what it needs; the rest folds behind `+3 ›`.

`data` saves each export format as a file: through the share sheet on a
phone, as a download elsewhere.

**Statement import** ([domain.md](domain.md#statement-import)) is a tile above
the bundle import, with the last five imports and their undo. Choosing a file
opens one sheet: the account; then, only when needed, how the file is read
(value rows over the first three rows of the file); then the review; then the
result, with undo. The review lists the unreadable lines, the closing balance,
the rows still needing a category grouped by description (one choice for each
group, or for all spending or income), and the rows as _new_, _logged_ and
_left out_, 50 at a time. A row is its description and amount, its date and one
menu: skip or include, a transfer, a category. A row found again with another
wording says so. The count and the import button
stay at the foot.

The **accent** is a device preference: `theme` (the palette's own), one of
the palette's eight hues as a swatch, or a typed `#rrggbb`. It moves
`primary`, its container, the dashboard figure and the focus ring, and the
resolver fits contrast as for any palette. A palette that sets its own
`primary` (Graphitefox, Catppuccin and the Allotr palettes) keeps it; the
picker is then shown disabled with a note. The choice is cached with the role
colours, so the plugin paints it before first paint.

## 7. Category icon map

Stored keys (`categoryIcons` in `@allotr/shared`) stay unchanged. The UI
renders these Remix Icon 4.9.1 glyphs (`-line` variants):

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
   that went into savings) and `other` parts, `reservedBills` and `reservedIous`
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
10. **Average day.** Missing: day-to-day spending per day so far. The
    categories report's `dailyAverage` includes bills, so this cycle shows
    how far spending is under or over the even pace instead.
11. **Household name.** The design's "name · household" line is dropped by
    decision: the sidebar shows the logo only.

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

- The harness (`apps/obsidian/harness`, `make e2e`) drives the built plugin
  with Playwright: setup, logging, menus and popovers inside the frame, column
  widths in the bundled fonts, and the phone structure (§2.4).
- Unit and property tests for the chart maths (scales, monotone paths never
  overshoot, whole cubes stay inside the plot), the money formatter, and the column templates per breakpoint.
- `pnpm --filter @allotr/obsidian shots` (after a build) takes pictures of
  every screen and the main overlays of the built plugin, in five sizes, dark
  and light, with a made-up ledger and a fixed clock; `--only`, `--size` and
  `--scheme` narrow it, and `--cube 7` or `--cube 9` sets the cube size. `openDemo` in `apps/obsidian/harness/demo.mjs` opens
  the same page for a script that plays through a change.
- `pnpm --filter @allotr/obsidian shots:readme` (after a build) retakes the
  README's pictures, the theme previews included: the demo ledger, drawn into
  pictures of Obsidian's empty window (`harness/frames`). Run it when a change
  makes them out of date. Never add a frame that has anything left in the app's
  place.
- Synthetic data only.
