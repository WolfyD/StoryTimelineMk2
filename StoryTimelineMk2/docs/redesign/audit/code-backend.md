# Backend code audit: KISS/SOLID refactor plan

**What was audited:** the tree at `C:\Users\radic\Desktop\AISandbox\redesign\StoryTimelineMk2`. The audit was read-only: nothing was built, run, installed or changed. Date 2026-10-01.

**Scope**
- The WinForms host: `Program.cs`, `Forms/`, `Bridge/`, `WebView2EnvironmentFactory.cs`.
- `StoryTimeline.Data/`: the bridge, the repositories and the services.
- `StoryTimeline.Server/`.
- The WPF `Installer/`.
- Tests were read only to judge coverage.

**Conventions**
- Paths are relative to the repository root. `Data/` means `StoryTimeline.Data/`.
- A reference is written `file:line` or `file:a-b`.
- Sizes are physical lines, comments included.

**Assumptions** (stated rather than verified by running anything)
- **A1. Foreign keys are enforced on ordinary connections.**
  - No production code sets `PRAGMA foreign_keys`, apart from `Data/Database/TimelineExporter.cs:276` and `Data/Database/DatabaseImporter.cs:299`.
  - Every other `ON DELETE CASCADE` therefore depends on the bundled e_sqlite3 default. `SchemaMigratorTests.cs:36` has to switch foreign keys *off*, which implies they are on by default.
  - One line settles it: `PRAGMA foreign_keys` on a live connection. If A1 is wrong, deleting a timeline orphans its rows everywhere.
- **A2. The scope of "Duplicate timeline" is the owner's call.** That covers whether maps, per-timeline misc settings and session history should be copied. §1 reports what is lost today, not what must be kept.
- **A3. Reserved tables are not dead code.** `relationship_types`, `timeline_calendars` and `item_characters` are reserved (BL-17, multi-calendar, character links). Code that touches them is never called dead here.
- **A4. Nothing in the bridge protocol changes** unless it says so explicitly. That covers action names, JSON shapes, PascalCase by default and camelCase only where `[JsonPropertyName]` sets it. Every refactor below is shape-preserving.

---

## 0. Executive summary

Written at the end of the pass (2026-10-02), so it says what was found and what became of it. The decision numbers are in `decisions.md`.

- **Fifteen bugs** (§1). Ten are fixed in the worktree: the open bridge (B1, D-31); the `'undefined' failed` replies and the double error box (B8, B13, D-32); the malformed message that never got a reply (B9, D-37); `OpenExternalUrl` (B10) and `SetCalendarYear` (B7, D-36); the half-deleted character (B11, D-35); the recursive folder copy (B12, D-34); the server's missing pump and the racy `CreateTimeline` (B14, D-36 and D-37); and B15 as marked. Five are not: B2, B3 and B4 change what Duplicate, Export and Import do to data and need the owner's scope call (A2) first; B5 and B6 are the host's dialogs and need the Windows app on screen.
- **Nine dead-code items** (§2). Seven removed, one half removed (the other half is reserved for BL-17), one left for the owner (D5).
- **Refactors.** Done: R-D1, one dispatcher for both hosts (125 lines in place of two copies), and R-D2, handlers that don't catch, so the net answers every failure once. Not done: R-H1 to R-H6 (about 1,100 lines of WinForms that this pass could build but not run), R-D4 (the `DataActions` split), R-D3 (payload helpers) and R-D5 (shared exports) were done 2026-11-25. Sizes today: `MessageRouter.cs` 1,220 lines (was 1,300); `DataActions*.cs` 1,779 over fifteen files, the largest 230 (was 1,277 plus 348 in two); `BridgeSession.cs` 161 (was 188).
- **What held.** A4: no bridge shape changed; every action name, payload and reply reads as it did. A1 was not verified by running `PRAGMA foreign_keys`; it is one line and should be.
- **Verification** after the last change: .NET 522 tests, vitest 1,247 in 79 files, `vue-tsc` clean, sandbox Playwright 108 passed and 6 skipped. Everything in `Forms/` and `Bridge/MessageRouter.cs` is built, not run.
- **Order for the next pass:** B2, B4 and B3 together, on one shared table list (§7, R-D6 and R-D7); then R-H4, which clears B5 and B6 and touches no form; then R-D4, so the action list cannot drift; then the rest of the host (R-H1 to R-H3, R-H5, R-H6) one form at a time, `f_Calendar` first.

---

## 1. Real bugs (evidence-backed; fix these before any refactor)

Severity: **H** means data loss or a security hole. **M** means wrong behaviour a user will hit. **L** means latent or cosmetic.

### B1 (H, security): the browser build can be driven by any website
- **Where:** `StoryTimeline.Server/ServerApp.cs:51-70`.
  - `/bridge` accepts every WebSocket upgrade and never checks `Origin`.
  - The comment at `ServerApp.cs:21-22` calls binding to loopback "the entire security model".
- **Why loopback is not enough:**
  - Browsers do not apply the same-origin policy to WebSockets. Any page the user has open can connect to `ws://127.0.0.1:5123/bridge`.
  - That page can then run every data action: `DeleteTimeline`, `MoveDataFolder`, `SetDataRoot`, `ExecuteImportDB`, `ApplySessionChanges`, and the rest.
  - `/upload` (`StoryTimeline.Server/FileEndpoints.cs:43-67`) accepts cross-origin multipart POSTs too. A multipart POST is a "simple request", so the browser sends no preflight.
- **Fix** (about 10 lines):
  - Reject the request with 403 when an `Origin` header is present and is not the server's own origin (`http://127.0.0.1:{port}` or `http://localhost:{port}`).
  - Put the check before `AcceptWebSocketAsync` and at the top of `/upload` and `/export`.
- **Test:** add a foreign-`Origin` case to `StoryTimelineMk2.Tests/Server/BridgeServerTests.cs`.

