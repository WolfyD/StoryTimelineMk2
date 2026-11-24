# StoryTimelineMk2 — Backlog

Grouped by size, not by number: BL numbers are permanent and a new item always gets the next
free one whatever group it lands in. Move an item between groups by moving its section.

Signing and distribution (BL-69 Microsoft Store, BL-70 SignPath) live in
`BACKLOG_SIGNING.md` — a separate track, picked up separately.

---

# Small

Left over from the 1.0.3 pass and not tied to a version. Finished items are under Done.

## [BL-66] Reference timeline — read-only window or underlay

**Status:** Step 1 done for 1.0.3 (2026-09-20): `ReferenceTimelineModal` (strip button + `R`)
sends `OpenTimeline { id, readOnly: true }`; `f_Timeline.ReadOnly` → `&readOnly=1` / `SetTimelineId`
payload → `store.readOnly`, which hides every add / edit / delete affordance (strip, context
menus, boundary flags, item view Edit, note input), routes Shift+click / Edit to the view popup,
keeps filters and the distance tools, skips the update check and window-state persistence, and
never steers the active timeline's year calendar. Host: `FormClosing` returns early while another
visible `f_Timeline` is open, and a read-only window skips `NotifyTimelineClosing`.
Step 2 done for 1.0.3 (2026-09-20): `store.reference` (`loadReference` / `clearReference`,
session-only) → `TimelineCanvas.referenceLayer` (ghosts at 0.4 under grid + items, active time→x
mapping + display-only `shift`, own lanes/caches, no filters / minimap / mini mode, Alt+click →
`viewReferenceItem` → view-only `TimelineItemViewModal`, plain / right-click inert), a
"Reference — <title>" section in `TimelineDataPanel`, calendar-mismatch warning (never blocks) and
Remove in `ReferenceTimelineModal`, tool-active Reference button on the strip.
Step 3 done for 1.2.0 (2026-09-23): ghosts now pack around the active timeline's lanes instead of
hiding underneath its items (`getAssignedLane` takes a read-only `avoidLanes` map, so the active
pass packs exactly as before); a real age drawn over a reference age gets diagonal slits in the
ghost's color across the overlapping stretch only (`refStripeLayer` in `TimelineCanvas`); and the
chosen reference plus its shift are remembered per timeline in `misc_settings`
(`reference_timeline`, restored by `loadTimelineData`, dropped with a message in the modal when it
will not load). Not done, by decision: ghost pictures are still frames without images; no locate /
pulse for reference items.
Also in this modal since 1.2.0 (2026-09-26), but not part of BL-66: **Second year numbering**, the
active timeline's own display-only year offset (BL-41). It sits outside the `v-if="store.reference"`
block — it is worth having with no reference loaded — and is the reason the modal's "Shift by N
years" styling (`.rt-shift`) is now used twice.
Since the 1.2.0 timeline-window redesign (2026-10-01): the strip button is gone — the modal opens
from the toolbar's ⋯ → **Reference timeline…** (still `R`), and that row is ticked while an
underlay is drawn instead of the strip button lighting up.

Writers often need a second timeline for reference while working in one. New activity-strip icon
**Open reference timeline** (and `R`): a modal lists the other timelines and offers two ways to
open the chosen one.

### Step 1 — read-only window

A second `f_Timeline` opened with a `readOnly` flag (URL param → `TimelineApp`): no add / edit
affordances, no drag, no context-menu add, items open in the view popup only. Host fixes needed:
`F_Timeline_FormClosing` must not return to `f_Main` / prewarm while another timeline window is
still open, and `NotifyTimelineClosing` must only close the closing window's own children.

### Step 2 — underlay

The reference timeline's items are drawn on their own Konva layer under the active timeline's
items, semi-transparent, through the active timeline's time → x mapping (so hidden ranges and
zoom apply to them too). Rules:

- Different calendars are **allowed**, with a warning in the modal that the data may come out
  misaligned (different year lengths, week structure, year 0). The user decides — they may only
  use the Years LOD, or have near-identical calendars.
- Optional **shift by N years** in the modal: display-only offset applied when opened, never
  saved to the reference timeline.
- Reference items ignore the active timeline's filters and are not on the minimap.
- Hover shows the tooltip; `Alt`+click opens the item in the view popup (never the edit window).
- The data panel gets a separate **Reference** section below the active timeline's data.
- Closing the underlay = a button in the strip icon's flyout / the same modal.

---

## [BL-86] Cancelling settings throws the changes away without asking

**Status:** Done 2026-09-26 for 1.2.0. One snapshot, one guard, four close paths — Cancel, the X,
Escape and the backdrop all route through `requestClose()`, which compares `local`, `localLayout`,
`swatches` and `defaultLodMask` against a snapshot taken at the end of `onMounted` (after the async
swatch / LOD-mask load lands, or the modal reads dirty the moment it opens) and shows the same
`ConfirmModal` the item editor uses. Save still emits `close` directly — saved is clean. Four tests
in `TimelineSettingsModal.test.ts`: one per close path, one for *Keep editing*, one proving a swatch
edit counts. App Settings left alone, as noted below.

`TimelineSettingsModal` edits a `local` draft and writes it only on Save; Cancel, the X and the
backdrop all go straight to `emit('close')` (`TimelineSettingsModal.vue:374`, `:385`, `:1015`), so a
panel's worth of deliberate changes vanishes without a word.

Every other modal holding unsaved work already asks. `EditItem.vue` compares a snapshot (`isDirty()`
at `:379`) and shows a `ConfirmModal` — "Discard changes? / Keep editing" — and `MassAddItemsModal`
does the same for its queue. Same treatment here: snapshot `local`, `localLayout`, `swatches` and
`defaultLodMask` when the modal opens, compare on every close path, and only then let it go.

App Settings needs nothing: every control there saves the moment it is touched, so there is no draft
to lose. Say if that was the dialog meant.

---

## [BL-87] A second editor cannot open while one is already up

**Status:** Done 2026-09-26 for 1.2.0. **Take over the window, but ask first** — the user's call, and
it needed no new bridge action: `ReopenWithParams` already pushes `LoadItem`, and `EditItem.vue`
already had `isDirty()` and a `ConfirmModal` for the X. So `handlePushMessage` now gates `LoadItem`
on `isDirty()`, parking the payload in `pendingLoad` and reusing that same modal with takeover
wording ("Open the other item?" / *Discard and open* / *Keep editing*); `discard()` applies the
parked payload instead of closing when one is set. Clean, it loads with no prompt as before. The C#
side stops throwing: `Show(owner)` only runs when the form is not `Visible`, and a visible one is
re-pointed at the requesting timeline (`Owner`) and activated. The prompt lands in the editor,
which C# has just brought forward, so it is on the window holding the work.

The browser build needed nothing: `openPopup` reuses the named `storytimeline-edit-item` window
with `location.replace`, which fires the `beforeunload` guard `warnIfDirty` already registers there.
Two tests in `EditItem.test.ts` — a `LoadItem` push over a dirty form and over a clean one.

`HandleOpenAddEditItemWindow` ends on `addEditItemWindow.Show(_parentForm)`
(`Bridge/MessageRouter.cs:313`). `Form.Show(owner)` throws `InvalidOperationException` — *"Form that
is already visible cannot be displayed as a modal dialog box"* — when the form is already visible,
and `f_AddEditItem` is a singleton that is never truly closed (`OnFormClosing` hides it). So opening
an item while an editor is up gets the backend error dialog instead of an editor. The
`ReopenWithParams` on the line above has already run by then, so the window behind that dialog is
showing the *new* item's parameters.

The line itself is a small fix: when the form is already visible, skip `Show(owner)` and go straight
to `Activate()` / `BringToFront()`. What needs deciding first is what a second editor should *mean*,
because the singleton can only ever show one item:

- **Take over the window** — what `ReopenWithParams` already does. But it re-navigates in place, which
  walks straight past `EditItem.vue`'s own "Discard changes?" guard and drops whatever was half-typed.
- **Refuse with a message** and bring the open editor forward instead.
- **Allow a real second window**, which means `f_AddEditItem` stops being a singleton — the largest of
  the three, and it gives up the pre-warm that makes the editor open quickly.

---

## [BL-85] The snap and the ruler disagreed with the grid

**Status:** Done 2026-09-25 for 1.2.0. One shared `snapToTick`, a per-year label-gap walk in
`gridTicks`, and a second row for the year number. 847 unit tests, 34 ruler E2E.

Fallout from BL-44, off two screenshots: the seasons rung had a bare `-1` wedged between "Winter"
and "Spring", the weeks rung had `W53` and the year printed on the same pixels, and the hover line
sat between ticks rather than on one.

**Two separate bugs, one cause.** BL-44 moved the grid's sub-year ticks onto the calendar's own
boundary days. They are not evenly spaced -- a 365-day year's last week is one day long, and a
calendar's seasons need not be the same length -- but three places still treated a rung as an even
lattice of `stepFraction`.

**1. The snap rounded to the lattice.** `Math.round(raw / step) * step` lands between ticks, and the
miss grows across the year: at WEEKS on 365 days the lattice step is 7.019 days against an actual 7,
so by the last week it is a full day out. `snapToTick(absolute, formatKey, cfg, stepFraction)` in
`timelineLayout.ts` walks the boundary days of the year the position falls in, plus day 0 and the
year's far edge, and returns the nearest. A rung the calendar cannot place -- decades up, or a custom
level it has no days for -- still rounds to the lattice, because up there the lattice *is* what the
grid draws. Both canvas call sites go through it (`updateCursor`, `resolveTimeAtPos`); Shift still
frees the cursor.

**2. Nothing measured whether a name fitted.** `GridTick` gained `showLabel` and `GridTickOptions`
gained `labelGapPx`: the renderer owns the number because only it can measure text in the timeline's
own font, and the walk in `gridTicks` decides from it which ticks keep their name. A dropped name
keeps its mark, so nothing moves.

The walk restarts at every year boundary and runs **before** the viewport prune, which is the whole
design: decide it from what is on screen and the names blink in and out as you pan, because the tick
the walk starts from keeps changing. A tick's answer now depends on the calendar and the zoom and
nothing else. There is a test that sweeps `centerTime` across three years and asserts no tick ever
changes its mind.

The gap itself: angled, two 45-degree labels clear each other once their baselines are a line height
apart *measured across the slant*, which is a horizontal gap of `lineHeight * sqrt(2)` -- about a
fifth of what the same names need side by side, and most of why BL-82 is worth having. Plain, it is
the widest name the rung can print, measured once per calendar. A sub-year formatter prints the unit
without the year ("Summer", "W50", "14 Dec"), so one year of boundary days is every label the rung
has; taking the widest of those rather than what is on screen is the other half of the pan stability.
Cached in a `WeakMap` keyed on `store.calendarConfig`, which is a Pinia computed -- edit the calendar
and the store hands out a new object, and the stale measurements go with the old one.

**The year number gets its own row.** User's call, from the two options they offered. It is the label
most likely to be crowded -- day 0 falls wherever the calendar puts it, which on the standard
calendar is thirty days after Winter opens -- and the one nobody wants to lose. On a second row
neither label has to give. Plain only: angled, the names already lean clear, and a second row would
drop the year out of the band the ruler reads as. Year ticks never take a turn in the gap walk.

`timeline-ruler.spec.ts` measures the lean against the base row rather than against whichever row the
plain ruler used for that label, and a new test asserts across all three calendars that no year
number shares a row with a unit name.

**Follow-ups, same session.** Angled, the overlap came back: every label leans the same way, so
dropping the year a row slides it along the slant instead of clearing it, and the year was also
exempt from the gap walk. `yearGapPx` is the fix -- the year claims its slot before the walk starts
rather than taking a turn in it, so a unit name has to clear the year boundary on either side as well
as its own left-hand neighbour, and the unit name is the one that gives way. 0 in plain mode, where
the year has its own row and crowds nothing; the year's own font size in angled mode. Year first, as
asked.

`TimelineNonYearTicksSmaller` now carries all three of the differences rather than tick height alone:
sub-year names print at 85% of the base size (floor 7px) and a year's mark on a sub-year rung gets an
extra pixel. The extra pixel is deliberately not applied on a rung of nothing but years, where it
would just thicken the whole ruler. The label gap is measured at the unit size, which is right because
every label the gap governs is a unit name -- the year is never dropped.

The lean flipped to north-west/south-east: `rotation: 45` with the text starting on its own tick and
running away down-and-right, which is the direction a slanted axis is usually drawn and what was
actually wanted when "45 degrees" was agreed. It also drops the `LABEL_LEAN` offsets, since the origin
is now the tick itself.

ponytail: linear scan of one year's boundary days per tick and per snap -- only a calendar with a
five-figure year length would feel it, and `sorted` would bisect. The whole-year rung still names
every tick unconditionally; BL-80 gives it 130-300px between ticks and its labels are short, so
nothing has ever collided up there. Both named in the source.

**Not fixed, same root cause:** `EditItem.vue`'s `findBestSubYearLod` still asks which rung can
express a stored date by rounding to `stepFraction` within 25% of a step, so a date on a real
boundary day can be shown a rung finer than it needs -- day 335 of the standard calendar is exactly
Winter, but tests as a December date. Cosmetic, and a different question from "where is the nearest
tick", so it is not the same function.

---

## [BL-84] Panning got slower the more you wrote

**Status:** Done 2026-09-25 for 1.2.0. Two hoists; pan cost per frame went from super-quadratic in
item count to linear, 20x faster at 1000 items. Layers mount on demand as of 2026-09-26, halving the
canvas memory a timeline window holds.

Found while checking BL-83 for a regression. There was none -- angled labels and calendar bands cost
nothing measurable -- but the check turned up a much older problem underneath.

Measured with `Frontend/src/test/e2e/pan-perf.spec.ts`, which drives the real drag handler
(`applyPan` runs synchronously off a window `mousemove`, so a burst of synthetic moves in one
`evaluate` times the whole pan path uncapped by refresh rate). It is skipped unless `PERF=1`, because
a timing number on a shared machine is not something to fail a build over.

| items | before | after |
|-------|--------|-------|
| 1 | 0.20ms | 0.20ms |
| 100 | 11.20ms | 3.40ms |
| 400 | 133.50ms | 13.90ms |
| 1000 | 722.60ms | 36.80ms |

400 items was 7 fps. Two hoists, no algorithm changes:

1. `renderItems` called `getBoundaries()` once per item, and each call ran two `Array.find` scans
   over the reactive `store.items` -- a thousand items meant two million proxy reads a frame for two
   numbers that cannot change inside one render. Hoisted above the loop. The `if (typeId !== 8 &&
   typeId !== 9)` wrapper went with it: the line above already `continue`s on both.
2. `getAssignedLane` rebuilt the locks array inside the lane search, so a crowded canvas copied
   every lock on it once per lane attempt per item. Computed once per call. Safe because the only
   write is step 4 and the one read after it filters on `lock.isCenterOut`, which an item's own lock
   can never satisfy for itself.

Scaling is linear afterwards (4x the items costs 4.1x, 10x costs 10.8x), so what is left is per-item
render work rather than another quadratic.

ponytail: stopped at linear. 1000 items is 27 fps, and the remaining cost is spread across node
building and Konva draws rather than sitting in one hot loop -- cutting it further means culling
off-screen items before they are built, which is a real project and not a hoist. Deliberately not
done: caching `getXFromTime` per frame inside the collision loop. It was the third candidate, and
after these two it no longer shows.

### Follow-up: eight layers, four of them idle

Konva was warning that the stage had eight layers against a recommended three to five. Nothing had
regressed -- an earlier pass took it to five, and the reference underlay (BL-66), its age slits, and
the character lifeline (BL-15) each added one since -- but the warning was pointing at something real
underneath it, and it was not draw time. A layer holds two canvases sized to the whole stage, a scene
canvas at display pixel density and a hit canvas at 1:1, and neither `visible(false)` nor `remove()`
hands either back: only sizing them to nothing does. A window that never opens a reference timeline
was carrying four layers it had no use for, forever.

Four of the eight are conditional, so `syncLayers` in `TimelineCanvas.vue` now mounts exactly the ones
a window wants and sizes the rest to 0x0. Two things made it more than a pair of `add`/`remove` calls:

- **Stacking is DOM order, not `zIndex`.** `Container._setChildrenIndices` assigns `child.index` and
  requests a draw; it never reorders the canvas elements, and `Stage` does not override it. So
  `layer.zIndex(n)` renumbers without restacking, and mounting one layer means re-adding the whole
  stack in order. `Stage.add` sizes the layer and redraws its children on the way, which is also what
  brings a parked canvas back -- `remove()` leaves children alone.
- **A layer that does not listen still gets a hit canvas.** `Layer.getIntersection` bails on
  `isListening()` before it reads one, so `uiLayer`, the lifeline and the age slits were each holding
  a full-stage buffer nothing would ever look at. `Stage._resizeDOM` re-inflates it on every stage
  resize, so `dropDeadHitCanvases` is idempotent and runs again after one.

Measured on a live 1232x272 stage: 8.9 MB of canvas where all eight mounted would be 20.5 MB, and the
3.8 MB hit total confirms `uiLayer`'s is gone. A 1920x1080 window at 1:1 goes from roughly 130 MB to
under 60, and the scene half of that doubles in each direction on a scaled display.

`Frontend/src/test/e2e/canvas-layers.spec.ts` pins both halves of the Konva contract this rests on:
four layers on a plain window, and DOM order matching layer order -- the assertion that fails the day
someone swaps the re-add for a `zIndex()` call. It has to be an end-to-end test, because happy-dom has
no 2d context and so no stage to count.

Fixed on the way: **the labels-on-top setting needed the window reopened.** The grid/item swap was
read once, during stage assembly. The stack is rebuilt from the setting now, so it takes immediately.

**The warning is not gone in every window, and that is accepted.** Konva's `MAX_LAYERS_NUMBER` is 5
(`Stage.js:9`) and it warns above it. A plain window rests at four and a character window at five, but
a window with a reference timeline drawn underneath reaches six -- ui, reference, grid, item, the age
slits, boundary -- and warns. The memory this section is about is handled either way; the warning is
cosmetic. Getting back to five means folding the age slits into the boundary layer as a Group that
compensates for the pan offset, which is a fair amount of fiddly work for a console line. Left.

ponytail: parked on the condition that is stable, not the one that is true. The lifeline stays mounted
for as long as a character is in focus, on screen or not -- unmounting it as the wave scrolled past the
edge would rebuild the stack mid-pan, which is the one thing this must never cost.

---

## [BL-83] Settings that read as one set

**Status:** Done 2026-09-25 for 1.2.0. Four tabs, eleven colors split into swatch + opacity, three
dead rows gone, two built-in presets renamed, schema step 21.

The timeline settings modal had grown a row at a time for as long as the canvas has, and it showed:
the same kind of thing was named three ways, controls of different types did the same job, and two
of the rows did nothing at all. This was a pass over the whole panel, not a feature.

### Follow-ups, same session

- **The opacity sliders were percentages of a byte.** Alpha is stored as the hex channel, and a
  percentage cannot address it: `#ffffff10` is 6.27%, which stored 6 and came back `0f`, so every
  save drifted a step. Worse, the calendar bands live at 2-6% and all four therefore pinned to the
  far left of the track with one nudge left before zero. The sliders now run 0-255 on the channel
  itself: nothing is rounded, and those bands have sixteen usable notches instead of four.
- **Every slider in the app takes a right-click.** A slider is a lossy way to reach an exact number,
  and a 0-255 track a couple of hundred pixels wide makes single steps a fight with the mouse. Right
  -clicking any `input[type=range]` opens a number field over it; Enter commits, Escape cancels, and
  the range input clamps whatever is typed to its own ends. Delegated from the one listener
  `installNumberInputStepping` already puts on all six entry points, so there is nothing at the call
  site and future sliders get it for free. Six tests.
- **The ruler's names got a halo.** They are the only canvas text with nothing behind them -- every
  other label sits on a box fill or a Tag -- so a calendar band the same brightness as the label
  swallowed it. `textHalo` in `canvasTheme.ts` picks the direction from the label colour's luminance,
  which is why it needs no setting: a light label wants a dark halo and there is no third answer.

---

### What the audit found

- **The now line and the hover line disagreed about everything.** The hover line's style was a free
  text box; the now line's was a dropdown. The hover line had a width; the now line's was hardcoded
  at `2` in `TimelineCanvas`. Now both are the same three-option select (Solid / Dashed / Dotted)
  and both have a width. A preset holding a style the select does not offer keeps it as an extra
  option rather than being silently rewritten to a line it never drew.
- **Tick label font style was free text too**, in front of Konva's `fontStyle`, which accepts
  `normal` / `bold` / `italic` / `italic bold` and silently ignores anything else — so a typo there
  looked like the setting was broken. Now a select of exactly those four.
- **The two built-in presets were named in two different registers** — "Default layout settings"
  described a database record, "Dark Mode" named a mode. Now **Default (Light)** and **Dark**.
- **The light preset's calendar bands were invisible.** White at 2–4% alpha over its own `#f1e7d5`
  canvas: the setting existed, the band did not. Repainted to the same alphas of the ink that preset
  already uses (`#2a1a0e`).
- **The Calendar Panel had its own ☀ / ☽ buttons** inside a preset that is already the light-or-dark
  choice — a third color system after the chrome theme and the layout preset, and the only panel
  with one. Removed; the panel's colors are preset fields like every other panel's.
- **Animations sat under Canvas** because that is where they happen, which is not what a reader
  looks under. Moved to General with the other cross-cutting behaviour.
- **Three rows did nothing:** Pixels per Subtick (the canvas derives spacing from the LOD ladder
  since BL-80), Display Radius, Show Guides. The rows are gone; the fields stay in the payload, so
  nothing stored is lost or rewritten — there is a test that the value round-trips.
- **Eight colors that store an alpha channel had no way to set one.** `<input type="color">` is a
  six-digit control, so the alpha was whatever the preset happened to ship. Eleven fields now have
  a swatch and an opacity percentage, built through one `alphaColor()` helper instead of the eight
  hand-rolled ref pairs that were there.
- **Numbers without units and colors named three ways.** Every numeric label now carries its unit;
  every color label is "<Part> Color".
- **The Data Range tip was wrong** — it described the band's width and not the thing that actually
  matters about it, which is that the notes, gallery and data panels all list the items inside it.

### Two bugs fell out of it

- **The alpha controls went stale after a preset switch.** Switching the dropdown, creating a preset
  and resetting a built-in all replace every field at once; the split color controls stayed pointed
  at the old preset, showed its swatch, and wrote its color back on the next nudge of a slider. All
  three sites now go through `adoptLayout()`, which re-seeds the pairs with the preset.
- **Short hex lost its alpha the moment it was touched.** The shipped light preset stores `#f00` and
  `#44A8`; hand either to a color input and it reads back six digits (`#44A8` → `#4444aa`, alpha
  gone into the blue channel). `expandShortHex()` expands every color on the way in.

### The grouping

**General** — Navigation, New Items, Filtering, Animation, Window.
**Canvas** — Layout Preset, Canvas, Axis & Ticks, Tick Labels, Event Boxes, Periods & Ages,
Pictures & Portraits.
**Overlays** — Now Line, Hover Line, Data Range, Calendar Bands, Time Breaks, Measurement.
**Panels** — Notes, Gallery, Calendar, Data.

Search still works across all four: it matches `.section-title` and `.s-label` text, which is why
"Color" stayed in the color labels rather than being pruned as noise.

### Left out, deliberately

Two things on the canvas are still hardcoded and were not worth a schema column each: the **"Now"
caption's font** (Times New Roman / 32) and the **axis line's width** (`strokeWidth: 2`). Both are
decorations on elements that already have settings; add them if somebody asks for them.

ponytail: `expandShortHex` widens 3- and 4-digit hex only — the named CSS colors (`red`, `tomato`)
would come out of a color input as themselves and are not in any preset; upgrade is a canvas
one-pixel draw to resolve any CSS color. Named at the function.

Step 21 changes values only where the shipped value is still there, so a preset somebody renamed or
re-tinted keeps what they made it. The migration test builds a v20 database, renames one preset and
re-tints one band by hand, and checks the guard refuses both.

---

## [BL-82] Angled axis labels

**Status:** Done 2026-09-25 for 1.2.0. Off by default; one switch under *Tick Labels* in the
timeline settings, schema step 20.

BL-80 let every rung of the ladder carry its own tick distance, and a tight one puts the labels
closer together than the dates are wide: at `DAYS` with 50px ticks the Gregorian ruler reads
`19 Dec 20 Dec 21 Dec 22 Dec` as one run-on string. Angled, each label leans out of its neighbour's
way and the same ruler is readable at the same spacing.

**The geometry.** 45°, fixed. The label starts on its own tick and runs down and to the right —
north-west to south-east — which keeps a date from pointing at the tick next door. In Konva:
`rotation: 45`, `align: 'left'`, and the origin *is* the tick (`x: x`) rather than the horizontal
path's `x - LABEL_W / 2`. The horizontal path is untouched — the same expression with the lean at
zero. (This entry described the opposite lean — `-45`, `align: 'right'`, origin pulled back by
`100 × √½` — until 2026-09-26. That was the first cut, since flipped; the e2e spec's own docstring
had gone stale the same way and was corrected with it.)

**Always on when the setting is on**, never on collision. Measuring every label against its
neighbours each frame costs more than the ruler is worth, and an axis that changes angle as you pan
is worse than one that does not.

**Not a number.** A checkbox, not an angle field: 45 is the answer at every spacing this ruler
reaches, and a tunable angle is one more thing to store, migrate, and get wrong.

**What else the switch leans.** Since BL-41 (2026-09-26) it also angles the second year numbering
above the axis — at `-45`, the opposite way, so the two rows mirror across the axis rather than both
leaning down-and-right. See BL-41 for why that row turns about its bottom corner and not its top.

Tests: a mocked e2e opens the same timeline twice, once with the switch on, and checks every label
leans 45° with its origin on the same pixel as the plain ruler's tick. Flipping the sign in the
canvas fails it. A migration test asserts step 20 arrives off on both an upgraded v19 database and a
fresh one. Neither the e2e nor anything else checks where the *glyphs* land, only `rotation` and the
origin — which is how BL-41's upper row shipped `fontSize / √2` off centre and had to be caught on
screen.

---

## [BL-81] Boxes in a crowded column stop drawing through each other

**Status:** Done 2026-09-25 for 1.2.0. One function in `utils/timelineLayout.ts`; no schema change,
no setting, nothing stored.

Reported from the China data at the `MONTHS` rung: *Dorgon rides into Beijing* sat partly behind
*Li Zicheng abandons Beijing* and the rear title could not be read. Measured on the real canvas it
was worse than "partly" — three boxes on identical pixels, a 115×31px overlap on a 130×30 box, so
two of the three were completely hidden.

**What was actually wrong.** `convertLaneIndexToY` ends with `Math.max(band, distanceFromCenter)`.
Event lanes pack *inward* from the container edge, so a deeper lane sits closer to the axis, and
`band` is the gap that has to stay clear of the age stripe and the period bars. Past the lane where
those two meet, the `max` is a floor — and a floor is not a lane. Every deeper item came back with
the same Y as the last one that fitted. The packer was still handing out distinct lane indices and
still believed it had separated them.

It is height-dependent, which is why it reads as intermittent. The Konva stage is the window minus
about 510px of chrome, and the 1644 cluster needs six lanes: no overlap at a 726px stage, one at
526px, six at 392px, and at 259px even the spill below cannot take them all.

**Why six lanes for eight events.** At `MONTHS` the axis runs at 1200px per year, so six of the
eight events inside 1644 fall within 141px of each other — inside the 145px two 130px boxes need to
clear. And all eight are stored with `Placement 1`, so every one of them asked for the side above
the axis while the side below sat completely empty. The backend balances placement across
neighbours, but a run of items written in one go can still land entirely on one side.

**The fix: spill to the other side.** `getAssignedLane` now knows how many lanes a side has room
for — `laneCapacity(side)`, the same arithmetic `convertLaneIndexToY` clamps with — and when the
first free lane is past it, tries the opposite side and takes it if the item fits there. The drawn
side is decided by nothing but the sign of the offset this function returns (`updateAbsolutePositions`
reads `targetY < stageCenterY`), so crossing the axis needed no other plumbing: no new parameter, no
change at either of the two call sites in `TimelineCanvas`, nothing new on `LaneLock` beyond the
`isAbove` it already carried.

Two supporting changes fell out of it. `keepClear` became `keepClearOn(side)`, because the two sides
rarely carry the same period bars and an item can now end up on either. The locked-lane early return
uses `keepClearOn(lock.isAbove)` rather than the side the caller asked for, which matters from the
moment an item can be locked on a side it did not request — the lock cache is rebuilt every frame
and consulted twice per item.

**Placement is still honoured whenever it can be.** Nothing crosses the axis while the asked-for
side has a lane free, so on a roomy canvas the layout is unchanged — there is a test for exactly
that. Only an item with nowhere to go moves.

**Both sides full is left alone.** The item lands on its own side, clamped, as it did before. The
way out of that is more vertical room, and *Custom Scaling* (F10, per-timeline window zoom) already
gives it — at 80% a window that crushed at 700px lays out cleanly. Deliberately no third tier:
no pitch compression, no culling, no "+3 more" affordance.

Not done: the backend's placement balancing was not touched, so a fresh run of items can still be
written all to one side; this now costs layout quality rather than legibility.

Tests: three cases on the real 1644 rows — no two boxes of the cluster intersect, the empty side is
used rather than the full one crushed, and a tall canvas leaves every item on the side it asked for.
Mutating the spill condition off fails the first two. 835 vitest (3 new), `vue-tsc --build` clean.

---

## [BL-80] A tick distance per zoom level

**Status:** Done 2026-09-25 for 1.2.0. Frontend plus one migration; no schema change — the value
rides in the LOD profile JSON that already exists.

One `timeline_tick_distance` served all eight rungs, so a millennium of history got the same 100
pixels a day does. The rungs that carry the most are the ones that most want the room: at
`MILLENNIA` a whole civilisation is a smear between two ticks, while at `DAYS` the stock spacing
pushes a single season off the side of the screen.

**Opt-in, one rung at a time.** `LodLevel` gained `tickDistance?: number`. Absent or ≤ 0 means
inherit the timeline's own setting, which is what every profile said before this existed —
`tickDistanceOf(profile, index, base)` in `utils/timelineLayout.ts` is the only place that decides.
Nothing has to be filled in, and a profile that ignores the field behaves exactly as it did.

**Stored where the calendar editor already writes.** The override lives in `lod_profiles.profile`,
the JSON blob the LOD editor round-trips, so the repo layer, the DTOs and the bridge are all
untouched. The save path spreads each level (`{ ...l, index: i }`), so it persisted with no
serialiser change.

**Edited in the LOD section of the calendar editor** — a *Tick Distance* sub-section under
"+ Add Level", one numeric field per level, placeholder "inherit". **Auto** fills in the standard
spread and clears the rest; **Auto LOD**, which is the reset-to-defaults button, now stamps it too.
Blank drops the override rather than storing a zero divisor.

**The defaults, in pixels against a stock distance of 100:** millennia 300, centuries 200, decades
130, weeks 50, days 50. Years, seasons and months are deliberately absent — the stock distance is
what they were chosen for.

**Absolute pixels, not a multiplier.** Same unit and same widget as the global field, so nothing has
to be computed to mean "+30px", and the placeholder says what a blank does. The cost: changing the
global tick distance no longer scales a rung that carries an override. Worth it for a field nobody
has to do arithmetic in.

**The animation is why this was not a one-line read.** Zoom is rung-switching, not scaling: pixels
per year is `tickDistance / stepFraction`, and the canvas already tweens `stepFraction` over
`TimelineLodChangeAnimationLength`. Set the distance straight to the target and the whole view jumps
out by up to 3× on frame 0 and eases back — a visible snap. So `viewport` carries its own
`tickDistance`, tweened on the same eased `p` as the step, and a separate watcher takes the settled
value when the global setting or the profile changes instead. Everything that renders on demand —
the four panels, the minimap — reads `store.tickDistance`, which is the settled value for the rung
on screen.

`getXFromTime` and `getTimeFromX` now take the number rather than a whole `LayoutSettings` they read
one field out of. That is what kept the diff to the 23 call sites in `TimelineCanvas` instead of
threading a new argument past sixty other `props.layoutSettings` reads. `getAssignedLane` measures
collisions in pixels, so it takes the same distance — as an optional trailing parameter defaulting
to the global setting, which leaves its positional call sites alone.

**Migration 19** stamps the defaults onto `lod_default` so an existing project gets them without
being reopened in the editor. It matches the baseline profile string character-for-character, so a
profile anyone has edited is left alone; a test asserts that constant still equals what step 1
seeds, so the step cannot silently become a no-op if the seed ever drifts. Step 1 stays exactly as
it shipped.

Not done: `CalendarViewModal`'s read-only LOD table still lists only index / key / step.

Tests: `tickDistanceOf` (override wins, three inherit cases, zero reads as no override), a
`getXFromTime` case proving a doubled distance doubles the gap, and two migration facts — the stock
profile carries the five distances with years/seasons/months bare, and a hand-edited profile
survives step 19 untouched.

---

## [BL-79] Sub-year dates that land where their label says

**Status:** Done 2026-09-25 for 1.2.0. Frontend only — no schema change, no migration.

Two halves of the same conversion disagreed. The write path placed a sub-year date by equal
fractions — `year + subtick × stepFraction` — while the tick labels in `timelineLayout.ts`
(`monthLabel`, `seasonLabel`) find a date's month or season by searching the calendar's real start
days. Wherever a calendar's steps are not all the same size, the two answers differ:

- **Months.** A twelfth of 365 days is day 30 and February begins on day 31, so picking February
  stored a date the labels called January. Only February is wrong in the Gregorian — the later
  months drift and come back — but a calendar with unequal months is wrong throughout.
- **Seasons.** Far worse. The seeded Gregorian's Spring starts on day 60, not day 0, so every
  season was one out; and Winter, which runs day 335 → 59 across the new year, needed a fraction of
  0.918 — step 3.67 in a range of 0–3 — so it could not be stored at all.
- **Weeks, days and quarters were never affected**: those steps are uniform by definition, so equal
  fractions and real boundaries agree.

**The fix.** `utils/lodDates.ts` takes an optional `CalendarFormatConfig` and, for `MONTHS` and
`SEASONS`, converts through the calendar's own start days — the same array the labels search, read
in its stored order, so a season's start day always lands back inside that season's own range.
Everything else keeps `stepFraction`, and no config means the old behaviour, which is what keeps the
function usable without a calendar.

`EditItem.vue` had its own copy of the arithmetic inline — the duplication `lodDates.ts` was created
to end — and now calls the helper. That is what put the fix in one place: the item editor, the
character window and the relation modal all route through it.

**Untouched dates stay put.** A season dropdown has four options and no way to say "on the year
tick", so a correct conversion cannot express an item that sits on a whole-year tick at season
precision — of which the live database holds 82. `toAbsolute` would answer with the start day of
whichever season the year begins in, sliding such an item most of a year for a change of title. So
`placeDate` keeps the position an editor loaded whenever the step on screen is still the one that
position falls inside, and only writes a new one when the form says to. A save no longer touches a
date nobody touched, which is also why there is no migration: the 82 items are simply correct where
they are, now reading as Winter rather than Spring because day 0 of that calendar is in Winter.

`toSubtick` lost its round/floor distinction in the process. "The step this date is inside" is right
for a stored date and for one dropped between ticks, so it is the only reading left; an epsilon of
1e-6 steps absorbs the float drift the rounding used to.

**Two parsers became one.** `year_definition` was parsed twice — `utils/calendarDef.ts` for the
month and season names a date input shows, and again inside `timelineStore` for the
`CalendarFormatConfig` the canvas formats from. The store's version moved into `calendarDef.ts` as
`parseCalendarConfig`, and `parseCalendarDef` derives its four fields from it. 18 lines out of the
store, and the editor windows get the boundaries they needed for free.

**Also fixed on the way.** `CharacterRelateModal` reads a relation's dates back when it opens.
Opening one to edit hands it through `props.editing`, not through the modal's own `edit()`, and that
path never set the sub-year steps at all — so a relation dated to a month or a season opened showing
the first one whatever it actually said. Both paths go through `loadDates` now.

**Two calendars have bad season data, left alone.** `Astral` and `Obsidian` define their seasons as
`0–3, 4–7, 8–11, 12–15` in year lengths of 618 and 291 days — month indices in a field the calendar
editor documents as "start and end day-of-year (0-indexed)". They already mislabel ticks today
(everything past day 15 falls through to season 0), and the fix neither helps nor hurts them: writer
and labels read the same array, so the round trip is consistent even where the data is nonsense.
**Auto DOY** in the calendar editor's seasons section recalculates them.

Tests: `test/utils/lodDates.test.ts` — 17 cases. Every month on its own first day and labelled as
the editor picked it; all four seasons of the wrapping definition reachable and round-tripping; the
even rungs proven unchanged; and the five `placeDate` cases, including the 82-item shape.

---

## [BL-77] Relation views that tell you something

**Status:** Done 2026-09-24 for 1.2.0. All five steps — schema, Genogram, Arc, Sociogram and
Chord; see the sections below. **Knots was reprieved the same day** and fixed rather than cut
(asked for 2026-09-24). Rings and Rows are gone, Grid is the Matrix and has its interactions, and
a batch of ten further changes asked for the same day is in the last section — followed by the
chain's fold-to-fit and the picture the two corner buttons now take. Verified live across all seven
views on 2026-09-24, which turned up and fixed the stale export size, added 12 unit tests, and the
help — modal and `HELP.md` — now covers characters, relations and reference timelines.

BL-76 added four views on the strength of "it is a different arrangement of the same nodes".
Reviewed side by side, three of them do not earn their place: **Graph and Knots are visually
indistinguishable** (the cluster gravity is too weak to read against the spring forces — fixed
2026-09-24 instead of cutting the view, see the end), and
**Rings and Rows show shape without meaning** — a BFS rank is not a fact about the story. Grid
and the family tree are the two worth keeping. Four replacements, all of which answer a question
a writer actually has:

1. **Genogram** *(done)* — the family tree, but carrying the relations it currently throws away. It is
   built from `parent` / `step-parent` / `spouse` only; everything else between two people on it
   is drawn as nothing. Keep the hourglass layout, overlay the rest as styled connectors (the
   `hostile` category and `RelationshipModifier` — estranged, secret, adoptive, former, alleged —
   each get their own line treatment), add gendered node shapes and a death mark.
2. **Arc** *(done)* — everyone on one axis, ties as arcs above it. **Axis = birth year** (decided
   2026-09-23); people with no birth year bucket at one end rather than being dropped.
3. **Sociogram** *(done)* — replaces Knots. Hard faction boxes rather than gravity wells, with the
   ties that cross a boundary drawn to stand out. Needs `characters.faction`, which is why the
   schema went first.
4. **Chord** *(done)* — factions (and later locations) round the circle, ribbon weight = how many
   ties cross between them.

**Grid keeps its place and gets the interactions it is missing** *(done 2026-09-24)*, and is
called **Matrix** now — "grid" was the drawing, not the reading. A square already tells you two
people are connected and says nothing about how; the finder already answers that and sits three
feet away unused. So the matrix was wired to it rather than given a second way to say the same
thing (decided 2026-09-24):

- **Click a cell** → the row's person into *From*, the column's into *To*. The finder panel then
  names both and spells the relation out, and the traced path follows you into the other views.
- **Click a name on the side** → *From*. **On the top** → *To*. One fixed job per axis, nothing to
  remember and no hidden click-order state. Selection still moves to whoever was clicked, so the
  row-and-column banding keeps working.
- **Rows go by faction first**, biggest faction leading and the unaffiliated last, knots and then
  degree inside each — a block labelled *House Varden* is worth more than a block that merely
  hangs together. `matrixOrder` takes the faction map as an optional argument, so with no factions
  it is exactly the old knot order.

Fixed here: the cell hit-test subtracted the gutter **twice**. `getRelativePointerPosition()` on
the grid sheet is already relative to the sheet, whose origin *is* the grid's top-left corner, so
every click read about seven rows up and to the left of itself and clicks near the top-left
silently did nothing at all (`order[-3]` is `undefined`). Verified live before and after.

**Cut when the replacements land** *(done 2026-09-24)*: Rings and Rows are gone, and
`radialLayout` and `layeredLayout` went with them — nothing else had picked them up. Knots was on
this list until 2026-09-24, when the decision went the other way: the view was worth keeping if it
could be made to *show* the knots, which it now does.

Build order: Genogram, then Arc, then Sociogram and Chord.

### Step 1 — schema (done 2026-09-24, migration 17)

`characters.faction` (TEXT, free text like `race`, with a datalist of the names already used in
the timeline so a cast is not split between two spellings of the same house). Searchable in the
character list; the grouping key for Sociogram and Chord.

`characters.birth_location_id`, `characters.death_location_id` and `items.location_id` were added
in the same step as groundwork for **BL-16** — no UI, nothing reads them. See the note on BL-16:
that feature owns whether they survive as they are.

### Step 2 — Genogram (done 2026-09-24)

The `tree` view, renamed. The hourglass layout is untouched; what changed is what is drawn on it.

- Everything that is not descent or marriage between two people already on the chart is overlaid:
  a bowed curve in its category colour, carrying the same width-by-closeness and dash-by-modifier
  the other views use. Hostile ties draw as a sawtooth instead of a curve.
- Overlaid ties fade with the distance they cross — full within two generations, a quarter past
  about ten. Without it an eighty-person cast is a hairball of long diagonals.
- Node shapes: square for a man, circle for a woman, diamond for anyone else, read through the
  same `genderKey` the relation wording uses. Drawn as a frame *around* the portrait disc, so a
  face is still a face.
- A cross through the frame means dead. With the scrubber off that is anyone with a death date;
  with it on, anyone dead by that year.
- The chart fits itself to the stage on build — it used to inherit whatever zoom the previous
  view left behind. The fit stops at `TREE_MIN_SCALE` (0.45), below which a portrait is a dot:
  past that it opens at the root instead, panned by `clampPan()` so the stage is never half blank
  with chart still off the edge. A cast that is one connected family lays out ~8000px wide, so
  this is the normal case, not the exception.

New in `relationsGraph.ts`: `overlayEdges()`, `bowPoints()`, `jaggedPoints()` — all unit-tested.

The year scrubber and the category legend used to be hidden in this view and are now shown in
it, since the genogram reads both (decided 2026-09-24). Hiding a category takes away the overlaid
ties of that kind only — the tree itself is drawn from `relations` unfiltered, because hiding
`family` would otherwise leave no chart to hide anything on.

### Step 3 — Arc (done 2026-09-24)

The whole cast on one horizontal axis in birth order, ties as bowed curves. `family` arcs above
the line, everything else below — two halves to spend instead of one, and which side a curve is
on already says what kind it is without reading its colour.

- **Spacing is a slider, not a decision.** Asked for 2026-09-24: even spacing is readable but
  says nothing, true-to-the-year is honest but bunches a cast written in three generations into
  three knots. `arcLayout(ids, years, spread, gap)` blends between them, and a left-to-right pass
  guarantees nobody ends up closer than `gap` whatever the blend says — which is what keeps a
  proportional axis readable at all. How wide a year is at full spread comes from the **median**
  step between consecutive births, not the smallest: one pair born a year apart in a cast
  spanning centuries would otherwise blow the axis out to whitespace.
- The slider persists per timeline in `misc_settings` under `relations_arc_spread`, next to
  `relations_positions`.
- Characters with no birth year are not dropped and not guessed at: they wait past a dashed fence
  at the right-hand end, captioned.
- Names alternate between two rows above the discs, so a full name has two gaps of room rather
  than one; the birth year sits under the name in grey.
- Selecting someone leaves their ties lit and drops everyone else's to 0.1. On an eighty-person
  cast that is the only way to follow one person's threads across the width.
- The view never zooms out: `fitOrHold(..., floor = 1)`. The genogram can stand 0.45 because its
  shape still reads when the faces have gone; an arc is a row of names and years and nothing
  else, so it holds 1 and pans. The fit block at the end of `buildTree()` was lifted into
  `fitOrHold()` for this, and the arc passes Konva's own `getClientRect()` rather than bounds
  guessed from the constants — the bows are nearly all on one side on a real cast, and reserving
  symmetric room for them centres the axis in a half-empty stage.

New in `relationsLayouts.ts`: `arcLayout()` and `ArcLayout`, unit-tested. **Not** exercised live:
the undated bucket and its fence — every character in the test timeline has a birth year, so only
the unit tests cover that branch.

### Step 4 — Sociogram (done 2026-09-24)

One box per faction in a ring, everyone with no faction on a ring outside it. Decided 2026-09-24
from four questions: a ring of boxes rather than a packed grid, the unaffiliated loose around the
outside rather than in a box of their own, and the ties *inside* a box dimmed rather than the
crossing ones highlighted — same contrast, but it leaves the crossings in their own category
colours instead of repainting them.

- **The ring is what makes a crossing legible**: every box faces an open middle, so a line leaving
  one has nothing to hide behind. Boxes sit at equal angles in alphabetical order — spacing them
  by size would reorder the ring every time somebody changed houses, and a chart that moves under
  you is one you cannot learn.
- **Sizing the ring uses every pair, not just the neighbours.** Each box is treated as the disc
  that covers it; two boxes `steps` apart have `2R·sin(π·steps/n)` between their centres, so each
  pair names a radius and the largest wins. Neighbour-only sizing never asks about the two big
  boxes facing each other across the middle. The layout test pins the pairwise gap directly,
  because whether that gap being too small clips the *rectangles* depends on which way round they
  happen to sit — it does not on the 5-faction test cast, and the bug would have shipped.
- **A tie is internal only when both ends are in the same named faction.** Nobody shares a box
  with the unaffiliated, so every one of their ties counts as a crossing, which is right.
- **Selecting somebody dims the rest rather than replacing the contrast.** The window always opens
  with the first character selected, so an override would mean the crossing contrast the view
  exists for is never what you see first. Their ties go to 0.9 and everyone else keeps their
  crossing/internal value at 35% of it.
- **This view fits, with no floor under it.** The genogram and the arc hold a minimum scale and
  pan because they are read a branch at a time; a ring is read whole. Held at the genogram's 0.45
  the test cast's ring was simply clipped, which is not a ring.

The cast generator now hands out factions by surname rather than per person, so a house mostly
shares one and the people who marry in bring another — which is what produces crossing ties to
look at instead of a uniform mesh. One slot in the list is empty, so some of the cast belong to
nothing.

Live on the 80-person test cast: 5 boxes (35 / 12 / 12 / 8 / 1 members) with no overlaps, 12
unaffiliated on the outer ring, 296 ties splitting 138 crossing / 158 internal, whole ring inside
the stage at scale 0.295, no console errors. The empty case was checked too, by clearing the
factions: no boxes, all 80 on one ring, and the sidebar note explaining how to get a box.

New in `relationsLayouts.ts`: `sociogramLayout()`, `SociogramBox`, `SociogramLayout` and
`SOCIO_HEADER`, unit-tested.

### Step 5 — Chord (done 2026-09-24)

Groups round a circle, each arc as wide as the group has ties, joined by ribbons as thick as the
number running between them. Decided 2026-09-24 from four questions: factions round the circle
with a toggle to relation category, ribbons weighted by tie count, a group's own ties drawn as a
loop on its own arc, and a click highlighting *and* listing what the ribbon is made of.

- **An arc is as wide as the group's ties, not its headcount.** A house of forty who keep to
  themselves earns less of the circle than a house of five everybody deals with — which is the
  only reading of "who matters here" this chart can honestly give. An internal tie spends two
  tie-ends, both of them on the same arc, so a group that only talks to itself still gets its
  width.
- **The second mode is not what was asked for, because the data cannot carry it.** "Relation
  category round the circle" was meant to be pair-level: how many pairs are family *and* hostile.
  Checked against the live database first — 298 relations across 298 distinct pairs, and **not
  one pair carries more than one category**, so that chart renders empty every time. Kinds mode
  is therefore *person*-level: an arc per category, and a ribbon between two of them is the
  people who have both kinds of tie. `race` is the obvious alternative second dimension if the
  pair-level reading is ever wanted back.
- **A group's own loop gets 0.2 opacity against 0.62 for a crossing** — the same call the
  sociogram makes, for the same reason. On the test cast the Merchant League's internal ties are
  125 of its 224, and at equal weight that one loop is the whole picture.
- **The fit is computed, not measured.** Labels are laid out in whatever world units come to a
  fixed 13 screen pixels (`fontSize = 13 / scale`), so the names stay readable on a big cast
  instead of shrinking with the circle. Measuring the drawn ring would not have worked anyway: a
  custom `Konva.Shape` with a `sceneFunc` reports a 0×0 client rect, so the ribbons are invisible
  to `getClientRect` — which is also why the probe that verified this had to sweep
  `stage.getIntersection` rather than aim at a bounding box.
- **The ribbons had to move out of `linkGroup`.** It is built `listening: false`, which is right
  for the views with hundreds of edges nobody can click and wrong for the one where the ribbon is
  the thing you click. They are drawn into `nodeGroup` instead, own loops first so the crossings
  sit over them. Arcs and ribbons occupy different radii, so nothing is hidden by the reorder.

Fixed on the way: `.rel-block--grow` was a class with **no CSS at all**, so the tie list shrank
below its own content in the sidebar's column flex and painted over the year slider and the
finder. It now holds its height and scrolls its own rows — which also fixes the same latent
overlap on the selected-character block.

Live on the 80-person test cast: 6 arcs (5 factions + "No faction"), 16 ribbons, 344.53° of arc
with the rest exactly `CHORD_PAD` of gap, labels at exactly 13 screen px, whole circle in the
stage at scale 0.38, no console errors. Clicking a crossing gave "City Watch ↔ Merchant League —
38 ties" with 38 rows, the loop gave "Inside Merchant League — 125 ties", the arc gave "Merchant
League — 224 ties", and kinds mode gave "family only — 46 characters"; clicking the same shape
again lets go, and switching mode or grouping clears the pick.

New in `relationsLayouts.ts`: `chordLayout()`, `ChordArc`, `ChordRibbon`, `ChordLayout` and
`CHORD_BAND`, unit-tested — including that each arc is filled by its own ribbons end to end with
no gap and no overlap, which is the invariant the whole picture rests on. Spans are laid out in
group order rather than sorted to minimise crossings; `ponytail:` note in the file says to sort
by target angle if a project ever reaches fifty factions.

### Knots, kept rather than cut (2026-09-24)

Reprieved on the condition it actually separate the groups. It does now, and the diagnosis was
not the one in the original write-up: the cluster gravity was not *too weak*, it was pulling the
wrong way round. `stepForces` only ever pulled each member toward **its own knot's centroid** —
nothing pushed two centroids apart, and the global pull toward the stage centre was actively
stacking them. So the knots settled concentric, laced through each other, and the view came out
indistinguishable from the plain graph. `clusterSeed` had separated them at t=0 and the sim spent
the next two hundred frames undoing it.

- **Centroids now shove each other.** Each knot claims `clusterRoom` (46px) per √member — a knot
  of forty is not forty times wider than a knot of one — and any pair closer than the sum splits
  the shortfall between them, big knot and small alike. Applied to every member equally, so a
  knot moves as one rather than being torn open on the way.
- **`clusterRepulsion` is a *distance* knob, not a speed one.** The shove fights the pull to the
  stage centre the whole way and settles where the two cancel, so the constant decides how close
  to `want` the knots actually get. At the first value (0.12) they stopped ~180px short and still
  overlapped; at 0.3 the worst pair on the test cast is 39px short of a 365px target.
- **The view fits itself on the way in, every frame of it** *(every frame since 2026-09-24;
  once, on the settle, before that)*. Knots shoved apart run wider than the stage, and the force
  views never fitted because they had always relied on centre gravity to contain them. Fitting
  only when the sim stopped meant the first seconds of the window were the layout flying out past
  the edges and then snapping back — the fit was right, it just arrived three seconds late — which
  is unwatchable and was caught filming it for BL-78. `fitStage` now takes an `ease`, and `tick`
  passes 0.1 while the sim runs and 1 on the last call. The easing is **one-way**: pulling back is
  immediate, closing in is gradual. Easing both ways looks smoother in the abstract and is wrong
  here, because the layout expands faster than an eased fit can follow and content spends the
  expansion clipped off the edges; one-way means whatever is being framed is always inside the
  frame. Refitting on *every* settle would still yank the view out from under anyone who had just
  dragged somebody, since a drag reheats the sim — so the flag is set in `buildGraph`, a
  `dragstart` clears it, and the last fit of the run clears it too.
- **The distance is a slider, not a constant.** `clusterRoom` is what the *Knot distance* control
  writes, 14px per √member at the bottom of the range to **200px** at the top — 78px until
  2026-09-24, then 160, then 200 when "maybe up to 200" was asked for the same day. The dial is
  two **geometric** halves either side of a fixed midpoint (`knotRoomPx`): on one curve each of
  those two raises would have dragged the middle of the dial up with it — 46px to 87, then to 53 —
  and changed what every existing timeline drew on reopening. Two halves pin 50 at 46px whatever
  the top says. Measured on the test cast the mean gap between knots ran 288 → 306 → 373 → 477 →
  565px across the old range; on the current one the whole layout measures 882 / 1114 / 3492px
  wide at 0 / 50 / 100 and the fit follows it down, 1 → 0.72 → 0.21, so the top of the range
  buys daylight at the price of a smaller picture. Moving it reheats the
  sim rather than rebuilding: the knots have not changed, only how much room they want, and a
  rebuild would throw away a layout the writer had spent a while dragging into shape. The setting
  is remembered per timeline, through the same `rememberedSlider` helper as the arc spread.
- **Hues are spread evenly round the wheel, not hashed.** `categoryColor`'s hash was the lazy
  reuse and it was the wrong call here: it collided, and two knots side by side in the same dusty
  pink is the one thing this view cannot afford.
- **A knot of one is a stray, not a group** (`HULL_MIN = 2`), so loners get no blob. A knot of two
  draws as a capsule, because `convexHull` returns fewer than three points as they are and the
  caller only closes the path at three or more.

The blob itself needs no offsetting maths: it is the convex hull stroked `HULL_PAD * 2` wide with
round joins and caps, so the stroke *is* the padding and the corners come rounded for free. Hulls
live in their own group behind the links, `listening: false` — a blob that ate the click meant for
the character standing on it would be worse than no blob. The views that draw their own shapes
never reach `paintHulls`, so `rebuild()` hides the group; otherwise switching to the chord left
the last knots sitting underneath it.

Each knot is named after whoever in it has the most ties ("Bran Grimsby and 25 others") — "Knot 3"
says nothing, and the best-connected member is usually why the rest of them are in it.

Live on the 80-person test cast: 7 knots (26 / 20 / 8 / 8 / 7 / 7 / 4), each its own colour and
name, whole layout inside the stage at scale 0.8, no console errors.

New in `relationsLayouts.ts`: `convexHull()` and `HULL_PAD`, unit-tested — the inside dropped, the
points in order round the outside, collinear points dropped, and the degenerate knots of one and
two. `relationsGraph.ts` gained `clusterRepulsion` and `clusterRoom`, with a test that two knots
started all but on top of each other end up with every member nearer its own middle than the
other's — and actually apart, not merely sorted.

### The batch of ten (2026-09-24)

Asked for in one go after the five steps landed, once the whole set could be looked at side by
side. Four of them are in the sections above (knot distance, the matrix's interactions and
rename, cutting Rings and Rows); the rest are here.

- **Right-click is the app's menu now, everywhere in the window.** The native one is suppressed
  over the whole page except inside text inputs, where "paste" is the only menu anybody wants.
  Right-clicking a character gives *Their timeline*, *Open in characters*, *Centre the genogram
  here*, *Unpin* (knots only) and — below a rule, in **every** view — *Relation A* and *Relation
  B*. Right-clicking the background gives *Fit to window* and *Unpin all*. The two ends of the
  finder are on the character menu unconditionally because the whole point of spotting somebody in
  a chart of eighty is that you may not find them twice.
- **Copy and Save moved to buttons in the top-right corner of the stage**, roughly where the
  native menu's "Save image as…" used to be — the bottom left is the error line's, and the views
  fill from there. `ClipboardItem` is missing outside a secure context, so a `file://` build says
  "use Save instead" rather than throwing about `undefined`.
- **The genogram's overlay starts unticked.** All three kind boxes off: a chart you have to clear
  before you can read it is one nobody reads twice. Held in `treeShown` (what to *show*) rather
  than in `hiddenCategories` (what to hide), so switching views cannot carry a blank overlay into
  the knots and an empty list needs nothing seeded from `categories`, which does not exist until
  the cast loads.
- **The selected character is ringed, and kept on screen.** A white ring is built into every disc
  in every view, hidden unless it is them, so a view that re-lays out under the click gets the
  mark for free and one that does not still gets it. `holdSelection()` re-centres the stage **only
  when they are actually off the edge** — a view that already shows them should not lurch every
  time you click.
- **The sociogram has a *Crossing ties* slider.** It starts at 100, which is exactly what the view
  looked like before it existed, because the crossings are the point of it. On a cast where every
  house deals with every other the middle of the ring fills in solid, and turning them down is the
  only way to see the boxes at all. Remembered per timeline like the arc spread and the knot room.
  Measured live on the test cast: the 136 crossing lines go 0.297 → 0.149 → 0 across the slider
  while the 153 internal ones hold 0.042 and the selected character's seven hold 0.9, which is the
  invariant — the slider fades the crossings only, and the selection contrast survives it.

### The chain (new view, 2026-09-24)

The seventh mode. Two people picked in the finder, the route between them laid left to right, each
step written over its line, and round everybody on the way the people *they* are directly related
to. It answers the question the finder's sentence cannot: not just how two people connect, but
what else is hanging off the connection.

**Simplified the same day, on sight of the first cut.** It drew every edge between everyone on the
picture, which buried the one line the view exists for under a mesh — the mesh is what the knots
are for. What it draws now (asked for 2026-09-24):

- **A satellite says a tie exists, not what it connects to**: one thin spoke to whoever on the
  route knows them, and nothing else.
- **Five satellites at most** (`CHAIN_HALO_MAX`, was 8), least-connected dropped first, and the
  last slot becomes a dashed `+n` — a hub hanging off the route says more about where it runs than
  a walk-on does, which is why the cut is by degree.
- **Initials only.** The name label is destroyed on a satellite: five names round one person run
  into each other at any radius that still fits between two chain members. A click says who in
  full, and they keep the portrait, the double-click and the right-click menu, because a satellite
  is a character.
- **Wider apart** — `CHAIN_GAP` 250 → 330, `CHAIN_HALO_R` 88 → 104 — and the fan angles moved off
  the horizontal to ±35–145°, since the chain's own line *and* the words written along it run
  there.
- **Everything is draggable.** `dragChain()` holds the lines, the words over them and each ring as
  id pairs rather than coordinates and reads positions back out of `shapes` on every `dragmove`:
  drag someone on the route and their ring travels with them; drag a satellite and its offset is
  rewritten, so it stays where you put it the next time its owner moves. A route of six people
  with a ring each will overlap somewhere, and letting you shove one aside is cheaper than a
  placer clever enough never to need it.
- **A *Side circles* checkbox** (`haloOn`) drops the lot for the route on its own.

New in `relationsLayouts.ts`: `chainLayout()`, `ChainStep`, `CHAIN_GAP`, `CHAIN_HALO_R` and
`CHAIN_HALO_MAX`, unit-tested. Live on the 80-person test cast: the route with
its relation words, 16 satellites over 19 lines, the checkbox taking them to 0 and back, and a
drag carrying a ring with it.

### Seen and said, 2026-09-24 (second pass)

Six off a screenshot review of the finished set, plus four asked for while they were being
built. The sidebar one is two bullets because the Characters list got the same grip.

- **The sidebar is draggable.** 200–560px off a 5px grip, remembered in `localStorage` per
  machine. Per machine and not per timeline on purpose: how wide a column of names wants to be is
  about the monitor you are at, not about the story. The CSS `resize` property was the free
  option and lost on placement — its grip is in the element's bottom-right corner, which on a
  full-height panel is the bottom of the window, where nobody looks.
- **The matrix marks the square you picked.** A click off the diagonal filled the two dropdowns
  and changed nothing on the grid. Now A's row and B's column get a faint band and both symmetric
  cells get a white outline, drawn *over* the coloured squares — an empty cell is exactly the pair
  you ask about to find out there is nothing there.
- **The chain's step wording draws over the discs**, not under them. It was in `linkGroup`, which
  is behind the nodes by design, so *mentor of* was being written underneath the very circles it
  named. The labels go into `nodeGroup` last of all instead.
- **Knot distance reaches 200** — see the knots section for the two-part dial that made room for
  it without moving the middle.
- **The arc stacks into rows by generation**, on a checkbox in its sidebar block. "Separate on
  generations or something" was asked for and then pinned down to one row per generation, birth
  order still running left to right. The generation is `generationOf()` in `relationsGraph.ts`,
  next to the genogram's kin helpers and reusing `collectKin`: longest path down from whoever has
  no parents in the cast, couples levelled onto one row, capped at the size of the cast so a
  writer who makes somebody their own great-grandparent flattens the chart instead of hanging the
  window. Unit-tested six ways; live on the test cast it comes out 3 rows of 35 / 50 / 15 people.
- **The Characters list drags too**, off one `useSideWidth()` composable and one `.side-grip`
  class in `main.scss` rather than a second copy of the grip above. Relations 260 → 400 → 260,
  Characters 260 → 420 → clamped 560 → clamped 200 → 260, both remembered, no console errors.

- **Knot distance now loosens the ties between knots instead of pulling the knots apart.**
  Asked for as "keep the tighter knots but with looser external connections", and it turned out
  to be the same bug: cross-knot springs stretched ~1000px past rest were beating the pull toward
  a member's own centroid, so at the top of the dial the median knot doubled (202 → 442px) and the
  biggest tripled (1019px). A cross-knot tie now gets the extra room as rest length and gives up
  as much pull as it gained reach. Median 202 / 203 / 217px across the dial afterwards; below the
  midpoint nothing changes at all, which three unit tests hold down.
- **The matrix can draw the route.** A *Show the route on the grid* checkbox under the finder:
  each step of the A→B answer is ringed at the square where its two people meet and numbered in
  order, with a dashed elbow between steps turning on the diagonal square of whoever they have in
  common. Only with a middle step — a direct pair is the existing pair mark. `pathNodes` is now
  derived from an ordered `pathRoute`, since a set cannot say which step came third.
- **Only a left click re-roots the genogram.** A right-click was re-rooting the chart *and*
  opening the menu, walking the character out from under the cursor that had just picked them.
  Konva fires `click` for every mouse button — there is no button test anywhere in its
  `_pointerup` — so the node handler takes `evt.evt.button !== 0` as its cue to stand down, asking
  whether there *is* a button first because a tap carries none. The menu handler sets a `menuPick`
  flag that makes the `selectedId` watcher ring the person and stop, rather than re-laying out and
  re-fitting three views; `mousedown` clears it, and always runs before both. Checked live on a
  100-person chart: right-click opens the menu with the root and the view held and the ring moved,
  middle-click does nothing at all, left-click still re-roots.
- **The genogram can draw the route too.** The matrix checkbox became `showPath` and serves both
  views. The difference is that the genogram is one hourglass around one root, not the whole cast,
  so the route is searched **inside this chart**: only edges with both ends drawn here, minus any
  category the legend has hidden. A shortest path through the whole web could otherwise step
  through people who are not on screen, and a numbered trail with gaps in it is worse than none.
  Each step is traced along the chart's *own* elbows — down into the union, along the sibling bar
  — because a straight line from a grandparent to a grandchild says nothing about how they are
  related; a non-kin step takes the bow the overlay already drew it as. Live: 14 people ringed and
  numbered 1–14 with 26 highlight segments, matching the sidebar's sentence name for name.

### A legend was answering a question about the story, 2026-09-24

Reported with a screenshot of a married couple standing side by side on the genogram, their three
children drawn underneath them, and the finder underneath *that* saying **"Nothing connects them"**.

The finder read `visibleEdges`, which is `allEdges` minus the year scrubber **and minus
`hiddenCategories`** — the legend's hide-list. The genogram has its own legend, `treeShown`, held
apart on purpose and listed as what to *show*. So in the tree `hiddenCategories` is neither drawn
nor editable, and a list left behind in another view sat there emptying the web behind every
question asked of it. The chart contradicted it because `hourglassLayout` is built from `relations`
directly: descent and marriage are drawn whatever the legend says. Two kinds hidden, 737 edges,
`visibleEdges.length === 0`, and a husband and wife reported as strangers.

Split the two ideas instead of patching the one mode:

- **`datedEdges`** — every recorded tie that held in the chosen year. The year is a claim about the
  story. This is what the finder answers from, and what the genogram draws its overlay and its
  numbered trail from, since the genogram's legend is `treeShown` and it filters against that.
- **`visibleEdges`** — `datedEdges` less the unticked kinds. What the views that own that legend
  draw, unchanged.

The distinction is the fix: a kind unticked to unclutter a picture is not an answer to "how are
they related", and the sentence said as much all along — *not through the relations recorded here*.
The same bug blanked the whole Chain view, which is nothing but the route, and silently dropped the
genogram's overlay ties even with their kinds ticked in the legend in front of you.

`pathText`, `pathRoute` and the chain view were each running their own BFS over the same pair;
they now share one `pathFound`. Three searches over a few hundred people per frame was not free.

Checked live on the reported pair, on the user's own 300-character cast: with both kinds hidden the
finder answers "Wendel Fallowfield is the husband of Orla Ashdown" in tree, clusters and chain
alike, the chain view draws its 342 shapes, and the furthest pair in the cast — 41 people apart —
comes back described step by step. No console errors.

ponytail: there is no unit test behind this. The finder itself was never wrong; what was wrong was
which edge list it was handed, and reaching that needs the whole page mounted with Konva and the
bridge. The live check above is what would catch it again.

The sociogram's inter-group dimming was the one thing on the list already built: the *Crossing
ties* slider is what was meant.

### A chain that folds, and a picture of all of it, 2026-09-24

Two asks, one cause: **both views and both export buttons assumed the picture was the size of the
window.** On the user's cast the furthest pair are 41 people apart, which is a chain 13,438 px wide
and 321 tall. It fits on screen at 0.065 — seven faces of forty-one, the rest off both edges — and
the Copy and Save buttons handed you a PNG of whichever seven those were.

**The chain folds into rows** on a button in its own block (*Fit the chain on screen* /
*Straighten the chain out*; a button rather than automatic, decided 2026-09-24 — the straight line
is still the right picture of a short route and the writer says which they want). The fold is
boustrophedon: every other row runs back the way it came, so the last person of a row and the first
of the next stand one above the other and the step between them is a plain vertical drop. Wrapped
the other way, each turn would be a diagonal cutting back across everything just drawn. `fan()`
gained a `y` so the satellites come down to their person's row.

Row length is solved rather than picked: a wrap of `perRow` is `n/perRow` rows tall and `perRow`
gaps wide, and setting that ratio equal to the stage's leaves one square root (`chainColumns`). The
same 41 people come out 2,068 × 2,121 in a 914 × 818 window — 0.367 rather than 0.065, and every
face on screen. Wrapped, the view calls `fitStage` rather than `fitOrHold`: holding a readable
floor and panning instead is the thing the button was pressed to stop doing.

**The picture is now everything drawn.** `stageBlob` crops to `layer.getClientRect()` with a
margin, after putting the stage's own zoom and pan back to nothing — the crop is in stage
coordinates, which the transform is part of — and restores both in a `finally`, because taking a
picture of a view must not move it. Three settings behind a fourth corner button, shared by Copy
and Save because they are the same picture going to two places:

- **Behind the picture**: plain, ruled paper, dotted paper, or transparent. Konva draws on
  transparency and the window's dark comes from CSS behind it, so a background has to be painted
  in — transparent is now a deliberate choice rather than what you got by accident. The rules are
  laid in *export* pixels, so the paper looks the same at 1× as at 4× instead of getting four times
  finer.
- **Size**: 1× / 2× / 4×, with the pixel size it comes to shown underneath. Not a DPI field: a PNG
  carries physical size in a `pHYs` chunk that half the programs that open one ignore, and "how
  many pixels" is the thing a writer can check against what they are pasting into.
- **A ceiling that tells you**: past about 16,384 px a side or 240 megapixels a browser hands back
  a blank canvas rather than throwing, so the ratio comes down to fit and the panel says *as large
  as a picture this size can be encoded* instead of writing out an empty file.

Measured live on the 41-person chain: 1× → 2,068 × 2,121 (322 KB, 0.2 s), 2× → 4,136 × 4,242
(937 KB), 4× → 8,272 × 8,484 (2.6 MB, 3.5 s); transparent comes back with an alpha-zero corner and
the other three with the window's own dark; the straight 13,438-wide chain measured 16,384 × 391 at
2×, the cap doing its work — 1× is under it and 4× lands on the same clamp, neither of which was
measured separately.

ponytail: the settings are session-only, like the rest of this window's knobs. Persist them
alongside `relationsSideWidth` if anyone gets tired of picking 4× every time. The wrap is
recomputed from the stage at build time, so it follows a resize the next time the view is drawn
rather than reflowing under you — re-press the button, or switch views and back.

**Verified live across all seven views, and one bug out of it** *(2026-09-24)*. 100 characters /
190 visible edges, each view exported plain and transparent at 1× and 4×, counting lit pixels
across the middle of every image rather than trusting the dimensions — a browser answers an
impossible crop with a blank canvas, not an error. Nothing came back blank; transparent gives an
alpha-zero corner and plain the window's own dark; the stage's scale and position are byte-identical
before and after every export; `copyImage()` and `saveImage()` were run for real; an emptied layer
says *there is nothing drawn to make a picture of* rather than writing a file. Tree 6,006 × 2,286
and arc 7,361 × 388 both hit the side cap at 4× (ratios 2.73 and 2.23) and sociogram reached
12,969 × 13,277 at 172 MP under the area cap.

The bug: **the pixel size under the Size buttons went stale.** It was refreshed from a
`watch([shotScale, shotOpen])`, and neither of those changes when the drawing does — switch view or
move the year scrubber with the panel open and the number was the one from before. Fixed at the
source, a guarded `layer.on('draw')` that re-reads it only while the panel is open, so it costs
nothing the rest of the time. Verified across clusters / matrix / tree / arc / chord / chain: the
number shown now equals the number measured in every one.

The export maths came out into `Frontend/src/utils/imageExport.ts` (`shotFit`, `paintBackdrop`, the
two ceilings) so it can be tested without a stage: 11 tests covering the crop margin, both branches
of the cap on the real 13,438-wide chain, a shape sweep asserting neither ceiling is ever crossed,
the null/zero cases, and that transparent paints nothing while the paper is ruled in export pixels.
A twelfth test in `relationsGraph.test.ts` pins the year scrubber against the path finder: a
marriage in 1200 is not a route through the web in 1150, nor in 1250, and with the scrubber off the
dates say nothing at all.

**Documented** in the in-app help (**Characters**, **The Relations window**, **Reference
timelines**, and open-ended ages) and in `HELP.md`, which was still describing the timeline alone
and is now level with the modal.

---

# Major — 1.3.0

New moving parts; each needs its own design pass before code. This group was 1.1.0 until
2026-09-21, when 1.1.0 was refocused on the browser build and signing, and 1.2.0 until 2026-09-26,
when the characters-and-relations release took that number for being far too large to ship as 1.1.1.
The items themselves have not moved; only the number on the door has.

## [BL-89] Years without a ceiling — the infinite timeline

**Status:** Not started (2026-10-02). Important, not urgent. Needs its own design pass before code,
and the three decisions at the bottom. Until it lands, D-41 in the redesign log keeps the view
inside ±2,147,483,647 so nothing freezes; that clamp comes out with this item.

### Problem

The app is advertised as an infinite timeline, and it is not. Every year is a double in the
frontend and a 32-bit `int` in `TimelineItem.Year` / `EndYear`, with the item's position kept as
the pre-computed double `AbsoluteStart` / `AbsoluteEnd` (year plus fraction of a year). A double
holds about sixteen significant digits, so the digits left for the position inside the year shrink
as the year grows:

| Year reaches | What is lost |
| --- | --- |
| ~10 billion | hour precision |
| ~25 trillion | day precision |
| ~9 quadrillion (2^53) | whole years: `y++` returns `y`, and the ruler's year walk never ends |

Found 2026-10-02: jump to year 9999932800100000 at Millennia, zoom in to Years, the window freezes
for good; with the view saved per timeline (D-18) every reopen froze too. The freeze is the loud
symptom, but an item dated "day 200 of year 100 trillion" is already on the wrong day long before
it. The backend's `int` is a second, lower ceiling: an item past ±2.1 billion cannot be saved at all,
which is why only the *view* ever reached the freeze.

Related, done: BL-01 (label drift at year 1.5 million, patched with `Math.round`), BL-44 (integer
day-of-year for ticks and labels, and the `dayOfYearAt` slack that scales with the year). Both
treated the symptoms of the same root: an absolute double where an integer year belongs.

### The idea

**Split the year from the position in it.** An instant is a pair: an integer year of any size, and
a fraction in `[0, 1)` for the place inside the year. The year never needs decimals; the fraction
never needs magnitude; neither runs out of digits.

**Draw everything relative to the view's centre** (the "floating origin" games and astronomy
software use). The viewport keeps its centre as such a pair. For each item the canvas first takes
"how many years from the centre", as an integer difference, and only *that* becomes a double. On
screen the difference is small at any zoom — a few thousand years at Millennia, a month at Days —
so every pixel, tick and label is exact at year 10^30 as at year 1455. Panning moves the fraction
and carries into the year. Ruler labels add a tick's integer offset to the centre's year and print
the result. Hidden ranges, the reference shift, Shift all items, the BL-41 year offset all become
integer years.

`AbsoluteStart` / `AbsoluteEnd` go. They are the lossy pre-computation, read in 164 places across
30 frontend files, and are derivable from `Year` + `Subtick` on load; the pair replaces them.

### Storage — two honest options

- **A. 64-bit integers.** C# `long`, SQLite's native INTEGER, JS `BigInt`, carried over the bridge
  as strings (JSON numbers lose digits past sixteen). Range ±9.2 quintillion, nineteen digits.
  SQLite sorts and filters natively; Dapper maps it for free. New plumbing: string transport plus
  `BigInt` in the frontend.
- **B. Unlimited digits.** C# `BigInteger`, SQLite TEXT, JS `BigInt`. Any number anyone types.
  SQLite cannot order text years numerically, so sorting moves into memory (a timeline's items are
  loaded whole already) and the one distance-ordered query in `ItemRepo.cs` (`ORDER BY
  ABS(absolute_start - @AbsoluteStart)`) is rewritten. Dapper needs a type handler, `System.Text.Json`
  a converter.

The frontend work is identical in both. **Recommendation: B.** It is the only one that keeps the
word "infinite" true, and the extra backend plumbing is a day, not a week.

### What else "infinite" pulls in

- **The zoom ladder past Millennia.** Rungs generate themselves: tens of thousands, hundreds of
  thousands, millions, and on without end, each a power of ten at the same tick spacing, so zooming
  out never hits a wall either.
- **Writing big years.** `9999932800100000` is unreadable. Digit grouping with thin spaces, named
  magnitudes ("9.99 quadrillion"), or powers of ten (1×10¹⁵); could follow the rung — full digits at
  Years, named magnitudes once the rung itself is in the millions.
- **Inputs.** A number box cannot hold more than sixteen digits exactly. The year box, `LodDateInput`,
  Shift all items and Hide years become text boxes accepting digits, a sign, and perhaps `1e30`.
- **The saved view** (`last_view`, D-18) is a string already and simply carries the big year.
- **Import / export.** Old files with integer years read fine; new files write years as strings.
- **A schema migration**, the first the redesign would need: `year`, `end_year`, hidden ranges'
  `start_year` / `end_year`, characters' birth / death years, the map's `year` / `end_year`.
- **Performance.** `BigInt` arithmetic is slower than doubles by an order of magnitude, but the
  per-render cost is one subtraction per item; everything after is a double.

### Scope

A change at the root of the data model, read by everything downstream: canvas, minimap, archive,
characters, map, calendar, relations, search, edit form, exporter, bridge. Several days with the
suites rewritten alongside. It touches most of the files the other 1.3.0 items touch, so order
matters.

### Decisions needed before code

1. Option A or B.
2. How big years read on the ruler and in the status bar.
3. Before or after the other major changes.

---

## [BL-88] The Archive — one window for everything a timeline holds

**Status:** Phases 1 to 7 done and reviewed (2026-09-30), and the second feedback round on them is
done: *Edit multiple* on Items, Characters, Places and Media, and MISC on the right (see "Second
feedback round" below). Phase 8, the timeline's search, is done too (see "Phase 8" below). Phase 1 is the
window, the Items tab (type chips, sort by date / length / name / importance / date added, search,
Jump / Edit / Delete, hidden character events with Show on timeline), the session trash with its
close confirm, and the sidebar toggles for Characters, Relations, Map and Archive, browser build
included. First feedback round done the same day:

- sidebar dialogs light their button too;
- a row title is a button (jump, or open for a hidden one) and rows are not text-selectable;
- type icons keep the theme's colour, and the item's own colour is a triangle cut into the row's
  top-left corner with a muted edge. If the corner doesn't work, the fallback the user named is a
  dot after the title;
- tooltips come from `HoverTip` (`data-tip`), which places them clear of the pointer;
- icons are larger.

Phase 2 (same day):

- **Schema step 27.** New story columns: status, tense, person, genre, colour, reading order,
  previous story, quotes (JSON), notes. New junction tables `story_characters` (with a POV flag) and
  `story_locations`. Export/import carry them.
- **Stories tab.** A list plus a side panel, like the Characters window.
  - Status, tense and person are fixed choices, and each can be left blank; genre is free text.
  - The next story and the span are derived.
  - The book links are the existing `book_stories`.
  - "Referenced in N" folds out to the citing items, each with Jump / Edit / Delete.
- **Books tab.** Book → chapters (number and title, add and delete) → the items citing each
  chapter. Hidden while there are no books; a **+ Book** tab button takes its place.
- **Trash tab.** The trash is now its own tab, which appears once something is in it. It holds
  items, stories, books and chapters, and the close confirm warns when a shared row is going.
  This replaces the phase 1 Trash button, so chips and search no longer filter the trash.
- **Item editor.**
  - The story picker filters as you type and creates a story when nothing matches.
  - The book search offers **+ New book**, and a chosen book offers **+ New chapter N**.
- **Live updates.** Every story, book or chapter write broadcasts `StoriesChanged`. The Archive
  reloads, the item editor refreshes its list, and the timeline store patches story titles and
  drops deleted stories (`syncStories`).
- **Deferred:** merging stories. The user's words: "maybe let's not merge stories just yet".
  Rename is in.
- **Known gaps:**
  - ~~`story_locations` doesn't survive `.stlm` export/import, because maps aren't exported.~~
    Fixed 2026-11-24 (audit I-3): `.stlm` 2.0 carries maps, places and story places.
  - ~~Importing a pre-step-27 `.stlm` with ids blanks the new details of the stories it carries.
    The stories table takes `INSERT OR REPLACE`, and the old file has none of the columns.~~ Fixed
    2026-11-24: shared rows are upserted with only the columns the file has.

Phase 2 follow-up (same day):

- **Story ↔ chapter.** Schema step 28 adds `story_chapters`. Under each book chip in a story, toggle
  the chapters it is told in; the chip reads "The Long Winter · ch. 4, 6, 8". None picked means the
  whole book. `SaveStory` keeps only chapters of the story's books, and chapter/book deletes clean
  up. In the Books tab each chapter lists its stories as chips that open the story in the Stories
  tab. Stories linked to a whole book are not shown in the Books tab. `.stlm` carries no books, so
  no chapter links either; the full-database import does. (2026-11-24: `.stlm` 2.0 carries the books
  and chapters its items cite, but still not `book_stories` or `story_chapters`.)
- **Unsaved edits.** The Stories and Books tabs track their open draft. Closing the Archive asks
  "Discard changes?" before the trash question, and so does opening another story or book, or
  starting a new one, over an edited draft. In the browser, `beforeunload` covers drafts too.

Phase 3 has started. The lightbox fix is in: `TimelineDataPanel` caches the thumb and the original
side by side and opens the original. A bug found alongside it is fixed too:
`MediaRepo.UnlinkAndPruneImage` counted only item links before deleting a picture, so removing a
map image or a portrait (both are offered by the library picker) from an event deleted it. It now
counts `maps.picture_id` and `characters.portrait_picture_id` as well.

Phase 3, the Media tab (same day). The user chose a list with fold-outs and a Portraits section of
its own:

- **Sections.** Images, Maps and Portraits, by what *this* timeline uses the picture as. A map image
  wins over a portrait, and a portrait over an image. Another timeline's use doesn't move it.
- **Rows.** A thumbnail (click for full size; the arrows step through the list), the name, and
  type · size · dimensions · use count. File-type chips (jpeg counts as jpg), sort by date added,
  usage or size, and search over name, file name and description.
- **Fold-out.** Name and description, saved by `SavePictureInfo`, with the same "Discard changes?"
  guard as the other tabs. *Used by* chips: an item here jumps to it, maps and portraits are plain,
  and other timelines' uses are a count.
- **Delete.** Goes to the trash. If anything shows the picture, a confirm lists every use first,
  other timelines' included. `DeleteMedia` now clears `maps.picture_id` and
  `characters.portrait_picture_id` itself instead of trusting the FKs. `DeletePicture` re-broadcasts
  `ItemSaved` for this timeline's shown items that had it, so the canvas drops the picture.
- **Known gap.** An open map or character window keeps showing a deleted picture until it is
  reopened. The fix, if it matters, is a `PicturesChanged` push.

Feedback round on phases 2 and 3 (same day):

- **Media sections fold.** Each section title folds its rows away, for as long as the window is
  open; the lightbox steps only through what is showing.
- **Span explained.** It was never meant to be typed: it is worked out from the first to the last
  item in this timeline that cites the story. The empty state now says "No item cites it yet".
- **Next story is a picker.** The user chose "one next, one previous": stories make one chain.
  `GetArchiveStories` fills `NextStoryId` (not a column); `SaveStory` unlinks any other follower of
  the chosen previous, and with a timeline it writes the next story's `previous_story_id` and lets
  the old follower go. The item editor's quick create (no timeline) leaves the chain alone. The two
  pickers leave out each other's choice. Longer loops (A → B → C → A) are allowed.
- **Quotes.** The user chose a name box with the timeline's characters suggested, and pull-quote
  cards. `quotes` now holds quotes as arrays of `{ text, speaker }` lines; the old array of strings
  still reads. `StoryQuoteModal` edits one quote, with *Add a line* for an exchange; a card shows a
  single line with "— speaker" under it, and an exchange as speaker / line rows.

Phase 4, Characters and Places (same day). The user chose "fold-out rows, edit elsewhere": both tabs
look things up, and the Characters, Relations and Map windows stay where editing happens. No new
bridge actions; the tabs read `GetTimelineRelations`, `GetMapEvents` and `GetMaps`, and reload with
the rest of the Archive.

- **Characters.** Portrait, name, birth · death · appearance count; search over name, nicknames,
  aliases and faction; sort by name, appearances or birth. The name opens their own timeline; row
  buttons open the Relations and Characters windows. The fold-out lists the items naming them
  (mentions count), their relations worded from their end (the other name opens that person's
  row), and the places they were at.
- **Places.** The Map window's tree (`mapTree.ts`), after the user's first look: a top-level map is a
  place too, so it is a row that can be searched, opened and trashed. A door pin stands in for the
  map behind it, with that map's places indented under it, and a caret folds them away. The name
  opens the map (on the pin, for a place). The fold-out counts everything inside a row: Faerun
  lists what happened at any place on it or on the maps behind its doors (`placesUnder`), along with
  who was there (most often first) and the map it opens into. Search covers names and descriptions,
  and a door also answers to its map's name. Delete goes to the session trash as `place`
  (`DeleteLocation`) or `map` (`DeleteMap`). A map's pins go with it and their items lose the place;
  the maps behind its doors become top-level. Neither is shared, so the close confirm doesn't warn.
- **Who was where** is the map's reading: present only, not mentioned (`whereabouts` over
  `GetMapEvents`).
- **Family tree button:** added in phase 6.
- **Known gap.** The Characters, Relations and Map windows don't broadcast their saves, so an edit
  there shows in the Archive after the next item save or a reopen.

Phase 5, Tags and Notes (same day). The user chose "rename onto an existing one" for the merge, and
"read, jump, edit, trash" for notes. No schema change.

- **Tags.** Listed: the tags this timeline's items carry, and the ones nothing carries. Each row
  shows its count here and "M in other timelines". Sort by name or most used. The fold-out lists
  the items here. The pencil renames in place. A name that is already another tag's asks "Merge into
  X?" and runs the new `MergeTag` (links move with `INSERT OR IGNORE`, so an item carrying both keeps
  one). A merge into a tag waiting in the trash is refused with a hint. Rename and merge happen at
  once; delete is `tag:<id>` in the session trash, and the close confirm counts tags as shared.
- **Notes.** The `notes` table: date and text, search over the text. The date or the crosshair
  jumps (`FocusTimelineItem` with the note's id and time; the id matches no item, so nothing
  pulses). Edit in place with Save / Cancel; delete goes through the trash.
- **Live updates.** `RenameTag`, `MergeTag` and `DeleteTag` broadcast `TagsChanged {Id, Into}`; the
  timeline store renames, merges or drops the tag on its items and in its tag list (`syncTag`), and
  the Archive reloads. `SaveNote` / `DeleteNote` broadcast `NoteSaved` / `NoteDeleted`, which the
  store applies (`syncNote`, `removeNote`), so the Notes panel follows the Archive.
- **Fixed alongside.** `SaveNote` and `DeleteNote` caught their own errors and replied without
  logging the stack. They now throw, and the router's safety net logs and replies.
- **Known gaps.**
  - Filter rules and saved presets that name a merged-away or deleted tag id keep it: the rule
    stops matching anything.
  - An open item editor keeps showing a tag's old name after a rename until it is reopened.

Phase 6, family tree and calendar (same day). The user chose "its own small window", opened from
the Archive's Characters rows, the Characters window and a portrait's right-click; "the living,
with an age" for birthdays; and small icons.

- **Family tree window.** `OpenFamilyTreeWindow` opens a second `f_Relations` with `TreeOnly`, which
  loads `relations.html?…&only=tree`. It shows the genogram alone: no sidebar, no view buttons, no
  "How are they related?" entries in the menu. Clicking a relative re-roots it, as in the relations
  window. One at a time: a second call re-roots it with a directed `SetTreeRoot` push rather than
  the `FocusCharacter` broadcast, so the two windows don't steer each other. Not pre-warmed, no
  sidebar icon, and it closes with the timeline. Browser build: popup `storytimeline-family-tree`.
- **Year calendar.** *Birthdays* and *Deaths* toggles next to *Items* (`lifeMarks` in
  `calendarMath.ts`):
  - A birthday shows for everyone born by that year and alive on the day: "Mira turns 30", or "is
    born" in the birth year.
  - A death anniversary shows from the year after: "Aldric died 25 years ago".
  - Only dates picked to the day show; a birth known to the month or the year has no day to fall
    on.
  - A cake or a cross in the character's colour, up to three per day, then a count; the day's
    tooltip lists them after the items.
- **Fixed alongside.** `GetCalendarById` caught its own errors and replied without the stack; it now
  throws to the router's safety net. The year calendar logged a failed calendar load without the
  message, and a failed item load without telling the user; both now say so.
- **Known gaps.**
  - The calendar reads the cast once when it opens; a character saved meanwhile shows at the next
    open, because the Characters window doesn't broadcast its saves.
  - The toggles are not remembered; both start on.
  - Someone with no death date keeps having birthdays for ever.
  - F5 in the family tree window goes back to the character it was opened on.

Phase 7, MISC and bulk edit (same day). The user chose checkboxes with a bar, add-or-remove for tags
and stories, sessions as a list with fold-outs, prune and merge, and sub-tabs with Trash kept as
its own tab.

- **Bulk edit.** Each Items row has a checkbox, and shift-click ticks a run. *Select all shown*
  honours the chips and the search. While anything is ticked, a bar under the list offers LOD,
  Importance, Colour, Tags, Story and Trash. `BulkEditItems` changes one field on every ticked item
  in one transaction (`ItemRepo.BulkEdit`), then broadcasts `ItemSaved` for each.
  - A character's birth and death items keep their colour.
  - A tag typed in that doesn't exist yet is created.
  - Remove only offers a tag that exists.
  - A tick that a chip or the search hides stays ticked but is left out of the edit until its row
    shows again.
  - Hidden birth/death rows and the timeline's start/end markers can't be ticked.
  - The Archive's reload on `ItemSaved` is debounced (150 ms), so a hundred pushes cause one
    reload.
- **MISC tab** with three sub-tabs.
  - **Loose ends** (`looseEnds` in `archiveItems.ts`) has six sections, all folded to start with:
    - pictures nothing shows;
    - tags on nothing;
    - stories no item cites;
    - characters with no birth;
    - items with no description, which counts only events, periods, ages and notes (types 1, 2, 3
      and 5): pictures, bookmarks and character events rarely have one;
    - titles used more than once, compared trimmed and case-blind.
  - **Hidden ranges** lists each range with *Restore*. `SaveHiddenRange` and `DeleteHiddenRange`
    now broadcast `HiddenRangesChanged`, so the timeline follows. They and `ShiftTimelineItems`
    lost the catches that replied without logging.
  - **Sessions** lists each worked day, newest first, with a line where the last export stopped.
    - A day folds out what changed on it.
    - *Prune N empty days* (`PruneSessionDays`) drops the sealed days that changed nothing. Those
      days are no longer listed (`emptyDays` counts them).
    - *Merge* (`MergeSessionDays`) folds neighbouring sealed days into one, newest edit winning.
      It never takes in today, and never takes days from both sides of the last export. The page
      says which rule blocks it; the backend checks the same again.
- **Known gaps.**
  - Bulk edit sends one `ItemSaved` per item (four reads each). A thousand-item edit may want a
    batch push.
  - A merged day can't be split again. The confirm says so.

Review pass over phases 1 to 7 (same day). Three review agents read the tabs, the window shell and
the backend. Fixed:

- **Drafts.**
  - A story or book draft whose row drops out of the list is kept while it is dirty. It is dropped
    only when it went to the trash or has nothing to lose.
  - A save that lands after the writer moved to another draft no longer marks that one clean.
  - The Books save reads the chapter list it sent, not the one showing when it returns.
  - The Notes tab now has the "Discard changes?" guard and counts in the close check.
- **Trash and hidden rows.**
  - Emptying the trash takes entries off by identity from a copy of the list. Anything trashed
    during the wait is asked about again rather than deleted unasked.
  - Hidden birth/death rows are built from the cast, so a character's hidden events are listed
    once.
  - The bulk bar refuses to add a tag that is in the trash, and a tag rename refuses to merge into
    one.
- **Errors.**
  - `logError` (api.ts) logs with the stack without the alert, for pages that show their own
    banner. The Archive and the bulk bar use it.
  - A failed load no longer wipes an earlier error.
  - The store's load notice joins the banner rather than replacing it.
  - Sessions checks the merge reply.
- **Small.**
  - A bulk dialog can't be closed while its change is on its way.
  - The Importance slider shows focus.
  - `HoverTip` is capped to the window width.
  - A story's place chip says when the place is in the trash.
- **Backend.**
  - The item editor opened from the Archive or the Characters window is owned by the timeline
    (`HandleOpenAddEditItemWindow` walks to the root owner). Closing the Archive used to dispose
    it, half-typed edits and all.
  - A replace import (`.stlm` with ids, and the full-database import) clears the timeline's
    `story_characters` rows, and the full import its `story_locations` too, before the cascade.
    The characters come back with the same ids, and links the file lacks used to come back with
    them.

Known gaps from the review:

- Closing the timeline closes the Archive without asking, and any open draft goes with it, the same
  as the trash queue (see Decisions).
- ~~A replace import of a `.stlm` deletes the timeline's maps and places. The timeline delete
  cascades to `maps`, and a `.stlm` carries none. This predates BL-88 and ships with the map
  feature in 1.2.0.~~ Fixed 2026-11-24 (audit I-3): the file carries them, and an older file that
  does not keeps the ones in the database.
- A replace import writes `stories` and `tags` with `INSERT OR REPLACE` while foreign keys are on.
  (2026-11-24: the `.stlm` import no longer does; the full-database import still does, audit I-18.)
  Per the review, the delete half cascades to other timelines' `item_story_refs`, `book_stories`
  and `item_tags`. This is not confirmed by a test. It is also why an old `.stlm` blanks the new
  story details (phase 2 gap). The fix is an `ON CONFLICT DO UPDATE` upsert in both importers.

Second feedback round (same day). The user: "the checkboxes should only appear when a "Multi
select" switch is flipped, usually they are unused", and "Characters, places, media, tabs all need
the multi-select option, with their own multi-select features".

- **Edit multiple.** A switch (`ArchiveMultiSwitch`) on Items, Characters, Places and Media. The
  checkboxes show only while it is on, and turning it off clears the ticks. *Select all shown* is a
  toggle: it clears when everything shown is ticked. One composable (`useMultiPick`) holds the ticks
  for all four tabs; the bars share the `ab-*` styles in `ArchiveApp`.
- **Characters** (`ArchiveCastBar`). Trash, faction, colour and *Show on timeline* save each ticked
  character through `SaveCharacterFull`. *Set relationships* (`BulkRelate`) gives every ticked
  character the same relation to one person, from either end ("all adopted by the same parent",
  "all hate the same guy"). It adds by default; *Replace* first drops the ticked characters' other
  relations of that type. The relations are undated.
- **Places** (`ArchivePlaceBar`, `BulkEditPlaces` → `MapRepo.BulkEdit`). Trash, pin colour, reset
  pin look, and *Move under a different map*. A pin keeps its x/y fraction, so it lands on the
  same spot of the new picture. A top-level map becomes a door pin at the middle of the target
  map. Maps inside a ticked row can't be picked as the target.
- **Media** (`ArchiveMediaBar`, `BulkEditMedia` → `MediaRepo.BulkEdit`). Trash (asks once when any
  ticked picture is in use), *Put on an item* (search + list; character birth/death items and the
  timeline markers are left out), and *Take off this timeline's items*. Taking off never deletes a
  picture, and a character's birth and death items keep their portrait. The items changed are
  pushed as `ItemSaved`.
- **MISC** sits on the right of the tab row, apart from the others, and its sub-tabs are sideways
  tabs down the left edge rather than pills.
- **Tag field** placeholder reads "Pick a tag, or type a new one".
- **Errors.** Bridge handlers that caught an error and replied without logging it now log the stack
  (`Logger.Error("Bridge/<Action>", ex)`): the image link/unlink, duplicate timeline, layout,
  calendar, filter rule and preset, and misc setting handlers.
- **Known gaps.**
  - The Map window doesn't follow a Places batch edit until it is reopened.
  - Several top-level maps moved at once all land on the middle of the target map.

Phase 8, the timeline's search (same day). The user chose a floating panel.

- **Panel.** Ctrl+F or the strip's Search button opens `TimelineSearchPanel`. It floats over the
  canvas, can be dragged by its header, and keeps its position for the session.
  - Ctrl+F while the panel is open puts the cursor back in the box.
  - Esc closes it, from the box or from the canvas.
  - The strip button lights while it is open.
- **Matching.** `timelineMatches` (in `archiveItems.ts`) looks at the title, the description and
  tag names, and lists the hits by date. Only items the canvas draws are searched
  (`filteredItems` + `dimmableItems`), so a filtered-out item is not found.
- **Stepping.** Enter goes to the next match and Shift+Enter to the previous one. The up and down
  buttons do the same. The first step starts from the middle of the view (`stepMatch`). Every step
  pans to the item and makes it pulse. Clicking a row in the list goes to that match.
- **Errors, all of them shown.** Every `console.error` in the frontend now goes through
  `logError`, which logs the stack. These catches used to log and say nothing, and now tell the user:
  - `itemDetails` (once a session);
  - the reference timeline restore;
  - the Relations window's remembered pins and sliders.

  These catches were not logged at all, and now log and show:
  - CalendarApp's save and its zoom-level parse;
  - CalendarManagerModal's load;
  - Export's session summary;
  - TimelineSettingsModal's save, which also left the button stuck on "Saving…".
- **Tooltips.** Every native `title` tooltip is now `data-tip`, and every page mounts `HoverTip`.
  Icon-only buttons got an `aria-label`, and the e2e selectors changed to `[data-tip=…]`. Props
  named `title` (BaseModal, ConfirmModal, WindowTitleBar) stay.
  - **Known gap.** The clickable divs in App.vue's DB menu and ProjectContainer's row actions lost
    the accessible name `title` gave them. The fix is to make them `<button>`s.
  - **Not checked in the app.** Tips on disabled buttons depend on a recent WebView2 passing mouse
    moves through.

A management window opened from the timeline sidebar. It stays open while you work in it, and it
closes when its timeline does. It follows the old version's Archive layout, built with the app's
theme variables. **Scope is the open timeline.** Stories, books, pictures and tags are shared
between timelines, so their tabs say so. They also list the unused shared rows (orphan stories
and pictures), because those rows are what the Archive is for cleaning up.

### Decisions

- **Session trash.** Delete does not delete. It queues the row in the MISC → Trash sub-tab, where
  it can be restored while the window is open. Closing the Archive (the X, Alt+F4, the sidebar
  icon) lists everything queued in one `ConfirmModal`: "You decided to delete the following
  items… this can't be undone". Cancel keeps the window open. There is no schema change. When the
  *timeline* closes, it takes the Archive with it and the queue is dropped: nothing is deleted
  that was not confirmed. The user's words: "Trash for now but consider the idea of the remove on
  close".
- **Jump** asks the timeline to go to an item's start. For a character, that is their birth or
  first appearance.
- **Hidden character events**: the birth and death items of a character whose *Show on timeline*
  switch is off. They are listed in Items with a **Show on timeline** button, which turns the
  character's switch on (both items come back) and then jumps to it.
- **Sidebar toggles**, for every window opened from the sidebar (Characters, Relations, Map,
  Archive). The icon lights up while the window is open, and clicking it again closes the window.
  The windows announce `WindowOpened` / `WindowClosed`, so the icon stays right even when the
  window was opened from somewhere else.
- The old `TagManagerModal` stays.

### Phases

1. **Window + Items.** The window itself. The Items tab has type chips, a sort (date, length,
   name, importance, type), search, and rows showing title + type icon, date or range, and short
   description. Each row has hover Jump / Edit / Delete, and hidden character events appear with
   Show on timeline. This phase also covers the session trash with its close confirm and the
   sidebar toggles.
2. **Stories & Books + schema.** Editable stories with a wider schema:
   - summary, status, POV characters, colour, reading order and a span derived from the items;
   - previous/next story, a book link, tense, person, quotes, linked characters and places,
     notes and genre.

   Also: a "Referenced in" fold-out (each entry goes to the item, with jump/edit/delete),
   rename (merge deferred), and Books → Chapters → Items. The Books tab is hidden when there are
   no books.
3. **Media + lightbox fix.**
   - Two sections: Images and Maps (any picture used as a map's picture).
   - Search, file-type chips, and sort by date added, usage or size.
   - A fold-out of what uses each picture, with name and description editable.
   - Click to open full size.
   - Deleting warns about every item and map that uses the picture.
   - Also here: `TimelineDataPanel` lightboxes showing the thumbnail instead of the full image.
4. **Characters & Places.**
   - Characters: birth and death, reference counts, an items fold-out, relations as a list or in
     the relations window, a family-tree button, and places cross-referenced. Clicking a character
     opens their own timeline.
   - Places: grouped by map, with reference counts, a characters-who-were-there fold-out, an items
     fold-out, edit/delete and jump to the map.
5. **Tags & Notes.** Tags get usage counts, an items fold-out, rename/merge and delete. Notes are
   the `notes` table (not type-5 items), each with click-to-jump.
6. **Family tree + calendar.** A simple window with the relations tree chart. The year calendar
   gets birthdays (whatever year is shown) and death anniversaries as toggles.
7. **MISC + bulk edit.**
   - Loose ends: unused pictures, tags on nothing, empty stories, characters without a birth, items
     without a description, duplicate titles.
   - Hidden ranges (list and restore), and Sessions (each day and what changed, prune empties,
     merge).
   - Trash.
   - Multi-select bulk edit for LOD visibility, importance, colour, tags and story.
8. **Find on the timeline (Ctrl+F).** Added 2026-09-30: "we need a search in the timeline as
   well, a sort of ctrl+f feature". Agreed the same day:
   - a small floating panel over the canvas that can be dragged, with the search box, visible
     up/down buttons, "N of M" and the list of matches;
   - Enter / Shift+Enter step through the matches and pan to each one;
   - Ctrl+F and the strip's greyed-out **Search** button open it;
   - title, description and tags are searched;
   - the timeline only: "Other windows have their own search and filter bars, the timeline needs
     it for easy access so the user doesn't have to open the archive every time".

---

## [BL-18] Audit follow-ups — known issues deliberately not fixed yet (good to know)

**Status:** Resolved. Moved to 1.1.0 (2026-09-20), then to 1.2.0 (2026-09-21), because what was
left was internal. All 10 planned items addressed; since then also done: 30 s bridge request timeout
(FC-C1, `api.ts`), deleted items' Konva nodes destroyed (TC-H1), minimap static + dynamic layers
(TC-H2), icon convention settled — CLAUDE.md now says Phosphor for everything new, Remix only
survives in the older components, no sweep. The last four — the FC-C1 deeper fix, heavy handlers
on the UI thread (H1), the panels' double `GetItemForEdit` (TC-H5) and the z-index token scale —
were done for 1.2.0 (2026-09-23); see the sections below. Reopened and closed again 2026-09-26:
rejecting was only half of FC-C1 — a handler that never catches still leaves its own UI stuck.
Reopened a third time the same day over the `BackendAPI.send()` gap, which turned out to be
pointing at the wrong thing: the bug was in the net that reports uncaught failures, not in
`send()`. Closed again, with one known cosmetic gap recorded below. Reopened a fourth and last
time for the **robustness audit** (2026-09-26): a full read of the codebase against this item's
own rule, written up as `docs/audit-2026-09-26-robustness.md`. All of it — H1–H4, M1–M8, L1–L3,
plus the character-save rewrite — landed 2026-09-27 in `05f4b5b`; see the section below. The
companion `docs/audit-2026-09-26-code-quality.md` is **deferred to 1.3.1** by the user. The 1.2.0
redesign's code pass crossed two of its fourteen points on the way: the root `Database/` folder
of #12 went with the dead `DatabaseImportUI.cs`, and the pump of #14 moved into
`BridgeDispatcher`. The other twelve stand as written. The redesign's own list of what is next
is in `docs/redesign/code-refactor.md`.

### Data integrity — RESOLVED

- ~~**V2 backup import silently drops entire tables** (DB-C2)~~ — **Fixed.** `DatabaseImporter.ImportV2Backup` now restores lod_profiles, layout_settings, filter_presets, notes, timeline_hidden_ranges, and timeline_filter_rules. Copy order correct.
- ~~**V1 import writes character↔event links into a dead table** (DB-H1)~~ — **Fixed.** V1 import now maps `item_characters` → `item_character_appearances` correctly.
- ~~**`SetDataRoot` can silently create a fresh empty DB** (L5)~~ — **Mitigated.** `AppSettingsModal.vue` shows a warning before the action ("Use this folder will load whatever data already exists there") and informs the user after if `isNewDb` is true. Not a blocking issue.

### Bridge / architecture — RESOLVED

- ~~**`request()` resolves on backend error payloads** (FC-C1)~~ — **Fixed.** The offline path and
  a 30 s timeout already rejected; since 1.2.0 a reply carrying `status: 'error'` rejects too, with
  the backend `message` on the `Error` and the whole payload (including `detail`, the C# stack, and
  per-action flags such as `reported`) on `err.payload`. The hand-written `?.status === 'error'`
  checks were swept in the same pass, and an `unhandledrejection` listener in `api.ts` shows the
  last uncaught one rather than leaving it in the console.
- ~~**A handler that never catches leaves its own UI stuck** (FC-C1, second half)~~ — **Fixed
  2026-09-26.** The global net can say what went wrong; it cannot put the modal that asked back
  together. Every one of the twelve bridge calls in `AppSettingsModal.vue` went uncaught, so a failed
  backup or data-folder move alerted once from nowhere in particular and then sat on "Working…" with
  the button disabled until the modal was closed — and a bridge *timeout* carries no payload, so the
  net skipped it and said nothing at all. They now go through one `guard(what, call)`: logs with
  `payload.detail` (the C# stack), shows the message in the modal's own feedback row unless
  `payload.reported` says the backend already put a dialog up, and clears `isBusy` in `finally`.
  Catching there also keeps the global net quiet, so the failure is reported once rather than twice.
  `backup.spec.ts:177` is the test that caught it; `backup` went 22/1 → 23/23.
- ~~**Two swallowed catches in `timelineStore.ts`**~~ — **Fixed 2026-09-26**, found by grepping the
  file after the modal. `loadTimelineData`'s catch was a lone `console.error`, so a timeline that
  failed to load opened as an empty canvas — indistinguishable from an empty timeline. And
  `loadFilterPreset` had a bare `catch { return; }`, so a preset whose `RulesJson` will not parse did
  nothing whatever when clicked and left no trace. Both now log and alert, the same remedy
  `loadKinItemIds` twenty lines up was already using. The file's other two catches were already right:
  `loadKinItemIds` alerts and carries on without the family, and `restoreReference` drops the
  reference and puts the reason on `referenceError`, which `ReferenceTimelineModal.vue:69` shows.
- ~~**The error net only reported the failures the backend could describe** (FC-C1, third pass)~~ —
  **Fixed 2026-09-26.** Recorded here as the `BackendAPI.send()` gap, which is where tracing it
  started and not where it was. A bridge call can fail four ways, and the `unhandledrejection` net
  tested `err.payload` — which only an error *reply* carries. So a **30 s timeout** and a **dropped
  connection** rejected with a bare `Error` and the net skipped both, leaving the news in the
  console. Those are precisely the failures where nothing can be saved: `failAll` even writes
  "The connection to Story Timeline closed. Reload the page." for a human to read, and no caller
  that failed to catch ever showed it. All four paths now go through one `bridgeError(message,
  payload?)` that sets `bridge: true`, the net keys on that instead, and `alertBridgeFailure`
  dedupes on the message text for 5 s — `failAll` rejects every request at once, and six identical
  alerts is worse than the silence it replaces. `transport.test.ts` went 8 → 11: the mark asserted
  on all four paths, plus the dedupe.
- The three paths that were **already covered by accident**, which is why this hid so long: the
  WinForms `Dispatch` catch shows its `MessageBox` for any exception regardless of `MessageId`
  (`MessageRouter.cs:155`), `runInBrowser` alerts regardless of `messageId` (`api.ts:134`), and
  every action that uses `send()` today is shimmed in `browserHost.handlers`, so none of them ever
  reach the socket. That last one makes `send()`'s own offline branch **unreachable as things
  stand** — the report added there is for the next `send()` action that is not a host action, not
  a live fix. Kept rather than left as a trap, and the test drives it with `DeleteNote`.
- ~~**`EditItem.loadData` swallowed its catch**~~ — **Fixed 2026-09-26**, the same bug in
  `loadTimelineData` that this item fixed earlier in the day, in a file that pass did not reach,
  and the one with teeth. The catch was a lone `console.error`, so a load that failed left
  `item.value` as the default built at the top of the function — blank title, year 0, and a fresh
  `crypto.randomUUID()`. The form came up empty with no explanation and `isNew` still `false`, so
  it read as an ordinary edit: retype the description, hit Save, and the new UUID wrote a **new
  untitled item at year 0** while the real one sat untouched. Reachable without any crash, because
  `_dataPump` is one chain across every window and the 30 s timer starts when the request is sent,
  not when it is dequeued — a backup with media queues an editor's three loads behind it. Now it
  logs with `payload.detail`, says so in the modal's own error row, and sets `loadFailed`, which
  blocks `save()` at the top so the button, `Ctrl+S` and the discard prompt are all covered.
- ~~**Still open, cosmetic:** on Windows an uncaught handler exception now shows two dialogs — the C#
  `MessageBox` from `Dispatch` and the net's own alert. `reported` already exists for exactly this
  and only `ImportDB` sets it (`DataActions.App.cs:257`); the fix is for the generic catch to set it
  too. Over-reporting, so it can wait.~~ — **Fixed in the 1.2.0 redesign**, the other way round.
  The one catch now lives in `BridgeDispatcher.Dispatch` for both hosts: it logs, replies with the
  error, and hands the failure to the host's box only when the message has no `messageId`, so
  nothing on the page is waiting to show it. One failure, one message.

ponytail: one wrapper rather than a `try` per handler — the remedy is identical every time, and a
per-handler `try` is exactly what got forgotten twelve times. Upgrade path if a handler ever needs a
different remedy: it catches for itself, and `guard` stays for the rest.
- ~~**Desktop handlers run synchronously on the UI thread** (H1)~~ — **Fixed.** `MessageRouter`
  queues every message onto one static `Task` chain (`_dataPump`) instead of running it in the
  WebView2 event: data-layer actions run there, and only what needs a window, a file dialog or a
  shell hops back via `RunOnUi`. One chain across every window keeps the arrival order and the
  one-at-a-time SQLite access the UI thread used to give for free; the three callbacks that reach
  back into WinForms (`OnSettingsApplied`, `OnChromeThemeApplied`, `OnImportMigrationFailed`)
  marshal themselves. Narrowed by BL-68: the server host already ran `DataActions` off any UI
  thread, so this was the WinForms host alone.
- ~~**`ShowDialog` inside WebMessageReceived** (H2)~~ — **Fixed.** All dialog calls wrapped in `BeginInvoke`.
- ~~**`MoveDataFolder`/`CreateBackup` copy a live SQLite file** (H5)~~ — **Fixed.** `CreateBackup` uses `VACUUM INTO`; `MoveDataFolder` now uses `ItemRepo.VacuumInto()` instead of `File.Copy`.
- ~~**`GetTimelineStories` name is misleading** (CT-M1)~~ — **Fixed.** Renamed to `GetAllStories`.

### Dead weight — RESOLVED

- ~~**`SettingsApp.vue` is broken boilerplate** (PG-C2)~~ — **Deleted.** `SettingsApp.vue`, `settings.ts`, `settings.html` removed; vite entry removed.
- ~~**Dead layout settings render in the Settings UI but are consumed nowhere** (TC-C2)~~ — **Fixed.** Hover Line group, `TimelineJumpToYearAnimationLength`, `TimelineTickMarkerFontSize`, `TimelineNonYearTicksSmaller` are all wired into the canvas.
- ~~**Dead backend code**: `SaveItemWithTags` in `Database/ItemRepo.cs`~~ — **Deleted.** Method removed entirely. `GetTimelineItems` and `InsertDefaultPreset` already removed.
  Note: `relationship_types`, `timeline_calendars`, and `item_characters` are reserved schema
  for future modules (BL-17 character relations, multi-calendar support, character event links)
  — not dead, do not remove.

### Type checking — RESOLVED

- ~~**`npm run build` fails its own type-check**: 194 `vue-tsc` errors, so the build script was
  only ever run as `vite build`.~~ **Fixed (2026-09-23).** 139 of them were the test suite being
  checked against the app's config: `tsconfig.app.json` excluded `src/**/__tests__/*`, a path that
  has never existed here — the tests live in `src/test/`. The exclude is correct now and
  `tsconfig.vitest.json` checks the suite with `noUncheckedIndexedAccess` off (an `arr[0]` in a
  fixture is not a finding) and Node's globals for the Playwright specs. The remaining 55 were
  hand-fixed rather than silenced, and four were real: `renderGrid` threw on a null
  `layoutSettings`, a missing `YEARS` formatter crashed the grid draw, a `let` assigned only inside
  callbacks was read back as `never` so the settings search never scrolled, and three e2e capture
  hooks were `if (cond)\n  ;(expr)` — the semicolon was the if-body, so they always fired.
  `npm run build` runs the type-check again.

### Custom-calendar correctness (core-feature gaps)

- ~~**`LodDateInput` hardcodes Gregorian month lengths** (MD-H3)~~ — **Fixed.** `MONTH_LENGTHS` and `SEASON_NAMES` constants removed. New props `monthLengths`, `seasonNames`, `weekCount` added. `EditItem.vue` now calls `parseCalendarDef(YearDefinition)` and passes all four values to both date inputs.
- ~~**NotesPanel distance math hardcodes Gregorian** (TC-M13/FC-H4)~~ — **Fixed.** `formatSpecific` now decomposes via `store.calendarConfig.months` (actual month lengths from `startDay` differences) and `cfg.weekLength`. `formatApproximate` uses `cfg.yearLength`, `cfg.months.length`, `cfg.seasons.length`, and derived weeks-per-year. `formatPoint` now uses `store.activeFormatRegistry` instead of the static module-level `FormatRegistry`.

### Store correctness — RESOLVED

- ~~**`loadFilterPreset` resurrects old rules** (FC-H1)~~ — **Fixed.** DB writes (delete old, save new) now complete before in-memory state is updated, so a failure leaves the store consistent with what's actually in the DB.
- ~~**Concurrent `loadTimelineData` calls tear state** (FC-H2)~~ — **Fixed.** Sequence token check added after the second `await Promise.all` (filter rules + misc settings), not just after the first bridge call.
- ~~**Filter data maps go stale after item edits** (FC-H3)~~ — **Fixed.** `upsertItem` now accepts tag/character/story link arrays and `hasPicture` flag; `ItemSaved` push extended in `HandleSaveItem` to include `ItemRepo.GetItemLinksById()` output so all four filter maps stay current after every save.

### Performance (canvas stack)

- ~~**Minimap rebuilds its entire Konva scene per mouse-move** (TC-H2)~~ — **Fixed.**
  `TimelineMinimap.vue` keeps a static content layer and a `dynamicLayer` for the NOW line /
  viewport rect.
- ~~**Deleted items' Konva nodes are hidden, never destroyed** (TC-H1)~~ — **Fixed.** `evictNode()`
  in `TimelineCanvas.vue` destroys the cached nodes on delete and on `upsertItem`.
- ~~**DataPanel + GalleryPanel double-fetch `GetItemForEdit` per item per pan** (TC-H5)~~ —
  **Fixed.** `utils/itemDetails.ts` holds one `WeakMap<TimelineItem, Promise<ItemForEdit|null>>`
  that both panels read through, so an item is fetched once however many panels want it and the
  gallery stops re-fetching on every pan. Keyed by the item object rather than its id: `upsertItem`
  replaces the object on save, which drops that entry by itself, so there is nothing to
  invalidate by hand.

### Styling consolidation (staged plan in AUDIT_FINDINGS §8)

- ~~**No design tokens; three competing accent systems; two surface systems** (ST-H1–H4): ~230
  color literals, 9 backdrop darknesses, a z-index ladder with real conflicts, no global
  font-family (some windows fall back to serif).~~ **DONE** — `:root` token block in `main.scss`
  (`--app-bg/surface/border/text/accent` family + new `--app-save-accent`, `--app-danger`);
  `font-family: system-ui` + global scrollbar rule added; 18 component/page `<style>` sections
  swept; `canvasTheme.ts` created so Konva reads tokens at runtime; `applyAppTheme` clears
  canvas cache on theme change; `ChromeTheme` (TS + C#) includes save-accent. Remaining bare
  literals are intentional: DB-stored LayoutSettings defaults (TimelineSettingsModal script),
  canvas context-menu semantic colors (dark-canvas overlay), and data-driven item color
  fallbacks. Icon convention settled in CLAUDE.md instead of a sweep.
- ~~**z-index ladder with real conflicts** (part of ST-H3)~~ — **Fixed for 1.2.0.** The app-wide
  rungs are named in `main.scss` — `--z-modal`, `--z-notification`, `--z-lightbox`,
  `--z-menu-backdrop`, `--z-menu`, `--z-menu-sub` — and the twelve raw 9000/9001/9500/9998/9999/10000
  literals now use them. Stacking that only matters inside one component stays a plain small
  number there, on purpose.
- ~~**`BaseModal` extraction** (MD-H1/H2): ~700 lines of duplicated modal chrome across 11 modals
  with inconsistent Escape/backdrop/z-index behaviour.~~ **DONE** — `BaseModal.vue` created; 12 of 13
  modals converted (backdrop + panel + Escape key + `#header`/`#footer` slots). `TimelineItemViewModal`
  intentionally skipped (themed viewer, incompatible design).
- ~~**Icon convention**: 19 of 20 modal/picker files contradict the CLAUDE.md Remix-vs-Phosphor
  rule — at this scale, decide whether to fix the components or change the convention.~~
  **Settled (2026-09-20)** — the convention changed to match the code: Phosphor for everything
  new, Remix stays in the older components until touched. No sweep.

### Robustness audit, 2026-09-26 — RESOLVED (2026-09-27, `05f4b5b`)

`docs/audit-2026-09-26-robustness.md`, every item, scoped by the user before any code was written.
The audit doc carries the same list with the detail; this is the short form.

- ~~**No global error net in the frontend** (H1)~~ / ~~**nothing in the frontend reaches the log
  file** (H2)~~ — **Fixed together**, because they were one change. `api.ts` exports the net: a Vue
  `app.config.errorHandler`, a `window` `'error'` listener and the `unhandledrejection` listener
  with its bridge-only guard dropped, all funnelling through one `reportError(context, err)` that
  mirrors `MessageRouter.Dispatch` — log, then tell the user. A new `LogFrontendError` action
  writes message, stack and context to `app.log` and replies with the log's path, since the page
  has no file access of its own. **Both halves of the app now name the log file when they
  complain** — the user's own addition to the brief: nobody knew there was one.
- ~~**`SessionChanges.Apply` deletes rows with no backup and no transaction** (H3)~~ — **Fixed as
  the user directed**: one `BeginTransaction` around the whole loop, and `DeleteItem` /
  `SaveItemFull` overloads that take the connection and transaction, rather than a pre-flight
  backup. Session changes are applied on the user's approval, so the thing to protect against is a
  half-applied merge, and not committing rolls the lot back on dispose. The per-item ceiling
  documented in that file is gone with it.
- ~~**Three bare `catch { }` in the V1 legacy import** (H4)~~ — **Fixed.** Each now logs the row it
  lost and counts it, and the import **reports what a legacy backup could not carry** instead of
  claiming success. The `Debug.WriteLine` on the rollback path — invisible in Release, which is
  precisely what `Logger`'s docstring exists to stop — is a `Logger.Error`.
- ~~**`lodAnim` and the dimming timeout outlive the component** (M1)~~ — **Fixed.**
  `onBeforeUnmount` cancels both.
- ~~**`loadFilterPreset` destroys before it creates** (M2)~~ — **Fixed.** New rules are written
  first and the old ones dropped after; they carry fresh ids, so both sets coexist for the moment
  in between rather than the timeline having no filters at all if the write fails.
- ~~**`clearAllFilters` fires N floating promises** (M3)~~ — **Fixed.** Awaited like every other
  writer in the store.
- ~~**Thumbnails decode synchronously on the shared `_dataPump`** (M4)~~ — **Fixed.** `WithThumbs`
  returns the originals on a cache miss and generates off the pump, so the first open of a large
  library no longer queues every other window's bridge traffic behind an image decode.
- ~~**The log file never rotates** (M5)~~ — **Fixed.** `app.log` rolls to `app.1.log` past 5 MB.
- ~~**Character save is a non-atomic four-step sequence** (M6)~~ — **Rewritten**, the piece the user
  called out by name. See BL-15.
- ~~**`ImportAndSaveMedia` never sets Width/Height** (M7)~~ — **Fixed.** `ReadDimensions` reads the
  header only, no full decode; every `pictures` row used to be written 0×0.
- ~~**`DeleteMedia` orphans a locked file silently** (M8)~~ — **Fixed.** The `File.Delete` is
  caught and logged by path, so an orphan is at least on the record.
- ~~**Backups sorted by filesystem timestamp** (L1)~~ — **Fixed.** Prune and list both read the
  `yyyyMMdd_HHmmss` off the file name. Copying the backups folder used to make the prune delete the
  twenty oldest.
- ~~**Two idioms for `VACUUM INTO`** (L2)~~ — **Fixed.** Parameterised in both; the interpolated
  form broke on a data root with an apostrophe in it.
- ~~**The genuinely silent frontend catches** (L3)~~ — **Fixed the one that mattered.**
  `CalendarApp`'s unparseable `YearDefinition` now says so, and says that saving from there would
  overwrite the real calendar with the defaults on screen. The two documented ones
  (`timelinePrefs`, `itemDetails`) stay silent on purpose — both were the right call.
- ~~**Still open, cosmetic** — the double-dialog gap two sections up is unchanged: `reported` is
  still set only by `ImportDB`. Over-reporting, so it can still wait.~~ — **Fixed in the 1.2.0
  redesign**; see the entry two sections up.

New real-E2E coverage went in with it, for the 1.2.0 features that shipped without any: the item
editor's character side and open ends, About/Licenses and Help, the settings tabs, sliders and
unsaved guard, per-LOD tick distance, and the character-focused timeline window. One product bug
fell out of writing them — `EditItem.discard()` left the clean snapshot stale, so after *Cancel*
then *Discard* the next item opened in the reused window was asked about edits already thrown
away. Green on a fresh seed: **260 real E2E, 884 Vitest, 471 .NET**, type-check clean.

---

## [BL-15] Characters module

**Status:** Done for 1.2.0 (2026-09-24). Design agreed with the user; **all six phases (0–5)
done**, plus the six phase-2 follow-ups the user asked for after using it and the two phase-3 ones
below. Phase 5 is BL-17, shipped as BL-73 (the window), BL-76 and BL-77 (the views). What is left
is "Later, not in this plan" at the end of the design — optional ideas the user has for this area,
never specified because the phases were not finished until now. Worth a conversation before 1.2.0
closes.
**Save rewritten 2026-09-27** (`05f4b5b`), the one thing the robustness audit found wrong here
(M6) and the one the user asked for by name. The save was five bridge calls on five connections —
plan the generated items, `SaveCharacter`, delete the dropped ones, save each generated item, link
the portrait — so a failure part way left a `characters` row whose `birth_item_id` / `death_item_id`
pointed at no `items` row, and a retry started from the half-written state. It is now one
`SaveCharacterFull(character, droppedItemIds, birthItem, deathItem)` in one transaction: the
character, the items *Show on timeline* owns, their tags, appearances and portrait links, and the
items the character stopped owning. The page plans onto a **copy**, so a failed save no longer
strands the draft holding ids nothing ever wrote. Tests: `CharacterRepoTests` covers both the write
and the rollback; `CharactersApp.test.ts` covers the one-call shape.
Six phases below, each shippable on its own. Phases 4 and 5 are BL-17.
**Priority:** 1

Full character management: create/edit characters with biography fields, birth/death dates, states (alive/deceased/unknown), attachment to timeline items, exportable as a character-specific event timeline, and filterable.

> **Aside:** The DB schema already has `characters` and `character_appearances` tables, so the data layer is partially in place. The main work is the UI. Key screens needed: (1) character list with search/filter; (2) character detail/edit form (biography, dates, color, portrait image); (3) character appearances timeline — a filtered view of the main timeline showing only items where that character appears, which is essentially just BL-03 filter applied to one character. The "state" system (born/alive/deceased) should tie into the item dates where possible — if a character has a "death" event, the state should auto-update. The "export as timeline" feature is high value: it lets a writer hand a character's journey to someone else without exposing the full world history.


### Agreed design (2026-09-23)

Decided with the user before any code. Six phases, ordered so nothing is blocked by a later one.

**What already exists, and does not need building:** the `characters`, `character_relationships`,
`relationship_types` and `item_character_appearances` tables are all in `MainDbMigrations`, with
`character_relationships` ported from v1 (type, custom type, degree, modifier, strength,
bidirectional, notes). `CharacterRepo` already has `SaveCharacter`, `DeleteCharacter`,
`GetCharactersByTimeline` and `GetNetwork(timelineId, startCharId, maxDepth)`. None of the write
methods are routed onto the bridge, which is why there is currently **no way to create a character
in the app at all** — every character in a live database arrived through a v1 import.

**Decisions taken:**

- The character screen gets its **own window**, the calendar-editor pattern: `f_Characters.cs` +
  `characters.html` + `CharactersApp.vue` + a sixth vite entry, opened from the activity strip.
  It can then stay open beside the timeline.
- Characters get a **portrait** and an explicit **state**. State is null by default, meaning
  "derive it from `death_year`" — the column is an override, not something to keep up to date.
- `name` splits into **`first_name` / `last_name`**. Existing characters split on the last space
  and stay editable; with this user base a heuristic they can correct beats a migration that asks
  questions.
- **Show on timeline** on the character creates a birth item and a death item, and **the character
  owns them**: editing a date moves the item, unticking the box deletes both, and the items open
  read-only on the timeline with a link back to the character. One source of truth, no drift.
- Character names in an item's text **highlight live and attach on blur**. The textareas stay
  plain `<textarea>` over plain text; the live highlight comes from a mirror `<div>` behind a
  transparent-background textarea (same font, padding and wrapping, matches wrapped in `<mark>`).
  Attaching on blur rather than per keystroke keeps the Characters list from reshuffling
  mid-sentence. Known ceiling: the mirror must match the textarea's metrics exactly or the
  highlight drifts, and the taller boxes need scroll sync.
- Matching is **whole words across every name field** — first, last, full, nicknames, aliases.
  Accepted cost: a character called "Will" or "Mark" will occasionally grab a verb, which is why a
  detected link the user deletes has to stay deleted.
- The matcher is built as **`utils/entityMatcher.ts`, taking a name list**, not as character-specific
  code, so BL-16 can point it at place names later ("Clockwork went to Taiom" attaching Clockwork
  and giving Taiom an event). Detected links are marked as detected in the edit window either way,
  so it is always obvious what the app did on its own.

#### Phase 0 — schema and bridge reach — **DONE (2026-09-23)**

Migration 9 (`V9_CharacterDetails`): `characters.first_name` / `last_name` (backfilled by splitting
`name` on its last space), `portrait_picture_id` (pointing at the existing `pictures` table, so
`MediaRepo.ImportAndSaveMedia` does the copy and thumbnail), `state`, `show_on_timeline`,
`birth_item_id` / `death_item_id` (exactly two items, so two columns beat a join table). Plus
`item_character_appearances.auto_detected` and the `character_link_dismissals` table, so a detected
link the user removes does not come back on the next blur.

`name` stayed as a stored column, derived: `CharacterRepo.SaveCharacter` joins the two halves back
into it on every save, so every existing read (`ORDER BY name`, the appearance lists, the EditItem
picker) needed no sweep. A caller that only knows a full name — the v1 importer — gets it split
instead. Renaming therefore goes through the halves, not through `name`.

Bridge: `SaveCharacter` and `DeleteCharacter` in `DataActions`, `SetCharacterPortrait` in
`MessageRouter` (file dialog, so host-side; it also deletes the picture it replaced, since a
portrait is never shared and `UnlinkAndPruneImage` only prunes item links).

Two departures from the plan, both deliberate:
- **`GetCharacterForEdit` was not built.** `GetTimelineCharacters` already returns whole rows, so
  the window has everything the form needs without a second round trip. It becomes worth adding in
  phase 2, when there are appearances to fetch alongside, and phase 4 for relations.
- **`SetCharacterPortrait` is desktop-only.** The browser host needs the upload half instead, the
  way `AddImagesToItem` pairs with `AddImageToItem` — worth writing when someone runs it there.

#### Phase 1 — the character window — **DONE (2026-09-23)**

Own window on the calendar-editor shell: `Forms/f_Characters.cs` + `characters.html` +
`CharactersApp.vue` + a sixth Vite entry, opened by `OpenCharactersWindow` from the Characters
button in the activity strip. One window per app, closed with the timeline. List + detail split:
the list carries portraits, the form covers every column plus portrait, state, the split names,
color and importance, and birth/death go through `LodDateInput` on the timeline's own calendar.

Migration 10 (`V10_CharacterDatePrecision`): `birth_subtick` / `birth_granularity` and the death
pair. A year alone cannot place an item — the canvas works in `absolute_start = year + subtick *
lodStep` — so a character has to carry the same pair every item carries. Step 9 may already be
stamped in a running database, hence a new step rather than an edit to that one.

*Show on timeline* lives in `utils/characterItems.ts`: `planGeneratedItems` settles the two item
ids *before* the character is written (so one save stores them) and hands back the ids to drop;
`buildGeneratedItem` places each end. The items are built frontend-side and written with the
existing `SaveItem` / `DeleteItem`, which already do tags, appearances, placement, session logging
and the `ItemSaved` broadcast. The portrait is linked to both items through `LinkImageToItem`, so
they carry the face; replacing a portrait deletes the picture row, which cascades the old link away.

Departures from the plan, all deliberate:
- **Generated items are `TypeId: 1` (Event).** Type 7 "Character" still has no renderer; phase 2
  owns that call, as recorded below. *(Phase 2 took it: they are `TypeId: 7` now.)*
- **`DeleteCharacter` is back to `void`.** Ownership moved to the caller: `HandleDeleteCharacter`
  reads the row with the new `GetCharacter` and deletes the portrait file and both generated items
  itself, since those live in other repos. Replacing a portrait was already covered in phase 0, by
  `SetPortrait` returning the picture it replaced.
- **`SetCharacterPortrait` is no longer desktop-only** — the phase 0 open detail, closed.
  `SetCharacterPortraitFromPath` in `DataActions.App.cs` plus a `pickFiles`/`upload` handler in
  `browserHost.ts` give the browser build the same picker.
- **`ItemDeleted` is now broadcast.** Deleting only replied to the caller, so unticking the box
  left a ghost on an open canvas until reload; `api.ts` answers it with `store.removeItem`. Every
  deletion benefits, not only this one.
- **New `GetTimelineCalendar` action**, so the window gets the calendar and LOD profile without
  pulling the whole project. `parseCalendarDef` moved out of `EditItem.vue` into
  `utils/calendarDef.ts` to be shared.
- **`PortraitPath`** rides along on every character read (`LEFT JOIN pictures`), so a list of
  faces costs no lookup each.
- **No prewarm, no saved window position, no F1/F2.** The window opens from a button, once per
  session; shortcuts would mean widening `ShortcutContext` and `CONTEXT_TITLES`, which is more
  than this phase asked for.
- **Generated items still open as ordinary items.** Opening one read-only with a link back to the
  character is a canvas concern, left for later.

Checks: 451 .NET tests, 616 vitest (6 new, `characterItems.test.ts`).

#### Phase 2 — appearances both ways, and the matcher — **DONE (2026-09-23)**

**Item type 7 is the character type** — the user's call, taken at the start of the phase. Generated
birth and death items are `TypeId: 7`, so three "type 7 is not an item" assumptions had to come out:
the `type_id != 7` filters in `ItemRepo.GetItemsByTimeline` / `GetItemsByYear`, the same filter in
`SessionChanges.Load`, and `7` in EditItem's `hasSide` exclusion list. Checked against the user's
live database first — no type-7 rows exist, so nothing was resurrected. On the canvas they reuse
the Picture geometry and image loader through one shared predicate,
`timelineNodes.isPortraitType(typeName)`, and differ only in being round: a portrait disc on a
stem, falling back to the character's color when there is no portrait. Filterable as *Character*,
and the type shows in the editor's dropdown but is disabled unless the item already is one.

**Both directions of the appearance list.** `CharacterRepo.GetAppearances` is the reverse of
`ItemRepo.GetItemCharacterAppearances`; the character form lists every item with its role, a row
click jumps the timeline to it and the pencil opens the item editor. Cross-window focus is a
`FocusTimelineItem` broadcast carrying `{ItemId, AbsoluteStart}` — the absolute position travels
with the message, so the timeline window does not need the item loaded to jump to it.

**The matcher.** `utils/entityMatcher.ts` takes `{id, names[], color}` and returns matches with
offsets: whole-word, case-insensitive, longest name first, and `\p{L}\p{N}_` lookarounds instead
of `\b` so accented names are not matched inside longer words. Characters are adapted to it by
`characterEntity()`, which also splits the comma-separated nickname and alias fields.
`components/HighlightedTextarea.vue` draws the matches in a mirror `<div>` under a
transparent-background textarea and attaches on blur; Description and Content use it, Notes stays
plain. Detected links are marked with a wand in the character list, stored with
`auto_detected = 1`, and removing one writes a `character_link_dismissals` row so the next blur
leaves it alone. Re-attaching by hand clears that row, inside `SaveItemFull` where the manual
appearance is written.

Departures from the plan, all deliberate:
- **Removing *any* appearance dismisses it**, not only a detected one. A hand-added link the
  matcher then re-adds on the next blur would be the same annoyance, and a manual add takes the
  dismissal back again.
- **`+ New "<name>"` saves immediately.** The picker's filter text becomes the name and
  `SaveCharacter` splits it, so the new character exists before the item is saved — an item that
  is then cancelled leaves a character behind, which is the cheaper of the two wrong answers.
- **No debounce on the highlight.** Matching runs in a `computed` over the whole field; at the
  length these fields run to it is not measurable. Ceiling noted in the component.
- **The mirror duplicates the field metrics** rather than inheriting them — a scoped parent style
  cannot reach inside a child component. If they drift the highlight drifts with them.
- **The highlight does not use the character's color raw.** The first build did, and the first
  character it met was `#00011f`: against the dark field the wash came out darker than the
  background and the underline was invisible, so it read as "the matcher does not highlight". The
  color is now clamped to a lightness floor in HSL, which keeps the hue that tells characters
  apart. `HighlightedTextarea.test.ts` holds that floor.

Checks: 452 .NET tests (1 new: the detected-link round trip), 626 vitest (10 new:
`entityMatcher.test.ts`, `HighlightedTextarea.test.ts`), 194 vue-tsc errors (the baseline at the time; cleared right after, see BL-18),
`vite build` clean.

#### Phase 2 follow-ups — **DONE (2026-09-23)**

Six things the user asked for after living with phase 2 for an afternoon. All approved before any
code, in this order:

1. **Edit character, from the item.** A birth or death item's real editor is the character, so the
   canvas context menu and the item view modal both offer *Edit character* on a type-7 item.
   Shift-click and *Edit item* are untouched — the user was explicit that those stay item edit.
   `CharacterRepo.GetCharacterIdByItem` answers the new `GetCharacterIdForItem` action (both hosts,
   since it lives in `DataActions`); `OpenCharactersWindow` grew an optional `characterId` rather
   than a second action — a fresh window gets it on the query string, an open one gets a
   `FocusCharacter` broadcast, the `FocusTimelineItem` pattern in reverse.
2. **The characters window prewarms**, on the `f_Calendar` pattern: after the timeline window
   settles, and again whenever the characters window is closed. The phase-1 "no prewarm" note is
   gone with it.
3. **`characters.use_highlight_color`** (migration 11). A portrait with transparency sat straight
   on the character's color and drowned the face. The disc is neutral now and the color rides
   the ring and the stem; ticking *Use highlight color* on the character puts the fill back.
   Off by default, existing rows included. The flag reaches the canvas as a `LEFT JOIN` on
   `GetItemsByTimeline` — the alternative was a bridge call per character on screen.
4. **Captions fold to two rows.** Picture captions and character names wrap instead of losing
   their second half to an ellipsis, and are cut at two rows. The strip only claims the height it
   uses, so a one-line name still shows one line of picture.
5. **Portraits claim the lanes they actually cover.** A portrait is as tall as it is wide — two or
   three event boxes — and grows from its lane towards the axis, so events were being packed into
   lanes it was already sitting in and drawn through its face. `LaneLock` carries a `laneSpan` and
   the collision test compares bands instead of single lanes; `laneSpanFor()` does the arithmetic.
   Reference ghosts pack the same way.
6. **The name highlight has padding and a border.** An inline span cannot take horizontal padding
   without shifting the text off the textarea it mirrors, so the breathing room is `box-shadow`
   spread — a 2px ring in the wash color, a 1px border outside it — plus vertical padding, which
   a line box ignores.

Departures worth recording:
- **`GetCharacterIdForItem` resolves in `TimelineApp`, not the canvas.** `TimelineCanvas` emits an
  item id and knows nothing about characters, which is how it stayed through phase 2.
- **`use_highlight_color` defaults to off**, so every existing character changes appearance on
  upgrade. The feature is unreleased, and the default the user complained about is the one being
  left behind.

Checks: 453 .NET tests (1 new: the flag joins onto the character's items), 636 vitest (7 new:
lane spans, `laneSpanFor`, the neutral disc, the wrapping caption, the highlight ring, the two
*Edit character* modal cases), 194 vue-tsc errors (the baseline at the time; cleared right after, see BL-18), `vite build` clean.

#### Phase 3 — the character's own timeline — **DONE (2026-09-23)**

An **appearances window**: BL-66's read-only timeline narrowed to one character, opened from the
“Appears in” header on the character form and from *Their timeline* on a right-clicked portrait.
`OpenTimeline` carries a `characterId` alongside `readOnly`, so it rides the plumbing that already
existed — `f_Timeline.CharacterId` → `&characterId=` (cold start) or the `SetTimelineId` payload
(prewarmed) → `store.characterFocusId`, and the browser host adds the same query parameter.

Two departures from the plan, both deliberate:

- **The items are narrowed, not the filter.** `loadTimelineData` drops everything the character has
  nothing to do with, and `upsertItem` turns away the same items when an edit broadcast arrives from
  the main window. The filter would only have narrowed the canvas; this way the minimap, the notes
  panel, the export and the item count agree with each other. The predicate (`belongsToFocus`) keeps
  their appearances, their birth and death items, and the boundary markers that carry the timeline's
  extent.
- **The export is reached from inside that window**, not from new UI on the character form: the
  strip's export button is shown there (`allowExport`, since the window is otherwise read-only) and
  `ExportTimeline` picks up `store.characterFocus`. The session-changes tab is hidden there — a
  per-day diff of the whole timeline does not belong in one character's export. The file is named
  “*Timeline* - *Character*.stlm”.

Server-side the filter is one `WHERE` clause in `TimelineExporter.ExportToZip`: every other table in
the archive is derived from the exported item ids, so tags, stories, pictures and appearance rows
follow without any further filtering. Both hosts pass it (`MessageRouter`, `FileEndpoints`).

#### Phase 3 follow-ups — **DONE (2026-09-23)**

Both asked for after using the appearances window.

- **A caption font size of its own, twice over.** A portrait's caption is a generated sentence
  (“The birth of *full name*”) and overflowed the disc at the event font size, which a picture's
  own title never does — so the user chose two settings rather than one. Migration 12 adds
  `timeline_picture_caption_font_size` and `timeline_character_caption_font_size` to
  `layout_settings`, both backfilled from `timeline_event_font_size` so no existing timeline
  changes appearance on upgrade. `buildNode` branches on the same `round` flag it already uses for
  the disc, and the two-row clamp follows the size in use. New settings section, *Pictures &
  Portraits* — the `TimelineBoxTypes*` fields still have no control and did not grow one here.
- **The character lifeline.** In an appearances window, a wave along the centre axis in the
  character's color, from birth to death. Wavy rather than a bar so it reads where it passes under
  an age band and is never mistaken for the axis it rides on; with an end the character has no date
  for, the whole wave is dashed and runs off that edge of the window, because an unrecorded death is
  not a short life — and the phase is anchored to the dated end so that one still holds still. Drawn
  per frame in its own layer under the items, on the same `getXFromTime` mapping as everything else,
  and phase-anchored to the start of the life so it travels with the character instead of crawling
  underneath them while panning. Positions come from the character's own dates via
  `characterAbsolute` (extracted from `buildGeneratedItem`), so the lifeline is right even when
  *Show on timeline* is off and there are no birth/death items at all. Ages drop to 0.55 opacity in
  that window only, so the life shows through the bands it runs under.
  Defaults chosen, none of them settings yet: amplitude 7px, wavelength 44px, sampled every 4px.

**Deferred to after phase 4 — DONE (2026-09-23), differently.** Family members show on a
character's own timeline as the portraits they already are: `loadKinItemIds` in `timelineStore`
reads the focus character's relations once at load and keeps the birth/death items of everyone
they are tied to, so `belongsToFocus` lets them through. Not smaller and not dimmed — the items
already draw as portraits, and a second size for them would have been a rendering path of its own
for no reading the normal one does not give. Relations, not surnames: an in-law belongs, a
namesake does not.

#### Phase 4 — relations, as a list (BL-17) — **DONE (2026-09-23)**

**Decided (2026-09-23):** the relations designer is a **panel in the Characters window**, not a
window of its own — the same place the character being related is already open.

Repo over `character_relationships` plus a section on the character form: A → type → B.

- **One row per pair, not one per direction** — a deliberate deviation from the plan's "other
  side's row generated when it is bidirectional". `relationship_types` already carries `a_to_b`,
  `b_to_a` and `one_way`, so direction is a property of the kind: the panel reads the row from
  whichever end is open (`relationLabel` in `utils/characterRelations.ts`) and there is no mirror
  row to keep in step, or to leave behind when one side is deleted.
- **Migration 13** seeds the starter set the user picked — family (parent/child, sibling, spouse)
  and social (ally, rival, mentor/student) — and gives a relation optional dates at both ends:
  `start_year` / `end_year` nullable beside the `subtick` + `granularity` pair every dated thing
  here carries. NULL means "for as long as both were here", which is what most relations are: a
  son is one from birth. Dates are for the ones that are not — adopted, estranged, remarried.
- **A kind editor** folds out of the panel header: name, the two readings, a group, delete.
  Deleting a kind leaves the relations that used it showing its raw id rather than silently
  cutting somebody out of a family tree. Ids are slugged from the name once, on the way in,
  because relations store them.
- Backend is `CharacterRepo` (six methods, beside `GetAppearances`) plus six `DataActions` cases,
  so both hosts get it; `GetCharacterRelations` returns relations and kinds in one round trip.

#### Phase 4, round two — what the user asked for after using it (2026-09-23) — **DONE**

- **Twenty kinds, not six.** Migration 14 seeds the vocabulary v1 offered: family out to
  grandparent, aunt/uncle, cousin, the steps, the halves and the in-laws, plus friend, best
  friend, colleague, neighbor, acquaintance and enemy beside the social six. `OR IGNORE`, so a
  database that already carries an id keeps the user's wording.
- **Gendered wording.** `relationship_types` gained `a_to_b_f` / `a_to_b_m` / `b_to_a_f` /
  `b_to_a_m`, filled only where English has a word — *mother of* / *father of*, nothing at all
  for cousin — and `characters` gained a free-text `gender` with a suggestion list behind it.
  `relationLabel` picks the gendered phrase when it has one and falls back to the neutral reading
  otherwise, so a gender outside the two English has words for reads neutrally by design.
- **`CharacterRelateModal`** replaces the inline form: every other character as a searchable row
  with portrait, years and state, the chosen kind spelled out both ways round with each end's own
  gender, a swap button, and the existing relations listed beside it to edit or delete. The kind
  editor moved into it, four wording fields wider.
- **`CharacterFamilyModal`** — the same-last-name banner. `familyGuesses` pairs every member and
  guesses from the birth years (`GENERATION_YEARS = 16` apart → parent, closer → sibling); each
  row is re-kindable, swappable and untickable. Pairs that are already related are shown but
  never ticked, which is how duplicates are kept out — `SaveRelationship` has no pair dedupe, so
  that is the UI's job. The check fans `GetCharacterRelations` over the family (small N) and
  compares `pairKey`s; if the family ever stops being small, that is one backend call to add.

#### Phase 5 — the relations graph (BL-17)

Centred on one character, one degree at a time, click to recentre; `GetNetwork` already walks the
graph, so this is rendering. Two calls to make with the user when the phase starts, not before:
the layout library (`d3-force` against drawing it in Konva, which the app already ships), and
whether the graph answers to the timeline's current year — **that one is answered**: phase 4 gave
relations optional `start_year` / `end_year`, so the graph can dim what had not begun or had
already ended, and treat an undated relation as always true.

#### Later, not in this plan

The user has further optional ideas for this area, to be specified when the phases above are done.

---

## [BL-17] Character relations screen

**Status:** Done for 1.2.0 (2026-09-24). **Phase 4 done (2026-09-23)**, including its second
round: twenty seeded kinds, gendered wording, the relate modal, the same-last-name family
suggestion, and family on a character's own timeline. A third round the same day followed the user
living with it: kin portraits draw at `KIN_SCALE` (0.6) and 0.8 opacity so the window still reads
as one person's, and `#timeline-center` takes an inset ring in the focus character's color — CSS on
the page, so the browser build gets it too.
**Phase 5, the graph, shipped 2026-09-23/24**: BL-73 is the window, BL-76 added four views and
BL-77 replaced the ones that said nothing, leaving seven. The open call recorded here — `d3-force`
against drawing it in Konva — went to **Konva**: `stepForces` in `relationsGraph.ts` is the whole
simulation, no dependency added, and six of the seven views are laid out rather than simulated.
**Priority:** 1 (same track as BL-15, last in line)

A visual network graph showing characters and their relationships (family, rival, ally, etc.), centered on a selected character, with relationship types as labeled edges.

> **Aside:** This is a graph visualization problem. Konva.js can draw this but a dedicated force-directed graph library (D3.js `d3-force`, or vis.js Network) would produce much better layouts automatically. The data model needs a `character_relationships` table: `(character_a_id, character_b_id, relationship_type, notes, start_year?, end_year?)`. Relationship types should be configurable (not hardcoded), since every story world has its own social structures. The UX pattern of "center on a selected character and show their direct connections" is the right starting point — expanding outward one degree at a time (click a connected character to recenter). A full graph of all characters at once becomes unreadable quickly. Worth also thinking about time: if relationships have start/end years, the graph should respond to the timeline's current time position (or have its own time scrubber) to show the relational state at a given point in the story.

---

## [BL-44] Integer time model for ticks, labels and item positions

**Status:** Done (1.2.0). The grid, the labels and the cursor all work in integer day-of-year;
`boundaryDays` in `timelineLayout.ts` is the single table of a rung's boundary days and both the
axis and the date editor read it. BL-79 had already landed the storage half — `lodDates.ts` now
asks `boundaryDays` instead of keeping its own copy — and argued the re-snap migration out of
existence: the affected items are correct where they are.

What was built, against the plan below:

- `boundaryDays(formatKey, cfg)` — MONTHS/SEASONS from the calendar, QUARTERS/WEEKS/DAYS computed,
  `null` for a rung no calendar can place. `dayOfYearAt(absolute, cfg)` is the inverse.
- `gridTicks()` — the tick loop, lifted out of `renderGrid` (`TimelineCanvas.vue`) into the pure
  math module so it could be tested at all. Sub-year rungs walk whole years then that rung's
  boundary days inside each; the year boundary (day 0) always joins them, because a calendar whose
  Spring starts on day 60 would otherwise show no year number anywhere.
- Whole-year rungs and any custom level deliberately keep the existing visual-time walk. It already
  produces multiples of `stepFraction` in absolute time, which is what an integer model wants at
  decades and up, and it is the path with the hidden-range behaviour (break-strip skipping, tick
  dedup, post-range snapping) that was already proven.
- Formatters take `(year, day)` with no rounding path. The old "day 0 prints the bare year" rule
  came out of the formatters — it is the *grid's* convention, not a fact about a label, and baked
  in there it made day 0 unaskable, so the cursor read "1995 1995" over 1 January. The three
  callers that want it now say so.
- DAYS labels read as dates ("25 Apr") rather than "Day 348", which also stopped them colliding at
  the 50px tick distance BL-80 set for that rung.
- `EditItem.vue` / `LodDateInput.vue` and the re-snap migration: done or dismissed by BL-79.
- Sub-day rungs remain out of scope, and nothing here prevents a `dayFraction` later.

Tests: `gridTicks.test.ts` covers `boundaryDays`, `dayOfYearAt` and both tick paths — the twelve
months including February, a wrapping four-season calendar, a three-season 300-day one, days across
a year boundary, no tick inside a hidden range on either path, post-range ticks still on step
multiples, and a range hiding ten thousand years costing the same as one hiding one. Plus every day
of the year at year -9999 and year 9999999, which is what turned up the `dayOfYearAt` bug below.

End-to-end coverage, both suites, walking the whole ladder and reading the labels off the Konva
stage (`renderGrid` names each one `grid-label`; the stage is on `window.__timelineStage`, because
Konva's own list of live stages is a module export rather than a property of the global it installs):

- `e2e/timeline-ruler.spec.ts` — 30 tests. Three calendars (the seeded Gregorian, a 300-day
  3-season one, a 618-day 16-month one) x eight rungs x years 2000, -9999 and 9999999. The main
  assertion is that the labels on screen are a *contiguous slice* of the sequence the calendar
  implies, which catches a skipped February, a repeated January, a name from the wrong unit and a
  missing year marker in one check. Expectations are hand-written in `src/test/ruler-probe.ts`, not
  derived from `gridTicks` or `buildFormatRegistry`. A separate check reads the tick *x* positions
  and requires pixels-per-day to come out the same across every gap — the one error a label read
  cannot see, since a ruler can name February correctly and still place it a twelfth of a year in.
- `e2e-real/timeline-ruler.spec.ts` — 8 tests in the shipped WinForms app over CDP, against the
  seeded database. Everything it asserts is a fact a fixture cannot fake: "Sept" rather than "Sep",
  a 28-day February, a Spring that opens on day 60, a Winter running over the new year. If the
  calendar or LOD profile were mangled anywhere between `cal_default_gregorian` and `renderGrid`,
  the labels would come from `DEFAULT_CALENDAR_CONFIG` instead and these names would be absent.

Two things came out of writing it:

- **`dayOfYearAt` lost days far from year 0.** It allowed a fixed `1e-9` of slack so a boundary
  written as a rounded float would not floor to the day before. At year ten million the year's own
  rounding error is larger than that, so 182 days out of 365 read as the previous day and the first
  of February labelled as January. The slack now scales with the magnitude of the year. The ruler
  was unaffected — `gridTicks` carries integer days and never calls it — but the cursor readout and
  the date editor do.
- **The mocked bridge had never served a working calendar.** `bridge-mock.ts` carried three
  near-copies of a thin Gregorian with no seasons, no week and a ladder keyed `Month`/`Day`, which
  no formatter answers to, and it passed `LodProfile.Profile` as an array where the store does
  `JSON.parse(Profile.toString())`. That threw, and the store's timeline load wraps everything in
  one `catch` that only writes to the console, so every mocked test ran against a timeline with no
  LOD ladder at all. It now shares one transcription of the seeded row.

Original plan:

Tick labels are derived by rounding a floating-point year fraction back to a calendar unit
(`toDayRaw = Math.round(f * yearLength)` in `buildFormatRegistry`, `timelineLayout.ts`), and each
LOD carries a free-form `stepFraction` (`1/seasons.length`, `weekLength/yearLength`, user-typed
values like `1/525600`). Any fraction that does not divide the calendar evenly produces wrong or
useless labels — a 3-season calendar's SEASONS LOD only ever shows the first season, a minutes LOD
labels nothing meaningful.

Replace the fraction-first model with an integer one:

- Canonical sub-year unit is integer **day-of-year** (0-based) derived from the calendar
  (`YearDefinition`). Every LOD is a list of *boundary days* computed from the calendar rather than
  a fraction: MONTHS → each month's start day, SEASONS → each season's start day, WEEKS →
  `k * weekLength`, DAYS → every day. `stepFraction` survives only as the zoom scale that decides
  which LOD is active.
- `renderGrid` (`TimelineCanvas.vue`) iterates whole years, then that LOD's boundary days within
  each visible year, instead of stepping `i * targetStep` and rounding.
- Label formatters take `(year, day)` — no rounding path.
- `EditItem.vue` / `LodDateInput.vue` store day-of-year; `AbsoluteStart = year + day / yearLength`
  (same for end). Items saved at MONTHS/SEASONS granularity under the old model
  (`Year + monthIndex / 12`) need a one-time re-snap migration to the nearest boundary day.
- Sub-day LODs (hours/minutes) are out of scope; the model should not prevent adding a
  `dayFraction` later.

---

## [BL-41] Dual year labels (year offset)

**Status:** Done 2026-09-26 for 1.2.0. Built on BL-44's integer tick model, so the axis labels were
only reworked once. Built twice, though: first in Timeline Settings with an optional era name, which
was the wrong place — see the UI bullet below.

Let a timeline show a second year numbering: below the axis the native years (0, 1, 2 …) and
above it the same ticks with a configurable offset (e.g. 1450, 1451, 1452 …), so writers can
work in an in-world era while keeping a real-world (or second calendar) reference.

- Per-timeline setting: `year_offset` (integer), edited in the Reference timeline modal.
- `renderGrid` draws the offset label mirrored above the axis for YEARS-and-coarser ticks;
  sub-year LODs keep a single label row (the offset only changes the year part).
- Cursor label and jump-to-year input keep working in native years; the offset is display-only.
- Related to the reserved `timeline_calendars` table (multi-calendar) — a full second calendar
  is out of scope here, this is a pure numeric offset.

What shipped:

- **No schema change, and no second copy of the value.** `year_offset` is one `misc_settings` row
  per timeline, read in the `Promise.all` that already batches `loadTimelineData`'s misc settings and
  written by a `watch` on the store ref — the same pattern the reference timeline's own shift uses.
  That is what lets the control live in a modal with no Save button: the modal edits the state, the
  watcher persists it, and there is nothing to keep in step. The read parses defensively
  (`Number.isInteger`), because the column is free text.
- **`eraLabel` (`timelineLayout.ts`) decides what a tick says in the second numbering**, and
  `renderGrid` only draws it. Pulling it out of the `.vue` is what makes it testable without a
  canvas — four cases in `gridTicks.test.ts` (suite 876 → 880).
- **Which ticks get one.** Year ticks only, which is what the spec's "YEARS-and-coarser" means once
  BL-44 is in: `isYearTick` is every tick on a whole-year rung and the day-0 tick on a sub-year one.
  A sub-year rung's own names — "Jan", "W3", "25 Apr" — say nothing about the year, so a numeric
  offset has nothing in them to change and they get no second label. A coarse rung keeps its own
  shape through its formatter, so a millennium still reads "3450s" rather than a bare number.
- **A checkbox switches it, not the number.** First cut used "offset 0 means off", which cost the
  user their typed number every time they turned it off and made 0 — two numberings that agree —
  unreachable. So there is a second row, `year_offset_on` (`'1'`/`'0'`, matching the
  `on_screen_controls` precedent in the same store), written by the same watcher, and the number
  input greys out rather than resetting when the box is unticked. `eraLabel` no longer knows about
  on/off at all: it labels any year tick, and `renderGrid` gates on the flag, so off still costs one
  boolean per tick and creates no `Konva.Text`. A timeline saved before the switch existed has no
  `year_offset_on` row, so the load treats a non-zero offset as on — nothing already configured
  disappears.
- **`grid-label-era`, not `grid-label`.** Konva name selectors match whole tokens, so the ruler
  probes (`ruler-probe.ts`, `canvas-layers.spec.ts`, `pan-perf.spec.ts`) that count `.grid-label`
  are unaffected.
- **UI: one row in the Reference timeline modal** (`R`), not in Timeline Settings — the
  spec said "Timeline Settings" but this is a reference feature, and the modal already held its
  nearest kin, the reference timeline's "Shift by N years". The row sits outside the
  `v-if="store.reference"` block, so it works with no reference loaded, and reuses that control's
  `.rt-shift` styling (whose `input` rule is now typed `input[type="number"]`, so the checkbox next
  to it keeps its native look). A `renderGrid`-only watcher in `TimelineCanvas` redraws the ruler as
  either the box or the number changes — no reload, no lane or node work.
- **No era name.** The spec left "prefix / suffix" open; the answer was neither. The second row
  carries just the shifted number, which is one less field, one less stored value and one less
  crowding case above the axis.
- **Leans with BL-82, but the other way.** With angled labels on, the row below the axis runs
  north-west to south-east; this one runs south-west to north-east (`rotation: -45`), so the two
  mirror across the axis instead of both leaning down-and-right, which above the axis would put a
  label back over the tick it belongs to. Same fixed 45°, and `offsetY: fontSize` puts the box's
  bottom edge on its `y` — which both keeps the 15px of air off the axis identical flat or leaning,
  and makes the rotation turn about the bottom corner. That last part matters: turned about the top
  corner the text hangs down-and-right of its tick where the row below hangs down-and-left, and the
  two numbers sit `fontSize / √2` apart instead of over each other (caught on screen, not in a
  test — the tests read `rotation`, not where the glyphs land).
  No gap rule of its own — only year ticks get one of these, and those are either BL-80's
  130-300px apart or a whole year apart, never what `labelGapPx` exists for. Marked `ponytail:` at
  the draw site.

---

## [BL-63] Full-calendar view of memorable days

**Status:** Pending. Later — after BL-46.

A large calendar view (year grid, `CalendarYearView.vue` / `CalendarMonthGrid.vue` already draw
one) that shows every memorable day of the calendar in place, as an alternative to the editor's
list. Possibly the same view doubles as the editor: click a day to add / edit a memorable day.

---

## [BL-42] Data panel and image panel — display options and pop-out windows

**Status:** Pending. Needs design discussion before implementation.

The data panel (`TimelineDataPanel.vue`) and gallery panel (`TimelineGalleryPanel.vue`) are
locked into the splitpanes layout and always show the same row / tile layout. Investigate:

- Custom display logic: user-selectable row density (compact / normal / cards), column choice,
  sort key, and which item types are listed; gallery tile size and grouping (by item, by year).
- Pop-out: open either panel in its own borderless WinForms window (same pattern as
  `f_YearCalendar` — own HTML entry point, `OpenXWindow` bridge action, position persisted in
  `settings`), kept in sync with the timeline viewport via push messages. Since BL-68 that is two
  hosts: the browser build turns the same `OpenXWindow` into a `window.open` pop-up, so the design
  has to say what "position persisted" means where the host cannot place a window.
- Decide whether the popped-out panel replaces or duplicates the in-window one.

---

## [BL-13] Configurable incremental backup system

**Status:** Pending. Depends on evaluating scope.

Replace/supplement the current manual full-copy backup with a more granular change-tracking system, similar in spirit to git — only recording what changed since the last recorded state.

> **Aside:** Full git-style content-addressable storage is probably overkill. A practical middle ground: on each app close (or on a configurable interval), write a "change journal" file containing only the rows that differ from the last snapshot. Rows are identified by ID + a hash or modification timestamp. The "last recorded state" can just be a stored hash of each row's content in a `backup_state` table — on backup, compare current rows against stored hashes, write only changed/added/deleted rows to the journal. Restoring means replaying the journal or reverting to the snapshot. The most important thing to get right is the restore UX — it should be a browsable history ("show me the state from 3 sessions ago") not just a single rollback point. SQLite's WAL mode actually gives you some of this for free within a session, but across sessions you need the journal approach. Worth also keeping the manual full-copy backup as a "nuclear option" alongside this.

---

## [BL-12] Usage statistics and milestones

**Status:** Framework done. Content pending. Deferred — collaborative effort required for achievement definitions, character tier content, and portrait assets. Not yet wired: nothing calls `StatsService.RecordItemEvent`/`RecordActivityEvent`, so no events are recorded and no tier is ever reached in use (found 2026-11-24, covered by `StatsServiceTests`).

Stats DB (`usage.sqlite` next to exe), session tracking, fire-and-forget item/activity event recording, DB-driven achievement definitions, character progression tables, achievement/milestone toast system (Steam-style lower-right + shimmer top-center), Web Audio chimes, DevTools console helpers (`window.__stl`), app settings toggles, and Vitest coverage all in place.

Remaining: fill in real achievement definitions (flavor text, trigger criteria), real DnD character definitions with tier ladders, and character portrait images in `Resources/`.

> **Aside:** The statistics data collection is best done in two layers: (1) session-level events stored in memory (start time, focus/blur timestamps via `window` events, item-add count) flushed to the DB on close; (2) aggregate DB queries for historical stats (items per timeline, density distributions, active days). The statistics screen can use a charting library — Chart.js is the obvious lightweight choice given we're already using Vue; Recharts if we want more control. The achievements system is genuinely fun and worth doing right — a small set of carefully chosen milestones ("first item", "100 items", "first import", "timeline spanning 1000 years", etc.) with cosmetic unlocks. Store earned achievements in a DB table with timestamp. The "character progression" angle is interesting — could tie achievement points to an in-universe character who grows alongside the writer's project. Keep this entirely optional and silent (no pop-ups, just discoverable in the stats screen) to avoid being annoying.

---

## [BL-78] Marketing and how-to videos — deterministic capture rig

**Status:** In progress (2026-09-26). Frame-lock spike passed, the Wars of the Roses seed is
built, portrait-filled and rendering, the Relations pilot is written shot by shot in
`video/script-relations.md`, and the capture rig renders it: camera, captions, cards, cursor and a
beat runner that pipes frames into ffmpeg. **The Relations pilot is shot end to end** — all seven
acts, 34 beats, 2:49.9, 10,194 frames, with a synthesised music bed keyed to the same beat numbers
and muxed on without re-encoding the picture. Every act was probed beat by beat before the full
render and came back with no page errors. **A sixth film, `china`, is written, probed and shot** —
first as a 26-beat, 2:20.5 how-to about the LOD ladder, which was rejected on viewing, and now recut
from scratch as a second **trailer**: 31 beats, 36 bars, 1:45.4, three worlds, and the first film
with a voice-over planned over it. The recut is **shot and scored** (2026-09-26) — 6,324 frames,
105.4s, one unattributed 404 and no other page error, at
`video/final/china-20260926-1812-ishikari_lore.mp4`. It waits on a viewing.

**Stills too, from the same rig** (2026-09-28). `video/capture/mapshots.mjs` photographs the map
window and every tool in it against the real database — 22 subjects, each as a full window and a
close-up of the panel it is about, dated into `video/out`. It reuses `clock.js` and `rig.js` and
settles the same way `shot.mjs` does; a fresh page per subject, and nothing on the list touches a
control that saves. The time scrubber and the follow-list are the two it cannot photograph yet:
they need a dated item attached to a place, and no live timeline has one.

**The trailer is written and shot beat by beat**, and then recut twice — now 22 beats, 1:18.8, four
windows, `video/script-trailer.md`. **The Characters film is written, probed and shot** — 23 beats,
1:58.4, 7,104 frames, `video/script-characters.md`. **Build-a-timeline is written, probed and
shot** — 32 beats, 2:11.0, 7,860 frames, `video/script-build.md`. **Calendars is written, probed
and shot** — 23 beats, 1:57.5, 7,050 frames, `video/script-calendars.md`. **All five films exist**,
each with its own score keyed to its own beat numbers.

**All five are being recut** after a viewing: the captions are to be rewritten from scratch rather
than tuned, the cutting quantised to the bar, the scores replaced with real music (Kevin MacLeod,
CC-BY, for the trailer; classical for the calmer films), and the coverage grown to reach the tag
filter, the distance calculator, notes, export/import, the reference overlay and minimized mode.
The trailer goes first as a pilot. Reviewing the seed for it found four timeline layout defects,
all fixed with tests: events running through the stacked period bars as well as the age stripe, a
portrait straddling the line because the clamp was sized for an event box, bars drawn over boxes
rather than behind them, and a collision test that measured one box against the other's stem. The
seed's own level-of-detail ladder was widened at the same time — one tier per rung instead of
three tiers over seven importances — so pulling the camera back actually thins the picture.

**The trailer recut is shot and scored** (2026-09-25) — 4,730 frames, 78.8s, no page errors, both
streams in `video/final/trailer.mp4`. 22 beats, 43 bars, 78.791s against *Prelude and Action* at
130.98 BPM — the shot list computes every duration in bars and refuses at import anything off the
half-bar grid, so a cut cannot drift off the beat by construction. Every caption is new.

It reaches four features the first cut never showed: the minimap drag, a character portrait standing
on the line among event boxes, the tag filter firing, and the year scrubber emptying a family tree.
Two beats carry a pointer (the minimap drag and the tag press) because a caption claiming a gesture
with no hand on screen does not read as one; everything else changes state between frames, on a cut.
Scoring is one command off the silent render and does not re-encode the picture.

**Re-scored and recut a second time after a viewing** (2026-09-25). The first cut's *Minstrel Guild*
"works as a first draft" but wanted something more energetic, with wipes. So the film was re-gridded
to a faster track — *Prelude and Action*, 130.98 BPM against 108, a 1.8323s bar, forty-three of them
— and this time the grid was placed against the recording rather than against a tempo: the drive
arriving at 11.0s is beat 3, the track's quiet middle (35–52s) sits under the four shots that are
read rather than watched, the return at 53s is beat 14, and the loudest ten seconds carry beat 21 and
the end card. It runs 78.791s and not 80 because the recording collapses to −21dB at 80.0s, and a
film that runs past that ends on the sound of a track being over. **Five cuts are now wiped** by a
skewed band that sweeps the frame over one beat of music — into the gallery, the characters window,
the web, the montage, and home. That costs nothing: the app's state already changes between two
frames inside a beat's `enter`, so the band goes over that seam rather than over a composite, and
`wipe` is one number per frame like `dim`. The tempo was measured with a comb filter over a fine
(BPM, phase) grid rather than an autocorrelation peak, which reported the 2/3 harmonic at 87.31 BPM
and would have put most of the film between two beats. A full 22-beat `--probe 3` pass came back with
no page errors before the render, which came back with none either at 4,730 frames.

**A third candidate track, and it needed the grid rebuilt** (2026-09-25). *The Pyre* was picked
off a review for the punch the second cut was after, and it runs at 107.995 BPM — which is the
*first* cut's tempo, not the second's, so the 131 BPM grid the recut is built on does not fit it at
all. The recut was re-gridded to a 2.22233s bar and re-rendered as `beats/trailer-pyre.mjs`, a take
of `beats/trailer.mjs` rather than a replacement for it: 37 bars, 82.226s, ten of the eighteen beat
lengths unchanged, and one of the two gets deleted after a viewing. Measuring the track first is
what decided the shape of it: *The Pyre* is flat from 4s to 95s inside 4 dB with one 1.5s dip, so
unlike *Prelude and Action* it offers nothing structural to cut to and this grid is bars and only
bars. The one thing it does give is worth the render — the drive lands on bar 2 at 4.462s, so a
two-bar cold open puts the app straightening up on the frame the drums arrive, which is a better cut
than the three the faster track gave us.

**The seeded world was two centuries long, and that made four rungs of the LOD ladder empty by
construction** (2026-09-25). Two fixes, neither of them in app code. The Wars of the Roses events
were all pinned to `absolute_start = float(year)`, so everything below YEARS was the same column of
boxes getting further apart; forty of the fifty now carry the day they happened on and seven more
the month, read out of the timeline's own calendar rather than from a second copy of the month
lengths, with a check that asserts all fifty recover the date they were given. And a **second world**
at `video/seeds/china.py` covers c. 2070 BCE to 1912 — 3,982 years, 142 events, 30 periods and 15
dynasty ages tiling the line end to end — because DECADES and CENTURIES cannot be made busy in a
200-year timeline no matter what is seeded into it. It needed its own visibility tiers: the roses
policy has four, and bit 1 is set only by the first of them, so MILLENNIA and CENTURIES there always
hold exactly the same items. Five tiers give a ladder that actually thins — 26 items at MILLENNIA,
52, 100, 173 — and 1644 is dated day by day so SEASONS through DAYS have something to separate,
including a pair one day apart. Two things the second world exposed and neither is fixed: a BCE tick
reads `-221` rather than `221 BCE`, because the calendar's `NameBefore0` never reaches the tick
formatter, and the roses trailer's picture shifts slightly once its events have real days, so the
next reshoot of `trailer.mjs` will not be frame-identical to the cut being viewed now.

**The China world was then spread across the whole precision range, and given pictures**
(2026-09-25). Everything in it landed on a year, which is the same flaw the roses seed had one rung
up: the calendar and the lower LOD switches had nothing to do. It now runs from three spans that
cross the whole line — Imperial China, the Silk Road, the Bronze Age — down through fifteen dynasty
ages and thirty overlapping periods to a hundred and forty-two events, of which **thirty carry the
day they happened on and forty-one the month**. The remaining seventy-one are years and nothing
finer, and that number is what it is because forty-three of them are BCE, where a year is all anybody
honestly has — `check_dates` asserts that, so it cannot drift. The ladder reads 26 / 52 / 100 / 173
across MILLENNIA, CENTURIES, DECADES, YEARS.

**SEASONS was deliberately skipped, because the app disagrees with itself about it.** `EditItem.vue`
stores a season as `AbsoluteStart = Year + subtick * stepFraction` and `LodDateInput.vue` reads that
subtick as an index into Spring/Summer/Fall/Winter, but the `SEASONS` formatter in
[timelineLayout.ts:93](Frontend/src/utils/timelineLayout.ts#L93) converts the fraction to a
day-of-year and looks it up in the calendar's `season_definition` ranges. The two are one season
apart at every index — the form's “Summer” labels as “Spring” — and Winter cannot be represented at
all, since day 335 is fraction 0.918, which rounds to subtick 4 in a range of 0–3. Not touched; it
wants its own item.

**Fifty-one public-domain pictures** hang on the world via `video/seeds/china_pictures.py`, each a
`Picture` item below the line and also linked to the event it illustrates. The licence gate is
load-bearing rather than decorative: of fifty-three subjects tried, five were refused, including the
Great Wall's lead image (CC BY-SA 3.0) and the Terracotta Army's (CC BY 2.0) — the two most obvious
pictures in Chinese history. The Wall got in as Herbert Ponting's 1907 plate, named as a Commons
`File:` instead of an article; the Terracotta Army is left in the list as a permanent, reported skip.
Three things fixed at the root while building it: `square()` in `portraits.py` now flattens
transparency onto white before `convert('RGB')` (a transparent SVG was caching as a pure black tile,
and the roses portraits shared the bug) and accepts a horizontal focus so a 1:20 handscroll can be
cropped somewhere meaningful; a flat-crop guard refuses any square with no variation in it, so that
class of failure cannot cache silently again; and the credit line is now derived from Commons
metadata with the machine noise taken out — URLs, upload timestamps, museum donation preamble and the
multilingual “Unknown author Unknown author” template — and can be re-derived for a cached image
without re-downloading it. Credits travel three ways: into the `pictures` row, into the `Picture`
item's description where a viewer sees it, and into a regenerated `video/seeds/CREDITS.md`.

**Scoring gained a decibel of headroom and a readable lock error.** Commercial cues are mastered to
0.0 dBFS — *Prelude and Action* puts ten thousand samples exactly on the ceiling — and AAC decoding
reconstructs inter-sample peaks above whatever the PCM said, so the first scored cut of this film
measured a 0.0 dB peak and would have clipped on some players and not others. `music.mjs` now applies
a flat `volume=-1dB` on the `--track` path, which lands the delivered film at −0.2 dB peak / −15.2 dB
mean. And because Windows refuses to replace a file somebody has open, `renameSync` onto a
`final/<film>.mp4` that a player is holding now says which file to close and where the finished mux is
waiting, instead of throwing an EPERM naming two paths nobody chose.

It waits on a viewing now, and the other four films get the same treatment once it passes.

Two things were measured for the trailer and left out of it, and both now belong to whichever
module's how-to the user scripts: **mini mode**, which at 1920×1080 collapses to a mostly-empty pin
rail and wants a smaller window than a trailer is shot at, and the **reference overlay**, which has
no second seeded timeline sharing a century with the Wars of the Roses to draw underneath it — it
needs a seed before it needs a shot.

**Build-a-timeline is the only film that writes**, and that cost it a database and a server of its
own. Run against `video/.data` it would leave a sixth project in the list of every other film, so
`video/seeds/build_root.py` rebuilds `video/.build` from the seed before every take — which also
fixes the new project's id at 8, so the film can navigate straight to it and fail loudly on a stale
root rather than quietly filming the wrong story. Two of the app's own clicks would end the shot
(a project row sets `location.href`, a successful Save calls `window.close`), so the row click is
mimed and the next beat's navigation does the work, and `window.close` is stubbed — the proof the
save really happened is the eight-character id that appears beside the button. `shoot.mjs` now
honours a `VPORT`, which is what let the build film be probed against a second server on 5124 while
the characters film was still rendering on 5123.

**What the characters window cost the rig.** It is the first film of a *form*, and a form is wider
than it is interesting: the detail pane is 1623px in a 1920px window with its content pinned to
both ends of every row. `fit()` on anything that wide computes a scale below 1 and clamps back to
the whole window — five beats were silently the same shot — and a magnification that cannot hold a
whole row frames the empty middle of it. So `shotK` caps itself at the target's own width (1.18
here) and frames wide targets from the left. The pane also scrolls 171px that the camera cannot
reach, because a camera is a transform and not a scroll. And `cursorTo` now moves its point by the
current camera before drawing: the pointer is drawn outside the transform so it never scales, which
meant every ring in a zoomed beat bloomed where the control used to be.

Not release content and never shipped: everything lives in `video/`, which the app does not read
and the build does not touch. The heavy outputs (`video/out/`, `video/final/`, `video/.data/`,
`video/music/`, `node_modules`, the seed archives and their media) are gitignored; the pipeline
itself is committed.

**`video/out/` is working state and `video/final/` is the deliverable** (2026-09-25). A capture run
leaves half a gigabyte of probe stills, test cuts and wav beds behind, and the silent render stays in
`out/` under the film's own name; scoring reads it and writes the watchable film to `final/`. So
`out/` can be emptied whenever it gets big and nothing anybody wants goes with it. It also removes
the rename that the previous spelling needed to keep a second scoring pass from stacking on an
already-scored file: the source and the destination are different paths now, so that cannot happen.
`video/music/` holds somebody else's recordings and is gitignored for the same reason a licence
requiring attribution still does not make an mp3 ours to vendor.

**Every output is dated now** (2026-09-25), because the two things anybody actually wants to compare
are two takes of the same film and the old spelling silently replaced the first with the second. A
render lands at `out/trailer-20260925-1447.mp4` and scoring it gives
`final/trailer-20260925-1447-the_pyre.mp4`, so a film's name says which picture it is and what is on
it, a second track over one picture is a second file, and `--mux` with no path takes the newest full
render rather than a fixed name — full renders only, since a partial is a check and not a take. The
`final/_old/` folder was a person working around this by hand.

**The China film is the one the second world was seeded for** (2026-09-26). `video/script-china.md`
and `beats/china.mjs` — 26 beats, 48 bars, 140.488s against *Ishikari Lore* at 82.000 BPM, gridded
the way the trailer is and asserting its own arithmetic at import. It is the only film that argues
rather than demonstrates: one continuous descent through all eight LOD rungs and one climb back, on
the claim that **a timeline is drawn at a rung, not at a scale**. The whole descent is one place —
the world's midpoint at -79 until Act 3's single jump — and that jump is the film's only navigation.
It goes to **1644.3123** at DECADES, where a third of a year is four pixels wide and invisible, and
six presses later the same untouched centre is 25 April 1644 with the wall breach on the 24th sitting
fifty pixels to its left. Landing there by jumping at DAYS would have been a 5,700px pan.

Two things had to be measured rather than assumed, and both inverted a written beat. The **LOD
buttons** are minus-then-plus, so the first cut of Act 2 pressed *coarser* twice and filmed
MILLENNIA while the captions said otherwise; `press(st, dir, want)` now reads the rung back and
throws if it is not the one the beat named, so that cannot happen silently again. And the side
panels **empty out going down, not up**: `TimelineGalleryPanel.vue`'s `inRange()` sizes its window
as `TimelineDataRangeWidth / 2 / tickDistance × lodStep`, so a coarse rung covers more years and the
gallery is fullest at MILLENNIA — twelve thumbnails at -79, none by DECADES. There is no
`min_lod_level`. Act 2 had been written on the opposite premise, including a sideways trip to 1070
to find pictures; it was rebuilt on the measured numbers instead, the trip dropped, and the act now
counts what the app actually draws: `Visible:` 26 → 19 → 8 across two presses, with the status bar
asserted before the frame is filmed.

**And that film was then thrown away and rebuilt as a trailer** (2026-09-26). The verdict on the cut
above was *"dreadful … we don't need to talk about how many items are on screen, or how many FPS the
app draws"*, and the fault was structural rather than cosmetic: every caption in it described the
software from the outside, which is a changelog read over a picture. A trailer has the opposite job.
The recut is **31 beats, 36 bars, 1:45.4** — 1.4 cuts per bar against 0.54 — and it keeps only the
descent, which was the one thing the how-to got right. Three rules drove it: no numbers about the
software, every line about the viewer's work rather than the app's behaviour, and three beauty shots
where the camera leans and nothing has to be read. Sixteen captions instead of twenty-six. Ten beats
of Act 2 are new coverage the how-to never had — the tag filter, the gallery, the minimap, the
contents panel, an item's record card, the Obsidian calendar, the context menu, the editor — and Act
3 cuts through seven relations views on the half-bar before closing on three different worlds, because
"whatever you are documenting" cannot be claimed from one seed. The offset onto *Ishikari Lore* moved
to `--at 35.8595` (track bar 13) so that a chorus lands under each of the two acts that move.

**This is the first film that gets a voice-over, and the first that is not allowed to write.** The
captions are now written to be read aloud, which is a slower rate than `capSeconds = 1.5 + 0.35 ×
words` assumes, so four lines already ride a `capWindow` wider than their own beat and the fix after
the voice session is to widen windows rather than re-cut the picture. The mix is a static duck, not
a per-line swell — there are fifteen gaps between sixteen lines and the median is about a second and
a half, so a level that climbed and fell in each one would pump end to end. And because the film
presses real controls on the shared `video/.data` root, the shot list exports an `init` that replaces
`WebSocket.prototype.send` and drops any message whose action starts with Save, Set, Delete, Import
or Reorder, dispatching the reply the server would have sent back under the same `messageId` so
nothing hangs. Mass-add was still cut from it: a trailer should not demonstrate a feature the film is
secretly preventing from working.

**There are no how-tos yet, and the six films are all promotional** (2026-09-26). The user's call, and
it reclassifies most of this item: `build`, `calendars`, `characters` and `relations` were written as
how-tos and are not ones — they are long promotional films, and calling them documentation oversold
them. **The real how-tos do not exist.** They are to be short films, one per module taken as an
entity, each directed through a script the user writes, and that work is theirs to start, much more
thoroughly than a pass through the rig would have done it. So nothing here is recut or extended
unprompted; the next how-to work begins with a script handed over, and what the rig contributes is
the shooting, not the coverage. It is already the right shape for that — a shot list is one file under
`beats/`, a film's data root is a flag, and nothing about a 20-beat single-module film differs from a
31-beat trailer except the list.

**And none of it goes in the release notes** (2026-09-26). Videos are promotional material on a
separate track from the product, so the `## Videos` section and its two music credits came out of
`releases/1.2.0.md` — where they had been the release's own description of five films. The CC-BY
attribution obligation does not go away with them: it travels with each film wherever it is
published, and `video/README.md` is where it is recorded. Nothing in `docs/` or `HELP.md` ever
mentioned the films, so the release notes were the only place to clean.

**Two shots the probe caught rendering empty, and both were data, not framing.** The **Chain** view
is the only one of the seven that draws nothing until it is asked something — left alone it filmed
the app's own *"pick two people"* placeholder, which is a trailer shot of a screen explaining that
nothing happened — so the beat now answers the question first with Edward III → Richard III and
asserts `nodeAt('Joan Beaufort')` before switching view. And **Ariad** filmed as an empty canvas
reading `Visible: 5`, because 188 of its 193 items carry `lod_visibility_mask` 8 — Years alone — and
all but a handful sit between 1300 and 1700, nowhere near the arithmetic midpoint of 923. It is shot
at Years over 1470 now (`Visible: 25`); the Wars of the Roses moved 1410 → 1440 for the same class of
reason, which puts Towton, Wakefield, Tewkesbury and Bosworth in frame instead of off the right edge.
Two more beats were re-aimed rather than re-cut: the record card and the context menu were both a
fraction of the frame at rest, and `shotK` on the element itself frames them where they actually
opened instead of magnifying the middle of the window.

**Why a rig rather than a screen recorder.** Screen capture films whatever the machine managed that
second — a dropped frame, a stutter under load, a mouse that jumps. Driving the browser build from
outside with the clock stopped gives exact 60 fps regardless of how slow the capture actually was,
the same frames every run, and a cursor we draw ourselves so it can glide and ease. It also needs
no changes to the app: the chrome-hiding CSS, the clock and the cursor layer all go in as injected
script, so the real version cannot break and, unlike a fork, cannot drift.

**Done so far**

- `video/capture/lib/clock.js` — takes over `requestAnimationFrame`, `performance.now`, `Date.now`
  and `Math.random` via `addInitScript`, so it lands before Konva caches its rAF reference. Unlocked
  it passes through and the app boots at normal speed; locked, `__vclock.step()` advances one frame
  and runs what was waiting. Every animation here routes through rAF (the LOD glide, jump-to-year,
  the relations force sim, every `Konva.Tween`), so owning rAF owns the clock. CSS transitions do
  not obey it — 126 of them — and are a capture problem to solve separately.
- `video/capture/spike-framelock.mjs` — captures the relations sim settling from scratch, twice,
  and compares. **150/150 byte-identical PNGs across two separate browser launches**, exactly 2 rAF
  callbacks every frame, motion decaying 161,912 → 2,568 with 149 of 150 frames actually moving,
  zero console and page errors in both runs.
- An isolated database in `video/.data/` (100 characters, 192 relations) served by
  `StoryTimeline.Server` under `STORYTIMELINE_DATA_ROOT`, so nothing the rig does can reach the
  real one.
- `video/capture/shot.mjs` — one still of a window once it has stopped moving. The settle runs
  entirely in-page: a round trip per frame costs ~100ms and settling takes ~190 of them, which is
  minutes of waiting for frames that get thrown away. Video capture still comes back out each
  frame, because each one is a screenshot.
- `video/capture/lib/rig.js` — the page side: camera, drawn cursor, click ring, captions, title
  card, dim, and `deselect()`. Every entry point is a *setter*; nothing here eases, transitions or
  animates, because the clock is stopped during capture and a CSS transition would run on wall time
  and smear across however long the screenshot took. `apply()` sets the lot in one round trip,
  which at ten thousand frames a video is the difference between minutes and half an hour of IPC.
- `video/capture/lib/curves.js` — the Node side: the easings, the geometric zoom blend, the bowed
  overshooting cursor glide, and the script's caption-duration rule. Self-checking:
  `node video/capture/lib/curves.js`.
- `video/capture/shoot.mjs` — the beat runner. Renders a shot list frame by frame straight down a
  pipe into ffmpeg (a minute of 3840×2160 png is about nine gigabytes and never needs to exist),
  supersampling to 1920×1080 on the way out. `--dry` prints the timing table, `--stills N` drops
  every Nth frame for eyeballing, a beat range shoots one act, and `--probe N` runs every frame's
  state and every clock step but photographs only N a beat — which is how a framing gets checked in
  half a minute instead of a quarter of an hour.
- `video/capture/beats/relations.mjs` — the Relations shot list, all 34 beats. Two idioms run
  through it. **A click is two beats**, a reach and a press: the per-frame function is synchronous
  and the click has to happen in `enter`, so a cursor cannot both travel and land in one beat.
  **Measure, never type**: every framing is computed in `enter` from what the app has actually
  drawn, so a layout change moves the camera instead of breaking it. Every caption that makes a
  factual claim has an assertion behind it that throws — the row count behind "five generations",
  the count of curved lines behind "lies over the top", the scrubber sitting at its own top behind
  "after everyone", and the path sentence itself behind Act 6.
- `video/capture/beats/trailer.mjs` — the trailer, 22 beats across four windows in 78.8 seconds
  (16 beats in a minute before the recut). What
  it needed that the pilot did not is all about *starting anywhere*: the pilot is one window and
  one continuous session, so a beat could inherit what the one before it left, while four windows
  and `--probe`/range rendering mean any beat can be the first thing that runs. So every `enter`
  asks for the level, the year, the mode and the selection it needs. Three decisions came out of
  looking at the frames rather than out of the plan. The cold open opens at **YEARS**, because 2×
  of a decade view is still eighty years and twenty boxes — a tight camera on wide data is not a
  close-up of anything — and beat 2's pull-back is carried by *the app's own LOD change* running at
  14% rate under a moving camera, which replaced a whole separate beat that existed to prove the
  ladder works. The timeline beats frame `#timeline-main` rather than the window, because the top
  two fifths of that window are the gallery, notes and contents panels and at this seed two of the
  three are empty. And a beat that wants the characters list has to pick somebody first: the list
  is a 540px column, the camera clamp keeps the frame inside the page, so any shot of the column
  drags the detail pane in with it and an unpicked pane is 1400px of *Pick a character*.
- **The camera rotates about the middle of the window.** `transform-origin` is `0 0` because the
  affine maths needs it there, and six degrees about a corner a metre off-frame drags whatever is
  at the top of the window down into the shot — the first cut of the trailer's cold open filmed the
  nav bar leaning in. A translate pair around the rotate in `applyCam` fixes it and cancels exactly,
  so the flat transform is untouched.
- `video/capture/music.mjs` — the music bed, synthesised, and the mux. Sine tones, an envelope and
  a three-tap delay line; no sample, no licence, no download. Its twelve sections are keyed to
  *beat numbers* read out of the shot list, so a section change and a cut are the same instant by
  construction and stay that way when a beat's length changes. Which voices play is doing work the
  cutting cannot: the rewind and the path sentence are the two long still frames in the film and
  the pulse drops out under both of them, which in a captions-only video is the only way to say
  *read this*. Separate from `shoot.mjs` on purpose — a full render is an hour and a half and
  changing the soundtrack must not cost that, so `--mux` copies the video stream untouched.
- **The rig drives the drawer, not just the canvas.** `clickEl`, `setRange` and `pick` go through
  the real elements and dispatch the events `v-model` listens for, so a beat can tick a legend,
  drag the year scrubber and answer the path question the way a person would. `one(sel, text)`
  matches on text and never on position, which is what stops `.rel-modes button` picking the chord
  view's own Factions/Kinds buttons by accident.
- **A stage camera as well as a page camera** (`stageAt`, `stageBox`). The page camera is clamped
  to 1× and up, and the arc deliberately never zooms out — `fitOrHold(..., 1)` holds it at 1:1 and
  pans to whoever is lit, because forty-seven people on one line shrunk to fit is a row of
  unreadable dots. So the shot that shows the whole arc tracks *along* it, which is a stage move,
  and lands exactly where the app's own pan already sits so the next beat has nothing to jump.
- **`personAt(name)`** — the piece the cursor needed. It turns a name into a point through the
  app's own "how are they related?" dropdown rather than by matching label text on the canvas,
  because five of this cast are called Richard; each person's Konva group carries the character id,
  so the option's value finds the group directly. It then refuses the aim if the disc is covered by
  a neighbour or outside the frame at the current camera, and hands back both viewport and page
  coordinates — the first for the cursor, which lives outside the camera, the second for a beat
  that wants to point the camera at somebody. It caught beat 6 immediately: at Act 1's closing
  framing Richard III sat about thirty pixels below the bottom of the window, so the beat that was
  written as a static hold now opens with a move.
- **The Wars of the Roses seed** (`video/seeds/roses.py`): 47 real figures, 108 relations, five
  generations from Edward III to Elizabeth of York, every one connected to the root. Chosen because
  the period genuinely did the things this window is built to draw — two houses off one ancestor,
  marriages as treaties, and a modifier vocabulary with a true story behind every entry: Owen Tudor
  and Catherine of Valois married in secret, Edward IV and Elizabeth Woodville likewise, Eleanor
  Butler's alleged precontract that bastardised the princes, the Blaybourne rumour against Edward
  IV's paternity, Edward of Westminster's disputed one, and Clarence estranged from the brother who
  executed him. Written straight into the SQLite: the bridge has no "import this exact cast" call
  and adding one would mean touching app source.
- `video/seeds/portraits.py` — 46 of the 47 faces off Wikipedia, cropped square on the face, with
  the source URL kept in each picture's description. Pixels come from the API's rendered thumbnail
  rather than the original file, since several originals are SVG or TIFF that Pillow will not open.
  The quality is genuinely mixed and that is the period, not the script: the kings and queens have
  painted portraits, the minor Mortimers have a coat of arms and Anne Mortimer has nothing at all.
  At the size the views draw them it reads well enough for a demo; better images can be dropped
  into `video/seeds/media/` by hand later, and the cache will keep them.

**The teleported overlays need the camera, and not the same matrix as `#app`.** The context menu
and the mass-add panel are `<Teleport to="body">`, so they are `#app`'s siblings and a transform on
`#app` never touched them — a 760px panel shot at rest is 13px type in a 1080p frame. Applying the
*same* matrix to every body child is the obvious fix and is wrong: `#app`'s corner is the page
origin so a transform about it is the camera, while a `position: fixed` overlay sits at its own
(ex, ey) and the same matrix about its corner lands it `(k−1)·(ex, ey)` out — at beat 12's 2×, most
of a frame, which is where the first cut put the menu. Each overlay now gets the camera plus that
offset, measured with its own transform momentarily off.

**Nothing on the timeline canvas has text except the kinds that hang off a stem.** An Age and a
Period are a Rect and a hover tooltip — `buildNode`'s label branch is for events, pictures and
characters — so `itemAt`, which finds an item by the words on it, can never find a bar at any zoom.
Cost half an hour of diagnosing a save that had in fact worked. `barAt` (widest `box-*` Rect) aims
at bars; `drawn` steps the locked clock until an item really is on the canvas, because a save is a
round trip and the redraw that follows it rides the rAF the rig owns. Related: a refetched timeline
reopens at year 0 and draws *nothing* that is off-view, so a beat must `jumpTo` before it can
measure anything.

**What the calendars film cost the rig.** Three things, and every one of them was a framing that
*looked* deliberate in the code and came out wrong on a still.

- **A bare selector in a `span` spans every match.** `shotK(st, ['.month-card'], 2)` is not "push in
  on a month", it is "frame all sixteen of them" — and the union of sixteen month cards is most of
  the page, so a 2x push-in rendered at 1x and the act's two close-ups barely moved. Same for
  `'.mem-dot'`, which is every memorable day in the year. Where the target is *the one that contains
  Harvest Pyre* there is no selector at all, so `mark(st, expr, why)` runs an expression in the page,
  tags what it finds with `data-vshot` and hands back a selector for it.
- **A camera is a transform and not a scroll**, which the characters film already knew and this one
  got caught by again from the other direction: `frame` clamps a camera back inside the page's own
  edges, so a section low in a long form cannot be centred *at all* — the clamp drops it into the
  bottom third and fills the shot with whatever is above it. `centre(st, sel)` scrolls the target to
  the middle of the window first, at a cut, and the film scrolls exactly once per act because a page
  sliding under a camera that is already 2x in reads as a fault.
- **A 5px dot cannot carry a caption that names a day.** The only place the app says the words is the
  cell's own hover tooltip, so the beat splits: the pointer glides on in one, the tooltip is revealed
  and held in the next. Same reason a click has always been two beats. The month the act pushes into
  is then whichever one the app actually drew the feast in, read off the page rather than named in
  the shot list.

**Two findings that shape the rig**

- Drive the real UI, never Vue internals. The published build strips `__vueParentComponent`, so
  `setupState` is a dev-server-only trick — and setting state directly would film the UI changing
  with nothing having touched it, which is the opposite of a how-to video. Playwright's own
  actionability checks use rAF and hang while the clock is locked, so clicks are plain DOM clicks.
- Settle detection cannot use "no rAF pending". Konva's `batchDraw` always keeps one in flight
  beside the sim tick — hence exactly 2 every frame. Capture runs until a downsampled frame diff
  drops under a threshold instead.

**Still to build**

- More seeds. Barsoom (Burroughs, 1912–14) as the fiction counterpart — public domain, dynastic,
  faction-riven and with a secret parentage of its own — and a WWII seed for days-level detail,
  time breaks and reference timelines. Neither blocks the pilot now that the Roses cast exists.
- A richer calendars seed, if the bare grids turn out to bother anyone. `YearCalendarApp` only
  draws item dots for a `timelineId` whose calendar matches and nothing in the seed uses Astral, so
  the year views hold memorable days and nothing else. It reads fine and the hover close-up carries
  the act, but a `video/.cal` root with a real timeline sitting on a custom calendar would put items
  in the grids. A fourth data root for one act, so it waits for someone to ask.
- A pass over the pilot with fresh eyes. Two shots are the app's own emptiness rather than a rig
  problem and would need product changes to improve: the path sentence sits in a 235px sidebar, so
  a frame wide enough to take in the chart beside it sets twenty-nine words at a fifth of the
  frame, and the arc's "unborn faded out" state is too subtle to read at 1080p.

**A second thing came out of filming it, and this one is not fixed.** A new item is born
`#000000`, and the timeline canvas is navy. `SettingsRepo.GetOrCreateSettings` builds a brand-new
timeline's settings row from the C# defaults in `SettingsItem.cs:29` rather than inheriting the
global row — and the global row is `#000000` too, as is every other `settings` row in the seed. So
a first-run user's first items are black-on-navy, which beat 30 of the build film shows as a solid
black slab with a black pill inside it. The other films look coloured only because their items were
painted by hand in the seed data. Not staged around: seeding a colour into `video/.build` would
make the film show something no real user gets. One line to fix (`SettingsItem.DefaultItemColor` to
something on the app's own swatch row — `#4b5563` is the neutral the mass-add panel already falls
back to) plus a re-render, which needs no changes to the shot list.

**One app change came out of filming it.** Beat 2 is the layout settling, and the rig was faking
the framing from outside because the window itself only fitted once the sim stopped — seven seconds
of an empty field and then a snap. Filming a thing is a good way to find out it looks bad. Fixed in
the app rather than in the rig (see *Knots, kept rather than cut* above), and the two rig-side
`stageFit` calls that were papering over it are gone, so Acts 1 and 2 now film what the window
actually does.
- ~~Scene breakdown and caption script~~ — done: `video/script-relations.md`, 26 beats over
  2:38, every caption final and every sentence attributed to the app quoted from a real run.
  Acts 1, 3 and 7 could be shot today; the rest wait on the cursor. Music is not chosen, and
  choosing it moves every timecode onto its beat grid.
- ~~The Remotion project~~ — **dropped**. The camera is a live CSS transform on `#app` and the
  captions are DOM, so both are captured with the frame. Chromium re-rasterizes text at the new
  scale, which a crop of a finished bitmap cannot do; frames come out a constant size; and the
  angled shots the trailer wants are reachable with CSS 3D on the same transform. ffmpeg does the
  encode. The cost is that the edit is code rather than a timeline UI — acceptable here, where the
  whole point is that the cutting decisions are made in advance and reproducibly.
- A faster frame. Capture runs at ~700ms a frame at 3840×2160, almost all of it png encoding —
  about half an hour for the 48s that exists now, and a couple of hours for the finished pilot.
  `--probe` takes the pain out of iterating, so this only bites on a final render. Worth measuring
  before the other four videos.
- Music, and with it the pass that moves every timecode onto its beat grid.

Slate: trailer (~60 s), Relations (~2.5 min), Characters (~2 min), building a timeline (~3 min),
calendars (~2 min). Relations is the pilot.

---

# Long-term / deferred

## [BL-60] Calendar window — more functionality

**Status:** Put away for later (2026-09-23) — the one defined item is done and nothing else
has been specified, so there is nothing to pick up. First item done (1.0.3): the month grids (`CalendarMonthGrid.vue`, used by the
year-calendar window and the timeline's calendar overlay) are `user-select: none`, so dragging
across days no longer highlights the numbers. Open for more; nothing else defined yet. (1.0.3
also added **Export** to the editor header via BL-59.)

The calendar windows (`f_YearCalendar` / `YearCalendarApp.vue`, `f_Calendar` / `CalendarApp.vue`)
need more than they have today; ideas to be collected here as they come up.

- ~~Day numbers should not be selectable as text~~ — done (1.0.3).
- Later: click events on days (open / add items on that date, jump the timeline there).

---

## [BL-23] App icon

**Status:** Put away for later (2026-09-23). Placeholder in place, and the real work is not
ours — it waits on the commissioned artwork.

The application currently uses a placeholder icon. A proper icon (`.ico` with
16/32/48/256px variants, plus a matching `favicon`) should be provided.

Since BL-68 the favicon is visible rather than incidental: the browser build shows it on every
tab, and there are five entry points (`index`, `timeline`, `editItem`, `calendar`,
`yearCalendar`) that would all carry it.

> In the `.csproj`, set `<ApplicationIcon>` to the `.ico` path. The icon will appear in the
> taskbar, Alt-Tab switcher, and the title bar of any non-borderless window. For the
> borderless windows a small SVG/PNG version can be shown in the Vue title bar next to the
> window title.

---

## [BL-53] Power-user console

**Status:** Deferred (2026-09-20) — no console-only features exist yet, so step 2 waits until
there are commands worth a console. Step 1 stays as is: `__stl.lodLevels()` and
`__stl.setAllLodMask(levels)` (BL-54) joined the `__stl` helpers and `__stl.help()` lists them;
levels are named (`['years','decades']` or `'all'`, prefixes accepted), never a raw bitmask.

Today the DevTools console exposes `window.__stl` helpers (`devHelpers.ts`). Two steps:

1. Grow that into a documented power-user namespace (`__stl.<command>`), starting with BL-54.
2. Later: an in-app toggleable command console (hotkey, small overlay at the bottom of the
   timeline window) that runs the same commands without DevTools, with completion and history.

---

## [BL-16] The Map feature

**Status:** **Done**, shipping in **1.2.0**. Design sprint done (2026-09-26) — data model, renderer and
scope are all settled below. **Static display is done** as of 2026-09-27, including all three cleanup
batches. The user asked for all four remaining phases in order (2026-09-28) and all four landed that day:
the time scrubber ✔, character movement ✔, view rotation ✔, the lettered grid ✔ — so rotation and the grid
came back in rather than staying out. Two follow-ups the user asked for the same day also landed: the
rotation **dial** ✔ and the **Place section** in the item editor ✔ — a searchable modal picker, the
breadcrumb, a map crop with the pin, *Show on map*, and place names read out of the item's own prose
(`placeMatcher.ts`). Two more rounds followed on 2026-09-28 from the first real use of the scrubber: a
searchable, sectioned follow list, a map that opens on one character's circle and a flight that stops
dissolving through every level ✔, then the time model itself — real dates instead of whole years, ⏮/⏭
stepping between the moments something happens, play that walks those moments, and a two-handle date
range ✔. Then the look of the movement itself — *Flowing trail* and *Comet* as two more Map Movement
styles, bowed legs, dwell rings and a marked gathering where several paths converge ✔. And last, the
things that run a long time: a quiet pin state for an age still in force, told apart from the amber
ring of something actually happening, and a strip above the clock naming what is running ✔. Nothing on
the map's time model is designed-but-unbuilt any more. Two screen-space fixes followed the same day: a
switch that takes the driving controls off the map ✔, and a places list capped at half the sidebar so the
cast under it is always on screen ✔. A day later, the rest of the screen: everything that talks along the
bottom stacked into one column instead of piling up on one anchor ✔, the strips reshaped from pills to
rounded rectangles ✔, the selected place given a panel of its own at the foot of the bar ✔, the Vue
devtools handle removed from over the clock ✔ — and one model change, `labelScales`, a per-map setting
for whether a name is a tag on the glass or writing on the ground ✔.

**2026-09-29 — the cast moves to its own window, part 1 ✔.** The sidebar was getting too busy, so
*Who to follow* and the range summary moved out to a detached `f_MapCast` window (`mapCast.html` →
`MapCastApp.vue`), which can sit on a second screen. The map still owns the state. It broadcasts a
`CastState` snapshot through the `MapCast` data action (`BridgeHub.Broadcast`, so the browser build
works too), throttled to one every 150 ms with a trailing send. The window sends `CastCommand`s back
(hello, follow, group, unfocus, who — the character sheet included, so it is owned by the map and not
by the window). The map sends only between the window's hello and the host's `MapCastClosed`. Only the
search box and the folded sections are local to it.
Lifecycle follows Time: it opens without taking focus when Time goes on and closes when Time goes off,
and it is owned by the map form. A time-bar button reopens it. Its bounds are saved per machine in
`AppConfig.MapCastBounds`. Shared types and helpers are in `utils/mapCast.ts` (tested). Part 2 was
built the same day; see the section after the range work.
Also 2026-09-29: opened from a character's timeline, the scrubber is theirs. Its ticks and its ends come
from `clockEvents` = `onTheirTimeline` (mapTime.ts, tested), the same set `belongsToFocus` draws: every
item linked to them, mentioned-only included (`GetCharacterAppearances`), plus their own and their
kin's birth/death items (the relations web, `ensureWeb`). Until that loads, the events they were
present at stand in; the mount awaits it so the scrubber starts on their first event. Someone with
nothing placed falls back to the whole timeline. The cast and the dots stay present-only. `longEnough`
still measures the whole story, and pins still light for everyone's events. A watch on `span` clamps
both handles when the focus changes, and a companion's next/previous/journey is clipped to the track.
Scrubber fixes the same day: the date and the count are stacked over their widest readings
(`dateSizers`) so the track stops shifting; `TimeTrack.down` cancels the pointerdown, because the
browser's selection drag gave a no-entry cursor on the handle; the dock is resizable from a grip at its
right end, centre held, stored as `mapDockWidth` and still capped by the CSS `calc(100% - 210px)`.
Later the same day, two map changes. First, ages as progress rings (option A of three; the other two
were not picked). `paintTime` draws a ring in each long event's colour around its pin, filling clockwise
from its start to its end at `now`. Up to `AGE_RINGS` = 3 rings, earliest innermost, then a "+N". The grey
quiet ring is gone, but the 'quiet' state still keeps the pin undimmed. Not built: a doorway pin lighting
for events inside its sub-map (`placeStates` does not roll up), and the bottom-strip change.
Second, left-click on a cast dot picks them out (`spotlight`). Everyone else's heads, roads, dwell rings
and range lanes drop to `SPOTLIT_DIM`. Their route across this map (`routeWalked` / `routeAhead`) is
drawn solid up to `now` and dashed after, whatever the movement style. The clock is left alone.
Clearing: click the same dot again, or click the empty map; it also clears when that person is
unfollowed. Synced to the cast window in part 2 (below).

**2026-09-29 — the range at scale, and the map's settings in the cast window ✔.** Aimed at the user's
real baseline: about 1000 events and 101 people.

- **Drag cost.** `summarise` no longer runs on every pointer move. `summaryJob` → `queueSummary`
  computes it in a rAF, and the latest request wins. While a TimeTrack handle is held (the new `hold`
  emit), the previous summary stays up at `STALE_ALPHA` and the full one is drawn on release.
- **Dev timing.** A dev-only `CastTiming` (frame, summary, build, paint) prints in the settings footer.
  Paint is measured from Konva's layer `beforeDraw`/`draw` events.
- **Range views.** Parties are labelled "Name + N" on their longest road on screen (`partyAt`).
  *Roads shown* (all/10/25/50, `map_roads_shown`) draws the busiest N lanes in full and the rest faint,
  still hoverable, and the range block reports "+N minor roads drawn faint". *Places show*
  (`map_places_show`) swaps the time-spent discs for arrivals vs departures: sized by traffic and tinted
  orange→blue by the share of arrivals.
- **Storyline tab.** One row per used place, sorted by Y, and one line per followed person
  (`storyRuns`/`layoutStory` in `utils/storyline.ts`, tested). It is computed only while the tab is open
  (`storyOpen`). A click sends `clock` → `setClock`: without a range it glides there, with one it slides
  the range and keeps its length.
- **Settings.** Map Movement, Trail Length, Map Flight and Descent Fade moved out of
  TimelineSettingsModal into a *Map settings* footer in the cast window, beside the two new ones. They
  stay per-timeline prefs under the same keys, so nothing is lost. The window sends `prefs` commands and
  the map applies them in `setPrefs`.
- **Alerts.** The last `window.alert`s outside the transports became ConfirmModal notices through
  `timelineStore.loadNotice`, rendered by TimelineApp and App. App's one-off `importNotice` folded into
  it. api.ts and browserHost.ts keep theirs on purpose, because a transport has no component to render
  into.

**2026-09-29 — the cast window, part 2: one person in full ✔.**

- **Picking out syncs.** `CastState` carries `spotlight`, `hover` and `detail`. The window sends `spot`
  (someone who is not followed gets followed first) and `hover`. In the list the box follows and the
  name picks out: the rows are an `li` holding a checkbox and a `button.who`, no longer a `label`.
  Hover swells the map dot (`hovered` → `swellDot`, `HOVER_SWELL`), and a dot hovered on the map lights
  its row. When the pick comes from the map, the row scrolls into view. `reveal` scrolls only the list,
  never the `overflow: hidden` root.
- **Detail panel** (`castDetail` in MapApp, a `CastDetail` in mapCast.ts):
  - where the clock finds them (at a place, on the road from A to B arriving on a date, not yet on the
    map, last seen), and the event behind it;
  - trips, places, time on the road and distance, from `personFacts` (mapSummary.ts, tested), over the
    range if one is open and their whole story if not;
  - the most frequent company, as chips that pick that person out;
  - every stop, where a click sets the clock. Stops outside the range, or still to come, are faint,
    and the current one is kept in view.
- **Distance.** `placeDistance` (mapScale.ts, tested) is the straight line between the pins on the
  deepest map that holds both, in that map's unit. It is memoised per pair in `legLength`. Mixed units
  are listed side by side, never converted.
- **Company is limited to the cast list**, so in focus mode it is only the focus circle.
- **Storyline.** Picking someone out dims everyone else's line (`storyDim`) and draws theirs last and
  thicker. Each line has a 9 px transparent hit stroke; a click picks the person out and hover syncs.
- **No-select.** A global rule in `main.scss` puts `user-select: none` on button, summary, label,
  select and role=button/tab/slider. The cast window's group heads and storyline also have it. Clickable
  `div`s elsewhere are not covered.
- **Layout, per machine.** The detail card is resized by a 6 px grip in the gap under it. The height
  is stored in localStorage `mapCastCardHeight`; double-click clears it back to "up to half the
  window". The list below keeps 100 px. *In this range* folds from its header, stored in
  `mapCastRangeFolded`. The list is `flex: 1 1 0`: with an `auto` basis it shared every drag with the
  card, which then moved half as far as the pointer.
- **Speed.** The 327 ms summary and the 335 ms single-clock frame, on the user's 1000-event,
  100-person list, had one cause: `pinStandingFor` reran `parentMapIds` and a `maps.find` over Vue
  proxies for every trail stop, every frame. `standingPin` (a computed in MapApp) now memoises it per
  place, runs on `toRaw` maps, and resets when the doors, the places or the map on screen change.
  `pointFor` and `pinsHere` both go through it. Not yet re-measured by the user.
- **Fold all.** With a grouping on, one button in the cast tools folds every group, or opens them all
  when they are all folded. Folds belonging to another grouping are left alone.
- **Search and folds per timeline.** misc_settings `map_cast_view` (`loadMapCastView` /
  `saveMapCastView`) holds `{ query, closed }`, saved 500 ms after a change.
- **Clock keys from the cast window.** Space, ← and → are sent as a `key` command and run the map's
  `timeKey`. Both windows use `clockKey` (mapCast.ts) for the same filter: no modifiers, not in a field
  or slider. Not during a range.
- **Double-click a name to go to them** (`fly` → `flyToWho`). It follows and picks them out. If they
  are not in the story at the clock, the clock goes to their next stop, or their last. The view flies
  to `followTarget([id], at)` and centres on their pin. The second click of the double-click does not
  toggle the pick again.
- **Fold to this level.** Right-clicking a row in the places list gives *Fold to this level*: every row
  at that depth that has children folds and the rows above open (`foldToDepth`, `foldableAt` in
  mapTree.ts, tested). When they are all folded already, it is *Unfold this level*. No menu on a depth
  with nothing to fold, or during a search.
- **Browser build.**
  - The cast pop-up remembers where it was left (localStorage `mapCastWindowPlace`, recorded by the
    close poll).
  - Chromium is asked once for the `window-management` permission, so the pop-up can reopen on
    another screen. Safari and Firefox have no such permission.
  - It closes on the map's `pagehide`.
  - An automatic open that the browser blocks (Time left on, no click) returns `{ status: 'blocked' }`
    and the map shows an 8 s notice instead of an error.
  - The path from the button to `window.open` has no await, only the one microtask of
    `browserHost.run`, so Safari still sees the click.

**2026-09-29 — the cast window, part 3: charts ✔.** Nine charts, each an icon tab beside *People*. Every
one covers the people followed, over the range if one is open and the whole story if not.

- **Which tabs.** A button at the right end of the tab strip opens *Charts with a tab*, which ticks
  charts in and out. The pick is stored per machine in localStorage `mapCastCharts`, and the default is
  the Storyline alone. The range work's Storyline tab is now one of the nine, and `storyOpen` gave way to
  `chartOpen`.
- **Only the open one is worked out.** The window sends a `tab` command carrying the chart's `ask`: the
  place for *At one place*, the pair for *How far apart*. The map works out only that chart (`chartJob` →
  `buildChart` in `mapCharts.ts`) and sends it as a `ChartState` (kind `'chart'`). Sends are throttled like
  the list (`CAST_SEND_MS`), held while a scrubber handle is down and sent on release (`chartStale`). The
  spotlight goes into the job only for *How far apart*, so picking someone out re-works no other chart.
- **The nine**, drawn by `CastCharts.vue`:
  - *Storyline*: as before. `storyRuns` now runs in `buildChart` and `layoutStory` in the window.
  - *Life strips*: a bar per person, coloured by place (`categoryColor` of the pin), with slate for
    somewhere this map has no pin for.
  - *Busy places*: heads per place across `SLICES` = 48 slices. `busyCounts` counts someone once in a
    slice however often they come and go in it.
  - *Tables*:
    - people: trips, places, time on the road, distance, first seen and last seen (`personFacts`);
    - places: people, visits, time spent and most at once (`mostAtOnce`, which counts a stay cut by an
      errand as one head);
    - both sortable, with a sticky name column. The people table scrolls sideways at 380 px.
  - *Who met whom*: a matrix of events shared, in the relations window's `matrixOrder`.
  - *At one place*: one place's heads per slice, and who was there when. The place is picked from a
    list, busiest first.
  - *How far apart*: 200 samples of the straight line between two people, in the map's unit
    (`distanceInUnits`). There are gaps where either one is off this map. It starts from whoever is
    picked out.
  - *Weave*: a thread per person across `COLUMNS` = 32 columns, and people at one place run together
    (`weaveLayout`). The names sit in the left gutter (`weaveNames`), and a thread that starts late gets
    a dotted lead from its name.
  - *Flows*: the range summary's lanes (`summarise`) as a two-column sankey (`sankeyLayout`).
- **Picking out and the clock.** Every name and line picks the person out, and hover syncs, as on the
  Storyline. Over the whole story, a click on a time chart sets the map's clock. During a range the click
  does nothing, because it would slide the range out from under the pointer.
- **Tested.** `mapCharts.test.ts` covers `busyCounts`, `mostAtOnce`, `weaveLayout`, `weaveNames`,
  `sankeyLayout`, and one `buildChart` pass over all nine. The charts were checked in a headless render
  with synthetic data at 380 px, not yet in the app on real data.
- **Ceilings (ponytail).**
  - The weave takes the stay nearest each column's middle, so a visit shorter than a column, between
    two longer ones, can drop out. More columns fixes it, at the price of a busier weave.
  - The sankey stacks places busiest first and does not reorder them to untangle the bands. A band is
    at most 6 px a trip.
  - *Who met whom* shows the 26 best-connected people and *Flows* the 30 busiest roads, until the
    reader presses "+N more".
  - The life strips have no colour key; the place is in the hover.

**2026-09-30 — the charts, read and linked ✔.** Five things the user asked for after first use.

- **Drag lag.** Dragging a map that had hundreds of trail lines on it stuttered. Two changes fix it:
  - The heads' `shadowBlur` glow became a radial-gradient circle (`halo`), and the lit ring became a
    gradient `Ring`.
  - `freezeTrails` / `thawTrails` swap the trail or summary group for one snapshot `Konva.Image` for
    the length of a stage drag.
  - Measured on a headless bench: 269 → 27.5 ms a frame at 300 roads, and 511 → 46 ms at 1000.
  - Not touched: the pin labels' `shadowBlur` (mapMarker.ts). It is the next suspect if a drag with
    many named pins is still slow.
- **How to read this.** A fold-out under every chart holds a few plain sentences and one made-up
  example (Ada, Bo, the Mill). Time charts get a line about click and zoom. There is one open state
  for all nine, kept in localStorage `mapCastHelpOpen`, and it starts folded.
- **Zoom.** Dragging across one of the six time charts zooms into that stretch, and it can be done
  again inside the zoom. *Zoom out* in the header, where the scope label was, goes back.
  - The window holds the zoom and sends it as `ask.from` / `ask.to` for timed charts only (`isTimed`).
  - `buildChart` cuts it to what the map has open. A stretch wholly outside is no zoom.
  - A range change drops it. So does a link from a chart that ignores it (Tables, Who met whom,
    Flows).
  - A click still sets the clock. A drag swallows its own click, through a capture-phase
    `stopPropagation`.
- **Never met.** *How far apart* says "Ada never met anyone else on the map." (worded "anyone you follow" until the UX pass below) or "Ada and Bo never met."
  under the pickers. "Met" means the same event (place and times, `eventKey`), the same as in *Who met
  whom*. It is worked out over the whole range, so a zoom never makes two people strangers.
- **Charts lead into charts.** Each link opens the target's tab, adding it if it had none.
  - A *Who met whom* square opens *How far apart* for that pair.
  - A place opens *At one place* on it. That covers Storyline and Busy places row names, Life strips
    bars (which no longer set the clock, though the gaps between them still do), Tables → Places rows
    and Flows nodes.
- **Tested.** `mapCharts.test.ts` covers the zoom clamp and the three `met` answers. Type-check and
  lint are clean. Nothing was checked visually in the app.

**2026-09-30 — UX pass over both windows ✔.** A read-through for friction (map findings M1–M15, cast
window findings 1–8), all of it approved by the user in one go.

- **One word for who is drawn.** "Follow" meant two things: who is on the map, and the camera going
  with them. Who is drawn is now *shown* everywhere, in both windows: "Show only Ada", "Hide from the
  map", "Who is on the map", "3 of 12 on the map", "Nobody shown…". The camera button (a
  `PhVideoCamera`, not Fit's crosshair) says "fly with". The map's menu gained *Show everyone again*, and a chip over the
  clock says "Showing 3 of 12 · Show all" while anyone is left off.
- **The map stops fighting the reader.**
  - A modal open pauses play, and the view no longer chases the cast while a modal, a menu, a mode, a
    pick or a placing is up (`modalOpen`, the guard in `chaseCast`).
  - Escape backs out one thing: the menu, the date box, a pick, placing, then a mode. A mode is
    *finished*, not cancelled, because its drags are already saved.
  - The clock keys are off while a modal or menu is up. Space on a button the mouse left focused
    plays; on one reached by Tab it presses the button (`:focus-visible`, a deviation from M11's
    "always play").
  - Pressing a handle no longer focuses it, so ← → step the story after a drag instead of nudging the
    handle a day. `clockKey` lets Space past a focused handle; the handle keeps its arrows.
  - An error stays until its X dismisses it, and the flash sits at the top of the dock instead of
    floating over the map.
  - Closed while the clock is on, the cast window stays closed until opened by hand (`castDismissed`).
- **Small things said out loud.** *Time* never changes width. ⏮ / ⏭ grey out at the ends. The date box
  selects its year on open and says when a date was clamped to the story. Turning *fly with* on says why
  nothing moves when nobody is anywhere to fly to. The handles' tooltips name Alt and PgUp/PgDn.
  "Window" is "date range" in every label. The dock's grip has a notch, and widening the clock stops
  short of the corner controls (340 px kept clear). The stage hint explains the clock while it is on.
- **What happened here** lights the events going on at the clock's date, and each of those is a link
  that takes the clock to it. The count reads "3 events", with their titles in its tooltip.
- **The cast window's charts.**
  - A readout line above every chart says what is under the pointer at once: a heat cell, a bar, a
    band, a square, a line, a name. It replaces those elements' tooltips, and the plot's own
    click/zoom tip is what it says at rest.
  - Double-click anyone in a chart (a name, a line, a *Who met whom* name, a Tables row) to fly to
    them, as on People; right-click for the same menu.
  - Zoom is a stack: *Zoom out* and Escape go back one step, and its tooltip says where to.
  - "Nobody is on the map" and *How far apart*'s "Show two people…" have a *Show everyone* button.
  - The chart picker reads *Charts*, not a bare icon.
- **Tested.** `mapCast.test.ts` covers `clockKey`. Type-check and lint clean, 1150 unit tests pass (one
  full run tripped `transport.test.ts` on timing; it passes alone and on the rerun). Nothing was
  checked visually in the app.

**2026-09-30 — Tabs that read, and a weave that says where ✔.** Two things from the user's look at the
cast window.

- **Tabs.** Chart icons are 18 px and People's is 16 px, with a brighter muted colour and more padding. *Charts* is outlined in the accent and filled while its picker is open, so
  it reads as a button and not as another tab.
- **Weave bands.** The weave's height looked like a scale of places, but it only keeps threads from
  crossing. Now each run of threads at one place sits on a faint band in that place's colour
  (`weaveBands`), and the weave chart carries `places` so the bands can be named.
  - A band's name is written where it starts, but only on runs of three columns or more. A shorter
    run is named by the readout.
  - Pointing along a thread reads where that person was in that column (`pointThread`).
  - Bands only read out on hover. A click still goes through them to set the clock, and a band's name
    is a button that opens *At one place* on that place.
  - The rows were spaced out to make room for band edges and labels: `WEAVE_BETWEEN` 22 → 28 and
    `WEAVE_PAD` 8 → 18.
  - The help text, the tab's description and the example all say height means nothing.
- **Tested.** `mapCharts.test.ts` covers `weaveBands` (spans, breaks where a place empties, leaves out
  off-map) and the chart's `places`. Type-check and lint are clean, and all 1151 unit tests pass.
  Nothing was checked visually in the app.

**2026-09-30 — Fold all by the folds, a colour per group, tips clear of the pointer ✔.**

- **Fold all.** The button is no longer at the end of the grouping row. It is now a labelled *Fold all* / *Open all* chip in a new `.list-head` row above the list, next to the "N of M on the map" count.
- **Group colours, everywhere and for every grouping.**
  - `group_colours` (misc_settings, per timeline) maps a group's name to a `#rrggbb` (`loadGroupColours` / `saveGroupColours`). It is keyed by name alone, as `categoryColor` is.
  - The map colours by group under any grouping except flat, *By who is moving* included. A group's colour is the one set by hand, else `categoryColor(name)`, else `UNSIDED` for the rest group (`REST`).
  - `sideColours` returns its previous map when nothing in it changed. A running clock under *By who is moving* therefore doesn't rebuild the dots every frame, only when someone sets off or arrives.
  - `CastSection` carries `colour` and `own`, and `bySide` is gone. The heading has a pencil (a colour input laid invisibly over it, so the picker opens there) and, when the colour was set by hand, a reset arrow. The command is `{ kind: 'colour' }`, and the map validates the hex before saving.
  - The relations window's chord uses the same colours for factions, both ribbons and arcs. It reads them only when it loads, so a colour changed while it is open shows on the next open.
- **Tips.**
  - `placeTip` (modal.ts) puts the map's hover card above and to the right of the pointer, 16 px clear. At the right edge it flips left, and at the top edge it goes below the arrow.
  - The timeline canvas and mini-mode tooltips already sit above and right of the pointer, and were left alone.
  - Native `title` tooltips are placed by the browser and can't be moved.
- **Tested.** `modal.test.ts` covers `placeTip`'s three placements, and `mapCast.test.ts` covers `listSections` carrying colour. Type-check and lint are clean, and all 1152 unit tests pass. Nothing was checked visually in the app.

**To load it up:** `video/seeds/world.py` seeds Earth five levels deep — 68 maps, 666 places, real
Wikimedia imagery, pins on their real coordinates where Wikipedia publishes the map's placement rule
— and `__stl.createEvents(n)` hangs events with a cast on those places, which is
what the scrubber and the movement paths read. Both are dev-only and both undo themselves; see the
2026-09-28 section of **BL-74**.

**Schema and data layer done (2026-09-27).** Migration 22 creates `maps` and `locations`, indexes
`items.location_id`, adds `item_character_appearances.mentioned_only`, and drops the two dead
`characters.*_location_id` columns. `MapRepo` (both entities, one repo) plus six bridge actions —
`GetMaps`, `SaveMap`, `DeleteMap`, `SaveLocation`, `DeleteLocation`, `GetLocationItems` — and the
matching `api.ts` methods and `models.ts` types. `MapRepoTests` covers the two-query pin grouping,
the delete trigger and the doorway FK; full suites green (481 .NET, 884 Vitest).

Two things settled while building:

- **Nesting hangs off the pin, not off the map.** `locations.child_map_id`, no `maps.parent_id` —
  a pin on the world map *is* the doorway into the region map, so the child's position on its parent
  is that pin's x/y instead of a second, duplicate record of the same thing. A root map is one no
  location points at. Deleting a map keeps the place it depicted (`ON DELETE SET NULL`).
- **Pin coordinates are 0..1 fractions**, not pixels, so the import downscaling this item requires
  does not move every pin.

**Static map screen done (2026-09-27).** `map.html` + `src/map.ts` + `MapApp.vue` + `f_Map`, opened
from the activity strip's map icon (`OpenMapWindow` in both hosts). Konva stage with wheel zoom about
the pointer, drag to pan, Fit; pins drawn at a constant screen size, dragged to move, saved as 0..1
fractions; a dashed ring marks a pin that is a doorway and double-clicking it goes inside, with a
breadcrumb trail back up. Sidebar edits the map (name, image, delete) and the selected pin (name,
description, colour, what it opens into, "give it a map") and lists what happened there.
`ImagePickerModal` gained a `pickOnly` mode instead of a second picker; "Import image…" is
desktop-only, so the browser build keeps working.

**The canvas never draws the upload.** `MapViews` derives two capped WebP copies per map picture —
2048px overview, 4096px detail, lazily, beside the thumbnails — and the page swaps the sharper one in
once the overview is stretched past its own pixels. Two documented ceilings: no zoom detail past
4096px (upgrade path is a tile pyramid under the same file naming), and a **PNG** over ~9800px square
is refused, because Skia can only scale JPEG and WebP while it reads — `MapItem.ViewError` then puts
the "re-export it as WebP" message on the screen. WebP and JPEG have no size limit at all.

**Events know where and who was there (2026-09-27).** The item editor gained a Place field — a native
`<select>` with an `<optgroup>` per map, so the same town name on two maps is still tellable apart,
and no custom picker was needed for arbitrary nesting depth. Each character row gained a two-state
Present/Mentioned switch (`.char-presence`), and which one a newly attached character starts as is a
per-timeline setting under Timeline Settings → New Items → Attached Characters, stored in
`misc_settings` via `timelinePrefs.loadDefaultMentionedOnly` (no migration; default is Present). Both
appearance-creation paths — the picker and text auto-detection — apply it. Covered by one test in
`EditItem.test.ts` that walks picker → default → switch → save payload, because the save deletes and
reinserts every appearance row and a dropped field would be silent.

**Viewing a place is not editing it (2026-09-27).** Clicking a pin shows it — name with its colour as
a dot, description, what it opens into, and what happened there — with Enter, Edit, *Give it a map* and
Delete as buttons. Editing is `EditPlaceModal.vue` on top of the existing `BaseModal`, on a draft, so
Cancel means it: name, description, colour and "opens into", and the panel that #3's marker styling
(shape, size, label font and orientation, outline) will grow into. Dropping a new pin opens it at once,
since "New place" wants naming. The pin's fields no longer save field-by-field behind the writer's back.

**The list is a tree with a search (2026-09-27).** The sidebar listed root maps only, so a map five
levels down was reachable by drilling and by nothing else. The tree logic came out of the component
into `utils/mapTree.ts` — `parentMapIds`, `rootMaps`, `pathToMap`, `flattenMapTree`, `hasChildMaps`,
`filterMapTree` — because it is the part of a Konva page worth testing, and `mapTree.test.ts` covers
the depth walk, collapsing, the walk up to the root, the pruned search, and a cycle (two pins opening
into each other's maps, which the schema permits and every walk guards against with a `seen` set).
Rows are flattened with a depth and indented, rather than a recursive component. Picking a place goes
to its map, selects it and tweens the view onto it (`centreOn`), and a jump into the middle of the
tree rebuilds the breadcrumb from `pathToMap` instead of appending.

**Four corrections after the first run (2026-09-27).** The breadcrumb showed "Top level" on a root map
and the map's own name only from one level down — it now always renders the trail, one crumb included.
The sidebar's "This map" block was an inline name field with image and delete buttons, i.e. the same
mistake the place panel had just been cured of; it became read-only behind an *Edit map* button, with
`EditMapModal` holding the name and description as a draft and handing the three acts that leave it —
choose image, import image, delete — back to the page via `fromMapModal`. Search was a flat list of
hits across maps *and* places, which double-listed every pin
that has a map behind it and stripped the context that tells two same-named taverns apart; it is now
one list either way, `filterMapTree` pruning the tree to the branches that lead to a matching **place**
with the maps above each hit kept on screen and clickable. Twisties hide while searching, since a
pruned branch is already showing all it has. The row pencil now edits whatever the row is — the place,
or the map.

**The current map's card floats over the map (2026-09-27).** Read-only or not, a block about the
current map sitting in the sidebar directly under the selected place read as though it described that
marker — the writer went to edit a pin and edited the map. `MapInfoPanel.vue` is that block lifted out
onto the stage: name, description, place count, *Edit map*, an X, dragged by its title bar with pointer
capture, position and open state in `localStorage` (per machine, like `useSideWidth` — where a card
wants to sit is about the monitor, not the story), and a ⓘ at the stage's bottom-right to bring it
back. Plain HTML above the Konva container rather than a shape on it: a wrapping description, a real
button and an X are free in the DOM and hand-rolled on a canvas, and being a sibling of the container
means neither the drag nor a wheel over the card reaches the map. `EditMapModal` gained the
description, which `SaveMap` already round-tripped.

**The list is of places, not of maps (2026-09-27).** Rows were maps, so a place only appeared while
searching, and a place with *no* map of its own could not be reached from the list at all — which is
most places. Every place is a row now, and a place that opens into a map stands in for that map rather
than putting the same name on the next line: `placeRows` in `mapTree.ts` walks a map's pins, and where
a pin is a door it recurses into that map's pins at the next depth. Only the top of each tree is still
a map row, because nothing is pinned above it. `flattenMapTree` and `filterMapTree` are the same walk
with and without a match predicate, `collapsed` is keyed by row key rather than map id (a map can hang
off two pins), and `hasChildMaps` gave way to `rowHasChildren`. Clicking a row shows that place on the
map it is pinned to — including for a door, which used to be the only thing a click could not do —
and a door row gained an *enter* button beside the pencil that goes all the way down to its map. From
the map already on screen that button now flies the descent; from anywhere else it still arrives, since
there is nothing on screen to grow the child out of.

**The descent, spelled out with the user (2026-09-27).** World → City → Inn is a chain of hops, one per
level: pan across the World until the City pin is centred, zoom in on it, bring the City in at the exact
position and scale the pin's region held, then carry on zooming onto the Inn. Reversed going up, ending
in a slow zoom out. Two things are missing. The **footprint** is a rectangle on the *pin* rather than on
the map — a map can hang off two pins and each is a different region — two fractions of the parent for
width and height, centred on the pin, defaulting to about 12% of the parent's width so the transition
works before anyone has drawn one; a drag handle to adjust it comes later. And `drawCurrent` has to
become **one Konva group per map** instead of one shared image node, since a cross-fade needs both maps
on the stage at once; that is also what lets the child's image load hide inside the first pan instead of
showing as a stall. A scroll or another click mid-flight cancels the chain and lands on the destination.
The **cross-fade itself is a timeline setting** (`misc_settings`, General → Animation, on by default):
the dissolve is the intended effect but it is a matter of taste, and off means the same choreography
with a cut where the fade was.

**The descent, built (2026-09-27), and smaller than the plan above.** One hop, not a restructure. The
child's image is added to the layer *inside its footprint on the parent*, the stage flies until that
rectangle fills the view, and only then does the page switch to the child — `descentTransform`
(`mapFootprint.ts`) aims the flight at exactly the frame the child's own fit view opens with, so the
swap cannot be seen and there is no jump to smooth over. That is what "both maps on the stage at once"
actually required: one more node, not one Konva group per map, and the child's image is loaded before
the flight starts rather than during it. The fade is `Konva.Tween` on that node over the first 70% of
the flight; with the setting off the node stays invisible until the landing, which is the cut. A wheel
or a click mid-flight calls the one `skipFlight` closure, which lands on the destination — the same exit
the tween's own `onFinish` takes, so there is one way out of the air.

The footprint is **one** number, not two: `FootprintW` on the pin, with the height following the child
map's aspect, because a rectangle with one degree of freedom cannot be dragged into stretching the
child's picture. Its default is better than the planned flat 12% — both maps already know how much
ground they cover, so `defaultFootprintW` divides one by the other and a 5-mile city on a 50-mile world
starts out a tenth of it; the 12% is the fallback for maps measured in units that do not match, since
nothing here converts leagues to miles. Setting it is a corner handle on the dashed footprint box
(`redrawPlots`), held at a fixed screen size by `scalePins` like the pins themselves, and deliberately
isolated so the draw-a-rectangle tool the user may want later replaces that one function.

Ceilings, both accepted: going **up** is still a cut, and *enter* on a place several maps away still
arrives rather than flying the chain of hops level by level — there is nothing on screen for a distant
map to grow out of, and the reverse flight needs the parent's image back on the stage first. Covered by
`mapFootprint.test.ts` (9 cases, including that the flight lands on the child's fit frame exactly).

**Compass and scale bar, decided with the user (2026-09-27).** The compass is **freely rotatable**, so
a map drawn at an angle can be told which way north really is — a `north_offset` degrees column on
`maps`, the rose drawn at that angle, designs later. The scale is **calibrated by the writer, not
guessed**: most maps already carry a scale in a corner, so the two-point pick is a convenience and not
the only way in. A new map starts at a standard **10 miles**, and the map editor holds one row — a
*Set from map* button, a number, and a unit — so a writer who knows the number just types it. Picking
runs `PointA–PointB [ 50 ] ‹ Miles ›`: click two points on the map, type the real distance, unit
optional. From the stored scale come (1) a scale bar that redraws itself at every zoom level, and (2) a
measuring tool, its own small icon in the stage corner to the **left of the ⓘ**. The columns ride along
with the footprint in migration 23.

The typed number is **the length of the bar**, not the width of the map (asked, 2026-09-27): the bar is
drawn at a fixed fraction of the map and the number labels it, which is what "a standard 10 miles" on a
brand-new map with no picture yet can mean at all.

**Built (2026-09-27), and the storage is the bar itself.** Not "units per map width" as the paragraph
above first planned — three columns instead: `scale_length` units of `scale_unit` span `scale_fraction`
of the image's width (defaults 10 / miles / 0.2). That way typing a number changes only the length and
picking two points changes only the fraction, both routes write the same columns, and nothing anywhere
converts between a stored unit and a drawn one. `Frontend/src/utils/mapScale.ts` is the only reader:
`scaleBar` picks a round 1/2/5 multiple no longer than 140px at the current zoom, `distanceInUnits`
serves the ruler (10 cases in `mapScale.test.ts`). Measuring and calibrating are **one** two-point pick
mechanism sharing one strip and one `<datalist>` of units, because they differ only in what the second
click means. `scalePins()` became the single place the view publishes its zoom, so no future pan or
zoom path can forget to refresh the bar; `zoomAbout` is shared by the wheel and the new ± buttons.

**Map view furniture (2026-09-27).** Above the ⓘ, a small cluster of view tools: four-way panning and
zoom in and out. **Rotation and the grid are out of this round** (asked, 2026-09-27) — rotation means
every pin and the compass rose draw through the view angle and every click hit-tests backwards through
it, and the lettered grid is only worth it if a writer would actually cite squares, which a compass and
a scale bar make unnecessary for "where is this". Both stay on the list; neither blocks anything.

Built the same day: migration 23 (`north_offset`, the three scale columns, `locations.footprint_w`),
the draggable compass rose top-right (double-click resets it to straight up), the pan/zoom/Fit pad
under it, the ruler toggle left of the ⓘ, the scale bar bottom-left, and the *Set from map* row in
*Edit map*. The footprint column exists but **nothing writes it yet** — it is there for the descent
choreography, which still owes it a drag handle.

**The generated birth/death item is merged, not rebuilt (2026-09-27).** `buildGeneratedItem` sends a
whole item on every character save, and `SaveItemFull` deletes and reinserts all four link tables — so
a character save blanked the description and notes of its own birth event *and* silently deleted every
tag, story ref, chapter ref and other-character appearance on it. The parents at a birth did not
survive a rename. The merge is backend-side in `SaveCharacterFull` (the frontend does not hold the
existing row, so merging there would cost a round trip): `MergeGenerated` reads the prior row and its
links on the transaction already open — `ItemRepo.GetItemById(db, tx, id)` and a new
`GetItemLinkRows` — writes only the character's half onto it (title, type, year/end year, the absolute
fractions, granularity, colour) and hands every other link back untouched. Deliberately *not*
enforced: importance, LOD fields and notes flags, since the decision says the character owns name,
date and colour and nothing more. Covered by
`SaveCharacterFull_MergesTheGeneratedItem_AndKeepsWhatTheWriterPutOnIt`.

**What *Show on timeline* off means, built (2026-09-27).** The row is left out of
`GetTimelineData` altogether, not merely skipped by the canvas: an item nothing draws has no business
in the notes panel or a search either. Off means the event is reachable from the character window, and
later from an item management screen, and from nowhere else. The switch also stops being destructive —
today turning it off deletes the generated items, which would now throw away the place, description and
links the writer put on them.

Done as described: `planGeneratedItems` mints an id whenever there is a date and drops one only when the
date is cleared, so the switch no longer deletes anything; one shared SQL fragment,
`ItemRepo.ExcludeHiddenCharacterItems`, leaves the hidden ones out of both `GetItemsByTimeline` and
`GetItemsByYear`, so the calendar cannot disagree with the canvas. Known edge, accepted: clearing a date
still deletes that event and whatever was written on it, because an event with no date has nowhere on a
timeline to be.

**The flight out, and the chain (2026-09-27).** Going up is the descent run backwards, and it is the
same code: `throughFootprint(rect, childW, view)` is the parent-stage transform that shows the child
exactly as the child's own stage shows it, so the descent flies *to* it — `descentTransform` is now
one line of it, the case where the child's view is its fit view — and the ascent starts *from* it,
taken from wherever the reader had actually got to rather than from a straightened-up view. Neither
end has a jump to hide. `ascend` reuses the bitmap already on the canvas rather than fetching the
picture again, and with the dissolve off it adds no node at all: the cut has already happened and what
flies is the parent pulling back.

One `fly(to, land, secs)` now owns the tween and the single `skipFlight` exit for both directions,
which is what made the second one small. `hopsBetween` (in `mapTree.ts`, 3 new cases) is the route —
out to the nearest shared map, then down the other side — and `travelTo` walks it, dividing the time
budget between the hops so four levels is not four seconds. The tree decides each hop's direction, so
two pins opening into each other cannot make a flight out animate as a flight in. The crumbs and the
list's *enter* both travel; ~~clicking a row is still a jump, because browsing a list is a look and not
a journey~~ — **reversed by the user in batch 3 below: a row click flies too.** Accepted ceiling: a
wheel mid-chain lands the hop it is on and the rest still fly.

**What a place looks like, decided with the user and built (2026-09-27).** Both forks resolved. The
**map carries the default look and a pin overrides only what it differs in** — one map's worth of
towns is styled once, and a pin that wants to stand out says only that. And the art is a **built-in
set of six SVG shapes, no uploads**: dot, ring, teardrop, icon badge, tack, flag, two of which hold a
Phosphor icon in a circular well (the badge on its balloon, the ring in its middle).

Inheritance is a JSON column on each side — `maps.marker_style`, `locations.marker_style`
(migration 24, following the `timelines.calendar` precedent) — because *"inherit this field"* has to be
expressible, and a missing key says it where a NULL in a typed column cannot. The panel needs no
inherit tick beside each field as a result: `MarkerStylePanel.vue` edits a full style that **starts** as
what the pin would look like anyway, and the modal stores `diffMarker(draft, inherited)`, so a field
nobody touched still matches and is never written. Move the map's shape afterwards and every pin that
never claimed one moves with it. One documented consequence: setting a field to the value the map
happens to hold is not recorded as a deliberate choice.

`markerStyle.ts` keeps the two readings apart — `pinMarkerStyle` merges with the nulls intact (what an
editor works on, so the diff stays honest) and `resolveMarker` fills them in (what the canvas draws,
where a null colour becomes the place's own). `mapMarker.ts` is the shapes: a 24-unit design box with an
explicit **anchor at the origin**, the point that sits on the place itself — middle for dot and ring,
bottom tip for the other four — which is what lets one `labelCentre` put a name on any of the six and
what folds the dashed door ring into the same box, so a name never lands on it. Everything in there is
in screen pixels, since `scalePins()` already inverse-scales the pin groups.

The icons are `Konva.Path`, not rasterised SVG: `markerIcons.ts` renders a Phosphor component once,
keeps its `d` attributes and hands them to a path node. Rasterising to a `data:` URL would have worked —
the root `<svg>` carries `xmlns` — but wanted a cache keyed by icon *and* colour and an async load
that redraws on arrival; path data makes colour a plain `fill`, the key the icon name, and the whole of
`redrawPins` stays synchronous. The filled weight, because a glyph in a 6px well has to read as a
silhouette. A hand-picked 36 icons, imported by name — a name→component lookup over Phosphor's nine
thousand would pull every one into the map bundle.

The name is placed right, left, above or below **and** takes a free rotation angle (asked: both), with
its own size, colour, font — `FontPicker` and `GetSystemFonts` already existed — and an optional card
behind it; without the card it gets a shadow, since a pale map eats pale text. Covered by
`markerStyle.test.ts` (10 cases): the parser's distrust of stored junk, a deliberate null kept apart
from an unset field, the icon dropped on a shape with nowhere to put it, the anchor boxes, the label
sides, and the storage contract itself — store a size, move the map's shape, find the pin on the new
shape at its own size. Full suites green (489 .NET, 932 Vitest).

**Cleanup, batch 1 of 3 (2026-09-27).** Seventeen small faults found by using the screen, split by the
user into visual fixes, interaction, and the flight; this is the first batch, with a run-through in
between each. Ten of them plus one pulled forward:

- The **font list was clipped** a line and a half in — it was `position: absolute` inside the panel's own
  `overflow: hidden`. Now `<Teleport to="body">` with hand-placed viewport coordinates that flip above
  the field near the bottom of the window and follow it while a modal is dragged (`place()` runs
  synchronously before the list is shown, or it paints once at 0,0). Each option is written in its own
  face, showing the place's actual name where there is one, with the family name beside it in the UI font
  because a display face at 11px is unreadable.
- **The label got its own section.** Where a name sits has nothing to do with what shape the pin is, and
  it was buried inside "Marker". Pulled forward out of batch 2 so the outline control and the font sample
  landed in their final place rather than being built twice. Two sibling `<details>`, each reporting and
  undoing only its own changes — every label field is named `label*`, so `isLabel()` is the whole of the
  split and no list of which field belongs where exists to fall out of date.
- **A text outline**, one `labelOutline` field on the marker style: `Konva.Text` already does
  `stroke` + `fillAfterStrokeEnabled`, so white letters in a black line read on any map without a plate
  covering the drawing. The thickness follows the text size (`size / 7`) rather than being a second field.
- **Every modal drags by its header** (`BaseModal`), so a writer can see the pin they are styling.
  `clamp` keeps the header reachable — a panel dragged off-screen cannot be dragged back — and
  `useModal`'s backdrop test already required the mousedown to land on the backdrop itself, so a drag
  that ends outside cannot close the thing. The ~8 lines of pointer capture are duplicated from
  `MapInfoPanel` rather than extracted: two callers is not a composable.
- **The footprint box is dimmed**, not just dashed: on a busy map a dashed outline lands on dashed
  coastline and disappears.
- **The measuring line is white inside a dark edge** and the distance sits on a `Konva.Label` plate —
  the amber line and bare text were invisible on half the maps anyone would draw. Two lines and two
  crosses per axis, dark under light, all `strokeScaleEnabled: false`.
- **The second point has a rubber band**, dashed until it is placed, and **Shift locks it** to the axis
  it has travelled further along — `lockAxis` in `mapScale.ts` (4 cases, including the 45° tie, which
  would otherwise flicker between the two).
- **A way out of a nested map**: a *Back out to…* chip top-left whenever there is a map above this one.
  `MapInfoPanel`'s default position moved down 32px, since that corner is now taken; saved positions
  are left alone.
- **The scale row draws the bar it is talking about.** "The bar reads 10 miles" means nothing to someone
  who has not noticed there is a bar, so `EditMapModal` renders the chip above the number.
- **Nothing draggable has selectable text** — the compass, the info card's header, the modal header, the
  exit chip and the scale bar. `WindowTitleBar` already had it.

Full frontend suite green (937 Vitest across 57 files); `type-check` clean. Batch 2 is the interaction
round — on-canvas label design, footprint and marker editing behind explicit buttons, compass handles
with `compass_x/y/size` on `maps`, a real right-click menu with image export copied from the relations
screen. Batch 3 is the flight: image prewarming for the fade, and the ascent that snaps.

**Cleanup, batch 2 of 3 (2026-09-27).** The interaction round: #3, #6, #8 and #10, plus four things the
user added while it was being built.

- **Nothing on the map moves unless its own mode is running.** One `mode` ref — `place`, `footprint`,
  `label`, `compass` — set by a button in the editor that saves the draft first, closes the modal, and is
  handed back on *Finish*. Dragging a village into the sea by panning, or resizing a country's footprint
  by brushing past its corner, are both gone; `draggable` is written into the node from the mode, so there
  is no second place where it could stay true.
- **A label is designed on a line, not in a box.** The line's length *is* the text size — one division,
  since text width is linear in font size (`fitFontSize`, measured once off a 100px probe) — and its tilt
  is `labelAngle`, which already existed. So the hand-placed label is three fields (`labelDx`, `labelDy`,
  `labelW`), not five, and the two numbers a writer could never picture are now the thing they are looking
  at: drag the name to move it, drag either end to size it, Shift for a straight line (`lockAxis`, reused
  from measuring). `labelLineFrom` flips a right-to-left drag rather than standing the name on its head,
  and clamps a line dragged shut to 12px. `labelW > 0` is the whole of the "designed" flag, which keeps
  `diffMarker`'s `!==` honest; the panel then hides Angle and Text size — they would be lying — and offers
  *Hang it off the marker again*, which puts all three back to what the map says.
- **The text outline has a thickness** (`labelOutlineWidth`), which revises batch 1's decision to derive
  it: 0 still follows the text size, which is the default, and anything else is pixels.
- **A footprint is only drawn while it is being set.** It is a setting, not scenery — a map of forty doors
  was a quilt of dashed rectangles.
- **The compass belongs to the map, in the database.** Migration 25 adds `compass_x`, `compass_y`,
  `compass_size` to `maps`, beside the `north_offset` that was already per-map. Position is a fraction of
  the free space rather than pixels, so it survives a different window size; the defaults (1, 0, 38)
  reproduce exactly the rose that used to be nailed to the top-right corner. The two grips and the turn
  gesture exist only in compass mode.
- **A right-click menu the map actually needs**: measure from here / to here, a new place at this point,
  and on a pin — enter, edit, move, set label, set footprint, delete. Copy and save a picture are lifted
  from the relations screen (`stageBlob` / `ClipboardItem` guard / `createObjectURL`), and MapApp finally
  has the error and notice line it needed for them to be able to fail out loud.
- **A selected place is shown on the map**: a flare that grows out of the pin and fades, then a steady
  white ring that travels with it. Both live inside the pin's own group, so `scalePins` holds them at a
  fixed size for free.
- **Both map editors ask before discarding.** Same snapshot guard as `EditItem` and
  `TimelineSettingsModal` — Cancel, the X, Esc and the backdrop all route through `requestClose`.

`markerStyle.test.ts` carries the new arithmetic (19 cases): the parser's new fields and their bounds,
the designed flag, the fit at both ends of its clamp, the dragged line read as middle/length/tilt, the
flip, and the 12px floor. Full suites green — 945 Vitest across 57 files, 489 .NET; `type-check` clean.

**Cleanup, batch 3 of 3 (2026-09-27).** The flight round: #14 (going in was laggy), #15 (coming out
barely happened), and one the user added — an inn three maps down arrived as a cut.

- **A zoom is a ratio, not a number.** Both faults were the same fault: `Konva.Tween` on `scaleX/scaleY`
  is linear in the scale *number*, so 1×→16× is still near 1× for the first third and then lunges, and
  16×→1× is most of the way out in its first instant and then crawls — which is why going in read as a
  stall and coming out read as not happening. `betweenViews(from, to, t, w, h)` in `mapFootprint.ts`
  interpolates the scale geometrically (`from * (to/from)^t`, so halfway is the square root) and walks
  the point in the middle of the screen straight across the map, so a flight that pans as well as zooms
  does both at once. `fly` drives it with a `Konva.Animation` instead of a tween, reusing
  `Konva.Easings.EaseInOut` as a plain t→t mapping. Accepted ceiling: the focal point pans linearly,
  which is honest for hop-per-level flights; Van Wijk's smooth zoom-and-pan is the upgrade if one
  flight ever crosses a world sideways.
- **Nothing in a flight waits for a picture.** Three stalls stacked on the linear tween. `img.decode()`
  replaces `onload`, because a *loaded* WebP is still decoded on the first frame that draws it — the
  frame a flight begins on. `ensureViews` short-circuits on a map whose `OverviewPath` it already holds,
  since `GetMaps` carries the paths of every map whose capped copies are on disk, so the `EnsureMapViews`
  round trip happens once per big picture instead of at every level of a descent. And `warmAll` decodes
  ahead: the doors on the map being looked at, and a journey's whole route while its first leg is in the
  air. The picture cache keys on the *promise*, so a warm and the load that follows it are one fetch.
  Ceiling: the last eight pictures, oldest out first — an LRU is not worth the bookkeeping until someone
  has more maps open at once than that.
- **The ascent cannot snap, structurally.** Its from-view is now a callback `show` hands `(baseW, baseH)`,
  so the parent is never drawn at its fit view at all — rather than drawn and then corrected within a
  microtask, which is a frame that exists and can be seen.
- **Clicking a row flies** (user, 2026-09-27), which reverses the decision above. Browsing a list is
  still a look, but an inn three maps down told the reader nothing about where in the world it was when
  it arrived as a cut. `goTo` routes through `travelTo`, so the sidebar, the crumbs and *enter* are all
  the same journey. Per-leg time is `DESCENT_SECONDS / √hops` with a 0.35s floor rather than divided by
  the count — three levels split evenly was three flights too quick to read as flights.
- **A broken picture says so.** Every way onto a map is `void`ed or a template click, so a rejected image
  load was a silent unhandled rejection and an empty canvas. One guard in `show` — which a click, a
  flight, a reload and the host's *ShowMap* all route through — plus `descend`/`ascend` wrapping
  `flyInto`/`flyOut`, both to the existing `failed()`. `decode()` made this louder rather than
  introducing it: it throws where `onload` merely never fired. And `pickImage` clears
  `OverviewPath`/`DetailPath` when the picture changes, or `ensureViews`' new short-circuit would
  redraw the picture that was just replaced.

`betweenViews` is covered by four cases in `mapFootprint.test.ts` (15 there now): it lands on exactly
both views, halfway is 4× of a 1→16 flight and not 8.5, the screen centre walks straight, and a
same-scale flight is a plain linear pan. Full suites green — 949 Vitest across 57 files, 489 .NET;
`type-check` and eslint clean.

**Two found by using it again (2026-09-28).**

- **A journey that ends at a place ends *over* it.** Reported: coming out of the inn to look at the city,
  the map above "zooms completely out, and then zooms back again onto the city". `flyOut` always landed on
  `fitTransform()` and `goTo` then ran `centreOn` as a separate 0.4s tween, so the view swung out to the
  whole region and was immediately dragged back in on top of the city it had just left — two moves for one
  request. `travelTo(mapId, endOn?)` now hands the last leg out a landing view, asked for *after* that map
  is on screen because that is the only moment the place is on it, and `flyOut` flies there instead of to
  fit. `centreOn` keeps one definition of how close "looking at a place" is (`placeView` + `closeScale`,
  four times into the whole map, capped at 2×) and returns early when the stage is already there, so the
  call `goTo` still makes after a landing is free rather than a 0.4s hold. Descents are deliberately left
  alone: their landing frame *has* to be the child's fit view or the seam between the two maps becomes
  visible, and zooming in and then in again is not the jarring direction.
- **Shift-drag a box to zoom to it** (user, 2026-09-28). A dashed rectangle in map coordinates with
  `strokeScaleEnabled: false`, so it sits on the ground it was drawn on and stays a one-pixel line at any
  zoom. `fitRectScale` + `centredOn` in `mapFootprint.ts` are the arithmetic — fits rather than fills, so
  nothing deliberately boxed in is cropped back out, and the scale is clamped to the wheel's own 0.02–12
  before the position is worked out from it, or the clamp would shift the box off centre. It lands through
  `fly`, so the box zoom is geometric and interruptible like every other flight. Inert while a mode or a
  measurement is running, where Shift already means "keep this line straight"; the mouseup is bound to the
  window so a drag finishing past the edge of the canvas still counts. Four more cases in
  `mapFootprint.test.ts` (19): the box's middle lands on the middle of the screen with both edges still on
  it, the tighter axis wins, a clamped scale stays centred, and the new arithmetic agrees with the
  flight's about where the middle is.

  The stage pans on a left drag, so the band has to take that drag away from it, and **the first attempt
  did it by turning `stage.draggable` off on mousedown and back on afterwards — which worked exactly
  once.** Switching it back on makes Konva run `_listenDrag()`, re-registering its own drag listener
  *behind* ours, so every later shift-drag panned the map and drew nothing. Vetoed at `dragstart` instead
  (`if (band) stage.stopDrag()`), which Konva fires before it moves anything and re-checks `isDragging()`
  after, so cancelling there moves the map not at all — and there is no state left to restore.

**The time scrubber (2026-09-28).** *Time* in the top bar turns the map into one year: whole years, like
the relations scrubber, because a year is the unit a writer scrubs in. A bottom-centre strip carries
play/pause, the year, a range slider and a years-per-second speed, and it has a `raised` variant so it
never fights the pick strip that shares that corner. Places with something running that year keep their
colour and wear an amber ring; everything else drops to 0.28 opacity, and the right of the strip counts
how much of that year is on *this* map.

One new bridge action, `GetMapEvents(timelineId)`, serves this **and** the movement phase, because the
paths need exactly the same rows plus the present cast — two queries in `MapRepo`: the located items,
then their `mentioned_only = 0` appearances folded onto them. Loaded once when the window opens, since a
scrubber cannot round-trip per frame. The year arithmetic is `utils/mapTime.ts` (`eventYears`,
`happeningAt`, `yearSpan`, `eventsAt`, `litLocations`), pure and covered by 13 cases including year-0
timelines, negative years, and a span whose latest *end* is not its latest start. `paintTime()` only sets
group opacity and adds or destroys `.lit-ring` nodes, so a year change never rebuilds a pin, and
`redrawPins` calls it so a rebuild restores the year's state.

Two corrections fell out of it: `GetLocationItems` ignored `ExcludeHiddenCharacterItems`, so a hidden
character's birth showed in the pin panel — the fragment is now `internal` and shared with `MapRepo`.
Ceiling, named in `mapTime.ts`: nothing knows when a place was **founded or abandoned**, because
`locations` has no columns for it. The user asked for those explicitly as a later item (2026-09-28), and
that function is where "the city is not there yet" belongs.

**Character movement (2026-09-28).** With the year on, everyone with a placed appearance is a named dot
that walks the map. Whereabouts are derived exactly as the 2026-09-26 decision says — present at an
event, the event has a place — and `GetMapEvents` already carries the present-only cast, so this phase
added no bridge action and no query.

The arithmetic is the rest of `utils/mapTime.ts`: `castOf` (everyone once, alphabetical, keeping a colour
given on one event when another omits it), `stopsFor` (one character's places, earliest first, same place
twice left as two stops), `legAt` (standing at a stop, or `t` of the way to the next — travel fills the
gap between one event's *end* and the next's *start*, which is all the story says about the road) and
`pathSoFar`. `legAt` prefers the latest stop that has started, so a character who arrives somewhere while
an age runs on around them is at the place they arrived at rather than in the age. Before their first
placed event and after their last they are `null` and simply not drawn, instead of frozen where they died.

Where a place shows on the map being looked at is `mapTree.ts`'s `pinStandingFor`: the place itself when
it is pinned here, otherwise the door pin that leads down to it, so someone in an inn shows on the city
and on the world map at the kingdom. One tree walk with the usual `seen` set. **Ceiling, named there:** a
place three maps down draws *at the door pin*, not at its own spot inside that pin's footprint — the
footprint is a few percent of the map across, so the error is smaller than the dot. Projecting through
the footprint chain is the upgrade if a journey ever needs to read as crossing a city it never entered.
The second ceiling, in `paintCast`: a leg with either end on another branch of the tree is not drawn at
all, because walking to the edge of the picture needs a point outside it to walk to.

Rendering follows the scrubber's rule — build once, paint per year. `drawCast()` rebuilds only when *who*
is drawn changes (the map, the cast, the follow list, the style); `paintCast()` moves heads and sets trail
points. The head group is inverse-scaled by `scalePins`, which is also what makes the crowd fan work:
Konva applies `offset` inside the group's own scale, so the ring offsets are already screen pixels and
never re-space on zoom. The head tweens only while playing, at `min(0.35, 0.9 / speed)` — always shorter
than the interval, so tweens never overlap — and a dragged scrubber is the reader's hand and follows it
exactly.

*Who to follow* starts with every box ticked, so the first click is an **un**tick that leaves everyone
else in; unticking the last name lands back on everyone, which says the same thing. The style is a
per-timeline pref, `map_movement_style` (`glide` | `trail`), beside *Map Descent Fade* in the Animation
grid. 19 new cases across `mapTime.test.ts` and `mapTree.test.ts`.

**The trail has a length, and the view can chase the cast (2026-09-28).** Two things the user asked for
after watching it run.

- **Trail Length (%)**, a second per-timeline pref (`map_trail_length`, default 15) that appears under
  *Map Movement* only when the style is the dashed trail. **A percentage of the whole story, not a count
  of years** — that was the user's own framing and it is the whole point: a tale told over three days and
  one told over three millennia both get a tail about a sixth of themselves long, where a fixed number of
  years would be the entirety of the first and invisible on the second. 0 leaves a walker no trail at all,
  100 draws every step they ever took. `pathSoFar` is gone, replaced by `trailFade(stops, year, back)`,
  which returns each reached stop with how solid it should be drawn — full where they are standing,
  nothing `back` years behind. A stop still running is at full strength, because the fade is measured
  from the last moment they were *there*, not from when they arrived.
  - The line became a `Konva.Group` of one dashed segment per leg, each at its own opacity, and
    `paintTrail` reuses the lines already in the group rather than rebuilding per frame — same
    build-once-paint-per-year rule as everything else on this screen. **Ceiling, named there:** the fade
    steps down per leg instead of running smoothly along one. A stroke gradient per segment is the
    upgrade and it needs the character's colour parsed into rgba, which nothing here does yet.
  - A floor of one year on the computed length, or a story told inside a single year would have a trail
    of zero and the setting would look broken on exactly the timelines that want the shortest tail.
- **Follow the cast**, a crosshair toggle on the time strip, off by default because it takes the map out
  of the reader's hands. On, the view stands on the deepest map that still holds everyone being followed:
  in through a door the moment they all go through it, back out the moment they part. That is
  `mapTree.commonMap` — the longest shared prefix of the `pathToMap` of each — and it returns null for two
  maps under different roots, which is a view that does not exist, so the caller stays put. Both ends of a
  journey count, so someone crossing from one kingdom to another pulls the view out to the map that holds
  both rather than walking off the edge of this one. A `chasing` flag keeps the year ticking on from
  stacking a second flight on the one in the air.

**View rotation (2026-09-28).** The map can be turned: two curved arrows and a straighten button under
the zoom pad, ±15° a press, plus dragging the compass rose for any angle and double-clicking it to square
up. It is **one angle per window and it is never saved** — `viewRot`, a ref synced off `stage.rotation()`
— because it is how the reader is holding the map and not a fact about the map. The fact about the map is
`NorthOffset`, which the rose still sets, but only inside *Place the compass*; outside it the rose turns
the view instead, which also fixes the old hazard of a compass rewriting a world's north when brushed.
Keeping the angle across a descent is what makes a flight into a child map seamless while turned.

All of it reduces to one primitive in `mapFootprint.ts`: **`anchoredAt(x, y, at, scale, rot)`** — "put
this point of the map under this point of the screen". That is Konva's own
`translate(pos) · rotate · scale` read backwards, so `centredOn`, `throughFootprint`, `betweenViews` and
`descentTransform` are all one call to it and came out *shorter* than before while gaining rotation.
`turnedBy` is the only trigonometry; `turnedExtent` is why *Fit* no longer crops a turned map's corners.

Three things fell out for free and are worth knowing before the grid goes in:

- **Hit testing needed no changes at all.** `getRelativePointerPosition()` goes through the inverse
  absolute transform, so pin drags, the footprint handle, the ruler and the context menu were already
  correct at an angle.
- **`scalePins` was already the one place the view publishes itself**, so counter-rotating there
  (`n.rotation(-stage.rotation())` beside the existing inverse scale) keeps every label, grip and cast
  mark upright — and keeps the label designer honest, because a drag inside an upright group is still
  screen pixels. No edit mode was touched.
- **The shift-drag band** is drawn at `rotation: -viewRot`, so the reader's box stays square to the
  screen. Only its size follows the pointer, in that frame, and negative sizes are left alone because
  canvas draws them the same either way — which saves normalising a corner that is turned with the map.

11 new cases in `mapFootprint.test.ts`, the load-bearing one being that zooming about a point keeps that
point fixed at a non-zero angle. Full suite 993 Vitest green; type-check and lint clean.

**The dial replaced the hunt for the rose** (2026-09-28, user's ask). Any angle was already reachable by
dragging the compass rose, which nothing on screen said — so the nav pad now carries a **dial**: a ring
with a grip on it, the angle in the middle, drag it anywhere. `aimedAt(box, ev)` is the rose's own
pointer-to-angle reading, lifted out and shared by both. Near north it snaps to exactly 0 (`DIAL_SNAP`,
5°), because square is the one angle a reader means precisely and no pointer lands on 0.0°. The ±15°
buttons stay under it — they are the keyboard's only way to turn the map, and a reader who wants to count
steps still can. No test: the snap is `deg < 5 || deg > 355 ? 0 : deg` and the trigonometry is the rose's,
already on screen daily; it was checked by driving a real drag to 135° and back to 3° off north.

**The Place section, and reading places out of prose (2026-09-28, user's ask).** The `<select>` in
*Details* is gone; `EditItem` has a **Place** section above Characters with a modal picker (the same
`.picker-*` shell as characters and stories, rows from `flattenMapTree`/`filterMapTree`, map rows as
headings), the `trailToPlace` breadcrumb, a crop of the map with the pin on it, and *Show on map*.

The crop is **CSS, not Konva**: the box is given the map's own aspect, so `background-size: 400% auto`
is exactly 4× the box on both axes, and `background-position: X*100% Y*100%` puts the image's pin under
a dot at `left: X*100%; top: Y*100%`. Percentage positioning makes those coincide by definition — no
clamping maths, and no gutter at any corner. `ponytail:` the still overview image, not a live canvas.

*Show on map* needed `locationId` threaded through the five places a window-opening action lives:
`api.ts` → `browserHost.ts` query → `MessageRouter.HandleOpenMapWindow` (query string when new,
`ShowMap` broadcast with `LocationId` when already open) → `f_Map.LocationId` → `MapApp`'s URL param and
`onBridgeMessage`. Both ends land on the existing `goTo(mapId, locId)`, so the journey is the flight
that was already there.

**`placeMatcher.ts` is the part worth reading.** A character's name is a proper noun; *Market*, *Gate*,
*the docks* are words. So a name match is a **candidate** that has to score ≥ 2 on: a locational
preposition within three words before (`LOCATIONAL`, a lookup not a grammar), capitalised but not
sentence-initial, a multi-word name, a name unique in the timeline, and — worth 2 on its own — **an
ancestor's name in the same sentence**.

That last one is the whole design. "the Helim market", "the market in Helim" and "the market on the
outskirts of Helim" are not three phrase patterns, they are one shape: *the place's name plus an
ancestor's name nearby*. The map tree does the disambiguating grammar would otherwise have to, which is
why there is no pattern list and why `trailToPlace` returns the ancestors as names. When two matches sit
on one chain the deeper wins — "Helim" scored, but it was the qualifier, and the market is the answer.

`findEntities` is deliberately not reused: it keeps **one entity per name**, which is right for
characters and wrong here, where two towns owning a Market is the ordinary case and the thing the score
exists to settle. `namedPlaces()` maps name → *every* id and scores each. Suggestions are chips only —
`LocationId` is one column, so a wrong guess would overwrite the writer rather than pile up beside them
like a detected character. `HighlightedTextarea` grew an `extraMatches` prop for the same reason: only
scored hits light up, and an extra that overlaps a character's words gives way to it.

**A place is not painted like a character** (user's ask): no wash and no ring, just the underline and a
dot beside it. The dot is `.is-place::before`, absolutely positioned against a `position: relative`
inline span — anything in flow would shift the glyphs off the textarea above. It sits *on the underline*
(`left: -8px; bottom: -2px`, 6px with a 2px field-coloured ring) rather than between the words: the
inter-word space is only about 4px and the mirror cannot take any of it, so a dot big enough to read
would always be touching the letter before it — the user's second note was that it "needs padding to not
overflow onto text". Dropped to the baseline it has the line's own leading to breathe in. `tint()` now
takes the kind and `hslOf()` is the shared colour maths.

`findPlaces` returns **every** scored mention of a place it has decided on, not the best one per place.
Best-per-place still decides *whether* a place is meant (and orders the chips, which dedupe by id), but
collapsing there meant a place named twice was underlined once.

**Qualifiers add up, and one word is one place** (user's report, same day). Two things were wrong. The
ancestor bonus was binary — *any* ancestor named, +2 — so three inns in three cities of one country all
scored the same on "the inn in the Country", and every one of them painted its own span over the same
word: `runs` walked them in start order, emitted the word once per match and pushed the rest of the
mirror out of line with the textarea. Now each ancestor named in the sentence counts (`steps * 2`), so
"the inn, in Country's City" has two confirmed steps and beats one, in either word order and for any
number of qualifiers; ties are then broken by **how close** the nearest qualifier stands to the name,
which is what tells "from Triboar to the market in Waterdeep" whose market it is. What survives is one
candidate where the sentence singles one out, and all of them where it genuinely does not — the user's
ambiguity rule, three distinct chips with full paths. `HighlightedTextarea.runs` skips a match that
starts inside one already taken, so a tie is painted once whatever the caller sends.

**How close "show me this place" goes** (user's ask). The arrival was `min(2, fitScale * 4)` — a quarter
of the world with a pin in the middle of it, not a look at the place. The multiplier is now ten, but a
multiplier alone is wrong: it is a ratio and sharpness is not. Ten times the fit of Waterdeep (4016 ×
8386) is 0.95 and reads cleanly; ten times the fit of Waterdeep - North (2406 × 992) is 4.5× and is a
blur with a pin in it. `closeScaleFor(fit, longEdge)` in `mapFootprint.ts` therefore caps the stretch at
**twice the sharpest copy's own pixels** — `MapViews.DetailCap`, repeated frontend-side because the
bridge sends paths and not sizes — and floors the whole thing at `fit`, since a picture smaller than the
window is already magnified just to fill it. Four cases in `mapFootprint.test.ts`, one per size of map,
built from the real dimensions in the Ariad database.

`centreOn` had its own copy of the old expression, and the copy contradicted its own comment: the outer
`min(2, …)` capped the *reader's current* scale too, so asking where something was from 5× pulled them
back out to 2×. It calls `closeScale()` now and caps nothing but the distance it travels.

13 cases in `placeMatcher.test.ts` including all three of the user's sentence shapes. Full suite green;
type-check and lint clean. Driven against the real Ariad database as well: *Faerun › Waterdeep 2 ›
Waterdeep - North › Troll Gate* came back as the only chip for "She was born at the Troll Gate in
Waterdeep - North", on a timeline that has two places called Market; a three-line worst case rendered at
3× confirmed the dot clears a descender before it and stays whole at the very start of a line.

**The lettered grid (2026-09-28).** Columns A, B, C… across, rows 1, 2, 3… down, so a place has a name a
reader can be sent to: the selected place's panel shows its square beside it, which is the whole point of
ruling one on. A `PhGridFour` toggle under the zoom pad shows and hides it; **whether it is shown is not
stored**, for the same reason the angle is not — it is a reader looking, not a fact about the map.

Migration 26 adds **`maps.grid_cols`**, one number, and the rows follow from the picture's height, exactly
as `locations.footprint_w` stores one width. Two numbers would be a grid of rectangles, and a cited square
has to measure the same distance everywhere. `0` means the writer has not said, so the screen draws
`DEFAULT_GRID_COLS` (12) without that default becoming indistinguishable from a choice; stored values are
clamped 2..200 in `MapRepo.SaveMap` as well as in the modal, since the repo is what the bridge reaches.

`utils/mapGrid.ts` is the testable part — `columnName` (spreadsheet letters, so Z is followed by AA),
`gridOf` (squares square, rows rounded *up* so the map is covered) and `squareOf` (a pin's 0..1 fractions
to `'D7'`, with a point on or past the edge named by the edge square rather than by nothing). 11 cases.

Two decisions worth keeping:

- **The whole grid is one `Konva.Shape` with a `sceneFunc`**, not a few hundred lines and labels. Not for
  the node count itself but for what it would cost per frame: nodes would each need inverse-scaling and
  counter-rotating in `scalePins` on every wheel tick, and a flight would drag four hundred of them through
  sixty frames. Drawn by hand they are arithmetic on a path the canvas already walks — and it buys the
  thing printed margins cannot, the label **repeated in every visible square**, so a reader zoomed into one
  square is told which it is instead of counting columns back to an off-screen edge. Only the squares in
  view are lettered (the four stage corners inverse-transformed), and below 34 screen pixels a square is
  left bare rather than smeared over.
- **Turning the map moves the writing, not the corner.** The name sits just inside each square's own
  top-left corner on the paper, which on a turned map is not the top-left a reader sees — so the text is
  laid out *towards* the square (`turnedBy(1, 1, deg)` picks the `textAlign`/`textBaseline`) and
  counter-rotated upright, the same bargain the pins strike. A first attempt walked the anchor round to
  whichever corner came out topmost; that ties at every right angle and lands the name in the neighbouring
  square, so it went in the bin.

ponytail: squares across rather than "each square is N leagues", which would move every citation the day
someone recalibrates the scale bar. Derive it from `ScaleFraction` if a writer asks for leagues per square.

Full suites green: 493 .NET, 1004 Vitest; type-check and both linters clean.

Build order was: static display → scrubber → movement → rotation → grid. All five are in.

**Finding one name in a hundred and fifty, and a flight that stops being dizzying (2026-09-28).** The
first real use of the movement scrubber turned up three things at once, all of them about scale.

- **The follow list was a wall.** A hundred and fifty ticked boxes is searched by eye and nothing else.
  It gained a search box, *All* / *None*, and a picker that cuts it into sections: **by who is moving**
  (on the road / standing somewhere / not in the story now, recomputed as the clock runs), **by
  family**, and **by faction**. Each section folds and has its own tri-state tick box. The grouping
  itself is `utils/castGroups.ts` — `kinGroups` walks the relation web and unions everyone joined by a
  **family**-category relation, however many steps apart, so a brother's wife's mother lands in the same
  house; only the family kinds join, because one rivalry between two houses would otherwise fold the
  whole cast into a single group one hop at a time. `kinNames` names a house for the surname most of its
  members share, so a spouse who kept their own does not rename it. `GetTimelineRelations` is fetched
  lazily, the first time family or faction is asked for — most map opens never want it.
- **`following` became `Set | null`.** The old "an empty set means everyone" sentinel made *nobody* an
  unrepresentable state, so an All/None pair was impossible to write. Null is everyone now, and an empty
  set is nobody.
- **The map opened from a character's timeline shows their circle.** `characterId` rides `OpenMapWindow`
  through both hosts (query string on a new window, the `ShowMap` broadcast on an open one) and
  `castAround` cuts the cast to the people that character was actually somewhere with. Time mode turns
  itself on, since the question being asked is where they went. A dismissible chip in the sidebar says
  whose circle it is, and clearing it gives the whole timeline back.
- **A nine-level flight said "still further" eight times.** `travelTo` flew every hop, so a trip from an
  inn out to the world map dissolved through every level in between. `flightRoute` in `mapTree.ts` picks
  which hops are flown: **ends only** (the new default) flies out of the map the reader is standing on
  and into the one they land on and jumps the middle in one silent step, **every level** is the old
  behaviour, **arrive** does no flying at all. The two flights worth watching are the one that says
  where they left and the one that says where they arrived. A journey of two hops or fewer has no middle
  to leave out, so *ends* is *full* there, and the leg duration now divides by the count of *flown* hops
  rather than all of them. The setting lives in Timeline Settings → Animation as **Map Flight**, and
  both it and the existing dissolve toggle also sit in the map's own nav pad — a reader works out that
  nine dissolves are too many while watching the ninth, not while setting the map up.

Full suites green: 493 .NET, 1063 Vitest; type-check clean, lint unchanged (14 pre-existing).

**The scrubber learned to tell the time (2026-09-28).** The year was the wrong unit. A person can be in
a hundred places in one year, and a scrubber that only knows the year stacks all hundred on one spot and
calls it standing still. `mapTime.ts` moved off integer years onto the rows' own fractional absolutes —
already on `MapEvent` as `AbsoluteStart`/`AbsoluteEnd` straight out of `items`, so no schema or backend
change. Frontend only; 44 tests in `mapTime.test.ts`.

- **`eventSpan` is the one place an event's stretch of time is read**, and it has to consult both
  columns. A point event stores a zero in `EndYear` *and* `AbsoluteEnd` — absent, not year zero. Testing
  the absolute alone reads a battle in 500 BC as a thousand-year age ending at the reckoning; testing
  `EndYear` alone reads a range that opens and closes inside year 0 as an instant. So `hasEnd =
  ev.EndYear !== 0 || ev.AbsoluteEnd !== 0`, and only then is the absolute what measures it. The second
  half of that was a live bug before this work; both cases have a test.
- **Every "what is happening" function takes a window, `(from, to = from)`.** An instant is a window of
  no width, so the scrubber sitting on a date and a range painting everything between two dates ask the
  same question — `happeningAt`, `eventsAt`, `litLocations` needed no branch for the range at all.
- **`moments` + `stepTo` are what ⏮/⏭ walk**: every instant where something starts or stops, deduped
  with an epsilon that scales with the year (an absolute carries the float error of a number its own
  size). `stepTo` returning null at the end of the list is also what stops the play loop — no separate
  bounds check. *ponytail:* `beats` is every moment in the timeline, not only those on this map or
  belonging to the followed cast; "the next thing that happens" is the honest reading of the button, and
  narrowing it would skip the map the reader is about to be flown to.
- **Play walks moments, not years.** A 3000-year story at 2 years a second is 25 minutes of mostly empty
  scrubbing; a fortnight-long story is over before it starts. The speed select is moments a second now.
- **The date range is one extra computed.** `window0` is the near end (`now` when the range is shut),
  and the two-handle strip turns the near handle down in colour because the far one is still where the
  story is. Inside a range `trailBack` becomes the window itself and `trailFade`'s new `fade` flag goes
  off — a window someone dragged open on purpose is drawn evenly, not with its far half faded to
  invisible. Two sliders had to line up to read as one window, which is `display: grid` on the strip plus
  `display: contents` on each row, so both tracks share columns without hardcoding the button widths.
- **A character whose story ends inside the window still gets their road drawn.** The trail used to be
  cleared whenever `legAt` found nobody, which emptied a dragged-open window of exactly the people it was
  dragged open to find.
- **Dates, not numbers.** `GetTimelineCalendar` → `parseCalendarConfig` → `buildFormatRegistry` gives the
  timeline's own calendar. A position exactly on a year boundary still prints the bare year, so a story
  written in whole years reads as it always did. The calendar load is wrapped: a failure is logged and
  shown and leaves `DEFAULT_CALENDAR_CONFIG` standing, because a worse label beats a map that will not
  open. `oneDay` is the scrubber's step, and it also replaced the one-*year* floor on the trail length,
  which would have swallowed any story told inside a year.

Full suites green: 493 .NET, 1076 Vitest; type-check clean, lint unchanged (14 pre-existing).

**Making the movement worth watching (2026-09-28).** The user's own words for the dashed trail were
"flimsy" — a bunch of straight dashed lines between pins does not say a journey happened, and ten of
them converging says nothing about the gathering at the end. Geometry went in `utils/mapPaths.ts` with
22 tests; the Konva side stayed in `MapApp`.

- **Map Movement grew from two values to four.** `glide` and `trail` are untouched, so no existing
  timeline changes under its writer. `flow` is the whole journey as a bowed ribbon that thins and fades
  behind, with a ring at each place they stayed — "where has this person been". `comet` is the same
  ribbon with the fade raised to the third power, so only the last stretch is bright — "where is
  everyone going right now". The two are one draw path and one `TRAIL_LOOK` row each: dash, width,
  taper, falloff, bow, rings. A style that is really another style's parameters does not get its own
  function.
- **`arc` bows a leg off the straight line** by a share of its own length, so a road across the world
  bends as much as it is long and a hop across a city stays a hop. `leanOf` hashes the character's id
  for a stable side and size — hashed rather than taken from their position in the list, or unticking
  one person would flip every path on the map at once. A lean of zero short-circuits to the two ends,
  which is how `trail` keeps its ruler-straight look through the same function.
- **`dwellRadius` sizes a ring by the root of how long they stayed**, against the trail's reach, so it
  is the ring's *area* that tracks the time and a short stay is still a ring rather than a dot. Point
  events have no length and get nothing, which is also what keeps the node count down — the ring pool
  only ever holds as many as the character has *period* events in reach.
- **`fanRadius` fixes the crowd, and is the gathering answer.** The fan was a fixed 13px ring whatever
  the count, so ten people regrouping were ten labels in a heap — the exact moment the map exists to
  show. The ring now grows to give everyone `FAN_GAP` of arc to themselves, and three or more in one
  place also get a dashed amber ring round the lot with the count in it, in the same amber as a pin
  with something going on, because it is the same thing being said.
- **`movers` gained three storeys.** A comet's tail is seven pixels wide where the dashed line was two,
  so "whoever was drawn last wins" stopped being good enough: roads and dwell rings under, gathering
  marks over them, names on top. Dwell rings and gathering marks are `.cast-mark` groups, so `scalePins`
  already holds them at a fixed size on screen and turns them upright — and `paintCast` calls
  `scalePins` itself on any pass that pooled a new node, which would otherwise sit at map scale until
  the next time the view moved.

The default is still **Glide**. Changing it would redraw every existing timeline's map without being
asked; the user can say otherwise.

Full suites green: 493 .NET, 1098 Vitest; type-check clean, lint unchanged (14 pre-existing).

**The things that run a long time (2026-09-28).** The user's last question on the map's time model was
how an age would be represented — something that runs for a third of the story is not an event, and an
amber "happening now" ring that never goes off says nothing at all. Chosen with the user over a
territory wash: a quiet pin plus a context strip. A wash would have to claim a border, and the story
never drew one — most ages have no edge on any map.

- **`placeStates` replaced `litLocations`**, returning `'loud'` or `'quiet'` per place rather than a
  bare set. Something long that is merely still running gets a thin cool ring at 60%; something that
  actually happens keeps the amber glow. A place with a war on *and* a council sitting reads as the
  council — the loud one wins, because the long one is the backdrop it is happening against.
- **`ongoing` names what is in force**, earliest first, across the whole timeline and not only the map
  in front of the reader: an age is a fact about the world, not about the patch of it being looked at.
- **Long is a share of the story, not a count of years.** `LONG_SHARE = 0.05`, the same way the trail
  length is a percentage — a fixed number of years would make the whole of a fortnight-long story an
  age and none of a three-millennia one. `isLong` is false at a threshold of zero, so a timeline with
  no span does not go quiet all at once.
- **The strip is a second chip above the clock**, naming three and counting the rest, with all of them
  in its tooltip. Positioning moved off `.time-strip` onto a new `.time-dock` wrapper, so a strip that
  is one row, two rows, with or without the ages above it grows upward off a fixed bottom edge instead
  of shifting the clock about under the reader's hand.

Type-check, build and lint clean (14 pre-existing lint errors, all in test files); 1108 Vitest green.

**Room to look at the map (2026-09-28).** Two complaints from the same use, both about the screen rather
than the model.

- **The controls come off.** A third round button joins the ⓘ and the ruler in the bottom-right row —
  the ruler slides out to `right: 78px` to make room — and takes the nav pad and the drag/zoom hint away
  with it. A drawn map is a picture as well as an instrument, and showing someone the world should not
  mean showing them the dial too. The compass and the scale bar stay: those are how a map is read, and
  they belong on it the way they belong on a printed one. The three buttons themselves stay put too: a
  switch that hides the way back to itself is a trap. Remembered in `localStorage` under `mapChrome`,
  like the ⓘ card's own state.
- **Places stops at half the bar.** With two hundred places the cast list and the selected place were
  off the bottom of the screen and the only route to the people was to scroll past every town. The
  places block is now capped at `max-height: 50%` with its own list scrolling inside it, so whatever is
  under it is always on screen. The cap is hung off `:has(.side-block + .side-block)`, so a sidebar
  showing nothing but places still fills — no second state to keep in sync in script.

**The bottom of the map, and a name that belongs to the ground (2026-09-29).** Six more from the same
use, five of them about the screen and one about the model.

- **The Vue devtools are gone.** `vite-plugin-vue-devtools` out of `vite.config.ts` and out of
  `package.json`. Its floating handle sat over the bottom-centre of every page, which is exactly where
  the map keeps its clock.
- **Everything that speaks along the bottom is one column.** The hint, whichever edit is running, the
  ages in force and the clock were four separate overlays all anchored to the same `bottom: 8px`, and
  the label designer's strip — which says four things and wraps to three lines — landed underneath the
  scrubber. They now share one `.map-dock` flex column that grows upward off the bottom edge, so
  whatever is showing sits above whatever is under it. The old `.raised` hack that shoved the clock up
  48px is gone with it: stacking makes raising unnecessary. The column is `pointer-events: none` with
  `auto` on its children, or a band of empty gap across the map would eat drags that belong to the map.
- **The strips are rounded rectangles.** A `999px` radius on a card that wraps to three lines is a
  lozenge the size of a hand. 12px on the pick strip, 10px on the hint, and the hint's `nowrap` dropped
  so it wraps inside the dock instead of running out under the scale bar.
- **The selected place is a panel of its own, and the one that does not give.** It was third in the
  sidebar's single column and went off the bottom whenever time was on and the cast list was between
  them. It is now `flex: 0 0 auto` — the answer to a click is read whole or it is no answer — and the
  places and cast lists above it squeeze to make room. Its own two unbounded parts scroll inside it
  (`.place-desc` at 7em, `.here-items` at 116px), or one long description would have the bar to itself.
- **A name can be written on the ground.** New `labelScales` on the marker style, set per map in Edit
  map (and per place, since the same panel serves both). Off — the default, and what a pin's tag is —
  the name is the same size on screen at every zoom, like the marker it hangs off. On, it is measured in
  map pixels and grows and shrinks with the ground, which is the only way a name stretched across a
  range of hills still spans those hills three zoom steps in.

  The mechanism is the inverse of the one that holds markers still. `buildMarker` wraps the plate and
  the text in a `.map-label` group, and `scalePins` — the one place that knows the current zoom — sets
  that group to `+zoom`/`+rotation` inside a pin group already at `1/zoom`/`−rotation`. The two net out
  to identity in map space, which scales the name's *offset* from the pin as well as its size, and that
  is what a hand-drawn line across a valley needs. The outline width follows: held to the glass it stays
  the width it was given, written on the ground it grows with the letters, or a name that size is drawn
  in a hairline.

  The designer still works in screen pixels like every other overlay, so the two units meet at its edge:
  `labelUnit` is the zoom when `labelScales` is on and 1 when it is not, multiplied into `labelEnds` on
  the way in and divided out in `saveLabelDesign`. A line being drawn for the first time was measured off
  the text itself and is screen pixels already, so it is not converted — which makes the first drag of a
  ground-written name the moment its scale is decided. The two modes are therefore not interchangeable
  after the fact: turning the setting on for a name that already has a drawn line re-reads its numbers as
  map pixels. Left as is rather than converted on the way through, since the fix is one drag.

**Two flakes fixed in `devCast.test.ts` on the way past** (found by the full run, nothing to do with the
map). Both were `FAMILY_YEARS` being read as a hard bound on where a family's years can reach, which
nothing enforces — its own doc calls it "roughly", and it is the *reservation* width, not a ceiling.

- *keeps one family in one era* asserted a spread under 200 years. Forty people fit in three or four
  generations when the widths come out generous and in a dozen when the dice give 1 every time, and a
  dozen generations really is three hundred years — that is what a family is, not a fault. Now measured
  against the depth the plan actually came out at: a generation apiece at the most, plus the last
  generation's sibling stagger and a spouse's few years either side. Held over 150 rolls.
- *falls back to its own era* allowed ten years below the era's start. But `planPlausibleGroup` founds
  each in-marrying family a generation *above* the person marrying it into the web, and a family that has
  joined can be married into in its turn — so a chain of them walks backwards out of the era about as
  fast as descent walks forwards out of it. Seen as low as 865 against a wall of 890. The margin is now a
  generation's slack either side, matching the slack the upper wall always had.

**And then the dice themselves.** Two `covered(plan) === 10` assertions — "every tenth of the span has
somebody born in it" — came back 9 about once in fifty runs. Unlike the two above they were not wrong,
just statistical: claims about a distribution, rolled fresh every run, missing their own tail every so
often. `seedCast(n)` fixes them — mulberry32 behind a module-level `roll()` that `pick`, `rnd`,
`chance`, `eraFor` and the kinship shuffle all draw from, `null` to hand the dice back. `Math.random` in
the app, always; a generated cast that came out the same every time would be a strange thing to offer a
writer.

Only the four spread tests ask for a seed, with an `afterEach` putting the dice back. The invariant
tests keep rolling free on purpose — a rule that has to hold whatever the dice do wants the dice to keep
moving, and that is exactly what caught the two wrong bounds above. Whole file held over 80 rolls.

That closes the four rounds of map work the user asked for on 2026-09-28. Nothing on the time model is
left designed-but-unbuilt.

**The scrubber, the range and the arrows, reworked (2026-09-29).** Six asks from one message, built in the
order the user picked (B→A→C→E→D→F).

- **B: stepping and play animate.** The clock is what moves, not the heads: `glideTo` runs `now` to its
  target on requestAnimationFrame (eased for a step, linear for a play hop), so trails, rings and counts
  move in step with the people. `step` counts on from `glideGoal`, so two quick presses land on two
  moments. Play is a chain of `hop()` glides of `1000/speed` ms; the interval timer is gone.
- **A: one track.** `TimeTrack.vue` replaces the stacked sliders: one or two handles, event ticks as a
  density strip (`tickDensity`), snapping within 6px (`snapTo`, Alt to skip), the band between two
  handles drags the window, handles are `role=slider` with arrows / PageUp-Down (to the next tick) /
  Home-End. The date is a button that opens a day / month / year editor. Space and ←/→ on the window.
  Stepper and play are hidden while the range is open. Speeds read ¼×…4×.
- **C: travelling together fuses.** A leg's key is the pair of stop events at its ends; legs with one key
  are one road (`bundleLegs`), width `strandWeight(n)`, one strand per colour laid side by side
  (`strandOffsets`/`sideways`, re-laid on zoom since the gap is screen pixels on map-unit lines).
  ponytail: exact event identity, not a time-and-place tolerance — that is what "together" means in a
  story told in events.
- **E: side colours.** Grouped by family or faction, each character is drawn in `categoryColor` of their
  group (the relations window's own hue), in the list and on the map.
- **D: a range is a summary.** `mapSummary.summarise` folds the followed journeys into pins on the current
  map: a lane per direction between two pins, strands of distinct people, trips counted separately
  (the ×N tag), time spent per pin clipped to the window, and meetings (≥ `GATHER_MIN` at one event). The
  `summary` layer draws lanes as bowed lines (both directions bow to their own left, so a two-way road is
  two lanes), chevrons, stay discs and amber meeting rings, all hoverable into a `.map-tip`. The trails
  and swells stand down in range mode. "In this range" in the sidebar says the same in words.
  ponytail: rebuilt from scratch on every change; pool the nodes if dragging a handle ever stutters.
- **F: a character's own menu,** on their head (`movers` listens now; the ground under the heads does
  not) and on their row in the list: character sheet (`OpenCharactersWindow`), follow only / add /
  remove, whole journey (range first to last appearance, only them), next / previous appearance
  (`stepTo` over their stop starts, animated).

A multi-layer interactive map screen: a world map containing regions, each region drillable into a sub-map, locations pinned on each map, locations linked to items/events, time-scrubbing to animate events and character movement across the map over time.

### Decisions (2026-09-26)

**Layers nest to any depth.** World → region → city → floor plan, as deep as the writer goes. A fixed
three-level world/region/sub-region tree buys nothing and boxes in anyone who wants a building.

*Built (2026-09-27) as `locations.child_map_id` rather than the `maps.parent_id` written here:* the
link is the pin, so the child map's position on its parent comes free instead of being stored twice.

**A location hangs off the event, and nothing else.** `items.location_id` becomes a real FK and that
is the whole of it. A character's whereabouts are *derived*: they appear in an event, the event has a
place, so they were there at that event's time. Movement paths are a join — a character's
appearances ordered by time, each one's location a point on the path.

A `character_locations` table with its own dates was proposed and rejected. It would have been a
second, independently-editable record of where people were, free to drift out of step with the events
it was meant to summarise. Deriving keeps one source of truth and stays correct when an event is
edited, for free.

**Mentioned is not the same as present.** A character named in an event but not there gets a flag on
the existing `item_character_appearances` row — one column, no new table. The derivation above skips
those rows.

**Birth and death are ordinary events, and exist whether or not they are drawn.** Today
`planGeneratedItems` only creates them when *Show on timeline* is ticked, and unticking deletes them;
that flag becomes visibility-only. An event is created whenever the character has the matching date,
and is absent only when the character was never born (a timeless god) or has not died. That gives
every birth and death somewhere to hang a location, reachable from the character editor and later
from any event manager, without forcing it onto the canvas.

Consequences, both to be handled in the step that builds locations:

- `buildGeneratedItem` currently rebuilds the whole item on every character save, blanking
  `Description` and `ItemNotes`. Once these items hold a location, it has to **merge** instead:
  enforce the generated fields (title, dates, type, colour), preserve whatever the user set.
  The character owns name, date and colour; the item owns place, description and notes.
- **No backfill** (decided 2026-09-26). Generated items arrived in migration 9, which is marked
  1.1.1 — and the last tag is `v1.1.0`, so that machinery has never been in a released build and
  nobody has characters owning items. Migration 22 changes the rule going forward and stops there.
  On the dev database, re-saving a character with dates generates its items through the normal path.

**The two character location columns are dead.** With birth and death always being real events,
`characters.birth_location_id` and `characters.death_location_id` have nothing left to hold.
Migration 22 drops them. `items.location_id` stays and becomes real.

**The whole feature is in for 1.2.0.** Static maps, the time scrubber and animated character
movement, not a static-only first cut. The backlog's old advice to ship static display first is
superseded — it stands as *build order*, not as a smaller release.

**Konva renders the map.** It follows from the scope: with animated movement in, the renderer has to
be an animation library with a scene graph, and movement paths become `Konva.Tween`. It is also
already a dependency, and `TimelineCanvas` has solved pan, zoom, layer caching and the BL-84 perf
work in this codebase's idiom, so there is one canvas stack to know rather than two.

Ruled out: **OpenLayers** — its edge is projections, WMS/WFS and coordinate transforms, none of which
a hand-drawn world map uses, at ~150 KB gzipped. **Leaflet** — `L.CRS.Simple` + `L.ImageOverlay` is
the documented path for non-geographic maps and gives tuned pan/zoom and a zoom-stable pin space for
~42 KB, which would have won on a static-only scope; against animation it loses to Konva, and it
would have been a second rendering model in the app.

> **Known ceiling: no deep zoom.** Konva draws an uploaded map whole, so an 8000×8000 image costs
> 8000×8000 in memory. Leaflet would not have fixed this either — neither tiles a static image on
> its own. Mitigate on import by downscaling to a sane cap. The upgrade path, if a writer ever needs
> to read street names on a continent map, is pre-tiling the upload (`libvips dzsave` or similar)
> and drawing tiles — backend work, deliberately unscoped.

Licensing is not a constraint — Konva is MIT, compatible with the project's AGPL-3.0, and already
listed in the Licenses tab in `AboutModal`, so nothing new has to be attributed. (Leaflet and
OpenLayers are both BSD-2-Clause and would also have been fine. Avoid Mapbox GL JS — v2+ is under
Mapbox's proprietary terms; MapLibre GL JS is its BSD-3-Clause fork.)

### Open

Nothing on the data model. Build order is settled: static display → scrubber → movement.

> **2026-10-02 — the picture button in the browser build.** `browserHost.ts` had no `SetMapPicture`
> handler, so the map's *Picture* button failed there with "Unknown action". It now pairs with a
> `SetMapPictureFromPath` data action the way the portrait does (BL-15 phase 1), and the import itself
> is one method, `DataActions.ImportMapPicture`, shared by the desktop's dialog handler and the
> browser's upload half.

> ~~**Columns are already waiting for this (migration 17).**~~ Resolved by migration 22: the two
> `characters.*_location_id` placeholders are dropped, `items.location_id` is indexed and cleared by
> `trg_locations_clear_items` when a place is deleted (a real FK would have meant rebuilding `items`,
> the widest table in the schema, to gain one constraint).

> **Aside:** This is the most architecturally complex feature in the backlog by a significant margin. The data model alone needs careful design: a tree of map layers (world → region → sub-region), map images per layer (uploaded by the user), locations (x/y coordinates on a specific layer's image), and associations between locations and timeline items / characters. The time dimension is what makes this special — a scrubber that moves through the timeline and highlights which events are "current", with character movement paths drawn as animated lines between locations. For the canvas, Konva.js could handle this (we already use it for the timeline) but something like OpenLayers or Leaflet would give better image-overlay and zoom/pan behavior for map-style navigation. I'd strongly recommend a dedicated design sprint for this one before any code is written — the scope is large enough that getting the data model wrong early would be expensive to undo. Start with static display (locations visible on map, click to see linked events) before tackling the time animation.

---

## [BL-31] Celestial data — lunar cycles, stars, and astrophysical calculations

**Status:** Pending. Long-term / speculative — nice to have, not critical.

Allow a world's calendar to define one or more moons and notable celestial bodies. The app
computes and displays phase information on the calendar views (BL-28, BL-29) so a writer can
track which moon is full on any given story day without manual arithmetic.

### Data model (proposed)

Stored as JSON in a new `celestial_config` column on the `timelines` table (or a sibling
`timeline_celestial` table if multiple bodies per timeline is cleaner).

**Moon definition:**

```json
{
  "name": "Aethon",
  "synodicPeriodDays": 28.5,
  "phaseOffsetDays": 0,
  "color": "#e8d5a3"
}
```

- `synodicPeriodDays` — full cycle length in calendar days (fractional allowed).
- `phaseOffsetDays` — the day-of-absolute-time at which this moon was at new moon (phase = 0).
  Lets the writer "anchor" the cycle to a specific story date.
- `color` — optional tint for the phase icon.

**Star / celestial event definition:**

```json
{
  "name": "The Wandering Eye",
  "type": "recurring",
  "periodDays": 365,
  "firstOccurrenceDayOfYear": 180,
  "durationDays": 3,
  "description": "Visible at dusk for 3 days each year"
}
```

Recurring events repeat every `periodDays` days starting from `firstOccurrenceDayOfYear`.
One-off events have `type: "fixed"` with an absolute day.

### Phase calculation

For a moon at absolute day `D`:

```ts
phaseAngle = ((D - phaseOffsetDays) % synodicPeriodDays) / synodicPeriodDays  // 0..1
```

Map to 8 standard phases: new (0), waxing crescent, first quarter, waxing gibbous, full (0.5),
waning gibbous, last quarter, waning crescent. Phase icons are SVG — a circle with a
light/dark hemisphere split at the computed angle, rendered purely in CSS/SVG (no image
assets needed).

### Calendar integration (BL-28 / BL-29)

- In the calendar overlay (BL-28) and year calendar (BL-29), each day cell can show a row
  of small phase icons (one per moon) beneath the day number.
- Hovering a phase icon shows a tooltip: moon name + phase name + days to next full/new moon.
- Recurring celestial events appear as a small colored dot on their active days, with a
  hover tooltip giving the event name and description.
- A settings toggle (per calendar, not global) controls whether celestial data is shown —
  off by default so it doesn't clutter the default calendar view.

### Configuration UI

A new "Celestial" section in the timeline's calendar settings (alongside months, seasons,
weeks). Add / remove moons and recurring events. Each moon has: name, synodic period, phase
anchor date picker, color. The anchor date picker reuses `LodDateInput` at DAY granularity.

### Scope notes

- No orbital mechanics beyond the synodic phase formula — no elliptical orbits, no
  gravitational interactions, no eclipse prediction. Pure periodic phase arithmetic.
- Tidal effects, planetary visibility windows, and constellation tracking are explicitly
  out of scope (interesting but too open-ended for now).
- The formula works for any `synodicPeriodDays` value, including non-integer periods, so a
  world with a 13.7-day moon and a 41-day moon works correctly.

---

## [BL-34] In-app manual / help system

**Status:** Pending — important but not urgent, defer to post-v2.0. Partly covered in the
meantime by the F1 help modal, which was brought up to date for 1.1.0 and already carries the
strip, shortcuts, sharing and Low resource mode; this item is the searchable, deep-linkable
version of it, not a first attempt. A `help.html` entry point now has to be served by both hosts
(the WinForms window and the server's static file list), as BL-68's five entry points are.

A tabbed, searchable in-app manual covering every module. Accessible via a Help button in the
main toolbar and a `?` button in each major panel (deep-links to the relevant tab).

### Structure

One top-level tab per module:

| Tab | Covers |
| --- | --- |
| Getting started | Installation, first timeline, key concepts |
| Timelines | Creating, editing, calendar settings, layout settings |
| Items | Events, periods, ages, notes, bookmarks, pictures |
| Characters | Character cards, relationships, appearances |
| Stories & books | Story/book/chapter linking, cross-references |
| Canvas | Zoom, pan, LOD, filters, minimap, performant panning |
| Export & backup | All four export types, import behaviour, backup schedule |
| Keyboard shortcuts | Full reference table |
| Changelog | Version history, notable changes |

### Content format

Markdown rendered inside a scrollable panel (same WebView2 surface, a new HTML entry point
`help.html`). Source files live in `Frontend/src/help/` — one `.md` per tab, compiled into
the Vue bundle at build time. This keeps the help content version-controlled and diffable
alongside the feature code that it documents.

### Search

A single text input searches across all tab content. Matches highlight inline; the tab
containing the most matches activates first.

### Deep-linking

Each section header has an anchor. The `?` buttons in individual panels send
`OpenHelp({ tab: 'canvas', anchor: 'lod' })` through the bridge, which opens the help window
and scrolls to the right section.

---

## [BL-07] Calendar change — item position behavior

**Status:** Deferred — probably not important to revisit.

When a timeline's calendar is changed (e.g. from 365-day to 200-day), sub-year items have positions that may no longer align to valid ticks in the new calendar. Decide: snap to nearest valid tick, or allow floating positions?

> **Aside:** My recommendation is snap-to-nearest, with a warning dialog before the change is applied listing how many items will be affected and their new positions. Floating items are worse — they create invisible or mislabelled ticks and confuse the canvas layout math. The snap formula is simple: `newDayOfYear = round(oldAbsoluteStart_fraction * newYearLength)`, clamped to `[0, newYearLength - 1]`. Items at YEAR granularity are unaffected. Items at MONTHS/SEASONS granularity snap to the first day of the nearest equivalent month/season in the new calendar (harder to define for custom calendars — may just snap to day). One open question: should this be reversible? If you switch calendars twice, positions may drift each time. A "store original absolute fraction" field would let you recompute from scratch on any calendar change, but adds schema complexity.

---

# Done

Kept for the record, in number order.

## [BL-01] Tick label precision failure at large year values

**Status:** Fixed. `Math.round` applied in `buildFormatRegistry` (`timelineLayout.ts`). Broken step-snapping block reverted from `TimelineCanvas.vue`.

### Problem

At large absolute year values (observed from ~year 1,500 onwards), sub-year tick labels on the timeline grid show the wrong unit (e.g., "Day 187" where "Day 188" should appear, or duplicate day labels with adjacent days skipped).

The symptom worsens predictably with distance from year 0: near year 0 labels are always correct; near year 1,500,000 many are wrong.

### Root cause

The grid tick loop iterates using `i * stepFraction` where `i` is a global tick index spanning the entire timeline. For a 200-day calendar at year 1,500,000, `i ≈ 300,000,000`. Floating-point multiplication accumulates an error of ~±3×10⁻⁸ in the fractional part of the result.

When the formatter then does `Math.floor(fraction * yearLength)`, the day index is computed from a value like `186.9999...` instead of `187.000...`, giving the wrong day.

Near year 0 the tick indices are small (~187 for day 188), so the accumulated error is ~1×10⁻¹⁴ — well below the threshold to affect `Math.floor`. Hence no visible issues there.

### Why all other systems are unaffected

- **Items** — `AbsoluteStart = Year + Subtick * stepFraction` where `Subtick` is a small integer (≤ yearLength). No large-index accumulation.
- **Drag/pan** — single `getTimeFromX` computation, no accumulation.
- **Jump/wheel navigation** — sets `centerTime` directly or via a single `(index ± 1) * step` computation.
- **Distance points** — snap via `Math.round(time / step) * step`, tiny absolute error.
- **Cursor label** — same formatter but cursor already snaps to grid; the error is the same order and handled by Math.round in the snap itself.

### Proposed fix

Two targeted changes, nothing else:

1. In `buildFormatRegistry` (`timelineLayout.ts`), change `Math.floor(f * yearLength)` to `Math.round(f * yearLength)` in all sub-year formatters (DAYS, WEEKS, MONTHS, SEASONS). `Math.round` absorbs the accumulated float error (always << ±0.5 of a day for any realistic year/calendar combination) and gives the correct unit label.

2. Ensure `targetStep` in `renderGrid` is always exactly `currentLod.stepFraction` — do not alter it. The entire coordinate system (`getXFromTime`, `absoluteToVisual`, `visualToAbsolute`) is built around a single consistent step value. Diverging `targetStep` from `step` sends ticks to visually wrong positions.

### Action required before fixing

A step-snapping block was added to `TimelineCanvas.vue` (around line 389) that changes `targetStep` and is actively making things worse ("all numbers are off"). **This must be reverted first.** The specific code to remove:

```typescript
{
    const cfg = store.calendarConfig;
    if (currentLod.formatKey === 'DAYS' && cfg.yearLength > 0) {
        const daysPerTick = Math.max(1, Math.round(targetStep * cfg.yearLength));
        targetStep = daysPerTick / cfg.yearLength;
    } else if (currentLod.formatKey === 'WEEKS' && ...) { ... }
}
```

---

## [BL-02] Subtick system redesign

**Status:** Done. Subtick columns removed from DB schema (`DbInitializer.cs`), clone SQLs (`TimelineRepo.cs`), and all import paths (`DatabaseImporter.cs`). V1 legacy import computes `absolute_start = year + subtick/10.0` inline before inserting (no subtick written to destination). V2 ATTACH import detects and computes absolute_start from subtick when source has it. `ApplyLegacyMigrations` simplified — no subtick references remain. All tests updated and passing.

### Background

Items currently store their timeline position as:

```text
AbsoluteStart = Year + Subtick * LOD_StepFraction(CreationGranularity)
```

Where `Subtick` is an integer from 0 up to `round(1 / stepFraction) - 1`, representing which "slot" within the year the item was placed at the LOD level active during creation.

The previous application version stored `Subtick` as 0–9 (exactly 10 positions per year), and the import SQL uses `Year + Subtick / 10.0`. The current version extended this to allow more positions based on the LOD step, but the concept is the same.

### Problems with the current model

1. **Position is tied to the LOD profile, not to the calendar.** If you change the LOD step fractions, stored positions shift. If the calendar's step for DAYS was 1/365 at creation time and is later 1/200, the item is now at a different day.

2. **`Subtick` carries no calendar meaning.** It is an index into an evenly-spaced grid derived from the LOD step. You cannot read "Subtick 47" and know which month or day it is without knowing the step fraction at creation time.

3. **Import is approximate.** The legacy 0–9 Subtick is mapped to `Subtick / 10.0`, which is a fraction of a year with no connection to calendar months or days.

4. **Cross-calendar items have semantically undefined positions.** An item at `Subtick = 94` in a timeline using a 365-day LOD step represents day 94. In a 200-day calendar it would represent a different day — or not even a valid day if Subtick > yearLength.

### Proposed new model

Store position as direct calendar coordinates:

| Field       | Type | Meaning                                              |
|-------------|------|------------------------------------------------------|
| `Year`      | int  | Calendar year (unchanged)                            |
| `DayOfYear` | int  | 0-indexed day within the year (0 to yearLength - 1)  |

`AbsoluteStart` becomes a computed value: `Year + DayOfYear / yearLength`.

This has several benefits:

- Position has an unambiguous calendar meaning independent of any LOD profile
- `DayOfYear / yearLength` involves only small integers (DayOfYear < yearLength), so float precision is excellent at any year value
- The label for an item's date is trivially `Day (DayOfYear + 1)` without any floating-point lookup
- Future sub-day precision can be added as `TimeOfDay` without changing the model

**What granularity is stored?** The `CreationGranularity` (LOD index) stays as a metadata hint for display purposes (e.g., should this item's date show down to the day, month, or just the year?). But the stored position is always at the finest available granularity for that LOD level — DayOfYear for a DAYS creation, or `0` for a YEARS creation.

### Migration path from old Subtick

**Legacy import (Subtick 0–9):**

```text
DayOfYear = round(Subtick * yearLength / 10)
```

Maps each of the 10 positions to the nearest calendar day.

**Current Subtick (0 to ~maxSubticks):**

```text
DayOfYear = round(Subtick * yearLength * stepFraction)
           = round(Subtick * 1)          -- when step = 1/yearLength
           = Subtick                      -- exact, no conversion needed
```

When the creation LOD step was `1/yearLength` (i.e., one step per day), `Subtick` is already `DayOfYear`. For LODs with coarser steps (WEEKS, MONTHS), round to the nearest day.

### Open questions for design session

- Should changing the calendar's `yearLength` cause items with `DayOfYear > newYearLength` to be clamped, deleted, or warned about?
- Should `AbsoluteStart` remain a stored field (cached) or be computed every time from `(Year, DayOfYear)`?  Stored is faster but must be invalidated if calendar changes.
- For MONTHS or SEASONS granularity, should we store `MonthIndex + DayOfMonth` instead of just `DayOfYear`, or is `DayOfYear` always sufficient?
- How does the edit UI (`LodDateInput`) change? Currently it lets the user pick a subtick index; it should instead let them pick a calendar day (from a month/day picker or a day-of-year number).

---

## [BL-03] Filter system for timeline items

**Status:** Done. Full rule-based filter system: 3-state chips (neutral/positive/negative), 10 filter dimensions (type, tag, character, story, keyword, importance, time range, boolean flags, LOD level, color), AND/OR mode toggle, named presets, dimmed-vs-hidden display mode (in Settings → General). Rules, AND mode, panel state, and display mode all persist to SQLite. Canvas renders dimmed items at opacity 0.25 with events disabled.

Filter items visible on the timeline canvas by type, tag, character relation, or any combination. Fully user-configurable, combinable (AND/OR logic).

> **Aside:** The interesting design question here is persistence and placement. Filters probably live in a collapsible panel alongside the timeline, not a modal — you want to toggle them rapidly while looking at the canvas. The data side is easy since everything is already loaded in the Pinia store; filtering is a client-side computed property. Character-relation filtering is the only join that touches the DB (or can be preloaded into the store). The tricky part is AND/OR logic — a simple "show all checked types" is easy; "show items tagged X AND assigned to character Y" needs a proper filter expression. I'd start with a simple checkbox panel (types + tags + character presence) and add expression logic later. Also worth thinking about whether active filters should be serialized into the URL so you can share/bookmark a particular view.

---

## [BL-04] Hidden timeline sections — UX overhaul

**Status:** Done. Collapsed strip renders as dark translucent rect with solid 2px side borders (no diagonal stripes). Expanded zone renders as faint diagonal-stripe overlay across the full height with dark solid borders and a dark pill collapse button with white text. Scroll wheel and shift-scroll skip over hidden ranges using `skipHiddenRange()` (snaps to first tick strictly outside the range). Tick grid misalignment after hidden ranges fixed by snapping each visual tick's `visualToAbsolute()` result to the nearest absolute grid position (`seenAbsTicks` Set deduplicates).

The current system for collapsing/hiding spans of timeline is clumsy and visually ugly. Needs redesign of both the interaction model and the visual representation of the break.

> **Aside:** The current break indicator (a narrow compressed strip) is easy to miss and hard to interact with. Two separate problems here: (1) how you *define* a hidden range — right now this is probably done through a settings modal with raw year numbers, which is not intuitive; ideally you'd drag-select a span directly on the canvas and right-click → "Collapse this range". (2) how the break *looks* — a more deliberate visual treatment (e.g. a jagged scissor-cut line, a clearly labelled "X years hidden" badge, a hatched pattern) would make it obvious that time is compressed here and not just an empty stretch. I'd also add a hover-expand interaction: hovering the break badge temporarily reveals the compressed range at reduced scale, like a tooltip timeline.

---

## [BL-05] LOD visibility — per-level toggle instead of "visible from"

**Status:** Done. Bitmask DB column, canvas check, and EditItem per-level toggles were already implemented. Fixed `lod_visibility_mask` being dropped during timeline duplication (`TimelineRepo.cs`).

Replace the current "visible from LOD X and below" cutoff with a fully independent per-level on/off toggle, so any subset of LOD levels can be active simultaneously.

> **Aside:** This is a clean improvement. The current model assumes LOD levels form a strict stack — if you're showing weeks, you're also showing months, years, etc. But a user might only want to see years and days, skipping months entirely. Implementation is straightforward: `visibleLodLevels: Set<number>` instead of `minLodLevel: number`. The canvas tick renderer just checks membership instead of `>=`. The tricky edge case is zoom transitions: if the current zoom level lands on a disabled LOD, the canvas needs a fallback (snap to nearest enabled level above or below). Worth defining that behavior explicitly before implementing.

---

## [BL-06] Image selection — multi-select support

**Status:** Done. `ImagePickerModal.vue` already uses `selectedIds: string[]`, links all selected in parallel, and emits an array. `EditItem.vue` already handles the array in `onImageLinked`. No changes needed.

The image picker currently allows selecting only one image at a time despite the item model supporting multiple. The "1 image selected" label is a leftover from a partially-implemented multi-select intent.

> **Aside:** This is relatively contained. The picker modal needs checkboxes instead of a radio-style single tap. The "selected" state needs to become an array of IDs. The "1 image selected" label becomes "N images selected". The backend already supports multiple images per item (the `images` array in EditItem is already a list and SaveItemWithTags presumably writes all of them). Worth confirming the DB schema (item_pictures table) is already set up for multiple rows per item — from context it appears to be, but should be verified before starting.

---

## [BL-08] New "actions" menu in timeline toolbar

**Status:** Done. `TimelineActionsMenu.vue` — popover with hidden ranges and shift date — is implemented and wired into the timeline header.
Since the 1.2.0 timeline-window redesign (2026-10-01): the popover is gone. Its rows are the
last group of the header's ⋯ menu (`TimelineToolbar.vue`, still `Ctrl+Shift+A`) — **Hide
years…**, **Shift all items…**, **Visibility of all items…** — and each opens an ordinary dialog
(`HiddenRangesModal`, `ShiftItemsModal`, `ItemVisibilityModal`). Hide years lists the ranges and
updates as you add or remove one; the other two close and say what they did in a toast.

A new menu button in the timeline screen (next to the gear icon) for non-settings actions: hiding sections, and future operations like Shift Date.

> **Aside:** Clean separation of concerns — the gear is for persistent settings, the new menu is for one-off operations on the current timeline. A simple dropdown or popover (not a full modal) is the right widget. Worth thinking about keyboard shortcuts for the most common actions. This is a prerequisite for BL-09 (Shift Date) and BL-04 (hiding sections) — get the container right first so both features have a home.

---

## [BL-09] Shift Date function

**Status:** Done. Implemented inside `TimelineActionsMenu.vue` — shift input with backend call to `ShiftTimelineItems`, reloads data and animates to new position on success.
Since the 1.2.0 redesign (2026-10-01) it is `ShiftItemsModal.vue` (⋯ → **Shift all items…**);
same call, reload and jump, plus a toast: "Shifted 12 items by +5 years."

A modal triggered from the actions menu that shifts every item in the current timeline by N years (positive or negative), moving the entire content along the time axis.

> **Aside:** The implementation is deceptively simple on the backend: one SQL UPDATE adding N to `year`, `end_year`, `absolute_start`, and `absolute_end` for all items where `timeline_id = X`. Edge cases to think about: (1) boundary items (type 8 and 9, the timeline start/end markers) — should they shift too? Probably yes, otherwise the timeline bounds become wrong. (2) What if shifting pushes items to year 0 or negative? The calendar may or may not support negative years depending on the `YearZeroOffset` config. (3) Sub-year precision: since we're adding whole years to `absolute_start`, the fractional part is preserved exactly — no rounding needed. (4) The canvas should reload after the shift, same as any other bulk change.

---

## [BL-10] New items appear on canvas without full reload

**Status:** Done. Backend already sends `ItemSaved` push with full item after save; frontend listener calls `store.upsertItem()`; canvas watcher re-renders reactively. `NotifyCallback` wired at window open time.

After saving a new item in the EditItem window, it should appear on the timeline canvas immediately rather than requiring a full data reload.

> **Aside:** The current flow is: EditItem saves → closes → sends `InitReload` to the timeline window → full `GetTimelineData` refetch. The fix is to send a targeted `ItemSaved` message instead (or in addition), containing the full item payload. The timeline Pinia store appends the new item (or replaces the existing one for edits) and the canvas re-renders. The main complication is that the canvas layout (lane assignment, collision packing) currently runs on the full item set — adding one item means the lanes for potentially many items could shift. An incremental update that only recomputes affected lanes is the efficient solution, but a full re-layout of the existing dataset (without a round trip to the DB) would be a good intermediate step. Also: the EditItem window currently closes itself after save (`window.close()`), which means it's the timeline that needs to react to the close event and trigger the update — or the editItem bridge can post the item payload before closing.

---

## [BL-11] Settings search

**Status:** Done. `TimelineSettingsModal.vue` already has `searchQuery` ref, `watch` that highlights `.section-title` and `.s-label` elements with `.search-hl`, scrolls to first match, and the search input is in the modal header with `v-model="searchQuery"`.

A sticky search/filter input at the top of the settings page that helps the user locate a specific setting by name.

> **Aside:** Option C (highlight + scroll to match) is the best UX for a settings panel with many sections. Option B (hide non-matching) is faster for power users but disorienting in a settings context because the user loses the structural overview — they don't know what they're *not* seeing. A hybrid is ideal: show all sections always, but scroll to and visually highlight (animated border or background pulse — gentle, not flashy given the migraine consideration) the first matching setting, with prev/next arrows if there are multiple matches. Minimum viable version: just a simple `Ctrl+F`-style filter that scrolls to section headers containing the search term. Sticky positioning is CSS `position: sticky; top: 0` on the input — trivial to implement.

---

## [BL-14] Top-level menu system

**Status:** Closed (2026-09-20) — superseded by the icon sidebar. The left activity strip
(`TimelineActivityStrip.vue`, BL-38 era) is the app's navigation: Timeline active, Characters /
Map / Search / Statistics ghosted until their modules exist, help flyout and settings at the
bottom. No top menu bar is planned; new sections get a sidebar icon instead.
Since the 1.2.0 timeline-window redesign (2026-10-01, sidebar reworked 2026-10-02) the strip is
76 px with a label under every icon. **Timeline** and **Filter** are fixed at its head, **Help**
and **Settings** at its foot, and the stretch between holds the user's pins — Characters,
Relations, Map and Archive until changed. Every other command is a row of the header's ⋯ menu
(`TimelineToolbar.vue`), and both read one catalogue (`utils/timelineCommands.ts`), so any ⋯ row
can be pinned to the sidebar. **Arrange sidebar…** (last ⋯ row, or a right-click on the sidebar)
sets the order and the end, by drag or by arrows. Pins are app-wide (`rail_pins`, misc setting at
timeline 0). **New item** and **Search** sit on the status bar at the bottom.

A persistent top-of-screen menu bar (or equivalent) providing navigation to all screens: item management, search, export options, map screen, characters, statistics, etc.

> **Aside:** This is an architectural decision as much as a feature. Currently the app uses separate WinForms windows for different views, which means each has its own WebView2 instance, its own state, and its own load time. A top menu that navigates within a single SPA would be faster and more cohesive, but requires collapsing the multi-window model. I'd suggest a hybrid: keep separate windows for the timeline canvas (which genuinely benefits from being its own resizable window) but move everything else into a single SPA shell with in-page navigation. The menu itself: a thin horizontal bar at the top with icon + label buttons (Timeline, Characters, Map, Search, Statistics, Export). This is a prerequisite for several other BL items that need a "home" screen.

---

## [BL-19] Thinner resize border rim

**Status:** Done. `ResizeBorder` constant in `BorderlessFormBase.cs` reduced from 5 → 2.

The borderless window's resize rim (currently 5px sides + 5px bottom via `Padding`) is visible
as a dark strip. Reduce to 1–2px so it is a subtle hit-target only, not a visible border.

> The padding value lives in `BorderlessFormBase.cs` (`Padding(5,0,5,5)`). WM_NCHITTEST
> already returns HTLEFT/HTRIGHT/HTBOTTOM for any pixel within that rim, so reducing the value
> directly shrinks both the visual size and the hit-target width equally. Test resize usability
> at 1px vs 2px — 1px can be hard to grab reliably on high-DPI displays.

---

## [BL-20] Review and remove CreationGranularity field

**Status:** Closed — field is actively used, keep it.

Grep confirmed `CreationGranularity` is load-bearing: it records which LOD level the item's
date was entered at (0=Millennia … 7=Days), drives the sub-year step fraction used to compute
`AbsoluteStart`/`AbsoluteEnd` on save, feeds the `<select>` in the edit form, and is passed
as `:lodIndex` to two `LodDateInput` instances. Removing it would break date precision for
all sub-year items. No action needed.

---

## [BL-21] Title-bar double-click to maximize / restore

**Status:** Already done. `WindowTitleBar.vue` has `@dblclick="toggleMaximize"` on the drag
region and `toggleMaximize()` calls `BackendAPI.WindowMaximizeRestore()`, which routes to
`HandleWindowMaximizeRestore` in `MessageRouter.cs`. No work needed.

---

## [BL-22] Theme / color scheme settings for the window chrome

**Status:** Done. Full `AppThemeModal.vue` with color pickers for 10+ chrome properties (appBg, appSurface, appBorder, appText, etc.), dark/light presets, live preview via `applyAppTheme()`, and persistence through `SaveChromeTheme`.
Since the 1.2.0 redesign (2026-10-02 and 03) App Theme opens on a theme list:

- **Six built-in themes.** Dark and Light stay the defaults. Parchment, Jade, Sakura and Lagoon
  each name a built-in layout preset (`ls_parchment`, `ls_jade`, `ls_sakura`, `ls_lagoon`), so an
  unlocked timeline's canvas and panels follow the app theme.
- **Themes of your own**, saved by name in `config.json` (`themes`, `activeThemeId`, action
  `SaveAppThemes`). Saving a changed built-in asks for a name and saves a copy.
- **Make a theme…** builds one from a feeling, from one colour and a harmony, or from five
  colours (`ThemeMaker.vue`, `utils/colorTheme.ts`), with every text colour held at 4.5 : 1.
- **Two fonts on the theme**: app text and title bar (`appFont`, `tbFont`).
- **A saved theme reaches every open window at once** (`ChromeThemeChanged`), and Cancel puts the
  saved theme back.
- A Glass theme was built and removed again the same week: too slow.
- Known gap: saving Timeline Settings locks that timeline's layout preset, so it stops following
  the app theme. Finding F-3 in `docs/redesign/findings.md`, waiting for a decision.

Now that the title bar and resize rim are rendered by Vue, the window chrome participates
in the same theming system as the rest of the UI. A settings panel section (or a dedicated
"Window theme" picker) should expose at minimum: title bar background color, title bar
text/icon color, border rim color. Bonus: pre-built dark/light/accent presets that cascade
into the existing timeline color tokens.

> This is the natural companion to the design-token consolidation work in BL-18 (ST-H1–H4).
> Doing that token sweep first will make the chrome theme settings much cheaper to implement.

---

## [BL-24] Save and restore window maximized state

**Status:** Done. `window_maximized` column added to settings table (`DbInitializer.cs`), `WindowMaximized` property added to `SettingsItem.cs`, `SaveAppWindowState` updated in `SettingsRepo.cs`, `PersistWindowState` uses `RestoreBounds` when maximized, `RestoreWindowState` applies `FormWindowState.Maximized` on load (`f_Main.cs`).

Window size and position are already persisted via `AppConfig`, but the maximized state is
not. On relaunch after quitting while maximized, the window opens in normal size at the last
normal-size position.

> In `f_Main.cs` (and `f_Timeline.cs` if it has its own persistence), save
> `WindowState == FormWindowState.Maximized` to `AppConfig` on `FormClosing`, and on load
> call `WindowState = FormWindowState.Maximized` before `Show()` if the flag is set.
> Restore position/size from normal-bounds only — don't save maximized pixel dimensions.

---

## [BL-25] Bottom padding on the data/notes panel

**Status:** Done. `TimelineNotesPanel.vue` notes-list and dist-panel got 24px bottom padding. `TimelineDataPanel.vue` uses a `data-panel-spacer` div (80px, workaround for the Chromium flexbox overflow+padding-bottom bug).

The bottom of the data/notes panel content is flush against the panel edge with no breathing
room. Add a few pixels of bottom padding so the last item in the list doesn't feel clipped.

> The fix is a single CSS rule on the panel's scroll container. Likely `.notes-list` or
> `.data-panel-content` — inspect the rendered DOM to confirm the right selector.

---

## [BL-26] Data-panel item quick-view (pulsing highlight + read-only open)

**Status:** Done. Concentric-circle SVG focus button on each data-panel row, `store.pulseItem()` highlights the canvas node, `TimelineItemViewModal` opens read-only preview after 1 second. All wired up in `TimelineDataPanel.vue`.

Each item row in the data panel should show a small "focus" affordance — two concentric
circles (SVG, ~16×16px) — on hover. Clicking it should: (1) give the corresponding timeline
node a 1-second CSS pulse highlight to locate it visually, then (2) open the item in a
read-only view (not the full edit form).

> Implementation sketch:
>
> - Add an SVG icon in the row's hover-reveal slot (opacity: 0 → 1 on `.data-row:hover`).
> - On click, emit an event (or call a store action) with the item's id; `TimelineCanvas.vue`
>   adds a temporary CSS class / Konva animation to that node for 1 second.
> - "Read-only open" needs either a `readonly` prop on `EditItem.vue` that disables all inputs
>   and hides Save, or a separate lightweight `ViewItem` overlay — the latter is cleaner.
> - The bridge action `GetItemForEdit` already returns the full item; reuse it.

---

## [BL-27] Image lightbox open/close animation

**Status:** Done. `<Transition :css="false">` with four JS hooks (`onLbBeforeEnter/Enter/BeforeLeave/Leave`) in `TimelineDataPanel.vue`. Enter scales from `scale(0.05)` at the thumbnail's `getBoundingClientRect` center; leave reverses. Backdrop fades independently. `transform-origin` computed from thumbnail rect vs. image layout dimensions.

When an image in the gallery or data panel is clicked to open the lightbox, it should animate
smoothly (scale from the thumbnail's position/size up to the full view) rather than appearing
instantly. The close action should reverse the animation.

> Konva's `Tween` or a CSS `transform: scale()` transition on the lightbox overlay can handle
> this. If the lightbox is a DOM overlay (not a Konva layer), a CSS approach is simpler:
> set `transform-origin` to the thumbnail's viewport position, start at `scale(0.1)` with
> `opacity: 0`, transition to `scale(1)` + `opacity: 1`. The challenge is computing the
> origin point from the thumbnail's `getBoundingClientRect`. A Vue `<Transition>` with
> custom enter/leave hooks is the idiomatic approach.

---

## [BL-28] Toolstrip calendar overlay

**Status:** Done (canvas band overlay). Konva `Rect` bands rendered on the `gridLayer` background, showing one LOD level deeper than the current zoom (seasons at year-LOD, months at season-LOD, weeks at month-LOD, days at week-LOD). LOD detection uses step-fraction thresholds derived from `calendarConfig` (no hardcoded format key strings). Hidden in mini view. Toggle + 4 RGBA color controls (season/month/week/day) added to Timeline Settings modal. Five new DB columns in `layout_settings` with schema migration and preset defaults.

A new toggle in the left activity strip (calendar icon). When active, a floating panel appears
anchored to the upper-left corner of the timeline canvas. The panel shows a standard monthly
calendar grid that is always aware of the custom calendar system (`YearDefinition` — month
names, month lengths, any week structure).

### LOD-aware display

| Current LOD | What the calendar shows |
| --- | --- |
| Year / Millennium / Era | Month grid only — current month highlighted, no day/week selection |
| Season | **Season view** — four (or N) season tiles arranged horizontally or in a 2×2 grid, styled similarly to the calendar setup view. The active season tile gets a soft red highlight. Season boundaries are derived from `YearDefinition.seasons` (or evenly divided from `yearLength` if no explicit seasons are defined). |
| Month | Month grid, current month cell highlighted |
| Week | Month grid with the current week's row highlighted in soft red |
| Day or finer | Month grid with the exact current day cell highlighted in soft red |

"Current" means the calendar position corresponding to `store.centerAbsoluteTime`. The panel
must convert the absolute fraction to `(year, dayOfYear)` using the active calendar's
`yearLength`, then map `dayOfYear` to `(monthIndex, dayOfMonth)` using the calendar's
`monthLengths` array. For the season view, map `dayOfYear` to the season whose day-range
contains it.

### Animation / scroll behaviour

The highlight position should update with a soft CSS transition (`transition: background 0.35s ease`)
so that during rapid timeline scrolling the highlight fades between positions rather than
snapping. The panel itself should appear/disappear with a quick `opacity` + `translateY` fade
(`200ms ease`). Updates to the highlighted cell should be **debounced** (~150 ms) so the
calendar isn't recomputing every wheel event during fast scroll.

### Implementation sketch

- New toggle entry in the activity strip alongside the existing icons (use a calendar Phosphor
  icon for section/feature, Remix icon if it's purely a control).
- `CalendarOverlay.vue` — standalone floating component, `position: fixed`, top-left of the
  timeline canvas area. Receives `centerAbsoluteTime`, `lodIndex`, and the `YearDefinition`
  as props (or reads from the Pinia store directly).
- Month grid built from `monthLengths` — no hardcoded Gregorian assumptions.
- Highlighted cell / row determined by converting `centerAbsoluteTime` fraction to calendar
  coordinates; recomputed in a `computed` (or `watchEffect` with debounce).
- The panel's toggle state lives in the timeline's `LayoutSettings` or as a local UI ref —
  doesn't need to persist to DB unless it should survive page reload (probably not necessary).
- Season view is a separate layout mode — not a month grid with something highlighted, but
  a dedicated N-tile display reusing the visual language of the calendar setup screen (tile
  name, color swatch if seasons are colored, day-range label). The active tile animates
  with the same debounced soft-fade as the calendar highlight.
- If the calendar has no month structure (flat day-of-year only), fall back to showing a
  linear strip of day numbers for the current "month-sized" window instead of a grid.

---

## [BL-29] Toolstrip year-calendar window

**Status:** Done. Step 3 (gallery panel calendar tab): `CalendarPanel.vue` added as a third tab in `TimelineGalleryPanel.vue` with LOD-aware calendar context. Step 4 (floating year calendar window): `f_YearCalendar.cs` borderless WinForms form added with `yearCalendar.html` / `YearCalendarApp.vue` entry point; `PhCalendarDots` toggle button added to `TimelineActivityStrip`; `OpenYearCalendarWindow` / `GetItemsForYear` / `SetCalendarYear` bridge actions added; `CalendarMonthGrid` extended with `itemDots` prop for timeline-item highlighting; `ItemRepo.GetItemsByYear` added; year-calendar window position persisted in settings table. The previously-listed "Step 5 (CC-1/CC-2)" items are bridge error-path issues tracked under BL-18, not year-calendar specific.
Since the 1.2.0 redesign (2026-10-01) the toggle is ⋯ → **Year calendar** on the toolbar (still `Y`), ticked while the window is open.

A new toggle in the left activity strip (multi-calendar / year-grid icon — Phosphor, as it
represents a section/feature). Clicking it opens a dedicated side window (`f_YearCalendar.cs`,
a new borderless WinForms window) showing the full year calendar grid — identical in layout
to the year view already present in the calendar setup screen — but read-only for now.

### Content

- Full 12-month (or N-month for custom calendars) grid for the displayed year.
- Days that correspond to timeline items are **highlighted** (background tint using the item's
  color or a default accent). Multiple items on the same day stack — show a count badge or
  dot cluster rather than overlapping.
- **Hover tooltips** on highlighted days: list item titles (and optionally types) for that day.
- The year shown in the calendar header tracks `store.centerAbsoluteTime`: when the user
  scrolls the timeline past a year boundary the calendar window year updates automatically.
  Use a debounce (~300 ms) so it doesn't flip mid-scroll.

### Window / integration

- The window is non-modal, stays open alongside the timeline window. Opened/closed via the
  toolstrip toggle; remembers its last position.
- Communication: the timeline sends a `SetCalendarYear` push message (fire-and-forget) whenever
  the debounced year changes; `MessageRouter.cs` forwards it to the calendar window's
  WebView2. The calendar window listens on the Vue side via `window.chrome.webview`.
- Item data: on open (and on year change) the calendar window calls `GetItemsForYear` (new
  bridge action) which returns items whose `Year` equals the requested year. Only year-level
  matching is needed for the day highlight; no sub-year precision required initially.
- The calendar grid itself is the existing Vue calendar component reused with a `readonly`
  prop; no new grid code should be written.

### Future work (not in scope now)

- Clicking a highlighted day could open a mini list of items.
- Navigation arrows in the header to manually step years without moving the timeline.
- Printing / export of the year view as an image.

---

## [BL-30] Day-of-week origin calculation for calendar grids

**Status:** Done. `year_start_dow` field exists in `YearDefinition` interface and is parsed into `calendarConfig.yearStartDow` (defaulting to 0 = Monday per user decision — no config UI needed). `getYearStartDow()` and `monthStartCol()` in `calendarMath.ts` consume the value. No separate DB column is needed; the field lives inside the calendar's `year_definition` JSON.

Currently the calendar grid renders all months starting on column 0 (Monday/first day of
week), which is only correct for year 0. In a custom calendar with `yearLength` days, each
year starts `yearLength mod 7` columns further along than the previous year, so M1 D1 of
year N lands on a different day of the week than M1 D1 of year 0. Without accounting for
this, every grid row is shifted by the wrong offset and days appear under the wrong weekday
column.

### Required function

```ts
getYearStartDow(year: number, yearLength: number, baseStartDow: number): number
  // → (baseStartDow + year * yearLength) % 7
```

`baseStartDow` is the day-of-week (0 = first configured weekday) on which M1 D1 of year 0
falls. This should be a configurable value stored in `YearDefinition` (new field
`YearStartDayOfWeek: number`, defaulting to 0).

### Cascade through the grid

Once the year-start DOW is known:

1. M1 D1 is placed in column `yearStartDow`.
2. Each subsequent month's start column is `(yearStartDow + cumulative days before that month) % 7`.
3. Weeks wrap normally — no calendar-specific logic beyond the start offset.

This is a pure utility function; it belongs in `utils/calendarMath.ts` (new file, or
alongside existing calendar helpers). Both `CalendarOverlay.vue` (BL-28) and the year
calendar window (BL-29) consume it.

### Schema change

Add `year_start_day_of_week INTEGER DEFAULT 0` to the `timelines` table via the standard
`ALTER TABLE … ADD COLUMN IF NOT EXISTS` migration in `DbInitializer.cs`. Expose it through
`TimelineItem` / `YearDefinition` and the `GetTimelineData` bridge response.

---

## [BL-32] Minimised timeline mode — data-first layout

**Status:** Done. Toggle button in `TimelineActivityStrip.vue`, `isMinimised` ref in `TimelineApp.vue` gates the splitpanes layout, `miniMode` prop wired into `TimelineCanvas.vue` with dedicated mini layer (pin-head stems), `SaveTimelineMinimised` bridge action persists state via `SettingsRepo`, `timeline_minimised` DB column in `settings` table.
Since the 1.2.0 redesign (2026-10-01) it is called **Reading view**: ⋯ → Reading view (still `M`), and while it is on a "Reading view ×" chip on the toolbar leads back. A timeline closed in reading view now reopens in it — the flag was saved but never read back.

A collapse/minimise button on the timeline strip. When activated, the timeline shrinks to a
fixed 100 px rail at the bottom of the workspace and the data panel expands to fill the freed
space. The timeline becomes a lightweight visual reference; the data panel becomes the primary
reading surface.

### Visual spec (minimised state)

```text
┌─────────────────────────────────────────────────────────────────┐
│  Data panel  ←  ~80 % window width  (or 50 % when side panel)  │
│                                                                 │
│                    [item cards / notes / etc.]                  │
│                                                                 │
├─────────────────────────────────────────────────────────────────┤
│  Timeline rail  ←  100 px fixed height                          │
│  ┌──────────── Age bar ────────────────────────────────────────┐ │
│  │▓▓▓▓ Period ▓▓▓▓▓▓▓   Era/Period strips (stacked, top)       │ │
│  ├──────── timeline axis ──────────────────────────────────────┤ │
│  │  ┃  ┃  ┃  ┃  ┃  ┃  ┃   Items as pin-head lines (bottom)    │ │
│  └─────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

**Timeline rail layout (top → bottom):**

1. **Age / era bands** — Age and Period items rendered as flat color bars stacked above the
   axis. Heights TBD; exact stacking order is: Age at the top (tallest), Periods below,
   all fitting within the 100 px budget.
2. **Axis** — the standard tick/label row, abbreviated to year-level labels only at this size.
3. **Items** — rendered as pin-head stems: a thin vertical line rising from the axis to a
   filled circle at the top. No box, no label. On hover, a compact tooltip shows title,
   type, and date.

**Data panel width in minimised mode:**

| Side panel active? | Data panel width  |
|--------------------|-------------------|
| No                 | ~80 % of window   |
| Yes (map, etc.)    | ~50 % of window   |

The side-panel slot is reserved for future toggleable content (map view, statistics, custom
data). The exact toggle mechanism for the side panel is out of scope for this item.

### Behaviour

- A single button in the timeline activity strip (or title bar) toggles minimised ↔ normal.
- Minimised state is persisted per-timeline in settings so it survives reopens.
- All existing canvas interactions (scroll, zoom, item click/view) still work in minimised
  mode; hover tooltips replace the click-to-view card.
- The Splitpanes divider between data panel and timeline rail is hidden (or disabled) while
  minimised so the 100 px height is fixed.

### Implementation notes

- Add `TimelineMinimised: boolean` to `SettingsItem` / `SettingsRepo`.
- In `TimelineApp.vue`, a computed `isMinimised` drives:
  - The Splitpanes split ratio (`timeline-main` pane shrinks to a fixed size).
  - A CSS class on `#timeline-main` that constrains height and switches `TimelineCanvas` to
    "mini" render mode.
- `TimelineCanvas.vue` receives a `miniMode: boolean` prop:
  - Skips box/label nodes entirely; draws stems + circles via a new `buildMiniNode()` in
    `timelineNodes.ts`.
  - Age/Period bars rendered as `Konva.Rect` strips in a dedicated layer above the axis.
  - Hover on a mini node opens a lightweight `Konva.Label` tooltip (no bridge call needed if
    `TimelineItem` data is already in the store).
- Age/Period bar layout needs a simple greedy stack algorithm to avoid overlap (similar to
  the existing period Y-offset logic but constrained to the 100 px budget).

### Deferred decisions

- Exact pixel budget per layer (Age bar height, Period bar height, axis height, pin area).
- Whether the hover tooltip is a Konva label or a DOM overlay (DOM is easier to theme).
- Whether a "side panel" toggle lives in the activity strip or is a separate affordance.

---

## [BL-33] Session changes export and import collision screen

**Status:** Done for 1.1.0 (2026-09-22). Snapshot diff, not triggers. A session turned out to be a
**day**, not an app run: the `session_days` log survives closing the app, and the export screen
lets the user tick which days go in the file.
Since the 1.2.0 redesign (2026-10-01) the Export dialog opens from the toolbar's ⋯ → **Export…**,
not from a strip button.

`StoryTimeline.Data/Database/SessionChanges.cs` is the whole engine. `EnsureSnapshot(timelineId)`
is called from `HandleGetTimelineData`, so opening a timeline starts — or resumes — today's row in
the `session_days` log (see below). An item's `Signature` is a JSON array of the fields a
co-writer would see plus its tags, story refs, chapter refs and character appearances — `created_at`
and `updated_at` are left out, or every row would read as changed. `type_id = 7` rows are skipped:
those are character cards, and `GetItemsByTimeline` skips them too.

Links travel as the **full desired set**, not as add/remove pairs, so applying is a replace and
`ItemRepo.SaveItemFull` is reused verbatim — there is no second copy of the save logic. Links
pointing at a character, story or chapter the receiving copy does not have are dropped and counted
in `SessionApplyResult.Dropped` rather than failing a foreign key and losing the item.

A collision is: the local row exists **and** its `updated_at` no longer equals the
`baselineUpdatedAt` carried in the file (the shared ancestor both copies started from), or, for an
insert, the id is already here.

Actions: `GetSessionChanges` / `PreviewSessionChanges` / `ApplySessionChanges` in `DataActions`,
`ExportSessionChanges` / `BrowseAndPreviewSessionChanges` in `MessageRouter` (they need a file
dialog), and an `ExportSessionChanges` branch in `FileEndpoints` for the browser build.

**Shipped with two choices, not three.** BL-33 called for *Keep incoming / Keep local / Skip*, but
without somewhere to persist a deferred decision "Skip" does exactly what "Keep local" does — the
row is left as it is and the file is not consulted again. Add the third when a deferred-decisions
store exists.

**A session is a day, and it lives in the database.** `session_days` (migration 8) holds one row
per day a timeline was worked on. Only the open day carries a `baseline` — `{itemId: {s, u, t}}`,
all a diff needs — and when a later day opens, `EnsureSnapshot` seals it: the baseline is replaced
by that day's net change set plus its counts, and any older row left open by a crash is sealed
empty. One baseline per timeline, ever, so the log stays small however long the history runs, and
closing the app no longer loses the day's work.

`Build(timelineId, days)` takes any set of days, contiguous or not, and `Merge` folds them oldest
to newest: the newest version of an item wins, but the ancestor comes from the **oldest** day in
the range — the version the other copy still has. Taking the newest day's ancestor would make
every row read as a collision. An item written and deleted inside the range is left out entirely,
because the other copy never saw it.

`session_exports` records where the last export stopped, which is what *everything since the last
export* selects; `GetSessionHistory` returns the day list and that marker together. Exporting a
partial range moves the marker to the newest day exported, so deliberately skipped older days stay
skipped.

### Session changes export

*The original ask, kept for the reasoning. What shipped is above; the one thing that changed is
that a session is a calendar day, not an open-to-close app run.*

A per-session diff export that captures every insert, update, and delete made to a single
timeline during one open-to-close session. The resulting file (`.stlc` — StoryTimeline
Changes) can be handed to a co-writer, who applies it to their own copy of the same timeline.

**Mechanism (preferred approach — no triggers):**

At session open, snapshot the timeline's item rows into a temp table. On export, diff current
state against the snapshot:

```text
op=insert  → row exists now, did not exist in snapshot
op=update  → row exists in both, differs
op=delete  → row existed in snapshot, no longer exists
```

The resulting change file carries the full row for inserts/updates, and just the ID + `"delete"`
marker for removals. Applying it on the receiving side: upsert inserts/updates, hard-delete
deleteds. Scope: items, item_tags, item_story_refs, item_character_appearances. Not timelines
or settings (those are per-installation, not per-session changes).

**Alternative (trigger-based):** `AFTER INSERT / UPDATE / BEFORE DELETE` triggers write
`(table, row_id, op, ts)` rows to a `change_log` table. Higher write overhead, richer
intra-session granularity (every individual edit recorded, not just net result). Prefer the
snapshot diff approach unless replay fidelity becomes important. — *Not taken; the snapshot diff
shipped.*

### Import collision screen

When applying a session changes file, detect rows where `op=update` or `op=delete` and the
local copy was also modified since the session export timestamp. Present a simple side-by-side
comparison (incoming vs local) with per-item radio buttons: **Keep incoming / Keep local /
Skip**. Default: keep incoming (last write wins). A "Select all incoming" / "Select all local"
bulk toggle keeps the flow fast for users who just want to accept everything.

This screen applies equally to any future import path that involves per-item merging (not just
session changes).

**Built as `SessionChangesImportModal.vue`.** Every row carries a pair of checkbox-styled radios,
**Incoming** / **Local**, defaulting to Incoming, plus *Take incoming for all* / *Keep local for
all* at the top and a running tally. The side-by-side grid only appears on the rows that collide —
elsewhere there is nothing to compare — and the fields that actually differ are highlighted.

The choice is offered even on a row this copy does not have, because `Apply` treats
`decisions[id] == "local"` as `Kept++; continue;` for *any* op: "Local" on an incoming insert means
"do not add it", which is a real choice, not a no-op. Under each row a sentence spells out what the
current pick does (“Overwrite my version with theirs” / “Leave it out — nothing is added here”),
and a short block above defines the two words, because *incoming* and *local* mean nothing to a
writer. Reached from the database menu on the landing page: **Import Changes**.

The matching export is a **tab** on the existing Export dialog (`ExportTimelineModal.vue`), reached
from a new export button on the timeline's activity strip, just above the `?`. The *My work* tab
lists the days newest first with each day's counts; the ticks are the single source of truth and
the two `<input type="date">` boxes and the *Everything since the last export on …* / *All of it*
buttons only rewrite them. Under the list are the merged counts and titles — what the file will
actually contain — recomputed whenever the selection changes. Nothing is written until Export.

---

## [BL-35] Proper versioning

**Status:** Done. One version number, propagated by `release.ps1` to `StoryTimelineMk2.csproj`
(`Version` / `AssemblyVersion` / `FileVersion`), `app.manifest`, `Frontend/package.json` and
`Installer/InstallerContext.cs`. The frontend reads `__APP_VERSION__` (Vite define from
`package.json`), the update checker reads the assembly version. See `RELEASING.md`.

Establish a single version source of truth for the application. Currently no version number
is defined anywhere — the csproj has no `<Version>` and the frontend has no version field.

### Proposed approach

- Set `<Version>`, `<AssemblyVersion>`, and `<FileVersion>` in `StoryTimelineMk2.csproj`.
- Expose the version to the frontend via a bridge action (`GetAppVersion`) or by injecting it
  into the WebView2 environment at startup as a meta tag / window global.
- The version string should follow semver (`MAJOR.MINOR.PATCH`). Start at `1.0.0`.
- CI / release workflow (if added later) can bump the patch automatically on each build.

> The csproj version fields map directly to Windows file properties (right-click → Properties
> → Details) and to the assembly's `AssemblyInformationalVersion`. A single set-and-forget
> change; no runtime complexity. The bridge exposure is needed so the About modal (BL-37) can
> display it without hardcoding.

---

## [BL-36] Rename output executable

**Status:** Done. `<AssemblyName>StoryTimeline</AssemblyName>` set in `.csproj`; `<RootNamespace>StoryTimelineMk2</RootNamespace>` preserved so existing C# namespaces are unchanged. Output exe is now `StoryTimeline.exe`.

The published executable is currently named `StoryTimelineMk2.exe` — a development codename,
not a user-facing product name. Rename to something presentable (e.g. `StoryTimeline.exe`).

### Rename changes required

- Set `<AssemblyName>StoryTimeline</AssemblyName>` in the `.csproj`. This controls the output
  `.exe` / `.dll` name without renaming the project or any source files.
- Update `BUILD.md` to reflect the new binary name.
- Check that `AppConfig` or any path that references the exe name by string is updated.

> `<AssemblyName>` and the csproj filename / folder name are independent. The project can stay
> in its current folder under its current `.csproj` name while the output binary uses a cleaner
> name. No source files need to move.

---

## [BL-37] Application manifest — product identity

**Status:** Done. `app.manifest` created with Per-Monitor V2 DPI awareness, `asInvoker` UAC, and Windows 10 compatibility GUID. `<Product>Story Timeline</Product>` set in `.csproj`. Remaining optional fields (`Company`, `Copyright`, `Description`, `NeutralLanguage`) not yet set.

Set up the Windows application manifest and assembly attributes so the app presents with a
proper product name, company/creator, copyright notice, and description in all the standard
places (Windows file properties, Task Manager, Add/Remove Programs, UAC prompt).

### Manifest changes required

- In the `.csproj`, populate: `<Product>`, `<Company>`, `<Copyright>`, `<Description>`,
  `<NeutralLanguage>`.
- Confirm `<ApplicationManifest>` points to (or generates) a manifest that declares:
  - `dpiAware` / `dpiAwareness` (already set, but worth verifying in context of the manifest).
  - `requestedExecutionLevel` as `asInvoker` (no UAC elevation).
- Optionally add a `[assembly: AssemblyProduct(...)]` etc. in `Program.cs` if the csproj
  properties alone don't flow through to the manifest.

> These are purely metadata changes — no runtime behaviour is affected. Payoff: the app looks
> professional in file properties, Task Manager shows "StoryTimeline" not the exe path, and
> any future installer / MSIX packaging picks up the metadata automatically.

---

## [BL-38] Help and About system

**Status:** Done. `?` button at the bottom of the activity strip opens a Help / About flyout
(`TimelineActivityStrip.vue`). `HelpModal.vue` is the simplified single-page help (navigation,
items, filters, calendar, time breaks, import/export, keyboard shortcuts); `AboutModal.vue` shows
the version (`__APP_VERSION__`), art credit and "Check for updates". Both are Vue modals rather
than a separate `f_Help` window; the full manual remains BL-34.
Since the 1.2.0 timeline-window redesign (2026-10-01) the button is labelled **Help** and its
flyout has three rows: Help, Keyboard shortcuts and About Story Timeline.

A `?` button at the bottom of the left activity strip opens a small submenu with two items:
**Help** and **About**.

### Help window

A dedicated WebView2 window (`f_Help.cs`) showing in-app documentation. See BL-34 for the
full specification. For an initial implementation, a simplified single-page version is
acceptable: one scrollable page covering the main concepts (timeline, items, calendar, LOD,
panning, filters) with a search bar.

### About modal

A Vue modal (not a new WinForms window) overlaid on the main window. Content:

- App name and version (fetched from BL-35's `GetAppVersion` bridge action, or from the
  version string injected at startup).
- Creator / author name.
- A one-sentence description.
- Build date (optional).
- Links: GitHub repo (if public), bug report.
- A small version of the app icon (BL-23).

### Activity strip button

- Icon: `?` rendered as a Phosphor `PhQuestion` component (it represents an app section, so
  Phosphor per the icon convention).
- Positioned at the bottom of the left strip, separated from the feature icons by a divider.
- Click opens a small popover menu anchored to the button with two items: "Help" and "About".

> The About modal is entirely frontend — no backend call needed if the version is injected at
> startup. The Help window reuses the existing WebView2 infrastructure; it's a new
> `BorderlessFormBase` subclass with its own entry point (`help.html`).

---

## [BL-39] Extended keyboard shortcuts

**Status:** Done for 1.0.3 (2026-09-20); `R` landed with BL-66 step 1. Shipped as designed with
two deviations: the type picker's Note key is `O` (`N` = last type, `P` = Period), and the pan
speed setting lives in Timeline settings → **General** next to the mouse pan settings
(`settings.keyboard_pan_speed`, migration 7). Also added: the `?` flyout's Shortcuts entry, F1 /
F2 in the edit and both calendar windows, title autofocus on open, and Ctrl+Z actually wired
(it was documented in Help but never implemented). Power-user set still empty.
Since the 1.2.0 timeline-window redesign (2026-10-01): `M` is **Reading view** (the old mini
mode), `Ctrl+Shift+A` opens the header's ⋯ menu (the old actions menu), and the sidebar, the
⋯ menu and the keys all run through one `commands` table in `TimelineApp.vue`, so a button and
its key cannot do different things. Every key in the table below still works. New on 2026-10-02:
`Shift+P` shows or hides the panels, which left the sidebar for the ⋯ menu.

**Remapping done for 1.1.0 (2026-09-22).** `Shortcut.fixed` marks the conventions the user cannot
take away (Esc, Enter, Ctrl+S, Ctrl+Enter, F1 / F2 / F10 / F11, arrows, Tab, Ctrl+Z); everything
else is remappable. `keysOf(s)` resolves a shortcut to its chords, an override replacing every
default chord; `conflictOf` and `rejectChord` validate a new one. Overrides are keyed
`` `${context}:${id}` `` — `id` alone is not unique (`help`, `save`, `shortcuts` repeat) — and
`utils/shortcutOverrides.ts` stores the whole table as one JSON blob under the misc setting
`shortcut_overrides` at timeline 0, so nothing changed on the C# side. `useShortcuts` builds its
lookup table in a `computed`, so a remap is live on the next key press without a reload. The
Shortcuts modal grew a **Customise…** mode: click a row, press the chord, Backspace restores the
default, Esc cancels the capture — the capture listener is capture-phase with
`stopImmediatePropagation()` so Esc does not reach `BaseModal` and close the list. The type
picker's letters come from the registry entries `pickEvent` / `pickPeriod` / `pickAge` /
`pickPicture` / `pickNote`, with 1–5 always working as a fallback, and the "repeat last type"
key follows whatever `addItem` is mapped to.

Common timeline actions should have keyboard shortcuts so power users never need to reach for
the mouse for routine operations.

### Architecture — fixed keys now, user-remappable later

- `utils/shortcuts.ts` is the single registry: `{ id, keys, group, label, context, inInputs? }`
  per shortcut (`keys` is a normalised chord such as `Ctrl+Shift+S`, `F2`, `ArrowLeft`).
- Each window calls `useShortcuts(context, handlers)`: one `keydown` listener that normalises
  the chord, looks it up, applies the focus rule and calls `handlers[id]`. Handlers are the
  functions that already exist (`store.lodZoomIn`, `toggleMiniMode`, `showSettings = true` …).
- The **Shortcuts** modal (F2, and the third entry in the `?` flyout beside Help / About)
  renders straight from the registry, grouped, so it can never drift from what fires.
- Done in 1.1.0: the registry's `keys` are the defaults, user overrides live in app settings
  (`shortcut_overrides`, timeline 0), and the same modal grew an edit mode. No handler changes.

### Focus rules

- While an input / textarea / select / contenteditable has focus only Ctrl/Alt chords and
  F-keys fire; bare letters, digits, Space and arrows belong to the field.
- `Esc` in a field blurs it (next key is a timeline shortcut again); elsewhere it closes the
  topmost modal / menu as today.
- While a modal is open, timeline shortcuts are off except `Esc` (`useModalGuard` keeps a stack;
  see BL-71 for why it is a stack and not a counter).

### Shortcuts

**Timeline window**

| Group | Shortcut | Action |
| ----- | -------- | ------ |
| Navigation | `←` / `→` | pan at a constant pace while held (setting: Timeline settings → General → Keyboard Pan Speed, px/s) |
| | `Shift+←` / `Shift+→` | pan 3× faster |
| | `↑` / `↓` | forward / back one tick (same code as the wheel) |
| | `Shift+↑` / `Shift+↓` | forward / back one year (same as Shift+wheel) |
| | `+` / `-` | zoom in / out one LOD |
| | `Home` / `End` | jump to the timeline start / end boundary if the timeline has them, otherwise to the first / last item |
| | `G` | focus the jump-to-year box |
| Items | `N` | new item — opens the type picker (see flow below) |
| | `Shift+N` | new item of the last used type, no picker |
| | `Ctrl+Z` | undo last deletion (was documented, now implemented) |
| Panels / windows | `F` | filter panel |
| | `T` | tags |
| | `Y` | year calendar |
| | `M` | mini mode (Reading view since the redesign) |
| | `Shift+P` | panels — gallery, notes and contents (added 2026-10-02) |
| | `Shift+M` | mass add items |
| | `R` | open a reference timeline (BL-66 step 1 — done) |
| | `Ctrl+,` | timeline settings |
| | `Ctrl+Shift+A` | actions menu (the ⋯ menu since the redesign) |
| App | `F1` / `F2` | Help / Shortcuts |
| | `F10` / `F11` | custom scaling / fullscreen (exist) |
| | `Esc` | close / blur |

**Edit item window**

| Shortcut | Action |
| -------- | ------ |
| `Ctrl+S` | save and close (exists); `Ctrl+Enter` inside a text field does the same |
| `Esc` | cancel (exists) |
| `Tab` power path | title → description → end date (Period / Age only) → tags; Shift+Tab reverses it; after tags Tab follows normal order |
| `F1` / `F2` | Help / Shortcuts (also from the calendar windows) |

### Streamlined add flow

`N` opens a small type picker (Event / Period / Age / Picture / Note, canvas-menu order) with key
hints: `1`–`5` or `E P A I O` (Note is `O`); `N` again = last used type; `Esc` cancels. The choice opens the
edit window through the existing `OpenAddEditItemWindow` with `typeId`, `year` = current NOW
year and `granularity` = current LOD. The title is focused and selected on open, the Tab power
path leads through the fields that matter, `Ctrl+S` saves and closes, focus returns to the
timeline (1.0.3 fix). `Shift+N` skips the picker. The last type is remembered per session.

Space was rejected as the add key: it re-fires whichever button last had focus and every
checkbox / button would need guarding.

### Power-user set

A second, larger tier of shortcuts for power users, on top of the table above. List to be
filled in as they come up (2026-09-19):

- _(none yet)_

---

## [BL-40] Force item side (above / below the timeline)

**Status:** Done (1.0.3). `items.placement` (migration 2, `0` auto / `1` above / `2` below);
`ItemRepo.SaveItemFull` picks the emptier side whenever it receives `0` (new items, and items set
back to Auto), `renderItems` honours `Placement` before the parity fallback, and the Edit Item
window has an Auto / Above / Below segmented toggle next to Importance (hidden for ages, bookmarks,
characters and boundaries).

Originally an item's side was `ItemIndex % 2` (`TimelineCanvas.vue` → `isAboveLine`), i.e. creation
order decided it and the user had no say. Add a per-item placement setting: **Auto** (current
behaviour), **Above**, **Below**.

- ~~New `items.placement` column (schema migration, `0 = auto, 1 = above, 2 = below`), exposed on
  `TimelineItem`~~ — done, including the Edit Item toggle. `0` means "pick again on save": "Auto"
  in the UI sends `0` and the backend chooses the emptier side.
- ~~`renderItems` reads it before the parity fallback~~ — done; lane packing (`getAssignedLane`) is
  unchanged — the forced side just fixes `isAboveLine`.
- Mini mode ignores it (pins have no side).

---

## [BL-43] Shrink / hide the timeline title header

**Status:** Done (1.0.3). "Title Header" select (Full / Compact / Hidden) in the timeline settings
modal's Window section, stored in `settings.header_mode` (migration 3) and saved through the
existing `SaveSettings` action. Compact is a single small left-aligned title line; Hidden removes
the strip (the window title bar still shows the title).
Since the 1.2.0 timeline-window redesign (2026-10-01, looks settled 2026-10-02) the select reads
**Toolbar Title**, with the same `header_mode` values. *Title and author* is the old header: the
big centred title with the author under it. *Title only* is a slim 48 px bar with the title at the
left. *Hidden* is a 40 px bar holding only ⋯, which cannot go because it is the menu.

`#timeline-header` (`TimelineApp.vue`) takes a fixed strip at the top of the timeline window for
the title, author and color strip. Add a compact mode (single line, smaller type) and a way to
hide it entirely, persisted per timeline in `settings` like `timeline_minimised` (BL-32). A
hidden header should still expose the title somewhere (window title bar already has it).

---

## [BL-45] Mass add items

**Status:** Done (1.0.3). `components/MassAddItemsModal.vue`, opened from the activity strip
(`PhListPlus`, `open-mass-add`). Type is a 4-way segmented toggle (Event / Period / Age / Note);
Period and Age get a To-year stepper that follows From + 1 until touched. Reversed years are
swapped, equal years become a one-year range. Remember year is on by default; Shift + / Shift −
step the year from anywhere in the modal (title box included). Queued rows are clickable to edit
(Add → Update, plus Cancel). Finished saves sequentially through the existing `SaveItem` with the
edit window's new-item defaults, then reloads the timeline; a failed save keeps the unsaved rows
listed and shows the error. Closing with unsaved rows asks first via `ConfirmModal`.
Since the 1.2.0 timeline-window redesign (2026-10-01) it opens from the toolbar's ⋯ → **Add many
items…** (still `Shift+M`); the strip no longer carries it.

New side-panel entry opening a small **"Mass add items"** modal. Left side: title, type and a
Year / from–to input. Each *Add* pushes the item onto a list on the right; the user keeps adding
until they press *Finished*, at which point all listed items are saved to the timeline in one go.

- Type persists between adds; changing it is remembered for the next item.
- Start year persists when a **Remember year** checkbox is on, with a `[-] [ YEAR ] [+]` stepper for
  quick adjustment.
- Items in the right-hand list should be removable before finishing.

---

## [BL-46] Collapsible "Memorable days" section

**Status:** Done (1.0.3). The section collapses via `toggleCollapse('memdays')` with an entry count
badge while collapsed. The per-day cards moved out of the section into
`components/MemorableDaysModal.vue` (list on the left, color / name / type / picker on the right,
live edits, Add Day / Delete / Close); the section body is a row of color-dot chips (click = open
the modal on that day) plus **Manage days…**.

The Memorable Days list in the calendar editor (`CalendarApp.vue`) grows with the calendar and
pushes everything below it down. Make the section collapsible like the editor's other sections
(`toggleCollapse`), with the count shown while collapsed. A full-calendar view of all memorable
days is BL-63.

---

## [BL-47] Filter rules cannot be deleted

**Status:** Done (1.0.3). While the filter setup modal is open every chip shows a red `X` that
deletes the rule (`removeRule` → `store.deleteFilterRule`); with it closed the `X` is the old
deactivate control on active chips only. Presets keep their own rule snapshots, so a deleted rule
never breaks a preset.

Once a filter chip exists there is no way to remove it. `TimelineFilterPanel.vue` has
`removeRule()` → `store.deleteFilterRule()` but nothing in the template calls it: the chip's `X`
(`.chip-remove`) only appears on active chips and merely sets the state back to neutral.

- Add a real delete affordance — e.g. `X` on neutral chips deletes, or a trash action in the
  chip's context / the filter setup modal — and keep "deactivate" on active chips.
- Presets referencing a deleted rule must still load (drop the missing rule silently or rebuild
  it from the preset's stored rule data).

---

## [BL-48] Calendar editor LOD auto-sync re-adds removed levels, out of order

**Status:** Done (1.0.3). `syncLodStepFractions()` keeps a set of levels the saved profile lacks
(seeded on load: SEASONS / MONTHS / WEEKS that the year definition would want but the profile
does not have) and never re-adds those; a level it does add is inserted at its place in
step-fraction order instead of appended. Profiles already saved out of order are left as they are
(items store the LOD *index*) — use the editor's sort button if wanted.

Two reported symptoms, one cause in `CalendarApp.vue`:

1. Remove an LOD level in the calendar editor, save, reopen → the level is back.
2. A calendar whose LOD list reads MILLENNIA, CENTURIES, DECADES, YEARS, MONTHS, WEEKS, SEASONS;
   the edit window's Date Granularity dropdown shows that order and "Months" behaves like weeks.

`syncLodStepFractions()` runs from a deep watcher on months / seasons / weeks / year length whenever
`lodManuallyEdited` is false. That flag is session-only and starts false, so on **load**
`parseYearDefinition()` triggers the watcher and the sync re-adds every missing SEASONS / MONTHS /
WEEKS row. Re-added rows are `push`ed to the **end** and then re-indexed sequentially, which is
why SEASONS lands after WEEKS. `CreationGranularity` is the LOD *index*, so a mis-ordered profile
shifts what every granularity means.

Fix (one place): do not auto-sync during load (only on user edits), and when the sync does add a
row, insert it sorted by `stepFraction` descending (the manual sort at line ~55 already does this)
before re-indexing. Then decide what to do with profiles already saved out of order — re-sorting
changes indices, and items store the index, so a repair must remap `creation_granularity` too.

---

## [BL-49] Most common tags in the add/edit item window

**Status:** Done (1.0.3). `TagRepo.GetTopTags(timelineId, limit)` (usage desc, name asc, scoped
to the timeline) behind a `GetTopTags` bridge action; `EditItem.vue` renders up to 8 as dashed
"+ tag" chips under the tag input, minus tags already on the item. Replaced the old on-focus
dropdown, which showed the first 8 tags alphabetically across all timelines.

Below the Tags section in `EditItem.vue`, show the N (≈8) most-used tags of the current timeline
as click-to-add chips, hiding ones already on the item. Backend: `TagRepo.GetAllWithUsage()`
already exists (Tags manager); scope it per timeline or add a `GetTopTags(timelineId, limit)`.

---

## [BL-50] Number inputs adjust with the mouse wheel when focused

**Status:** Done (1.0.3). `utils/numberInputStepping.ts` — one delegated `wheel` + `keydown`
listener per window (installed from every entry point) that calls the native `stepUp`/`stepDown`
on the focused number input, fires `input`/`change` so both `v-model` and `:value`+`@change`
react, and swallows the event. Arrow keys go through the same path (with `preventDefault`) so they
step deterministically — no code path that blocked the native arrow stepping was found, so the
report is covered rather than root-caused.

The `<input type="number">` fields (years, subticks, importance, settings values). Reported: some
of them — especially in the add/edit item window — step with neither the mouse wheel nor the
up/down arrow keys.

- Wheel: Chromium never steps a number input on wheel. When the input is focused, wheel up/down
  should step the value (respecting `step` / `min` / `max`) and swallow the event so the page /
  canvas behind does not scroll. One global directive applied to every number input, not
  per-component handlers.
- Arrow keys: these work natively, so find which inputs break them — candidates are fields bound
  with `:value` + `@change` (`LodDateInput.vue`), a `keydown` handler that prevents default, or
  inputs that are really `type="text"`.

---

## [BL-51] "Item Notes" — hidden per-item data

**Status:** Done (1.0.3). Migration step 6 adds `items.item_notes TEXT` (nullable);
`TimelineItem.ItemNotes` round-trips through `SaveItemFull`, timeline duplication and the
column-generic export/import. Edit window: its own collapsed **Item Notes** section below Images
(same collapsible pattern as Characters / Stories). Nothing renders it. Attachments can hang off
the same column/concept later.

A free-text field on items that is stored but never rendered on the canvas, data panel or view
modal: a place for the writer's own bookkeeping. New `items.item_notes TEXT` column (schema
migration), textarea in `EditItem.vue` (collapsed by default), included in copy / export /
import. Later: attachments (PDF and other documents) hang off the same concept — keep the field
name generic enough for that.

---

## [BL-52] Default LOD visibility for new items

**Status:** Done (1.0.3). Stored per timeline in `misc_settings` under `default_lod_mask`
(`utils/timelinePrefs.ts`, no migration). Timeline Settings → General → "New Items Visible At" is
a summary chip ("All levels" / "Years, Months" / "No levels") that opens
`components/LodMaskModal.vue` — a checklist with the full level names and All / None. The
three-letter `LodMaskToggles` stay in the edit window. The backend's new-item
stub in `HandleGetItemForEdit` carries the mask, so `EditItem.vue` picks it up the same way it
picks up the default color.

Timeline Settings gets a "New items are visible at" row of per-LOD toggles (same control as the
edit window's per-level toggles, BL-05). New items start with that mask instead of 255. Stored per
timeline (`misc_settings` or a `layout_settings`-independent timeline column — it is a timeline
preference, not a layout template value).

---

## [BL-54] Set the LOD visibility of every item in a timeline

**Status:** Done (1.0.3). `ItemRepo.SetLodMask(timelineId, mask)` (one `UPDATE`, all items of the
timeline) behind `SetTimelineItemsLodMask`. Two front ends: the Actions menu ("Set Visibility Of
All Items" — a **Set visibility…** button opens `LodMaskModal` in run-it-yourself mode, whose red
**Apply to N items** button does the update, then `store.loadTimelineData`) and
`__stl.setAllLodMask(levels)` for the console (BL-53 step 1), which takes level names.
Since the 1.2.0 timeline-window redesign (2026-10-01) the first front end is the toolbar's ⋯ →
**Visibility of all items…**, which opens `ItemVisibilityModal` (a wrapper around the same
`LodMaskModal`) directly and confirms with a toast: "Updated 42 items."

Power-user command (BL-53) — and possibly a Timeline Settings / actions-menu entry — that
rewrites `lod_visibility_mask` for all items of the current timeline to a given mask, e.g.
"years and weeks only". Bridge action `SetTimelineItemsLodMask(timelineId, mask)`, one `UPDATE`,
canvas reload afterwards. Confirm before applying — it overwrites per-item settings.

---

## [BL-55] Centered items — box centered on the stem

**Status:** Done (1.0.3). `items.centered` (migration 4) → `TimelineItem.Centered`, "Centered"
checkbox under the Side toggle in the edit window (events and notes only), and
`updateAbsolutePositions` takes a trailing `centered` flag: box at `anchorX - width/2`, no stem
offset, stem straight up/down. Lane packing needed no change — the event collision check was
already symmetric around the anchor.

Per-item option (next to the side toggle from BL-40) that centers the item box on its stem
instead of the default sideways offset. `renderItems` / `timelineNodes.ts` box x-position; lane
packing should account for the wider footprint on both sides of the stem.

---

## [BL-56] Quick edit — Shift+click opens the edit window

**Status:** Done (1.0.3). Both canvas click handlers (normal and mini mode) emit the existing
`itemClick` (→ `OpenAddEditItemWindow`) instead of `viewItem` when Shift is held. Listed in the
Help modal's editing and shortcut tables.

Shift+clicking an item on the canvas opens it in the edit window directly, skipping the
view modal / context menu. `TimelineCanvas.vue` click handler → `OpenAddEditItemWindow`. Document
in BL-39's shortcut table.

---

## [BL-57] Edit window title-bar X skips the discard guard

**Status:** Done (1.0.3). `WindowTitleBar` takes an optional `closeHandler` prop; `EditItem.vue`
passes `requestClose`, so the X now asks "Discard changes?" like Cancel / Escape / WinForms X.

The 1.0.2 "Discard changes?" guard covers Cancel, Escape and the WinForms close path
(`OnFormClosing` → `CloseRequested` push), but the X in the Vue title bar (`WindowTitleBar.vue`
`close()` → `BackendAPI.WindowClose()`) goes straight to `ConfirmedClose()` and never asks.

Fix: let the title bar defer the close to the page — e.g. an optional `beforeClose` prop /
`close-request` event that `EditItem.vue` routes into `requestClose()`; other windows keep the
direct close.

---

## [BL-59] Calendar export / import

**Status:** Done (1.0.3). `Database/CalendarExporter.cs` (`ToJson` / `Import`) behind
`ExportCalendar` / `ImportCalendar` (native file dialogs). File: `{ format: "storytimeline-calendar",
version: 1, name…, yearDefinition: {…}, lodProfile: { name, profile: […] } }` with the nested JSON
inlined. Manager: per-row **Export** + footer **Import Calendar** (new ids, name kept, collision
reported in the notice line). Editor: **Export** in the header exports the on-screen state (validated
like Save). Import into the editor form was skipped — the manager's import covers it.

Export a calendar (year definition, LOD profile, memorable days) to a single JSON file and import
one from a file, so writers working on the same world can share it. Entry points in the calendar
manager (`CalendarManagerModal.vue`) and the calendar editor window. Import creates a new
calendar (new id) — never overwrites — and reports name collisions.

---

## [BL-61] Picture items — optional title on the timeline

**Status:** Done (1.0.3). Per-item: `items.show_title` (migration 5) → `TimelineItem.ShowTitle`,
"Show title" checkbox in the edit window for pictures. `buildNode` takes a trailing `showTitle`
and adds a `Konva.Label` (translucent tag + text) that `updateAbsolutePositions` pins to the
bottom edge of the image — footprint unchanged, so lane packing is untouched.

Picture-type items (`TypeId` 4) render only the image on the canvas. Add a per-item (or
per-layout) option to show the title as well, like event boxes do. `timelineNodes.ts` picture
node builder + edit window checkbox.

---

## [BL-62] Configurable color swatches

**Status:** Done (1.0.3). `utils/timelinePrefs.ts` — 12 hex strings stored per timeline in
`misc_settings` under `color_swatches` (existing `Get/SetMiscSetting` bridge, no migration);
malformed values fall back to the defaults. Timeline Settings → General shows a chip of 12 color
dots that opens `components/SwatchEditorModal.vue` (12 pickers, Reset to defaults, Cancel / Apply);
`EditItem.vue` loads them per timeline. The filter color rule builds its palette from the colors
actually in use (`store.allTimelineColors`), not these 12, so it was left alone.

The 12 quick-pick colors in the edit window (`COLOR_PALETTE` in `EditItem.vue`) are hardcoded.
Add a "Color swatches" row to Timeline Settings — 12 color pickers with a "reset to defaults"
button — stored per timeline, and have `EditItem.vue` read them from the timeline instead of the
constant. Also used by any other palette that shows the same 12 (filter color rule).

---

## [BL-64] Taller description box in the edit item window

**Status:** Done (1.0.3). The Description textarea in `EditItem.vue` is `rows="7"` (~130 px);
still resizable.

---

## [BL-65] Data panel keeps multi-line whitespace

**Status:** Done (1.0.3). `white-space: pre-wrap` on the four description / content classes in
`TimelineDataPanel.vue`.

`TimelineDataPanel.vue` renders `item.Description` / `item.Content` in plain `div`s, so line
breaks and indentation collapse. Add `white-space: pre-wrap` to `.data-age-desc`,
`.data-period-desc`, `.data-item-desc` and `.data-item-content` (the view modal and notes panel
already do this).

---
## [BL-67] Cross-platform data layer

**Status:** Done (2026-09-21). `StoryTimeline.Data/` is a plain `net10.0` class library holding the
whole `Database/` tree plus `Logger` and `AppConfig`; the WinForms project references it and both
build with zero warnings. The five host couplings are resolved:

- Thumbnails run on SkiaSharp (`MediaRepo.WriteThumb`), covered by `MediaRepoThumbTests`. WebP now
  thumbnails too — the skip existed only because GDI+ had no decoder.
- `StatsDbInitializer` uses `AppContext.BaseDirectory` instead of `Application.StartupPath`.
- A failed config read raises `AppConfig.OnLoadError`; `Program.cs` supplies the MessageBox.
- The import file dialog moved to the host as `Database/DatabaseImportUI.cs`; `DatabaseImporter.Import`
  stayed in the library.
- `SchemaMigrator` reads `AppInfo.Version` (entry assembly) rather than the host's `UpdateChecker`,
  which now delegates to it.

382 .NET tests pass and the app boots and migrates a fresh database unchanged. Left for BL-68:
`SkiaSharp.NativeAssets.Linux` / `.macOS` once a non-Windows publish exists.

Move `Database/` out of the WinForms project into a class library targeting plain `net10.0` (no
`-windows`), so the same repositories run on macOS and Linux. The layer is ~5,600 LOC and only two
files are OS-bound:

- `Database/MediaRepo.cs` — `System.Drawing.Drawing2D` / `.Imaging` for thumbnailing. Replace with
  ImageSharp or SkiaSharp (both cross-platform and AGPL-compatible).
- `Database/StatsDbInitializer.cs:10` — `Application.StartupPath` → `AppContext.BaseDirectory`.

Dapper and Microsoft.Data.Sqlite are already cross-platform; SQLitePCLRaw ships its native bundle
per-RID, so a self-contained publish per platform covers it.

> **Aside:** do this first and alone. It is a mechanical move with `StoryTimelineMk2.Tests` behind
> it, so it can land and be verified before any server work starts — the WinForms app keeps
> referencing the library and should not notice the difference.

---

## [BL-68] Local server + browser build (Mac / Linux support)

**Status:** Done for 1.1.0 (2026-09-22). Design pass done (2026-09-21) — decisions, measured action split and
phases below. **Phases 1 to 4 done**; phase 5 (browser fit-and-finish) started 2026-09-22 and
closed its audit list on the same day. The macOS artifact has been run on the target Mac, and
every release is checked there before it is published. A browser now reaches every screen, not
just the data-only ones: windows open as pop-ups, file dialogs as `<input type="file">`, exports
as downloads, and a release now produces a self-contained server for Windows, Linux and both
kinds of Mac.

Ship a second host: an ASP.NET Core binary the user runs locally that serves the built SPA and
answers the same action names the WebView2 bridge answers today. Data stays on the user's machine
— this is not hosted SaaS. Driver: a $99/yr Apple developer certificate is not affordable, so a
native Mac build is out.

### Decisions (2026-09-21)

- **Scope: Mac and Linux only.** Windows keeps the WinForms + WebView2 app unchanged, so the
  platform that has users carries no regression risk, and a host-bound feature may simply hide in
  the browser instead of needing a full substitute.
- **Transport: one WebSocket at `/bridge`.** Every handler already writes to a sink
  (`ReplyToVue` → `Post` → `PostWebMessageAsJson`), and `StatsService` already keeps a weak-ref
  registry of live WebViews to broadcast achievements to — so "a client registry with
  `Post(object)`" is the shape the code already has, and that is a WebSocket hub. Swapping
  `postMessage` for `ws.send` and the message listener for `ws.onmessage` leaves the correlation
  map, the 30s timeout and the unprompted-push branch in `api.ts` untouched. Per-action HTTP would
  need request/response reshaping *plus* a second channel for pushes. Bytes stay on plain HTTP:
  `POST /upload`, `GET /download/{token}`, `GET /media/*`.
- **Binding: loopback only (127.0.0.1), no auth.** Nothing on the LAN can reach it, so there is
  nothing to log in to.
- **Packaging: self-contained per RID** (osx-arm64, osx-x64, linux-x64). No prerequisite install,
  at roughly 90–110 MB per download before compression — bigger than the Windows offline
  installer, and that is accepted.
- **Windows: `window.open`.** The five Vite entry points already carry their state in query
  strings. In-page panels are a later item if the popup model proves annoying in practice.
- **macOS: shipped unsigned, quarantine cleared by hand (2026-09-21).** A binary downloaded
  through a browser carries `com.apple.quarantine`, and macOS refuses it with "the developer
  cannot be verified" until it is notarized — which needs the same $99/yr Apple account this
  whole item exists to avoid. Exactly one person will run the Mac build, so they clear it with
  `xattr -dr com.apple.quarantine <file>` and the install notes say so. No Apple account, no
  notarization, no `.app` bundle. Revisit only if the app is ever sold.

### Action split (measured)

63 of the 94 actions are pure data and port unchanged. The 31 host-bound ones are six problems,
not one:

| Group | Actions | Browser substitute |
|---|---|---|
| Window chrome | `WindowMinimize` / `MaximizeRestore` / `GetMaximized` / `Close` / `StartDrag` / `SetTopMost`, `ToggleFullscreen`, `ToggleCustomScaling` | Custom title bar hidden; Fullscreen API; CSS `zoom` for custom scaling; topmost drops |
| Open a window | `OpenTimeline`, `OpenAddEditItemWindow`, `OpenCalendarEditorWindow`, `OpenYearCalendarWindow` | `window.open` on the matching entry point, same query string the form builds |
| File in | `AddImageToItem`, `ImportCalendar`, `BrowseAndPreviewImport`, `BrowseAndPreviewTimelineImport`, `ExecuteImportDB` | `<input type="file">` → upload → the *existing* path-taking handler runs unchanged |
| File out | `ExportTimeline`, `ExportCalendar`, `ExportFullDB` | Write the temp file server-side, reply with a download URL |
| Folder / shell | `BrowseDataFolder`, `OpenDataFolder`, `OpenBackupsFolder`, `OpenExternalUrl` | `OpenExternalUrl` → `window.open`; the three folder actions have no browser equivalent and hide |
| Fonts / updater | `GetSystemFonts`, `CheckForUpdates`, `SkipVersion` | `SKFontManager.Default.FontFamilies` — Skia already ships from BL-67. The update *check* is portable HTTP; only installing is not |

Five more are mixed — `SaveItem`, `SaveSettings`, `SaveChromeTheme`, `ToggleCustomScaling` and
`SetCalendarYear` do real data work plus one host side-effect (`SaveChromeTheme` saves the config,
then repaints every `BorderlessFormBase`). Each splits cleanly; the side-effect is a no-op on the
server.

### Phases

1. **Shared bridge core.** ✅ Done (2026-09-21). `StoryTimeline.Data/Bridge/` now holds
   `IBridgeChannel`, `BridgeHub` and `DataActions` — 57 handlers (798 lines) moved verbatim out of
   `MessageRouter`, which keeps the 37 that need a window, a dialog or a shell and tries
   `_data.TryHandle(message)` first. `Post` is gone: replies and pushes both go through
   `Bridge/WebViewChannel.cs`, and `StatsService` broadcasts achievements through `BridgeHub`
   instead of its own WebView list. Two host hooks were needed — `DataActions.SystemPrefersDark`
   (a registry read, wired in `Program.cs`) and `SaveItemPayload`, which stayed with the still
   host-bound `SaveItem`. No user-visible change. 396 .NET tests pass, 14 of them new
   (`StoryTimelineMk2.Tests/Bridge/`): hub register/dedupe/unregister/weak-ref/dead-channel
   behaviour, all 57 data actions still dispatched, all 37 host actions still refused, and
   round-trips through a fake channel.
2. **Server host.** ✅ Done (2026-09-21). `StoryTimeline.Server` (`Microsoft.NET.Sdk.Web`,
   `net10.0`) binds 127.0.0.1 only and serves the built SPA, `/media` and a `/bridge` WebSocket
   that hands each message to the phase-1 `DataActions`. One `BridgeSession` per open page:
   an unbounded outbox drains to the socket (a WebSocket allows one send at a time), messages
   are handled in order, and a host-only action answers `{status:"error"}` rather than leaving
   the page's promise to time out. `api.ts` picks its transport at load — WebView2 when
   `window.chrome.webview` exists, the WebSocket otherwise — and rejects everything in flight
   when that socket closes. `release.ps1 -Dev` now publishes `release\dev\win\` (WinForms) and
   `release\dev\web\` (server + `wwwroot`). 416 .NET tests pass, 20 of them new
   (`StoryTimelineMk2.Tests/Server/`: arg parsing, SPA resolution, a real Kestrel on a real
   socket answering a real `ClientWebSocket`), plus 546 frontend tests, 6 of them new
   (`src/test/bridge/transport.test.ts`).
3. **Browser substitutes.** ✅ Done (2026-09-21). `Frontend/src/bridge/browserHost.ts` is the
   browser's stand-in for the WinForms host: one table keyed by the same 25 action names, which
   `api.ts` consults before anything reaches the socket. Windows become named `window.open`
   pop-ups on the matching entry point with the query string the form builds (and a re-open
   steers the window already there, the way the host reuses its form); window chrome becomes the
   Fullscreen API plus no-ops for minimise, drag and topmost; file dialogs become a hidden
   `<input type="file">` whose file goes to `POST /upload` and comes back as a path the existing
   handler reads unchanged; exports become `POST /export` plus an `<a download>`; fonts come from
   `queryLocalFonts()` with a web-safe fallback when the user has not granted it; `OpenExternalUrl`
   is a tab and the three folder actions report the path instead. Cross-window pushes
   (`CalendarsChanged`, `SetCalendarYear`, `YearCalendarClosed`) travel by `window.postMessage`.
   Components now subscribe to pushes through the new `BackendAPI.onHostMessage()` rather than
   `chrome.webview` directly — `TimelineApp.vue` did that unguarded, which threw on mount and was
   why a browser showed little past the splash screen. 15 actions that needed no window, or only
   a hook back into one, moved from the host half to `DataActions` along the way. 420 .NET tests
   and 547 frontend tests pass, 18 of them new (`src/test/bridge/browserHost.test.ts`, upload and
   export endpoints in `Server/BridgeServerTests.cs`).
   The `mediaUrl()` helper came forward into phase 2 (`Frontend/src/utils/mediaUrl.ts`, 10 call
   sites across 7 files) — without it every image in the browser build points at a virtual host
   that only WebView2 serves, which would have made a phase-2 test look broken for the wrong
   reason.
4. **Done (2026-09-21; launcher and §13 link 2026-09-22).** `release.ps1` no longer
   hardcodes `-r win-x64`: `PublishServer` takes a RID and step 3 runs it for `win-x64`,
   `linux-x64`, `osx-arm64` and `osx-x64`, all cross-published from Windows with no Mac in the
   loop and no code change of any kind. A full release now emits eight artifacts instead of four;
   `-Dev` emits `win`, `web-win` and `web-linux` (no macOS, since it cannot be run here anyway).
   What the packaging pass settled:
   - **Nothing for macOS natives.** SkiaSharp 4.152.1 pulls `SkiaSharp.NativeAssets.macOS` in
     transitively, so `libSkiaSharp.dylib` resolves on its own. (Adding it by hand was a 2.x-era
     requirement and is not needed here.)
   - **Linux needed one package ref, now added.** The `linux-x64` restore resolved only
     `libe_sqlite3.so` — SkiaSharp ships transitive natives for macOS and Win32 only — so
     `MediaRepo`'s thumbnailing would have thrown `DllNotFoundException` at runtime while the
     build stayed green. `SkiaSharp.NativeAssets.Linux` 4.152.1 is now in
     `StoryTimeline.Data.csproj`.
   - **The executable bit takes two tars.** `.zip` cannot carry it, but `.tar.gz` alone does not
     solve it either: NTFS has no executable bit to record, and Windows' own bsdtar has no
     `--mode` to force one, so it writes 0644 and the binary will not start on the other side.
     Git for Windows' GNU tar does have `--mode`, but it reads `C:\` as a remote host without
     `--force-local` and has no `gzip` to shell out to. So GNU tar writes a plain `.tar` with
     `--mode=a+rx --owner=root:0 --group=root:0`, and bsdtar gzips it through its `@archive`
     syntax. Verified: entries come out `-rwxr-xr-x root/root`. This is the one place the release
     needs Git for Windows installed, and the script fails with that message if it is not.
   - **A start shortcut, not an auto-opening launcher (2026-09-22).** `PublishServer` now writes
     one next to the binary, so every call site — release and `-Dev` — gets it: *Start Story
     Timeline.command* on macOS (what Finder double-clicks), `start-story-timeline.sh` on Linux,
     *Start Story Timeline.cmd* on Windows. Each one `cd`s to its own folder and runs the server,
     which is all the user asked for; opening the browser on top of that (`open` / `xdg-open`) was
     deliberately left out. The scripts are written LF by a new `WriteLf` — a CRLF shebang reads as
     "bad interpreter" — and the tar's existing `--mode=a+rx` lands them executable.
   - **Source link done (2026-09-22).** About now carries a *source for v{version}* link to
     `github.com/WolfyD/StoryTimelineMk2/tree/v<version>`, the tag of the version actually running,
     which is what AGPL §13 asks of a program people reach over a network. It goes through
     `OpenExternalUrl`, so it is a shell open on the desktop and a tab in the browser.

   Paths already port: `AppConfig` and `Logger` go through
   `Environment.SpecialFolder.LocalApplicationData`, not `%LOCALAPPDATA%`.
5. **Browser fit-and-finish.** In progress (2026-09-22). The audit that opened this phase is in
   the 2026-09-22 session notes; what has landed so far:
   - **Ctrl+C now stops the server.** `/bridge` passed only `context.RequestAborted` to
     `BridgeSession.RunAsync`, and that token fires on client disconnect, never on shutdown — so
     an open tab kept its WebSocket in flight and Kestrel waited out the host's full 30s shutdown
     timeout. Measured at 30,041 ms before, under 1 s after. Fixed by linking
     `IHostApplicationLifetime.ApplicationStopping` into the token
     (`StoryTimeline.Server/ServerApp.cs`); regression test
     `BridgeServerTests.AnOpenPageDoesNotHoldUpShutdown` asserts shutdown-with-an-open-page
     finishes in under 5 s.
   - **The title bar knows which host it is in.** `WindowTitleBar.vue` drops pin / minimise /
     maximise in a browser (the tab does those) and shows instead the one control the page is
     missing: **Back** on a page that replaced the landing page, **×** on a pop-up — both routed
     through the existing `WindowClose` → `browserHost.closeWindow()`, which already tells those
     two cases apart. The desktop branch is untouched. Phosphor icons; 5 new tests.
   - **The window title is the tab title.** Nothing set `document.title` anywhere, so every
     browser tab read `Story Timeline` (or the file name). The same component now writes
     `<title> — Story Timeline` from its `title` prop, which every page already passes.
   - **Shortcuts are labelled the Mac way on a Mac.** `chordOf()` already folded `metaKey` into
     `Ctrl+`, so ⌘ chords always fired — only the labels lied. `utils/shortcuts.ts` now exports
     `IS_MAC` / `MOD` / `ALT` and `chordParts()` maps the modifiers to ⌘ / ⌥ / ⇧; the shortcuts
     list, Help, the notes placeholder, the scaling hint and the Save hint all go through them, so
     one file knows the key names. The shortcuts list also explains macOS's F-key hijacking.
   - **On-screen scroll controls** (`store.onScreenControls`, App settings → Appearance, off by
     default). Two round hold-to-scroll buttons over the canvas edges, driving the same rAF pan
     loop the arrow keys use — `startPan` was split into `panBy(dir, fast)` so there is still only
     one loop. Pointer capture on press, so a pointer that slides off a held button cannot leave it
     panning. The wrapper is `pointer-events: none`, so the canvas underneath is untouched.
   - **The pan speed sits next to the FPS counter**, editing the existing per-timeline
     `KeyboardPanSpeed` (clamped 50–5000) through a new `store.savePanSpeed()` — the settings modal
     still owns the same value, so the two cannot drift apart.
     Since the 1.2.0 timeline-window redesign (2026-10-01) that box is gone again: it was a
     second home for Keyboard Pan Speed, which stays in Timeline settings → General. The frame
     rate is opt-in now too (App settings → Performance → Show frame rate).
     Both new settings are app-wide and ride the existing `SetMiscSetting(key, value, 0)`
     key-value store, so **no C# changes were needed**.
   - **Low resource mode** (`store.lowResourceMode`, App settings → Performance, off by default).
     Named after JetBrains' Power Saver mode — deliberately not a judgement on the machine. Four
     gates, chosen for what actually costs frames on the 2020 Intel MacBook Air:
     1. the canvas layers are drawn at `pixelRatio` 1 instead of the display's (a Retina screen
        doubles both axes, so a frame pushes 4× the pixels) — by far the biggest win;
     2. `updateCursor()` returns early, so the marker that follows the pointer stops re-rendering
        a Vue overlay on every `mousemove`;
     3. `animateJumpToYear()` falls through to `jumpToYear()` — gated inside the canvas rather
        than at the call sites, so every caller gets it;
     4. a LOD change skips its tween, which re-packed lanes and redrew the grid every frame;
     plus the minimap is not rendered (it redrew its dynamic layer on every pan frame).
     The pixel ratio is set once the layers exist, so the setting needs the timeline window
     reopened — App Settings lives in the project-list window and the two have separate stores.
     Not done: `perfectDrawEnabled(false)` / `shadowForStrokeEnabled(false)`, which are per-shape
     and would mean touching every builder in `timelineNodes.ts`. Worth measuring against the FPS
     counter before paying for it.
   - **Simpler items in low resource mode** — `buildNode()` takes a trailing `lowRes` flag (a
     param, not a store import, so the util stays pure; two production call sites):
     1. `Konva.pixelRatio = 1` alongside the per-layer clamp. The clamp only covered the layers
        that existed at setup; `cache()` passes `Konva.pixelRatio` to the two offscreen canvases
        it allocates, so cached bitmaps were still 4× on a Retina screen. The global closes that
        and covers the minimap and mini-mode stages too.
     2. The item color is painted onto the event box's existing stroke (min width 2, so a
        zero-border layout still shows it) instead of a second `Konva.Rect` per item — events
        drop from 4 nodes to 3. `updateAbsolutePositions()` already guards on `elements.colorStrip`,
        so it needed no change.
     3. Hover is an instant 1.06× grow on the box and its label instead of the shadow-plus-`cache()`
        highlight, and Age/Period's `scaleY: 1.3` is set directly rather than tweened. The growth
        is anchored at the node's corner, not its centre: centring needs a position offset that
        `updateAbsolutePositions()` overwrites on the next pan frame. A picture's caption is not
        scaled — it hangs off the bottom edge rather than sharing the box's origin.
   - **The audit list is closed (2026-09-22).**
     - *`beforeunload` on the edit window.* A browser tab's own close, ⌘/Ctrl+W and Back never
       reached `requestClose()`, so an unsaved item went with them silently. `EditItem` now hangs
       the existing `isDirty()` off a `beforeunload` listener, registered on mount and removed on
       unmount, and only under `IS_BROWSER_HOST` (new export from `api.ts`) — the desktop host
       already routes its X through `requestClose()` and would just stack a second prompt.
     - *Ctrl+wheel double-acting.* Both wheel listeners — the Konva stage and
       `numberInputStepping` — acted on a wheel the host was already reading as zoom, so one
       gesture did two things. Both now ignore a wheel with Ctrl or ⌘ held, which also covers a
       Mac trackpad pinch (it arrives as `ctrlKey`).
     - *"Open in Explorer".* New `utils/platform.ts` owns `IS_MAC` (moved from `shortcuts.ts`,
       which re-exports it), `IS_WINDOWS` and `FILE_MANAGER` — Finder / Explorer / "your file
       manager". App settings' two folder buttons and the browser host's folder alert read it.
     - *The Windows-only fallback font list.* `WEB_SAFE_FONTS` offered Segoe UI and Calibri to a
       Mac that has neither. It is now a common set plus a per-platform one (Mac, Windows or the
       fontconfig/Liberation families on Linux) plus the generic CSS names. Only the fallback
       changed; `queryLocalFonts()` still wins where the user grants it.

---

## [BL-72] Ages and periods that run off the edge

**Status:** Done (2026-09-23), reopened and finished 2026-09-24 — see "What 2026-09-23 got wrong".

A user asked for spans that carry on into the past or the future without the timeline being
stretched to a year nobody means. `items.open_start` / `items.open_end` (migration 15) — two flags
rather than a direction enum, because "open at both ends" is a real answer and an enum would need
four values to say the same thing. Only ages and periods offer them (`hasOpenEnds` in `EditItem`,
type 2 or 3); everything else ignores the columns.

The open side draws a `Konva.Line` arrowhead — `placeOpenArrow` in `timelineNodes.ts` sets its
points and gradient endpoints in absolute stage coordinates, the way the portrait stems already do.

### What 2026-09-23 got wrong

Three things, all found by the user rather than by us, and worth keeping written down because two
of them were *decisions* we made on their behalf and one was a plain bug.

**The option was unreachable for ages.** `hasOpenEnds` was right — types 2 and 3 — but the `.row`
holding the two checkboxes was gated on `hasSide || hasStemBox || TypeId === 4`, and an age is none
of those. So a period offered the checkboxes and an age hid the whole row, which is why the user
reported the option as simply absent. `hasOpenEnds` is now in that `v-if` too. The lesson is dull
and repeatable: a new field's own `v-if` is not enough, the container's has to admit it.

**The fade was ours, not theirs.** The original ask said *optional* fade and we shipped it always
on, reasoning that a square arrowhead reads as a decoration. That reasoning still holds as a
default — the arrow is now solid, since an age whose end is merely undated still happened at full
strength — but "it trails off" is a claim about the story, and the writer is the one entitled to
make it. Hence `items.open_fade` (migration 18) and a third checkbox, shown only once a side is
actually open.

**The fade stopped at the arrow.** It now runs into the bar: half alpha at the point, full color a
year in, both on the head and on the bar itself. One gradient on each, sharing endpoints, rather
than a fade on the head meeting a solid bar at a seam. The head's is absolute and the bar's is in
the Rect's local space, because the box is the one shape here that carries a position — a mismatch
that cost half an hour the first time. A year is measured per item in `TimelineCanvas.yearPx`, not
assumed as a constant, so a hidden range between here and there does not skew it; below a pixel a
year it rounds to nothing, which is correct.

**And the arrow pointed the wrong way round.** The head used to sit with its base on the date and
its point a headlength past it, so the arrow marked a year nobody meant. The point is now *on* the
date and the head runs back from there over the last stretch of the span.

### The head is the bar's end, not a lid on it

A fourth round, and the most useful one to have written down, because the fix that looked right on
a solid bar was visibly wrong on a faded one. The head was *overlaid*: the bar still ran its full
length underneath, and at 50% alpha the bar's own square edge showed through the triangle as a
vertical line. The user's words for it: "it's like the end of the line turns into an arrow not
really an overlay".

So the bar now stops short and the head occupies that length. Four things had to move together:

- **One head length, computed once** (`headLength`) and passed to both the box and the arrow, so
  they cannot disagree about where they meet. Capped at `span / sides`, so two heads on a short age
  meet in the middle instead of overrunning each other.
- **The box is shortened and shifted** by a head length per open side — `x = anchorX + lenStart`,
  `width = span - lenStart - lenEnd` — so head and bar abut exactly. Exactly, not overlapping: two
  translucent fills over each other double-darken, which is the same class of bug as the edge.
- **The bar's gradient endpoints are the two dates, not the shortened bar's edges** (local
  `-lenStart` → `span - lenStart`). That is what makes the seam invisible: the arrow's alpha at its
  base and the bar's at its local 0 are the same number, because they are the same point on the
  same ramp. Konva clamps outside its endpoints, so a gradient running past the shape is fine.
- **The corner radius goes square on the open side only**, via Konva's array form
  `[topLeft, topRight, bottomRight, bottomLeft]`. A rounded corner sits just inboard of the head's
  base, and a triangle is widest at its base and covers nothing beyond it, so a round corner there
  leaves a notch. The closed side keeps its radius.

Checked live on both: a solid period open at both ends runs `-3430..722` with heads `-3454` and
`746`, `cornerRadius [0,0,0,0]`; a faded age gets heads of 48px, a bar of 904 between them, and a
gradient spanning local `-48 → 952` — the two dates, 1000px apart, a year being 100. Open at one
end only, the same period keeps `cornerRadius [10, 0, 0, 10]`.

### The orphaned arrowhead

Reported right after the above: toggling *Fade out* either way left a second arrowhead stuck to the
canvas, floating at fixed screen coordinates. `evictNode` in `TimelineCanvas` destroyed `box`,
`label`, `stem` and `colorStrip` by name, so the two new `arrow*` shapes were dropped from the
cache without being taken off the layer — they kept whatever absolute points they last had, which
is why the ghost did not move with the timeline.

Fixed at the root rather than by adding two more names: `evictNode` now destroys every Konva node
in the cached element object, so the next shape anyone adds to `buildNode` is covered without
anyone remembering to come back here. `fade` is the one non-node value in there and the
`instanceof` skips it. The other two teardown paths were already fine — the layout-settings watcher
and `clearReferenceNodes` both call `destroyChildren()` on the layers.

Checked live: ten fade toggles on an open period leave the stage at 4 arrow nodes and 69 shapes,
the same as one toggle. Before the fix that was 20 orphans.

ponytail: the head is no longer part of the bar's hit area, so a click on the last 24px of an open
span misses. Nobody aims at an arrow tip; give the head a hit region if anyone does.

The ask was the **timeline canvas**, and that is where it is: `TimelineCanvas` passes
`OpenStart` / `OpenEnd` / `OpenFade` into `buildNode` for both the live items and the reference
ghosts. The
minimap still draws the bar square — at 8–14px an arrowhead is a smear, so the two views disagree
by choice, not by omission. That is a note to ourselves, not an unmet request; revisit only if
anyone notices.

ponytail: `open_start` / `open_end` / `open_fade` are not carried by `DatabaseImporter`,
`TimelineExporter` or `TimelineRepo.DuplicateTimeline` — pre-existing for the first two flags, and
the third inherits it. An open-ended age comes back closed from an import, an export or a
duplicate. Small and mechanical to fix; not fixed here because it is nothing to do with what was
asked and the three belong in one pass with whatever else those three have drifted apart on.

---

## [BL-73] Character relations window — graph and family tree

**Status:** Done for 1.2.0 (2026-09-23). BL-17 phase 5.

Shipped as described. `relations.html` / `pages/RelationsApp.vue`, hosted by `Forms/f_Relations.cs`
with the same two-stage pre-warm the characters window uses (`SetRelationsContext` pushes the ids
in after the page is already up). One round trip feeds it: `GetTimelineRelations` returns the
characters, the relations and the kinds together, because the window draws all three and splitting
it would only mean three waits.

All the maths is in `utils/relationsGraph.ts` — canvas-free and covered by
`src/test/utils/relationsGraph.test.ts` (19 tests): the spring sim on four nodes and on a crowded
hundred, the BFS shortest path and its gendered wording, the generation assignment and the union
nodes. Pinned node positions live in
`misc_settings` under `relations_positions`, scoped to the timeline, rather than a table of their
own.

Two things worth knowing. The year scrubber **dims** rather than hides — the unborn to 0.12, the
dead to 0.45 — because hiding makes the layout jump under the writer's hand as they drag. And the
tree is built only from `parent` / `step-parent` and `spouse`: a grandparent tie says nothing about
the generation between the two, so letting it into the layout would put people on the wrong row.

**The sim has to be made to stop (fixed 2026-09-23).** With a cast of eighty or more, Graph and
Knots never settled: `moved` was still climbing after four thousand ticks, so the loop never exited
and the layout writhed. Repulsion goes as 1/d² with nothing bounding it, so one pair landing on top
of each other flung itself across the stage, hit a third node and set the whole graph off. Three
changes in `stepForces`: the per-pair push is capped, so does a node's speed per tick, and the
caller now passes a decaying `alpha` (`ALPHA_DECAY` / `ALPHA_MIN`, about two hundred ticks from a
kick) that scales the movement — settling is not guaranteed for an arbitrary web, cooling is. The
stop threshold in `RelationsApp` was also a fixed `moved > 0.8`, which is a *sum over the nodes*:
at eighty it demanded a hundredth of a pixel each. It now scales with the cast. Measured over
generated groups, 20 to 250 people, both views settle in 116–184 ticks with no node flung off.

ponytail: repulsion is O(n²) — every pair, every frame. Fine for a cast of a few hundred; a
Barnes-Hut quadtree is the upgrade if a project ever needs thousands.

One new entry point (`relations.html`) with two modes over the same data and the same node
rendering, on Konva — no new dependency, because a spring sim is about thirty lines and a
generation-row layout about forty.

**Graph mode.** Force-directed, drag-to-pin with positions persisted per timeline. The feature it
is built around is a year scrubber: `character_relationships` already carries `start_year` /
`end_year`, so showing the web *as of* a year costs almost nothing and is the thing no other tool
gives a writer. Also: click a node and everything more than one hop away dims; edges colored by
`relationship_types.type` with per-category toggles; a "how is X related to Y" shortest-path
readout that spells the chain out in the gendered wording; search that pulls a match to centre;
double-click → characters window, right-click → *Their timeline*, reusing the existing menu; a
sidebar listing characters with no relations at all.

**Tree mode.** An hourglass chart — selected character in the middle, ancestors up, descendants
down, one row per generation. The convention that matters is the **union node**: a family tree is a
DAG, not a tree, because a child has two parents, so each couple gets a small connector that
parents drop into and children hang off. Without it the lines cross as soon as anyone on screen has
both parents. Orthogonal elbow connectors, which is both the genealogical convention and the easier
thing to follow. Generations being fixed rows means only horizontal ordering is left: lay out the
children, centre the parent over them.

---

## [BL-71] Modals: drag-safe backdrop and a definite yes / no key

**Status:** Done for 1.1.0 (2026-09-22).

Two faults every modal shared. Selecting text inside a modal and releasing the mouse outside it
closed the modal — a DOM `click` fires on the nearest common ancestor of `mousedown` and `mouseup`,
so `@click.self` on the backdrop matched a drag that merely *ended* there. And keyboard support
stopped at the window: a prompt had no definite yes, and several modals had no Esc at all.

Both live in `utils/modal.ts` now, so a new modal cannot forget half of it:

- `backdropClose(close)` remembers whether the *press* landed on the backdrop and only closes then.
  Exported on its own for modals that sit inline in a page and have no lifecycle of their own
  (`CalendarApp`'s day-of-year prompt).
- `useModal(close, confirm?)` adds Esc → close and Enter → the footer's `[data-primary]` button.
  Enter is left to the field when the field does something with it (`<textarea>`, contenteditable,
  or an input marked `data-enter-self` — tag boxes, preset-name boxes and the like). Ctrl+Enter
  confirms anyway. The edit window is deliberately excluded: there Ctrl+S saves and Enter does not.
- `BaseModal` calls it, and paints the `↵` / `Esc` badges from `data-primary` / `data-cancel`
  through `:slotted()`, so each modal only had to mark which button is which.
- `useModalGuard` became a stack of symbols rather than a counter, and returns an `isTop`
  predicate. That also fixed a pre-existing bug: with a counter, a nested dialog and the modal
  underneath it both acted on the same Esc.

`AppThemeModal`, `CalendarYearView` and `ImagePickerModal` had bespoke backdrops with no Esc and no
guard at all; they use `useModal` now too.

---

## [BL-74] __stl cast generators — a web worth laying out

**Status:** Done for 1.2.0 (2026-09-23). The generator gained factions, a depth floor and then a
depth *setting* 2026-09-24 — see the end.

The relations window was built against a five-person fixture, which says nothing about what two
hundred characters look like. Six new console commands generate one, and two clear up after them:

- `__stl.createCharacters(n)` — n people, mostly in small families, with social ties thrown across
  the lot and a few left unconnected on purpose (the window has a panel for exactly those).
- `__stl.createFamily(n, gens)` — one family down the generations: a founding couple, their
  children, the people some of those children marry, and so on. Blood keeps the surname,
  in-marrying spouses keep their own, and spouse ties are dated so the year scrubber has something
  to move through. `gens` says how many generations to spread the n people over; left out it is
  one per eight people.
- `__stl.createPlausibleGroup(n)` — a cast that reads like a real file rather than a shape: one main
  line at least five generations deep, smaller families married into it, and the aunts, uncles,
  cousins and in-laws that fall out of all that. Each family is built around the marriage that joins
  it on — an unmarried person already in the web sets the era, so the family's own unmarried child
  comes out their age — which is why nearly everyone is reachable through blood or marriage rather
  than a friendship, and why a second cousin sits four steps from a first.
- `__stl.connectCharacters()` — one tie between two random unrelated people.
- `__stl.connectClusters()` — one tie between the two biggest disconnected groups.
- `__stl.clearTestCast()` — deletes them again. Every generated character carries a marker in
  `notes`; their relations go with them, because `character_relationships` cascades on delete.
- `__stl.clearCharacters(n)` — deletes every character on the timeline, generated or not. It will
  not run until you pass the count back, so a mistyped command in the wrong window cannot empty a
  real timeline.

The shapes are in `utils/devCast.ts`, pure and tested (`src/test/utils/devCast.test.ts`, 17 tests:
sizes, no self-ties, no duplicate pairs, children born after their parents, connected components,
the derived kinds and their pair order, and the five-generation and cousin guarantees).

`seedCast(n)` (2026-09-28) fixes the dice and `seedCast(null)` hands them back — mulberry32 behind a
module-level `roll()` that `pick`, `rnd`, `chance`, `eraFor` and the kinship shuffle all draw from. Only
the tests asserting something about a cast's *spread* use it; the invariant tests roll free on purpose.
`Math.random` in the app, always. See the note under BL-16 for what it was fixing.

Two things are worth knowing about the group. `planFamily` takes a `minGenerations` and holds back a
child and a spouse for every generation still owed, or a wide first generation spends the whole
budget and the line stops three deep; it holds back three more for a second line of descent, because
a family with one line has no cousins in it — everyone is someone's parent or child. And
`planKinship` writes only about a third of the ties it derives (a file where every cousin is written
down does not look like one a person kept), but always keeps at least one of every kind it found.
The saving is a frontend loop over `SaveCharacter` / `SaveCharacterRelation` rather than a new
bridge action, so it works in the browser build too.

`installDevHelpers()` now also runs on the relations page, where the timeline id comes from the
query string rather than the store.

### The generator, revisited 2026-09-24

Two changes, both for the sociogram's sake and both in `devCast.ts`:

- **Factions are handed out by surname, not per person.** A house mostly shares one and the people
  who marry in bring another with them, which is what gives the sociogram crossing ties to draw
  instead of a uniform mesh. One slot in the list is empty, so part of the cast belongs to nothing.
  Same surname, same faction, every run — a family that reshuffles its loyalties is no test.
- **`minGenerations` now has a floor of one generation per eight people**, whether or not the
  caller asks. Left to the dice a big family came out as a single enormous sibling set, and seventy
  brothers is a far stranger thing to write than great-grandparents. A floor, not a setting: a
  caller wanting more depth than that still gets it.

The depth floor took three goes to get right, because the headcount has to land *exactly* and the
reserve leaks in more than one place. Worth knowing if it is ever touched again: the reserve is two
people per generation still owed, and **every loop that adds a person has to respect it** — the
child loop, the spouse loop, and the forced carry-the-line child, which is worth exactly one couple
per generation rather than one per couple. The generation cap also has to sit well past `minGens`:
while depth is owed a generation only adds the two people carrying the line, so the rest of the
headcount is spent in the generations after the depth is paid, and a tight cap strands it. A soak
over every size from 2 to 400, fifty families each, held both the exact headcount and the depth.

### A depth you can ask for, 2026-09-24

`createFamily` now takes a second argument: **how many generations to spread the people over**. The
floor above could only ever push a family *deeper*, so "forty people across three generations" —
the obvious thing to want once the arc could stack into rows — was unaskable: forty asked for five
and got five. `planFamily` gained a `generations` opt that beats both the floor and the default,
leaving `minGenerations` alone for the one caller that wants a floor (`planPlausibleGroup`).

Three things had to give for a target depth to hold, and they are worth knowing together:

- **The descent is capped**, `maxGens = gens - 1`, so the loop stops going down with headcount
  still in hand rather than spending it on another generation.
- **The width takes over.** A fixed one-to-five children cannot fit forty people into three
  generations, so under a cap each generation claims its share of whoever is unplaced, split over
  the couples in it and the generations left to go. That is why `40 over 2` comes out 2/38 — one
  enormous sibling set is exactly what two generations of forty people *is*.
- **A top-up catches the remainder**, round-robin over the couples the loop reached, because the
  cap can strand people the width did not quite spend. Every couple the loop touched is one the cap
  allows children, so the top-up cannot deepen the family by accident. It is unconditional: in the
  uncapped path the headcount already lands on its own and it does nothing.

Two smaller things. The second line's grandchild is skipped at a depth of two — a cousin stands a
generation below the line and there is nowhere to put one — and the top-up makes those people back
up as siblings instead. And the ask is capped at `n / 2`, since carrying a line down one generation
costs a couple: `createFamily(6, 30)` gives three rows, not thirty. One reads as two, a couple
being a couple rather than a family.

Checked both ways, which is the point of a generator whose output another feature reads: the
headcount and the depth land exactly for 40/2, 40/3, 40/6, 12/4, 80/3 and 200/4 in unit tests, and
in the running app the arc's own `generationOf()` — a different algorithm, in a different module,
written for the chart rather than for the fixture — counts the same rows back.

ponytail: one round trip per row, so a 200-strong cast takes a second or two. A batch bridge action
if that ever stops being fast enough.

### A cast that shows up, events at places, and a world to put them in, 2026-09-28

The generators made people the *relations* window could use. The map window (BL-16) needs three
things they did not have: to be visible on the timeline, to be somewhere, and for there to be a
somewhere big enough to hurt. All three, dev and test only — nothing here ships.

- **Generated people are on the canvas from the start.** `randomPerson` sets `ShowOnTimeline`, and
  `saveCast` now goes through `SaveCharacterFull` — the same call the character editor makes —
  rather than `SaveCharacter`, so the `TypeId: 7` birth and death items are minted and written in
  the same transaction. The dates were always there; only the drawing was missing. Nothing new was
  needed to clean them up: `DeleteCharacter` already takes both generated items with it.
- **`__stl.createEvents(n)`** — n events at the places the timeline already has, cast from the
  people it already has (default 200). Each one starts from one person and a year inside their
  grown life, so the dates land where the cast is rather than spread flat across the era, and the
  others at it are drawn from whoever else was alive that year. About one in seven is a period
  rather than an event, so the scrubber has bars as well as marks, and about a third carry someone
  `mentioned_only` — the flag `GetMapEvents` filters on, so a seed that never set it would never
  exercise the filter. The place is named in the description as well as linked, which gives the
  place matcher something to find too.
- **`clearTestCast` sweeps the events as well**, by the same `[__stl test cast]` marker in
  `ItemNotes`. Events go first: deleting a character takes their birth and death items with it, and
  an event pointing at one of those would only have to be found again afterwards.
- **A cast covers the timeline it is generated onto.** The base years used to be
  hardcoded — everyone born between 880 and 1100 whatever the timeline ran between, so 300 people on
  a ten-thousand-year timeline were one mark on the scrubber. `timelineSpan()` reads the first and
  last year off the items already there (boundary items included — they exist to say how far the
  timeline runs), `devSpan()` hands it to the three creators, and each family is founded where the
  headcount has got to through the span. Even by construction rather than by uniform draw: n random
  starts over a long span leave centuries empty and pile three families onto one decade, which is
  the clustering this is fixing. An empty timeline falls back to `FALLBACK_SPAN`.
  - **A plausible group is one web of blood and marriage, so it cannot be stretched** — a group
    spread over ten thousand years would marry a woman to her own great-grandchild. A long timeline
    gets *more groups* instead, one per `FAMILY_YEARS` it has room for and capped by what the
    headcount can fill (`MIN_GROUP` each), every one built exactly as before inside its own slice.
    `createPlausibleGroup(300)` on a ten-thousand-year timeline is fifty clans, not one.
  - **Events needed nothing**: they are already dated from a person's grown life, so a cast that
    covers the timeline drags them along with it. That is asserted rather than assumed.
  - **It still stopped short, in two different ways** (user, 2026-09-28), both in `planCast` and both
    now fixed. **The jitter was narrower than the thing it was placing**: `eraFor` scattered each
    founding across *one person's* share of the span while consecutive families were a whole family
    apart, so every family landed at the head of its own slot and the cast came out in stripes — a
    century of people, four centuries of nobody. It takes a `width` now, which is how many of `total`
    this one placement accounts for, and `planCast` decides the group's size before its year so it can
    pass it. **And the reserve at the end was the wrong one**: `FAMILY_YEARS` is the five-generation
    figure, but `planCast` builds families of three to ten, so holding back 200 years for a family that
    covers sixty left the last stretch of every timeline empty. `SMALL_FAMILY_YEARS` (60) is what it
    reserves. Gaps *between* family eras are not a bug and stay — a cast is families, not a fog.
- **Nobody is born on the first of January.** People and events used to store the bare year as their
  absolute, so a generated cast shared one birthday and every event in a year happened at the same
  instant. `dayOfYear()` puts a day's fraction on `AbsoluteStart`/`AbsoluteEnd` — a single-year event
  gets one instant at both ends, a period one day in each of its two years, and a period's end year is
  always later than its start so the two days cannot invert it. **Ceiling, named there:**
  `CreationGranularity` stays at years and `DAYS_IN_YEAR` is a plain 365, because this module is pure
  and the real year length lives on the timeline's calendar. The editor therefore opens on the year and
  `holdDate` keeps the fraction it found untouched. Passing the timeline's own day rung in is the
  upgrade.

The planner is `planEvents` in `devCast.ts`, pure and tested alongside the rest (`devCast.test.ts`,
36 in the file: everyone present is alive and grown at the year, nobody is both present and
mentioned, the absolutes sit inside their own years and never invert, a period never ends before it
starts, every place gets used and both item types appear; and for the spread, every tenth of a
ten-thousand-year span holds somebody, a cast reaches the last tenth of it, `eraFor` jitters across
the whole share it is given, no relation reaches more than `FAMILY_YEARS` across, and one family
stays in one era).

ponytail: the place is drawn at random rather than from where that person already was, so nobody's
life is a sensible itinerary. Plenty for making the scrubber work; a journey generator is the
upgrade if the paths ever need to make geographical sense as well as exist.

**`video/seeds/world.py`** is the somewhere: Earth, nested five deep — 1 world, 6 continents, 18
countries, 26 regions, 17 cities — with **68 maps and 666 places**, the bottom level being the
cities' bars, gates and markets with no map under them. Real Wikimedia imagery, capped at 4096 (what
`MapViews.DetailCap` draws from, so anything larger is download for nothing). It is Python and not a
console command for one reason: **no bridge action accepts image bytes**, so a map cannot be given a
picture without a file dialog — direct SQLite is the only way to seed sixty-eight of them.

Worth knowing if it is touched again:

- **It only ever touches its own work.** Every map it writes is marked in its description, it clears
  that mark before writing (so a second run replaces the first rather than doubling it), and
  `--clear` removes those and nothing else. It runs against the *live* database and the timeline
  currently open, so it must never do what `china_maps.py` does and `DELETE FROM maps WHERE
  timeline_id = ?`.
- **A map that cannot get a picture is still made.** `picture_id` stays null, it draws blank and its
  pins still work — a better failure than a hole in the tree.
- **Where a picture comes from depends on the level.** Wikidata's locator map (`P242`) is right and
  cropped for a country or a region, but for a continent it is a globe with the continent painted
  red, which is useless to pin four places on. Below the continents the locator maps win; a search
  is the fallback, because "Tuscany map" is a lucky dip. Search hits whose *file name* says map are
  preferred but the others are not thrown away — "Dunedin map" offers an orchestra rehearsing in
  the town hall, and plenty of real maps are called "Europe in 1923.jpg".
- **Earth is pinned outright** in a `PICTURES` table, because a lucky dip is no way to pick the map
  everything else is reached through. Left to the search, "Earth map" won an ornamental 1689 double
  hemisphere — two circles in a painted border, so half the pins landed in the decoration and the
  two halves were different maps. It is now Strebe's **Robinson** (one uninterrupted frame, which
  Goode's is not, and honest poles, which Mercator's are not — swap `WORLD_PROJECTION`). An
  overridden map caches under the file it was told to take, so swapping the projection refetches
  rather than silently handing back the last one.
- **Pins go where the places really are** *(2026-09-28)*. They used to be laid out on a grid, which
  was invisible while the world map was ornamental and obvious the moment it was a real projection:
  Europe over North America, Oceania in the Indian Ocean. Wikipedia already solves this for its own
  locator pins and publishes the answer in `Module:Location map/data/<Place>` — either the map's
  lon/lat box or, where the map is not a plain rectangle, a pair of `#expr` strings in latitude
  (`$1`) and longitude (`$2`) giving a percentage across and down. Wikidata's `P625` supplies the
  points. 61 of the 666 places are now exactly placed: every continent, most countries, and the
  world's own features.
  - **The rule and the picture have to be the same map**, so the module's `image1` (relief or
    satellite; `image` is the blank political one, same geometry) *becomes* the picture, and the
    rule is kept only when the file that actually arrived is that one. A named file that has been
    renamed on Commons, or a stale cache entry, falls back to the search — and then the rule is for
    a different picture and is dropped. This is why the continents are no longer in `PICTURES`:
    pinning a picture there means no rule to go with it.
  - **The fetched expressions are a trust boundary.** They come off a page anyone can edit and then
    get evaluated, so: arithmetic characters only, every name whitelisted to a `math` function, a
    length cap, no builtins. Anything rejected falls back to scatter. `<`, `>` and `=` are allowed
    because these are `#expr` and a map in two pieces — Japan with the Ryukyus in a box beside it —
    is written as `($1>30.9)*(…) + ($1<=30.9)*(…)`, one branch times 1 and the other times 0, which
    Python agrees with. It disagrees on chained comparisons and on `#expr`'s `=` and `<>`, but those
    raise a `SyntaxError` and scatter, which is the safe way to be wrong.
  - **Robinson has no formula** — Robinson defined it as a 19-row table of parallel lengths and
    distances, so interpolating between the steps *is* the projection (`ROBINSON_TABLE`). Adding a
    projection means adding its forward function next to its file name in `PROJECTIONS`, not just a
    file name.
  - **A pin that falls outside the picture says so** rather than clamping to the border: Wikidata's
    point for a country is its centre and a few of these maps are cropped tighter than the thing
    they are named after. Off the edge scatters.
- **What is left scatters honestly** from a `random.Random` seeded on the map's path — the invented
  leaves (a fictional abbey is wherever the writer says it is) and the maps with no rule, mostly
  regions and cities. Unplaced doors still take grid spots so their footprints tile.
- Flags: `--no-images` for an instant network-free structure test (no geography either — it is
  network work, so everything scatters), `--scale` to multiply the pins per map, `--timeline` taking
  an id or a title (left out, it lists them and stops), `--self-check` for the placement maths.

ponytail: one footprint size for every exactly-placed door. The real answer is the child's extent in
the parent's degrees, which needs a bounding box Wikidata does not hand out cheaply.

Unlike the film seeds it takes whatever licence Commons holds rather than public domain only,
because these pictures never leave the machine that ran it. `WORLD_CREDITS.md` records the licence
anyway, so one that later *is* wanted can be checked. Like everything under `video/`, it is not in
git.

---

## [BL-75] Shared characters, relations that mean something, and finer dates

**Status:** Done for 1.2.0 (2026-09-23).

One schema pass (migration 16) over three things that all wanted the same table touched.

**Shared characters.** `characters.shared` — ticked, the character appears in every timeline's
cast; `timeline_id` stays as where they were made. `GetCharactersByTimeline` matches
`timeline_id = @Id OR shared = 1`, and `GetRelationshipsByTimeline` joins both ends through
`characters` instead of filtering on the relation's own `timeline_id`, so a shared character
brings their web with them — but only the ties whose other end is also in the cast.

**Relation meaning.** `custom_relationship_type` and `is_bidirectional` dropped: the first was
dead once kinds became rows, the second never meant anything, since a relation is stored once and
read from both ends. The three that stayed got a job:

- `relationship_strength` (0–100, default 50) → `edgeWidth` for the line and a `0.4 + s/100`
  factor on the spring, so close people sit closer in the laid-out web.
- `relationship_modifier` — *estranged, secret, adoptive, former, alleged* → leads the wording and
  picks the dash pattern (`edgeDash`: long for secret/alleged, short for estranged/former).
- `relationship_degree` — *half-, step-, great-, once removed* → reads into the label; a trailing
  hyphen prefixes the noun, anything else follows it and before "of".

Both fold in through `qualify()` inside `relationLabel`, so the panel, the relate modal, the
family modal, the graph and the path description all say it without a call-site change.

**Dates, the BL-02 way.** `absolute_start` / `absolute_end` on both `characters` and
`character_relationships`; `birth_subtick` / `death_subtick` / `start_subtick` / `end_subtick`
dropped. The migration reads each timeline's LOD profile out of `lod_profiles.profile` and emits
one `CASE granularity WHEN … END` per column, so each table takes one UPDATE per timeline rather
than one per level. A NULL year propagates to a NULL absolute, which is exactly "no date". The
subtick is now derived in the editor (`utils/lodDates.ts`, shared by the character form and the
relate modal) — the year/granularity pair is still what `LodDateInput` binds to.

Two robustness gaps surfaced under test and were fixed at the root: a timeline whose LOD profile
is empty or unreadable would have produced `CASE x ELSE y END` with no `WHEN`, a SQLite syntax
error (now a bare `1.0`), and a pre-1.0.1 file has no `birth_year` at all to read (`Col()`
substitutes the literal `NULL`).

`SchemaMigratorTests` builds a genuine v15 file with `Steps.Take(15)` and runs the real backfill
against it; `CharacterRepoTests` covers a shared character appearing in another timeline without
leaving their own, and their relations travelling with them.

ponytail: the backfill is one UPDATE per timeline per table — fine for a writer's database, and
it only ever runs once per file.

---

## [BL-76] Four more ways to look at the same web

**Status:** Done for 1.2.0 (2026-09-23).

The relations window had a force graph and a family tree. Four views added between them, all over
the same data, the same Konva stage, the same selection and the same node drawings — only the
positions differ, so nothing new had to be plumbed through.

- **Knots** — the force graph with community detection behind it: `communities()` labels everyone,
  `clusterSeed()` starts each knot in its own patch of the stage, and `stepForces` gained a
  `clusterOf` / `clusterGravity` option that pulls members toward their knot's centroid every step.
- **Rings** — `radialLayout()`: BFS from the selected character, one ring per step out, closest
  ties expanded first so a family stays side by side, alternate rings turned half a slot so the
  spokes do not line up into false columns. Anyone unreachable goes on an outer ring rather than
  being dropped. Clicking someone re-centres on them.
- **Rows** — `layeredLayout()`: BFS ranks from the best-connected character (or the selected one),
  four barycentre sweeps to stop the connectors crossing into a hedge, and edges drawn as
  down/across/down elbows. Each disconnected group starts its own run.
- **Grid** — an adjacency matrix: `matrixOrder()` puts the big knots first and the best-connected
  first inside each, so the blocks that mean something sit on the diagonal. Cell brightness is
  closeness, every fifth line is drawn heavier, and the selected character's row and column are
  banded. Both axes of names are clickable.

BL-77 cut Rings and Rows on 2026-09-24 and renamed Grid to **Matrix**; what follows is what
was built here, not what is in the window now.

Rings and the grid rebuild on selection — re-centring is the point of one and re-banding the point
of the other. Rows stays frozen, so a click does not reshuffle the diagram under the cursor. The
one-hop dimming is now limited to the two force views: in a fixed layout the shape is the answer,
and greying out everyone but one person hides it, so there the selection gets a thicker ring
instead.

The plan named `graphology` + `graphology-communities-louvain` and `@dagrejs/dagre`. All three
skipped: label propagation is about forty lines and finds the same families on a cast this size,
and BFS ranks plus barycentre ordering is about fifty. `Frontend/src/utils/relationsLayouts.ts` is
pure — ids and edges in, positions out — and covered by 14 tests over a two-triangles-and-a-loner
fixture.

ponytail: label propagation, not Louvain (can smear a dense web into one knot — upgrade is
graphology-communities-louvain); BFS + barycentre, not full Sugiyama (no dummy nodes, so a tie
that skips three rows draws as one long elbow — upgrade is dagre). Named in the source at both
sites.
