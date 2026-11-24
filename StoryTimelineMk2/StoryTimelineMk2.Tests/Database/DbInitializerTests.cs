using StoryTimelineMk2.Database;
using Dapper;

namespace StoryTimelineMk2.Tests.Database;

[Collection("Database")]
public class DbInitializerTests
{
    private static readonly string[] ExpectedTables =
    [
        "timelines", "timeline_calendars", "calendars", "lod_profiles", "stories",
        "item_types", "items", "notes", "pictures", "item_pictures", "settings",
        "tags", "item_tags", "characters", "relationship_types", "item_characters",
        "layout_settings", "character_relationships", "item_story_refs", "books",
        "book_stories", "chapters", "item_chapters", "timeline_hidden_ranges",
        "item_character_appearances"
    ];

    private static readonly string[] ExpectedIndexes =
    [
        "idx_items_timeline_id", "idx_items_year", "idx_item_pictures_combined",
        "idx_tags_name", "idx_char_rel_char1", "idx_char_rel_char2", "idx_char_rel_timeline",
        "idx_item_story_refs_item", "idx_item_story_refs_story", "idx_chapters_book",
        "idx_item_chapters_item", "idx_item_chapters_chapter", "idx_item_char_app_item",
        "idx_item_char_app_char", "idx_hidden_ranges_timeline", "idx_settings_timeline_id",
        "idx_characters_timeline_id", "idx_notes_timeline_id"
    ];

    /// <summary>
    /// Every cascade (deleting a timeline, a character, an item) relies on foreign keys being on, and
    /// no repo sets the pragma: the bundled SQLite turns them on by default. Pins that default, so a
    /// package update cannot quietly turn every cascade into orphaned rows.
    /// </summary>
    [Fact]
    public void ARepoConnection_HasForeignKeysOn_WithoutAskingForThem()
    {
        using var ctx = new DbTestContext();
        using var db = new Microsoft.Data.Sqlite.SqliteConnection(DbInitializer.GetConnectionString());

        Assert.Equal(1, db.ExecuteScalar<int>("PRAGMA foreign_keys"));
    }

    [Fact]
    public void Initialize_CreatesAllExpectedTables()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();

        var tables = db.Query<string>(
            "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").ToList();

