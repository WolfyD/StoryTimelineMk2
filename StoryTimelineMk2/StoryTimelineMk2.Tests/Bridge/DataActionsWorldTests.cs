using System.Text.Json;
using System.Text.Json.Nodes;
using Dapper;
using Microsoft.Data.Sqlite;
using StoryTimelineMk2.Bridge;
using StoryTimelineMk2.Database;
using StoryTimelineMk2.Database.Migrations;
using StoryTimelineMk2.Tests.Database;

namespace StoryTimelineMk2.Tests.Bridge;

/// <summary>
/// The bridge's third group: maps, the My work tab's sessions, layout presets, calendars, the app's
/// own settings and every import. Each call is what the page sends, each check what the page reads.
/// What the services underneath do is their own tests' business; this is the wire.
/// </summary>
[Collection("Database")]
public class DataActionsWorldTests
{
    private static string NewItem(int tlId, string title, string? locationId = null,
        string? characterId = null)
    {
        var item = CharacterRepoTests.MakeGeneratedItem(Guid.NewGuid().ToString(), tlId);
        item.TypeId = 1;
        item.Title = title;
        item.LocationId = locationId;
        var cast = characterId == null ? new List<ItemRepo.CharacterAppearanceInput>()
            : [new ItemRepo.CharacterAppearanceInput { CharacterId = characterId, Role = "" }];
        return new ItemRepo().SaveItemFull(item, [], cast, [], []);
    }

    private static string Str(JsonElement e, string name) => e.GetProperty(name).GetString()!;

    /// <summary>A sent payload exactly as received, with one field changed — how the map and
    /// layout editors send back what they were given.</summary>
    private static string With(JsonElement e, string name, JsonNode? value)
    {
        var node = JsonNode.Parse(e.GetRawText())!;
        node[name] = value;
        return node.ToJsonString();
    }

    // ── Maps ─────────────────────────────────────────────────────────────

    [Fact]
    public void ANewMapAndPlaceGetTheirIdsFromTheBackendAndListTogether()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Maps");

        var saved = b.Ask("SaveMap", new { TimelineId = tlId, Name = "New map" });
        Assert.Equal("ok", BridgeBench.Status(saved));
        string mapId = Str(saved.GetProperty("map"), "Id");
        Assert.NotEmpty(mapId);

        var pin = b.Ask("SaveLocation", new { MapId = mapId, Name = "New place", X = 0.25, Y = 0.75 });
        string pinId = Str(pin.GetProperty("location"), "Id");
        Assert.NotEmpty(pinId);

        var map = Assert.Single(b.Ask("GetMaps", new { timelineId = tlId }).EnumerateArray());
        Assert.Equal(mapId, Str(map, "Id"));
        var listed = Assert.Single(map.GetProperty("Locations").EnumerateArray());
        Assert.Equal((pinId, 0.25), (Str(listed, "Id"), listed.GetProperty("X").GetDouble()));

