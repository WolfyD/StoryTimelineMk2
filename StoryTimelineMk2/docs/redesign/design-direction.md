# Design direction — the rules, what landed, what waits for your answers

This is the synthesis of `ux-audit.md` (what was wrong and why) and decisions D-8 to D-29 (what was done about it). Read it before any further UI work. The shots in `shots\before\` and `shots\after\` share their ids, so `before\30-roses-1455.png` and `after\30-roses-1455.png` are the same view, before and after.

Short version: **the foundation and the timeline window are redesigned; every other window is proposed, not touched.** The project list was redesigned and then put back at your request, with its bugs fixed inside its own look. Everything from here on waits for the answers at the end.

---

## 1. The ten rules

Each of the audit's nine root causes became a rule. The tenth is the lesson from the project list.

| # | Rule | From | Where it is already applied |
| --- | --- | --- | --- |
| 1 | **The main thing gets the room.** Chrome is slim bands with one job each; panels are opt-in and remembered; an empty thing folds away. | Root cause 1 | Timeline: header as tall as its title (slim by setting) · overview 80 · status bar 36, down from 220 px (D-12, D-43); Panels in ⋯ with Shift+P (D-19, D-42); the overview band goes in low resource mode (D-23) |
| 2 | **Open on content.** Where you left it, else fitted to the items; what the screen says about "where am I" is one number, not two. | Root cause 2 | `last_view` per timeline, first open on the middle event (D-18); the Year box (D-21) |
| 3 | **Common path first.** Daily things take one click; rarer ones sit behind ⋯ with their names and keys in sight; row actions appear on hover or focus; one line of help per mode, not one per control. | Root cause 3 | The ⋯ menu (D-14); the three small dialogs that replaced the Actions popover (D-17); what sits on the sidebar is yours to pin (D-42) |
| 4 | **The writer's words.** No code words (LoD, px/s, ms, FORMAT KEY) and no developer gauges on screen; measurements become choices (slow ↔ fast; off / quick / smooth). | Root cause 4 | − Months + and "340 items · 37 in view" (D-21); frame rate opt-in (D-22); Reading view, not Mini mode (D-20); the Help rewrite (D-25) |
| 5 | **Words with icons.** Navigation is labelled; primary actions are text buttons; icon-only is for universal glyphs (×, ⋯, ‹ ›) and always has a tooltip. | Root cause 5 | The 76 px sidebar with a word under every icon (D-13, D-42); New item and Search on the status bar (D-12, D-43); Filter on the sidebar with its count (D-42) |
| 6 | **One language, inside each window's identity.** Shared foundations (`.btn`, two typefaces, one size scale, sentence case) where a window has no character of its own. A window with a deliberate look keeps it, and its usability is fixed inside it. | Root cause 6, corrected by D-29 | `.btn` (D-10) and the typefaces (D-11) in the timeline window and a few dialogs; the project list kept as it was (D-29) |
| 7 | **Dark-first, from the theme.** Native controls take the theme's `color-scheme` and `accent-color`; nothing white ever flashes up. | Root cause 7, the migraine rule | `color-scheme`, `accent-color`, `:where()` field styles, one focus ring (D-9), app-wide |
| 8 | **Readable.** Hint text at 4.5 : 1 or better; nothing under 11 px. | Root cause 8 | The greys (D-8): hint 2.8 → 5.5 : 1, title-bar text 2.3 → 5.1 : 1, saved themes included; the 5 px splitters and status bar in the app's colours (D-23) |
| 9 | **Settings where you would look.** A display setting lives with display settings; one value has one home. | Root cause 9 | The pan-speed box went; Keyboard Pan Speed stays in settings (D-21); frame rate under Performance (D-22) |
| 10 | **Ask before restyling.** A window's colours, type, motion and layout may be its identity. Fix bugs inside the look; propose a restyle with a before/after shot and wait. | D-29 | This document |

A standing rule that predates the audit and governs everything above: **panels, tooltips and menus stay on screen** (`placeTip`, `useMenu` — D-16, D-23).

---

## 2. What landed

| Area | What you will see | Decisions | Compare |
| --- | --- | --- | --- |
| Foundation | Hint text you can read; dark checkboxes, radios, selects, sliders and date pickers in every window; one focus ring; one button system where the shared buttons are used | D-8, D-9, D-10, D-11 | `22-*` (app settings), `35-*` (timeline settings), `38-*`, `39-*`, `50-*` (the year boxes) |
| Timeline window | Header (the old big title, or slim) · sidebar · status bar with New item and Search; the ⋯ menu with a pin on every row; Arrange sidebar… by drag; the four windows pinned by default; the three dialogs; opens where you left it; Panels (Shift+P); Reading view; the Year box; "340 items · 37 in view"; − Months +; frame rate opt-in; the 80 px overview | D-12 to D-23, D-42, D-43 | `02-*`, `30-*` to `45-*`; `33-*` is the Actions popover and its replacement |
| Words | Help rewritten for the new layout; "Toolbar Title: Title and author / Title only / Hidden"; shortcut names; the dialog Close tooltip; the Archive's empty hidden-years hint | D-25 | `41-*`, `42-*` |
| Project list | The original look, with the list scrolling inside its box, every failure explained in the page's own dialog, and a taken name explained and kept in the bar | D-29 | `01-*`, `20-*`, `21-*` |
| Counts | One `plural`, one item count everywhere; Shift and Visibility report the status bar's number | D-28 | — |

The redesign of the project list that was taken out again is kept whole in `attic\landing-redesign.patch`.

### What the timeline window is now, in one paragraph

Across the top, the header: the title large with the author under it, as it always was (or a slim bar, or no title, by the Toolbar Title setting), and ⋯ at its right. Down the left, the sidebar: Timeline and Filter (with the count of rules that hide items) at its head, Help and Settings at its foot, and between them whatever you have pinned, in your order — Characters, Relations, Map and Archive until you change it; an open window lights its button. Along the bottom, where you are and what you do most: a Year box you can type into, the item count in words, New item in the middle, Search, and − Months + for the zoom. The canvas takes everything else. The ⋯ menu holds the project's windows (Characters, Relations, Map, Archive), then Tags…, Add many items…, Year calendar, Reference timeline…, Export…, Reading view, Panels, then the three commands that change every item, each with its key and a pin that puts it on the sidebar; Arrange sidebar… is its last row. One command catalogue drives the sidebar, the menu and the keyboard, so a button and its key cannot drift apart (D-15, D-42).

---

## 3. Proposed, not done: the other windows

These follow from the audit's per-window table and the ten rules. **None of them is in the worktree.** Each stays inside its window's present look unless marked *ask*, which means it would change something that may be identity.

| Window | Proposal | Rule |
| --- | --- | --- |
| **Project list** | Inside the original look: a search box when there are more than ~8 timelines; author, item count and last-opened under each name, in the list's own serif; create in one dialog (name, author, calendar) instead of up to three in a row; open the new timeline after creating it. *Ask* — question (b). | 2, 3 |
| **The dialogs the list opens** (delete, duplicate, export, three imports, calendar manager, tags) | They carry the new look and wording from before D-29. Keep, or return them to the page's style too. *Ask* — question (a). | 6, 10 |
| **Edit item** | Group the wall of cards into three sections, first one open: *What* (title, description, content, with a line under each saying what it is for), *When* (date, precision, and "Show when zoomed to: Centuries → Days" in place of the MIL CEN DEC chips), *Who and where* (characters, stories, chapters, tags). The red EVENT badge becomes a quiet type chip; the id moves under "More". | 3, 4 |
| **Calendar editor** | FORMAT KEY, STEP FRACTION, pixel sizes and the id go behind "Advanced"; month and week names stay in front; Save on the shared primary button. | 3, 4, 6 |
| **Characters** | Open with the first character selected, or use the right half for an overview (count, living at the current year, recent). "dead" under every name becomes the dates ("1422–1461"). State and Gender get suggestions from the values already used. Save and Delete sit apart from Relate / Their timeline / Family tree. Labels in sentence case. | 2, 4, 5 |
| **Relations** | The seven mode buttons become one labelled strip; each mode gets one line of help, and the paragraphs move to a ⓘ. Matrix, sociogram and genogram names at 11 px or more, with overlap handled by hover reveal. Chain mode's text follows its state ("Pick the second person"). Sentence case. | 3, 5, 8 |
| **Map** | One title; the place popover placed by `placeTip` and closed by a click outside; the corner cluster of ~12 controls becomes a labelled toolbar like the timeline's. The white border round the scan: *ask*, it may be the look. | 1, 5, 10 |
| **Map cast** | "Waiting for the map…" becomes a sentence and a button that opens the map. | 2, 5 |
| **Archive** | Lines capped at about 70 characters; rows tighter. Otherwise sound. | 8 |
| **Timeline settings** | Writer's choices in place of units: Scrolling slow ↔ fast, Animations off / quick / smooth; tabs in sentence case; Save on the shared primary button. The radios are already dark (D-9). | 4, 6 |
| **Tags, Calendar manager** | Edit / Delete / View / Export appear on hover or focus; a ⋯ per row for keyboard and touch. | 3 |
| **Reference timeline** | "Second year numbering" moves to Timeline settings → Display. The two row buttons get labels. The checkbox is already dark. | 5, 9 |
| **Export** | "Keep links for re-import" and "StoryTimeline backup file (.stlm)" in place of the jargon. | 4 |
| **Context menu** | "Special ›" named for what it holds; the coloured Distance text becomes plain rows. | 4 |
| **Year calendar, Shortcuts, Mass add, Type picker, Search panel** | Leave alone. The last two are the house style the rest should copy. | — |

Order, if you say go: Edit item and Characters first (the two windows a writer is in most after the canvas), then Relations' labels, then Timeline settings' words. Each one is a day of work with its tests, none needs a schema change (D-5), and each gets a before/after shot pair before it is called done.

---

## 4. What I learned from the project list

I read the page's olive, purple, gradient title and serif as inconsistencies and evened them out. You read them as the app's face, and you were right that the result was generic. The usability bugs on that page were real, and they are fixed; the restyle was not wanted, and it is gone. From here on, rule 10 applies to every window: usability inside the look, and a question before a restyle. It is also saved as a standing note for future sessions.

---

## 5. Open questions

These are the calls only you can make. They are repeated in the final report.

- **(a)** The dialogs the project list opens kept the new look and wording. Keep, or return them to the page's style?
- **(b)** Inside the original look: bring back search, item counts, a last-opened mark, open-after-create, and one create dialog?
- **(c)** Do the other windows that took the shared foundations (readable greys, dark controls, `.btn` in the few dialogs that use it) feel too generic anywhere? Name the window and it goes back.
- **(d)** The + bar's name box is dark now (from D-9), where it was white, and the calendar chip beside it is still light. Dark, white, or both the same?
- **(e)** The data-folder copy now refuses a target that already holds a database (D-34). Would you rather it asked?

**Answered 2026-10-03.** The window these questions call the project list is the landing page; that is its name from here on.

- **(a)** The dialogs stay as they are.
- **(b)** On the landing page: a search once there are more than five timelines, the item count on hover, a last-opened mark, and a new timeline opens as soon as it is made. The create flow stays as it is; no single create dialog. Built as D-55.
- **(c)** Fine for now; anything that feels off will be named when it is met.
- **(d)** The name box matches the theme, which is the right way to say it. The calendar chip now does too, and its calendar carries a tick when it is on. Built as D-56.
- **(e)** It asks. The writer is warned and the choice is theirs. Built as D-57.

---

## 6. How to judge it

1. Start the sandbox as the README says and open <http://localhost:5180/index.html>.
2. Open *The Wars of the Roses*. It should open on its events, at the Years zoom with about twenty in view, not on an empty stretch; the toolbar, rail and status bar are the redesign.
3. Press ⋯ on the toolbar, then Esc. Press G, type 1485, Enter.
4. Put `shots\before\30-roses-1455.png` and `shots\after\30-roses-1455.png` side by side.
5. Open the project list, then any character's form (Characters → a row): the year boxes and the checkboxes should be dark everywhere.
