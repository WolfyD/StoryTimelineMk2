# 04 — The WinForms Host Layer

Every window is a thin WinForms shell whose whole client area is a `WebView2` showing one Vite
entry. The host layer is responsible for:

- window chrome: the borderless frame, drag, resize, maximize and fullscreen;
- WebView2 environments and pre-warming;
- saving window positions;
- which windows exist, who owns them, and how they close together.

How the pages talk to C#, and to each other, is in [03](03-bridge-protocol.md). In short, every
window has its own `MessageRouter`. Cross-window updates are `BridgeHub` broadcasts, not
form-to-form calls.

The browser build has none of this layer: `browserHost.ts` stands in with pop-ups (03 §7).

## 1. Startup

`Program.Main` (`Program.cs`) runs these steps in order:

1. `ApplicationConfiguration.Initialize()`.
2. Sets up the unhandled-exception nets:
   - `Application.ThreadException` logs `UnhandledUI` and shows `f_ErrorReport`;
   - `AppDomain.UnhandledException` logs `UnhandledDomain`.
3. Hooks two host callbacks into the UI-less data library:
   - `DataActions.SystemPrefersDark = MessageRouter.OsPrefersDark` (the registry's
     `AppsUseLightTheme`);
   - `AppConfig.OnLoadError` shows a MessageBox.
4. Runs `DbInitializer.Initialize()`. **Fatal:** on failure it shows `f_ErrorReport` and exits.
5. Runs `StatsDbInitializer.Initialize()`. Non-fatal: the report is shown and the app starts
   anyway.
6. `Application.Run(new AppStartupContext())`.

`AppStartupContext` (an `ApplicationContext`) handles the splash:

- It shows `f_splash`, an opacity fade-in of 380 ms.
- It constructs `f_Main` hidden and calls `f_Main.StartLoading` through `BeginInvoke`, so the
  WinForms `SynchronizationContext` exists first.
- When `f_Main` raises `ReadyToShow` (its first `NavigationCompleted`), the splash fades out
  (280 ms) and closes, and the landing page is shown.
- The process ends when `f_Main` closes (`FormClosed → ExitThread`), or when the last timeline
  closes with no landing page left to return to (§4.2).

`f_Main.StartLoading` then:

1. restores the saved position;
2. in Release, treats a missing `Frontend\dist` as a failed start;
3. through `WebViewForm.LoadBeforeShowAsync`: gets environment `"main"`, creates the router,
   calls `StatsService.OpenSession()` (in `OnBrowserReady`) and navigates;
4. 600 ms later, pre-warms the first `f_Timeline` (§3).

A failed start is logged and shown in full (`FailedToOpen`), and closes the hidden window, which
ends the app. Before the move to `WebViewForm` it showed the exception's message only and then an
empty landing page, or, for a Release install without its page files, sat on the splash.

`f_ErrorReport` is deliberately a plain standard-chrome `Form`. It has to work when WebView2 or
the database does not. It shows the full `ErrorReport` text with **Copy report**,
**Open log folder** and **Open backups folder**.

## 2. Window inventory

| Form | Entry | WebView2 env | Pre-warmed | Owner | How many | Position |
|------|-------|--------------|------------|-------|----------|----------|
| `f_Main` | `index.html` | `main` | — | none | 1, lives as long as the app | saved app-wide (incl. maximized) |
| `f_Timeline` | `timeline.html` | `timeline` | yes, and pre-navigated | none | 1 active, plus read-only reference/appearances windows (BL-66, BL-15) | saved per timeline (not for read-only) |
| `f_AddEditItem` | `editItem.html` | `edit` | yes; then a hidden singleton, never closed | the **root** owner (the timeline), re-pointed per open | 1 | centered |
| `f_Calendar` | `calendar.html` | `calendar` | yes | the opener | any number | centered |
| `f_YearCalendar` | `yearCalendar.html` | `yearCalendar` | yes | the opener | 1, toggles | saved per timeline; default near the top right |
| `f_Characters` | `characters.html` | `characters` | yes, and pre-navigated | the opener | 1 | centered |
| `f_Relations` | `relations.html` | `relations` | yes, and pre-navigated | the opener | 1 | centered |
| `f_Relations` (`TreeOnly`) | `relations.html?…&only=tree` | `relations` | no | the opener | 1 (the family tree, 960×700) | centered |
| `f_Map` | `map.html` | `map` | yes | the opener | 1 | centered |
| `f_MapCast` | `mapCast.html` | `map` | no | the map window | 1 | saved app-wide in `AppConfig.MapCastBounds`; first time down the right edge |
| `f_Archive` | `archive.html` | `map` | no | the opener (the timeline) | 1 | centered on its owner |