### B2 (H, data loss): Duplicate timeline silently drops data
- **Where:** `Data/Database/TimelineRepo.cs:149-279`, a 130-line method. It copies hand-written column lists that were written before later migrations and never updated.
- **What goes wrong:**
  - **Characters lose columns:** `first_name`, `last_name`, `faction`, `state`, `gender`, `show_on_timeline`, `use_highlight_color`, `shared` and `portrait_picture_id`. The columns were added in `MainDbMigrations.cs:1129-1135`, `1171-1174` and `1187`, and in later steps.
  - **Birth and death links are wrong:**
    - `characters.birth_item_id` and `death_item_id` are not remapped. The copy's characters still point at the **original** timeline's items.
    - The cloned type-7 items therefore have no owner.
    - Saving the character again generates a second birth item and a second death item.
  - **Items lose columns:** `open_start`, `open_end`, `open_fade` and `location_id`.
  - **Appearances lose columns:** `auto_detected` and `mentioned_only`.
  - **Tables not copied at all:** `character_relationships`, `timeline_hidden_ranges`, `timeline_filter_rules`, per-timeline `misc_settings`, `maps` and `locations`, `item_pictures`, and `layout_settings_locked`.
  - Notes and `item_chapters` *are* copied (`TimelineRepo.cs:250-265`), so the gaps are accidental, not a policy.
- **Coverage:** `TimelineRepoTests.cs:320-383` asserts only the legacy columns.
- **Fix:**
  - Rewrite the method as one `INSERT INTO t (cols) SELECT <cols with id remaps> FROM t WHERE timeline_id = @old` per timeline-scoped table.
  - Read the column list from `pragma_table_info(t)` at run time, so it cannot go stale again.
  - Use temp tables to map old ids to new ones for items, characters, maps and locations.
  - Scope per A2.
- **Test:** duplicate a fully populated timeline, then compare every column of every timeline-scoped table, ignoring ids.

### B3 (H, data loss): media in timeline export and import (.stlm) is broken in both directions
- **Export skips every current picture:**
  - `Data/Database/TimelineExporter.cs:195-197` tests `File.Exists(file_path)`.
  - Since the switch to relative paths, `file_path` holds a bare file name: `MediaRepo.cs:305` stores `"{guid}{ext}"`, and `MediaRepo.ResolvePath` (`MediaRepo.cs:417-421`) resolves it against the media folder.
  - `File.Exists` resolves it against the process working directory instead. Every picture added since the switch is skipped without a word, and `HasMedia` ends up `false`. Only legacy absolute paths are exported.
- **The pictures that are exported can collide:**
  - Zip entries are named after `file_name` (`TimelineExporter.cs:199`), which is the user's **original** file name (`MediaRepo.cs:306`).
  - Two pictures that were both called `map.png` produce duplicate entries.
  - On import, `ZipFile.ExtractToDirectory` (`TimelineExporter.cs:266`) throws on the duplicate, so the archive cannot be imported.
- **Imported pictures break in the UI:**
  - `CopyAndUpdateMedia` (`TimelineExporter.cs:612-643`) writes an **absolute** `file_path` (640).
  - The frontend builds every image URL as `base + FilePath` (`Frontend/src/utils/mediaUrl.ts:5-9`). Full-size images, the canvas and the lightbox all break.
  - Thumbnails keep working, because `MediaRepo.MakeThumb` resolves absolute paths.
