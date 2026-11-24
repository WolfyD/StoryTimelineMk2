using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Serialization;
using Dapper;
using Microsoft.Data.Sqlite;

namespace StoryTimelineMk2.Database
{
    public class TimelineManifest
    {
        [JsonPropertyName("formatVersion")] public string FormatVersion { get; set; } = "1.0";
        [JsonPropertyName("exportedAt")]    public string ExportedAt    { get; set; } = "";
        [JsonPropertyName("includeIds")]    public bool   IncludeIds    { get; set; }
        [JsonPropertyName("hasMedia")]      public bool   HasMedia      { get; set; }
        [JsonPropertyName("timelineTitle")] public string TimelineTitle { get; set; } = "";
        [JsonPropertyName("itemCount")]     public int    ItemCount     { get; set; }
        [JsonPropertyName("mediaCount")]    public int    MediaCount    { get; set; }
        [JsonPropertyName("timelineId")]    public long   TimelineId    { get; set; }
    }

    public class TimelineZipPreview
    {
        [JsonPropertyName("sourcePath")]               public string  SourcePath               { get; set; } = "";
        [JsonPropertyName("timelineTitle")]            public string  TimelineTitle             { get; set; } = "";
        [JsonPropertyName("includeIds")]               public bool    IncludeIds                { get; set; }
        [JsonPropertyName("hasMedia")]                 public bool    HasMedia                  { get; set; }
        [JsonPropertyName("itemCount")]                public int     ItemCount                 { get; set; }
        [JsonPropertyName("mediaCount")]               public int     MediaCount                { get; set; }
        [JsonPropertyName("hasConflict")]              public bool    HasConflict               { get; set; }
        [JsonPropertyName("conflictingTimelineTitle")] public string? ConflictingTimelineTitle  { get; set; }
        [JsonPropertyName("timelineId")]               public long?   TimelineId                { get; set; }
    }

    /// <summary>
    /// The .stlm file: a zip of <c>manifest.json</c>, <c>timeline.json</c> — every table
    /// <see cref="TimelineCopy"/> reads, keyed by table name — and <c>Media/{pictureId}{ext}</c>.
    /// Format 1.0 (1.2.0 and before) used camelCase keys for a subset of the tables and named media
    /// after the original file; it still imports.
    /// </summary>
    internal static class TimelineExporter
    {
        // ── Export ───────────────────────────────────────────────────────────────

