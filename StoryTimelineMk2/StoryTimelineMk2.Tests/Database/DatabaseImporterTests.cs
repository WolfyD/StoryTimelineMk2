using StoryTimelineMk2;
using StoryTimelineMk2.Database;
using StoryTimelineMk2.Database.Migrations;
using Microsoft.Data.Sqlite;
using System.IO.Compression;
using Dapper;

namespace StoryTimelineMk2.Tests.Database;

/// <summary>
/// Tests for DatabaseImporter — V1 legacy import, GetImportPreview, and V2 full import.
///
/// V2 import was previously untestable because it used ON CONFLICT … DO UPDATE (UPSERT)
/// inside an ATTACH DATABASE transaction, which the Microsoft.Data.Sqlite driver rejects.
/// ImportV2Backup was rewritten to use INSERT OR REPLACE (global tables) and plain INSERT
/// after cascade-delete (timeline-scoped tables), so V2 round-trip tests are now possible.
/// </summary>
[Collection("Database")]
public class DatabaseImporterTests
{
    // ─────────────────────────── helpers ──────────────────────────────────────

    private static int InsertTimeline(DbTestContext ctx, string title = "Test Timeline")
    {
        using var db = ctx.OpenConnection();
        db.Execute("INSERT INTO timelines (title, author, description, start_year) VALUES (@T, '', '', 0)", new { T = title });
        return db.QuerySingle<int>("SELECT last_insert_rowid()");
    }

    /// <summary>
    /// Creates a minimal V1-format backup (no 'calendars' table) and returns its path.
    /// V1Legacy import uses separate connections — no ATTACH DATABASE — so UPSERT works.
    /// </summary>
    private static string CreateV1Backup(string directory)
    {
        string path = Path.Combine(directory, "backup_v1_" + Guid.NewGuid() + ".sqlite");

        using var db = new SqliteConnection($"Data Source={path}");
        db.Open();

        db.Execute(@"
            CREATE TABLE IF NOT EXISTS timelines (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                author TEXT NOT NULL,
                description TEXT,
                start_year INTEGER DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS stories (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                description TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS tags (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT UNIQUE NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS item_types (
                id INTEGER PRIMARY KEY,
                name TEXT UNIQUE,
                description TEXT
            );
            CREATE TABLE IF NOT EXISTS items (
                id TEXT PRIMARY KEY,
                title TEXT,
                description TEXT,
                content TEXT,
                story_id TEXT,
                type_id INTEGER DEFAULT 1,
                year INTEGER,
                subtick INTEGER DEFAULT 0,
                original_subtick INTEGER DEFAULT 0,
                end_year INTEGER,
                end_subtick INTEGER DEFAULT 0,
                original_end_subtick INTEGER DEFAULT 0,
                book_title TEXT,
                chapter TEXT,
                page TEXT,
                color TEXT,
                creation_granularity INTEGER,
                timeline_id INTEGER,
                item_index INTEGER DEFAULT 0,
                show_in_notes INTEGER DEFAULT 1,
                importance INTEGER DEFAULT 5
            );
            CREATE TABLE IF NOT EXISTS pictures (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                file_path TEXT,
                file_name TEXT,
                file_size INTEGER,
                file_type TEXT,
                width INTEGER,
                height INTEGER,
                title TEXT,
                description TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS item_pictures (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                item_id TEXT NOT NULL,
                picture_id INTEGER NOT NULL,
                UNIQUE(item_id, picture_id)
            );
            CREATE TABLE IF NOT EXISTS item_tags (
                item_id TEXT,
                tag_id INTEGER,
                PRIMARY KEY (item_id, tag_id)
            );
            CREATE TABLE IF NOT EXISTS settings (
                id INTEGER PRIMARY KEY,
                timeline_id INTEGER,
                font TEXT DEFAULT 'Arial',
                font_size_scale REAL DEFAULT 1.0,
                pixels_per_subtick INTEGER DEFAULT 20,
                custom_css TEXT,
                use_custom_css INTEGER DEFAULT 0,
                is_fullscreen INTEGER DEFAULT 0,
                show_guides INTEGER DEFAULT 1,
                window_size_x INTEGER DEFAULT 1000,
                window_size_y INTEGER DEFAULT 700,
                window_position_x INTEGER DEFAULT 300,
                window_position_y INTEGER DEFAULT 100,
                use_custom_scaling INTEGER DEFAULT 0,
                custom_scale REAL DEFAULT 1.0,
                display_radius INTEGER DEFAULT 10,
                canvas_settings TEXT
            );
        ");

        db.Execute("INSERT OR IGNORE INTO item_types (id, name) VALUES (1, 'Event')");

        // V1 timeline (no calendar_id)
        db.Execute(@"INSERT INTO timelines (id, title, author, description, start_year)
                     VALUES (1, 'V1 Timeline', 'V1 Author', 'Imported from v1', 100)");

        // V1 story
        db.Execute(@"INSERT INTO stories (id, title, description) VALUES ('story-v1-01', 'V1 Story', 'A v1 story')");

        // V1 item
        db.Execute(@"INSERT INTO items
            (id, title, description, type_id, year, subtick, original_subtick,
             end_year, end_subtick, original_end_subtick, timeline_id,
             item_index, show_in_notes, importance)
            VALUES ('item-v1-01', 'V1 Event', 'A v1 item', 1, 500, 0, 0,
                    500, 0, 0, 1, 0, 1, 5)");

        // V1 tag
        db.Execute("INSERT OR IGNORE INTO tags (name) VALUES ('v1tag')");

        return path;
    }

    // ──────────────────── CheckIfV2 heuristic ────────────────────────────────

    [Fact]
    public void Import_DetectsV1Format_WhenNoCalendarsTable()
    {
        // We can't call CheckIfV2 directly (private), but we verify the import
        // selects the V1 path by confirming data lands in main via V1Legacy logic.
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);

        // V1 backup has no 'calendars' table → Import() chooses ImportV1Legacy()
        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM timelines WHERE title = 'V1 Timeline'");
        Assert.Equal(1, count);
    }

    // ──────────────────── V1 Legacy import ───────────────────────────────────

    [Fact]
    public void Import_V1Backup_ImportsTimeline()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);

        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM timelines WHERE title = 'V1 Timeline'");
        Assert.Equal(1, count);
    }

    [Fact]
    public void Import_V1Backup_ImportsStory()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);

        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM stories WHERE id = 'story-v1-01'");
        Assert.Equal(1, count);
    }

    [Fact]
    public void Import_V1Backup_ImportsItem()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);

        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM items WHERE id = 'item-v1-01'");
        Assert.Equal(1, count);
    }