- **Absolute paths also go stale:** they survive `MoveDataFolder`, which copies the Media folder but rewrites no paths (`Data/Bridge/DataActions.cs:1166-1197`).
- **Hardening:** the `file_name` read from the archive goes unsanitised into `Path.Combine` (`TimelineExporter.cs:627` and `631`). An absolute or `..\` name escapes the Media folder. The risk is low, because it takes a crafted .stlm file.
- **Coverage:** the tests only ever pass `includeMedia: false` (`TimelineExporterTests.cs:34`, `377`).
- **Fix:**
  - On export, resolve paths with `MediaRepo.ResolvePath` and name each entry `Media/{stored relative file_path}`.
  - On import, write back the relative name.
  - Apply `Path.GetFileName` to every name read from the archive.
- **Test:** export with `includeMedia: true`, import into a second data root, and assert that the file exists and `file_path` is relative.

### B4 (H, data loss): the .stlm archive leaves out timeline data, and "import with IDs" then destroys it
- **The export is missing tables:**
  - `ExportToZip` (`TimelineExporter.cs:166-186`) never writes these timeline-scoped tables:
    - `notes` (`MainDbMigrations.cs:150`; live through `NoteRepo`),
    - `item_chapters`,
    - `maps` and `locations`,
    - `story_locations` and `story_chapters`,
    - per-timeline `misc_settings`,
    - `character_link_dismissals`.
  - A plain round trip loses all of them.
- **"Import with IDs" deletes before it restores:**
  - It first cascade-deletes the live timeline (`TimelineExporter.cs:305-307`, with `foreign_keys = ON` at 276).
  - That wipes the timeline's current notes, maps, locations and chapter links, and the archive has nothing to put back.
- **"Import as new" breaks birth and death links:**
  - It copies `characters.birth_item_id` and `death_item_id` verbatim (`TimelineExporter.cs:402-411`), while the items get new ids (425-437).
  - The result is the same ownerless birth-item problem as B2.
- **Portraits:** they travel only when an exported item links the same picture. Pictures are collected through `item_pictures` alone (`TimelineExporter.cs:113-122`).
- **Inaccurate comment:** the filtered export (`characterId`) says "everything else in the archive is derived from the items" (`TimelineExporter.cs:42-45`). In fact characters (75) and relationships (136-137) are exported whole.
- **Fix:** one table list shared by Duplicate and Export (see R-D7), so the two "copy a timeline" paths cannot disagree again.

### B5 (M): a modal file dialog freezes all bridge traffic
- **Where:**
  - `MessageRouter.SetMapPicture` (`Bridge/MessageRouter.cs:1075-1100`),
  - `MessageRouter.SetCharacterPortrait` (`Bridge/MessageRouter.cs:1102-1123`).
- **What happens:**
  - Both show an `OpenFileDialog` inside `RunOnUi`'s **synchronous** `Invoke` (`MessageRouter.cs:198-210`), and `RunOnUi` runs on the process-wide data pump (`MessageRouter.cs:45-52`, `153`).
  - While the dialog is open, every window's bridge traffic stops.
  - Once the dialog has been open 30 s, every pending `request()` in every window times out.
- **Fix:** the `HostDialogs` pattern (R-H4): pick on the UI thread without blocking, then queue the work on the pump.

### B6 (M): work done in dialog callbacks bypasses the pump and freezes the UI
- **Where:**
  - ExportTimeline (`MessageRouter.cs:519`),
  - ExportSessionChanges (`MessageRouter.cs:558`),
  - ExportFullDB (`MessageRouter.cs:1199-1201`),
  - the three BrowseAndPreview* handlers (`MessageRouter.cs:569-596`, `1212-1237`, `1246-1271`),
  - ImportCalendar (`MessageRouter.cs:649-674`).
- **What happens:**
  - These handlers read the database and files inside `BeginInvoke` callbacks, on the UI thread and **outside** the pump.
  - That breaks the "single serialization point" invariant documented at `MessageRouter.cs:45-52`.
  - It also freezes every window for as long as a large export or VACUUM takes.
- **Fix:** same as B5.

### B7 (M): SetCalendarYear can dereference null
- **Where:** `MessageRouter.cs:725-734`.
- **What happens:**
  - The lambda at 732-733 reads the static `_yearCalendarWindow` again.
  - The `FormClosed` handler (715) and line 699 can set it to null between the check and the call.
  - The resulting NullReferenceException lands in `ThreadException` and opens `f_ErrorReport`.
- **Fix:** copy the field into a local variable before the check.

### B8 (M): some errors reach the user as "'undefined' failed"
- **Where:** eight catches in `Data/Bridge/DataActions.cs` reply `{ status = "error", detail = ex.ToString() }` with **no `message`**. They cover filter rules, filter presets and misc settings, at lines 1263, 1278, 1293, 1307, 1322, 1337, 1353 and 1370.
- **What happens:**
  - `Frontend/src/bridge/api.ts:1073` builds the error text as ``failed.message ?? `'${data.action}' failed` ``.
  - Replies carry no `action` field, so the user sees `'undefined' failed`.
- **Fix, at both ends:**
  - Build every error reply through one helper that always sets both `message` and `detail` (R-D2).
  - In `api.ts`, fall back to the action name the pending-request map already knows.

### B9 (M): a malformed message never gets a reply
- **Where:** `MessageRouter.cs:138-145` and `StoryTimeline.Server/BridgeSession.cs:148-153`.
- **What happens:**
  - Both log a parse failure and then return without replying, so the page waits the full 30 s timeout.
  - The MessageBox at `MessageRouter.cs:138-145` appears only when the form is non-null.
- **Fix:** reply with an error whenever the `messageId` can still be read; always show the error.

### B10 (M, security hardening): OpenExternalUrl will open anything
- **Where:** `MessageRouter.cs:1291-1298`.
- **What happens:**
  - It shell-executes whatever string the page sends: file paths, `.exe` files, `ms-settings:` URIs.
  - The page is trusted, but the app renders user-written content. Any HTML-injection bug in that content would become code execution.
- **Fix:** `Uri.TryCreate`, then allow only the `http` and `https` schemes.

### B11 (M): deleting a character is not atomic
- **Where:** `DataActions.cs:459-478`.
- **What happens:** the handler performs several dependent writes on separate connections. A failure part-way leaves a half-deleted character: generated birth and death items, links and the character row.
- **Fix:** add `CharacterRepo.DeleteCharacterFull(db, tx)`, mirroring `SaveCharacterFull` (`CharacterRepo.cs:120-161`).

### B12 (M): moving the data folder can recurse forever
- **Where:** `DataActions.CopyDirectory` (`DataActions.cs:1492-1499`), called at 1185 with the destination `newPath\Media`.
- **What happens:** if the chosen folder is inside the current Media folder, the copy walks into its own output until the path is too long, and leaves a deep tree of junk behind.
- **Fix:** refuse any `newPath` whose full path lies inside the current data root.

### B13 (M): one failure can raise two error popups, one of them `window.alert`
- **Where:** a request that fails in the host can trigger both of these:
  - the Dispatch safety-net MessageBox (`MessageRouter.cs:183-190`),
  - the page's `unhandledrejection` handler (`api.ts:278-282`), which calls `window.alert`. That alone breaks the "no generic prompts" rule.
- **Fix:**
  - Keep the host MessageBox, which carries the full stack.
  - Change the page handler to log only, or to show the app's own error modal, and never `window.alert`.

### B14 (M): the server does not serialize database access
- **Background:** `BridgeSession` processes each socket sequentially, but tabs run concurrently. The desktop relies on the global pump (`MessageRouter.cs:45-52`); the server has no equivalent. No journal mode is set anywhere (grep for `journal_mode`: no hits), so the database runs in rollback-journal mode.
- **What goes wrong:**
  - Concurrent writers retry on SQLITE_BUSY.
  - Check-then-act code races. `TimelineRepo.CreateTimeline` (25-48) checks the title on one connection, inserts on another, and reads `SELECT max(id)` (46) where it should use `last_insert_rowid()`. Two tabs creating timelines at the same moment can receive each other's id.
- **Fix:**
  - One process-wide pump, owned by the shared dispatcher (R-D1).
  - `CreateTimeline` on one connection using `last_insert_rowid()`.

### B15 (L): minor defects
- **Unguarded post:** `MessageRouter.cs:715`. The `YearCalendarClosed` handler posts to the opener without the liveness guard that 685 and 1056 use. **Done.**
- **Unescaped query value:** `Forms/f_Timeline.cs:191-192` puts `characterId` into the page query without `Uri.EscapeDataString`. It is harmless while ids stay GUIDs. **Done (D-39).** Built, not run.
- **`RunOnUi` race:** `MessageRouter.cs:198-210` checks `IsDisposed` and then calls `Invoke`. A window closing in between throws `ObjectDisposedException`. **Done:** the call is inside a try that swallows `ObjectDisposedException` / `InvalidOperationException` while the form is disposing.
- **Wrong marshalling target:** `Bridge/WebViewChannel.cs` marshals through `Application.OpenForms[0]` when it has no form. During shutdown that is the wrong form, or no form at all. **Not done:** making the form required touches `_parentForm` at ~45 sites; a restructure for the owner, not a fix for this pass.
- **Missing browser handler:** `browserHost.ts` has no `SetMapPicture` handler, so the map picture button fails in the browser build. **Done (D-39):** `SetMapPictureFromPath` + a `pickUploadThen` handler, the import bodies shared with the desktop through `DataActions.ImportPortrait` / `ImportMapPicture`.
- **Throw outside the try:** `HandleImportTimeline` (`DataActions.cs:1236-1239`) throws on a missing path before its own `try`. The dispatcher's catch still reports it. **Left:** the dispatcher's catch logs and replies the same way the inner one would.
- **Magic-value reply:** `HandleCreateProject` (`DataActions.cs:263-281`) replies a bare `-1` on failure instead of an error status. **Owner's call** (see the final report): the page reads `-1` as "that name is taken", which is a plain answer, not a failure.
- **Pointless replies:** the `Toggle*` actions (`DataActions.App.cs:144-175`) reply to messages sent fire-and-forget. This is only noise. **Done (D-39):** no replies; `ToggleSetting` is `void`.
- **Wrong log context:** `SetDataRoot` logs as `"SetDataFolder"` (`DataActions.cs:1161`), and `DeleteCalendar` logs without the `Bridge/` prefix. **Done.**
- **Closing sequence:** `f_Timeline.FormClosing` (310-344) calls `Application.Exit()` and finds `f_Main` by its name string (325-329). **Not done:** a desktop behaviour change that cannot be run here.
- **Stale comments:** `MessageRouter.cs:534-535` is inaccurate and `737-738` is stale. There is also a redundant double `BeginInvoke` hop at 743. **Done** with D8 and D-39 (the "desktop only" portrait summary was the last stale one).

**Status after the pass.** Fixed: B1 (D-31), B7 (D-36), B8 (D-32), B9 (D-37), B10 (D-36), B11 (D-35), B12 (D-34), B13 (D-32), B14 (D-36 the repo half, D-37 the pump) and B15 as marked above. **Not touched: B2–B6.** B2, B3 and B4 change what Duplicate, Export and Import do to data, and B2 and B4 need the owner's scope call (A2) first; they are the first things to take on next, with the shared table list of R-D7 as the fix for all three. B5 and B6 are the host's dialogs blocking the pump; the fix is R-H4 (`HostDialogs`), which is desktop code that this pass could build but not run, so it waits for a session with the Windows app on screen.

---

## 2. Verified dead code

Each item was grepped across the whole tree, including `Frontend/src/bridge/api.ts`, `browserHost.ts` and the bridge mock.

| # | What | Where | Notes |
|---|---|---|---|
| D1 | **ImportDB chain** | `api.ts:333-338` (`ImportDatabase`, no callers); `Bridge/MessageRouter.cs:218` (case) and `312-318` (`HandleImportDB`); `Database/DatabaseImportUI.cs` (all 40 lines; its only caller is `MessageRouter.cs:314`); `browserHost.ts:464-473` (contains `window.confirm` at 471); `bridge-mock.ts:357`; `DataActionsTests.cs:50` | The live path is `BrowseAndPreviewImport` → `ExecuteImportDB`. Deleting the chain also removes a `window.confirm`. **Done (D-38):** the whole chain is gone, `DatabaseImportUI.cs` and the then-empty `Database/` folder with it. |
| D2 | `CreateCalendar` | `api.ts:828-830`; `DataActions.cs:95`, `935-964`; `DataActionsTests.cs:24` | It is also non-transactional and full of magic strings, so it goes rather than gets fixed. **Done.** |
| D3 | `GetHiddenRanges` | `api.ts:910-912`; `DataActions.cs:101`, `1020-1026`; `DataActionsTests.cs:25` | Hidden ranges reach the page by another route. **Done (D-38).** |
| D4 | `GetNotificationSettings` | `api.ts:983-985`; `DataActions.cs:124`, `1374-1382`; `DataActionsTests.cs:30` | `SaveNotificationSettings` (1384) is live. **Done (D-38):** the page reads the two fields back through `GetAppConfig`, which already carried them. |
| D5 | `GetRelationshipTypes` | `api.ts:644-646`; `DataActions.cs:62`, `564` | **Owner decision.** It has no frontend caller, but `relationship_types` is reserved (A3). Keep `CharacterRepo.cs:503-532`. **Untouched.** |
| D6 | Test-only repository methods | `CharacterRepo.GetNetwork` (`CharacterRepo.cs:203-244`; only `CharacterRepoTests.cs:516`, `820`); `TimelineRepo.SaveTimeline` (`TimelineRepo.cs:103-117`; only `TimelineRepoTests.cs:296`, `311`) | Delete them, or move them into the tests as helpers. **Half done (D-38):** `SaveTimeline` and its two tests are gone. `GetNetwork` stays: `BACKLOG.md` BL-17 Phase 5 (the relations graph) names it as the walk that view will render, so it is reserved like D5. |
| D7 | `TableExists` / `TableExistsTx` guards | `TimelineExporter.cs:68, 95, 110, 126, 131, 136, 143, 146, 333, 335, 514, 523`, plus the helpers at `541-546` | `MainDbMigrations` creates every probed table before any export can run, so these branches can never be taken. **Done (D-38):** all twelve guards and both helpers removed; the export and the import both run against the app's own migrated database. |
| D8 | MessageRouter leftovers | Empty region headers at `376-378`, `1125-1135`, `1273-1287`; the orphaned `<summary>` at `813-819`; `_jsonOpts` (22), used once (612) | **Done (D-38)** for the headers and the summary, which now sits on `HandleSetCharacterPortrait`. `_jsonOpts` stays: a static options instance used once is the right shape, and a per-call `new JsonSerializerOptions` would be the anti-pattern (System.Text.Json caches its metadata per instance). |
| D9 | Unused local | `TimelineExporter.cs:606` (`cols`) | **Done (D-38).** |

Not dead, although it can look that way: `HandleGetAllPictures` (`DataActions.cs:785`) and every host push, which all have frontend listeners.

**Status after the pass (D-38):** D1, D2, D3, D4, D7, D8 and D9 are removed; D6 is half removed (`SaveTimeline` gone, `GetNetwork` reserved for BL-17 phase 5); D5 is the owner's. Every deletion was re-grepped first and verified afterwards: .NET 521 passing, vitest 1247 in 79 files, `vue-tsc` clean, sandbox Playwright 108 passed + 6 skipped. Counts after D-39 are in that decision.

---

## 3. WinForms host: per-file responsibility maps and smells

### 3.1 `Program.cs` (65 lines)

| Lines | Responsibility |
|---|---|
| 21-26 | `ThreadException` handler → `f_ErrorReport` |
| 27-31 | `AppDomain.UnhandledException`: **logs only**, nothing shown (breaks the error rule) |
| 35 | `DataActions.SystemPrefersDark = MessageRouter.OsPrefersDark`: a static hook wired to a method on the router (DIP) |
| 37-38 | `AppConfig.OnLoadError = (message, _) => MessageBox.Show(...)`: **discards the exception**, so no stack is logged (breaks the error rule; the server logs it at `StoryTimeline.Server/Program.cs:36-40`) |
| 40-49 | `DbInitializer` failure → `f_ErrorReport` (good) |
| 51-61 | `StatsDbInitializer` failure: non-fatal, reported (good) |
| 63 | `Application.Run(new AppStartupContext())` |

**Fixes**
- In `OnLoadError`, call `Logger.Error` with the exception and show `f_ErrorReport`.
- In `UnhandledException`, also try to show `f_ErrorReport`. The process is dying at that point, but the user should still see why.
- Move `OsPrefersDark` into a small `OsTheme` static class (R-H6).

### 3.2 `AppStartupContext.cs` (37), `Forms/f_splash.cs` (47)
- `OnMainReady` is `async void` with no `try`, so an exception there goes to `ThreadException`. That is acceptable, but a `try` → `f_ErrorReport` would give a clearer message.
- Nothing to refactor.

### 3.3 `WebView2EnvironmentFactory.cs` (65)
- Reads the `STORYTIMELINE_REMOTE_DEBUG_PORT` environment variable on every call (27).
- Builds the cache path in two places (32-35 and 47-49).
- Normal mode creates one browser process per window (29-37). That is intentional: it isolates each window's cache and localStorage.
- **Keep the subfolder names exactly as they are:** `main`, `timeline`, `edit`, `calendar`, `yearCalendar`, `characters`, `relations`, `map`. `f_Archive` and `f_MapCast` reuse `map`. Renaming a subfolder silently drops that window's localStorage.
- Refactor: one `CacheRoot` constant. Nothing else needs to change.

### 3.4 `Bridge/WebViewChannel.cs` (76), `Data/Bridge/BridgeHub.cs` (94), `BridgeMessage.cs` (20), `IBridgeChannel.cs` (14)
- **WebViewChannel:**
  - `Post` serializes with a bare `JsonSerializer`, which is what keeps bridge JSON PascalCase. **Do not add options.**
  - It marshals to `_ui ?? Application.OpenForms[0]`; see B15.
  - `PostCore` catches and logs (`Bridge/Post`).
- **BridgeHub** (weak-reference broadcast registry) is fine and covered by `BridgeHubTests`.
- **BridgeMessage:** `Payload` is a `JsonElement`. It is `Undefined` when the payload is absent and `Null` when it is `null`, and `TryGetProperty` throws on both. Normalise it once in the dispatcher (R-D1) to an empty object.

### 3.5 `Bridge/MessageRouter.cs` (1300 lines): the biggest SRP problem in the host

| Lines | Responsibility |
|---|---|
| 16-22 | Fields; `_jsonOpts` (22) is used only at 612 |
| 24-43 | **Seven static window fields** (global mutable state, the window registry) |
| 45-52 | `_dataPump`: static Task chain; serializes all SQLite traffic |
| 59-102 | `NotifyTimelineClosing`: six near-identical close blocks, an empty `catch { }` at 97, `f_AddEditItem.ForceCloseInstance()` at 101 |
| 104-128 | ctor: wires the DataActions hooks through `RunOnUi`; BridgeHub register and unregister |
| 130-154 | `OnWebMessageReceived`: parse (B9), then queue on the pump (153) |
| 159-192 | `Dispatch`: `_data.TryHandle`, else `RunOnUi(RouteMessage)`. The catch logs the full exception, replies `{status, message, detail}` and shows a MessageBox (183-190). **This is the one place that meets the error rule.** |
| 198-210 | `RunOnUi`: synchronous `Invoke` (see B5 and B15) |
| 212-281 | `RouteMessage`: 33-case switch (218 is dead, D1) |
| 287-310 | `HandleOpenTimeline`: finds `f_Main` by the name string `"f_Main"` (292) |
| 320-374 | `OpenAddEditItemWindow` (55 lines) |
| 382-474 | Window chrome actions. 415 calls `Invoke` while already on the UI thread. `WindowClose` (424-433) switches on the form type for `ConfirmedClose` (429-431), an OCP smell. |
| 476-483 | `GetSystemFonts` |
| 485-528 | `ExportTimeline`: dialog, then export; filename sanitizer #1 (499) |
| 531-567 | `ExportSessionChanges` (comment at 534-535 is inaccurate) |
| 569-596 | `BrowseAndPreviewSessionChanges` |
| 606-647 | `ExportCalendar`: `throw new Exception("Invalid calendar payload.")` (612); sanitizer #2 (628) |
| 649-674 | `ImportCalendar` |
| 676-723 | Calendar editor and year calendar windows (guard at 685; **unguarded post at 715**) |
| 725-734 | `SetCalendarYear` (B7) |
| 740-756 | `ApplyWindowSettings` (stale comment at 737-738, double hop at 743) |
| 763-767 | `SendToVue` / `ReplyToVue` |
| 773-811 | `AddImageToItem` |
| 824-1068 | `Open{Characters, Relations, FamilyTree, Map, Archive, MapCast}Window`, `ClosedByToggle`, `Announce`, `CloseMapCastWindow` (magic 960×700 at 919) |
| 1075-1123 | `SetMapPicture` and `SetCharacterPortrait`: modal dialogs inside `RunOnUi` (B5) |
| 1138-1148 | `OsPrefersDark`: registry read; `catch { return true; }` (1147) swallows the error |
| 1150-1271 | Data folder, full-DB export, import previews, backups folder |
| 1291-1298 | `OpenExternalUrl` (B10) |

**Recurring smells**

1. **Every dialog handler follows the same 15-25-line template** (roughly ten copies): `BeginInvoke` → `SaveFileDialog`/`OpenFileDialog` → work → reply. Each one replies with `ex.Message` only and does its database and file work on the UI thread, outside the pump (B6).
2. **Every `Open*Window` handler repeats the same steps** (roughly nine copies): find or create, position, bring to front, push context, clear the static field on `FormClosed`, handle toggle-close.
3. **One class, four jobs:** message transport, window registry, file dialogs and OS queries. That breaks SRP.
4. **Methods over 60 lines:** none in this file (`OpenAddEditItemWindow` is 55). The problem is the file's breadth, not the length of any method.

**Target:** about 200 lines, covering transport plus a 20-case switch that delegates to `HostWindows`, `HostDialogs` and `WindowChromeActions` (see §4).

### 3.6 `Forms/BorderlessFormBase.cs` (295)

| Lines | Responsibility |
|---|---|
| 17-38 | Win32 constants |
| 60-77 | ctor |
| 97-106 | `ApplyChromeColor` (reads `AppConfig`) |
| 118-139 | Rounded region |
| 145-150 | `StartWindowDrag` |
| 157-202 | Simulated maximize |
| 181-184 | `virtual PropagateTopMost`. **Overridden identically in 10 forms:** f_Main 30-34, f_Timeline 216-220, f_AddEditItem 195-199, f_Archive 104-108, f_Calendar 64-68, f_Characters 167-171, f_Map 134-138, f_MapCast 113-117, f_Relations 175-179, f_YearCalendar 115-119 |
| 209-243 | Off-screen guard |
| 245-293 | `WndProc` (resize hit-testing) |

The class is cohesive. The one smell is the override that every subclass copies, and it disappears once `WebViewForm` owns the WebView (R-H1). The empty `catch` around icon loading should log.

### 3.7 The ten WebView forms: one pattern copied ten times

| Form | Lines | Specific logic worth keeping |
|---|---|---|
| `f_Main` | 153 | Bounds kept in `SettingsRepo` with a 500 ms debounce `_moveTimer` (81-121); `#if DEBUG` Vite URL (13, 129-151); DevTools enabled in **both** branches (132, 135); **public `_messageRouter` field** (12), used by f_Timeline:334 |
| `f_Timeline` | 368 | Prewarm (46-115); context push `SetTimelineId` through `NavigationCompleted` (158-184, never unsubscribed at 178); per-timeline bounds (266-308); `ZoomChanged` push (259-263); child prewarm (222-236); update check (346-366, logs the message only); FormClosing exits the app (310-344) |
| `f_AddEditItem` | 244 | Prewarm (48-93); `LoadItem` push (163-168); confirmed close (34-36, 113-144); static instance plus `ForceCloseInstance` |
| `f_Characters` | 173 | Prewarm (39-100); `SetCharactersContext` push (124-142, never unsubscribed at 140) |
| `f_Relations` | 181 | Prewarm (47-107); `SetRelationsContext` push (131-149, never unsubscribed at 147); `SetTreeRoot` push (38) |
| `f_Calendar` | 108 | Prewarm (25-62) |
| `f_YearCalendar` | 174 | Prewarm (35-72); `SetCalendarYear` push (121-132, needless try); bounds (134-166) |
| `f_Map` | 140 | Prewarm (45-82) |
| `f_MapCast` | 119 | Bounds in `AppConfig.MapCastBounds` (82-111, shows a MessageBox on failure) |
| `f_Archive` | 110 | Confirmed close (22-23, 81-102) |