        /// <param name="characterId">
        /// BL-15 phase 3: with it, only that character's timeline is exported — their appearances,
        /// their birth and death, and the boundary markers that keep the timeline's extent.
        /// </param>
        public static void ExportToZip(int timelineId, string destPath, bool includeIds, bool includeMedia,
                                       string? characterId = null)
        {
            Dictionary<string, List<Dictionary<string, object?>>> tables;
            using (var db = new SqliteConnection($"Data Source={AppConfig.Instance.GetDbPath()};Mode=ReadOnly"))
            {
                db.Open();
                tables = TimelineCopy.Read(db, null, timelineId, characterId);
            }
            var timeline = tables["timelines"].FirstOrDefault() ?? throw new Exception($"Timeline {timelineId} not found.");

            // Written beside the destination and moved over it: the save dialog has already asked
            // whether to replace the file, and a failed export must not leave half a zip behind.
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(destPath))!);
            string partial = destPath + ".partial";
            File.Delete(partial);
            try
            {
                using (var zip = ZipFile.Open(partial, ZipArchiveMode.Create))
                {
                    using (var sw = new StreamWriter(zip.CreateEntry("timeline.json").Open()))
                        sw.Write(JsonSerializer.Serialize(tables));

                    int mediaCount = 0;
                    if (includeMedia)
                        foreach (var pic in tables["pictures"])
                        {
                            if (pic.GetValueOrDefault("file_path") is not string stored) continue;
                            string full = MediaRepo.ResolvePath(stored);
                            if (!File.Exists(full)) continue;
                            zip.CreateEntryFromFile(full, $"Media/{pic["id"]}{Extension(pic)}");
                            mediaCount++;
                        }

                    var manifest = new TimelineManifest
                    {
                        FormatVersion = "2.0",
                        ExportedAt    = DateTime.UtcNow.ToString("O"),
                        IncludeIds    = includeIds,
                        HasMedia      = mediaCount > 0,
                        TimelineTitle = timeline.GetValueOrDefault("title") as string ?? "Unknown",
                        ItemCount     = tables["items"].Count,
                        MediaCount    = mediaCount,
                        TimelineId    = timelineId,
                    };
                    using (var sw = new StreamWriter(zip.CreateEntry("manifest.json").Open()))
                        sw.Write(JsonSerializer.Serialize(manifest, new JsonSerializerOptions { WriteIndented = true }));
                }
                File.Move(partial, destPath, overwrite: true);
            }
            catch
            {
                File.Delete(partial);
                throw;
            }
        }

        /// <summary>The picture's extension: from the stored file, else from the name it was imported under.</summary>
        private static string Extension(Dictionary<string, object?> pic)
        {
            string ext = Path.GetExtension(pic.GetValueOrDefault("file_path") as string ?? "");
            return ext != "" ? ext : Path.GetExtension(pic.GetValueOrDefault("file_name") as string ?? "");
        }

        // ── Preview ──────────────────────────────────────────────────────────────

        public static TimelineZipPreview GetZipPreview(string zipPath)
        {
            using var zip = ZipFile.OpenRead(zipPath);
            var me = zip.GetEntry("manifest.json")
                ?? throw new Exception("Not a valid .stlm file (missing manifest.json).");

            TimelineManifest manifest;
            using (var sr = new StreamReader(me.Open()))
                manifest = JsonSerializer.Deserialize<TimelineManifest>(sr.ReadToEnd())
                    ?? throw new Exception("Invalid manifest.json");

            bool   hasConflict    = false;
            string? conflictTitle = null;
            if (manifest.IncludeIds && manifest.TimelineId > 0)
            {
                using var db = new SqliteConnection(DbInitializer.GetConnectionString());
                db.Open();
                conflictTitle = db.QuerySingleOrDefault<string>(
                    "SELECT title FROM timelines WHERE id = @id", new { id = manifest.TimelineId });
                hasConflict = conflictTitle != null;
            }

            return new TimelineZipPreview
            {
                SourcePath               = zipPath,
                TimelineTitle            = manifest.TimelineTitle,
                IncludeIds               = manifest.IncludeIds,
                HasMedia                 = manifest.HasMedia,
                ItemCount                = manifest.ItemCount,
                MediaCount               = manifest.MediaCount,
                HasConflict              = hasConflict,
                ConflictingTimelineTitle = conflictTitle,
                TimelineId               = manifest.IncludeIds ? manifest.TimelineId : null,
            };
        }

        // ── Import ───────────────────────────────────────────────────────────────

        public static void ImportFromZip(string zipPath)
        {
            string tempDir = Path.Combine(Path.GetTempPath(), "stlm_" + Guid.NewGuid().ToString("N"));
            try
            {
                // Overwrite: a 1.0 file holds one entry per picture under its original name, so two
                // photo.png made two entries with the same name and the extract stopped at the second.
                ZipFile.ExtractToDirectory(zipPath, tempDir, overwriteFiles: true);
                var manifest = JsonSerializer.Deserialize<TimelineManifest>(
                    File.ReadAllText(Path.Combine(tempDir, "manifest.json")))
                    ?? throw new Exception("Invalid manifest.json");
                var tables = ReadTables(File.ReadAllText(Path.Combine(tempDir, "timeline.json")));

                using var db = new SqliteConnection(DbInitializer.GetConnectionString());
                db.Open();
                db.Execute("PRAGMA foreign_keys = ON");

                using var tx = db.BeginTransaction();
                try
                {
                    // ponytail: a rollback leaves the copied files with no row, which costs disk and nothing else.
                    if (manifest.HasMedia) BringMedia(db, tx, tempDir, tables.GetValueOrDefault("pictures") ?? new());
                    TimelineCopy.Write(db, tx, tables, manifest.IncludeIds ? TimelineCopy.Mode.WithIds : TimelineCopy.Mode.AsNew);
                    tx.Commit();
                }
                catch { tx.Rollback(); throw; }
            }
            finally
            {
                if (Directory.Exists(tempDir))
                    try { Directory.Delete(tempDir, true); }
                    catch (Exception ex) { Logger.Warn("ImportFromZip", $"Could not remove {tempDir}: {ex.Message}"); }
            }
        }

        /// <summary>Format 1.0's names for the tables it carried.</summary>
        private static readonly Dictionary<string, string> LegacyKeys = new()
        {
            ["timeline"] = "timelines", ["storyCharacters"] = "story_characters", ["itemTags"] = "item_tags",
            ["itemStoryRefs"] = "item_story_refs", ["itemCharacterAppearances"] = "item_character_appearances",
            ["itemCharacters"] = "item_characters", ["itemPictures"] = "item_pictures",
            ["characterRelationships"] = "character_relationships", ["calendar"] = "calendars",
            ["lodProfile"] = "lod_profiles", ["hiddenRanges"] = "timeline_hidden_ranges", ["filterRules"] = "timeline_filter_rules",
        };

        /// <summary>timeline.json as tables of rows, whichever format wrote it. 1.0 wrote its single
        /// rows (the timeline, settings, calendar) as objects, and a missing one as null.</summary>
        private static Dictionary<string, List<Dictionary<string, object?>>> ReadTables(string json)
        {
            using var doc = JsonDocument.Parse(json);
            var tables = new Dictionary<string, List<Dictionary<string, object?>>>();
            foreach (var p in doc.RootElement.EnumerateObject())
                tables[LegacyKeys.GetValueOrDefault(p.Name, p.Name)] = p.Value.ValueKind switch
                {
                    JsonValueKind.Array  => p.Value.EnumerateArray().Where(e => e.ValueKind == JsonValueKind.Object).Select(ElemToDict).ToList(),
                    JsonValueKind.Object => new() { ElemToDict(p.Value) },
                    _                    => new(),
                };
            return tables;
        }

        private static Dictionary<string, object?> ElemToDict(JsonElement el)
        {
            var d = new Dictionary<string, object?>();
            foreach (var p in el.EnumerateObject())
                d[p.Name] = p.Value.ValueKind switch
                {
                    JsonValueKind.String => p.Value.GetString(),
                    JsonValueKind.Number => p.Value.TryGetInt64(out long l) ? (object)l : p.Value.GetDouble(),   // the cast: long ? long : double is a double
                    JsonValueKind.True   => 1L,
                    JsonValueKind.False  => 0L,
                    JsonValueKind.Null   => null,
                    _                    => p.Value.GetRawText(),
                };
            return d;
        }

        /// <summary>
        /// The pictures this library does not have yet, into the media folder as <c>{id}{ext}</c> —
        /// the bare name every picture is stored under, so the row is right on any machine. One
        /// already here keeps its own file and row.
        /// </summary>
        private static void BringMedia(SqliteConnection db, SqliteTransaction tx, string tempDir,
            List<Dictionary<string, object?>> pictures)
        {
            string media = AppConfig.Instance.GetMediaFolder();
            Directory.CreateDirectory(media);
            foreach (var pic in pictures)
            {
                if (pic.GetValueOrDefault("id") is not string id) continue;
                if (db.QuerySingle<int>("SELECT COUNT(*) FROM pictures WHERE id = @id", new { id }, tx) > 0) continue;

                string ext = Extension(pic);
                string source = Path.Combine(tempDir, "Media", id + ext);
                if (!File.Exists(source))   // 1.0
                    source = Path.Combine(tempDir, "Media", Path.GetFileName(pic.GetValueOrDefault("file_name") as string ?? ""));
                if (!File.Exists(source)) continue;

                File.Copy(source, Path.Combine(media, id + ext), overwrite: true);
                pic["file_path"] = id + ext;
            }
        }
    }
}
