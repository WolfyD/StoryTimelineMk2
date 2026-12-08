using Microsoft.Web.WebView2.Core;
using StoryTimelineMk2.Bridge;
using StoryTimelineMk2.Database;
using System;
using System.ComponentModel;
using System.Drawing;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace StoryTimelineMk2.Forms
{
    /// <summary>
    /// The timeline canvas, on <see cref="WebViewForm"/>: pre-navigated in builds that ship the page
    /// files and handed its timeline as <c>SetTimelineId</c>. It keeps its place, size and zoom per
    /// timeline, warms the windows it opens, and on closing takes them with it and brings the landing
    /// page back (or ends the app when there is none to go back to).
    /// </summary>
    public class f_Timeline : WebViewForm
    {
        /// <summary>Warmed by the landing page, and again each time one is shown or closed.</summary>
        internal static readonly Prewarmer<f_Timeline> Prewarm = new(() => new f_Timeline(), f => f.WarmAsync());

        private SettingsItem? _savedSettings;

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int TimelineId { get; set; }

        /// <summary>BL-66: a reference window — same page, opened next to the active timeline; the
        /// frontend hides every edit affordance and the host never writes this timeline's window state.</summary>
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public bool ReadOnly { get; set; }

        /// <summary>BL-15 phase 3: an appearances window — the same read-only page narrowed to one
        /// character's items. Null for every other window, including a prewarmed one reused here.</summary>
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public string? CharacterId { get; set; }

        private readonly System.Windows.Forms.Timer _moveTimer = new() { Interval = 500 };

        public f_Timeline() : base("timeline.html", "timeline", new Size(982, 623), "f_Timeline")
        {
            // Windows places it until the timeline has a place of its own (RestoreWindowState).
            StartPosition = FormStartPosition.WindowsDefaultLocation;

            FormClosing += F_Timeline_FormClosing;
            ResizeEnd += (_, _) => PersistWindowState();
            LocationChanged += (_, _) => { _moveTimer.Stop(); _moveTimer.Start(); };
            _moveTimer.Tick += (_, _) => { _moveTimer.Stop(); PersistWindowState(); };
        }

        protected internal override string Query
            => $"?id={TimelineId}" + (ReadOnly ? "&readOnly=1" : "")
               + (string.IsNullOrEmpty(CharacterId) ? "" : $"&characterId={Uri.EscapeDataString(CharacterId)}");

        protected internal override string? ContextAction => "SetTimelineId";
        protected internal override object? ContextPayload => new { id = TimelineId, readOnly = ReadOnly, characterId = CharacterId };

        protected override void OnLoad(EventArgs e)
        {
            // Before the page starts. The landing page is already hidden, so a failure here closes
            // this window, which brings it back.
            try { RestoreWindowState(); }
            catch (Exception ex) { FailedToOpen(ex); return; }
            base.OnLoad(e);
        }

        protected override void OnBrowserReady(CoreWebView2 core) => ServeMedia(core);

        protected override void OnOpening(CoreWebView2 core)
        {
            if (!ReadOnly) _ = FireUpdateCheckAsync();

            // Native browser zoom (what Ctrl+wheel drives). CSS zoom on <html> scaled the page
            // but not the viewport, so the bottom of the window was cut off.
            if (_savedSettings is { UseCustomScaling: true, CustomScale: > 0 })
                Browser.ZoomFactor = _savedSettings.CustomScale;
            Browser.ZoomFactorChanged += OnZoomFactorChanged;

            // Stagger child pre-warms so Chromium starts are spread over ~600 ms
            _ = PrewarmChildWindowsAsync();
        }

        private static async Task PrewarmChildWindowsAsync()
        {
            await Task.Delay(400); // let timeline page start rendering first
            f_AddEditItem.BeginPrewarm();
            await Task.Delay(200);
            _ = f_YearCalendar.Prewarm.Begin();
            await Task.Delay(200);
            _ = f_Calendar.Prewarm.Begin();
            await Task.Delay(200);
            _ = f_Characters.Prewarm.Begin();
            await Task.Delay(200);
            _ = f_Relations.Prewarm.Begin();
            await Task.Delay(400); // start next timeline pre-warm last so it's ready before the user closes
            _ = Prewarm.Begin();
        }

        /// <summary>
        /// The zoom saved settings ask for (the settings dialog, F10), which are already stored. A zoom
        /// set from here raises no ZoomFactorChanged, so the page is told here too.
        /// </summary>
        internal void ApplyZoom(SettingsItem s)
        {
            Browser.ZoomFactor = s.UseCustomScaling && s.CustomScale > 0 ? s.CustomScale : 1.0;
            TellPageZoom(s);
        }

        private void OnZoomFactorChanged(object? sender, EventArgs e)
        {
            // The user's own zoom (Ctrl+wheel) — remember it per timeline.
            // 100% only clears the flag; the last real scale stays so F10 can bring it back.
            if (TimelineId == 0) return;
            double zoom = Math.Round(Browser.ZoomFactor, 2);
            var repo = new SettingsRepo();
            var s = repo.GetOrCreateSettings(TimelineId);
            s.UseCustomScaling = zoom != 1.0;
            if (zoom != 1.0) s.CustomScale = (float)zoom;
            repo.SaveSettings(s);
            TellPageZoom(s);
        }

        /// <summary>Keeps the page's copy in step, or its next settings Save would put the old zoom back.</summary>
        private void TellPageZoom(SettingsItem s)
            => Browser.CoreWebView2?.PostWebMessageAsString(JsonSerializer.Serialize(new
            {
                action = "ZoomChanged",
                payload = new { useCustomScaling = s.UseCustomScaling, customScale = s.CustomScale }
            }));

        private void RestoreWindowState()
        {
            _savedSettings = new SettingsRepo().GetOrCreateSettings(TimelineId);

            if (_savedSettings.WindowSizeX > 0 && _savedSettings.WindowSizeY > 0)
            {
                var screen = Screen.FromPoint(new Point(_savedSettings.WindowPositionX, _savedSettings.WindowPositionY));
                var target = new Point(_savedSettings.WindowPositionX, _savedSettings.WindowPositionY);

                target.X = Math.Max(screen.WorkingArea.Left, Math.Min(target.X, screen.WorkingArea.Right - 100));
                target.Y = Math.Max(screen.WorkingArea.Top, Math.Min(target.Y, screen.WorkingArea.Bottom - 100));

                Size = new Size(_savedSettings.WindowSizeX, _savedSettings.WindowSizeY);
                Location = target;
            }

            if (_savedSettings.IsFullscreen)
            {
                IsFullscreenMode = true;
                WindowState = FormWindowState.Maximized;
            }
        }

        private void PersistWindowState()
        {
            if (ReadOnly || WindowState != FormWindowState.Normal || IsManuallyMaximized) return;
            new SettingsRepo().SaveWindowState(TimelineId, Left, Top, Width, Height);
        }

        private void F_Timeline_FormClosing(object? sender, FormClosingEventArgs e)
        {
            _moveTimer.Stop();
            PersistWindowState();

            // Close all connected child windows (year calendar, calendar editor, edit item).
            // A reference window (BL-66) has none of its own — the active timeline's stay open.
            if (!ReadOnly) MessageRouter.NotifyTimelineClosing();

            // Another timeline window is still up (a reference, or the active one when a reference
            // closes): just close — main comes back when the last one goes.
            foreach (Form f in Application.OpenForms)
                if (f is f_Timeline other && other != this && other.Visible) return;

            f_Main? mainForm = null;
            foreach (Form f in Application.OpenForms)
                if (f.Name == "f_Main") mainForm = f as f_Main;

            // False when main's WebView2 has since died (browser process gone): there is no main page
            // to go back to — showing it would just be a black window — so end the app instead.
            if (mainForm != null && mainForm.Reload())
            {
                mainForm.Show();
                // Pre-warm a fresh timeline instance for the next session
                _ = Prewarm.Begin();
            }
            else
            {
                Application.Exit();
            }
        }

        private async Task FireUpdateCheckAsync()
        {
            try
            {
                // Small delay so WebView2 navigation finishes before we push a banner
                await Task.Delay(3000);
                var info = await UpdateChecker.CheckAsync();
                if (info == null) return;

                BeginInvoke((MethodInvoker)(() =>
                    Router?.SendToVue("UpdateAvailable", new
                    {
                        version = info.Version,
                        url     = info.Url,
                    })));
            }
            catch (Exception ex)
            {
                Logger.Warn("f_Timeline/UpdateCheck", ex.Message);
            }
        }
    }
}
