# UX audit — why StoryTimeline doesn't feel friendly

This audit is based on 41 screenshots of the sandbox build (`shots/before/`, 1600×900, dark scheme). They cover every window and the main dialogs, menus and modes. The numbers come from those shots and from the code at a8498a2.

Short version: **the features are good, but they are served raw.** Each window shows everything it can do, all at once and all at the same volume. It uses the words its code uses, and it gives the most room to whatever happens to be first in the layout, not to what matters. None of this comes from one bad screen. Nine habits repeat in every window, so fixing screens one at a time would never end. Fixing the habits fixes all of them.

---

## The nine root causes

### 1. The main thing gets the least room

In the timeline window, the canvas is the product. It gets **392 of 900 px (44 %)** of the height (`30-roses-1455`):

| Band | Height |
| --- | --- |
| Title bar | 36 |
| Big header (title, "— StoryTimeline", colour strip) | 86 |
| Gallery / Notes / Data panels | 200 |
| **Canvas** | **392** |
| Minimap | 100 |
| "Jump to year" + "LoD level" bar | 42 |
| Status bar (year, items, px/s, FPS) | 38 |

- With the filter open, the canvas loses another 36 px.
- The panel band is usually empty: "No images in range", "No notes in range" and "Nothing in range" take 200 px to say nothing (`02-timeline-roses`).
- The big header repeats the title the title bar already shows.
- **Mini mode** (`45-mini-mode`) makes it worse. The canvas becomes a 60 px dot rail and the empty panels grow to fill the window.
- **Project list** (`01-projects`): the list spills out of its own box. The last two rows draw over the border, and the bottom-left icons sit on top of them.

**Fix direction:** the canvas takes whatever is left after a slim top bar and a slim bottom bar. Panels are opt-in and remember whether they are open. An empty panel folds itself away.

### 2. The first thing you see is nothing

- **Timelines open on an empty stretch of time.** The Wars of the Roses opens at 1300 with "Visible: 0", but its story is 1400–1490 (`02`). The minimap shows exactly where the content is, and the canvas ignores it.
- The "Jump to year" box says **0** while the status bar says **Current year: 1300**. The two disagree on first open.
- The project list gives each timeline a 60 px row with only its name. There is no author, calendar, item count, last opened date or colour story. Twelve timelines need a scroll, and there is no search.
- **Characters** opens with an empty right half (`09`). Nothing is selected, and the space isn't used to show anything.

**Fix direction:** open on the content (the last place you were, else fitted to the items). Make the Jump box show the current year. Show project metadata and a search. Select the first character, or use the space for an overview.

### 3. Everything is shown at once — no progressive disclosure

- **Relations** (`10`, `51`–`56`): the left sidebar holds a paragraph of explanation for the mode *and* for nearly every control. Chain mode has five paragraphs before the first person picker (`56`). The sidebar scrolls on a 900 px screen.
- **Edit item** (`05`, `06`): the whole form is one wall of equal-weight cards. Title, description, content, date, granularity, level-of-detail chips, tags, characters, stories and chapters all have the same visual weight.
- **Calendar editor** (`07`) exposes its internals as editable fields: FORMAT KEY, STEP FRACTION 0.083333333, pixel sizes and the id.
- **Tags** (`36`) and **Calendar manager** (`23`) show Edit, Delete, View and Export on *every* row, all the time. A list of 20 tags shows 40 buttons.
- **App settings** (`22`) are walls of prose: "grid tick marks rebuild only every 300 px of pan", and a paragraph on Low resource mode.

**Fix direction:** show the common path, and put the rest behind "More options", "Advanced" or a small ⓘ. Row actions appear on hover or focus. Each mode gets one line of help instead of one line per control.

### 4. The app speaks developer, not writer

These are words and numbers from the code, not from the user's head:

