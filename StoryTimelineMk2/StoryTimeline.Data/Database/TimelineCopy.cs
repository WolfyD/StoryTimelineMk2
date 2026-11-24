using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.Data.Sqlite;

namespace StoryTimelineMk2.Database
{
    /// <summary>
    /// Everything a timeline is, as rows — read out of one database and written into this one. It is
    /// the one path behind Duplicate, the .stlm export, import as new and import with IDs (audit
    /// I-1..I-3), so a table added to the schema goes on one of the three lists below once and all
    /// four carry it; <c>TimelineCopyTests</c> fails until it does. Columns come from the database,
    /// not from code, so a new column needs nothing at all.
    /// </summary>
    internal static class TimelineCopy
    {
        internal enum Mode { Duplicate, AsNew, WithIds }

        /// <summary>The tables a timeline owns, parents before children: the order rows are written in.</summary>
        internal static readonly string[] Owned =
        {
            "timelines", "settings", "maps", "locations", "items", "characters", "notes",
            "character_relationships", "timeline_hidden_ranges", "timeline_filter_rules", "timeline_calendars",
            "misc_settings", "session_days", "session_exports",
            "item_tags", "item_story_refs", "item_pictures", "item_character_appearances", "item_characters",
            "item_chapters", "character_link_dismissals", "story_characters", "story_locations",
        };

        /// <summary>Shared by every timeline. Carried in an archive for the rows that point at them;
        /// a Duplicate points at the same ones.</summary>
        internal static readonly string[] Global =
            { "lod_profiles", "calendars", "layout_settings", "books", "chapters", "tags", "stories", "pictures" };

        /// <summary>App-wide, seeded, or reserved for modules not built yet — never part of a timeline.</summary>
        internal static readonly string[] NotCopied =
            { "item_types", "filter_presets", "relationship_types", "book_stories", "story_chapters" };

        private static readonly Regex AnyGuid =
            new(@"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", RegexOptions.IgnoreCase);