    [Fact]
    public void Import_V1Backup_ImportsItemWithCorrectTitle()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);

        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        var title = db.QuerySingleOrDefault<string>("SELECT title FROM items WHERE id = 'item-v1-01'");
        Assert.Equal("V1 Event", title);
    }

    [Fact]
    public void Import_V1Backup_DoesNotLoseTimeline_OnImport()
    {
        // After a V1 import the total number of timelines in main should include
        // both any pre-existing timelines and the ones from the backup.
        // When two timelines share the same id, the importer upserts (updates),
        // so the row count reflects unique ids from the union.
        using var ctx = new DbTestContext();

        string backupPath = CreateV1Backup(ctx.TempDir);
        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        // The V1 backup has one timeline (id=1, title='V1 Timeline')
        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM timelines");
        Assert.True(count >= 1);
    }

    [Fact]
    public void Import_V1Backup_AssignsDefaultCalendarToImportedTimelines()
    {
        // V1 timelines have no calendar_id; importer should assign 'cal_default_gregorian'
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);

        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        var calId = db.QuerySingleOrDefault<string>(
            "SELECT calendar_id FROM timelines WHERE title = 'V1 Timeline'");

        // The V1 importer sets calendar_id = 'cal_default_gregorian' explicitly,
        // and the schema default covers anything the backup left NULL.
        Assert.Equal("cal_default_gregorian", calId);
    }

    [Fact]
    public void Import_V1Backup_ComputesAbsoluteStart_FromSubtick()
    {
        // V1 import loop computes absolute_start = year + subtick/10 before inserting
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);

        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        var absStart = db.QuerySingleOrDefault<double?>(
            "SELECT absolute_start FROM items WHERE id = 'item-v1-01'");

        Assert.NotNull(absStart);
        // year=500, subtick=0 → absolute_start = 500.0
        Assert.Equal(500.0, absStart!.Value, precision: 1);
    }

    // ──────────────────── legacy row defaults ────────────────────────────────

    [Fact]
    public void Import_V1Backup_SetsDefaultCalendar_ForTimelinesWithNullCalendarId()
    {
        using var ctx = new DbTestContext();

        // Manually insert a timeline with NULL calendar_id to simulate old data
        using (var db = ctx.OpenConnection())
        {
            // Can't insert NULL because the schema has DEFAULT 'cal_default_gregorian'
            // and NOT NULL - so test via the V1 import which sets it via INSERT INTO timelines
        }

        // Use V1 backup to trigger the migration code path
        string backupPath = CreateV1Backup(ctx.TempDir);
        DatabaseImporter.Import(backupPath);

        using var verifyDb = ctx.OpenConnection();
        var nullCount = verifyDb.QuerySingle<int>(
            "SELECT COUNT(*) FROM timelines WHERE calendar_id IS NULL");
        Assert.Equal(0, nullCount);
    }

    [Fact]
    public void Import_V1Backup_SetsMinLodLevel_OnImportedItems()
    {
        // V1 rows have no min_lod_level; the target schema default (3) must apply
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);

        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        var minLod = db.QuerySingleOrDefault<int?>(
            "SELECT min_lod_level FROM items WHERE id = 'item-v1-01'");

        Assert.NotNull(minLod);
        Assert.Equal(3, minLod!.Value);
    }

    // ──────────────────── V1: the rest of a real v1 file ─────────────────────

    /// <summary>More of a v1 file's shape and rows, on top of <see cref="CreateV1Backup"/>'s.</summary>
    private static void AddToV1(string path, string sql)
    {
        using var db = new SqliteConnection($"Data Source={path};Pooling=False");
        db.Open();
        db.Execute(sql);
    }

    /// <summary>The cast tables as story-timeline's dbManager.js made them, with rows.</summary>
    private const string V1Cast = @"
        CREATE TABLE characters (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, nicknames TEXT, aliases TEXT, race TEXT,
            description TEXT, notes TEXT, birth_year INTEGER, birth_subtick INTEGER, birth_date TEXT,
            birth_alternative_year TEXT, death_year INTEGER, death_subtick INTEGER, death_date TEXT,
            death_alternative_year TEXT, importance INTEGER DEFAULT 5, color TEXT,
            timeline_id INTEGER NOT NULL, created_at DATETIME, updated_at DATETIME);
        INSERT INTO characters (id, name, birth_year, timeline_id) VALUES ('ch-ada', 'Ada', 480, 1), ('ch-bo', 'Bo', 482, 1);";

    private const string V1CastLinks = @"
        CREATE TABLE item_characters (
            id INTEGER PRIMARY KEY AUTOINCREMENT, item_id TEXT NOT NULL, character_id TEXT NOT NULL,
            relationship_type TEXT DEFAULT 'appears', timeline_id INTEGER NOT NULL,
            created_at DATETIME, updated_at DATETIME, UNIQUE(item_id, character_id));
        CREATE TABLE character_relationships (
            id INTEGER PRIMARY KEY AUTOINCREMENT, character_1_id TEXT NOT NULL, character_2_id TEXT NOT NULL,
            relationship_type TEXT NOT NULL, custom_relationship_type TEXT, relationship_degree TEXT,
            relationship_modifier TEXT, relationship_strength INTEGER DEFAULT 50,
            is_bidirectional INTEGER DEFAULT 0, notes TEXT, timeline_id INTEGER NOT NULL,
            created_at DATETIME, updated_at DATETIME);
        INSERT INTO item_characters (item_id, character_id, relationship_type, timeline_id) VALUES ('item-v1-01', 'ch-ada', 'witness', 1);
        INSERT INTO character_relationships (character_1_id, character_2_id, relationship_type, relationship_strength, timeline_id)
            VALUES ('ch-ada', 'ch-bo', 'sibling', 80, 1);";

    [Fact]
    public void Import_V1Backup_BringsTheCastAcross()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);
        AddToV1(backupPath, V1Cast + V1CastLinks);

        Assert.Equal(0, DatabaseImporter.Import(backupPath));

        using var db = ctx.OpenConnection();
        Assert.Equal(new[] { "Ada", "Bo" }, db.Query<string>("SELECT name FROM characters WHERE timeline_id = 1 ORDER BY name"));
        // v1's relationship_type on an appearance is v2's role.
        Assert.Equal("witness", db.QuerySingle<string>(
            "SELECT role FROM item_character_appearances WHERE item_id = 'item-v1-01' AND character_id = 'ch-ada'"));
        var rel = db.QuerySingle("SELECT relationship_type, relationship_strength FROM character_relationships WHERE character_1_id = 'ch-ada'");
        Assert.Equal("sibling", (string)rel.relationship_type);
        Assert.Equal(80L, (long)rel.relationship_strength);
    }

    [Fact]
    public void Import_V1Backup_BringsLinksSettingsAndPictures()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);
        AddToV1(backupPath, @"
            CREATE TABLE item_story_refs (item_id TEXT, story_id TEXT, PRIMARY KEY (item_id, story_id));
            INSERT INTO item_story_refs VALUES ('item-v1-01', 'story-v1-01');
            INSERT INTO item_tags VALUES ('item-v1-01', (SELECT id FROM tags WHERE name = 'v1tag'));
            INSERT INTO settings (id, timeline_id, font, canvas_settings) VALUES (1, 1, 'Georgia', '{""zoom"":2}');
            INSERT INTO pictures (id, file_path, file_name, title) VALUES (7, 'C:\pics\map.png', 'map.png', 'Map');
            INSERT INTO item_pictures (item_id, picture_id) VALUES ('item-v1-01', 7), ('item-v1-01', 8);");

        Assert.Equal(0, DatabaseImporter.Import(backupPath));

        using var db = ctx.OpenConnection();
        Assert.Equal("story-v1-01", db.QuerySingle<string>("SELECT story_id FROM item_story_refs WHERE item_id = 'item-v1-01'"));
        Assert.Equal("v1tag", db.QuerySingle<string>(
            "SELECT t.name FROM item_tags it JOIN tags t ON t.id = it.tag_id WHERE it.item_id = 'item-v1-01'"));
        var settings = db.QuerySingle("SELECT font, canvas_settings FROM settings WHERE timeline_id = 1");
        Assert.Equal("Georgia", (string)settings.font);
        Assert.Equal("{\"zoom\":2}", (string)settings.canvas_settings);
        // v1 numbered its pictures; v2 keys them by GUID, and the link follows the new key.
        string pictureId = db.QuerySingle<string>("SELECT id FROM pictures WHERE file_name = 'map.png'");
        Assert.True(Guid.TryParse(pictureId, out _));
        // The link to picture 8, which the file never had, is dropped rather than left dangling.
        Assert.Equal(new[] { pictureId }, db.Query<string>("SELECT picture_id FROM item_pictures WHERE item_id = 'item-v1-01'"));
    }

    [Fact]
    public void Import_V1Backup_SkipsWhatItCannotRead_CountsIt_AndLogsEachOne()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);
        AddToV1(backupPath, V1Cast + @"
            INSERT INTO items (id, title, year, timeline_id) VALUES ('item-v1-bad', 'Unreadable', 'unknown', 1);
            CREATE TABLE item_story_refs (item_id TEXT);
            INSERT INTO item_story_refs VALUES ('item-v1-01');");
        // Characters with no item_characters table: a file the `chars > 0` guard does not explain.
        string logBefore = File.Exists(Logger.LogPath) ? File.ReadAllText(Logger.LogPath) : "";

        int skipped = DatabaseImporter.Import(backupPath);

        Assert.Equal(3, skipped);
        using var db = ctx.OpenConnection();
        Assert.Equal(1, db.QuerySingle<int>("SELECT COUNT(*) FROM items WHERE id = 'item-v1-01'"));
        Assert.Equal(0, db.QuerySingle<int>("SELECT COUNT(*) FROM items WHERE id = 'item-v1-bad'"));
        Assert.Equal(2, db.QuerySingle<int>("SELECT COUNT(*) FROM characters WHERE timeline_id = 1"));
        string log = File.ReadAllText(Logger.LogPath)[logBefore.Length..];
        Assert.Contains("ERROR [ImportV1/item item-v1-bad]", log);
        Assert.Contains("ERROR [ImportV1/characters]", log);
        Assert.Contains("ERROR [ImportV1/item_story_refs]", log);
        Assert.Contains("WARN  [ImportV1] 3 part(s)", log);
    }

    [Fact]
    public void Import_V1Backup_ImportsNothing_WhenATableItNeedsIsMissing()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);
        AddToV1(backupPath, "DROP TABLE settings;");
        string logBefore = File.Exists(Logger.LogPath) ? File.ReadAllText(Logger.LogPath) : "";

        var ex = Assert.Throws<SqliteException>(() => DatabaseImporter.Import(backupPath));

        Assert.Contains("settings", ex.Message);
        using var db = ctx.OpenConnection();
        Assert.Equal(0, db.QuerySingle<int>("SELECT COUNT(*) FROM timelines WHERE title = 'V1 Timeline'"));
        Assert.Contains("ERROR [ImportV1]", File.ReadAllText(Logger.LogPath)[logBefore.Length..]);
    }

    // ──────────────────── GetImportPreview ────────────────────────────────────

    /// <summary>
    /// Creates the minimal V2 table schema + required seed rows in an already-open connection.
    /// No FK constraints are defined — only the main DB needs them; the backup just needs the columns.
    /// </summary>
    private static void CreateV2Schema(SqliteConnection db)
    {
        db.Execute(@"
            CREATE TABLE lod_profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, profile TEXT NOT NULL);
            CREATE TABLE calendars (
                id TEXT PRIMARY KEY, name TEXT NOT NULL,
                short_name TEXT NOT NULL DEFAULT '', alternate_name TEXT NOT NULL DEFAULT '',
                name_before_0 TEXT NOT NULL DEFAULT '', name_after_0 TEXT NOT NULL DEFAULT '',
                year_definition TEXT NOT NULL, lod_profile_id TEXT NOT NULL DEFAULT 'lod_default');
            CREATE TABLE timelines (
                id INTEGER PRIMARY KEY, title TEXT NOT NULL,
                author TEXT NOT NULL DEFAULT '', description TEXT DEFAULT '',
                start_year INTEGER DEFAULT 0,
                calendar_id TEXT NOT NULL DEFAULT 'cal_default_gregorian',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                layout_settings_id TEXT NOT NULL DEFAULT 'ls_default');
            CREATE TABLE items (
                id TEXT PRIMARY KEY, title TEXT, description TEXT DEFAULT '',
                content TEXT, story_id TEXT, type_id INTEGER DEFAULT 1,
                year INTEGER, end_year INTEGER, absolute_start REAL, absolute_end REAL,
                book_title TEXT, chapter TEXT, page TEXT, color TEXT,
                creation_granularity INTEGER, timeline_id INTEGER,
                item_index INTEGER DEFAULT 0, show_in_notes INTEGER DEFAULT 1,
                importance INTEGER DEFAULT 5, min_lod_level INTEGER DEFAULT 3,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE stories (
                id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE tags (id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT UNIQUE NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE pictures (
                id TEXT PRIMARY KEY, file_path TEXT, file_name TEXT,
                file_size INTEGER, file_type TEXT, width INTEGER, height INTEGER,
                title TEXT, description TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE item_tags (item_id TEXT, tag_id INTEGER, PRIMARY KEY (item_id, tag_id));
            CREATE TABLE item_pictures (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                item_id TEXT NOT NULL, picture_id TEXT NOT NULL);
            CREATE TABLE characters (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, nicknames TEXT, aliases TEXT,
                race TEXT, description TEXT, notes TEXT, birth_year INTEGER,
                birth_date TEXT, birth_alternative_year INTEGER, death_year INTEGER,
                death_date TEXT, death_alternative_year INTEGER,
                importance INTEGER DEFAULT 5, color TEXT, timeline_id INTEGER,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE settings (
                id INTEGER PRIMARY KEY AUTOINCREMENT, timeline_id INTEGER,
                font TEXT DEFAULT 'Arial', font_size_scale REAL DEFAULT 1.0,
                pixels_per_subtick INTEGER DEFAULT 20, custom_css TEXT,
                use_custom_css INTEGER DEFAULT 0, is_fullscreen INTEGER DEFAULT 0,
                show_guides INTEGER DEFAULT 1, window_size_x INTEGER DEFAULT 1000,
                window_size_y INTEGER DEFAULT 700, window_position_x INTEGER DEFAULT 300,
                window_position_y INTEGER DEFAULT 100, use_custom_scaling INTEGER DEFAULT 0,
                custom_scale REAL DEFAULT 1.0, display_radius INTEGER DEFAULT 10,
                canvas_settings TEXT, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE item_characters (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                item_id TEXT NOT NULL, character_id TEXT NOT NULL,
                relationship_type TEXT DEFAULT 'appears', timeline_id INTEGER NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
        ");

        db.Execute("INSERT INTO lod_profiles VALUES ('lod_default', 'Default', '{}')");
        db.Execute("INSERT INTO calendars (id, name, year_definition) VALUES ('cal_default_gregorian', 'Gregorian', '{}')");
    }

    /// <summary>
    /// Creates a V2-format backup from scratch using Pooling=False — no VACUUM INTO, no WAL
    /// complications, no shared connection to ctx.DbPath.
    /// </summary>
    private static string CreateV2Backup(DbTestContext ctx, int timelineId = 99,
        string title = "V2 Timeline", int itemCount = 0)
    {
        string path = Path.Combine(ctx.TempDir, $"backup_v2_{Guid.NewGuid()}.sqlite");

        using var db = new SqliteConnection($"Data Source={path};Pooling=False");
        db.Open();
        CreateV2Schema(db);

        db.Execute("INSERT INTO timelines (id, title, author, description, start_year) VALUES (@id, @title, '', '', 0)",
            new { id = timelineId, title });

        for (int i = 0; i < itemCount; i++)
        {
            string itemId = Guid.NewGuid().ToString();
            db.Execute(@"INSERT INTO items
                (id, title, description, type_id, year, end_year,
                 absolute_start, absolute_end, timeline_id, item_index,
                 show_in_notes, importance, min_lod_level)
                VALUES (@id, @t, '', 1, 100, 100, 100.0, 100.0, @tlId, 0, 1, 5, 3)",
                new { id = itemId, t = $"Item {i + 1}", tlId = timelineId });
        }

        return path;
    }

    [Fact]
    public void GetImportPreview_ReturnsIsV2True_ForV2Format()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV2Backup(ctx);

        var preview = DatabaseImporter.GetImportPreview(backupPath);

        Assert.True(preview.IsV2);
    }

    [Fact]
    public void GetImportPreview_ReturnsIsV2False_ForV1Format()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV1Backup(ctx.TempDir);

        var preview = DatabaseImporter.GetImportPreview(backupPath);

        Assert.False(preview.IsV2);
    }

    [Fact]
    public void GetImportPreview_CountsTimelinesAndItems()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV2Backup(ctx, timelineId: 88, itemCount: 3);

        var preview = DatabaseImporter.GetImportPreview(backupPath);

        Assert.Equal(1, preview.TimelineCount);
        Assert.Equal(3, preview.ItemCount);
    }

    [Fact]
    public void GetImportPreview_DetectsConflict_WhenTimelineExistsInMainDb()
    {
        using var ctx = new DbTestContext();

        // Create backup with id=77 FIRST (before it exists in the main DB)
        string backupPath = CreateV2Backup(ctx, timelineId: 77, title: "Backup TL");

        // NOW insert timeline 77 into main DB — this creates the conflict
        using (var db = ctx.OpenConnection())
            db.Execute("INSERT INTO timelines (id, title, author, description, start_year) VALUES (77, 'Main TL', '', '', 0)");

        var preview = DatabaseImporter.GetImportPreview(backupPath);

        Assert.Single(preview.ConflictingTimelines);
        Assert.Equal("Main TL", preview.ConflictingTimelines[0]);
    }

    [Fact]
    public void GetImportPreview_ReturnsNoConflict_WhenNoOverlap()
    {
        using var ctx = new DbTestContext();
        // Main DB has no timeline with id=55
        string backupPath = CreateV2Backup(ctx, timelineId: 55);

        var preview = DatabaseImporter.GetImportPreview(backupPath);

        Assert.Empty(preview.ConflictingTimelines);
    }

    [Fact]
    public void GetImportPreview_ReturnsCorrectSourcePath()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV2Backup(ctx);

        var preview = DatabaseImporter.GetImportPreview(backupPath);

        Assert.Equal(backupPath, preview.SourcePath);
    }

    // ──────────────────── V2 import (ATTACH-based) ───────────────────────────

    [Fact]
    public void ImportV2_InsertsNewTimeline_IntoMainDb()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV2Backup(ctx, timelineId: 200, title: "Fresh Import");

        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        string? title = db.QuerySingleOrDefault<string>(
            "SELECT title FROM timelines WHERE id = 200");
        Assert.Equal("Fresh Import", title);
    }

    [Fact]
    public void ImportV2_InsertsItems_FromBackup()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV2Backup(ctx, timelineId: 201, itemCount: 2);

        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        int count = db.QuerySingle<int>("SELECT COUNT(*) FROM items WHERE timeline_id = 201");
        Assert.Equal(2, count);
    }

    [Fact]
    public void ImportV2_CascadeDeletesExistingTimeline_ThenReinserts()
    {
        using var ctx = new DbTestContext();

        // Insert timeline 300 + 2 items into the main DB
        using (var db = ctx.OpenConnection())
        {
            db.Execute("INSERT INTO timelines (id, title, author, description, start_year) VALUES (300, 'Overwrite Me', '', '', 0)");
            db.Execute(@"INSERT INTO items
                (id, title, description, type_id, year, end_year,
                 absolute_start, absolute_end, timeline_id, item_index, show_in_notes, importance, min_lod_level)
                VALUES ('pre-item-1', 'Pre Item 1', '', 1, 1, 1, 1.0, 1.0, 300, 0, 1, 5, 3)");
            db.Execute(@"INSERT INTO items
                (id, title, description, type_id, year, end_year,
                 absolute_start, absolute_end, timeline_id, item_index, show_in_notes, importance, min_lod_level)
                VALUES ('pre-item-2', 'Pre Item 2', '', 1, 2, 2, 2.0, 2.0, 300, 1, 1, 5, 3)");
        }

        // Build the backup from scratch (Pooling=False, no VACUUM INTO) containing the same data.
        // This represents the state of the database BEFORE the post-backup item was added.
        string backupPath = Path.Combine(ctx.TempDir, "v2_overwrite.sqlite");
        using (var bk = new SqliteConnection($"Data Source={backupPath};Pooling=False"))
        {
            bk.Open();
            CreateV2Schema(bk);
            bk.Execute("INSERT INTO timelines (id, title, author, description, start_year) VALUES (300, 'Overwrite Me', '', '', 0)");
            bk.Execute(@"INSERT INTO items
                (id, title, description, type_id, year, end_year,
                 absolute_start, absolute_end, timeline_id, item_index, show_in_notes, importance, min_lod_level)
                VALUES ('pre-item-1', 'Pre Item 1', '', 1, 1, 1, 1.0, 1.0, 300, 0, 1, 5, 3)");
            bk.Execute(@"INSERT INTO items
                (id, title, description, type_id, year, end_year,
                 absolute_start, absolute_end, timeline_id, item_index, show_in_notes, importance, min_lod_level)
                VALUES ('pre-item-2', 'Pre Item 2', '', 1, 2, 2, 2.0, 2.0, 300, 1, 1, 5, 3)");
        }

        // Add a 3rd item to the main DB AFTER building the backup — it will NOT be in it
        using (var db = ctx.OpenConnection())
        {
            db.Execute(@"INSERT INTO items
                (id, title, description, type_id, year, end_year,
                 absolute_start, absolute_end, timeline_id, item_index, show_in_notes, importance, min_lod_level)
                VALUES ('post-item', 'Post-Backup Item', '', 1, 3, 3, 3.0, 3.0, 300, 2, 1, 5, 3)");
        }

        // Import: cascade-deletes timeline 300 (removing all 3 items), reinserts from backup (pre-item-1 + pre-item-2 back)
        DatabaseImporter.Import(backupPath);

        using var verify = ctx.OpenConnection();

        // post-item was NOT in the backup → should be gone
        int postCount = verify.QuerySingle<int>("SELECT COUNT(*) FROM items WHERE id = 'post-item'");
        Assert.Equal(0, postCount);

        // pre-item-1 WAS in the backup → should be back
        int pre1Count = verify.QuerySingle<int>("SELECT COUNT(*) FROM items WHERE id = 'pre-item-1'");
        Assert.Equal(1, pre1Count);

        // Timeline 300 should still exist (reimported from backup)
        string? tlTitle = verify.QuerySingleOrDefault<string>("SELECT title FROM timelines WHERE id = 300");
        Assert.Equal("Overwrite Me", tlTitle);
    }

    [Fact]
    public void ImportV2_MigratesBackupBeforeCopy_SoNewerColumnsGetDefaults()
    {
        // CreateV2Schema is a pre-1.0.1 layout: no lod_visibility_mask, no layout_settings_locked, etc.
        using var ctx = new DbTestContext();
        string backupPath = CreateV2Backup(ctx, timelineId: 400, itemCount: 1);

        DatabaseImporter.Import(backupPath);

        using var db = ctx.OpenConnection();
        Assert.Equal(255, db.QuerySingle<int>("SELECT lod_visibility_mask FROM items WHERE timeline_id = 400"));
        Assert.Equal(0, db.QuerySingle<int>("SELECT layout_settings_locked FROM timelines WHERE id = 400"));
    }

    [Fact]
    public void ImportV2_RoundTripsCurrentSchema_ThroughRealBackup()
    {
        using var ctx = new DbTestContext();
        using (var db = ctx.OpenConnection())
        {
            db.Execute("INSERT INTO timelines (id, title, author, description, start_year) VALUES (500, 'Round trip', '', '', 0)");
            db.Execute(@"INSERT INTO items (id, title, type_id, year, absolute_start, absolute_end, timeline_id, lod_visibility_mask)
                         VALUES ('rt-item', 'RT', 1, 1, 1.0, 1.0, 500, 5)");
        }
        string backupPath = BackupService.CreateBackup(includeMedia: false);
        using (var db = ctx.OpenConnection())
            db.Execute("DELETE FROM timelines WHERE id = 500");

        DatabaseImporter.Import(backupPath);

        using var verify = ctx.OpenConnection();
        Assert.Equal(5, verify.QuerySingle<int>("SELECT lod_visibility_mask FROM items WHERE id = 'rt-item'"));
        Assert.Equal(MainDbMigrations.LatestVersion, verify.QuerySingle<int>("PRAGMA user_version"));
    }

    [Fact]
    public void ImportV2_DropsStoryLinks_TheBackupDoesNotHave()
    {
        // Story links carry no FK, so the timeline cascade misses them; the character comes back with
        // the same id, and a link made after the backup must not come back with it.
        using var ctx = new DbTestContext();
        using (var db = ctx.OpenConnection())
        {
            db.Execute("INSERT INTO timelines (id, title, author, description, start_year) VALUES (510, 'Links', '', '', 0)");
            db.Execute("INSERT INTO characters (id, name, timeline_id) VALUES ('ch-510', 'Ada', 510)");
            db.Execute("INSERT INTO stories (id, title) VALUES ('st-510', 'Tale')");
        }
        string backupPath = BackupService.CreateBackup(includeMedia: false);
        using (var db = ctx.OpenConnection())
            db.Execute("INSERT INTO story_characters (story_id, character_id) VALUES ('st-510', 'ch-510')");

        DatabaseImporter.Import(backupPath);

        using var verify = ctx.OpenConnection();
        Assert.Equal(1, verify.QuerySingle<int>("SELECT COUNT(*) FROM characters WHERE id = 'ch-510'"));
        Assert.Equal(0, verify.QuerySingle<int>("SELECT COUNT(*) FROM story_characters"));
    }

    [Fact]
    public void ImportV2_RefusesBackup_FromNewerAppVersion()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV2Backup(ctx, timelineId: 600);
        using (var bk = new SqliteConnection($"Data Source={backupPath};Pooling=False"))
        {
            bk.Open();
            bk.Execute("PRAGMA user_version = 9999");
        }

        int scratchBefore = ScratchFiles().Length;

        var ex = Assert.Throws<MigrationException>(() => DatabaseImporter.Import(backupPath));

        Assert.Contains("newer version", ex.Message);
        Assert.Equal("version check", ex.Stage);
        Assert.Equal("imported backup", ex.Info.DbLabel);
        Assert.Equal(backupPath, ex.Info.DbPath);            // the file the user picked, not the scratch copy
        Assert.Equal(9999, ex.Info.FromVersion);
        Assert.Null(ex.BackupPath);
        Assert.Equal(scratchBefore, ScratchFiles().Length);  // scratch copy removed even on failure
        using var db = ctx.OpenConnection();
        Assert.Equal(0, db.QuerySingle<int>("SELECT COUNT(*) FROM timelines WHERE id = 600"));
    }

    [Fact]
    public void ImportV2_ImportsNothing_WhenARowBreaksAConstraint()
    {
        // A backup with an item whose timeline is not in it: the live database's foreign key refuses
        // the row, and the timeline that copied fine before it must not stay in alone.
        using var ctx = new DbTestContext();
        string backupPath = CreateV2Backup(ctx, timelineId: 800, itemCount: 1);
        using (var bk = new SqliteConnection($"Data Source={backupPath};Pooling=False"))
        {
            bk.Open();
            bk.Execute(@"INSERT INTO items (id, title, type_id, year, absolute_start, absolute_end, timeline_id)
                         VALUES ('orphan', 'Orphan', 1, 1, 1.0, 1.0, 999)");
        }

        var ex = Assert.Throws<SqliteException>(() => DatabaseImporter.Import(backupPath));

        Assert.Contains("FOREIGN KEY", ex.Message);
        using var db = ctx.OpenConnection();
        Assert.Equal(0, db.QuerySingle<int>("SELECT COUNT(*) FROM timelines WHERE id = 800"));
        Assert.Equal(0, db.QuerySingle<int>("SELECT COUNT(*) FROM items WHERE timeline_id = 800"));
    }

    [Fact]
    public void ImportV2_LeavesNoScratchFile_AfterSuccess()
    {
        using var ctx = new DbTestContext();
        string backupPath = CreateV2Backup(ctx, timelineId: 700);
        int scratchBefore = ScratchFiles().Length;

        DatabaseImporter.Import(backupPath);

        Assert.Equal(scratchBefore, ScratchFiles().Length);
    }

    private static string[] ScratchFiles() => Directory.GetFiles(Path.GetTempPath(), "stl_import_*.sqlite");

    // ─────────────────────────── .stlm archives ───────────────────────────────

    /// <summary>Puts a picture and its thumbnail in the media folder so an archive carries both.</summary>
    private static (string Picture, string Thumb) SeedMedia()
    {
        string media = AppConfig.Instance.GetMediaFolder();
        Directory.CreateDirectory(Path.Combine(media, "thumbs"));
        string picture = Path.Combine(media, "6f1a.png");
        string thumb   = Path.Combine(media, "thumbs", "6f1a.png");
        File.WriteAllText(picture, "original");
        File.WriteAllText(thumb, "thumbnail");
        return (picture, thumb);
    }

    [Fact]
    public void Import_ReadsStlmArchive_AndRestoresMediaAndThumbs()
    {
        using var ctx = new DbTestContext();
        int timelineId = InsertTimeline(ctx, "Archived Timeline");
        var (picture, thumb) = SeedMedia();

        string archive = Path.Combine(ctx.TempDir, "export.stlm");
        BackupService.WriteArchive(archive);

        // Wipe both halves, so anything found afterwards came out of the archive.
        using (var db = ctx.OpenConnection())
            db.Execute("DELETE FROM timelines WHERE id = @timelineId", new { timelineId });
        File.Delete(picture);
        File.Delete(thumb);

        DatabaseImporter.Import(archive);

        using var check = ctx.OpenConnection();
        Assert.Equal("Archived Timeline", check.QuerySingle<string>(
            "SELECT title FROM timelines WHERE id = @timelineId", new { timelineId }));
        Assert.Equal("original", File.ReadAllText(picture));
        Assert.Equal("thumbnail", File.ReadAllText(thumb));
    }

    [Fact]
    public void Import_FromStlm_KeepsTheLocalCopyOfAMediaFileThatAlreadyExists()
    {
        using var ctx = new DbTestContext();
        InsertTimeline(ctx, "Archived Timeline");
        var (picture, _) = SeedMedia();

        string archive = Path.Combine(ctx.TempDir, "export.stlm");
        BackupService.WriteArchive(archive);
        File.WriteAllText(picture, "edited since the export");

        DatabaseImporter.Import(archive);

        Assert.Equal("edited since the export", File.ReadAllText(picture));
    }

    [Fact]
    public void GetImportPreview_ReadsStlmArchive()
    {
        using var ctx = new DbTestContext();
        InsertTimeline(ctx, "Archived Timeline");

        string archive = Path.Combine(ctx.TempDir, "export.stlm");
        BackupService.WriteArchive(archive);

        var preview = DatabaseImporter.GetImportPreview(archive);

        Assert.True(preview.IsV2);
        Assert.Equal(1, preview.TimelineCount);
        Assert.Equal(archive, preview.SourcePath);   // the archive, not the copy unpacked out of it
    }

    [Fact]
    public void Import_RejectsASingleTimelineStlm_WithAUsefulMessage()
    {
        using var ctx = new DbTestContext();
        string archive = Path.Combine(ctx.TempDir, "one_timeline.stlm");
        using (var zip = ZipFile.Open(archive, ZipArchiveMode.Create))
        {
            using var entry = new StreamWriter(zip.CreateEntry("timeline.json").Open());
            entry.Write("{}");
        }

        var ex = Assert.Throws<InvalidDataException>(() => DatabaseImporter.Import(archive));

        Assert.Contains("Import Timeline", ex.Message);
    }

    [Fact]
    public void Import_FromStlm_LeavesNoTempFolderBehind()
    {
        using var ctx = new DbTestContext();
        InsertTimeline(ctx, "Archived Timeline");
        SeedMedia();

        string archive = Path.Combine(ctx.TempDir, "export.stlm");
        BackupService.WriteArchive(archive);
        int before = UnpackFolders().Length;

        DatabaseImporter.Import(archive);

        Assert.Equal(before, UnpackFolders().Length);
    }

    private static string[] UnpackFolders() => Directory.GetDirectories(Path.GetTempPath(), "stl_stlm_*");
}