| Where | Says | A writer would expect |
| --- | --- | --- |
| Timeline bottom bar | `LoD level: YEARS` | Zoom: Years |
| Status bar | `Pan [400] px/s   FPS: 61` | — (belongs in settings; FPS is for debugging) |
| Timeline settings | Pan Speed (×), Pan Deadzone (px), Keyboard Pan Speed (px/s), Jump Duration (ms), LOD Duration (ms), Default Item Color #000000 | Scrolling: slow ↔ fast, Animations: off / quick / smooth |
| Edit item | a raw id at the top, `MIL CEN DEC YEA SEA MON WEE DAY` chips, granularity `DAYS` / `YEARS` | "Show when zoomed to: Centuries → Days", "Precision: Year" |
| Calendar editor | FORMAT KEY, STEP FRACTION, px, calendar id | month/week names, "Advanced" for the rest |
| Export | "Include internal IDs", ".stlm archive" | "Keep links for re-import", "StoryTimeline backup file" |
| Help | describes buttons by icon shape ("the Funnel", "the Books", "the Ruler") | — the icons need words, see 5 |

### 5. Icons without words

- The timeline's left strip has **16 unlabeled icons** (`30`). Filter, mini, year calendar, tags, mass add, reference, the 6 window links, search, export, help and settings are all glyphs with a hover tooltip. Some are near-identical at 20 px: the three people-ish glyphs for Characters, Relations and Reference.
- The Help modal has to explain the buttons by their *shape* (`41`). That is the tell. The help is also stale: it calls the strip "the row of buttons across the top", but the strip is vertical, on the left.
- **Creating a project** (`20`) is a "+" that turns into an "×", a white text box, a calendar toggle and a ▶ play button. There is no word anywhere saying "New timeline" or "Create".
- The project list's bottom corners hold three bare icons (database, calendar, cog) and a lone "+" (`01`).
- In the database menu (`21`), the labels are 9 px ("Import Database / Export Database / …") and overlap the list rows.
- The Reference dialog (`38`) has two unlabeled icon buttons per row. The Relations toolbar (top right of `10`) has three unlabeled icon buttons.

**Fix direction:** navigation has labels. Primary actions are text buttons ("New timeline", "Create"). Icon-only buttons are kept for universal glyphs (×, ⋯, ‹ ›) and always have a tooltip.

### 6. No single visual language

- **Type:** Serif (project list, data panel headings, underlined), sans (chrome), italic (empty states, the author line, hints) and monospace (data path) all mix, often on one screen. The timeline data panel uses underlined serif headings next to sans UI (`30`).
- **Case:** UPPERCASE letter-spaced headers (GENERAL / CANVAS / OVERLAYS / PANELS, KINDS, EVENT), Title Case ("Show The Route On The Grid", "As Of Year", "Rows By Generation", "Side Circles") and sentence case all appear side by side.
- **Buttons:** Save is **green** in timeline settings (`35`), **purple** in the edit form, and **blue** in the calendar editor (`07`). Cancel shows its key ("Cancel [Esc]") in one place and nowhere else.
- **Colour:** the project list hardcodes an olive `#79876b` with a purple `#762f69` hover, which exist nowhere else. The splash title is a gold-to-green gradient. The filter bar is dark green. The theme tokens exist (`--app-*`), but half the code bypasses them.
- **Motion:** the new-project "+" wiggles, and the rest of the app is still.

> **Correction, 1 October (D-29):** the project list's olive and purple, its gradient title, its serif and its animations are that page's identity, by your call. They aren't faults to even out. Its real bugs were the overflowing rows and the failures that went unexplained, and both are fixed inside the original look.

### 7. Light native controls in a dark app (a migraine-rule violation)

White or light boxes flash up in:

- the project name input and calendar toggle (`20`)
- checkboxes in App settings, Export, Reference and Relations (`22`, `39`, `38`, `51`)
- the radios in Timeline settings (`35`)
- the range sliders in Relations and Edit item
- the year inputs in the character form (`50`)

Each one is a small brightness jump on a dark screen. The house rule is dark-first with no white flashes. The cause is a single missing line: nothing sets `color-scheme: dark`, and no shared style exists for form controls. So every window gets the browser's light defaults unless it restyled that control itself.

### 8. Text too small and too dim to read

