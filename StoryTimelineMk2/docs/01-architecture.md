# StoryTimelineMk2 — Architecture

## 1. What it is

Story Timeline is an app for writers to lay out a story's world in time:

- timelines with events, periods, ages, pictures, notes, bookmarks and characters on a
  zoomable canvas;
- custom calendars;
- characters and their relations;
- maps.

One Vue 3 frontend runs on two hosts:

- **The Windows app** (`StoryTimelineMk2.csproj`, `net10.0-windows`, WinExe, assembly
  `StoryTimeline`). WinForms windows each host a WebView2 showing one page of the SPA. This is
  the main product.
- **The browser build** (`StoryTimeline.Server`, plain `net10.0`, BL-68). A Kestrel server bound
  to `127.0.0.1:5123` serves the same SPA to a normal browser, with the bridge over a
  WebSocket. It exists for macOS and Linux.

Both hosts run the same data layer, `StoryTimeline.Data` (plain `net10.0`: SQLite through
Dapper, plus `Logger`, `AppConfig`, the stats/achievements service and the update checker).
Nothing in it may reference WinForms: anything that needs a UI is a callback the host sets (§4).

A fourth project, `Installer/`, is the WPF setup program for the Windows app
([11](11-installer.md)).

## 2. The picture

```
 Windows app                                         Browser build
 ───────────                                         ─────────────
 WinForms forms (Forms/, one per window)             StoryTimeline.Server (Kestrel, 127.0.0.1 only)
   └ WebView2 ── page.html ─┐                           └ static SPA (wwwroot / Frontend\dist)
                            │                           └ /bridge WebSocket ── BridgeSession
                 bridge/api.ts  (one SPA, ten pages)  ┌───────── browserHost.ts opens "windows"
                            │                         │          as tabs/pop-ups
   chrome.webview.postMessage                    WebSocket
                            ▼                         ▼
   Bridge/MessageRouter + WebViewChannel        BridgeSession (IBridgeChannel)
                            └──────────┬──────────────┘
                                       ▼
                   StoryTimeline.Data/Bridge/BridgeDispatcher   one process-wide pump
                     ├─ DataActions (+ DataActions.App)          every data action, both hosts
                     └─ host fallback                            windows, dialogs, shell (Windows)
                                       │                         or the server's own handlers
                                       ▼
                   StoryTimeline.Data/Database/*Repo (Dapper) ── timeline.sqlite, Media\, usage.sqlite
                   BridgeHub.Broadcast ── pushes to every open page (ItemSaved, WindowOpened, …)
```

The wire format, every action, the pushes and the server are in
[03-bridge-protocol.md](03-bridge-protocol.md). The WinForms side is in
[04-windows-host.md](04-windows-host.md).

## 3. Pages and their windows

`Frontend/vite.config.ts` has ten Rollup inputs. Each page is a separate Vue app with its own
entry script in `Frontend/src/<name>.ts`; there is no router.

| HTML entry | Entry script | Root component | Windows host | Cold query string |
|---|---|---|---|---|
| `index.html` | `main.ts` | `App.vue`, the landing page | `f_Main` | — |
| `timeline.html` | `timeline.ts` | `pages/TimelineApp.vue` | `f_Timeline` | `id`, `readOnly`, `characterId` |
| `editItem.html` | `editItem.ts` | `pages/EditItem.vue` | `f_AddEditItem` | `timelineId` + `itemId`, or `typeId`/`year`/`granularity` |
| `calendar.html` | `calendar.ts` | `pages/CalendarApp.vue` | `f_Calendar` | `calendarId` |
| `yearCalendar.html` | `yearCalendar.ts` | `pages/YearCalendarApp.vue` | `f_YearCalendar` | `timelineId`, `calendarId` (the year comes as the `SetCalendarYear` push) |
| `characters.html` | `characters.ts` | `pages/CharactersApp.vue` | `f_Characters` | `timelineId`, `characterId` |
| `relations.html` | `relations.ts` | `pages/RelationsApp.vue` | `f_Relations` (and the family tree, `only=tree`) | `timelineId`, `characterId` |
| `map.html` | `map.ts` | `pages/MapApp.vue` | `f_Map` | `timelineId`, `mapId`, `locationId`, `characterId` |
| `mapCast.html` | `mapCast.ts` | `pages/MapCastApp.vue` | `f_MapCast` | `timelineId` |
| `archive.html` | `archive.ts` | `pages/ArchiveApp.vue` | `f_Archive` | `timelineId` |

