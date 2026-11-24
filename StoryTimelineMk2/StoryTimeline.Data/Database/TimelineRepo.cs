using Dapper;
using Microsoft.Data.Sqlite;
using System;
using System.Collections.Generic;
using System.Text;

namespace StoryTimelineMk2.Database
{
    public class TimelineRepo
    {
        private readonly string _connString = DbInitializer.GetConnectionString();

        public TimelineRepo()
        {
            DefaultTypeMap.MatchNamesWithUnderscores = true;
        }

        public bool CheckIfTimelineTitleExists(string title)
        {
            using var db = new SqliteConnection(_connString);
            var q = db.QuerySingle<int>("SELECT COUNT(*) FROM timelines WHERE title = @Title", new { Title = title });
            return q > 0;
        }

        /// <returns>The new id, or -1 when the title is taken — the page's signal to explain it.</returns>
        public int CreateTimeline(string title, string author = "", string? calendarId = null)
        {
            using var db = new SqliteConnection(_connString);
            db.Open();
            // One transaction for the check and the insert: two pages creating at the same moment
            // (the browser build has no pump) can neither pass the title check together nor read
            // each other's id.
            using var tx = db.BeginTransaction();
            if (db.QuerySingle<int>("SELECT COUNT(*) FROM timelines WHERE title = @Title", new { Title = title }, tx) > 0)
                return -1;

            string effectiveCalendarId = string.IsNullOrEmpty(calendarId) ? "cal_default_gregorian" : calendarId;
            db.Execute(@"INSERT INTO timelines (title, author, description, start_year, color, calendar_id)
                         VALUES (@Title, @Author, '', 0, @Color, @CalendarId)",
                new { Title = title, Author = author, Color = GenerateRandomColor(), CalendarId = effectiveCalendarId }, tx);
            int id = db.QuerySingle<int>("SELECT last_insert_rowid()", transaction: tx);
            tx.Commit();
            return id;
        }

        private static string GenerateRandomColor()
        {
            double h = Random.Shared.NextDouble() * 360.0;
            double s = 0.50 + Random.Shared.NextDouble() * 0.20; // 50–70%
            double l = 0.45 + Random.Shared.NextDouble() * 0.15; // 45–60%
            var (r, g, b) = HslToRgb(h, s, l);
            return $"#{r:X2}{g:X2}{b:X2}";
        }

        private static (int r, int g, int b) HslToRgb(double h, double s, double l)
        {
            double q = l < 0.5 ? l * (1 + s) : l + s - l * s;
            double p = 2 * l - q;
            int r = (int)Math.Round(HueToRgb(p, q, h / 360.0 + 1.0 / 3.0) * 255);
            int g = (int)Math.Round(HueToRgb(p, q, h / 360.0)              * 255);
            int b = (int)Math.Round(HueToRgb(p, q, h / 360.0 - 1.0 / 3.0) * 255);
            return (r, g, b);
        }

        private static double HueToRgb(double p, double q, double t)
        {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1.0 / 6.0) return p + (q - p) * 6 * t;
            if (t < 1.0 / 2.0) return q;
            if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6;
            return p;
        }

        public IEnumerable<TimelineInfo> GetAll()
        {
            using var db = new SqliteConnection(_connString);
            return db.Query<TimelineInfo>("SELECT * FROM timelines ORDER BY title;");
        }

        public TimelineInfo GetTimelineById(int id)
        {
            using var db = new SqliteConnection(_connString);
            var TL = db.QueryFirst<TimelineInfo>("SELECT * FROM timelines WHERE id = @Id LIMIT 1", new { Id = id });
            var cal = new CalendarRepo().GetCalendarById(TL.CalendarId);
            var set = new SettingsRepo().GetTimelineSettings(id);
            // Locked (the user chose a preset in Timeline Settings): the stored one. Otherwise the
            // timeline follows the app theme — LayoutSettingsRepo.ForTheme has the rule.
            var lsRepo = new LayoutSettingsRepo();
            var ls = TL.LayoutSettingsLocked == 0
                ? lsRepo.ForTheme(AppConfig.Instance.ChromeTheme)
                : lsRepo.GetById(TL.LayoutSettingsId);
            TL.Calendar = cal;
            TL.Settings = set;
            TL.LayoutSettings = ls;
            return TL;
        }

        public void DeleteTimeline(int id)
        {
            using var db = new SqliteConnection(_connString);
            // ON DELETE CASCADE in SQLite handles dropping all associated items, characters, and settings
            db.Execute("DELETE FROM timelines WHERE id = @Id", new { Id = id });
        }

        public void UpdateTimelineInfo(int id, string title, string author, string description, int startYear, string? color, string? calendarId = null)
        {
            using var db = new SqliteConnection(_connString);
            db.Execute(@"
                UPDATE timelines SET
                    title       = @Title,
                    author      = @Author,
                    description = @Description,
                    start_year  = @StartYear,
                    color       = @Color,
                    calendar_id = COALESCE(@CalendarId, calendar_id),
                    updated_at  = CURRENT_TIMESTAMP
                WHERE id = @Id",
                new { Id = id, Title = title, Author = author, Description = description, StartYear = startYear, Color = color, CalendarId = calendarId });
        }

        public void SetLayoutPreset(int timelineId, string layoutPresetId)
        {
            using var db = new SqliteConnection(_connString);
            db.Execute("UPDATE timelines SET layout_settings_id = @PresetId, layout_settings_locked = 1 WHERE id = @Id",
                new { PresetId = layoutPresetId, Id = timelineId });
        }

        /// <summary>
        /// A new timeline with everything the original holds, under new ids — see
        /// <see cref="TimelineCopy"/>. Shared characters (BL-75) stay one person; the pictures stay
        /// one library. One transaction: a taken title leaves nothing behind.
        /// </summary>
        public int DuplicateTimeline(int originalId, string newTitle)
        {
            using var db = new SqliteConnection(_connString);
            db.Open();
            using var tx = db.BeginTransaction();
            int newId = TimelineCopy.Write(db, tx, TimelineCopy.Read(db, tx, originalId, forDuplicate: true),
                                           TimelineCopy.Mode.Duplicate, newTitle);
            tx.Commit();
            return newId;
        }
    }
}
