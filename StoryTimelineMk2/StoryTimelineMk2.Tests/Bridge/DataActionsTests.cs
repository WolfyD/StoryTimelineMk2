using System.Text.Json;
using Dapper;
using Microsoft.Data.Sqlite;
using StoryTimelineMk2.Bridge;
using StoryTimelineMk2.Database;
using StoryTimelineMk2.Tests.Database;

namespace StoryTimelineMk2.Tests.Bridge;

/// <summary>
/// Guards the BL-68 phase-1 split: the data half of the bridge answers exactly the actions it
/// took over, leaves the host's alone, and still replies in the shape the page expects.
/// </summary>
[Collection("Database")]
public class DataActionsTests
{
    /// <summary>Every DataActions case, read from the source (<see cref="BridgeSource"/>): the hand
    /// list this replaced had drifted some forty actions behind the switch. CheckForUpdates stays
    /// out of the sweep: it hands off to a background task that calls GitHub, and a test suite has
    /// no business doing that.</summary>
    private static IEnumerable<string> DataActionNames => BridgeSource.DataCases.Where(a => a != "CheckForUpdates");

    /// <summary>Everything still in MessageRouter: it needs a window, a file dialog or a shell.
    /// DataActions must refuse all of it so the host switch still sees it.</summary>
    private static IEnumerable<string> HostActionNames => BridgeSource.HostCases;

    private const int TestMessageId = 7;

    private static BridgeMessage Msg(string action, string payload = "{}") =>
        JsonSerializer.Deserialize<BridgeMessage>(
            $$"""{"action":"{{action}}","payload":{{payload}},"messageId":{{TestMessageId}}}""")!;

    [Fact]
    public void EveryMovedActionStillReachesItsHandler()
    {
        using var ctx = new DbTestContext();

        // A few of these persist AppConfig; TestIsolation keeps that off the real config.json.
        var data = new DataActions(new FakeChannel());
        foreach (string action in DataActionNames)
        {
            bool handled;
            // An empty payload makes most handlers throw on a missing property — which still
            // proves the case is wired, and is the only way to sweep them all without inventing
            // a valid payload for each.
            try { handled = data.TryHandle(Msg(action)); }
            catch { handled = true; }
            Assert.True(handled, $"DataActions no longer dispatches '{action}'");
        }
    }

    [Fact]
    public void HostActionsAreLeftForTheHost()
    {
        var channel = new FakeChannel();
        var data = new DataActions(channel);

        foreach (string action in HostActionNames)
            Assert.False(data.TryHandle(Msg(action)), $"DataActions swallowed host action '{action}'");

        Assert.Empty(channel.Posted);
    }

    [Fact]
    public void UnknownActionsAreLeftForTheHost()
    {
        var channel = new FakeChannel();
        Assert.False(new DataActions(channel).TryHandle(Msg("NoSuchAction")));
        Assert.Empty(channel.Posted);
    }

    [Fact]
    public void RepliesCarryTheMessageIdThePageCorrelatesOn()
    {
        using var ctx = new DbTestContext();
        var channel = new FakeChannel();

        Assert.True(new DataActions(channel).TryHandle(Msg("GetAllTimelines")));

        Assert.Equal(TestMessageId, channel.Last.GetProperty("messageId").GetInt32());
        Assert.Equal("ok", channel.LastPayload.GetProperty("status").GetString());
    }

    [Fact]
    public void AMapPictureUploadedInTheBrowserLandsOnTheMap()
    {
        using var ctx = new DbTestContext();
        var channel = new FakeChannel();
        var data = new DataActions(channel);
        Assert.True(data.TryHandle(Msg("CreateProject", """{"title":"Map picture","author":"Tester"}""")));
        string mapId = new MapRepo().SaveMap(new MapItem { TimelineId = channel.LastPayload.GetInt32(), Name = "World" });
        string png = MediaRepoTests.WritePng(Path.Combine(ctx.TempDir, "upload", "world.png"), 64, 32);

        Assert.True(data.TryHandle(Msg("SetMapPictureFromPath",
            $$"""{"mapId":"{{mapId}}","path":{{JsonSerializer.Serialize(png)}}}""")));

        string? pictureId = new MapRepo().GetMap(mapId, ensureViews: false)!.PictureId;
        Assert.NotNull(pictureId);
        Assert.Equal(pictureId, channel.LastPayload.GetProperty("Map").GetProperty("PictureId").GetString());
    }

