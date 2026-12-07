using Microsoft.Web.WebView2.Core;
using StoryTimelineMk2.Database;
using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace StoryTimelineMk2.Forms
{
    /// <summary>
    /// The landing page, on <see cref="WebViewForm"/>. Unlike every other window it loads its page
    /// while still hidden behind the splash, and says when it is up (<see cref="ReadyToShow"/>); it
    /// keeps its own place and size between runs, and closing it ends the app.
    /// </summary>
    public class f_Main : WebViewForm
    {
        private readonly System.Windows.Forms.Timer _moveTimer = new() { Interval = 500 };

        internal event Action? ReadyToShow;

        public f_Main() : base("index.html", "main", new Size(1013, 740), "Story Timeline Mk2")
        {
            Browser.AllowExternalDrop = false;
            // Windows places it on a first run; after that RestoreWindowState does.
            StartPosition = FormStartPosition.WindowsDefaultLocation;

            FormClosed += (_, _) => StatsService.CloseSession();
            ResizeEnd += (_, _) => PersistWindowState();
            LocationChanged += (_, _) => { _moveTimer.Stop(); _moveTimer.Start(); };
            _moveTimer.Tick += (_, _) => { _moveTimer.Stop(); PersistWindowState(); };
        }

        /// <summary>
        /// Loads the page while the form is still hidden; <see cref="ReadyToShow"/> fires when it has
        /// loaded, so the caller can close the splash and show this window. Must be called once the
        /// WinForms SynchronizationContext is installed (through BeginInvoke, not from a constructor).
        /// A failure is logged and shown, and closes this window, which ends the app.
        /// </summary>
        internal async void StartLoading()
        {
            try
            {
                _ = Handle;   // RestoreWindowState's MaximizeToWindowScreen needs it
                RestoreWindowState();
#if !DEBUG
                // An install without its page files would otherwise sit on a browser error page.
                if (!Directory.Exists(BuiltFiles))
                    throw new DirectoryNotFoundException($"The app's page files are missing from {BuiltFiles}. Reinstalling the app puts them back.");
#endif
                await LoadBeforeShowAsync();
                _ = PrewarmTimelineAsync();
            }
            catch (Exception ex)
            {
                FailedToOpen(ex);
            }
        }

        /// <summary>The page this window goes back to when the last timeline closes. False: it is gone.</summary>
        internal bool Reload() => Router?.SendToVue("InitReload") == true;

        protected override void OnBrowserReady(CoreWebView2 core)
        {
#if !DEBUG
            core.Settings.AreDefaultContextMenusEnabled = false;
#endif
            StatsService.OpenSession();
            core.NavigationCompleted += OnInitialNavigationCompleted;
        }

        private void OnInitialNavigationCompleted(object? sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            Browser.CoreWebView2.NavigationCompleted -= OnInitialNavigationCompleted;
            // Deferred so Show() runs after this event handler returns.
            BeginInvoke(() => ReadyToShow?.Invoke());
        }

        private void RestoreWindowState()
        {
            var saved = new SettingsRepo().GetOrCreateAppSettings();

            if (saved.WindowSizeX > 0 && saved.WindowSizeY > 0)
            {
                var screen = Screen.FromPoint(new Point(saved.WindowPositionX, saved.WindowPositionY));
                var target = new Point(saved.WindowPositionX, saved.WindowPositionY);

                target.X = Math.Max(screen.WorkingArea.Left, Math.Min(target.X, screen.WorkingArea.Right - 100));
                target.Y = Math.Max(screen.WorkingArea.Top, Math.Min(target.Y, screen.WorkingArea.Bottom - 100));

                Size = new Size(saved.WindowSizeX, saved.WindowSizeY);
                Location = target;
            }

            if (saved.WindowMaximized)
                MaximizeToWindowScreen();
        }

        private void PersistWindowState()
        {
            bool maximized = IsManuallyMaximized || WindowState == FormWindowState.Maximized;
            var b = GetRestoreBounds();
            new SettingsRepo().SaveAppWindowState(b.Left, b.Top, b.Width, b.Height, maximized);
        }

        private static async Task PrewarmTimelineAsync()
        {
            await Task.Delay(600); // let the main window fully render first
            _ = f_Timeline.Prewarm.Begin();
        }
    }
}