Notes:

- Every form derives from `BorderlessFormBase` and sets `FormBorderStyle.None`, except
  `f_splash` and `f_ErrorReport`.
- `WebViewForm.PropagateTopMost` pushes `TopMostChanged { isTopmost }` to the window's own
  page.
- The landing page is found by scanning `Application.OpenForms` for `Name == "f_Main"`. That
  happens in `HandleOpenTimeline` and in `f_Timeline`'s `FormClosing`.
- `BorderlessFormBase.IsFullscreenMode` is vestigial. It is still written (by
  `ApplyWindowSettings` and `f_Timeline.RestoreWindowState`) but nothing reads it since the
  `WM_GETMINMAXINFO` override went (§5.3).

### 2.1 The singletons on `MessageRouter`

The side windows are static fields on `MessageRouter`: `_yearCalendarWindow`,
`_charactersWindow`, `_relationsWindow`, `_familyTreeWindow`, `_mapWindow`, `_mapCastWindow` and
`_archiveWindow`. The open handlers share one shape (`MessageRouter.cs`, "The timeline and
editor windows" onwards):

```
OpenXWindow { timelineId, …, toggle? }
  ClosedByToggle(window, message)   toggle:true and already open → Close(), reply ok, done
  already open                      Activate(); broadcast the new target if one was given:
                                      characters/relations → FocusCharacter
                                      map                  → ShowMap
                                      family tree          → SetTreeRoot (its page only)
  new                               Prewarm.Take() ?? new; set its properties;
                                    FormClosed → clear the field (if it is still this one)
                                                 and Prewarm.Begin() the next one
                                    Announce(window, "<name>")  → WindowOpened now, WindowClosed on close
                                    Show(_parentForm); TopMost = opener's; Activate()
```

- `Announce` is used for `characters`, `relations`, `map` and `archive`: the timeline's sidebar
  strip lights its buttons from those broadcasts.
- The year calendar is the older toggle. It replies `opened`/`closed` and pushes
  `YearCalendarClosed` to its opener.
- The map cast window does not take focus when opened with `activate: false`
  (`ActivateOnShow`), so the map keeps its keys. It pushes `MapCastClosed` to the map when it
  goes.

## 3. Pre-warming

A WebView2 takes a noticeable while to start. Most windows therefore build one in advance:

- Each such form has a static `Prewarmer<T> Prewarm`. `Prewarm.Begin()` builds the form, forces
  its HWND without showing it and starts its browser (`WebViewForm.WarmAsync`), unless one is warm
  or warming already.
- `Prewarm.Take()` hands it over, or returns null if there is none or it has been closed. A failed
  warm is logged, and the window is built cold when asked for.

`f_Calendar` is the first form moved to the shared pieces (audit 5d). It is a `WebViewForm` (R-H1:
the WebView2 built in code, no Designer file; the browser start, router, page address, TopMost push
and the log-show-close on a failed open live there) and keeps its warm one in a static
`Prewarmer<f_Calendar>` (R-H2): `Prewarm.Begin()` warms one unless one is warm or warming,
`Prewarm.Take()` hands it out (null if closed meanwhile), and a failed warm is logged and the
window built cold when asked for. Warming the next one stays with the caller, after the window
it took is shown, so first-open timing is unchanged. `f_YearCalendar` followed: the same two pieces,
plus `StartPosition.Manual` and an `OnLoad` override that places it (its saved bounds, or the top
right) before the page starts. A failed read of those bounds goes through the same
`WebViewForm.FailedToOpen` as a failed browser start. `f_Archive` third: centred on its owner in
`OnLoad`, and `OnBrowserReady` (called once the router is made, before the page is asked for) serves
the pictures through `ServeMedia` and notes when the page is up, so a close before then is not held
back for a trash that cannot exist yet. `f_MapCast` fourth, placed in `OnLoad`
like the year calendar (where it was left, or down the map screen's right edge). From here a failed
open names the window by its title in quotes ("Failed to open "Who is where""), which reads right
for every title. `f_Map` fifth: the plainest move yet, a `Prewarmer<f_Map>` (started each time one
is closed) and `ServeMedia` for the map pictures. `f_Characters` sixth, the first pre-navigated one:
`WebViewForm` learnt to load a page early (below), and a window opts in by naming its
`ContextAction` and `ContextPayload`. `f_Relations` seventh, the same way; its family tree is a second, never-warmed
window whose address carries `only=tree`. `f_AddEditItem` eighth (below). `f_Main` ninth: it loads its page before
it is shown (`LoadBeforeShowAsync`, §1), and the timeline asks it to `Reload()` rather than reaching
into its router. `f_Timeline` last, pre-navigated like the characters window (`SetTimelineId`),
placed in `OnLoad`; what needs the timeline (its zoom, the update check, warming the windows it
opens) runs in the base class's `OnOpening`, on Load once the page is asked for or handed its
timeline. Every window is now a `WebViewForm` except `f_splash` and `f_ErrorReport`.

What happens next depends on the form.

**Pre-navigated pages.** `f_Timeline`, `f_Characters` and `f_Relations` go further in release
builds, when `Frontend/dist` exists:

- They map the virtual hosts, create the router *before* navigating (the page calls the bridge
  on mount), and navigate to the page with no ids.
- When the form is finally shown, `Load` pushes the ids as `SetTimelineId`,
  `SetCharactersContext` or `SetRelationsContext`. It pushes at once if `NavigationCompleted`
  has already fired, otherwise on it.
- With no `dist` (dev), they navigate cold with a query string as usual.

On `WebViewForm` this is `WarmAsync` calling the same `LoadPage` that `Load` calls otherwise, with no
query, when the form has a `ContextAction`; `Load` then posts `ContextMessage`
(`{"action":…,"payload":…}`). A Debug run never takes this path, since it has no `dist`:
`scripts/Start-E2EApp.ps1 -Built` publishes a Release copy with the built frontend to
`%TEMP%\StoryTimelineE2EBuilt` and launches that, so the real-app specs can run against it.

**The item editor.** `f_AddEditItem` is a different pattern: a hidden singleton.

- `GetOrCreate()` returns the live `_instance`, else takes the warm one from its
  `Prewarmer<f_AddEditItem>`, else builds one. `BeginPrewarm()` warms nothing while the one
  window is alive.
- `OnFormClosing` cancels every user close and hides instead (§4.3).
- A reopen calls `ReopenWithParams`. That pushes `LoadItem` to the live page instead of
  navigating.

**What warms when:**

- `f_Main`: `f_Timeline`, 600 ms after it starts loading.
- `f_Timeline.Load`: `f_AddEditItem` (+400 ms), then `f_YearCalendar`, `f_Calendar`,
  `f_Characters` and `f_Relations` 200 ms apart, then the *next* `f_Timeline` (+400 ms).
- Closing (or opening) a side window warms its replacement.

The map has a pre-warm pair too. The cast window, the Archive and the family tree have none
(`ponytail:` comments in `MessageRouter`).

## 4. Lifecycles

### 4.1 Opening a timeline

```
landing page  BackendAPI.send('OpenTimeline', { id, readOnly?, characterId? })
  ▼
MessageRouter.HandleOpenTimeline
  f_Timeline.TakePrewarmed() ?? new f_Timeline()
  set TimelineId, ReadOnly, CharacterId   (always assigned: a reused form may carry the last one)
  Show(); landing page Hide()
  ▼
f_Timeline.OnLoad
  RestoreWindowState()        per-timeline size/pos; fullscreen → WindowState = Maximized
WebViewForm Load
  EnsureCoreWebView2Async      unless pre-warmed
  WindowCloseRequested → CloseFromPage (here a plain Close)
  pre-navigated → push SetTimelineId { id, readOnly, characterId }
  cold          → router, media.app → media folder (OnBrowserReady),
                  navigate timeline.html?id=…[&readOnly=1][&characterId=…]
f_Timeline.OnOpening
  update check (not read-only) → UpdateAvailable push after ~3 s
  saved zoom → ZoomFactor; ZoomFactorChanged → persist + ZoomChanged push
  PrewarmChildWindowsAsync()
```

Any failure in `Load` is logged and shown, and the window closes. That brings the landing page
back, because the landing page is already hidden by then.

### 4.2 Closing a timeline

`f_Timeline` `FormClosing`:

1. Saves the position.
2. If this is not a read-only window, calls `MessageRouter.NotifyTimelineClosing()`. That
   `BeginInvoke`s a close of:
   - the year calendar, characters, relations, family tree and map windows;
   - the Archive, through `CloseFromPage`, so its trash is simply kept undeleted;
   - every `f_Calendar`;
   - the item editor, through `ForceCloseInstance`, which really closes rather than hides.

   It uses `BeginInvoke` so no `WM_CLOSE` is nested inside another. The cast window goes with
   its owner, the map.
3. If another visible `f_Timeline` is still open (a reference window, or the active one when a
   reference closes), it stops here.
4. Otherwise it sends `InitReload` to the landing page:
   - if that is delivered, it shows the landing page and starts the next timeline pre-warm;
   - if not (the landing page's router never initialised, or its WebView2 died), it calls
     `Application.Exit()`. Showing a dead page would only show a black window.

### 4.3 Closes the page must approve

Two pages hold work the window must not silently drop: the item editor (unsaved edits) and the
Archive (its trash of pending deletes). Both forms use the same pattern:

- `OnFormClosing` lets through `ApplicationExitCall`, `WindowsShutDown` and
  `FormOwnerClosing`. It cancels everything else: the title-bar X, Alt+F4, a sidebar toggle.
- If the page is loaded and the close is not yet confirmed, the form sends `CloseRequested` to
  the page.
- The page runs its check, then sends `WindowClose`. `HandleWindowClose` calls
  `CloseFromPage()`, which both forms override to set the flag and close again.
- The item editor never really closes: once confirmed, it activates its owner and **hides**.
  Without that activation, Windows would pick the next window in Z-order, which may be another
  app. `ForceClose()` (from `NotifyTimelineClosing`) really closes it.
- `WindowCloseRequested` (JS `window.close()`) goes to `CloseFromPage` too, on every
  `WebViewForm`; on the others it is a plain `Close()`. The editor's page calls it after a
  successful save. The E2E tests close windows this way.

### 4.4 The item editor

`HandleOpenAddEditItemWindow` does the following:

1. `GetOrCreate()`, then `ReopenWithParams(...)`. With the page live, that pushes `LoadItem`:
   the page asks before dropping half-typed work, then refetches. Before the first show, `Load`
   navigates `editItem.html?timelineId=…&itemId=…`, or `&typeId=…&year=…&granularity=…` for a
   new item. The year is sent `"R"`-formatted in the invariant culture.
2. The owner is the **root** owner: it walks up `Owner` from the window that asked. The
   editor's owner is therefore the timeline, never the Archive or Characters window the request
   came from. Closing a form closes the forms it owns, and the editor's work would go with it.
3. If the editor is already visible, it only re-points `Owner` (BL-87): `Show(owner)` throws on
   a visible form. Otherwise it calls `Show(owner)`.
4. `TopMost` copies the opener's. Then it activates the editor.

**Never `ShowDialog()` a WebView2 form from a bridge handler.** Host actions run inside
`RunOnUi`'s `Invoke` from the dispatcher pump (03 §3). A modal loop there would hold the pump,
and with it every window's messages, until the dialog closed. Native file dialogs are the
accepted exception: they hold only the reply they belong to.

## 5. BorderlessFormBase

`Forms/BorderlessFormBase.cs` rebuilds what a borderless window loses.

### 5.1 Constants

```
TitleBarHeight  = 36   must match WindowTitleBar.vue's .title-bar height
ResizeBorder    = 6    the Padding rim on left/right/bottom
CornerGrip      = 16   how far along an edge a grab still counts as the corner
CornerRadiusTop = 8,  CornerRadiusBot = 5
MinimumSize     = 200 × 140
```

### 5.2 Resize, rounded corners, colours

- **Resize.**
  - `Padding = (6, 0, 6, 6)` leaves a rim of form surface around the `Dock = Fill` WebView2.
    A Chromium child window swallows the mouse, so this rim is the only place `WM_NCHITTEST`
    reaches the form.
  - `WndProc` maps points within `ResizeBorder` of an edge to `HTLEFT`/`HTTOP`/…, and to the
    corner codes within `CornerGrip` of a corner. Everything else is `HTCLIENT`.
  - Maximized (real or fake), the padding drops to 0 and no grips are returned.
- **Region.** `ApplyRoundedRegion` clips the window to a path with 8 px top and 5 px bottom
  arcs. It runs on handle creation and every size change, and is cleared while maximized.
- **Double-click.** `WM_NCLBUTTONDBLCLK` on `HTCAPTION` is swallowed. Without `WS_MAXIMIZEBOX`,
  Windows would *minimize* on it, and the page's own `@dblclick` already sends
  `WindowMaximizeRestore`.
- **Colours** (`ApplyChromeColor`, D-48). The form's `BackColor` (the rim) is the chrome
  theme's `tbBgFrom`. Every WebView2's `DefaultBackgroundColor` is its `appBg`, so the frames
  before the page paints are the theme's background, not a flash.
  - It runs on handle creation, on every show (a pre-warmed form may predate a theme change),
    after WebView2 init, and on `SaveChromeTheme`, which recolours every open form.
  - An unparsable colour is logged and the previous one kept.
- **Off-screen guard.** One second after the first show, if the title strip intersects no
  screen's working area (an unplugged monitor), the window is re-centred on the primary screen.
- **Icon.** Taken from the exe's embedded icon.

### 5.3 Maximize vs fullscreen

These are two different mechanisms:

- **The title bar's maximize is fake.**
  - `WindowMaximizeRestore` toggles `MaximizeToCurrentScreen()`: it sets `Bounds` to the working
    area of the screen under the cursor and remembers the old bounds.
  - Restoring calls `RestoreFromMaximize()`.
  - `WindowState` stays `Normal`. The reason: `WM_GETMINMAXINFO` wants physical coordinates
    while `Screen.WorkingArea` is DPI-scaled, which sent the window off-screen on a 200 %
    secondary monitor.
  - `MaximizeToWindowScreen()` is the variant for session restore (`f_Main`): it uses the
    window's own screen, not the cursor's.
  - `IsManuallyMaximized` and `GetRestoreBounds()` let the persistence code save the normal
    bounds.
- **Fullscreen (F11) is a real `WindowState = Maximized`.** On a borderless form that covers
  the whole screen, taskbar included.
  - `ToggleFullscreen` is a data action. It flips and persists `IsFullscreen`, then calls
    `OnSettingsApplied`.
  - That calls `MessageRouter.ApplyWindowSettings` on the UI thread. It drops a real
    `Maximized` to `Normal` first, then sets `Maximized` if fullscreen, and applies the zoom.
  - `f_Timeline.RestoreWindowState` re-enters fullscreen from the saved flag.

### 5.4 Drag, topmost, the Vue side

- **Drag.** `WindowTitleBar.vue` sends `WindowStartDrag` on mousedown. `StartWindowDrag()` then
  runs `ReleaseCapture()` and `SendMessage(WM_NCLBUTTONDOWN, HTCAPTION)`, and Windows runs its
  native move loop. It does nothing while fake-maximized.
- **Topmost.** `WindowSetTopMost` walks to the root owner, sets `TopMost` there, then
  `PropagateTopMostTree` recurses through `OwnedForms`. It operates on the root because Windows
  strips `WS_EX_TOPMOST` from an owner whenever an owned window drops it. Each form's
  `PropagateTopMost` override pushes `TopMostChanged` to its page. Newly opened windows copy
  their opener's `TopMost`.

## 6. WebView2 setup

### 6.1 Environments

`WebView2EnvironmentFactory.GetAsync(subfolder)` has two modes:

- **Normal.** One environment per subfolder, cached in
  `%LOCALAPPDATA%\StoryTimelineMk2_Cache\<subfolder>`. Windows that share a subfolder share a
  browser process. The subfolders are `main`, `timeline`, `edit`, `calendar`, `yearCalendar`,
  `characters`, `relations` and `map`. The map, the cast window and the Archive all use `map`.
- **Test** (`STORYTIMELINE_REMOTE_DEBUG_PORT` set). One shared environment, created once under
  a `SemaphoreSlim`, in `…\test-shared`, with `--remote-debugging-port=<port>`. Playwright's
  single CDP connection then sees every window ([09](09-testing.md)).

### 6.2 Loading the page

The order inside `Load` (or the pre-warm) is always:

1. Await the environment and `EnsureCoreWebView2Async`. Nothing may touch `CoreWebView2`
   before this.
2. `ApplyChromeColor()`.
3. Map `media.app` to the media folder, creating the folder first, because the mapping throws
   on a missing one. Every page that shows pictures does this; `f_Calendar` and
   `f_YearCalendar` do not.
4. Create the `MessageRouter` before navigating.
5. Hook `WindowCloseRequested`, plus `NavigationCompleted` where needed.
6. Navigate:
   - if `{StartupPath}\Frontend\dist` exists, map `app.local` to it and load
     `https://app.local/<entry>.html?…`;
   - otherwise load `http://localhost:5173/<entry>.html?…` (the Vite dev server).

   The landing page does the same since it moved to `WebViewForm`; only a Release build without
   `dist` is refused (§1). `dist` is copied beside the app on publish only, so Debug runs use Vite.

DevTools are enabled in both builds. Release turns off the default context menus on the landing
page.

Context reaches a cold page only through the query string: `id`, `timelineId`, `itemId`,
`typeId`, `year`, `granularity`, `calendarId`, `characterId`, `mapId`, `locationId`, `readOnly`
and `only`. A warm page gets it through the pushes in §3.

## 7. Window state persistence

| Window | Where | When |
|--------|-------|------|
| `f_Main` | app settings: bounds via `GetRestoreBounds()`, plus a maximized flag | `ResizeEnd`, and `LocationChanged` debounced 500 ms |
| `f_Timeline` | that timeline's settings | same triggers. Skipped for read-only windows, and when not `Normal` or fake-maximized |
| `f_YearCalendar` | that timeline's settings (`YearCalendar*`) | same triggers, plus `FormClosed` |
| `f_MapCast` | `AppConfig.MapCastBounds` | on close |

Restores clamp the saved position onto the working area of the screen it was on.