    [Fact]
    public void CreatedTimelinesComeBackFromTheDatabase()
    {
        using var ctx = new DbTestContext();
        var channel = new FakeChannel();
        var data = new DataActions(channel);

        Assert.True(data.TryHandle(Msg("CreateProject", """{"title":"Bridge round trip","author":"Tester"}""")));
        Assert.True(channel.LastPayload.GetInt32() > 0);

        Assert.True(data.TryHandle(Msg("GetAllTimelines")));
        Assert.Contains("Bridge round trip", channel.Last.GetRawText());
    }

    [Fact]
    public void TheTimelineListCountsItemsTheWayTheStatusBarDoes()
    {
        using var ctx = new DbTestContext();
        var channel = new FakeChannel();
        var data = new DataActions(channel);
        Assert.True(data.TryHandle(Msg("CreateProject", """{"title":"Counted"}""")));
        int tlId = channel.LastPayload.GetInt32();

        // One ordinary event and one boundary marker: the marker is not something a writer added.
        using (var db = ctx.OpenConnection())
            foreach (int type in new[] { 1, 8 })
                db.Execute(@"INSERT INTO items
                    (id, title, description, type_id, year, end_year, absolute_start, absolute_end,
                     timeline_id, item_index, show_in_notes, importance, min_lod_level)
                    VALUES (@id, 'x', '', @type, 100, 100, 100.0, 100.0, @tlId, 0, 1, 5, 3)",
                    new { id = Guid.NewGuid().ToString(), type, tlId });

        Assert.True(data.TryHandle(Msg("GetAllTimelines")));
        Assert.Equal(1, channel.LastPayload.GetProperty("itemCounts").GetProperty(tlId.ToString()).GetInt32());
    }

    [Fact]
    public void UntickingShowOnTimelineTakesTheItemsOffEveryOpenPage_WithoutDeletingThem()
    {
        using var ctx = new DbTestContext();
        BridgeHub.Clear();
        var pages = new FakeChannel();
        BridgeHub.Register(pages);
        try
        {
            var replies = new FakeChannel();
            var data = new DataActions(replies);
            Assert.True(data.TryHandle(Msg("CreateProject", """{"title":"Cast"}""")));
            int tlId = replies.LastPayload.GetInt32();

            var character = CharacterRepoTests.MakeCharacter(tlId, "Risha Vale");
            character.BirthItemId = Guid.NewGuid().ToString();
            character.DeathItemId = null;
            var birth = CharacterRepoTests.MakeGeneratedItem(character.BirthItemId, tlId);
            string Save() => JsonSerializer.Serialize(new { character, droppedItemIds = Array.Empty<string>(), birthItem = birth, deathItem = (object?)null });

            character.ShowOnTimeline = true;
            Assert.True(data.TryHandle(Msg("SaveCharacterFull", Save())));
            Assert.Equal("ItemSaved", pages.Last.GetProperty("action").GetString());

            // Off keeps the item (BL-16: what a writer put on it survives) but every read leaves it
            // out, so a page that has it drawn must drop it as well. It used to get an ItemSaved
            // and went on drawing it until it was reloaded.
            pages.Posted.Clear();
            character.ShowOnTimeline = false;
            Assert.True(data.TryHandle(Msg("SaveCharacterFull", Save())));
            var push = Assert.Single(pages.Posted);
            Assert.Equal("ItemDeleted", push.GetProperty("action").GetString());
            Assert.Equal(character.BirthItemId, push.GetProperty("payload").GetProperty("ItemId").GetString());
            Assert.NotNull(new ItemRepo().GetItemById(character.BirthItemId));

            // Every other path that pushes an item goes through the same broadcast: saving the
            // hidden birth item from the edit window must not bring it back on the canvases.
            pages.Posted.Clear();
            string saveItem = JsonSerializer.Serialize(new
            {
                item = birth, tagNames = Array.Empty<string>(), characterAppearances = Array.Empty<object>(),
                storyRefs = Array.Empty<string>(), chapterRefs = Array.Empty<string>(),
            });
            Assert.True(data.TryHandle(Msg("SaveItem", saveItem)));
            Assert.Equal("ItemDeleted", Assert.Single(pages.Posted).GetProperty("action").GetString());
        }
        finally { BridgeHub.Clear(); }
    }

