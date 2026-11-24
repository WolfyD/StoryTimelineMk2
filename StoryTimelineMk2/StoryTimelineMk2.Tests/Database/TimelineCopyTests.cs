using System.IO.Compression;
using System.Text.Json;
using System.Text.RegularExpressions;
using Dapper;
using Microsoft.Data.Sqlite;
using StoryTimelineMk2.Bridge;
using StoryTimelineMk2.Database;

namespace StoryTimelineMk2.Tests.Database;

/// <summary>
/// I-1, I-2, I-3 (audit 2026-11-23): a Duplicate and a .stlm both copy everything a timeline owns.
/// The fixture fills every table a timeline owns, and the tests compare all of those tables column
/// by column. A copy may differ only in its ids.
/// </summary>
[Collection("Database")]
public class TimelineCopyTests
{
    // ── the fixture ───────────────────────────────────────────────────────────

    /// <summary>What a timeline owns and how to find its rows. Written out here, not taken from the
    /// code under test, so a table the copy forgets is a table this list still checks.</summary>
    private static readonly (string Table, string Where)[] Scope =
    {
        ("timelines", "id = @tl"),
        ("settings", "timeline_id = @tl"),
        ("items", "timeline_id = @tl"),
        ("characters", "timeline_id = @tl"),
        ("maps", "timeline_id = @tl"),
        ("locations", "map_id IN (SELECT id FROM maps WHERE timeline_id = @tl)"),
        ("notes", "timeline_id = @tl"),
        ("character_relationships", "timeline_id = @tl"),
        ("timeline_hidden_ranges", "timeline_id = @tl"),
        ("timeline_filter_rules", "timeline_id = @tl"),
        ("timeline_calendars", "timeline_id = @tl"),
        ("misc_settings", "timeline_id = @tl"),
        ("session_days", "timeline_id = @tl"),
        ("session_exports", "timeline_id = @tl"),
        ("item_tags", "item_id IN (SELECT id FROM items WHERE timeline_id = @tl)"),
        ("item_story_refs", "item_id IN (SELECT id FROM items WHERE timeline_id = @tl)"),
        ("item_pictures", "item_id IN (SELECT id FROM items WHERE timeline_id = @tl)"),
        ("item_character_appearances", "item_id IN (SELECT id FROM items WHERE timeline_id = @tl)"),
        ("item_characters", "item_id IN (SELECT id FROM items WHERE timeline_id = @tl)"),
        ("item_chapters", "item_id IN (SELECT id FROM items WHERE timeline_id = @tl)"),
        ("character_link_dismissals", "item_id IN (SELECT id FROM items WHERE timeline_id = @tl)"),
        ("story_characters", "character_id IN (SELECT id FROM characters WHERE timeline_id = @tl)"),
        ("story_locations", "location_id IN (SELECT l.id FROM locations l JOIN maps m ON m.id = l.map_id WHERE m.timeline_id = @tl)"),
    };

    private sealed record Source(int Tl, string Alice, string Bob, string Event, string Birth, string Map,
                                 string Place, string Story, long Tag, string[] Pictures);