**Copied in every form:**
- `EnsureCoreWebView2Async` with `WebView2EnvironmentFactory`;
- `DefaultBackgroundColor = Color.FromArgb(15,23,42)`, the dark-first background. **Keep it; it prevents a white flash.**
- the `WindowCloseRequested` wiring;
- the `media.app` virtual-host mapping;
- `new MessageRouter(...)`;
- the choice between the dist URL and the Vite URL. Locations: f_Timeline 156-201 and 71-72, f_AddEditItem 189-192 and 224-227, f_Archive 61-70, f_Calendar 87-97, f_Characters 64-78 and 148-156, f_Map 115-123, f_MapCast 58-67, f_Relations 71-85 and 156-164, f_YearCalendar 96-104.
- A `Load` catch that shows a MessageBox with the full exception and closes the form. It meets the rule, but should use `f_ErrorReport` to match the rest of the app.
- A `.Designer.cs` file, nine in total. They differ only in `AllowExternalDrop`, `Size`, `StartPosition` and `Text`.

**Bounds persistence uses three mechanisms**
- `SettingsRepo` (f_Main), per-timeline settings (f_Timeline, f_YearCalendar) and `AppConfig` (f_MapCast).
- The clamp-to-screen code is duplicated: f_Main 88-95, f_Timeline 273-280, f_YearCalendar 145-149.
- The debounce timers are never disposed.