    [Fact]
    public void MiscSettingsRoundTrip()
    {
        using var ctx = new DbTestContext();
        var channel = new FakeChannel();
        var data = new DataActions(channel);

        Assert.True(data.TryHandle(Msg("SetMiscSetting", """{"key":"bridge.test","value":"42"}""")));
        Assert.Equal("ok", channel.LastPayload.GetProperty("status").GetString());

        Assert.True(data.TryHandle(Msg("GetMiscSetting", """{"key":"bridge.test"}""")));
        Assert.Equal("42", channel.LastPayload.GetProperty("value").GetString());
    }

    [Fact]
    public void MoveDataFolderRefusesAFolderInsideTheCurrentOne()
    {
        using var ctx = new DbTestContext();
        var channel = new FakeChannel();
        var data = new DataActions(channel);

        // The folder itself spelled another way, its Media folder, and a folder under that. The
        // last one used to copy Media into itself until the path ran out of room.
        string nested = Path.Combine(ctx.TempDir, "Media", "nested");
        string[] targets =
        {
            ctx.TempDir.ToUpperInvariant() + Path.DirectorySeparatorChar,
            Path.Combine(ctx.TempDir, "Media"),
            nested.Replace(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar),
        };
        foreach (string target in targets)
        {
            Assert.True(data.TryHandle(Msg("MoveDataFolder", JsonSerializer.Serialize(new { path = target }))));
            Assert.Equal("error", channel.LastPayload.GetProperty("status").GetString());
        }

        Assert.Equal(ctx.TempDir, AppConfig.Instance.DataRoot);
        Assert.False(Directory.Exists(nested));
    }