The "dim" text colour `--app-text-dim` is `#4a6080` on `#0f172a`. That is a contrast ratio of **2.8 : 1**. WCAG asks 4.5 : 1 for body text and 3 : 1 even for large text. This colour is used for all the explanatory hint text, the empty states, the title bar's secondary text (`#3d5166`, about 2.3 : 1) and the Relations hints. So the help the app does offer is the hardest text on screen to read.

Other text is too small:

- 9 px labels in the database menu
- Sociogram and genogram names at roughly 6–7 px (`52`, `54`)
- matrix names rotated at 8 px (`51`)

### 9. Settings live where the code needed them, not where you'd look

- **"Second year numbering"** (show a second year count, e.g. regnal years) is inside the *Reference timeline* dialog (`38`). It is a display setting of this timeline.
- **Keyboard scroll speed** appears twice: as the "Pan [400] px/s" box in the status bar, and as "Keyboard Pan Speed (px/s)" in timeline settings. Both edit the same `KeyboardPanSpeed` value.
- **FPS** is permanent status-bar furniture.
- **The actions menu** (`33`, ⋮ at the top of the strip) holds three unrelated bulk tools: hidden time ranges, shift all items, set visibility of all items. They are in uppercase, and there is no hint of what they do before you click.

---

## Per-window notes

| Window | Shot | What's wrong (beyond the root causes above) |
| --- | --- | --- |
| Project list | 01, 20–23 | ~~Title gradient~~ (identity, see the D-29 note above); rows overflow the panel (fixed); name-only rows; creating can take up to three separate modals in a row (author reminder if no author is remembered, then the calendar picker if the toggle is on, then create) |
| Timeline | 02–04, 30–45 | Opens off-content; Jump box shows 0; card titles cut at a fixed box width ("York is made…", "Castillon: Fr…", 6 of 11 cards truncated at 1455); the picture card's text overlaps its image; Mara's light paper canvas under dark chrome; the "Jump to year" button uses a redo arrow |
| Type picker | 43 | **Good** — a clear list with icons, names and key hints. This is the house style to copy |
| Search panel | 14 | **Good** |
| Context menu | 44 | Mixed: coloured "Distance – From / To" text, "Special ›" is vague |
| Edit item | 05, 06 | Red EVENT badge and id in the header; Title / Description / Content trio unexplained; level-of-detail chips cryptic; wall of cards |
| Calendar editor | 07 | Internals as fields; blue Save |
| Year calendar | 08 | Works; busy |
| Characters | 09, 50 | Empty right half; "dead" as a subtitle on every row; State and Gender are free text with no suggestions; UPPERCASE labels; white year inputs; the action bar mixes Save/Delete with navigation (Relate, Their timeline, Family tree) |
| Relations | 10, 51–56 | Seven mode buttons in a 2-column grid; paragraphs everywhere; overlapping labels (arc, 10), tiny labels (matrix, genogram, sociogram); Title Case labels; chain mode says "Pick two people" while one is already picked |
| Map | 11 | Title shown twice; a place popover covers the map; about 12 small controls in one corner cluster; a white border round the scan |
| Map cast | 12 | "Waiting for the map…" as a bare line when opened on its own |
| Archive | 13 | Long line lengths and loose spacing; otherwise sound |
| Settings (timeline) | 35 | Developer units; UPPERCASE tabs; white radios; green Save next to "Cancel [Esc]" |
| Tags | 36 | Always-on Edit/Delete |
| Mass add | 37 | Decent |
| Reference | 38 | Holds a misplaced display setting; white checkbox; icon-only row buttons |
| Export | 39 | White checkboxes; jargon |
| Help | 41 | Stale ("across the top"); describes icons by shape |
| Shortcuts | 42 | Fine, dense |

## What is already good (keep it)

- **The type picker** (`43`) and **search panel** (`14`) are the style the rest should reach: one clear surface, big targets, text labels, key hints right-aligned and quiet.
- The **dark navy base** (`#0f172a` family) and the **indigo accent** are calm and work. The palette does not need replacing, only enforcing.
- **The minimap** is a genuinely useful overview.
- **Chord and arc views** are handsome; they need readable labels, not a redesign.
- **Keyboard coverage** is excellent (a full shortcut registry with F1/F2 help). It only needs surfacing in the UI: shortcut hints in tooltips and menus.