        foreach (var expected in ExpectedTables)
        {
            Assert.Contains(expected, tables);
        }
    }

    [Fact]
    public void Initialize_CreatesAllExpectedIndexes()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();

        var indexes = db.Query<string>(
            "SELECT name FROM sqlite_master WHERE type='index' ORDER BY name").ToList();

        foreach (var expected in ExpectedIndexes)
        {
            Assert.Contains(expected, indexes);
        }
    }

    [Fact]
    public void Initialize_SeedsNineItemTypes()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();

        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM item_types");
        Assert.Equal(9, count);
    }

    [Fact]
    public void Initialize_SeedsCorrectItemTypeNames()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();

        var names = db.Query<string>("SELECT name FROM item_types ORDER BY id").ToList();

        Assert.Equal(
            ["Event", "Period", "Age", "Picture", "Note", "Bookmark", "Character", "Timeline_start", "Timeline_end"],
            names);
    }

    [Fact]
    public void Initialize_SeedsDefaultLodProfile()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();

        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM lod_profiles WHERE id = 'lod_default'");
        Assert.Equal(1, count);

        var name = db.QuerySingle<string>("SELECT name FROM lod_profiles WHERE id = 'lod_default'");
        Assert.Equal("Standard Gregorian Scale", name);
    }

    [Fact]
    public void Initialize_SeedsDefaultCalendar()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();

        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM calendars WHERE id = 'cal_default_gregorian'");
        Assert.Equal(1, count);

        var cal = db.QuerySingle("SELECT name, short_name FROM calendars WHERE id = 'cal_default_gregorian'");
        Assert.Equal("Gregorian", (string)cal.name);
        Assert.Equal("Greg.", (string)cal.short_name);
    }

    [Fact]
    public void Initialize_SeedsDefaultLayoutSettings()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();

        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM layout_settings WHERE id = 'ls_default'");
        Assert.Equal(1, count);

        var name = db.QuerySingle<string>("SELECT name FROM layout_settings WHERE id = 'ls_default'");
        Assert.Equal("Default (Light)", name);
    }

    [Fact]
    public void Initialize_CalledTwice_IsIdempotent_NoErrors()
    {
        using var ctx = new DbTestContext();

        // Second call must not throw
        var ex = Record.Exception(() => DbInitializer.Initialize());
        Assert.Null(ex);
    }

    [Fact]
    public void Initialize_CalledTwice_DoesNotDuplicateItemTypes()
    {
        using var ctx = new DbTestContext();
        DbInitializer.Initialize();

        using var db = ctx.OpenConnection();
        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM item_types");
        Assert.Equal(9, count);
    }

    [Fact]
    public void Initialize_CalledTwice_DoesNotDuplicateLodProfile()
    {
        using var ctx = new DbTestContext();
        DbInitializer.Initialize();

        using var db = ctx.OpenConnection();
        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM lod_profiles WHERE id = 'lod_default'");
        Assert.Equal(1, count);
    }

    [Fact]
    public void Initialize_CalledTwice_DoesNotDuplicateCalendar()
    {
        using var ctx = new DbTestContext();
        DbInitializer.Initialize();

        using var db = ctx.OpenConnection();
        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM calendars WHERE id = 'cal_default_gregorian'");
        Assert.Equal(1, count);
    }

    [Fact]
    public void Initialize_CalledTwice_DoesNotDuplicateLayoutSettings()
    {
        using var ctx = new DbTestContext();
        DbInitializer.Initialize();

        using var db = ctx.OpenConnection();
        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM layout_settings WHERE id = 'ls_default'");
        Assert.Equal(1, count);
    }

    [Fact]
    public void Initialize_DefaultLayoutSettings_HasCorrectPeriodHeight()
    {
        // The migration in SeedDefaultData sets timeline_period_height = 15 for ls_default
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();

        var height = db.QuerySingle<int>(
            "SELECT timeline_period_height FROM layout_settings WHERE id = 'ls_default'");
        Assert.Equal(15, height);
    }

    [Fact]
    public void Initialize_DefaultCalendar_ReferencesDefaultLodProfile()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();

        var lodId = db.QuerySingle<string>(
            "SELECT lod_profile_id FROM calendars WHERE id = 'cal_default_gregorian'");
        Assert.Equal("lod_default", lodId);
    }

    // ── ResetBuiltinPreset ────────────────────────────────────────────────────

    [Theory]
    [InlineData("ls_default", "Default (Light)")]
    [InlineData("ls_dark", "Dark")]
    [InlineData("ls_parchment", "Parchment")]
    [InlineData("ls_jade", "Jade")]
    [InlineData("ls_sakura", "Sakura")]
    [InlineData("ls_lagoon", "Lagoon")]
    public void ResetBuiltinPreset_RestoresBuiltinValues(string id, string expectedName)
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();
        db.Execute("UPDATE layout_settings SET name = 'tampered', timeline_period_height = 999 WHERE id = @Id", new { Id = id });

        DbInitializer.ResetBuiltinPreset(id);

        Assert.Equal(expectedName, db.QuerySingle<string>("SELECT name FROM layout_settings WHERE id = @Id", new { Id = id }));
        Assert.Equal(15, db.QuerySingle<int>("SELECT timeline_period_height FROM layout_settings WHERE id = @Id", new { Id = id }));
    }

    [Fact]
    public void ResetBuiltinPreset_TouchesOnlyTheNamedPreset()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();
        db.Execute("UPDATE layout_settings SET name = 'tampered' WHERE id IN ('ls_default', 'ls_dark')");

        DbInitializer.ResetBuiltinPreset("ls_default");

        Assert.Equal("Default (Light)", db.QuerySingle<string>("SELECT name FROM layout_settings WHERE id = 'ls_default'"));
        Assert.Equal("tampered", db.QuerySingle<string>("SELECT name FROM layout_settings WHERE id = 'ls_dark'"));
    }

    [Fact]
    public void ResetBuiltinPreset_IgnoresUnknownIds()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();
        db.Execute("UPDATE layout_settings SET name = 'tampered' WHERE id = 'ls_default'");

        DbInitializer.ResetBuiltinPreset("ls_custom");

        Assert.Equal("tampered", db.QuerySingle<string>("SELECT name FROM layout_settings WHERE id = 'ls_default'"));
    }

    // ── the six built-in presets (D-46) ───────────────────────────────────────

    [Fact]
    public void Initialize_SeedsEveryBuiltinPreset()
    {
        using var ctx = new DbTestContext();
        using var db = ctx.OpenConnection();

        var ids = db.Query<string>("SELECT id FROM layout_settings").ToList();
        foreach (var id in BuiltinLayoutPresets.Ids)
            Assert.Contains(id, ids);
    }

    [Fact]
    public void BuiltinPreset_FreshRowIsWhatResetRestores()
    {
        // The migration seeds and Reset restores from the one source, so a fresh database and a reset
        // preset must agree column for column — including the two frozen steps that seed Light and Dark.
        using var ctx = new DbTestContext();
        var repo = new LayoutSettingsRepo();

        foreach (var id in BuiltinLayoutPresets.Ids)
        {
            var seeded = System.Text.Json.JsonSerializer.Serialize(repo.GetById(id));
            DbInitializer.ResetBuiltinPreset(id);
            var reset = System.Text.Json.JsonSerializer.Serialize(repo.GetById(id));
            Assert.True(seeded == reset, $"{id}: fresh row differs from Reset\n{seeded}\n{reset}");
        }
    }

    [Theory]
    [InlineData("ls_parchment")]
    [InlineData("ls_jade")]
    [InlineData("ls_sakura")]
    [InlineData("ls_lagoon")]
    public void BuiltinPreset_DataPanelTextReadsAgainstItsPanel(string id)
    {
        // WCAG AA body text, 4.5:1. ls_default and ls_dark predate the floor (Dark's body grey sits at
        // 3.75:1) and lifting a shipped look is a decision, not a test's call — decisions D-46.
        var p = BuiltinLayoutPresets.Build(id);
        foreach (var ink in new[] { p.DataPanelH1Color, p.DataPanelH2Color, p.DataPanelH3Color, p.DataPanelH4Color })
        {
            double ratio = Contrast(ink, p.DataPanelBackgroundColor);
            Assert.True(ratio >= 4.5, $"{id}: {ink} on {p.DataPanelBackgroundColor} reads at {ratio:F2}:1");
        }
    }

    private static double Contrast(string a, string b)
    {
        double la = Luminance(a), lb = Luminance(b);
        return (Math.Max(la, lb) + 0.05) / (Math.Min(la, lb) + 0.05);
    }

    /// <summary>WCAG relative luminance of a #rrggbb colour.</summary>
    private static double Luminance(string hex)
    {
        double Channel(int at)
        {
            double c = Convert.ToInt32(hex.Substring(at, 2), 16) / 255.0;
            return c <= 0.03928 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4);
        }
        return 0.2126 * Channel(1) + 0.7152 * Channel(3) + 0.0722 * Channel(5);
    }
}