    [Fact]
    public void MoveDataFolderYesCopiesTheTimelinesOverAndRemembersTheFolder()
    {
        using var ctx = new DbTestContext();
        int id = new TimelineRepo().CreateTimeline("Moves with me");
        string other = Path.Combine(Path.GetTempPath(), "StoryTimelineTests_other_" + Guid.NewGuid());
        Directory.CreateDirectory(other);
        File.WriteAllText(Path.Combine(other, "timeline.sqlite"), "someone else's data");
        try
        {
            var channel = new FakeChannel();
            Assert.True(new DataActions(channel).TryHandle(Msg("MoveDataFolder",
                JsonSerializer.Serialize(new { path = other, overwrite = true }))));

            Assert.Equal("ok", channel.LastPayload.GetProperty("status").GetString());
            Assert.Equal(other, AppConfig.Instance.DataRoot);
            // Saved, so the next start opens the new folder.
            Assert.Equal(other, JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(AppConfig.ConfigPath))!.DataRoot);
            Assert.Contains(new TimelineRepo().GetAll(), t => t.Id == id && t.Title == "Moves with me");
        }
        finally
        {
            AppConfig.Instance.DataRoot = ctx.TempDir;
            SqliteConnection.ClearAllPools();
            Directory.Delete(other, recursive: true);
        }
    }

    [Fact]
    public void SaveAppThemesKeepsTheNamedThemesAndWhichOneIsOn()
    {
        var cfg = AppConfig.Instance;
        var (themesBefore, activeBefore) = (cfg.Themes, cfg.ActiveThemeId);
        try
        {
            var channel = new FakeChannel();
            Assert.True(new DataActions(channel).TryHandle(Msg("SaveAppThemes",
                """{"themes":[{"id":"t1","name":"Dusk","theme":{}}],"activeThemeId":"t1"}""")));

            Assert.Equal("ok", channel.LastPayload.GetProperty("status").GetString());
            var saved = JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(AppConfig.ConfigPath))!;
            Assert.Equal("Dusk", Assert.Single(saved.Themes).Name);
            Assert.Equal("t1", saved.ActiveThemeId);
        }
        finally { (cfg.Themes, cfg.ActiveThemeId) = (themesBefore, activeBefore); }
    }

    [Fact]
    public void MoveDataFolderAsksBeforeCopyingOverAnotherDatabase()
    {
        // The yes is the test above; replacing the file itself is VacuumInto's test in ItemRepoTests.
        using var ctx = new DbTestContext();
        string other = Path.Combine(Path.GetTempPath(), "StoryTimelineTests_other_" + Guid.NewGuid());
        string otherDb = Path.Combine(other, "timeline.sqlite");
        Directory.CreateDirectory(other);
        File.WriteAllText(otherDb, "someone else's data");
        try
        {
            var channel = new FakeChannel();
            Assert.True(new DataActions(channel).TryHandle(Msg("MoveDataFolder", JsonSerializer.Serialize(new { path = other }))));

            Assert.Equal("exists", channel.LastPayload.GetProperty("status").GetString());
            Assert.Equal("someone else's data", File.ReadAllText(otherDb));
            Assert.Equal(ctx.TempDir, AppConfig.Instance.DataRoot);
        }
        finally
        {
            Directory.Delete(other, recursive: true);
        }
    }

    [Fact]
    public void GetAppConfigReportsTheThemePreferenceTheHostSupplies()
    {
        using var ctx = new DbTestContext();
        var channel = new FakeChannel();
        var data = new DataActions(channel);
        var previous = DataActions.SystemPrefersDark;

        try
        {
            // The one line that could not travel verbatim: reading the OS theme is the host's job
            // now, because it is a registry read on Windows and nothing at all on a server.
            DataActions.SystemPrefersDark = () => false;
            Assert.True(data.TryHandle(Msg("GetAppConfig")));
            Assert.False(channel.LastPayload.GetProperty("systemPrefersDark").GetBoolean());

            DataActions.SystemPrefersDark = () => true;
            Assert.True(data.TryHandle(Msg("GetAppConfig")));
            Assert.True(channel.LastPayload.GetProperty("systemPrefersDark").GetBoolean());
            // D-49: the dialog's theme list rides along, an empty array when there is none.
            Assert.Equal(JsonValueKind.Array, channel.LastPayload.GetProperty("themes").ValueKind);
        }
        finally
        {
            DataActions.SystemPrefersDark = previous;
        }
    }

    [Fact]
    public void SaveAppThemesRefusesANamelessThemeBeforeWritingAnything()
    {
        // A theme with no name is a card nobody can tell apart.
        var channel = new FakeChannel();
        Assert.True(new DataActions(channel).TryHandle(Msg("SaveAppThemes",
            """{"themes":[{"id":"t1","name":"  ","theme":{}}],"activeThemeId":"t1"}""")));
        Assert.Equal("error", channel.LastPayload.GetProperty("status").GetString());
    }

    [Fact]
    public void TheLayoutPresetListSaysWhichOnesShipWithTheApp()
    {
        // Timeline Settings shows "Reset to defaults" by this flag, not by a list of ids of its own.
        using var ctx = new DbTestContext();
        var channel = new FakeChannel();
        var data = new DataActions(channel);
        new LayoutSettingsRepo().SaveLayoutSettings(new LayoutSettingsItem { Id = "ls_mine", Name = "Mine" });

        Assert.True(data.TryHandle(Msg("GetLayoutSettingsList")));

        var byId = channel.LastPayload.EnumerateArray()
            .ToDictionary(p => p.GetProperty("Id").GetString()!, p => p.GetProperty("IsBuiltin").GetBoolean());
        Assert.True(byId["ls_dark"]);
        Assert.True(byId["ls_jade"]);
        Assert.False(byId["ls_mine"]);
    }

    [Fact]
    public void TheTimelineLayoutAnswersByTheSameRuleAsTheTimelineLoad()
    {
        // D-47: after a theme change the timeline page asks for just its layout — the theme's
        // preset while it follows the theme, its own once locked.
        using var ctx = new DbTestContext();
        var channel = new FakeChannel();
        var data = new DataActions(channel);
        var timelines = new TimelineRepo();
        int id = timelines.CreateTimeline("Follows the theme");
        string payload = "{\"timelineId\":" + id + "}";
        var theme = AppConfig.Instance.ChromeTheme;
        string? before = theme.LayoutPresetId;
        try
        {
            theme.LayoutPresetId = "ls_lagoon";
            Assert.True(data.TryHandle(Msg("GetTimelineLayout", payload)));
            Assert.Equal("ls_lagoon", channel.LastPayload.GetProperty("Id").GetString());

            timelines.SetLayoutPreset(id, "ls_jade");
            data.TryHandle(Msg("GetTimelineLayout", payload));
            Assert.Equal("ls_jade", channel.LastPayload.GetProperty("Id").GetString());
        }
        finally { theme.LayoutPresetId = before; }
    }

    [Theory]
    // The page's error then says what was wrong, not "The given key was not present in the dictionary".
    [InlineData("DeleteMap", "{}", "DeleteMap needs 'mapId', and it was not sent.")]
    [InlineData("DeleteMap", """{"mapId":null}""", "DeleteMap needs 'mapId' as text, and got Null.")]
    [InlineData("GetMaps", """{"timelineId":"3"}""", "GetMaps needs 'timelineId' as a number, and got String.")]
    [InlineData("GetMaps", "null", "GetMaps needs 'timelineId', and it was not sent.")]
    [InlineData("SaveMap", "null", "SaveMap received an empty payload.")]
    [InlineData("SaveFilterRule", "[]", "SaveFilterRule received an empty payload.")]
    public void AMissingOrMistypedPayloadPartIsNamedInTheError(string action, string payload, string error)
    {
        var channel = new FakeChannel();
        var ex = Assert.Throws<ArgumentException>(() => new DataActions(channel).TryHandle(Msg(action, payload)));
        Assert.Equal(error, ex.Message);
        Assert.Empty(channel.Posted);
    }

    [Theory]
    // A title is not a path: both hosts strip what a file name cannot hold, and keep the rest.
    [InlineData("Book 1: Origins/Part 2", "Book 1 OriginsPart 2")]
    [InlineData("Moon/Sun", "MoonSun")]
    [InlineData("  ", "export")]
    [InlineData("?*|", "export")]
    public void AnExportIsNamedAfterItsTitle_WithoutWhatAFileNameCannotHold(string title, string expected)
        => Assert.Equal(expected, FileNames.Safe(title));

    [Fact]
    public void OnlyTheFourExportsAreExports_AndABadPayloadFailsBeforeAnythingIsWritten()
    {
        Assert.Null(Exports.For(Msg("GetAllTimelines")));
        // Read before the save dialog, so the failure lands in the dispatcher's net and is answered.
        var ex = Assert.Throws<ArgumentException>(() => Exports.For(Msg("ExportTimeline")));
        Assert.Equal("ExportTimeline needs 'id', and it was not sent.", ex.Message);
    }

    [Fact]
    public void AStoredCalendarExportsToThePathTheDialogChose()
    {
        using var ctx = new DbTestContext();
        var export = Exports.For(Msg("ExportCalendar", """{"id":"cal_default_gregorian"}"""))!;
        Assert.EndsWith(".json", export.FileName);

        string path = Path.Combine(ctx.TempDir, "chosen.json");
        export.WriteTo(path);
        Assert.Equal(CalendarExporter.Format, JsonDocument.Parse(File.ReadAllText(path)).RootElement.GetProperty("format").GetString());
    }
}