    /// <summary>A timeline with at least one row in every table it owns, using the columns that have been lost before.</summary>
    private static Source Populate(DbTestContext ctx)
    {
        string G() => Guid.NewGuid().ToString();
        string alice = G(), bob = G(), ev = G(), birth = G(), map = G(), city = G(), place = G(),
               story = G(), book = G(), chapter = G();
        string[] pics = { G(), G(), G() };

        string media = AppConfig.Instance.GetMediaFolder();
        Directory.CreateDirectory(media);
        for (int i = 0; i < pics.Length; i++)
            File.WriteAllBytes(Path.Combine(media, pics[i] + ".png"), new byte[] { 1, 2, (byte)i });

        using var db = ctx.OpenConnection();
        db.Execute(@"INSERT INTO timelines (title, author, description, start_year, color, calendar_id, layout_settings_locked)
                     VALUES ('Source', 'Auth', 'desc', 1200, '#123456', (SELECT id FROM calendars LIMIT 1), 1)");
        int tl = db.QuerySingle<int>("SELECT last_insert_rowid()");
        var p = new { tl, alice, bob, ev, birth, map, city, place, story, book, chapter, p0 = pics[0], p1 = pics[1], p2 = pics[2] };

        db.Execute(@"
            INSERT INTO settings (timeline_id, pixels_per_subtick, font) VALUES (@tl, 33, 'Serif');
            -- Three pictures that all came from files called photo.png: the archive must not collide on the name.
            INSERT INTO pictures (id, file_path, file_name, title) VALUES (@p0, @p0 || '.png', 'photo.png', 'face');
            INSERT INTO pictures (id, file_path, file_name, title) VALUES (@p1, @p1 || '.png', 'photo.png', 'world');
            INSERT INTO pictures (id, file_path, file_name, title) VALUES (@p2, @p2 || '.png', 'photo.png', 'scene');
            INSERT INTO stories (id, title, color) VALUES (@story, 'Saga', '#00f');
            INSERT INTO books (id, title) VALUES (@book, 'Volume One');
            INSERT INTO chapters (id, book_id, number, title) VALUES (@chapter, @book, 1, 'Opening');
            INSERT INTO tags (name) VALUES ('epic');

            INSERT INTO maps (id, timeline_id, name, picture_id, scale_unit) VALUES (@map, @tl, 'World', @p1, 'km');
            INSERT INTO maps (id, timeline_id, name) VALUES (@city, @tl, 'City');
            INSERT INTO locations (id, map_id, child_map_id, name, x, y, marker_style) VALUES (@place, @map, @city, 'Harbour', 0.5, 0.25, 'pin');

            INSERT INTO items (id, title, description, content, type_id, year, end_year, absolute_start, absolute_end,
                               timeline_id, item_index, show_in_notes, importance, min_lod_level, story_id,
                               location_id, open_start, open_end, open_fade)
            VALUES (@ev, 'Battle', '', 'Fought after ' || @birth, 1, 1220, 1221, 1220.0, 1221.0,
                    @tl, 0, 1, 7, 3, @story, @place, 1, 1, 1);
            INSERT INTO items (id, title, description, type_id, year, end_year, absolute_start, absolute_end,
                               timeline_id, item_index, show_in_notes, importance, min_lod_level)
            VALUES (@birth, 'Alice is born', '', 7, 1200, 1200, 1200.0, 1200.0, @tl, 1, 0, 5, 3);

            INSERT INTO characters (id, name, first_name, last_name, faction, state, gender, show_on_timeline,
                                    use_highlight_color, portrait_picture_id, birth_item_id, color, timeline_id)
            VALUES (@alice, 'Alice Arden', 'Alice', 'Arden', 'Crown', 'alive', 'f', 1, 1, @p0, @birth, '#f00', @tl);
            INSERT INTO characters (id, name, timeline_id) VALUES (@bob, 'Bob', @tl);

            INSERT INTO notes (id, note_contents, timeline_id, connected_item_id, nearest_year) VALUES (lower(hex(randomblob(16))), 'on the battle', @tl, @ev, 1220);
            INSERT INTO notes (id, note_contents, timeline_id, nearest_year) VALUES (lower(hex(randomblob(16))), 'general', @tl, 1200);
            INSERT INTO character_relationships (character_1_id, character_2_id, relationship_type, notes, timeline_id)
            VALUES (@alice, @bob, 'sibling', 'twins', @tl);
            INSERT INTO timeline_hidden_ranges (timeline_id, start_year, end_year, label) VALUES (@tl, 10, 20, 'gap');
            INSERT INTO timeline_filter_rules (id, timeline_id, dimension, params_json, label, state, sort_order)
            VALUES ('fr_char', @tl, 'character', '{""characterId"":""' || @alice || '""}', 'Alice', 'positive', 0),
                   ('fr_tag', @tl, 'tag', '{""tagId"":' || (SELECT id FROM tags WHERE name = 'epic') || '}', 'epic', 'neutral', 1),
                   ('fr_story', @tl, 'story', '{""storyId"":""' || @story || '""}', 'Saga', 'negative', 2);
            INSERT INTO timeline_calendars (id, calendar_id, timeline_id, year_0_at_default)
            VALUES (lower(hex(randomblob(16))), (SELECT id FROM calendars LIMIT 1), @tl, 0);
            INSERT INTO misc_settings (key, timeline_id, value) VALUES ('relations_positions', @tl, '{""' || @alice || '"":{""x"":1,""y"":2}}');
            INSERT INTO misc_settings (key, timeline_id, value) VALUES ('year_offset', @tl, '570');
            INSERT INTO session_days (timeline_id, day, started_at, baseline, changes, added, changed, removed)
            VALUES (@tl, '2026-11-24', '2026-11-24T10:00:00', '[{""Id"":""' || @ev || '""}]', '[]', 1, 0, 0);
            INSERT INTO session_exports (timeline_id, exported_at, through_day) VALUES (@tl, '2026-11-24T11:00:00', '2026-11-23');

            INSERT INTO item_tags (item_id, tag_id) VALUES (@ev, (SELECT id FROM tags WHERE name = 'epic'));
            INSERT INTO item_story_refs (item_id, story_id) VALUES (@ev, @story);
            INSERT INTO item_pictures (item_id, picture_id) VALUES (@ev, @p2);
            INSERT INTO item_pictures (item_id, picture_id) VALUES (@birth, @p0);
            INSERT INTO item_character_appearances (item_id, character_id, role, auto_detected, mentioned_only) VALUES (@ev, @alice, 'lead', 1, 1);
            INSERT INTO item_characters (item_id, character_id, relationship_type, timeline_id) VALUES (@ev, @alice, 'present', @tl);
            INSERT INTO item_chapters (item_id, chapter_id) VALUES (@ev, @chapter);
            INSERT INTO character_link_dismissals (item_id, character_id) VALUES (@ev, @bob);
            INSERT INTO story_characters (story_id, character_id, pov) VALUES (@story, @alice, 1);
            INSERT INTO story_locations (story_id, location_id) VALUES (@story, @place);", p);

        long tag = db.QuerySingle<long>("SELECT id FROM tags WHERE name = 'epic'");
        return new Source(tl, alice, bob, ev, birth, map, place, story, tag, pics);
    }

    // ── reading a timeline back ───────────────────────────────────────────────

    private static Dictionary<string, List<Dictionary<string, object?>>> Raw(SqliteConnection db, int tl) =>
        Scope.ToDictionary(s => s.Table, s => db.Query($"SELECT * FROM {s.Table} WHERE {s.Where}", new { tl })
            .Cast<IDictionary<string, object>>()
            .Select(r => r.ToDictionary(kv => kv.Key, kv => (object?)kv.Value)).ToList());

    private static readonly Regex AnyGuid = new(@"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|fr_\w+|[0-9a-f]{32}",
        RegexOptions.IgnoreCase);

    /// <summary>
    /// Every row as text, with what two copies may differ in taken out: autoincrement ids, the
    /// timeline id, every GUID, tag ids (which an import maps by name), and the copy's title and
    /// timestamps. Sorted, so the order rows come back in does not matter.
    /// </summary>
    private static Dictionary<string, List<string>> Contents(SqliteConnection db, int tl)
    {
        var tags = db.Query<(long, string)>("SELECT id, name FROM tags").ToDictionary(t => t.Item1, t => t.Item2);
        return Raw(db, tl).ToDictionary(kv => kv.Key, kv => kv.Value.Select(row =>
        {
            var r = new SortedDictionary<string, object?>(row);
            if (r.GetValueOrDefault("id") is long) r.Remove("id");
            if (r.ContainsKey("timeline_id")) r["timeline_id"] = "<tl>";
            if (kv.Key == "timelines") { r.Remove("title"); r.Remove("created_at"); r.Remove("updated_at"); }
            if (kv.Key == "item_tags") r["tag_id"] = tags[(long)r["tag_id"]!];
            foreach (var k in r.Keys.ToList())
                if (r[k] is string s)
                    r[k] = Regex.Replace(AnyGuid.Replace(s, "<id>"), @"""tagId"":(\d+)", m => $"\"tag\":\"{tags[long.Parse(m.Groups[1].Value)]}\"");
            return JsonSerializer.Serialize(r);
        }).Order().ToList());
    }

    private static void AssertSameContents(Dictionary<string, List<string>> expected, Dictionary<string, List<string>> actual)
    {
        foreach (var (table, rows) in expected)
            Assert.True(rows.SequenceEqual(actual[table]),
                $"{table}:\n  expected {string.Join("\n           ", rows)}\n  actual   {string.Join("\n           ", actual[table])}");
    }

    private static void AssertNoBrokenReferences(SqliteConnection db) =>
        Assert.Empty(db.Query("PRAGMA foreign_key_check"));

    // ── the table lists ───────────────────────────────────────────────────────

    /// <summary>A new table has to be put on one of the three lists before this passes — the way
    /// maps, notes and misc settings were left out of the copy was nobody deciding.</summary>
    [Fact]
    public void EveryTableInTheSchema_IsOwnedSharedOrDeliberatelyLeftOut()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();
        var schema = db.Query<string>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").Order();

        Assert.Equal(schema, TimelineCopy.Owned.Concat(TimelineCopy.Global).Concat(TimelineCopy.NotCopied).Order());
        Assert.Equal(Scope.Select(s => s.Table).Order(), TimelineCopy.Owned.Order());
    }

    // ── Duplicate ─────────────────────────────────────────────────────────────

    [Fact]
    public void Duplicate_CopiesEveryRowOfEveryTableTheTimelineOwns()
    {
        using var ctx = new DbTestContext();
        var src = Populate(ctx);

        int copy = new TimelineRepo().DuplicateTimeline(src.Tl, "Copy");

        using var db = ctx.OpenConnection();
        var before = Contents(db, src.Tl);
        foreach (var (table, rows) in before) Assert.True(rows.Count > 0, $"the fixture leaves {table} empty");
        AssertSameContents(before, Contents(db, copy));
        Assert.Equal("Copy", db.QuerySingle<string>("SELECT title FROM timelines WHERE id = @copy", new { copy }));
        AssertNoBrokenReferences(db);
    }

    [Fact]
    public void Duplicate_PointsEveryReferenceAtTheCopy_NotAtTheOriginal()
    {
        using var ctx = new DbTestContext();
        var src = Populate(ctx);

        int copy = new TimelineRepo().DuplicateTimeline(src.Tl, "Copy");

        using var db = ctx.OpenConnection();
        var own = Raw(db, src.Tl).Values.SelectMany(rows => rows)
            .Select(r => r.GetValueOrDefault("id")).OfType<string>().ToHashSet();
        foreach (var (table, rows) in Raw(db, copy))
            foreach (var row in rows)
                foreach (var (column, value) in row)
                    if (value is string s)
                        Assert.False(own.Any(s.Contains), $"{table}.{column} still names the original: {s}");

        var alice = db.QuerySingle<(string Birth, string Portrait)>(
            "SELECT birth_item_id, portrait_picture_id FROM characters WHERE timeline_id = @copy AND name = 'Alice Arden'", new { copy });
        Assert.Equal("Alice is born", db.QuerySingle<string>(
            "SELECT title FROM items WHERE id = @Birth AND timeline_id = @copy", new { alice.Birth, copy }));
        Assert.Equal(src.Pictures[0], alice.Portrait);   // the library is shared: the picture is the same one
    }

    [Fact]
    public void Duplicate_LeavesASharedCharacterAsTheOnePerson()
    {
        using var ctx = new DbTestContext();
        var src = Populate(ctx);
        using (var db = ctx.OpenConnection())
            db.Execute(@"
                INSERT INTO items (id, title, description, type_id, year, end_year, absolute_start, absolute_end,
                                   timeline_id, item_index, show_in_notes, importance, min_lod_level)
                VALUES ('bob-dies', 'Bob dies', '', 7, 1300, 1300, 1300.0, 1300.0, @Tl, 2, 0, 5, 3);
                UPDATE characters SET shared = 1, death_item_id = 'bob-dies' WHERE id = @Bob;", new { src.Tl, src.Bob });

        int copy = new TimelineRepo().DuplicateTimeline(src.Tl, "Copy");

        using var q = ctx.OpenConnection();
        // Bob is in every cast already; a second Bob would be in every cast twice.
        Assert.Equal(1, q.QuerySingle<int>("SELECT COUNT(*) FROM characters WHERE name = 'Bob'"));
        Assert.Equal(0, q.QuerySingle<int>("SELECT COUNT(*) FROM items WHERE timeline_id = @copy AND title = 'Bob dies'", new { copy }));
        // The copy's links to him still name him.
        Assert.Equal(src.Bob, q.QuerySingle<string>(@"
            SELECT character_2_id FROM character_relationships WHERE timeline_id = @copy", new { copy }));
        Assert.Equal(src.Bob, q.QuerySingle<string>(@"
            SELECT character_id FROM character_link_dismissals
             WHERE item_id IN (SELECT id FROM items WHERE timeline_id = @copy)", new { copy }));
        AssertNoBrokenReferences(q);
    }

    [Fact]
    public void Duplicate_ANewPortraitInTheCopy_LeavesTheOriginalItsOwn()
    {
        using var ctx = new DbTestContext();
        var src = Populate(ctx);
        int copy = new TimelineRepo().DuplicateTimeline(src.Tl, "Copy");
        string copyAlice;
        using (var db = ctx.OpenConnection())
            copyAlice = db.QuerySingle<string>("SELECT id FROM characters WHERE timeline_id = @copy AND name = 'Alice Arden'", new { copy });
        string newFace = Path.Combine(ctx.TempDir, "new face.png");
        File.WriteAllBytes(newFace, new byte[] { 9 });

        DataActions.ImportPortrait(copyAlice, newFace);
        new CharacterRepo().DeleteCharacter(copyAlice);

        using var q = ctx.OpenConnection();
        Assert.Equal(src.Pictures[0], q.QuerySingle<string>("SELECT portrait_picture_id FROM characters WHERE id = @Alice", new { src.Alice }));
        Assert.Equal(1, q.QuerySingle<int>("SELECT COUNT(*) FROM pictures WHERE id = @P", new { P = src.Pictures[0] }));
        Assert.True(File.Exists(Path.Combine(AppConfig.Instance.GetMediaFolder(), src.Pictures[0] + ".png")));
        // The birth item of the original still shows her face.
        Assert.Equal(1, q.QuerySingle<int>("SELECT COUNT(*) FROM item_pictures WHERE item_id = @Birth AND picture_id = @P",
            new { src.Birth, P = src.Pictures[0] }));
    }

    // ── .stlm ─────────────────────────────────────────────────────────────────

    [Fact]
    public void Stlm_AsNewIntoAnotherDataRoot_CarriesEveryTableAndEveryPicture()
    {
        string zip = Path.Combine(Path.GetTempPath(), $"st-copy-{Guid.NewGuid():N}.stlm");
        try
        {
            Dictionary<string, List<string>> before;
            Source src;
            using (var a = new DbTestContext())
            {
                src = Populate(a);
                TimelineExporter.ExportToZip(src.Tl, zip, includeIds: false, includeMedia: true);
                using var db = a.OpenConnection();
                before = Contents(db, src.Tl);
            }

            using var b = new DbTestContext();
            TimelineExporter.ImportFromZip(zip);

            using var q = b.OpenConnection();
            int tl = q.QuerySingle<int>("SELECT id FROM timelines WHERE title = 'Source'");
            AssertSameContents(before, Contents(q, tl));
            AssertNoBrokenReferences(q);

            string media = AppConfig.Instance.GetMediaFolder();
            for (int i = 0; i < src.Pictures.Length; i++)
            {
                string path = q.QuerySingle<string>("SELECT file_path FROM pictures WHERE id = @Id", new { Id = src.Pictures[i] });
                Assert.Equal(src.Pictures[i] + ".png", path);   // a bare name, resolved against the media folder
                Assert.Equal(new byte[] { 1, 2, (byte)i }, File.ReadAllBytes(Path.Combine(media, path)));
            }
        }
        finally { File.Delete(zip); }
    }

    [Fact]
    public void Stlm_WithIds_RestoresWhatChangedSinceTheExport()
    {
        using var ctx = new DbTestContext();
        var src = Populate(ctx);
        string zip = Path.Combine(ctx.TempDir, "restore.stlm");
        TimelineExporter.ExportToZip(src.Tl, zip, includeIds: true, includeMedia: false);
        using (var db = ctx.OpenConnection())
        {
            var before = Contents(db, src.Tl);
            db.Execute(@"
                DELETE FROM maps WHERE timeline_id = @Tl;
                DELETE FROM notes WHERE timeline_id = @Tl;
                DELETE FROM misc_settings WHERE timeline_id = @Tl;
                DELETE FROM session_days WHERE timeline_id = @Tl;
                UPDATE characters SET faction = 'Rebels' WHERE id = @Alice;", new { src.Tl, src.Alice });

            TimelineExporter.ImportFromZip(zip);

            AssertSameContents(before, Contents(db, src.Tl));
            Assert.Equal(src.Alice, db.QuerySingle<string>("SELECT id FROM characters WHERE faction = 'Crown'"));
            AssertNoBrokenReferences(db);
        }
    }

    [Fact]
    public void Stlm_WithIds_KeepsASharedCharactersPlaceInOtherTimelines()
    {
        using var ctx = new DbTestContext();
        var src = Populate(ctx);
        string other = Guid.NewGuid().ToString();
        using (var db = ctx.OpenConnection())
            db.Execute(@"
                UPDATE characters SET shared = 1 WHERE id = @Alice;
                INSERT INTO timelines (title, author, description, start_year) VALUES ('Other', '', '', 0);
                INSERT INTO items (id, title, description, type_id, year, end_year, absolute_start, absolute_end,
                                   timeline_id, item_index, show_in_notes, importance, min_lod_level)
                VALUES (@other, 'Elsewhere', '', 1, 5, 5, 5.0, 5.0, last_insert_rowid(), 0, 1, 5, 3);
                INSERT INTO item_character_appearances (item_id, character_id, role) VALUES (@other, @Alice, 'guest');",
                new { src.Alice, other });
        string zip = Path.Combine(ctx.TempDir, "shared.stlm");
        TimelineExporter.ExportToZip(src.Tl, zip, includeIds: true, includeMedia: false);

        TimelineExporter.ImportFromZip(zip);

        using var q = ctx.OpenConnection();
        Assert.Equal("guest", q.QuerySingleOrDefault<string>(
            "SELECT role FROM item_character_appearances WHERE item_id = @other AND character_id = @Alice", new { other, src.Alice }));
    }

    [Fact]
    public void Stlm_AColumnThisVersionDoesNotHave_IsLeftBehind()
    {
        using var ctx = new DbTestContext();
        var src = Populate(ctx);
        string zip = Path.Combine(ctx.TempDir, "newer.stlm");
        TimelineExporter.ExportToZip(src.Tl, zip, includeIds: false, includeMedia: false);
        // What a newer version would write: a column and a table this one has never heard of.
        RewriteTimelineJson(zip, json =>
        {
            var root = System.Text.Json.Nodes.JsonNode.Parse(json)!.AsObject();
            foreach (var item in root["items"]!.AsArray()) item!["future_column"] = 42;
            root["future_table"] = new System.Text.Json.Nodes.JsonArray(new System.Text.Json.Nodes.JsonObject { ["x"] = 1 });
            return root.ToJsonString();
        });
        using (var db = ctx.OpenConnection()) db.Execute("UPDATE timelines SET title = 'Old' WHERE id = @Tl", new { src.Tl });

        TimelineExporter.ImportFromZip(zip);

        using var q = ctx.OpenConnection();
        int tl = q.QuerySingle<int>("SELECT id FROM timelines WHERE title = 'Source'");
        Assert.Equal(2, q.QuerySingle<int>("SELECT COUNT(*) FROM items WHERE timeline_id = @tl", new { tl }));
    }

    // ── archives from 1.2.0 and before (format 1.0) ───────────────────────────

    /// <summary>What ExportToZip wrote up to 1.2.0: camelCase keys, a subset of the tables, and media
    /// named after the original file — so two photo.png made two entries with the same name.</summary>
    private static string LegacyArchive(DbTestContext ctx, Source src, bool includeIds)
    {
        string zip = Path.Combine(ctx.TempDir, $"legacy-{includeIds}.stlm");
        using var db = ctx.OpenConnection();
        var raw = Raw(db, src.Tl);
        List<Dictionary<string, object?>> Rows(string sql) => db.Query(sql, new { src.Tl })
            .Cast<IDictionary<string, object>>().Select(r => r.ToDictionary(kv => kv.Key, kv => (object?)kv.Value)).ToList();
        var pictures = Rows("SELECT * FROM pictures");
        foreach (var pic in pictures) pic["file_path"] = @"C:\Users\someone\Pictures\" + pic["file_name"];   // 1.0 era absolute paths
        var data = new Dictionary<string, object?>
        {
            ["timeline"] = raw["timelines"][0], ["items"] = raw["items"], ["characters"] = raw["characters"],
            ["tags"] = Rows("SELECT * FROM tags"), ["stories"] = Rows("SELECT * FROM stories"),
            ["storyCharacters"] = raw["story_characters"], ["itemTags"] = raw["item_tags"],
            ["itemStoryRefs"] = raw["item_story_refs"], ["itemCharacterAppearances"] = raw["item_character_appearances"],
            ["itemCharacters"] = raw["item_characters"], ["itemPictures"] = raw["item_pictures"],
            ["characterRelationships"] = raw["character_relationships"], ["pictures"] = pictures,
            ["settings"] = raw["settings"][0],
            ["calendar"] = Rows("SELECT * FROM calendars WHERE id = (SELECT calendar_id FROM timelines WHERE id = @Tl)")[0],
            ["lodProfile"] = null, ["hiddenRanges"] = raw["timeline_hidden_ranges"], ["filterRules"] = raw["timeline_filter_rules"],
        };
        using var z = ZipFile.Open(zip, ZipArchiveMode.Create);
        using (var w = new StreamWriter(z.CreateEntry("timeline.json").Open())) w.Write(JsonSerializer.Serialize(data));
        using (var w = new StreamWriter(z.CreateEntry("manifest.json").Open()))
            w.Write(JsonSerializer.Serialize(new { formatVersion = "1.0", includeIds, hasMedia = true, timelineTitle = "Source",
                                                   itemCount = 2, mediaCount = 3, timelineId = src.Tl }));
        foreach (var _ in src.Pictures)
            using (var s = z.CreateEntry("Media/photo.png").Open()) s.Write(new byte[] { 7 });
        return zip;
    }

    [Fact]
    public void Stlm_A1_0ArchiveAsNew_StillImports_AndItsCharactersKeepTheirBirths()
    {
        using var ctx = new DbTestContext();
        var src = Populate(ctx);
        string zip = LegacyArchive(ctx, src, includeIds: false);

        TimelineExporter.ImportFromZip(zip);

        using var q = ctx.OpenConnection();
        int tl = q.QuerySingle<int>("SELECT MAX(id) FROM timelines");
        Assert.NotEqual(src.Tl, tl);
        Assert.Equal("Alice is born", q.QuerySingle<string>(@"
            SELECT i.title FROM characters c JOIN items i ON i.id = c.birth_item_id
             WHERE c.timeline_id = @tl AND c.name = 'Alice Arden' AND i.timeline_id = @tl", new { tl }));
        AssertNoBrokenReferences(q);
    }

    [Fact]
    public void Stlm_A1_0ArchiveWithIds_KeepsTheTablesItNeverCarried()
    {
        using var ctx = new DbTestContext();
        var src = Populate(ctx);
        string zip = LegacyArchive(ctx, src, includeIds: true);

        TimelineExporter.ImportFromZip(zip);

        using var q = ctx.OpenConnection();
        var p = new { src.Tl };
        Assert.Equal(2, q.QuerySingle<int>("SELECT COUNT(*) FROM maps WHERE timeline_id = @Tl", p));
        Assert.Equal(1, q.QuerySingle<int>("SELECT COUNT(*) FROM locations WHERE map_id = @Map", new { src.Map }));
        Assert.Equal(2, q.QuerySingle<int>("SELECT COUNT(*) FROM notes WHERE timeline_id = @Tl", p));
        Assert.Equal(2, q.QuerySingle<int>("SELECT COUNT(*) FROM misc_settings WHERE timeline_id = @Tl", p));
        Assert.Equal(1, q.QuerySingle<int>("SELECT COUNT(*) FROM session_days WHERE timeline_id = @Tl", p));
        Assert.Equal(1, q.QuerySingle<int>("SELECT COUNT(*) FROM item_chapters WHERE item_id = @Event", new { src.Event }));
        Assert.Equal(1, q.QuerySingle<int>("SELECT COUNT(*) FROM story_locations WHERE location_id = @Place", new { src.Place }));
        AssertNoBrokenReferences(q);
    }

    // ── the character-filtered export (BL-15 phase 3) ─────────────────────────

    [Fact]
    public void Stlm_ForOneCharacter_LeavesOutOtherItemsNotesAndTheSessionHistory()
    {
        using var ctx = new DbTestContext();
        var src = Populate(ctx);
        using (var db = ctx.OpenConnection())
            db.Execute(@"
                INSERT INTO items (id, title, description, type_id, year, end_year, absolute_start, absolute_end,
                                   timeline_id, item_index, show_in_notes, importance, min_lod_level)
                VALUES ('stranger', 'Stranger', '', 1, 5, 5, 5.0, 5.0, @Tl, 3, 1, 5, 3);
                INSERT INTO notes (id, note_contents, timeline_id, connected_item_id) VALUES ('n-stranger', 'theirs', @Tl, 'stranger');",
                new { src.Tl });
        string zip = Path.Combine(ctx.TempDir, "alice.stlm");

        TimelineExporter.ExportToZip(src.Tl, zip, includeIds: false, includeMedia: false, characterId: src.Alice);

        using var z = ZipFile.OpenRead(zip);
        using var doc = JsonDocument.Parse(new StreamReader(z.GetEntry("timeline.json")!.Open()).ReadToEnd());
        var root = doc.RootElement;
        string[] Titles(string table, string column) => root.GetProperty(table).EnumerateArray()
            .Select(r => r.GetProperty(column).GetString()!).Order().ToArray();
        Assert.Equal(new[] { "Alice is born", "Battle" }, Titles("items", "title"));
        Assert.Equal(new[] { "general", "on the battle" }, Titles("notes", "note_contents"));
        Assert.Equal(0, root.GetProperty("session_days").GetArrayLength());
        Assert.Equal(2, root.GetProperty("maps").GetArrayLength());   // the world is the same for everyone
    }

    private static void RewriteTimelineJson(string zip, Func<string, string> edit)
    {
        using var z = ZipFile.Open(zip, ZipArchiveMode.Update);
        var entry = z.GetEntry("timeline.json")!;
        string json;
        using (var r = new StreamReader(entry.Open())) json = r.ReadToEnd();
        entry.Delete();
        using var w = new StreamWriter(z.CreateEntry("timeline.json").Open());
        w.Write(edit(json));
    }
}
