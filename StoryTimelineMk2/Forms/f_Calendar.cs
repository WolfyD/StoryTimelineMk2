using System;
using System.ComponentModel;
using System.Drawing;

namespace StoryTimelineMk2.Forms
{
    /// <summary>The calendar editor: one custom calendar, or a new one when no id is given.</summary>
    public class f_Calendar : WebViewForm
    {
        /// <summary>One kept warm: the timeline window starts it, and every open starts the next.</summary>
        internal static readonly Prewarmer<f_Calendar> Prewarm = new(() => new f_Calendar(), f => f.WarmAsync());

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public string? CalendarId { get; set; }

        public f_Calendar() : base("calendar.html", "calendar", new Size(1060, 820), "Calendar Editor") { }

        protected internal override string Query
            => string.IsNullOrEmpty(CalendarId) ? "" : $"?calendarId={Uri.EscapeDataString(CalendarId)}";
    }
}
