using StoryTimelineMk2.Database;
using System;
using System.ComponentModel;
using System.Drawing;
using System.Windows.Forms;

namespace StoryTimelineMk2.Forms
{
    /// <summary>
    /// The year calendar beside a timeline: one year of its calendar, kept on the year the timeline
    /// has in view. Placed where it was last left for that timeline, not centred.
    /// </summary>
    public class f_YearCalendar : WebViewForm
    {
        /// <summary>One kept warm: the timeline window starts it, and every open starts the next.</summary>
        internal static readonly Prewarmer<f_YearCalendar> Prewarm = new(() => new f_YearCalendar(), f => f.WarmAsync());

        private readonly System.Windows.Forms.Timer _moveTimer = new() { Interval = 500 };

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int TimelineId { get; set; }

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public string? CalendarId { get; set; }

        /// <summary>The year the timeline has in view: the page opens on it.</summary>
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int? Year { get; set; }

        public f_YearCalendar() : base("yearCalendar.html", "yearCalendar", new Size(720, 640), "Year Calendar")
        {
            StartPosition = FormStartPosition.Manual;
            FormClosed += (_, _) => { _moveTimer.Stop(); PersistWindowState(); };
            LocationChanged += (_, _) => { _moveTimer.Stop(); _moveTimer.Start(); };
            ResizeEnd += (_, _) => PersistWindowState();
            _moveTimer.Tick += (_, _) => { _moveTimer.Stop(); PersistWindowState(); };
        }

        protected internal override string Query
        {
            get
            {
                var query = $"?timelineId={TimelineId}";
                if (!string.IsNullOrEmpty(CalendarId)) query += $"&calendarId={Uri.EscapeDataString(CalendarId)}";
                if (Year is int year) query += $"&year={year}";
                return query;
            }
        }

        /// <summary>Placed before the page starts, so it never shows anywhere else first.</summary>
        protected override void OnLoad(EventArgs e)
        {
            try { RestoreWindowState(); }
            catch (Exception ex) { FailedToOpen(ex); return; }
            base.OnLoad(e);
        }

        public void SendYearUpdate(int year)
        {
            if (Router == null) return;
            try
            {
                Router.SendToVue("SetCalendarYear", new { year });
            }
            catch (Exception ex)
            {
                Logger.Error("f_YearCalendar.SendYearUpdate", ex);
            }
        }

        private void RestoreWindowState()
        {
            var settings = new SettingsRepo().GetOrCreateSettings(TimelineId);
            int x = settings.YearCalendarPositionX;
            int y = settings.YearCalendarPositionY;
            int w = settings.YearCalendarSizeX;
            int h = settings.YearCalendarSizeY;

            if (w > 0 && h > 0)
            {
                Size = new Size(w, h);
                var screen = Screen.FromPoint(new Point(x, y));
                Location = new Point(
                    Math.Max(screen.WorkingArea.Left, Math.Min(x, screen.WorkingArea.Right  - 100)),
                    Math.Max(screen.WorkingArea.Top,  Math.Min(y, screen.WorkingArea.Bottom - 100)));
            }
            else
            {
                // Default: right of the screen, near the top
                var screen = Screen.PrimaryScreen ?? Screen.AllScreens[0];
                Size = new Size(720, 640);
                Location = new Point(screen.WorkingArea.Right - 740, screen.WorkingArea.Top + 60);
            }
        }

        private void PersistWindowState()
        {
            if (WindowState != FormWindowState.Normal) return;
            new SettingsRepo().SaveYearCalendarWindowState(TimelineId, Left, Top, Width, Height);
        }
    }
}