---

## 4. Window opening today, and the proposal to collapse it

### 4.1 What happens today when the page asks for a window
1. `api.ts` sends `Open…Window`. In the browser build, `browserHost.ts` navigates to the same page instead, which is why every window action needs a case in both places.
2. `MessageRouter.OnWebMessageReceived` queues the message on `_dataPump`. `Dispatch` finds no data handler, so it calls `RunOnUi(RouteMessage)`, a **synchronous** `Invoke` from the pump thread.
3. The `Open*` handler reads one of the seven static fields (`MessageRouter.cs:24-43`):
   - If the window exists, it is toggled closed (`ClosedByToggle`, 1012-1019) or brought to front.
   - Otherwise the handler takes a **prewarmed** instance from the form's own static prewarm slot. Each form has a 40-70-line prewarm block; seven copies are listed in §3.7.
   - If there is none, it constructs a new one.
4. Context reaches the page in one of three ways:
   - a query string (f_Timeline 191-192),
   - a `NavigationCompleted` → `PostWebMessageAsString` handler (f_Timeline, f_Characters, f_Relations),
   - a later push (`SetTreeRoot`, `SetCalendarYear`, `LoadItem`).
5. `FormClosed` clears the static field and sometimes posts back to the opener (715, 1056). `NotifyTimelineClosing` (59-102) closes all six child types by hand.