        var shown = b.Ask("EnsureMapViews", new { mapId });
        Assert.Equal(pinId, Str(Assert.Single(shown.GetProperty("Locations").EnumerateArray()), "Id"));
    }

    [Fact]
    public void TheCompassTurnSavesFromTheWholeMapThePageHolds()
    {
        // resetNorth and the scale calibration send back the map they loaded, pins and picture
        // fields and all, with one value changed.
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Compass");
        string mapId = Str(b.Ask("SaveMap", new { TimelineId = tlId, Name = "World" }).GetProperty("map"), "Id");
        b.Ask("SaveLocation", new { MapId = mapId, Name = "Harbour", X = 0.5, Y = 0.5 });
        var loaded = b.Ask("EnsureMapViews", new { mapId });

        Assert.Equal("ok", BridgeBench.Status(b.Ask("SaveMap", With(loaded, "NorthOffset", 45.0))));

        var map = b.Ask("EnsureMapViews", new { mapId });
        Assert.Equal(45.0, map.GetProperty("NorthOffset").GetDouble());
        Assert.Single(map.GetProperty("Locations").EnumerateArray());
    }

    [Fact]
    public void AMapThatIsGoneCannotBeShown()
    {
        using var b = new BridgeBench();
        var ex = Assert.Throws<InvalidOperationException>(() => b.Ask("EnsureMapViews", new { mapId = "gone" }));
        Assert.Contains("gone", ex.Message);
    }

    [Fact]
    public void APlaceKnowsWhatHappenedThereAndWhoWasPresent_AndDeletingItKeepsTheEvents()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Journeys");
        string mapId = Str(b.Ask("SaveMap", new { TimelineId = tlId, Name = "World" }).GetProperty("map"), "Id");
        string pinId = Str(b.Ask("SaveLocation", new { MapId = mapId, Name = "Ford", X = 0.1, Y = 0.1 })
            .GetProperty("location"), "Id");
        var who = CharacterRepoTests.MakeCharacter(tlId, "Wren");
        new CharacterRepo().SaveCharacter(who);
        string itemId = NewItem(tlId, "Crossing", pinId, who.Id);

        var there = Assert.Single(b.Ask("GetLocationItems", new { locationId = pinId }).EnumerateArray());
        Assert.Equal(itemId, Str(there, "Id"));

        var ev = Assert.Single(b.Ask("GetMapEvents", new { timelineId = tlId }).EnumerateArray());
        Assert.Equal((itemId, pinId, mapId), (Str(ev, "ItemId"), Str(ev, "LocationId"), Str(ev, "MapId")));
        Assert.Equal("Wren", Str(Assert.Single(ev.GetProperty("Cast").EnumerateArray()), "Name"));

        Assert.Equal("ok", BridgeBench.Status(b.Ask("DeleteLocation", new { locationId = pinId })));
        Assert.Empty(b.Ask("GetLocationItems", new { locationId = pinId }).EnumerateArray());
        Assert.Null(new ItemRepo().GetItemById(itemId).LocationId);
    }

    [Fact]
    public void DeletingAMapTakesItsOwnPinsWithIt()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Short-lived");
        string mapId = Str(b.Ask("SaveMap", new { TimelineId = tlId, Name = "Draft" }).GetProperty("map"), "Id");
        b.Ask("SaveLocation", new { MapId = mapId, Name = "Somewhere", X = 0.5, Y = 0.5 });

        Assert.Equal("ok", BridgeBench.Status(b.Ask("DeleteMap", new { mapId })));

        Assert.Empty(b.Ask("GetMaps", new { timelineId = tlId }).EnumerateArray());
        using var db = b.Db.OpenConnection();
        Assert.Equal(0, db.QuerySingle<int>("SELECT COUNT(*) FROM locations"));
    }

    [Fact]
    public void TheArchivePlaceBarRecoloursEveryTickedPin()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Colours");
        string mapId = Str(b.Ask("SaveMap", new { TimelineId = tlId, Name = "World" }).GetProperty("map"), "Id");
        string[] ids = new[] { "North", "South", "Untouched" }.Select(n =>
            Str(b.Ask("SaveLocation", new { MapId = mapId, Name = n, X = 0.5, Y = 0.5 }).GetProperty("location"), "Id"))
            .ToArray();

        var reply = b.Ask("BulkEditPlaces", new { ids = ids[..2], color = "#ff0000" });

        Assert.Equal(2, reply.GetProperty("affected").GetInt32());
        var pins = b.Ask("EnsureMapViews", new { mapId }).GetProperty("Locations").EnumerateArray()
            .ToDictionary(p => Str(p, "Name"), p => p.GetProperty("Color").GetString());
        Assert.Equal(("#ff0000", "#ff0000"), (pins["North"], pins["South"]));
        Assert.NotEqual("#ff0000", pins["Untouched"]);
    }

    [Fact]
    public void WhatTheMapSendsTheCastWindowArrivesUnchanged()
    {
        using var b = new BridgeBench();
        const string snapshot = """{"kind":"cast","year":1204,"rows":[{"name":"Wren","place":"Ford"}]}""";

        Assert.Equal("ok", BridgeBench.Status(b.Ask("MapCast", snapshot)));

        Assert.Equal(JsonNode.Parse(snapshot)!.ToJsonString(),
            JsonNode.Parse(Assert.Single(b.Pushed("MapCast")).GetRawText())!.ToJsonString());
    }

    // ── Sessions (the Archive's My work tab) ─────────────────────────────

    private static string Today => DateTime.Now.ToString("yyyy-MM-dd");

    /// <summary>Moves the open day <paramref name="daysAgo"/> back and reopens the timeline the
    /// way the page does, which seals it (see SessionChangesTests.CloseDay).</summary>
    private static string CloseDay(BridgeBench b, int tlId, int daysAgo)
    {
        string day = DateTime.Now.AddDays(-daysAgo).ToString("yyyy-MM-dd");
        using (var db = b.Db.OpenConnection())
            db.Execute("UPDATE session_days SET day = @day WHERE timeline_id = @tlId AND changes IS NULL",
                new { day, tlId });
        b.Ask("GetTimelineData", new { id = tlId });
        return day;
    }

    [Fact]
    public void MyWorkListsTheDays_CountsAChosenOne_PrunesAndMerges()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Diary");
        b.Ask("GetTimelineData", new { id = tlId });          // opening the timeline starts today

        NewItem(tlId, "Draft");
        string first = CloseDay(b, tlId, 3);
        CloseDay(b, tlId, 2);                                  // opened, nothing done
        NewItem(tlId, "Second");
        string last = CloseDay(b, tlId, 1);

        var history = b.Ask("GetSessionHistory", new { timelineId = tlId }).GetProperty("history");
        Assert.Equal("Diary", Str(history, "timelineTitle"));
        Assert.Equal(new[] { Today, last, first },
            history.GetProperty("days").EnumerateArray().Select(d => Str(d, "day")));
        Assert.True(history.GetProperty("days")[0].GetProperty("open").GetBoolean());
        Assert.Equal(1, history.GetProperty("emptyDays").GetInt32());

        var summary = b.Ask("GetSessionChanges", new { timelineId = tlId, days = new[] { last } })
            .GetProperty("summary");
        Assert.Equal(1, summary.GetProperty("added").GetInt32());
        Assert.Equal("Second", Str(Assert.Single(summary.GetProperty("entries").EnumerateArray()), "title"));
        // No days named is today's open session, which has nothing in it yet.
        Assert.Equal(0, b.Ask("GetSessionChanges", new { timelineId = tlId })
            .GetProperty("summary").GetProperty("added").GetInt32());

        Assert.Equal(1, b.Ask("PruneSessionDays", new { timelineId = tlId }).GetProperty("pruned").GetInt32());

        var merged = b.Ask("MergeSessionDays", new { timelineId = tlId, days = new[] { first, last } })
            .GetProperty("history").GetProperty("days").EnumerateArray().ToList();
        Assert.Equal(new[] { Today, last }, merged.Select(d => Str(d, "day")));
        Assert.Equal(2, merged[1].GetProperty("added").GetInt32());

        // Today is still being written to, so it cannot be folded into anything.
        Assert.Throws<InvalidOperationException>(() =>
            b.Ask("MergeSessionDays", new { timelineId = tlId, days = new[] { last, Today } }));
    }

    [Fact]
    public void AColleaguesChangesArePreviewedThenTakenOrKept()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Shared");
        string itemId = NewItem(tlId, "Before");
        b.Ask("GetTimelineData", new { id = tlId });
        using (var db = b.Db.OpenConnection())
            db.Execute("UPDATE items SET title = 'After' WHERE id = @itemId", new { itemId });
        string path = Path.Combine(b.Db.TempDir, "work.stlc");
        SessionChanges.Write(tlId, path);
        // Stand in for the copy receiving the file: the row is back the way it was.
        using (var db = b.Db.OpenConnection())
            db.Execute("UPDATE items SET title = 'Before' WHERE id = @itemId", new { itemId });

        var preview = b.Ask("PreviewSessionChanges", new { path }).GetProperty("preview");
        Assert.Equal((tlId, 1), (preview.GetProperty("targetTimelineId").GetInt32(), preview.GetProperty("changed").GetInt32()));
        var entry = Assert.Single(preview.GetProperty("entries").EnumerateArray());
        Assert.Equal((itemId, "update", "After"), (Str(entry, "id"), Str(entry, "op"), Str(entry.GetProperty("incoming"), "title")));

        var taken = b.Ask("ApplySessionChanges", new { path, decisions = new { } }).GetProperty("result");
        Assert.Equal(1, taken.GetProperty("applied").GetInt32());
        Assert.Equal("After", new ItemRepo().GetItemById(itemId).Title);

        using (var db = b.Db.OpenConnection())
            db.Execute("UPDATE items SET title = 'Mine' WHERE id = @itemId", new { itemId });
        var decisions = new Dictionary<string, string> { [itemId] = "local" };
        var kept = b.Ask("ApplySessionChanges", new { path, decisions }).GetProperty("result");
        Assert.Equal((0, 1), (kept.GetProperty("applied").GetInt32(), kept.GetProperty("kept").GetInt32()));
        Assert.Equal("Mine", new ItemRepo().GetItemById(itemId).Title);
    }

    // ── Layout presets (Timeline settings) ───────────────────────────────

    [Fact]
    public void ANewPresetCopiesTheOneItCameFrom_AndSavingItKeepsTheEdit()
    {
        using var b = new BridgeBench();
        var jade = b.Ask("GetLayoutSettingsById", new { id = "ls_jade" });

        var created = b.Ask("CreateLayoutPreset", new { name = "Mine", cloneFrom = "ls_jade" });
        string id = Str(created.GetProperty("preset"), "Id");
        Assert.Equal("Mine", Str(created.GetProperty("preset"), "Name"));
        var copy = created.GetProperty("layoutSettings");
        Assert.Equal(Str(jade, "TimelineEventTextColor"), Str(copy, "TimelineEventTextColor"));
        var listed = b.Ask("GetLayoutSettingsList").EnumerateArray().Single(p => Str(p, "Id") == id);
        Assert.False(listed.GetProperty("IsBuiltin").GetBoolean());

        b.Ask("SaveLayoutSettings", With(copy, "TimelineEventTextColor", "#123456"));
        Assert.Equal("#123456", Str(b.Ask("GetLayoutSettingsById", new { id }), "TimelineEventTextColor"));

        // Reset is for the presets that ship with the app; a writer's own is left as it is.
        Assert.Equal("#123456", Str(b.Ask("ResetLayoutPreset", new { id }).GetProperty("layoutSettings"), "TimelineEventTextColor"));
    }

    [Fact]
    public void ResettingABuiltinPresetUndoesTheEdit()
    {
        using var b = new BridgeBench();
        var jade = b.Ask("GetLayoutSettingsById", new { id = "ls_jade" });
        b.Ask("SaveLayoutSettings", With(jade, "TimelineEventTextColor", "#123456"));

        var reset = b.Ask("ResetLayoutPreset", new { id = "ls_jade" }).GetProperty("layoutSettings");

        Assert.Equal(Str(jade, "TimelineEventTextColor"), Str(reset, "TimelineEventTextColor"));
    }

    [Fact]
    public void APresetThatIsGoneLoadsAsNothing()
    {
        using var b = new BridgeBench();
        Assert.Equal(JsonValueKind.Null, b.Ask("GetLayoutSettingsById", new { id = "deleted-preset" }).ValueKind);
    }

    // ── Calendars ────────────────────────────────────────────────────────

    /// <summary>CalendarApp's buildPayload() for a calendar opened as new: both ids made by the page.</summary>
    private static object CalendarEditorPayload(string id, string lodId, string name) => new
    {
        Id = id, Name = name, ShortName = "ER", AlternateName = "", NameBefore0 = "BF", NameAfter0 = "AF",
        LodProfileId = lodId,
        YearDefinition = """{"length":400,"months":[{"name":"First","length":200},{"name":"Second","length":200}]}""",
        LodProfile = new { Id = lodId, Name = name + " levels",
            Profile = """[{"index":0,"formatKey":"YEARS","stepFraction":1}]""" },
    };

    [Fact]
    public void TheCalendarEditorSavesANewCalendarWithItsLevels_AndDeletingItMovesItsTimelines()
    {
        using var b = new BridgeBench();
        string calId = Guid.NewGuid().ToString(), lodId = Guid.NewGuid().ToString();

        Assert.Equal("ok", BridgeBench.Status(b.Ask("SaveCalendar", CalendarEditorPayload(calId, lodId, "Elven"))));

        var cal = b.Ask("GetCalendarById", new { id = calId });
        Assert.Equal("Elven", Str(cal, "Name"));
        Assert.Contains("YEARS", Str(cal.GetProperty("LodProfile"), "Profile"));

        // The landing page's new-timeline form names the calendar to start on.
        int tlId = b.Ask("CreateProject", new { title = "Elven years", author = "", calendarId = calId }).GetInt32();
        Assert.Equal(calId, new TimelineRepo().GetTimelineById(tlId).CalendarId);
        var row = b.Ask("GetCalendarList").EnumerateArray().Single(c => Str(c, "Id") == calId);
        Assert.Equal(1, row.GetProperty("UsageCount").GetInt32());

        Assert.Equal(1, b.Ask("DeleteCalendar", new { id = calId }).GetProperty("reassigned").GetInt32());
        Assert.Equal(CalendarRepo.DefaultCalendarId, Str(b.Ask("GetTimelineCalendar", new { timelineId = tlId }), "Id"));
        Assert.Throws<InvalidOperationException>(() => b.Ask("DeleteCalendar", new { id = CalendarRepo.DefaultCalendarId }));
    }

    [Fact]
    public void ACalendarFileImportsUnderANewId_AndSaysWhenTheNameIsTaken()
    {
        using var b = new BridgeBench();
        string calId = Guid.NewGuid().ToString();
        b.Ask("SaveCalendar", CalendarEditorPayload(calId, Guid.NewGuid().ToString(), "Elven"));
        string path = Path.Combine(b.Db.TempDir, "elven.json");
        File.WriteAllText(path, CalendarExporter.ToJson(new CalendarRepo().GetCalendarById(calId)));

        var reply = b.Ask("ImportCalendarFile", new { path });

        Assert.Equal("ok", BridgeBench.Status(reply));
        Assert.NotEqual(calId, Str(reply, "calendarId"));
        Assert.Equal("Elven", Str(reply, "name"));
        Assert.True(reply.GetProperty("nameCollision").GetBoolean());
    }

    // ── The app's own settings ───────────────────────────────────────────

    [Fact]
    public void SettingsTogglesAreWrittenToTheConfigFile()
    {
        using var b = new BridgeBench();
        var cfg = AppConfig.Instance;
        var before = (cfg.PerformantPanning, cfg.ShowAchievementPopups, cfg.AchievementSound, cfg.BackupInterval, cfg.SkippedVersion);
        try
        {
            b.Ask("SavePerformantPanning", new { value = !before.PerformantPanning });
            b.Ask("SaveNotificationSettings", new { showAchievementPopups = false, achievementSound = false });
            b.Ask("SaveBackupSettings", new { interval = "weekly" });
            b.Ask("SkipVersion", new { version = "9.9.9" });

            var saved = JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(AppConfig.ConfigPath))!;
            Assert.Equal(!before.PerformantPanning, saved.PerformantPanning);
            Assert.Equal((false, false), (saved.ShowAchievementPopups, saved.AchievementSound));
            Assert.Equal(("weekly", "9.9.9"), (saved.BackupInterval, saved.SkippedVersion));
            Assert.Equal("weekly", Str(b.Ask("GetBackupSettings"), "interval"));

            // Only what was sent changes: a toggle the page left out stays where it was.
            b.Ask("SaveNotificationSettings", new { achievementSound = true });
            Assert.Equal((false, true), (cfg.ShowAchievementPopups, cfg.AchievementSound));
        }
        finally
        {
            (cfg.PerformantPanning, cfg.ShowAchievementPopups, cfg.AchievementSound, cfg.BackupInterval, cfg.SkippedVersion) = before;
        }
    }

    [Fact]
    public void ABackupMadeFromSettingsIsListedThere()
    {
        using var b = new BridgeBench();
        var settings = b.Ask("GetBackupSettings");
        Assert.Equal(Path.Combine(b.Db.TempDir, "backups"), Str(settings, "backupsFolder"));
        Assert.Empty(settings.GetProperty("recentBackups").EnumerateArray());

        string path = Str(b.Ask("CreateBackup", new { includeMedia = false }), "path");

        Assert.True(File.Exists(path));
        var listed = Assert.Single(b.Ask("GetBackupSettings").GetProperty("recentBackups").EnumerateArray());
        Assert.Equal((path, false), (Str(listed, "FullPath"), listed.GetProperty("HasMedia").GetBoolean()));
    }

    [Fact]
    public void ChoosingADataFolderStartsADatabaseThere_OrOpensTheOneAlreadyThere()
    {
        using var b = new BridgeBench();
        string other = Path.Combine(b.Db.TempDir, "elsewhere");
        try
        {
            var first = b.Ask("SetDataRoot", new { path = "  " + other + "  " });
            Assert.Equal((other, true), (Str(first, "path"), first.GetProperty("isNewDb").GetBoolean()));
            Assert.True(File.Exists(Path.Combine(other, "timeline.sqlite")));

            Assert.False(b.Ask("SetDataRoot", new { path = other }).GetProperty("isNewDb").GetBoolean());
            Assert.Throws<ArgumentException>(() => b.Ask("SetDataRoot", new { path = " " }));
        }
        finally
        {
            AppConfig.Instance.DataRoot = b.Db.TempDir;
            SqliteConnection.ClearAllPools();
        }
    }

    [Fact]
    public void MovingTheDataFolderTakesThePicturesWithIt()
    {
        // The database half is DataActionsTests' MoveDataFolderYes…; this is the Media copy.
        using var b = new BridgeBench();
        string media = AppConfig.Instance.GetMediaFolder();
        Directory.CreateDirectory(Path.Combine(media, "thumbs"));
        File.WriteAllText(Path.Combine(media, "map.png"), "picture");
        File.WriteAllText(Path.Combine(media, "thumbs", "map.png"), "thumb");
        string other = Path.Combine(Path.GetTempPath(), "StoryTimelineTests_media_" + Guid.NewGuid());
        try
        {
            Assert.Equal("ok", BridgeBench.Status(b.Ask("MoveDataFolder", new { path = other })));

            Assert.Equal("picture", File.ReadAllText(Path.Combine(other, "Media", "map.png")));
            Assert.Equal("thumb", File.ReadAllText(Path.Combine(other, "Media", "thumbs", "map.png")));
        }
        finally
        {
            AppConfig.Instance.DataRoot = b.Db.TempDir;
            SqliteConnection.ClearAllPools();
            if (Directory.Exists(other)) Directory.Delete(other, recursive: true);
        }
    }

    /// <summary>CheckForUpdates answers from a background task, so this waits for the reply.
    /// The release comes from a stub: a test has no business calling GitHub.</summary>
    private static JsonElement CheckForUpdates(BridgeBench b, HttpResponseMessage answer)
    {
        var saved = UpdateChecker._http;
        UpdateChecker._http = new HttpClient(new StubHandler(answer));
        try
        {
            Assert.True(b.Data.TryHandle(JsonSerializer.Deserialize<BridgeMessage>(
                """{"action":"CheckForUpdates","payload":{},"messageId":7}""")!));
            Assert.True(SpinWait.SpinUntil(() => b.Replies.Posted.Count > 0, 5000));
            return b.Replies.LastPayload;
        }
        finally
        {
            UpdateChecker._http = saved;
            UpdateChecker.ResetSession();
        }
    }

    private sealed class StubHandler(HttpResponseMessage answer) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            => Task.FromResult(answer);
    }

    [Fact]
    public void CheckingForUpdatesFromSettingsOffersANewerRelease_OrSaysWhyItCouldNot()
    {
        using var b = new BridgeBench();
        var cfg = AppConfig.Instance;
        var before = (cfg.LastUpdateCheck, cfg.SkippedVersion);
        try
        {
            // Asked for by hand, a skipped version is still offered.
            cfg.SkippedVersion = "99.0.0";
            var offer = CheckForUpdates(b, new HttpResponseMessage(System.Net.HttpStatusCode.OK)
            {
                Content = new StringContent("""{"tag_name":"v99.0.0","html_url":"https://example.test/r","body":"Notes"}"""),
            });
            Assert.True(offer.GetProperty("updateAvailable").GetBoolean());
            Assert.Equal(("99.0.0", "https://example.test/r", "Notes"), (Str(offer, "version"), Str(offer, "url"), Str(offer, "notes")));

            b.Replies.Posted.Clear();
            var current = CheckForUpdates(b, new HttpResponseMessage(System.Net.HttpStatusCode.OK)
            {
                Content = new StringContent("""{"tag_name":"v0.0.1","html_url":"https://example.test/old"}"""),
            });
            Assert.Equal("ok", BridgeBench.Status(current));
            Assert.False(current.GetProperty("updateAvailable").GetBoolean());

            b.Replies.Posted.Clear();
            var failed = CheckForUpdates(b, new HttpResponseMessage(System.Net.HttpStatusCode.InternalServerError));
            Assert.Equal("error", BridgeBench.Status(failed));
            Assert.Contains("500", Str(failed, "message"));
        }
        finally { (cfg.LastUpdateCheck, cfg.SkippedVersion) = before; }
    }

    [Fact]
    public void AThemeChangeReachesTheHostAndEveryOpenPage()
    {
        using var b = new BridgeBench();
        var cfg = AppConfig.Instance;
        var before = (cfg.ChromeTheme, cfg.ThemeInitialized);
        bool hostTold = false;
        b.Data.OnChromeThemeApplied = () => hostTold = true;
        try
        {
            var theme = JsonSerializer.SerializeToElement(cfg.ChromeTheme);
            Assert.Equal("ok", BridgeBench.Status(b.Ask("SaveChromeTheme", With(theme, "tbText", "#abcdef"))));

            Assert.True(hostTold);
            Assert.Equal("#abcdef", cfg.ChromeTheme.TbText);
            Assert.Equal("#abcdef", Str(Assert.Single(b.Pushed("ChromeThemeChanged")), "tbText"));
            Assert.Equal("error", BridgeBench.Status(b.Ask("SaveChromeTheme", "null")));
        }
        finally { (cfg.ChromeTheme, cfg.ThemeInitialized) = before; }
    }

    [Fact]
    public void TheDevPanelListsAchievementsAndATriggeredOnePopsUpOnEveryPage()
    {
        using var b = new BridgeBench();
        StatsDbInitializer.Initialize();
        var keys = b.Ask("ListAchievementKeys").EnumerateArray().ToList();
        Assert.NotEmpty(keys);
        string key = Str(keys[0], "key");
        Assert.NotEmpty(Str(keys[0], "title"));

        Assert.Equal("ok", BridgeBench.Status(b.Ask("TriggerTestAchievement", new { key })));

        // The popup is raised off the bridge thread, so it lands a moment after the reply.
        Assert.True(SpinWait.SpinUntil(() => b.Pushed("AchievementUnlocked").Count > 0, 5000));
        Assert.Equal(key, Str(b.Pushed("AchievementUnlocked")[0], "achievementKey"));
    }

    // ── Imports ──────────────────────────────────────────────────────────

    private static void DropTimeline(BridgeBench b, int tlId)
    {
        using var db = b.Db.OpenConnection();
        db.Execute("PRAGMA foreign_keys = ON; DELETE FROM timelines WHERE id = @tlId", new { tlId });
    }

    [Fact]
    public void ABackupIsPreviewedThenImported()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Restored");
        NewItem(tlId, "Kept");
        string path = BackupService.CreateBackup(includeMedia: false);
        DropTimeline(b, tlId);

        var preview = b.Ask("PreviewImportDb", new { path }).GetProperty("preview");
        Assert.Equal(path, Str(preview, "sourcePath"));
        Assert.True(preview.GetProperty("isV2").GetBoolean());
        Assert.Equal((1, 1), (preview.GetProperty("timelineCount").GetInt32(), preview.GetProperty("itemCount").GetInt32()));

        var done = b.Ask("ExecuteImportDB", new { path });
        Assert.Equal("ok", BridgeBench.Status(done));
        Assert.Equal(0, done.GetProperty("skipped").GetInt32());
        Assert.Equal(Logger.LogPath, Str(done, "logPath"));
        Assert.Equal("Restored", new TimelineRepo().GetTimelineById(tlId).Title);
    }

    [Fact]
    public void ABackupFromANewerAppIsRefusedAndTheHostIsAskedToReportIt()
    {
        using var b = new BridgeBench();
        new TimelineRepo().CreateTimeline("Future");
        string path = BackupService.CreateBackup(includeMedia: false);
        using (var bk = new SqliteConnection($"Data Source={path};Pooling=False"))
        {
            bk.Open();
            bk.Execute("PRAGMA user_version = 9999");
        }
        Exception? reported = null;
        b.Data.OnImportMigrationFailed = ex => reported = ex;

        var reply = b.Ask("ExecuteImportDB", new { path });

        Assert.Equal("error", BridgeBench.Status(reply));
        Assert.Contains("newer version", Str(reply, "message"));
        Assert.True(reply.GetProperty("reported").GetBoolean());
        Assert.IsType<MigrationException>(reported);
    }

    [Fact]
    public void AnExportedTimelineIsPreviewedThenImported()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Travelling");
        NewItem(tlId, "Packed");
        string path = Path.Combine(b.Db.TempDir, "travelling.stlm");
        TimelineExporter.ExportToZip(tlId, path, includeIds: true, includeMedia: false);
        DropTimeline(b, tlId);

        var preview = b.Ask("PreviewTimelineImport", new { path }).GetProperty("preview");
        Assert.Equal(("Travelling", 1), (Str(preview, "timelineTitle"), preview.GetProperty("itemCount").GetInt32()));
        Assert.False(preview.GetProperty("hasConflict").GetBoolean());

        Assert.Equal("ok", BridgeBench.Status(b.Ask("ImportTimeline", new { path })));
        Assert.Equal("Travelling", new TimelineRepo().GetTimelineById(tlId).Title);
    }

    [Theory]
    [InlineData("PreviewImportDb")]
    [InlineData("ExecuteImportDB")]
    [InlineData("PreviewTimelineImport")]
    [InlineData("ImportCalendarFile")]
    [InlineData("PreviewSessionChanges")]
    [InlineData("ApplySessionChanges")]
    public void AnImportOfAFileThatIsNotThereSaysSoBeforeTouchingAnything(string action)
    {
        using var b = new BridgeBench();
        Assert.Throws<FileNotFoundException>(() => b.Ask(action, new { path = Path.Combine(b.Db.TempDir, "moved.file") }));
        Assert.Throws<ArgumentException>(() => b.Ask(action, new { path = "" }));
        Assert.Empty(b.Replies.Posted);
    }
}
