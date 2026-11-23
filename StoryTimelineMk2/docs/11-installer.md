# 11 — The Installer

`Installer/` is the Windows setup program. It also acts as the uninstaller. It is a WPF app on
**.NET Framework 4.8** (`StoryTimelineInstaller.csproj`, `net48`, WPF plus WinForms for the
folder picker). That framework ships with Windows 10 and 11, so the setup exe runs before .NET 10
is on the machine.

It is not in `StoryTimelineMk2.slnx`; build it by path, and only through `release.ps1` (§5).

## 1. How the app gets inside it

`release.ps1` builds two flavours. Each flavour:

1. publishes the app (single file, win-x64);
2. zips that publish as the portable zip;
3. copies the zip to `Installer\AppFiles.zip`;
4. publishes the installer, which embeds the zip as a resource (the csproj includes it only when
   the file exists);
5. deletes `Installer\AppFiles.zip`.

| Flavour | App payload | Define | Setup file |
|---|---|---|---|
| online | framework-dependent (~5 MB) | — | `StoryTimeline-v<x>-setup.exe` |
| offline | self-contained (~50 MB) | `OFFLINE_PAYLOAD` → `InstallerContext.PayloadIsSelfContained` | `StoryTimeline-v<x>-setup-offline.exe` |

`-TestRelease` adds `TEST_BUILD` (`InstallerContext.IsTestBuild`). That build:

- always reports the .NET runtime as missing, so the runtime page and the download always run;
- writes `log.txt` next to the setup exe (`InstallerLog`). A normal build writes no log at all;
- puts `[TEST BUILD]` in the subtitle;
- gives every artifact a `-test` suffix.

A plain `dotnet build` of the installer works, but there is no payload. `InstallAsync` then
throws "AppFiles.zip was not found … must be built via release.ps1".

## 2. Startup

`app.manifest` asks for `requireAdministrator`: the installer writes to Program Files, HKLM and
the all-users Start menu and desktop. It is also PerMonitorV2 DPI-aware.

`App.OnStartup`:

1. hooks `DispatcherUnhandledException`, which logs, shows the exception in a MessageBox and
   exits with code 1;
2. applies `Themes/Common.xaml` plus `Dark.xaml` or `Light.xaml`, following the user's
   `AppsUseLightTheme`;
3. runs `InstallerContext.CheckExistingInstall()`. That reads `DisplayVersion` and
   `InstallLocation` from `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\StoryTimeline`;
4. with `/uninstall /quiet`, uninstalls headless and exits. Errors are swallowed;
5. otherwise shows `MainWindow`.

`InstallerContext.Current` is the state every page reads and writes:

- `Mode`, `InstallDir` (default `%ProgramFiles%\StoryTimeline`, or the existing install's
  folder);
- the shortcut flags, `LaunchOnFinish` and `KeepUserData`;
- `NeedsDotnetRuntime` and `InstallDotnetRuntime`.

Constants include `AppVersion`; `release.ps1` rewrites it.

## 3. Pages

`MainWindow` is a borderless window with a draggable header, step dots, and Back/Next buttons.
`BuildPages()` picks one of three page lists:

```
fresh install   Welcome → License → [Runtime] → Directory → Options → Progress → Finish
already there   Mode    → License → [Runtime] → Directory → Options → Progress → Finish
/uninstall      Uninstall → Progress → Finish
```

- **Mode** shows the installed version and offers *Update to vX* (or *Reinstall vX* when the
  version is not newer, `InstallerPageFlow.IsNewerVersion`) or *Uninstall*. Choosing uninstall
  rebuilds the page list in uninstall mode.
- **License** shows a summary of AGPL-3.0 and points to the full text. Next stays disabled until
  the box is ticked. The text promises a `LICENSE.txt` in the install folder: the app's csproj
  copies `..\LICENSE` there. Keep this text, `LICENSE` and the About box in step.