        /// <summary>
        /// Which rows of each table belong to timeline <c>@tl</c>.
        /// <paramref name="forDuplicate"/> leaves out shared characters (BL-75) and the items they own:
        /// they are already in every cast, and the copy's links keep pointing at the one person.
        /// <paramref name="oneCharacter"/> is the BL-15 export for <c>@cid</c>: their items, the notes on
        /// those, and no session history, which is a diff of the whole timeline.
        /// </summary>
        private static Dictionary<string, string> Scopes(bool forDuplicate = false, bool oneCharacter = false)
        {
            string chars = "SELECT id FROM characters WHERE timeline_id = @tl"
                         + (forDuplicate ? " AND COALESCE(shared, 0) = 0" : "");
            string items = "SELECT id FROM items WHERE timeline_id = @tl"
                + (forDuplicate ? @" AND id NOT IN (SELECT birth_item_id FROM characters WHERE shared = 1 AND birth_item_id IS NOT NULL
                                              UNION SELECT death_item_id FROM characters WHERE shared = 1 AND death_item_id IS NOT NULL)" : "")
                + (oneCharacter ? @" AND (type_id >= 8
                                      OR id IN (SELECT birth_item_id FROM characters WHERE id = @cid)
                                      OR id IN (SELECT death_item_id FROM characters WHERE id = @cid)
                                      OR id IN (SELECT item_id FROM item_character_appearances WHERE character_id = @cid))" : "");
            string locs = "SELECT id FROM locations WHERE map_id IN (SELECT id FROM maps WHERE timeline_id = @tl)";
            string cals = "SELECT calendar_id FROM timelines WHERE id = @tl UNION SELECT calendar_id FROM timeline_calendars WHERE timeline_id = @tl";
            string ofTimeline = "timeline_id = @tl", ofItems = $"item_id IN ({items})";
            string history = ofTimeline + (oneCharacter ? " AND 0" : "");

            return new Dictionary<string, string>
            {
                ["timelines"] = "id = @tl",
                ["settings"] = ofTimeline,
                ["maps"] = ofTimeline,
                ["locations"] = $"id IN ({locs})",
                ["items"] = $"id IN ({items})",
                ["characters"] = $"id IN ({chars})",
                ["notes"] = $"timeline_id = @tl AND (connected_item_id IS NULL OR connected_item_id IN ({items}))",
                ["character_relationships"] = ofTimeline,
                ["timeline_hidden_ranges"] = ofTimeline,
                ["timeline_filter_rules"] = ofTimeline,
                ["timeline_calendars"] = ofTimeline,
                ["misc_settings"] = ofTimeline,
                ["session_days"] = history,
                ["session_exports"] = history,
                ["item_tags"] = ofItems,
                ["item_story_refs"] = ofItems,
                ["item_pictures"] = ofItems,
                ["item_character_appearances"] = ofItems,
                ["item_characters"] = ofItems,
                ["item_chapters"] = ofItems,
                ["character_link_dismissals"] = ofItems,
                ["story_characters"] = $"character_id IN ({chars})",
                ["story_locations"] = $"location_id IN ({locs})",

                ["lod_profiles"] = $"id IN (SELECT lod_profile_id FROM calendars WHERE id IN ({cals}))",
                ["calendars"] = $"id IN ({cals})",
                ["layout_settings"] = "id IN (SELECT layout_settings_id FROM timelines WHERE id = @tl UNION SELECT default_layout_settings_id FROM settings WHERE timeline_id = @tl)",
                ["books"] = $"id IN (SELECT book_id FROM chapters WHERE id IN (SELECT chapter_id FROM item_chapters WHERE {ofItems}))",
                ["chapters"] = $"id IN (SELECT chapter_id FROM item_chapters WHERE {ofItems})",
                ["tags"] = $"id IN (SELECT tag_id FROM item_tags WHERE {ofItems})",
                ["stories"] = $@"id IN (SELECT story_id FROM items WHERE id IN ({items})
                                  UNION SELECT story_id FROM item_story_refs WHERE {ofItems}
                                  UNION SELECT story_id FROM story_characters WHERE character_id IN ({chars})
                                  UNION SELECT story_id FROM story_locations WHERE location_id IN ({locs}))",
                ["pictures"] = $@"id IN (SELECT picture_id FROM item_pictures WHERE {ofItems}
                                   UNION SELECT picture_id FROM maps WHERE timeline_id = @tl
                                   UNION SELECT portrait_picture_id FROM characters WHERE id IN ({chars}))",
            };
        }

        /// <summary>Every row of the timeline and of the shared rows it points at, keyed by table.</summary>
        internal static Dictionary<string, List<Dictionary<string, object?>>> Read(SqliteConnection db, SqliteTransaction? tx,
            int timelineId, string? characterId = null, bool forDuplicate = false)
        {
            var p = new { tl = timelineId, cid = characterId };
            return Scopes(forDuplicate, !string.IsNullOrEmpty(characterId))
                .ToDictionary(s => s.Key, s => Rows(db, tx, $"SELECT * FROM {s.Key} WHERE {s.Value}", p));
        }

        /// <summary>
        /// Writes what <see cref="Read"/> (or an archive) holds into this database and returns the
        /// timeline's id. Duplicate and AsNew give every owned row a new id and point every reference
        /// at it — text included, so a misc setting keyed by a character follows the character. WithIds
        /// replaces the timeline with the same id; a table the archive does not carry (an older file)
        /// keeps what is here. A row that points at something neither side has is written without
        /// that reference, or left out where the schema would delete it with its parent.
        /// </summary>
        internal static int Write(SqliteConnection db, SqliteTransaction tx,
            Dictionary<string, List<Dictionary<string, object?>>> tables, Mode mode, string? newTitle = null)
        {
            var timeline = tables.GetValueOrDefault("timelines")?.FirstOrDefault()
                ?? throw new InvalidDataException("The file holds no timeline.");
            var schema = new Schema(db, tx);
            int tl = 0;
            int skipped = 0;

            if (mode == Mode.WithIds)
            {
                tl = Convert.ToInt32(timeline["id"]);
                var live = Read(db, tx, tl);
                foreach (string t in Owned)
                    if (!tables.ContainsKey(t)) tables[t] = live[t];
                ClearForRestore(db, tx, tl, tables);
            }

            // ── the shared rows ──────────────────────────────────────────────────
            // Tags go by name everywhere: their ids are this database's own.
            var tagIds = new Dictionary<long, long>();
            foreach (var row in tables.GetValueOrDefault("tags") ?? new())
            {
                if (row.GetValueOrDefault("name") is not string name || row.GetValueOrDefault("id") is null) continue;
                db.Execute("INSERT OR IGNORE INTO tags (name) VALUES (@name)", new { name }, tx);
                tagIds[Convert.ToInt64(row["id"])] = db.QuerySingle<long>("SELECT id FROM tags WHERE name = @name", new { name }, tx);
            }

            var ids = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (mode != Mode.WithIds)
                foreach (string t in Owned)
                    foreach (var row in tables.GetValueOrDefault(t) ?? new())
                        if (row.GetValueOrDefault("id") is string old && old != "") ids[old] = Guid.NewGuid().ToString();

            // As new, a story with that title here already is the same story; only a new one takes the file's details.
            var storiesHere = new HashSet<string>();
            if (mode == Mode.AsNew)
                foreach (var row in tables.GetValueOrDefault("stories") ?? new())
                    if (row.GetValueOrDefault("id") is string old)
                    {
                        string? here = db.QuerySingleOrDefault<string>("SELECT id FROM stories WHERE title = @title LIMIT 1",
                            new { title = row.GetValueOrDefault("title") }, tx);
                        ids[old] = here ?? Guid.NewGuid().ToString();
                        if (here != null) storiesHere.Add(old);
                    }

            if (mode != Mode.Duplicate)
                foreach (string t in Global.Where(t => t != "tags"))
                    foreach (var source in tables.GetValueOrDefault(t) ?? new())
                    {
                        var row = source;
                        if (mode == Mode.AsNew && t == "stories")
                        {
                            if (storiesHere.Contains(row["id"]!.ToString()!)) continue;
                            row = new(row) { ["id"] = Remap(row["id"]), ["previous_story_id"] = Remap(row.GetValueOrDefault("previous_story_id")) };
                        }
                        // Restoring brings a shared row back as it was; anything else keeps what this database has.
                        // Pictures never: their file_path is this machine's.
                        bool upsert = mode == Mode.WithIds && t != "pictures";
                        if (!Insert(db, tx, schema, t, row, upsert ? Conflict.Update : Conflict.Ignore)) skipped++;
                    }

            // ── the timeline's own rows ──────────────────────────────────────────
            foreach (string t in Owned)
                foreach (var source in tables.GetValueOrDefault(t) ?? new())
                {
                    var row = new Dictionary<string, object?>(source);
                    if (t == "timelines")
                    {
                        if (mode == Mode.WithIds) { Insert(db, tx, schema, t, row); continue; }
                        row.Remove("id");
                        if (mode == Mode.Duplicate) { row["title"] = newTitle; row.Remove("created_at"); row.Remove("updated_at"); }
                        else row["title"] = FreeTitle(db, tx, row.GetValueOrDefault("title") as string ?? "Imported timeline");
                        Insert(db, tx, schema, t, row);
                        tl = db.QuerySingle<int>("SELECT last_insert_rowid()", transaction: tx);
                        continue;
                    }

                    // Autoincrement ids are the database's own, and nothing points at them.
                    if (row.GetValueOrDefault("id") is long or int) row.Remove("id");
                    if (mode != Mode.WithIds)
                    {
                        if (row.ContainsKey("timeline_id")) row["timeline_id"] = tl;
                        foreach (string k in row.Keys.ToList()) row[k] = Remap(row[k]);
                    }
                    if (t == "item_tags")
                    {
                        long old = Convert.ToInt64(row["tag_id"]);
                        if (tagIds.TryGetValue(old, out long now)) row["tag_id"] = now;
                        else if (mode == Mode.AsNew) { skipped++; continue; }   // a tag the file never carried
                    }
                    if (t == "timeline_filter_rules" && row.GetValueOrDefault("dimension") as string == "tag"
                        && row.GetValueOrDefault("params_json") is string json && JsonNode.Parse(json) is JsonObject rule
                        && rule["tagId"]?.GetValueKind() == System.Text.Json.JsonValueKind.Number
                        && tagIds.TryGetValue(rule["tagId"]!.GetValue<long>(), out long tagNow))
                    {
                        rule["tagId"] = tagNow;
                        row["params_json"] = rule.ToJsonString();
                    }
                    // A link row already here after the clear is an orphan the scopes cannot reach — story_locations
                    // outlives a deleted place by design (migration 27) — and the archive's row takes its place.
                    var conflict = mode == Mode.WithIds && !schema[t].Columns.Contains("id") ? Conflict.Replace : Conflict.Fail;
                    if (!Insert(db, tx, schema, t, row, conflict)) skipped++;
                }

            if (skipped > 0)
                Logger.Warn("TimelineCopy", $"{skipped} row(s) pointed at something that is in neither the file nor this database, and were left out.");
            return tl;

            object? Remap(object? value) => value is string s
                ? ids.TryGetValue(s, out var whole) ? whole : AnyGuid.Replace(s, m => ids.GetValueOrDefault(m.Value, m.Value))
                : value;
        }

        /// <summary>
        /// Empties the timeline so the archive can be written back with its ids. Links from other
        /// timelines to its shared characters (BL-75) would go with them — the cascade from
        /// characters — so they are taken out first and written back with the rest.
        /// </summary>
        private static void ClearForRestore(SqliteConnection db, SqliteTransaction tx, int tl,
            Dictionary<string, List<Dictionary<string, object?>>> tables)
        {
            var p = new { tl };
            const string chars = "SELECT id FROM characters WHERE timeline_id = @tl";
            const string items = "SELECT id FROM items WHERE timeline_id = @tl";
            var elsewhere = new[]
            {
                ("item_character_appearances", $"character_id IN ({chars}) AND item_id NOT IN ({items})"),
                ("item_characters", $"character_id IN ({chars}) AND item_id NOT IN ({items})"),
                ("character_relationships", $"timeline_id <> @tl AND (character_1_id IN ({chars}) OR character_2_id IN ({chars}))"),
            };
            foreach (var (t, where) in elsewhere)
            {
                tables[t] = tables[t].Concat(Rows(db, tx, $"SELECT * FROM {t} WHERE {where}", p)).ToList();
                db.Execute($"DELETE FROM {t} WHERE {where}", p, tx);
            }
            // Children first, by the same scopes Read used: half these tables have no foreign key to cascade from.
            var scopes = Scopes();
            foreach (string t in Owned.Reverse())
                db.Execute($"DELETE FROM {t} WHERE {scopes[t]}", p, tx);
        }

        /// <summary>The title, or "title (2)", "(3)"… — the first one no timeline here has.</summary>
        private static string FreeTitle(SqliteConnection db, SqliteTransaction tx, string title)
        {
            string free = title;
            for (int n = 2; db.QuerySingle<int>("SELECT COUNT(*) FROM timelines WHERE title = @free", new { free }, tx) > 0; n++)
                free = $"{title} ({n})";
            return free;
        }

        private enum Conflict { Fail, Ignore, Update, Replace }

        /// <summary>One row, with only the columns this schema has. False when it was left out.</summary>
        private static bool Insert(SqliteConnection db, SqliteTransaction tx, Schema schema, string table,
            Dictionary<string, object?> source, Conflict conflict = Conflict.Fail)
        {
            var (columns, keys) = schema[table];
            var row = source.Where(kv => columns.Contains(kv.Key)).ToDictionary(kv => kv.Key, kv => kv.Value);
            foreach (var fk in keys)
            {
                if (row.GetValueOrDefault(fk.From) is not { } value) continue;
                // ponytail: one lookup per reference per row; a set per parent table if a copy ever feels slow.
                bool there = db.QuerySingle<int>($"SELECT COUNT(*) FROM {fk.Table} WHERE {fk.To} = @value", new { value }, tx) > 0;
                if (there) continue;
                if (fk.OnDelete == "CASCADE") return false;
                row[fk.From] = null;
            }
            if (row.Count == 0) return false;

            var names = row.Keys.ToList();
            var dp = new DynamicParameters();
            for (int i = 0; i < names.Count; i++) dp.Add($"p{i}", row[names[i]]);
            string or = conflict switch { Conflict.Ignore => "OR IGNORE ", Conflict.Replace => "OR REPLACE ", _ => "" };
            string sql = $"INSERT {or}INTO {table} ({string.Join(", ", names)}) "
                       + $"VALUES ({string.Join(", ", names.Select((_, i) => $"@p{i}"))})";
            if (conflict == Conflict.Update)
            {
                var set = names.Where(n => n != "id").Select(n => $"{n} = excluded.{n}").ToList();
                sql += set.Count == 0 ? " ON CONFLICT(id) DO NOTHING" : $" ON CONFLICT(id) DO UPDATE SET {string.Join(", ", set)}";
            }
            db.Execute(sql, dp, tx);
            return true;
        }

        private sealed record ForeignKey(string From, string Table, string To, string OnDelete);

        /// <summary>Each table's columns and foreign keys, asked of the database once per copy.</summary>
        private sealed class Schema(SqliteConnection db, SqliteTransaction tx)
        {
            private readonly Dictionary<string, (HashSet<string>, List<ForeignKey>)> _tables = new();

            public (HashSet<string> Columns, List<ForeignKey> Keys) this[string table] =>
                _tables.TryGetValue(table, out var known) ? known : _tables[table] = (
                    db.Query<string>("SELECT name FROM pragma_table_info(@table)", new { table }, tx).ToHashSet(),
                    db.Query<(string From, string Table, string? To, string OnDelete)>(
                        @"SELECT ""from"", ""table"", ""to"", on_delete FROM pragma_foreign_key_list(@table)", new { table }, tx)
                      .Select(k => new ForeignKey(k.From, k.Table, k.To ?? "id", k.OnDelete)).ToList());
        }

        private static List<Dictionary<string, object?>> Rows(SqliteConnection db, SqliteTransaction? tx, string sql, object p) =>
            db.Query(sql, p, tx).Cast<IDictionary<string, object>>()
              .Select(r => r.ToDictionary(kv => kv.Key, kv => (object?)kv.Value)).ToList();
    }
}