In total the window lifecycle takes about **600 lines in MessageRouter and about 700 lines across the forms**, and most of it is the same five steps.

### 4.2 Proposal (behaviour-preserving)

| New unit | Size | Replaces |
|---|---|---|
| **R-H1 `Forms/WebViewForm : BorderlessFormBase`** | ~180 | The WebView boilerplate in all ten forms and the nine Designer files: the WebView2 is created in code. Constructor takes `(page, cacheSubfolder, size, title, allowDrop)`. It owns the environment, background colour, `WindowCloseRequested`, the `media.app` mapping, the router, `FrontendUrl`, TopMost propagation (removing the 10 overrides), and load errors → `f_ErrorReport`. `PushWhenLoaded(action, payload)` subscribes to `NavigationCompleted` once and unsubscribes. `virtual bool RequestClose()` replaces the type switch at `MessageRouter.cs:429-431`; f_AddEditItem and f_Archive override it. |
| **R-H2 `Forms/Prewarmer<T>`** | ~40 | The seven prewarm blocks: `Take()` hands out a warm instance and starts warming the next one. |
| **R-H3 `Forms/WindowBounds`** | ~60 | The three persistence mechanisms and three clamp copies. `Attach(form, load, save)` with one debounce timer, disposed with the form. The storage location stays per form: SettingsRepo, per-timeline settings or AppConfig. **Do not migrate stored bounds.** |
| **R-H4 `Bridge/HostDialogs`** | ~90 | The ten dialog templates. `PickSave(filter, name, then)` and `PickOpen(filter, then)`: the picker runs on the UI thread via `BeginInvoke` without blocking the pump; `then(path)` is **queued on the pump** and calls the existing dialog-free twins in `DataActions.App.cs:272-331` (PreviewImportDb, PreviewTimelineImport, ImportCalendarFile, AddImagesToItem) or the shared `Exports` (R-D5). Every error goes through the one error reply. **Fixes B5 and B6.** |
| **R-H5 `Bridge/HostWindows`** | ~120 | The seven static fields, `NotifyTimelineClosing`, `ClosedByToggle`, `Announce` and the nine `Open*` handlers. `OpenSingleton<T>(owner, create, push, toggle)` and `CloseChildrenOf(timelineId)`. The window registry becomes one dictionary keyed by type (plus timeline id where a window is per-timeline). |
| **R-H6 `Bridge/WindowChromeActions`** (~90) and `OsTheme` (~15) | ~105 | `MessageRouter.cs:382-483` and `1138-1148`. |