- **Runtime** appears only when the payload is framework-dependent and no `10.x` key exists
  under `HKLM\SOFTWARE\dotnet\Setup\InstalledVersions\x64\sharedfx\Microsoft.WindowsDesktop.App`
  (32-bit registry view). The user chooses whether the installer downloads it
  (`InstallDotnetRuntime`).
- **Directory**:
  - shows the free space;
  - checks the path's syntax at once;
  - 600 ms after typing stops, really tests write access: it creates the folder and writes and
    deletes a probe file, then removes any folders it made. Next is blocked while the path is
    invalid.
- **Options** has the desktop and Start menu shortcut boxes and a summary.
- **Progress** runs the work (§4). Back and Next are hidden. A failure shows the message, plus
  the log path in a test build, and stays on the page.
- **Finish** launches `StoryTimeline.exe` if `LaunchOnFinish` and this was an install.

The step dots (`InstallerPageFlow.GetDotIndex`) collapse to 4 steps for an install and 2 for an
uninstall, whatever the page count. The runtime page shares its dot with the license.
`StoryTimelineInstaller.Tests` covers this mapping and the version comparison.

## 4. What install and uninstall do

**Install** (`ProgressPage.StartAsync` → `InstallService.InstallAsync`). The overall bar is
split between the steps that run.

1. **.NET 10 Desktop Runtime**, if needed and chosen:
   - download `aka.ms/dotnet/10.0/windowsdesktop-runtime-win-x64.exe` and run it with
     `/install /quiet /norestart`;
   - 20 % of the bar.
2. **WebView2 runtime**, if the EdgeUpdate client key (HKLM WOW6432Node or HKCU) has no `pv`:
   - download the evergreen bootstrapper and run it with `/install`;
   - 10 % of the bar.

   Both downloads go through `Bootstrapper.DownloadAndRunAsync`: download to `%TEMP%`, run
   elevated, and accept exit codes 0, 3010 (reboot needed) and 1638 (newer already present).
3. **Extract** every entry of the embedded `AppFiles.zip` into the install folder, overwriting.
4. **Copy itself** to `<install>\StoryTimelineInstaller.exe`. That copy is the uninstaller.
5. **Write the uninstall key**:
   - `DisplayName`, `DisplayVersion`, `Publisher`, `InstallLocation` and `DisplayIcon`;
   - `UninstallString` = `"…\StoryTimelineInstaller.exe" /uninstall`, and
     `QuietUninstallString` with `/quiet`;
   - `NoModify`, `NoRepair`, `URLInfoAbout` and `EstimatedSize`.
6. **Shortcuts.** `Story Timeline.lnk` in the all-users Start menu (`Programs\Story Timeline\`)
   and on the all-users desktop, through `WScript.Shell`.

An update is the same run over the old folder. Files are overwritten, and files the new version
no longer ships are left behind.

**Uninstall** (`InstallService.UninstallAsync`):

1. Removes both shortcuts and the uninstall key.
2. Unless *keep my data* is ticked (the default), deletes `%LOCALAPPDATA%\StoryTimelineMk2_Data`
   and `%LOCALAPPDATA%\StoryTimelineMk2_Cache`. It does **not** touch:
   - a data root moved elsewhere in Settings;
   - `%APPDATA%\StoryTimelineMk2\config.json`.
3. Deletes the install folder.
   - A file it cannot delete (the running uninstaller itself) is marked for deletion on reboot
     with `MoveFileEx`.
   - The folder is then retried by a hidden `%TEMP%\st_uninstall.cmd` loop, up to 30 × 1 s, and
     also marked for reboot deletion.

## 5. Versioning

There are three versions here; only one of them matters:

- `InstallerContext.AppVersion` is the version the installer writes to the registry and shows.
  `release.ps1` sets it with the others.
- `<Version>1.0.0</Version>` in the installer's csproj is the setup exe's own file version. It
  is never bumped.
- The in-app update checker compares against GitHub releases, not the registry.

Never edit version numbers by hand. Run `release.ps1`.
