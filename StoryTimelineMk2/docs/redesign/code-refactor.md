# Code refactor — what landed, what's next

You asked for a complete working refactor of everything that needs it, under KISS and SOLID. This is the honest account: what landed (D-3, D-15, D-16, D-28, D-30 to D-39 in `decisions.md`), what it was measured against, and the ordered list of what did not get done. The raw audit it comes from is `audit\code-backend.md`; the frontend map is in §5 of this document.

Short version: **the seam between the pages and the two hosts — the bridge — is where the structural work went**, because that is where the two copies of everything lived. One dispatcher, one error rule, handlers that don't catch, shared import helpers. The data layer got its three safety fixes. The WinForms host got small fixes only, built but never run. The frontend got the timeline window's command table and the shared button, menu and plural helpers; its eleven oversized files were mapped, not split.

---

## 1. What landed, by theme

### One error rule, one net (D-32, D-33, D-37)

Before: twenty-three handlers in `DataActions` caught their own failures and replied in slightly different shapes — eight with the stack but no message (the page then showed `'undefined' failed`), fifteen with the message but no detail, some logged under the wrong name. On Windows the host's safety net also showed a MessageBox, so one failure gave two boxes.

Now the rule you set — *logged with the full stack, shown to the user, once* — lives in one place, `BridgeDispatcher`'s single catch. Handlers throw; the dispatcher logs under the action's name and replies `{status:"error", message, detail}`; the page shows it in the dialog that asked. The MessageBox appears only for a fire-and-forget message that no reply can reach. A malformed message is answered too, instead of timing out after 30 seconds. Three catches stay, each with a reason written on it (`GetLayoutSettingsById` replies `null` by contract, `CheckForUpdates` runs on a background task, `ExecuteImportDB` adds a `reported` flag).

### One dispatcher for both hosts (D-37)

`MessageRouter` (WinForms) and `BridgeSession` (browser build) each parsed, queued, dispatched and caught in their own copy of the same sequence. Both now hand the raw string to `StoryTimeline.Data/Bridge/BridgeDispatcher.cs` (125 lines) and keep only their transport and a fallback for the actions that need a window. The pump is process-wide, so the browser build's tabs run one message at a time, as the desktop's windows always did; the server used to run them concurrently with none.

### Two front doors, one import (D-39, D-33)

The portrait and map-picture imports were written twice: once in `MessageRouter` behind a Windows file dialog, once for the browser behind an upload. They are now `DataActions.ImportPortrait` and `ImportMapPicture`, reached by both; the desktop handlers kept the dialog only, through one `PickImage(title)`. The browser build's map picture, which had no handler at all, works through the same path. `CreateCalendar`, which nothing called, is gone.

### Data safety (D-34, D-35, D-36)

- Deleting a character was four writes on four connections; a failure part-way left orphaned items on the timeline. It is one transaction, the mirror of `SaveCharacterFull`, with the portrait's files deleted only after the commit.
- `CreateTimeline` checked the title on one connection, inserted on another and read `SELECT max(id)` back. It is one transaction with `last_insert_rowid()`.
- *Copy data here & switch* copied `Media` into itself when the target was inside the data folder, and silently replaced a `timeline.sqlite` already at the target while the settings window promised "Old files are never deleted automatically". Both targets are refused with a message in the window.

### Security (D-31, D-36)

- The browser build listened on loopback only, which does not keep out web pages: any site open in the same browser could open `/bridge` and read or change every timeline. `/bridge`, `/upload` and `/export` now require a loopback `Host` and, when sent, a loopback `Origin`.
- `OpenExternalUrl` shell-executed any string; a file, an `.exe` or an `ms-settings:` URI would have run. Only `http` and `https` open.

### Dead code (D-38, D-33, D-24)

The `ImportDB` chain (`MessageRouter` case, `DatabaseImportUI.cs`, the browser handler with its `window.confirm`), `GetHiddenRanges`, `GetNotificationSettings`, `TimelineRepo.SaveTimeline`, twelve unreachable `TableExists` guards in `TimelineExporter`, the stale region headers, the unused `cols` local, the global `.button` class, the page's duplicate resize handler, the never-shown "no timeline id" screen. Every deletion was grepped first and the suites run after. Kept on purpose: `GetNetwork` and `GetRelationshipTypes` (named by BL-17) and the three reserved tables.

### Frontend structure (D-15, D-16, D-28, D-10)

- `TimelineApp.vue`: one command table. The toolbar, the rail, the ⋯ menu and the keyboard each name a command; `run(id)` carries it out; the read-only rule for reference and character windows is in one place; one `dialog` ref replaced nine `showX` booleans. The strip used to emit sixteen events, each wired by hand.
- `useMenu` (`utils/modal.ts`) and `.popmenu`: one menu behaviour — placement on screen, arrow keys, Esc and click-outside, key events stopped — shared by the ⋯ menu and the Help flyout.
- `plural()` replaced ten private copies and four inline spellings; `withoutMarkers()` replaced four copies of the same filter. The Shift and Visibility dialogs now report the status bar's count, which is how F-1 was found.
- `.btn` replaced the per-dialog button CSS wherever a dialog had no look of its own.

### Isolation (D-3)

`STORYTIMELINE_DATA_ROOT` moved the database but not `config.json` or the logs, so every isolated run (the E2E launcher, the video rig, this sandbox) loaded and re-saved your real settings. An isolated root now keeps its own. This one is worth keeping even if everything else goes.

---

## 2. Numbers

| File | Before | After |
| --- | --- | --- |
| `Bridge/MessageRouter.cs` | 1,300 | 1,220 |
| `StoryTimeline.Data/Bridge/DataActions.cs` | 1,501 | 1,277 |
| `StoryTimeline.Data/Bridge/DataActions.App.cs` | — | 348 |
| `StoryTimeline.Data/Bridge/BridgeDispatcher.cs` | — | 125 (new; replaces two copies) |
| `StoryTimeline.Server/BridgeSession.cs` | 188 | 161 |
| `Database/DatabaseImportUI.cs` | 40 | deleted |
| `components/TimelineActionsMenu.vue` | — | deleted; three dialogs and `TimelineToolbar.vue` in its place |

| Suite | Start of the code pass | End |
| --- | --- | --- |
| .NET (`StoryTimelineMk2.Tests`) | 510 | 522 |
| vitest | 1,244 (after the timeline rewrite, D-26) | 1,247 in 79 files |
| `vue-tsc` | clean | clean |
| Sandbox Playwright (mock suite on the sandbox Vite) | 104 passed, 6 skipped | 108 passed, 6 skipped |

The .NET gain is the tests that came with the fixes: four for the origin check, two for the folder refusals, six for the dispatcher and the socket, one for the browser map picture, less the two `SaveTimeline` tests that went with it.

---

## 3. How it was verified, and what was not

Run from `redesign\StoryTimelineMk2`:

```bash
cd Frontend && npx vitest run && npm run type-check
cd Frontend && npx playwright test --config playwright.sandbox.config.ts --reporter=line
dotnet test StoryTimelineMk2.Tests
```

The last one builds all four projects, so `MessageRouter.cs` and `Forms/*.cs` compile. That is as far as the WinForms half was checked: **nothing in `Forms/` or `MessageRouter.cs` has run on screen**, because running the desktop app would have put windows on your desktop while you were away, and `Start-E2EApp.ps1` kills every StoryTimeline and WebView2 process it finds. The real-app E2E suite (`playwright.real.config.ts`) was updated by reading, not by running. Run it once before you trust it.

Nothing on the wire changed shape: every action name, payload and reply reads as it did, except the two removed replies to `ToggleFullscreen` / `ToggleCustomScaling`, which the page never received anyway (D-39). `docs/03-bridge-protocol.md` and the e2e `bridge-mock.ts` were updated with each change.

---

## 4. What's next on the backend, in order

Sizes are from the audit; "size" is new lines, "replaces" is what goes.