**Result**
- MessageRouter falls from 1300 lines to about 200.
- Each `f_X.cs` falls to between 15 and 80 lines of genuinely specific code.
- About 1,100 lines of host code go.

**What must not change**
- Environment subfolder names (§3.3).
- Prewarm timing, since it drives first-open speed.
- Window titles and default sizes.
- `f_Timeline` closing exits the app.
- Toggle-to-close.
- The dark background before first paint (migraine rule).
- Every push action name and payload shape.

**Risk: high.** There is **no automated coverage of MessageRouter or any Form**. Mitigation:
- Convert one form at a time, starting with `f_Calendar` (108 lines, no context push), then `f_Map`, and so on.
- End with `f_Timeline`.
- After each form, run the manual or E2E check over CDP: start Vite first, then connect to `127.0.0.1:9222`.

**Status after the pass (2026-10-02).** None of R-H1 to R-H6 was built. Every one of them changes WinForms code that this pass could compile but never run on screen, and the paragraph above says the risk is high with no automated coverage; that call stands. What did change in the host, all built and not run: `OnWebMessageReceived` and `Dispatch` shrank to transport plus the `RouteMessage` fallback (D-37); the B7, B10 and B15 fixes of D-36; the dead `ImportDB` chain and the stale regions went (D-38); the two picture handlers became dialog plus shared import helper, with one `PickImage` (D-39). `MessageRouter.cs` is 1,220 lines, from 1,300. The first host refactor to take on is R-H4: it fixes B5 and B6 and touches no form.

**2026-11-29 (audit 5d).** R-H1 and R-H2 started, smaller than sketched above: `WebViewForm` takes `(page, environment, clientSize, title)` and owns the WebView2, the browser start, `WindowCloseRequested`, the router, the page address and the TopMost push; a failed open still logs, shows a message box and closes, as the forms did (no `f_ErrorReport` change). `Prewarmer<T>.Take()` does not start the next warm: the caller still does, after the window is shown, so first-open timing is unchanged. `PushWhenLoaded`, `RequestClose` and the `media.app` mapping come with the forms that need them. `f_Calendar` is the first form on them; its real-app specs and the host tests in `StoryTimelineMk2.Tests/Forms` cover it.

---

## 5. Bridge dispatch: one dispatcher for two hosts

**Duplication today**
- `MessageRouter.OnWebMessageReceived` + `Dispatch` (130-192) and `BridgeSession.Dispatch` (141-180) implement the same parse → `DataActions.TryHandle` → fallback → catch sequence.
- They differ only in the fallback: `RunOnUi(RouteMessage)` on the desktop, and "not available in the browser build" on the server.
- They also differ in serialization: a global pump on the desktop, none on the server (B14).

| Refactor | Size | Content |
|---|---|---|
| **R-D1 `Data/Bridge/BridgeDispatcher`** | ~60 | Parse, replying on failure where possible (B9). Normalise `Payload` (Undefined/Null → `{}`). One static pump (`Task` chain or `SemaphoreSlim(1)`) shared by every host in the process. `TryHandle` on DataActions. A fallback delegate. **The one safety-net catch:** log with the full stack, reply `{status:"error", message, detail}`, and call a host-supplied `ShowError(ex)` (MessageBox on the desktop, log-only on the server). MessageRouter and BridgeSession shrink to transport plus fallback. |
| **R-D2 `ErrorReply(id, ex)` helper** | ~10 | Always sends `status`, `message` and `detail`. **Fixes B8.** Once the dispatcher catch is the norm, about 20 of the local `try/catch` blocks in DataActions (about 150 lines) become redundant and can go. Keep only the catches that deliberately reply a *different* shape the page relies on: `GetLayoutSettingsById` replies `null` (852-867), `CreateProject` replies `-1` (263-281), and `ResetLayoutPreset`, `CheckForUpdates` and `ExecuteImportDB` already reply message+detail. Check each caller in `api.ts` before deleting a catch. |
| **R-D3 `PayloadExtensions`** — ~~done 2026-11-25~~ as `PayloadReads` in `DataActions.cs`: `message.Int(k)`, `message.Str(k)`, `message.Body<T>()` and `ReplyOk(message)`, replacing 35 int reads, 35 required string reads, 19 deserialisations and 39 ok replies. `TimelineId()` was dropped: `Int("timelineId")` says the same. A missing or mistyped key now fails as "DeleteMap needs 'mapId', and it was not sent." A `null` where text is required now fails there too, where `GetString()!` used to pass it on. Optional reads (`TryGetProperty`) and the deliberate `?? ""` defaults are left as they were. `BridgeSource.RequiredKeys` reads the new calls. | ~50 | `Int(name)`, `Str(name)`, `Get<T>()` (replaces about 15 copies of `Deserialize<T>(GetRawText())`), `ReplyOk(id)` (replaces about 45 copies of `ReplyToVue(id, new { status = "ok" })`), `TimelineId()` (replaces about 25 copies of `GetProperty("timelineId").GetInt32()`). Only error messages change: they get clearer. |
| **R-D4 DataActions split** — ~~done 2026-11-25~~ as fourteen domain partials (46–229 lines; `DataActions.cs` 230). **The switch stayed**, one `switch` in `TryHandle` with every case under a `// DataActions.<Domain>.cs` comment: `BridgeSource` in the tests already reads the `case "X":` labels across `DataActions*.cs`, so the list cannot drift, and a dictionary would break that parser for no gain. `TryHandleAppAction` is gone. | 1501 → 12 partial files of 60-180 lines | `DataActions.cs` becomes the constructor, the registration table, `ReplyToVue` and `LogFrontendError`. The 113-case switch (33-153) becomes `Dictionary<string, Action<BridgeMessage>>` filled per domain file: Timelines, Items+Notes, Tags, Characters, Relations, Calendars, Stories+Books, Media, Layout, Settings (filters, presets, misc, notifications, app config), Data folder+Backup+Import, Maps, Sessions. `DataActions.App.cs` already shows the pattern. |
| **R-D5 `Data/Exports`** plus one `FileNames.Safe` — ~~done 2026-11-25~~: `StoryTimeline.Data/Bridge/Exports.cs`, where `Exports.For(message)` gives an `Export(FileName, ContentType, WriteTo)`, read before any dialog. The desktop's four handlers became one `SaveExport(message, title)` (filter from the extension), and the server's `/export` writes it to a temp file and streams it. `ExportRequest` is gone (the server reads a `BridgeMessage`). The calendar export's own catch is gone too; it replied without the detail. One sanitizer now: it strips and trims, falls back to "export", and the desktop calendar's `_` join is gone. MessageRouter −113 lines, FileEndpoints 230 → 143. | ~90 | The four export bodies that are duplicated between hosts and the three filename sanitizers (see §6). |

