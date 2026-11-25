using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    /// <summary>What an export writes and the name it suggests. The host only picks where it goes.</summary>
    public sealed record Export(string FileName, string ContentType, Action<string> WriteTo);

    /// <summary>
    /// The four exports, the same for both hosts: the desktop writes to the path its save dialog
    /// returns, the browser build to a temp file it streams back (BL-68). Each reads its payload
    /// here, before any dialog, so a bad one fails inside the dispatcher's net and is answered.
    /// </summary>
    public static class Exports
    {
        /// <summary>The export <paramref name="message"/> asks for, or null when it is not one.</summary>
        public static Export? For(BridgeMessage message) => message.Action switch
        {
            "ExportTimeline"       => Timeline(message),
            "ExportSessionChanges" => SessionChanges(message),
            "ExportFullDB"         => FullDatabase(message),
            "ExportCalendar"       => Calendar(message),
            _ => null,
        };

        private static Export Timeline(BridgeMessage message)
        {
            int id = message.Int("id");
            bool includeIds = Flag(message, "includeIds");
            bool includeMedia = Flag(message, "includeMedia");
            // BL-15 phase 3: sent by an appearances window — one character's timeline, not the whole one.
            string? characterId = message.Payload.TryGetProperty("characterId", out var cp) && cp.ValueKind == JsonValueKind.String
                ? cp.GetString() : null;

            var timeline = new TimelineRepo().GetTimelineById(id);
            string name = string.IsNullOrEmpty(characterId)
                ? timeline.Title
                : $"{timeline.Title} - {new CharacterRepo().GetCharacter(characterId)?.Name ?? "character"}";
            return new(FileNames.Safe(name) + ".stlm", "application/zip",
                path => TimelineExporter.ExportToZip(id, path, includeIds, includeMedia, characterId));
        }

        /// <summary>BL-33: the chosen days' net changes as a .stlc file.</summary>
        private static Export SessionChanges(BridgeMessage message)
        {
            int id = message.Int("timelineId");
            var days = Database.SessionChanges.DaysFrom(message.Payload);
            var timeline = new TimelineRepo().GetTimelineById(id);
            return new(FileNames.Safe($"{timeline.Title} - {DateTime.Now:yyyy-MM-dd}") + ".stlc", "application/json",
                path => Database.SessionChanges.Write(id, path, days));
        }

        /// <summary>With media a .stlm archive (the database plus the media folder), else the plain .sqlite.</summary>
        private static Export FullDatabase(BridgeMessage message)
        {
            string stamp = $"{DateTime.Now:yyyyMMdd_HHmmss}";
            return Flag(message, "includeMedia")
                ? new($"timeline_export_{stamp}.stlm", "application/zip", BackupService.WriteArchive)
                // Not File.Copy: rows still in the -wal would be left out of the copy.
                : new($"timeline_export_{stamp}.sqlite", "application/vnd.sqlite3", path => new ItemRepo().VacuumInto(path));
        }

        /// <summary><c>{ id }</c>: the manager exports what is stored. <c>{ calendar }</c>: the editor exports what is on screen, unsaved.</summary>
        private static Export Calendar(BridgeMessage message)
        {
            var calendar = message.Payload.TryGetProperty("calendar", out var inline)
                ? JsonSerializer.Deserialize<CalendarItem>(inline.GetRawText(), DataActions.JsonOpts)
                    ?? throw new InvalidDataException("ExportCalendar received an empty calendar.")
                : new CalendarRepo().GetCalendarById(message.Str("id"));
            string json = CalendarExporter.ToJson(calendar);
            return new(FileNames.Safe(calendar.Name is { Length: > 0 } n ? n : "calendar") + ".json", "application/json",
                path => File.WriteAllText(path, json));
        }

        private static bool Flag(BridgeMessage message, string key) =>
            message.Payload.ValueKind == JsonValueKind.Object
            && message.Payload.TryGetProperty(key, out var el) && el.ValueKind == JsonValueKind.True;
    }

    public static class FileNames
    {
        /// <summary>
        /// Strips what a file name cannot hold. Not Path.GetFileName: these are titles, and
        /// "Book 1: Origins" lost everything before the colon.
        /// </summary>
        public static string Safe(string name)
        {
            string stripped = string.Concat(name.Split(Path.GetInvalidFileNameChars())).Trim();
            return stripped.Length > 0 ? stripped : "export";
        }
    }
}