A warm (pre-warmed) window gets the same context as a push instead of a query string
([04 §3](04-windows-host.md#3-pre-warming)). In the browser build, `browserHost.ts` opens the
same file in a tab or pop-up. That is why every window-opening action needs a case in both
hosts.

### Where the files come from

- **Windows app.**
  - `f_Main` switches at compile time: Debug loads `http://localhost:5173` (Vite); Release loads
    `https://app.local/index.html`.
  - Every other window checks at run time for `{exe dir}\Frontend\dist`. If it is there, the
    window maps it to the virtual host `app.local`; otherwise it falls back to Vite.
  - Pictures are served from the virtual host `media.app`, mapped to `<DataRoot>\Media`.
- **Browser build.** Files are served from `--spa <folder>`, else `wwwroot\` next to the exe,
  else `Frontend\dist\` next to it. Pictures are served at `/media/…` from the same folder
  (`utils/mediaUrl.ts` picks the right prefix).
- **Publishing.** `dotnet publish` of either project runs `npm run build-only` and copies
  `Frontend\dist`:
  - next to the exe for the app (`PublishFrontend` target);
  - into `wwwroot\` for the server.

  A plain `dotnet build` copies nothing.

## 4. Startup (Windows app)

```
Program.Main
  ApplicationConfiguration.Initialize()
  ThreadException / UnhandledException  → Logger + f_ErrorReport
  DataActions.SystemPrefersDark = MessageRouter.OsPrefersDark      host callbacks into the
  AppConfig.OnLoadError         = MessageBox                       UI-less data library
  DbInitializer.Initialize()      timeline.sqlite: snapshot if behind, migrate   — fatal on failure
  StatsDbInitializer.Initialize() usage.sqlite: same                             — reported, not fatal
  Application.Run(new AppStartupContext())
    f_splash fades in
    f_Main.StartLoading (hidden): WebView2 env "main", MessageRouter, StatsService.OpenSession, navigate
    first NavigationCompleted → ReadyToShow → splash fades out, landing page shows
    +600 ms: pre-warm the first f_Timeline
```

Each page's entry script:

1. imports `main.scss`;
2. creates its Vue app and Pinia;
3. installs error reporting (before mount);
4. mounts;
5. fades the `#app-loading` splash.

The page itself then pulls its data, theme included, through `BackendAPI.request`.

Opening a timeline hides the landing page. Closing the last timeline brings it back
([04 §4](04-windows-host.md#4-lifecycles)).

The browser build's startup (`StoryTimeline.Server/Program.cs`, `ServerApp.cs`):

1. parses the options;
2. runs the same two initialisers;
3. resolves the SPA folder;
4. listens on loopback;
5. prints the address to open.

## 5. Where data lives

| What | Where |
|---|---|
| Config (`config.json`): data root, chrome theme and saved themes, backup interval, update-check state, achievement toggles, map cast bounds | `%APPDATA%\StoryTimelineMk2\` |
| Data root (default) | `%LOCALAPPDATA%\StoryTimelineMk2_Data\`. It can be moved in Settings (`SetDataRoot`/`MoveDataRoot`) |
| ↳ main database | `<DataRoot>\timeline.sqlite` |
| ↳ pictures | `<DataRoot>\Media\` |
| ↳ backups, including pre-migration snapshots | `<DataRoot>\backups\` |
| Log | `%LOCALAPPDATA%\StoryTimelineMk2_Data\logs\app.log`. This is always the default root, not a moved one; it rolls at 5 MB |
| Usage stats / achievements | `usage.sqlite` **next to the exe** (`AppContext.BaseDirectory`) |
| WebView2 caches | `%LOCALAPPDATA%\StoryTimelineMk2_Cache\<env>`: `main`, `timeline`, `edit`, `calendar`, `yearCalendar`, `characters`, `relations`, `map`, and `test-shared` in test mode |

**`STORYTIMELINE_DATA_ROOT`** (`AppConfig.IsolatedRoot`) moves the data root, `config.json` and
the log all into that folder. The E2E launcher, the video rig and sandboxes use it, so a test
run never touches the user's settings.

**`STORYTIMELINE_REMOTE_DEBUG_PORT`** puts every WebView2 in one shared environment with CDP
on that port, so Playwright can drive all windows ([09](09-testing.md)).

## 6. Build, run, test

### Frontend (`Frontend/`, Node `^20.19.0 || >=22.12.0`)

```bash
npm install
npm run dev            # Vite at http://localhost:5173
npm run build          # vue-tsc type-check + vite build → dist/ (10 HTML entries)
npm run build-only     # vite build alone (what dotnet publish runs)
npm run type-check
npm run lint           # oxlint, then eslint, both --fix
npm run format         # prettier on src/
npm run test           # Vitest
npm run test:e2e       # Playwright against Vite with the bridge mocked
npm run test:e2e:real  # Playwright over CDP against the real app (start it with scripts/Start-E2EApp.ps1)
```

### .NET (repo root)

```bash
dotnet build                     # the app (StoryTimelineMk2.slnx: app, Data, Tests)
dotnet test StoryTimelineMk2.Tests
dotnet run --project StoryTimeline.Server -- --spa ../Frontend/dist   # browser build from source
```

Notes:

- The solution file does not include the Server, the Installer or `StoryTimelineInstaller.Tests`.
  Build those by project path.
- While the app is running, it locks `StoryTimeline.Data.dll`. Run `dotnet test` with
  `-p:BaseOutputPath=<elsewhere>` instead of closing the app.
- **Debug run:** start `npm run dev` first, then run the project from Visual Studio.
- **Everything at once:** `run-tests.ps1` runs four suites and writes `test-report.md`:
  1. dotnet test;
  2. Vitest;
  3. mock-bridge Playwright;
  4. real-app Playwright, skipped unless CDP 9222 is open.

### Release (`release.ps1`)

- **`.\release.ps1 <x.y.z>`** writes the version into four files: `StoryTimelineMk2.csproj`,
  `app.manifest`, `Frontend/package.json` and `Installer/InstallerContext.cs`. Then it builds
  eight artifacts into `release\v<x.y.z>\`:
  - the online and offline setup exes;
  - the online and offline portable zips;
  - browser builds for win-x64, linux-x64, osx-arm64 and osx-x64.
- **`-CreateRelease`** tags the commit, pushes the tag and publishes the GitHub release. The body
  is `releases\<x.y.z>.md`.
- **`-TestRelease`** builds test installers.
- **`-Dev`** makes unarchived self-contained builds in `release\dev\`, with no version bump.

`release.ps1` is the only thing that should change version numbers. The installer side is in
[11](11-installer.md).

## 7. Repository layout

| Path | What |
|---|---|
| `Program.cs`, `AppStartupContext.cs` | Entry point and the splash → landing page hand-off (§4) |
| `ErrorReport.cs` | Builds the text `f_ErrorReport` shows: message, stack, app version, log path, migration details |
| `WebView2EnvironmentFactory.cs` | Per-window or shared WebView2 environments ([04 §6](04-windows-host.md#6-webview2-setup)) |
| `Bridge/` | `MessageRouter.cs`: the Windows host's actions (windows, dialogs, shell) and the per-window router. `WebViewChannel.cs`: `IBridgeChannel` over a `CoreWebView2` |
| `Forms/` | `BorderlessFormBase` plus the eleven WebView2 windows, `f_splash` and `f_ErrorReport` |
| `StoryTimeline.Data/` | The shared library: `Bridge/` (dispatcher, hub, `DataActions`), `Database/` (repos, models, migrations, backups, importer), `AppConfig`, `Logger`, `StatsService`, `UpdateChecker`, `AppInfo` |
| `StoryTimeline.Server/` | The browser build: `Program`, `ServerApp` (Kestrel and routes), `BridgeSession` (WebSocket channel), `FileEndpoints` (`/upload` and `/export`, standing in for the native file dialogs), `ServerOptions` |
| `Installer/` | WPF setup and uninstall program on .NET Framework 4.8 ([11](11-installer.md)) |
| `StoryTimelineMk2.Tests/` | xUnit tests for the app, the data layer and the server |
| `StoryTimelineInstaller.Tests/` | xUnit tests for the installer's page-flow logic |
| `Frontend/` | The Vue 3 SPA: `src/pages/`, `components/`, `stores/`, `bridge/` (`api.ts`, `browserHost.ts`), `types/`, `utils/`, `test/` (unit, `e2e/`, `e2e-real/`) |
| `scripts/` | `Start-E2EApp.ps1` (seeded isolated app with CDP on 9222) and `e2e-seed.sql` |
| `release.ps1`, `run-tests.ps1` | §6 |
| `releases/` | One `<version>.md` per release: the GitHub release body |
| `video/` | The trailer and how-to film rig (BL-78) |
| `docs/` | This set; `redesign/` is the 2026-10 redesign record |
| `BACKLOG.md` | The BL-xx items |
| `Models/`, `src/` | Empty leftovers |