- **Covering tests:** `DataActionsTests` (the sweep; note that it treats a throw as "handled", 86-87), `BridgeServerTests` and `BridgeHubTests`.
- **Stale test list:** ~~`DataActionsTests.DataActionNames` (16-44) is an older subset of the real action list.~~ Solved: `BridgeSource` (`BridgeActionListTests.cs`) parses the cases from the source, so there is no hand-kept list left.
- **Risk:** medium-low.

---

## 6. StoryTimeline.Server

| File | Lines | Map | Smells |
|---|---|---|---|
| `BridgeSession.cs` | 188 | Outbox 25-49; `RunAsync` 54-81; `Dispatch` 141-180 | 71 logs a warning with the message only; parse failure gets no reply (B9); `Dispatch` duplicates MessageRouter (R-D1); no pump (B14) |
| `FileEndpoints.cs` | 224 | `ResetUploadFolder` 26-38; `/upload` 43-67; `/export` 71-103 (switch); export bodies 112-177; `SafeName` 213-217; `TryDelete` 219-222 | 35 logs a warning with the message only; no Origin check (B1); four export bodies duplicate MessageRouter (next table); a third sanitizer; `TryDelete`'s empty catch is documented and fine |
| `ServerApp.cs` | 78 | Loopback bind 23-28; `/bridge` 51-70 | B1 |
| `Program.cs`, `ServerOptions.cs` | 92, 97 | CLI and startup | Clean. `ServerOptions` is a good model: strict parsing and a clear error. |

**Export duplication between the two hosts**

| Export | Desktop (`MessageRouter.cs`) | Server (`FileEndpoints.cs`) |
|---|---|---|
| Timeline | 487-499 | 112-129 |
| Session changes | 533-546 | 132-140 |
| Full database | 1177-1201 | 146-161 |
| Calendar | 611-628 | 167-177 |

R-D5 moves each body into `Data/Exports.cs` as `(string suggestedName, Action<string path> write)`. The host then only chooses where the bytes go: a save dialog on the desktop, an HTTP response on the server.

**Status after the pass.** B1 is fixed (D-31): `/bridge`, `/upload` and `/export` require a loopback `Host` and, when one is sent, a loopback `Origin`; four tests cover it. B9 and B14 are fixed through the shared dispatcher (D-37): `BridgeSession.Dispatch` is gone, the session hands the raw string to `BridgeDispatcher.Enqueue` and keeps only its outbox, 161 lines from 188. R-D5 was done 2026-11-25 (see its row in §5): one set of export bodies and one sanitizer.

---

## 7. StoryTimeline.Data: the repositories

This section was planned as a per-file map like §3. The pass did not get to a fresh read of every repository, so what follows is what the bug work established. It is complete for the five files it names and silent on the rest.

| File | What the pass found | State |
|---|---|---|
| `Database/TimelineRepo.cs` | `DuplicateTimeline` copies hand-written column lists that stopped matching the schema (B2). `CreateTimeline` checked and inserted on two connections and read `max(id)` (B14). `SaveTimeline` had no caller outside its tests (D6). | B2 open. `CreateTimeline` is one transaction with `last_insert_rowid()` (D-36). `SaveTimeline` removed (D-38). |
| `Database/TimelineExporter.cs` | Media skipped and misnamed on export, absolute paths written on import (B3); seven timeline-scoped tables never exported, "import with IDs" deletes what the archive cannot restore (B4); twelve unreachable `TableExists` guards (D7); an unused local (D9). | B3 and B4 open. D7 and D9 removed (D-38). |
| `Database/CharacterRepo.cs` | Deleting a character was four writes on four connections (B11). `GetNetwork` has only test callers today but BL-17 phase 5 names it (D6). | `DeleteCharacter` is one transaction that also drops the portrait row and the generated items, and returns their ids (D-35). `GetNetwork` kept. |
| `Database/MediaRepo.cs` | `DeleteMedia` could not take part in another repository's transaction. `ImportAndSaveMedia` was called from two near-identical host handlers. | Split into `DeleteMediaRow(db, tx, id)` and `DeleteMediaFiles(id, path)`; `DeleteMedia(id)` unchanged (D-35). The two import paths share `DataActions.ImportPortrait` / `ImportMapPicture` (D-39). |
| `Database/MapRepo.cs` | `GetMap(id, ensureViews)` and `SaveMap` are small and clear. | Untouched. |

**Refactors for the next pass**

| Refactor | Size | Content |
|---|---|---|
| **R-D6 `Data/Database/TimelineTables`** | ~60 | One list of the timeline-scoped tables, each with its id column, its `timeline_id` column and the columns that reference another copied table (items, characters, maps, locations, pictures). Column names come from `pragma_table_info` at run time, so a new migration cannot leave a copy path behind again. |
| **R-D7 one copy path** | ~150, replacing ~250 | `CopyTimeline(source, target, scope)` walks R-D6's list with temp id maps. Duplicate uses it inside one database; Export writes the same rows to the archive and Import-as-new reads them back; "import with IDs" restores only what the archive holds and refuses when it would delete tables the archive lacks. Fixes B2, B3 and B4 in one place. Scope (maps, misc settings, session history) is A2, the owner's call. |

- **Covering tests:** `TimelineRepoTests` (duplicate asserts the legacy columns only), `TimelineExporterTests` (only ever `includeMedia: false`), `CharacterRepoTests`, `MediaRepoTests`. The test to add first: a fully populated timeline, duplicated and round-tripped through an archive with media, every column of every timeline-scoped table compared with ids ignored.
- **Risk:** medium. All of it runs in the tests and the browser build; none of it is desktop-only.