| # | Item | Fixes | Size | Why this order |
| --- | --- | --- | --- | --- |
| 1 | **R-D6 `TimelineTables` + R-D7 one copy path.** One list of the timeline-scoped tables with their id and reference columns, read from `pragma_table_info` at run time; `CopyTimeline(source, target, scope)` walks it with temp id maps. Duplicate, Export, Import-as-new and "import with IDs" all use it. | B2 (Duplicate loses columns), B3 (media skipped and misnamed on export, absolute paths on import), B4 (seven tables never exported; import-with-IDs deletes what the archive can't restore) | ~210, replacing ~250 | The only open bugs that lose data. **Needs your scope call first (audit A2):** do maps, misc settings and session history belong to a copy? |
| 2 | **R-H4 `HostDialogs`.** `PickSave` / `PickOpen` run the Windows dialog on the UI thread without blocking the pump, then queue the dialog-free twin that already exists in `DataActions.App.cs`. | B5, B6 (a dialog left open stalls every window's messages) | ~90 | Desktop code, so it needs the app on screen to verify; touches no form, so it is the safest host change. **Done 2026-11-24** (audit phase 3): one `MessageRouter.AfterDialog` and `BridgeDispatcher.Enqueue(Action)`, not a class of its own. |
| 3 | ~~**R-D4 `DataActions` split.**~~ Done 2026-11-25: fourteen domain partials, but the switch stayed (one `switch`, cases grouped by file), because `BridgeSource` in the tests already parses its `case` labels and so guards the drift a dictionary was meant to stop. Originally: the 113-case switch becomes a dictionary filled per domain file (Timelines, Items, Tags, Characters, Relations, Calendars, Stories, Media, Layout, Settings, Data folder, Maps, Sessions). `DataActions.App.cs` already shows the pattern. | — | 1,277 → ~12 files of 60–180 | Pure structure; the action-name list in the tests and `docs/03` then cannot drift from the code. |
| 4 | ~~**R-D3 `PayloadExtensions`.**~~ Done 2026-11-25 as `PayloadReads` (`Int`, `Str`, `Body<T>`, `ReplyOk`; no `TimelineId()`), see `audit/code-backend.md`. Originally: `Int`, `Str`, `Get<T>`, `TimelineId()`, `ReplyOk(id)`. | — | ~50, replacing ~85 copies | Mechanical; do it after the split so each domain file is read once. |
| 5 | ~~**R-D5 `Exports` + one `FileNames.Safe`.**~~ Done 2026-11-25, see `audit/code-backend.md` §5. Originally: The four export bodies duplicated between `FileEndpoints.cs` and `MessageRouter.cs`, and the three filename sanitizers. | — | ~90 | Same shape as D-39's import helpers. |
| 6 | **R-H1 `WebViewForm`, R-H2 `Prewarmer<T>`, R-H3 `WindowBounds`, R-H5 `HostWindows`, R-H6 `WindowChromeActions`.** The WebView boilerplate in ten forms and nine Designer files, the seven prewarm blocks, the three bounds-persistence copies, the window registry, the chrome actions. | — | ~500, replacing ~1,100 | Behaviour-preserving but high risk with no coverage; one form at a time, `f_Calendar` first, each run on screen. **Do not migrate stored bounds** (R-H3). **In progress 2026-11-29** (audit 5d): `WebViewForm` and `Prewarmer<T>` exist and `f_Calendar` uses both, its Designer file gone; the other forms follow one at a time. |

Your calls, carried from the decision log: whether `CreateProject` should reply an error instead of `-1` (the page explains `-1` as "name taken" today); whether the data-folder copy should ask rather than refuse (D-34); `WebViewChannel`'s `_parentForm` nullability and `Application.OpenForms[0]` fallback (~45 call sites); the `f_Timeline.FormClosing` sequence; and **F-1** in `findings.md` (Shift all items leaves characters' dates, relations and hidden ranges behind).

---

## 5. What's next on the frontend, in order

The split order is by size. Each file below was read whole for this map; none was changed. The pattern that worked for `TimelineApp.vue` — a command table, one dialog ref, the toolbar as its own component, menus through `useMenu` — is the pattern to apply.

| File | Lines |
| --- | --- |
| `pages/MapApp.vue` | 5,805 |
| `pages/RelationsApp.vue` | 3,056 |
| `components/TimelineCanvas.vue` | 2,566 |
| `pages/EditItem.vue` | 2,426 |
| `pages/ArchiveApp.vue` | 1,771 |
| `pages/CalendarApp.vue` | 1,576 |
| `components/TimelineSettingsModal.vue` | 1,446 |
| `pages/MapCastApp.vue` | 1,353 |
| `components/CastCharts.vue` | 1,257 |
| `bridge/api.ts` | ~1,120 |
| `stores/timelineStore.ts` | 793 |

### The split plan, file by file

Written from three read-only passes over the files on 2026-10-02; none of them was changed. Line numbers are the worktree's. "Reuses" names what already exists in `src/utils` or `src/composables` so nothing gets written twice.

#### `pages/MapApp.vue` — 5,805 lines

**Blocks.** Script 1–4,125 · template 4,127–4,921 (795) · style 4,923–5,805 (883).

**Script, in order.** Page state 98–203 · places tree 205–269 · loading 271–428 (two `onHostMessage` listeners) · stage and view 430–873 (module-level `let`s for the stage, the layers, marks, plots, movers, summary and `skipFlight`) · turning and grid 875–1,042 · flights 1,044–1,311 · pins 1,313–1,484 · the clock 1,486–1,941 · the cast on the map 1,943–2,712 · range summary and detail 2,714–3,117 · edit modes and the label designer 3,119–3,320 · compass 3,322–3,430 · menus 3,432–3,519 · the cast-window bridge 3,521–3,733 · export 3,735–3,816 · ruler 3,818–3,954 · pin CRUD 3,956–4,044 · map CRUD 4,046–4,124.

| Piece | From | ~Lines | Reuses |
| --- | --- | --- | --- |
| ~~`composables/useMapStage.ts`~~ done 5c (2026-11-29), 720 lines: the stage and its layers (`ms`), the pictures, the view, zoom, pan, the shift-drag box, `fly` (which owns `skipFlight`), turning and the lettered grid. The page hands in `MapStageHooks` — what map is on screen, whether a mode is busy, and what a click, a hover, a right-click or a pan means — and keeps the pins, the descent and every overlay. MapApp 5,650 → 5,038. 40 tests on the shared Konva fake; 41 of 42 mutations caught, the one left equivalent | 430–1,042 | 610 | mapScale, mapGrid |
| ~~`composables/useMapClock.ts`~~ done 5c (2026-11-29), 296 lines: the moment or the window between two handles and how they are kept on the track, step, glide and play between moments, a typed date (clamped to the story, which it says), a chart click, the clock's keys, opening a range on the trail's stretch, and the calendar words (`dateOf`, `howLong`, the sizers, one day). The page says what it runs along (`span`, `beats`) and keeps turning time on and off, the key listener (it needs the modals and the menu) and `paintTime`; `heading()` replaces the three `glideGoal ?? now` reads outside it. MapApp 3,472 → 3,219. 43 tests on hand-run frames; 82 of 84 mutations caught (the two left cannot change anything: the ease's two halves meet at 0.5, and a pause always cancels the frame before a hop could read `playing`). The first real-app test of the map's clock is in `e2e-real/map.spec.ts`. + ~~`components/MapClockDock.vue`~~ done 5c (2026-11-29), 356 lines: the dock's template and CSS — the ages, the shown chip, the date box, the strip — with the clock handed in whole and the page's own business (the dock's width, holding the track, flying with the cast, the cast window, showing everyone) coming back as events. The buttons and strip inputs it shares with the rest of the page are `styles/mapStrip.scss`. MapApp 3,219 → 2,842. 16 tests on a real `useMapClock`; 54 of 57 mutations caught (the three left are `.number` modifiers Vue's number inputs and numeric options already make) | 1,486–1,941, 3,670–3,679; template 4,422–4,596 with its CSS from 5,455–5,681 | 465 + the dock | TimeTrack, `clockKey`, `plural` |
| ~~`composables/useMapCast.ts`~~ done 5c (2026-11-29), 280 lines, split in two because the plan's 770 lines were two jobs: this half is the list (who is on it, who is followed, how the cast window cuts it up and colours it, the one picked out and the one pointed at, and the picked-out person's story in words). Nothing in it draws, so its 31 tests run the real helpers; 41 of 42 mutations caught (the last one does not compile). MapApp 4,209 → 3,987. The drawing half is ~~`composables/useCastDrawing.ts`~~, done 5c (2026-11-29), 566 lines: a head per person followed (a star for the focus), where the date puts them and the fanning of a crowd, the roads behind them per movement style (fused into cables per party), the dwell rings, the amber gathering ring, the picked-out person's whole way, and the picture that stands in for the trails during a drag. It reads who, in what colour and how brightly from `useMapCast`. MapApp 3,987 → 3,472. 51 tests on the shared Konva fake (which gained `Star`, `Util.colorToRGBA` and a real `moveToTop`); all 65 mutations caught. The auto-follow camera and the double-click fly-to stay in the page: they steer the view and the clock | 1,943–2,712 | 770 | castGroups, mapPaths, `followSection` |
| ~~`composables/useRangeSummary.ts`~~ done 5c (2026-11-29), 333 lines: a date range worked out (once a frame, never while a hand is on the handles, faded until it lets go), drawn into the stage's `summary` group (stays or traffic, roads with chevrons, ×N, party names, meetings), its hover card, and the range in words for the cast window. The page says who and when (`job`), owns `holding`, `roadsShown` and `placesShow` because the prefs load writes them, and keeps the picked-out person's detail for `useMapCast`. The six drawing sizes both the moment view and the range use (`FAN_RADIUS`, `FAN_GAP`, `GATHER_MIN`, `BOW_STEPS`, `DWELL_MAX`, `STRAND_GAP`) moved to mapPaths. MapApp 4,496 → 4,209. 31 unit tests; 67 of 68 mutations caught (the one left only decides whether a summary already queued is still worked out when a hand comes down again inside the same frame). No e2e drives the map's clock yet; the real-app test for it comes with the clock batch | 2,714–3,117 | 400 | mapSummary, `placeTip`, `plural` |
| ~~`composables/useCastLink.ts`~~ done 5c (2026-11-29), 152 lines: whether the *Who is where* window is open, how often it hears what changed, the chart it has up, its hello and goodbye, and opening and closing it with the clock. The page still builds what is sent (`castSnapshot`, `chartJobOf`) and does what the window asks (`castCommand`). Found on the way: the page cleared the state timer on unmount but never the chart timer; the scope now clears both. MapApp 4,588 → 4,496. 25 unit tests; 39 of 40 mutations caught (the one left is equivalent: a state send timed before the hello is dropped by `sendCast`) | 3,521–3,733 | 205 | `buildChart` |
| ~~`composables/useMapTools.ts`~~ done 5c (2026-11-29), 540 lines, three composables that share a file and nothing else: `useMapModes` (one on-map edit at a time, with the label designer), `useMapCompass` (where the rose sits, its size, and which way is north) and `useMapRuler` (the two-point pick that measures and calibrates, and the scale bar). The stage's hover hook calls the ruler's `hoverAt`, and the menu's *Measure from here* calls `measureAt`. MapApp 5,038 → 4,588. 51 unit tests on the shared Konva fake; all 76 mutations caught. Nothing drove these tools end to end before; map.spec.ts now measures, calibrates, moves the compass and designs a label against the real backend, and reads all four back from `GetMaps` | 3,119–3,430, 3,818–3,954 | 450 | — |

About 1,200 script lines stay in the page. `mapBlob`'s background fill (3,767–3,769) is `paintBackdrop(..., 'plain', bg)` from imageExport.

**Riskiest coupling.** `scalePins` touches five layers from six call sites and `redrawPins` fans out to six functions; `skipFlight` is checked in about eleven places; `spotlight` has five writers, `now` seven, `cost` four; the watch at 1,872 ties the clock to the canvas and to navigation; `zoom` is watched twice (2,435, 3,002); two keydown listeners are added at setup time, not in `onMounted` (1,859, 1,868); the time block of the template binds about thirty names. Move the stage first and the clock last.

**Tests.** Nothing mounts MapApp. The pure helpers it calls are tested (mapTree, mapFootprint, mapScale, mapGrid, mapPaths, mapTime, mapSummary, mapCharts, mapCast, markerStyle, castGroups, modal, shortcuts); timelinePrefs is not. Write a mount test before the first move.

#### `pages/RelationsApp.vue` — 3,056 lines

**Blocks.** Script 1–2,308 · template 2,310–2,669 (360) · style 2,671–3,056 (386). **Seven views, not nine:** `type Mode` (45) is clusters (Knots), matrix, tree (Genogram), arc, sociogram, chord and chain. The header comment (3–6) and the repo's `CLAUDE.md` still say nine; the comment at 158–162 records that rings and rows were removed.

**Script.** State 30–125 (data; `mode` and `MODE_HINTS`; selection and filters; the six slider and toggle knobs 93–112; path finder, menu, notice) · derived 127–380 (edges and clusters 133–172, chord data 189–319, sidebar lists 323–350, path 363–380) · loading 382–444 (host listener for `SetRelationsContext` / `FocusCharacter` / `SetTreeRoot`) · persistence 446–519 (`loadPinned`, `savePinnedSoon`, `rememberedSlider`) · stage 521–617 (module-level variables; `mountStage` 548) · nodes 619–788 (`buildNode` 691) · Knots 790–1,027 (`buildGraph`, `tick`, `paintGraph`, `paintHulls`) · fit and selection 1,029–1,105 · the six other builders: `buildMatrix` 1,114 (178 lines), `buildTree` 1,291 (188), `buildArc` 1,485 (119), `buildSociogram` 1,605 (87), `buildChord` 1,705 (114), `buildChain` 1,847 (207) · wiring 2,007–2,104 (`rebuild` and thirteen watchers) · navigation 2,106–2,155 · image export 2,157–2,269 · menu actions 2,271–2,307. No keyboard code; hover is Konva cursor changes plus HoverTip.

| Piece | From | ~Lines | Reuses / notes |
| --- | --- | --- | --- |
| ~~`composables/useRelationsData.ts`~~ done 5c (2026-12-07), 143 lines: the three lists and `fetch`, the shared filters, the selection and the path finder, and everything derived from them; the page keeps the host listener and says what a failed load means. RelationsApp 1,029 → 918. Tests: useRelationsData.test.ts (9); 26 mutations all caught | 30–188, 321–444 | 280 | characterItems, characterRelations, relationsGraph, `loadGroupColours` (all already used) |
| ~~`composables/useRelationsStage.ts`~~ done 5c (2026-11-28) as `utils/relationsStage.ts`, 309 lines: plain functions over one `RelStage` object (stage, layer, groups, shapes, images, the disc hooks), not a composable, since nothing in it is reactive. `createStage`, `clearStage`, `zoomAtPointer`, `buildNode`, `placeNode`, `drawnBox`, `fitStage`, `fitOrHold`, `markSelection`, `holdSelection`. Tests: relationsStage.test.ts (25) | 521–788, 1,029–1,105, 2,009–2,025, 2,106–2,155 | 410 | one shared context object (stage, layer, groups, shapes, images); `resetStage`, `placeNode`, `fitContent` replace the repeats listed below; `buildNode`, `markSelection`, `focusCharacter` |
| ~~`composables/useKnotsGraph.ts`~~ done 5c (2026-11-28), 339 lines: the sim, the blobs and the pinned positions; the page calls `build`, `paint`, `kick`, `stop`, `refit`, `drop`, `unpinOne` / `unpinAll`. `rememberedSlider` stays in the page: it is three sliders' worth across three views, and timelinePrefs has no `loadPref` / `savePref` to fold it into. RelationsApp 1,297 → 1,029. Tests: useKnotsGraph.test.ts (19); 23 mutations all caught once three gaps were closed | 446–519, 790–1,027 | 310 | `plural` for the hand-built plural at 996 |
| ~~`composables/useRelationsViews.ts`, or one file per builder~~ done 5c (2026-11-28) as `utils/relationsViews.ts`, 902 lines: the six builders as `buildX(stage, views)`, each starting with `clearStage`, the chain's drag state now local to `buildChain`. RelationsApp 2,386 → 1,297. Konva's test fake moved to `test/utils/fakeKonva.ts`, shared with the page test. Tests: relationsViews.test.ts (24); 17 mutations of the two modules all caught once three gaps were closed | 1,108–2,005 plus the chord data 189–319 | 1,030 | the six builders given one signature. ~~the chord data~~ done 5c (2026-11-28): `utils/relationsChord.ts`, 165 lines (`factionsOf`, `chordMatrix`, `inPick`, `chordRows`, `chordPickLabel`), and the knot-room dial and the genogram overlay fade went to relationsLayouts as `knotRoomPx` / `overlayFade`; RelationsApp 3,055 → 2,883. Tests: relationsChord.test.ts (9), relationsLayouts.test.ts; 12 mutations all caught |
| ~~`composables/useStageShot.ts`~~ done 5c (2026-11-28) without the composable: only this window has the size and paper panel, so its state stays here. What both windows repeated went to imageExport (`pngOf`, `copyPng`, `downloadPng`) and `noNativeMenu` to modal; the two now give the same error texts. RelationsApp 2,883 → 2,848, MapApp 5,682 → 5,650. Tests: imageExport.test.ts, modal.test.ts (10 mutations all caught), and real-app copy and save cases in relations.spec.ts and map.spec.ts, which catch the picture in the page so a run leaves the clipboard and Downloads alone — nothing exported a picture in an e2e test before | 2,157–2,269 | 115 | imageExport; the same code as MapApp 3,776–3,806 (Dup-11) |
| ~~`components/RelationsSidebar.vue`~~ done 5c (2026-11-28): 529 lines with its styles; fourteen knobs by v-model, the lists by props, emits focus, toggleCategory, resetView, unpinAll. The three rules the sidebar and the picture panel share went to `styles/relationsShared.scss`. RelationsApp 2,848 → 2,386. Tests: RelationsSidebar.test.ts (11, every block and knob; 16 mutations all caught) | template 2,321–2,579 | 300 + styles | props mode, lists, categories, chordRows; v-model the knobs; emits focus, toggleCategory, resetView, unpinAll |

The page keeps the watchers, the stage wrapper and the menu at 2,632–2,666. ~~That menu is not kept inside the window today~~ done 5c (2026-11-25): one watcher runs `keepOnScreen` on it, with a test; the backdrop is left as it is.

**Riskiest coupling.** `mountStage` and every builder write the module-level stage variables; the simulation tick, `shotBox` 2,175 and `fitToWindow` 2,137 read them. Konva handlers inside the builders write page refs (`selectedId`; `pathFrom` / `pathTo` in matrix; `treeRootId` in tree; `chordPick`; `menu` / `menuPick`). The deep watcher at 2,080–2,095 repeats `rebuild`'s switch on mode; the slider watchers (2,062–2,070) both save and redraw; `mountStage` hooks export into drawing (`layer.on('draw')` → `refreshShotDims`, mousedown → `shotOpen = false`). The sidebar binds about seventeen refs and calls `G.categoryColor` itself. Every builder starts with `cancelAnimationFrame(raf)` + `linkGroup.destroyChildren()` (794, 1,118, 1,295, 1,489, 1,609, 1,709, 1,851); `buildNode → position → shapes.set → nodeGroup.add` repeats in tree, arc, sociogram and chain; `getClientRect({skipTransform: true})` at 1,588, 1,679, 1,994, 2,139, 2,176; the edge style at 816, 1,358, 1,546, 1,646, 1,916. Chord sets the stage scale itself and matrix draws its own grid. ~~Error formatting is repeated seven times and the `OpenCharactersWindow` catch twice~~ (done 5c: `failureReporter`, and the double-click calls `openInCharacters`); the `G.seedPositions` branch at 803 is dead.

**Tests.** No component test. `e2e-real/relations.spec.ts` checks that the stage draws, that all seven views draw without `.rel-error`, and that the path finder, search and the year scrubber work. relationsGraph, relationsLayouts and imageExport have unit tests for the helpers only. The sandbox suite does not open this page, so a split needs a mount test first.

#### `components/TimelineCanvas.vue` — 2,566 lines

**Blocks.** Script 1–2,219 · template 2,221–2,396 (176) · style 2,398–2,566 (169: overlays 2,399–2,443, menu 2,444–2,565).

**Script.** Module state 25–87 (eight Konva layers; mini and reference caches; `tooltip` 83, `cursor` 84) · viewport and caches 109–201 (`clearLanes` 128, `evictNode` 133, `getActiveRanges` 152, `toggleRange` 174) · menu and item actions 203–367 (`contextMenu`, the measure refs, the distance points, `clampToBoundaries`, `addBoundaryItem`, `addBookmark`, `removeBoundaryItem`, `deleteItem`) · layer stack 369–428 (`LAYER_STACK`, `syncLayers`) · watchers 430–573 · grid 575–1,021 (`renderCalendarOverlay`, `rungLabelWidth`, `renderGrid`; `RenderUiLayer` at 1,540 belongs here too: the now line, the axis, the data range) · items 1,023–1,538 (`renderItems` with mini 1,116 and bookmarks 1,182, `renderWithDimming`, `renderLifeline`, `renderAgeStripes`, `renderReference`) · hover 1,577–1,743 · navigation 1,745–1,888 (`jumpToYear`, `animateJumpToYear`, `stepTick`, `applyPan`) · `onMounted` 1,891–2,178 (creates the stage and sets `window.__timelineStage`; `positionMenu`, `resolveTimeAtPos`; the contextmenu, click, drag, middle-button pan and wheel handlers) · teardown and `defineExpose` 2,180–2,219.

| Piece | From | ~Lines | Reuses / notes |
| --- | --- | --- | --- |
| ~~`components/TimelineContextMenu.vue`~~ done 5c (2026-11-25), 279 lines; TimelineCanvas 2,534 → 2,297. It emits what was picked and the canvas acts; the two distance setters became one `setDistancePoint`; `keepOnScreen` replaced the guessed sizes, which let a character's menu run off the bottom (released as a fix). The backdrop stayed hand-written: `backdropClose` closes on click, this closes on press, and a right-click on it must close too. Tests: TimelineContextMenu.test.ts and e2e-real timeline-context-menu.spec.ts — there was no menu test before, the sandbox suite never opened it | template 2,272–2,395, styles 2,444–2,565, state 203–217 | 280 | `keepOnScreen` replaces `positionMenu`'s guessed menu sizes (230×320, 200×120, 220×380); `backdropClose` replaces the hand-written backdrop; `.popmenu` (D-14) for the look |
| ~~`composables/useTimelineItemActions.ts`~~ done 5c (2026-11-28), 65 lines: the marker and delete actions plus `hasTimelineStart` / `hasTimelineEnd`, each resolving true once the store holds the change; the canvas's `fromMenu` closes the menu and redraws. The flag maths went to timelineLayout as `timelineBounds` / `clampToBounds`. The item accessors lost their snake_case fallbacks, which nothing sends. TimelineCanvas 2,259 → 2,189. Tests: test/composables/useTimelineItemActions.test.ts, timelineLayout.test.ts; timeline-context-menu.spec.ts now deletes whatever a failed test left, after one stray end flag hid every event from the tests after it | 233–367 | 140 | in: store, a redraw, `evictNode`, `clearLanes`; out: the actions, `clampToBoundaries`, `hasTimelineStart` / `hasTimelineEnd` |
| ~~`composables/useTimelineGrid.ts`~~ done 5c (2026-11-28), 429 lines: the ruler (`renderGrid`), the calendar bands, the hidden-range strips and their open/fold buttons, the flags, and the fixed layer (`renderUi`, was `RenderUiLayer`); it owns which ranges are open (`getActiveRanges`) and the flags' px for the template. `pan(deltaX)` is the grid slide the navigation's `panned` used to inline; `rangesChanged` lets the canvas clear lanes and redraw the items after a fold. The band maths went to timelineLayout as `overlayBand`, `bandStarts` and `bandRects`; the quarter fallback no rung reached is gone, so is the `props.timelineItems` fallback for the flags. TimelineCanvas 1,976 → 1,478. Tests: test/composables/useTimelineGrid.test.ts (12), timelineLayout.test.ts | 152–182, 575–1,021, 1,540–1,567 | 500 | in: viewport, the grid / boundary / ui layers, layout settings, mini mode, `rangesChanged`; out: `renderGrid`, `renderUi`, `pan`, `getActiveRanges`, `boundaryStartPx` / `boundaryEndPx` |
| ~~`composables/useTimelineItems.ts`~~ done 5c (2026-11-28), 748 lines: the full-size nodes and their lanes, the mini rail, bookmarks, picture thumbnails, BL-15's lifeline, BL-66's underlay with its age slits, and the pulse. It owns the five layers they draw on and every node cache; the canvas still stacks the layers (`syncLayers`) and decides when to draw. The canvas's three cache-clearing sites are now `resetNodes()` (new layout settings), `resetMini()` (mini mode toggled) and `dispose()` (teardown); the item accessors are exported for the canvas's hover and click code. TimelineCanvas 1,478 → 789. Tests: test/composables/useTimelineItems.test.ts (35, with 12 mutations all caught) | 120–151, 185–201, 1,023–1,538, 1,594–1,651, 1,713–1,743 | 650 | takes timelineNodes, the lane helpers and `characterAbsolute` with it |
| ~~`composables/useTimelineNavigation.ts`~~ done 5c (2026-11-28), 190 lines: the jumps, the tick step, the pan, the store sync, and the left-drag, middle-button and wheel gestures with their window listeners; the canvas keeps `viewport` and hands in `redraw` and `panned` (the grid slide). `takeDrag()` replaces `hasDragged`, `isPanning()` the two flags the hover read, `stop()` the teardown lines. The pure maths went to timelineLayout: `nextTick`, `skipHiddenRange`, `midPanDelta`, and the cursor's `cursorLabel`. An animated jump past a flag used to leave the now year on the year asked for; it now lands on the flag (released as a fix). The LOD animation watcher and `updateStageSize` stayed: they are grid and lane work. TimelineCanvas 2,189 → 1,976. Tests: test/composables/useTimelineNavigation.test.ts (16), timelineLayout.test.ts | 109–119, 518–573, 1,745–1,888, 2,036–2,157 | 330 | out: `viewport`, `stepTick`, `jumpToYear`, `animateJumpToYear`, `applyPan`, `updateStageSize`, `hasDragged` |
| ~~`components/TimelineOverlays.vue`~~ done 5c (2026-11-28), 134 lines: the blur past the flags, the hover line and its date, the item tooltip and the distance bracket, with every style the canvas had; the bracket's computeds came with it and read the store themselves. `CursorState` and `TooltipState` are exported for the canvas's refs. Found on the way: the bracket used every hidden range, opened or not, and the open set was not reactive, so opening a range left the bracket where the fold had put it. The canvas now passes `getActiveRanges()` and `expandedRangeIds` is a `reactive` Set (released as a fix). The tooltip clamp stayed in the canvas. TimelineCanvas 789 → 688. Tests: test/components/TimelineOverlays.test.ts (9), a reactivity case in useTimelineGrid.test.ts, and real-app cases for the hover line (timeline-canvas-interaction.spec.ts) and the bracket (timeline-context-menu.spec.ts) | template 2,225–2,269, styles 2,399–2,443 | 120 | props cursor, tooltip, measure, boundary px; `placeTip` could replace the clamp at 1,706, but it works in window coordinates where `.canvas-tooltip` is `position: absolute` (2,430) |

**Riskiest coupling.** `viewport`: navigation writes it and every renderer reads it (about twenty `getXFromTime(... viewport ...)` calls), as do the cursor, `resolveTimeAtPos` and the measure overlay. `renderGrid()` + `renderWithDimming()` are called together about thirteen times. Four places clear different subsets of the caches (`clearLanes` 128, `evictNode` 133, the mini-node loop at 146 / 438 / 463, the full reset 432–452). Props versus store: `dimmableItems` (91) and `timelineSettings` (92) are props nobody reads, the script uses `store.dimmableItems` (496, 1,332); the template reads `props.layoutSettings` while `LAYER_STACK` and `resolveTimeAtPos` read `store.layoutSettings`. The `onMounted` closure holds the drag state (`hasDragged` 2,038, read by the click handler 2,002–2,030), repeats the boundary branch and the item-id parsing `split('-').slice(1).join('-')` (1,973–1,989 and 2,011–2,025), and rewrites `ItemIndex` on `props.timelineItems` (1,892–1,903). Outside contracts: TimelineApp calls `stepTick`, `animateJumpToYear`, `jumpToYear` and `applyPan` on two instances (532–547, 590–605); `window.__timelineStage` and the `.grid-label` node names are read by `test/ruler-probe.ts` (213–244), `e2e/canvas-layers.spec.ts` and `e2e/pan-perf.spec.ts`; `gridLayer`, `uiLayer`, `refreshItems` and `updateStageSize` are exposed and nothing calls them. Duplicates: the cubic easing at 543 and 1,810; `[3, 6, 8, 9]` at 199 and 1,899 (and EditItem 189); the pulse tween twice; the item objects in `addBoundaryItem` and `addBookmark`; `renderReference` repeats `renderItems`' placement maths. Dead: `applyDimming` 1,312, `findNextFullYear` 1,832, the splitpanes CSS import at 6. **Done 5c (2026-11-25):** one `easeOutCubic`, one `pulse(node, blur)` (full mode now takes the theme's accent like mini mode did; `#818cf8` is that accent's fallback), one `addMarker` behind `addBookmark`/`addBoundaryItem`, one `openBoundaryMenu` and one `hitItemId` for the two stage handlers. TimelineCanvas 2,297 → 2,259. timeline-context-menu.spec.ts gained the bookmark, boundary-flag and pulse cases.

**Tests.** No component test; `TimelineApp.test.ts` mocks the component (45–60) and checks the parent's calls. Unit: timelineNodes, timelineLayout (and .extended), gridTicks, canvasTheme. Sandbox e2e: canvas-layers (layer count and order, the mini-rail swap, labels on top), pan-perf, timeline-ruler, timeline-canvas (chrome only). Real e2e: timeline-canvas, timeline-canvas-interaction (drag and wheel pan, LOD, minimap), timeline-ruler, timeline-reference. The context menu went first; contrary to what this said, no suite opened it, so it got its own (see the row above).

#### `pages/EditItem.vue` — 2,426 lines

**Blocks.** Script 1–986 · template 988–1,615 (628) · style 1,617–2,426 (810). Template and style are 59 % of the file.

**Script.** Setup 42–65 (`ITEM_TYPES` 56) · form state 70–182 (`item` 70–99; the four date refs; tags, appearances, story and chapter refs, images; lookups; flags; template refs) · type rules 187–217 (`isRangeType`, `hasSide`, `hasStemBox`, `hasOpenEnds`, `filteredCharacters`, and `findBestSubYearLod` 206, a pure function) · loading 223–395 (`loadData` resets 39 refs and runs five calls in one `Promise.all`; calendar parsing 332–347; `holdDate`) · unsaved changes and closing 397–456 (`snapshot`, `isDirty`, `pendingLoad`, `requestClose`, `discard`, `keepEditing`, `warnIfDirty`) · keyboard 458–493 (`tabPath` 469, `useShortcuts('edit')`) · host messages and lifecycle 496–550 · tags 552–593 · place 596–684 · characters 687–774 · stories 776–822 · books 824–905 · save 907–960 (the only validation is the `loadFailed` check at 912) · images 962–985.

| Piece | From | ~Lines | Reuses / notes |
| --- | --- | --- | --- |
| ~~`composables/useItemEditor.ts`~~ not done (2026-12-07): with the sections out the page is 1,192 lines, and what is left of its script (load, dirty, save, images) is the page itself; a composable with this one user would only move it | 42–145, 187–456, 496–538, 907–960 | 470 | `findBestSubYearLod` moved to lodDates.ts 5c |
| ~~`components/ItemTagsField.vue`~~ done 5c (2026-12-07), 147 lines: `v-model` the tags, prop `topTags`, owns the box, its 200 ms search and the suggestions; exposes `input` for `tabPath`; emits `error` | template 1,207–1,240, script 148–152 and 552–593, style 1,915–2,001 | 190 | v-model tags; prop topTags; exposes its input for `tabPath` |
| ~~`components/ItemPlaceSection.vue`~~ done 5c, 267 lines: `v-model:location-id`, `v-model:expanded`, props `maps`, `timelineId` and `mentioned` (the page still finds the places in its text, which its two text fields mark); the overlay stays inline, not `BaseModal`, so Esc keeps its meaning; exposes `closePicker()` | template 1,292–1,377, script 596–684, style 2,024–2,088 | 260 | mapTree and placeMatcher (already); `BaseModal` for the overlay at 1,345–1,375; exposes `descPlaces`, `placeMarks` |
| ~~`components/ItemCharactersSection.vue`~~ done 5c, 303 lines: `v-model` appearances, characters, dismissed and expanded; props `itemId`, `timelineId` (the item's, where it was the URL's) and `mentionedOnly`; `appearanceOf` moved to characterItems and takes the default, so the page's `attachDetectedCharacters` builds the same row; exposes `closePicker()` | template 1,379–1,473, script 158–168, 195–201 and 687–774, style 2,090–2,166 | 300 | `BaseModal` for the overlay at 1,424–1,471; characterItems `initials` takes a CharacterItem where `characterInitials` (745) takes a name, so it is not a drop-in; exposes `attachDetectedCharacters`, `charEntities`; emits error |
| ~~`components/ItemReferencesSection.vue`~~ done 5c, 349 lines: `v-model` storyRefs, chapterRefs, stories and expanded; owns the story filter, the 250 ms book search, the chapters and the BL-88 make-on-the-spot buttons; exposes `closePicker()` | template 1,475–1,580, script 171–182 and 776–905, style 2,270–2,342 | 330 | v-model storyRefs, chapterRefs; prop allStories; emits error |

The page keeps the header, the dates and details sections, images, keyboard handling and the modals. The shortcut hints at 1,008 (`{{ MOD }}+S`) and 1,012 (`Esc`) hard-code what `keyHint('edit', …)` returns.

**Riskiest coupling.** `item` is read and written by every section. `loadData` resets refs that belong to every section, including `showPlacePicker` and `placeFilter`, which are declared later (599–600). `snapshot()` serialises tags, appearances, storyRefs and chapterRefs, so the children must write the parent's refs. `saveError` and `creatingRef` are shared by characters, stories and books. **Esc:** the cancel shortcut (483–489) closes the image, character, story and place pickers; if the pickers move onto `BaseModal`, `useModalGuard` makes `useShortcuts` skip its handlers while a modal is open (shortcuts.ts 199), so Esc changes meaning. Decide that before the move. `tabPath` reaches into child DOM (`descRef.value?.el`, `endDateRef.value.$el.querySelector('input')`). The description field (1,024–1,036) binds `charEntities`, `placeMarks(descPlaces)` and `attachDetectedCharacters`, which come from two different sections. `addImage` calls `save(false)` first when the item is new. Shared scoped styles: `.section`, `.field`, `.collapsible-*` and `.btn` across sections; `.chip` (tags, place, stories); `.suggestions` (tags, books); `.picker-overlay` 2,168–2,268 (place, characters). Duplicates: the item object (70–99 and 228–258); `isRangeType` and `hasOpenEnds` test the same thing; the appearance object (701–707 and 734–741); two debounce timers (200 and 250 ms); `[3, 6, 8, 9]` at 189. **Done 5c (2026-11-25):** one `blankItem(type, timeline)`, `hasOpenEnds = isRangeType`, one `appearanceOf(char, role)`, and `findBestSubYearLod` in lodDates.ts with its own test (the hint lines already used `keyHint`). **Done 5c (2026-12-07):** the four sections are components and the shared rules are `styles/editItem.scss`, `@use`d by the page and each section. The page owns every list the save and the dirty check read, and the sections edit them through `v-model`; each section keeps its own pickers, filters and debounces, which reset because the form unmounts while it loads (so `loadData` no longer resets them). Esc asks every section's `closePicker()` and only asks to close the window when none was open. `tabPath` reads the tag box through the field's `input`. EditItem.vue 2,411 → 1,192. Tests: test/components/EditItemSections.test.ts (20), an `appearanceOf` case in characterItems.test.ts, and two sandbox cases in edit-item.spec.ts (the sections, and Esc closing a picker before it asks about unsaved changes).

**Tests.** `test/components/EditItem.test.ts` (27 tests): loading, type options, save / cancel / error, Ctrl+S, colour, top tags, Side, the MentionedOnly default, Cancel / X / beforeunload with unsaved changes, Escape, CloseRequested, and LoadItem arriving over a form with or without unsaved changes. Sandbox e2e: edit-item.spec.ts (renders and saves against the mock bridge). Real e2e: editItem-characters.spec.ts (attach from the picker, detection on blur, inline character creation, open ends saved, a discarded item not carrying over). The best-covered of the eleven, which is why it is second in the order at the end of this section.

#### `pages/ArchiveApp.vue` — 1,771 lines

**Blocks.** Script 1–426 · template 428–714 (287) · two **unscoped** style blocks 720–1,296 (`ar-`/`ab-`) and 1,302–1,771 (`ap-`): 1,047 lines, 59 % of the file, and twelve Archive* children depend on them.

**Script.** Setup and `failed` 42–53 · constants 55–77 · Items-tab state 79–123 (`useMultiPick`) · data refs and derived lists 125–194 · `loadArchive` 196–223 (seven calls in one `Promise.all`) · navigation 225–246 · dates 248–257 · row actions 259–310 · trash and close 312–397 · lifecycle 399–425 (a 150 ms debounced reload on five host messages).

| Piece | ~Lines | Reuses |
| --- | --- | --- |
| ~~one archive stylesheet, the two unscoped blocks as they are~~ done 5c (2026-11-25): `styles/archive.scss`, pulled in with `@use` like `mapShared`; the compiled CSS is byte-for-byte the old blocks'. ArchiveApp.vue 1,770 → 717 lines | 1,047 | — |
| ~~`composables/useArchiveData.ts`~~ done 5c (2026-12-07), 176 lines: the reads, every list with the trash left out, the refs maps, the hidden births and deaths, `loose`, and `showOnTimeline` with its `revealing` | 130 | archiveItems (`archiveRows`, `whereabouts`, `looseEnds`) |
| ~~`composables/useArchiveTrash.ts`~~ done 5c, 114 lines, with the close in it: `KIND_NAMES` is gone, a kind is its own name and `plural` makes the summary | 110 | `plural` replaces the `KIND_NAMES` singular/plural pairs |
| ~~`composables/useArchiveClose.ts`~~ not made: the close is the trash's (it asks about drafts, then empties the trash), so it is in `useArchiveTrash`, and the browser's leave guard with it | 60 | — |
| ~~`components/ArchiveItemsTab.vue`~~ done 5c, 175 lines: owns the chips, sort, search and ticks, kept alive with `v-show`; a tick is dropped by a watch on `items` when its item leaves the list, which also unticks a birth that went with a trashed character | 140 | useMultiPick (its `drop(key)` is what `toTrash` hand-writes at 274), ArchiveMultiSwitch, ArchiveBulkBar, HoverTip |
| ~~`components/ArchiveTrashTab.vue`~~ not made: about twelve lines of template, left in the page | 30 | — |

**Riskiest coupling.** `trash`/`trashed` is read by `pool`, every listed/live list, `binnedOwned`, `trashSummary` and `trashHasShared`, and written by eight `@trash` bindings plus `toTrash`, `restore` and `emptyTrashAndClose`, so the data and trash composables lean on each other. Forward references: `hiddenEvents` (86) reads `liveCast` (183), `pool` reads `binnedOwned` (186). `const open = unsaved()` in `requestClose` shadows the `open()` row action. The children consume the unscoped CSS (twelve use `ap-`, four `ab-`, most tabs `ar-row`/`ar-empty`/`ar-search`/`ar-pick`), so the stylesheet moves first and alone.

**Tests.** Nothing mounts ArchiveApp and there is no archive e2e test. The child tabs are tested (ArchiveMediaTab, ArchiveMisc, ArchivePeopleAndPlaces, ArchiveStoriesTab, ArchiveTagsAndNotes), as are archiveItems and useMultiPick. **Since then:** test/pages/ArchiveApp.test.ts (22) mounts the page and e2e-real/archive.spec.ts (5) drives it. **Done 5c (2026-12-07):** ArchiveApp.vue 717 → 380 lines; the page keeps the tabs, the navigation between them, the dates and the row actions. New tests: useArchiveTrash.test.ts (11: each kind's delete, a failed delete, something trashed while it empties, the leave guard), useArchiveData.test.ts (13) and components/ArchiveItemsTab.test.ts (9); the page test passes unchanged.

#### `pages/CalendarApp.vue` — 1,576 lines

**Blocks.** Script 1–611 · template 613–1,065 (453) · scoped style 1,067–1,576 (510).

**Script.** Setup 16–32 · metadata 34–42 · LOD profile 44–161 (add form, drag to reorder, `autoSetLod`, `syncLodStepFractions`) · help and collapse 163–177 · year structure 179–246 · season day-of-year dialog 248–272 · memorable days 274–315 · fractions 317–350 · tick distance 352–376 · watchers 378–398 · persistence 400–598 (`parseYearDefinition`, `buildYearDefinition`, `validate`, `buildPayload`, `save`, `exportCalendar`).

| Piece | ~Lines | Reuses / notes |
| --- | --- | --- |
| ~~`composables/useYearDefinition.ts`~~ done 5c (2026-12-07), 260 lines: months and year length in step, the week's day arrays, seasons and `applySeasonDOY(firstDay)`, memorable days, `parse` (throws on bad JSON; the page says so) and `build` | 230 | calendarDef `parseCalendarConfig` covers months, seasons and memorable days but drops month short names and day names, so it is not a drop-in |
| ~~`composables/useLodProfile.ts`~~ done 5c, 188 lines: takes the year, so the sync watcher lives with the profile; `rememberAbsent()` after a load, `profileJson()` for the save. `addLodLevelManual` had no caller and is gone | 170 | — |
| ~~`utils/lodFractions.ts`~~ done 5c (2026-11-25), with its own test | 35 | `toFraction`, `parseFraction` |
| ~~`components/CalendarLodSection.vue`~~ done 5c, 247 lines: takes the profile whole as `lod` and edits it in place, every hand edit still setting `lodManuallyEdited`; the tick-distance help is its own `openHelp` key | 125 + CSS | its edits must still set `lodManuallyEdited` |
| ~~`components/CalendarSection.vue`~~ done 5c, 99 lines: `v-model:open-help`, props `id`, `title`, `help`, `count`, an `#actions` slot for the switches; each section folds itself. The shared rules are `styles/calendarEditor.scss`, `@use`d by the page and both sections | 25 | the collapsible header, info button and help bubble that repeat six times; SettingHint is the nearest piece but tips on hover where this toggles on click |
| ~~the season dialog on `BaseModal` / `useModal`~~ not done: on BaseModal, Esc and Enter would change meaning and the panel would drag; it stays inline on `backdropClose` | — | replaces the inline `backdropClose` markup |

`SEASON_PALETTE` and `seasonSegments` are copied in CalendarPanel.vue (7, 98–105); `SEASON_PALETTE` again in CalendarViewModal.vue:36.

**Riskiest coupling.** The watcher at 394–398 runs from the year structure into the LOD profile, skipped when `lodManuallyEdited` is set, and inline template handlers set that flag (721, 732, 741–742). `isScalingMonths` is a plain `let` shared by three sites and reset on `nextTick`; `lodAbsentKeys` is a non-reactive `Set` filled in `onMounted`. ~~The default four-level LOD array appears twice~~ (one `yearAndWider()` since 5c). `buildYearDefinition` reads about fourteen refs. `save` and `exportCalendar` duplicate validation and error handling. The year JSON is parsed by hand in four places: here, CalendarViewModal 44–64, YearCalendarApp 46–62 and calendarDef.

**Tests.** `test/pages/CalendarApp.test.ts` (415 lines) covers render, `autoSetLod` and fractions, `lodManuallyEdited`, sync order, save validation, the export payload, `applySeasonDOY`, memorable days, the YearDefinition JSON and `seasonSegments`. **It reads 21 setup names through `wrapper.vm`** (`seasons` 17×, `memorableDays` 13×, `lodLevels` 12×, `addMemorableDay` 9×), so the composables' returns must be destructured back into the page's setup scope. Also e2e-real calendar.spec.ts and calendar-switching.spec.ts. **Done 5c (2026-12-07):** CalendarApp.vue 1,559 → 693 lines; the page keeps the metadata, the load, validation, save and export, the season dialog and the memorable-days modal, and destructures the composables back into its setup, so the page test reads the same names (one test now folds Memorable Days by its header instead of calling `toggleCollapse`). New tests: useYearDefinition.test.ts (18), useLodProfile.test.ts (14), components/CalendarSections.test.ts (16).

#### `components/TimelineSettingsModal.vue` — 1,446 lines

**Blocks.** Script 1–411 · template 413–1,074 (662) · scoped style 1,076–1,446 (371).

**Script.** Props and emit 16–22 · draft state 24–144 (`local` with twelve fields; `initLayout` 40–134 with about 88 defaults; `localLayout`) · presets 146–162 and 334–349 · search and tabs 164–199 (a watch that highlights matches straight in the DOM) · colour and alpha 201–274 (eleven `alphaPairs`, `adoptLayout`) · style options 276–295 · prefs 297–304 · discard guard 306–315 · load 317–332 · save 351–410 (five writes in a `Promise.all`; eleven fields copied into `store.settings` in place).

**Template.** Search 415–424 · tabs 426–431 · General 436–543 · Canvas 546–762 · Overlays 765–903 · Panels 906–1,050 · footer and the three modals 1,055–1,073. Repeated controls: 98 `s-label` rows, 38 colour rows (11 with alpha), 16 toggles, 30 number inputs, 3 FontPickers.

| Piece | ~Lines | Reuses / notes |
| --- | --- | --- |
| ~~`utils/layoutDefaults.ts`~~ done 5c (2026-11-25): `initLayout`, `expandShortHex`, `parseHexAlpha`, `buildHexAlpha` in one file with its own test, not a separate `hexAlpha.ts` | 95 | `initLayout(ls)` |
| ~~`composables/useAlphaColors.ts`~~ not needed (2026-12-07): `SettingColorRow` reads its swatch and opacity off the field itself, so the eleven `alphaPairs`, their watchers and the re-pointing in `adoptLayout` are gone, and a stale pair can no longer write the old preset's colour back | — | `parseHexAlpha`/`buildHexAlpha` |
| ~~`composables/useSettingsDraft.ts`~~ done 5c (2026-12-07), 195 lines; `save()` copies `local` but the preset id instead of eleven fields by hand | 110 | timelinePrefs `loadSwatches`/`saveSwatches`, `loadDefaultLodMask`/`saveDefaultLodMask`, `lodMaskSummary` |
| ~~`composables/useSettingsSearch.ts`~~ done 5c, 27 lines | 35 | — |
| ~~`SettingsGeneralTab` 110 · `SettingsCanvasTab` 215 · `SettingsOverlaysTab` 140 · `SettingsPanelsTab` 145~~ done 5c: 168 · 236 · 95 · 62, each taking the whole draft as one prop; the shared form CSS in `styles/settingsForm.scss` | 610 | props `local`, `localLayout`, `alphaPairs`, mutated in place; General emits `edit-swatches` and `pick-lod`; SettingHint, FontPicker |
| ~~`SettingColorRow.vue`, `SettingToggle.vue`~~ done 5c: two root nodes each, so they sit in the two-column grid | — | the 38 colour rows and 16 toggles |

The shell keeps BaseModal, ConfirmModal, SwatchEditorModal and LodMaskModal.

**Riskiest coupling.** `localLayout` is bound by about eighty `v-model`s across the four tabs and written by the eleven alpha watchers, `adoptLayout` and the async `selectedLayoutId` watcher. The search queries `.section-title`/`.s-label` under `modalBodyRef`, so it depends on every tab's DOM and class names. `snapshot()` serialises `local`, `localLayout`, `swatches`, `defaultLodMask` and `defaultMentionedOnly`; whatever moves must stay in it. The filter display-mode radios (487, 491) call `store.setFilterDisplayMode` at once, outside the draft, the snapshot and Cancel. `save()` repeats `local`'s field list by hand.

**Tests.** `TimelineSettingsModal.test.ts` (471 lines) covers render, the `PixelsPerSubtick` round-trip, both saves, swatches, the LOD mask, header mode, the error message, Esc/X/Cancel and the discard guard. It works through selectors (`.btn-save`, `.btn-cancel`, `.swatch-preview`, `.lod-summary`, `.error-msg`, `.bm-*`, `.lod-row`) and never `vm`, so the tabs can move under it unchanged. Also e2e-real timeline-settings.spec.ts. **Done 5c (2026-12-07):** TimelineSettingsModal.vue 1,336 → 208 lines: the search, the tab bar, the four tabs over one draft, the discard guard and the three dialogs. The modal's 43 tests pass unchanged. New tests: composables/useSettingsDraft.test.ts (11, draft and search), components/SettingsTabs.test.ts (11, the two rows and the four tabs).

#### `pages/MapCastApp.vue` — 1,353 lines

**Blocks.** Script 1–413 · template 415–815 (401) · style 817–1,353 (537).

**Script.** Tabs and zoom 26–56 (a non-reactive `asks`) · errors and sending 57–69 · keys and lifecycle 71–112 · persistence 114–136 · people list 138–186 · spotlight card 188–232 · layout 234–270 (`resizeCard`) · menu 272–289 · chart catalogue 291–403 (`CHARTS`, `CHART_HELP`, `openPick`) · settings 405–412.

| Piece | ~Lines | Reuses |
| --- | --- | --- |
| ~~`components/CastPeopleList.vue`~~ done 5c (2026-11-29), 327 lines: who is on the map — the boxes, the names that pick out, the search, All and None, the grouping and its folds, each group's box and colour, and the name the map picks out kept in view. The search and the folds stay the page's and come in by `v-model`, because the list is gone while a chart's tab is up and they are kept per timeline; it emits `send`, `spot`, `hover` and `menu`. `follows` and `followCommand` moved to `utils/mapCast.ts`, for it and the page's right-click menu. 23 tests, and 2 for the util; MapCastApp 997 → 710; all 65 mutations caught once two gaps were covered (a grouping with an unheaded section, and a search that empties every group) | 315 | `follows`, `followCommand`, `reveal` |
| ~~`components/CastDetailCard.vue`~~ done 5c (2026-11-29), 171 lines: the one picked out — where they are and why, the journeys and distance over the story or the range, a dozen of their company until asked for the rest, and every stop, the one reached kept in view, each setting the clock. It emits `spot`, `hover` and `clock` for the page to send on; its height is set on it from outside, since the grip that drags it is the page's. `count` gave way to `plural`, and `reveal` moved to `utils/modal.ts` for it and the list. The headings, lines, counts and chips it shares with the page are `styles/castShared.scss`. 17 tests | 250 | `plural`, `reveal` |
| ~~`components/CastRangeFacts.vue`~~ done 5c (2026-11-29), 71 lines: the range in words, with its fold and the fold's per-machine memory (`mapCastRangeFolded`) moved in with it. 6 tests. With the card: MapCastApp 1,236 → 997; all 65 mutations caught once four gaps were covered (a stop starting on the clock's moment, a range from 0, and `reveal` a pixel short of the edge and on a non-HTML row) | 40 | `plural` |
| ~~`composables/useCastChartTabs.ts`~~ done 5c (2026-11-29), 177 lines: which charts have a tab (per machine, `mapCastCharts`), the one up and what it asks the map (a place, two people, the stretch zoomed into), the zoom steps and their undoing by a new range, a click through to another chart, and the flyout that picks the tabs, with `CHARTS`, `CHART_HELP` and `TIMED_HELP`. The page's Escape asks `unzoom()`, and the map's charts go through `take()`, which drops one sent for the tab before last. There is no `useMenu`, so `openPick` keeps `keepOnScreen` like the other menus. 18 tests; MapCastApp 710 → 568; all 41 mutations caught | 75, plus `CHARTS`/`CHART_HELP` 70 | `keepOnScreen`, `isTimed` |
| ~~`components/MapCastSettings.vue`~~ done 5c (2026-11-29), 130 lines: the map's own settings at the foot of the window — movement, trail length, flight, descent fade, roads shown and what places show — and the Debug build's frame timings. It holds nothing: it shows the `prefs` the map sent and emits `send` with just the one that changed. The fold heading it shares with "How to read this" is written out in each. 8 tests; MapCastApp 568 → 475; all 27 mutations caught | 130 | `ROADS_SHOWN` |
| ~~`components/CastWhoMenu.vue`~~ done 5a (58ebb0a), 44 lines, used by MapApp and this page; each keeps its own placing with `keepOnScreen` | 90 | shared with MapApp 4,793–4,814; `keepOnScreen` |

**Riskiest coupling.** One `state` ref is replaced whole on every message from the map; `zooms` is written by `onKey`, `go`, the template and a watch; `asks` is non-reactive on purpose; `send` is called from everywhere.

**Tests.** None mount it. `mapCast.test.ts` covers `clockKey`, `listSections`, `followSection`; `isTimed`, `loadMapCastView` and `saveMapCastView` have none.

#### `components/CastCharts.vue` — 1,257 lines

**Blocks.** Script 1–520 · template 522–889 (368) · style 891–1,257 (367). Props `chart`/`state`/`zoomed`; emits `send`/`ask`/`go`/`zoom`/`menu`.

**Script.** `only<K>()` narrowing 37–48 (nine charts) · constants 50–60 (`count` at 59 is a `plural` copy) · empty/fixable/readout 62–99 · people 101–125 · time axis and drag zoom 127–188 (`let swept`; `sweepStart` adds window listeners) · storyline 190–213 · weave 215–310 · heat/crowd/strips 312–351 · apart 353–405 · tables 407–455 · met 457–488 · sankey 490–519.

| Piece | ~Lines |
| --- | --- |
| ~~`composables/useChartPeople.ts`~~ done 5c (2026-11-29), 56 lines: what every chart does with a person or place — pick out (again lets go), point (the dot swells; the line above says who, when the chart has one), fly, the menu, dim/lit, the one picked out drawn last, and a place's own chart — with `WHO_TIP` and `PLACE_TIP`. The toggles, "+N more" and scroll the charts share are `styles/chartShared.scss`. 8 tests | 30 |
| ~~`composables/useChartLines.ts`~~ done 5c (2026-11-29), 136 lines: where a moment falls across a time chart, the storyline's paths, and the weave's threads, names, dotted leads and place bands, in the charts' SVG units; `furthest` is the top of how far apart, for the frame's axis and the parent's readout. `ZOOM_TIP` and `CLICK_TIP` joined the other tips in useChartPeople. 14 tests | 120 |
| ~~`components/ChartTimeFrame.vue`~~ done 5c (2026-11-29), 565 lines: the frame the six time charts share, with the clock's click, the drag to zoom, heat, one place's crowd, the life strips and how far apart. `readout` and `apartAt` are models: the parent still says how far apart on the line above and keeps the pickers. 22 tests; with useChartLines: CastCharts 865 → 244; 124 of 127 mutations caught once two gaps were covered (someone never in the story, the clock at the chart's very start). The three left are equivalent: `>=` in `furthest`, a name lead that only a pushed first-column name would need (they never are), and the crowd's floor of one under whole-number counts | 530 |
| ~~`components/ChartTables.vue`~~ done 5c (2026-11-29), 175 lines: the people and places tables, each with its own sort (numbers biggest first, names A to Z by locale). A person's row picks out, flies, has the menu and swells the dot; a place's opens its chart and nothing else. It has no readout, as the line above is hidden on this tab. 8 tests; CastCharts 1,257 → 1,062; all 60 mutations caught once seven gaps were covered (columns with equal test values, numbers that sort the same as text, names that sort the same by code as by locale, the places table's own sort, a place's colour that jsdom dropped, and the caret on every column) | 150 |
| ~~`components/ChartMet.vue`~~ done 5c (2026-11-29), 118 lines: who met whom, a name and its own square per person, a square each way for two who met, darker the more often, the best-connected 26 until asked for everyone. `readout` and `all` are models; the charts keep `all`, so it outlasts a tab away (a test pins that). 9 tests | 90 |
| ~~`components/ChartSankey.vue`~~ done 5c (2026-11-29), 150 lines: the roads travelled, the busiest 30 until asked for the rest; a place opens its own chart. It needs no `state`, so it emits `go` itself instead of taking `useChartPeople`. 7 tests; with ChartMet: CastCharts 1,062 → 865; all 69 mutations caught (the parent's wiring among them) once three gaps were covered (the folded size, one meeting, a road that bends) | 125 |

About 200 lines stay: 244 did, the empty notes, the pickers, the readout line and how far apart in words. `count` already gave way to `plural` with CastDetailCard.

**Riskiest coupling.** `readout` is written from template handlers in every chart (ten sites) plus `point`/`pointThread`; `swept` is shared by three handlers on one element; `frameHeight` reads six charts; the same five-handler set on a person repeats five times (576–580, 588–592, 637–642, 786–790, 811–815); the pointer-share maths repeats at 146, 159, 302, 372. The `ChartState` / `CastCommand` unions in `utils/mapCast.ts` are the contract between the map, this component and MapCastApp. No Konva code overlaps MapApp.

**Tests.** None mount it; mapCharts.test.ts and storyline.test.ts cover its helpers.

#### `bridge/api.ts` — 1,114 lines

**Blocks.** Imports 1–39 (a runtime `useTimelineStore` import; the store imports `BackendAPI` and `logError` back) · error types 41–72 · error reporting 74–138 (`alertFailure` is the one `window.alert`, deduped over 5 s; `logError` never rejects) · pending requests 140–148 · transport 150–240 (a module-level side effect at 161–171 opens the socket) · `sendRequest` 242–272 (30 s timeout) · global error handlers 274–301 · `BackendAPI` 306–1,045: `send`, `request`, `onHostMessage`, then **144 wrappers, every one a one-liner** (132 `this.request`, 12 `this.send`) · `handleIncoming` 1,047–1,098 · webview listener 1,100–1,114.

| Piece | ~Lines | Holds |
| --- | --- | --- |
| ~~`bridge/transport.ts`~~ done 5a, 337 lines | 290 | 41–304 plus reply correlation and the webview listener; exports `BridgeError`, `logError`, `installErrorReporting`, `post`, `sendRequest`, `IS_BROWSER_HOST`; keeps the one-time side effects |
| ~~`bridge/pushes.ts`~~ done 5a, 41 lines | 55 | the push branch of `handleIncoming`, `hostListeners`, `onHostMessage`; since 5c it imports no store: the timeline store hands it `onStorePush` |
| ~~`bridge/api/timelines.ts`~~ done 5a as `bridge/actions/timelines.ts`, 193 lines | 130 | 333–397, 720–739, 741–787 |
| ~~`bridge/api/items.ts`~~ done 5a as `bridge/actions/items.ts`, 178 lines | 140 | 399–459, 873–887, 889–922, 940–966 |
| ~~`bridge/api/world.ts`~~ done 5a as `bridge/actions/world.ts`, 283 lines | 260 | 461–535, 537–657, 659–718 |
| ~~`bridge/api/app.ts`~~ done 5a as `bridge/actions/app.ts`, 146 lines | 170 | 789–871, 924–938, 968–1,044 |

~~`api.ts` stays as a ~40-line facade~~ done, 20 lines: `BackendAPI = { send, request, onHostMessage, ...timelines, ...items, ...world, ...app }`. The 55 files that import it and the 28 tests that `vi.mock('@/bridge/api')` still see one object.

**Done in 5a (2026-11-25).** The domains live in `bridge/actions/`, not `bridge/api/`: a folder beside `api.ts` with the same name makes `@/bridge/api` mean two things. The wrappers call the imported `request`/`send`, not `this.*`, so nothing depends on `this` any more. `transport.ts` hands a message that is not a reply to `onPush`, which `pushes.ts` sets as it loads. `api.ts` is 20 lines; a test in api.test.ts checks no wrapper name is in two domains, since spreading them would quietly drop one. ~~**The circular import is not ended**~~ ended in 5c (Dup-14): the store sets `onStorePush`, so no bridge file imports a store.

**Riskiest coupling.** The wrappers call `this.request`/`this.send`, so the spread domain objects need `this` to be the facade; no caller destructures a method today. The side effects at 161–171 and the global handlers must run exactly once. The only shaping anywhere in the wrappers is renames and defaults: `CreateNewProject` sends `'CreateProject'` with `author ?? ''` and `calendarId ?? null`; `OpenCharacterTimeline` sends `'OpenTimeline'` with `readOnly: true`; `LoadTimelineData` sends `'GetTimelineData'`; `GetAllTimelines` sends `{args: []}`; defaults sit in `GetItemForEdit`, `GetTopTags`, `OpenMapWindow`, `OpenMapCastWindow`, `CreateLayoutPreset`, `SaveHiddenRange`, `Get/SetMiscSetting` and `ExportTimeline`. `timelineStore.loadTimelines` bypasses its wrapper and calls `BackendAPI.request` directly.

**Tests.** api.test.ts (212 lines: send/request mechanics and eight payload shapes), transport.test.ts (282: queueing, correlation, error replies, offline, timeout, alerts, Vue error logging, dedupe), browserHost.test.ts (177). No test spies on `request` or `send`. Lowest-risk split of the eleven: no logic moves.

#### `stores/timelineStore.ts` — 793 lines

**Blocks.** One setup store, 21–793: state 22–85 (about fifty refs) · character focus 87–121 · reference and year offset 123–137, 189–200, 268–305 · getters 151–172 · loading 177–185 and 307–425 (`loadTimelineData` guarded by `_loadSeq`; eleven `GetMiscSetting` calls at 379–392) · view persistence 202–266 (the 1 s debounced `VIEW_KEY` watcher; `openView`, `firstLook`) · items and notes 427–587 (`upsertItem` 468–524; eleven one-line setters) · undo 589–598 · toggles 600–622 · filters 624–722 · LOD and calendar 725–765 · return 768–792.

Composables called inside the store's setup and spread into its return, so `useTimelineStore()` keeps its shape for the 32 source files and 14 tests that call it (none uses `$patch` or `storeToRefs`):

| Piece | ~Lines | Holds / reuses |
| --- | --- | --- |
| ~~`stores/timeline/useFilterState.ts`~~ done 5c (2026-11-25), 152 lines: the filter refs, `filteredItems`/`dimmableItems` and the fourteen actions; the link maps stayed in the store, which writes them while loading and in `upsertItem` | 200 | the filter refs, link maps, `filteredItems`, `dimmableItems`, the filter and preset actions, `syncStories`, `syncTag`, one `indexLinks(response)` for the three grouping loops; filterMatcher |
| `stores/timeline/useViewState.ts` — not done: `loadTimelineData` writes the LOD and view refs and `openView` reads the items, so it would be plumbing, not a separation | 150 | centre, viewport and LOD refs, `tickDistance`, `lodZoomIn/Out`, `openView`, `firstLook`, `pulseItem`; timelineLayout `tickDistanceOf` |
| `stores/timeline/useMiscToggles.ts` — not done: the load sets every toggle from one `Promise.all`, and each setter is three lines | 90 | the toggles, `performantPanning`, year offset with its watcher, `load(tlId)` |
| ~~`stores/timeline/useReference.ts`~~ done 5c, 65 lines; `withoutMarkers` moved to `stores/timeline/markers.ts` (the store re-exports it) so the slice does not import the store | 60 | `reference`, `referenceError`, load / clear / restore |
| ~~`stores/timeline/useCharacterFocus.ts`~~ done 5c, 60 lines | 50 | characterRelations `relationOtherId` |
| core `timelineStore.ts` | 250 | project, items, notes, hidden ranges, undo, `loadNotice`, `loadTimelineData`, `upsertItem`, `calendarConfig`, `activeFormatRegistry` |

**Riskiest coupling.** `loadTimelineData` writes every slice and checks `_loadSeq` at 308, 312 and 393; `restoreReference` takes the same sequence number. `upsertItem` spans core, filters and focus. Six misc-setting keys are string literals in both the load (381–390) and the setters (606–659). Duplicated logic: `lodZoomIn`/`lodZoomOut` (731–751), the three grouping loops (332–346), four copy-on-write blocks in `upsertItem` (487–516), the tag sort in both `syncTag` and `upsertItem`. `loadNotice` is written from six components and `readOnly`/`characterFocusId` from TimelineApp.

**Tests.** timelineStore.test.ts (445) and timelineStore.extended.test.ts (668) cover state, setters, items, notes, undo, LOD, past/future, character focus, the three `sync*`, hidden ranges, layout settings, `loadTimelines`, the reference, and the view a timeline opens on with its 1 s save. **The filter-rule and preset actions (624–722) have no unit test**; only e2e-real timeline-filter.spec.ts drives filtering. Write those first, then split.

### Duplication across pages

Numbered Dup-1… so they don't collide with the audit's B/R numbers or the decision log's D numbers.

| # | What | Where | One home |
| --- | --- | --- | --- |
| Dup-1 | `failed(what, ex)` | MapApp 184–187, MapCastApp 62–65, ArchiveApp 50, CharactersApp 90 | ~~one helper beside `logError`~~ done 5a: `utils/failureReporter.ts`, not in api.ts, because 28 tests mock `@/bridge/api` whole |
| Dup-2 | hand-rolled plurals | MapApp 2,799–2,806, 2,815–2,819, 2,877, 4,590; MapCastApp 463–465, 472; CastCharts `count` 59; ArchiveApp `KIND_NAMES` | ~~`utils/plural.ts` (D-28)~~ done 5a for these four files. Hand-rolled plurals remain in ArchivePlaceBar, ArchiveSessions, CharacterFamilyModal, ImagePickerModal, MapInfoPanel, SessionChangesImportModal, TimelineNotesPanel, calendarMath and relativeRule; each goes when its file is next touched |
| Dup-3 | the who-menu markup and `.map-menu` CSS | MapApp 4,793–4,814 / 5,700–5,758; MapCastApp 773–796 / 1,295–1,352 | ~~`CastWhoMenu.vue`~~ done 5a: the entries only; each page keeps its positioned box and what a pick does |
| Dup-4 | menus placed by `keepOnScreen` inside `nextTick` | MapApp 3,447–3,469; MapCastApp 278–281, 399–403 | ~~a pointer-placed variant~~ done 5c (2026-12-07): `keepOnScreenWhenOpen(at, el)` in modal, one watcher per menu; MapApp, MapCastApp, useCastChartTabs and RelationsApp use it |
| Dup-5 | `isFollowed` and the fold toggles | MapApp 1,965; MapCastApp 140 | `utils/mapCast.ts` — the cast window's half done 5c: `follows` and `followCommand`, over what the map last said. MapApp's `useMapCast` keeps its own, over a `Set` it owns |
| Dup-6 | the spotlight toggle `=== id ? null : id` | MapApp 2,307; MapCastApp 191; CastCharts 104 | ~~a two-line `toggle(ref, id)`~~ closed (2026-12-07): after 5c each is one line local to its file; a helper would be longer than what it replaces |
| Dup-7 | `valueOf` | CastCharts 60; MapCastApp 411 | ~~`utils/mapCharts.ts`~~ closed (2026-12-07): one line in each file after 5c, not worth a shared home |
| Dup-8 | CSS `.side-block`, `.icon-btn`, `.side-note`, `.search-row`, `.search-icon`, `.twisty`, `.place-dot`; `.chart-pick` = `.cast-pick`; the search-row markup | MapApp 5,022–5,165 / 4,182–4,188; MapCastApp 837–934 / 566–572; CastCharts 900, 909–919, 1,102–1,112 | ~~one map stylesheet~~ done 5a: `styles/mapShared.scss`, `@use`d inside each scoped block. `.map-menu` is the union of the two copies. CastCharts' one-line `.side-note` and `.chart-pick`/`.cast-pick` are left |
| Dup-9 | pointer-capture resize saved to localStorage | MapApp `startDockResize` 146–163; MapCastApp `resizeCard` 244–258 | ~~a `useDragSize`~~ done 5c (2026-12-07) as `followPointer(e, move, done)` in `utils/pointerDrag.ts`: the capture, the listeners and the end, which is the part that was the same. Each caller keeps its own geometry. useSideWidth, BaseModal and MapInfoPanel had the same five lines and use it too. Four of the five ended on `pointerup` only, so a lost capture left the move listener attached; it now ends on whichever comes first. Tests: pointerDrag.test.ts (3), and a cast-card drag test in MapCastApp.test.ts; 11 mutations all caught |
| Dup-10 | `clockKey` handling with button blur | MapApp 1,834–1,845; MapCastApp 88–93 | ~~`utils/mapCast.ts`~~ done 5c (2026-12-07): `spaceForClock(e)`. The two had drifted: the cast window ate Space on a button tabbed to, the map let it press the button; both now do what the map did |
| Dup-11 | stage export: blob / copy / save / `noNativeMenu` | MapApp 3,756–3,816; RelationsApp 2,201, 2,237–2,242, 2,255, 2,276 | ~~`composables/useStageExport.ts` over imageExport~~ done 5c: `pngOf` / `copyPng` / `downloadPng` in imageExport, `noNativeMenu` in modal |
| Dup-12 | `SEASON_PALETTE`, `seasonSegments`, and the year JSON parsed by hand | CalendarApp; CalendarPanel 7, 98–105; CalendarViewModal 36, 44–64; YearCalendarApp 46–62 | `utils/calendarDef.ts` — palette and segments done 5c (`seasonColor`, `seasonSegments`, tested); the year JSON done: `readYearDefinition` is the one full reading, for the editor (`useYearDefinition.parse`), CalendarViewModal, YearCalendarApp and CalendarPanel's day labels. It throws on bad JSON and uses the editor's defaults; a missing relative rule stays missing, so the viewer still says it cannot be read, and only the editor fills a default. `parseCalendarConfig` stays apart on purpose: it is the canvas's reading, with its own fallbacks (Gregorian on a corrupt definition, `name.slice(0,3)` for a blank short name). Tested; 18/18 mutants caught |
| Dup-13 | misc-setting keys as string literals | timelineStore 381–390 and 606–659 | ~~one `KEYS` object~~ done 5a: module-level constants beside `REFERENCE_KEY`; the three App Settings uses are exported |
| Dup-14 | the store ↔ api circular import | api.ts 1–39, timelineStore | ~~ended~~ 5c (2026-11-25): the store sets `onStorePush` as it loads and holds its own push branches, so no bridge file imports a store; a test reads `bridge/` to keep it so, another that the store hears a push before the page listeners |
| Dup-15 | `[3, 6, 8, 9]`, the type ids that take a range | TimelineCanvas 199, 1,899; EditItem 189 | ~~one `RANGE_TYPE_IDS`~~ done 5a as `SIDELESS_TYPE_IDS`: 6, 8 and 9 aren't ranges; what they share is having no side |
| Dup-16 | the cubic easing and the pulse tween, each written twice | TimelineCanvas 543, 1,810 | ~~one `ease` in timelineLayout~~ done 5c: `easeOutCubic` and `pulse` local to TimelineCanvas, their only user |
| Dup-17 | error formatting ×7, the `OpenCharactersWindow` catch ×2 | RelationsApp 757, 2,288 and five more | ~~Dup-1's helper~~ done 5c |
| Dup-18 | per-page `localStorage` prefs | RelationsApp 446–519 (`rememberedSlider`, `loadPinned`); MapCastApp 114–136, 234–270; MapApp 146–163 | export timelinePrefs `loadPref` / `savePref` (7–21) |
| Dup-19 | hard-coded shortcut hints | EditItem 1,008, 1,012 | ~~`keyHint('edit', …)`~~ done 5a |

**Dead code found on the way** (removed in 5a), each a one-line delete: RelationsApp's `G.seedPositions` branch (803); in TimelineCanvas `applyDimming` (1,312), `findNextFullYear` (1,832), the splitpanes CSS import (6), the unread props `dimmableItems` and `timelineSettings` (91–92) and the four `defineExpose` members nothing calls; and the "nine views" in RelationsApp's header comment and the repo's `CLAUDE.md`, where there are seven.

**Quick wins** — an hour each, no behaviour change, covered by the tests that exist: Dup-1, Dup-2, Dup-3, Dup-8, Dup-13, Dup-15, Dup-19, the dead code above, and the api.ts facade split. **Where to start on the big ones:** `timelineStore` (tests exist; with api.ts it ends the circular import), then `EditItem` (27 component tests and two e2e suites), then `TimelineSettingsModal` (its tests go through selectors), then `CalendarApp` (its tests go through `vm`, which constrains the shape), then the Archive stylesheet, then `TimelineCanvas` starting with its context menu (the sandbox suite covers the layers and the menu), and `RelationsApp` and the map trio last, after a mount test has been written for each of the four.

---

## 6. The rules the code follows now

So the next pass keeps them:

- **Handlers don't catch.** One note on `DataActions` says why; the dispatcher's catch is the error rule.
- **Hosts are transport plus fallback.** Anything both hosts need lives in `StoryTimeline.Data`, as `BridgeDispatcher`, `ImportPortrait` and `ImportMapPicture` do.
- **The wire is a contract.** A changed action, payload or reply changes `docs/03-bridge-protocol.md`, `bridge-mock.ts` and the action lists in `DataActionsTests` in the same change.
- **No `window.confirm` / `alert` / `prompt`.** `browserHost.ts` is the one exception left, and it is one fewer than before.
- **Reuse before writing:** `plural`, `withoutMarkers`, `useMenu`, `placeTip`, `keyHint`, `.btn`, `.popmenu`, `BaseModal`, `ConfirmModal`.
- **No schema migrations** in this worktree (D-5), so it can be tried against real data and abandoned.
- **Four suites before "done":** vitest, `vue-tsc`, the sandbox Playwright config, `dotnet test`. The real-app suite and the WinForms app need a session with the Windows app on screen.
