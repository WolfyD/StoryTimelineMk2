using System.Text.Json;
using StoryTimelineMk2.Database;

namespace StoryTimelineMk2.Tests.Bridge;

/// <summary>
/// The timeline window's actions through the bridge, with the payloads the page sends: the
/// timeline itself, its items, notes, hidden years and tags, and the settings that ride on it.
/// What each repo does with the data is the repo tests' job; these check the wire — the keys the
/// page reads back and the pushes the other windows listen for.
/// </summary>
[Collection("Database")]
public class DataActionsTimelineTests
{
    /// <summary>The edit window's flow: ask for a blank item, fill it in, save it.</summary>
    private static string NewItem(BridgeBench b, int tlId, string title, int year = 1200, string[]? tags = null)
    {
        var blank = b.Ask("GetItemForEdit", new { timelineId = tlId, itemId = (string?)null, typeId = 1 });
        var item = JsonSerializer.Deserialize<Dictionary<string, object?>>(blank.GetProperty("Item").GetRawText())!;
        item["Title"] = title;
        item["Year"] = year; item["EndYear"] = year;
        item["AbsoluteStart"] = (double)year; item["AbsoluteEnd"] = (double)year;
        var saved = b.Ask("SaveItem", new
        {
            item, tagNames = tags ?? [], characterAppearances = Array.Empty<object>(),
            storyRefs = Array.Empty<string>(), chapterRefs = Array.Empty<string>(),
        });
        Assert.Equal("ok", BridgeBench.Status(saved));
        return saved.GetProperty("itemId").GetString()!;
    }

    // ── The timeline ─────────────────────────────────────────────────────

    [Fact]
    public void ANewItemStartsWithTheTimelinesDefaultsAndSavesToEveryOpenPage()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Defaults");
        b.Ask("SetMiscSetting", new { key = "default_lod_mask", value = "12", timelineId = tlId });

        var blank = b.Ask("GetItemForEdit", new { timelineId = tlId, itemId = (string?)null, typeId = 2 });
        var item = blank.GetProperty("Item");
        Assert.Equal(2, item.GetProperty("TypeId").GetInt32());
        Assert.Equal(12, item.GetProperty("LodVisibilityMask").GetInt32());
        foreach (string key in new[] { "Tags", "Characters", "Dismissals", "StoryRefs", "ChapterRefs", "Pictures" })
            Assert.Equal(JsonValueKind.Array, blank.GetProperty(key).ValueKind);
        Assert.NotEqual(JsonValueKind.Null, blank.GetProperty("Calendar").ValueKind);

        string id = NewItem(b, tlId, "The siege", tags: ["war"]);
        var push = Assert.Single(b.Pushed("ItemSaved"));
        Assert.Equal(id, push.GetProperty("Item").GetProperty("Id").GetString());
        Assert.Equal("war", Assert.Single(push.GetProperty("Tags").EnumerateArray()).GetProperty("TagName").GetString());
        foreach (string key in new[] { "Characters", "StoryRefs" })
            Assert.Equal(JsonValueKind.Array, push.GetProperty(key).ValueKind);
        Assert.False(push.GetProperty("HasPicture").GetBoolean());
    }

    [Fact]
    public void EditingAnItemThatWasDeletedMeanwhileSaysSo()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Gone");

        var reply = b.Ask("GetItemForEdit", new { timelineId = tlId, itemId = "no-such-item", typeId = 1 });

        Assert.Equal("error", BridgeBench.Status(reply));
        Assert.Contains("no-such-item", reply.GetProperty("message").GetString());
    }

    [Fact]
    public void TheTimelineLoadCarriesEverythingTheCanvasDraws()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Loaded");
        string id = NewItem(b, tlId, "Coronation", tags: ["court"]);

        var full = b.Ask("GetTimelineData", new { id = tlId });

        Assert.Equal(tlId, full.GetProperty("Project").GetProperty("Id").GetInt32());
        Assert.Equal(id, Assert.Single(full.GetProperty("Items").EnumerateArray()).GetProperty("Id").GetString());
        Assert.Single(full.GetProperty("ItemTags").EnumerateArray());
        foreach (string key in new[] { "Notes", "HiddenRanges", "ItemCharacters", "Characters", "ItemStoryRefs", "ItemsWithPictures" })
            Assert.Equal(JsonValueKind.Array, full.GetProperty(key).ValueKind);
    }

    [Fact]
    public void ATimelineIdThatIsNotAWholeNumberLoadsNothing()
    {
        using var b = new BridgeBench();
        Assert.Equal(JsonValueKind.Null, b.Ask("GetTimelineData", new { id = 2.5 }).ValueKind);
    }

    [Fact]
    public void ATimelineWithoutATitleIsNotCreated()
    {
        using var b = new BridgeBench();
        Assert.Equal(-1, b.Ask("CreateProject", new { title = "", author = "", calendarId = (string?)null }).GetInt32());
        Assert.Empty(new TimelineRepo().GetAll());
    }

    [Fact]
    public void TheTimelineInfoDialogSavesAndDuplicatesAndDeletes()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Before");
        NewItem(b, tlId, "Kept in the copy");

        Assert.Equal("ok", BridgeBench.Status(b.Ask("SaveTimelineInfo", new
        {
            id = tlId, title = "After", author = "Ann", description = "d", startYear = -40, color = "#123456",
        })));
        var info = new TimelineRepo().GetTimelineById(tlId);
        Assert.Equal(("After", "Ann", -40), (info.Title, info.Author, info.StartYear));

        var copy = b.Ask("DuplicateTimeline", new { id = tlId, newTitle = "After (copy)" });
        int copyId = copy.GetProperty("newId").GetInt32();
        Assert.Equal("After (copy)", new TimelineRepo().GetTimelineById(copyId).Title);
        Assert.Single(new ItemRepo().GetItemsByTimeline(copyId));

        Assert.Equal("ok", BridgeBench.Status(b.Ask("DeleteTimeline", new { id = tlId })));
        Assert.DoesNotContain(new TimelineRepo().GetAll(), t => t.Id == tlId);
    }

    // ── Items ────────────────────────────────────────────────────────────

    [Fact]
    public void DeletingAnItemTellsEveryPage()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Delete");
        string id = NewItem(b, tlId, "Doomed");

        Assert.Equal("ok", BridgeBench.Status(b.Ask("DeleteItem", new { itemId = id })));

        Assert.Null(new ItemRepo().GetItemById(id));
        Assert.Equal(id, Assert.Single(b.Pushed("ItemDeleted")).GetProperty("ItemId").GetString());
    }

    [Fact]
    public void TheYearCalendarGetsThatYearsItemsOnly()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Years");
        string inYear = NewItem(b, tlId, "In", year: 1300);
        NewItem(b, tlId, "Out", year: 1301);

        var items = b.Ask("GetItemsForYear", new { timelineId = tlId, year = 1300 }).GetProperty("items");

        Assert.Equal(inYear, Assert.Single(items.EnumerateArray()).GetProperty("Id").GetString());
    }

    [Fact]
    public void ShiftingMovesEveryItem_AndAZeroShiftTouchesNothing()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Shift");
        string id = NewItem(b, tlId, "Moved", year: 100);

        Assert.Equal(0, b.Ask("ShiftTimelineItems", new { timelineId = tlId, delta = 0 }).GetProperty("affected").GetInt32());
        Assert.Equal(1, b.Ask("ShiftTimelineItems", new { timelineId = tlId, delta = 25 }).GetProperty("affected").GetInt32());

        Assert.Equal(125, new ItemRepo().GetItemById(id).Year);
    }

    [Fact]
    public void TheVisibilityDialogSetsEveryItemsMask()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Mask");
        string id = NewItem(b, tlId, "Masked");

        var reply = b.Ask("SetTimelineItemsLodMask", new { timelineId = tlId, mask = 7 });

        Assert.Equal(1, reply.GetProperty("affected").GetInt32());
        Assert.Equal(7, new ItemRepo().GetItemById(id).LodVisibilityMask);
    }

    [Fact]
    public void ABulkEditPushesEveryItemItChanged()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Bulk");
        string a = NewItem(b, tlId, "A"), c = NewItem(b, tlId, "C");
        b.Pages.Posted.Clear();

        var reply = b.Ask("BulkEditItems", new { ids = new[] { a, c }, importance = 9 });

        Assert.Equal(2, reply.GetProperty("affected").GetInt32());
        Assert.Equal(new[] { a, c }, b.Pushed("ItemSaved").Select(p => p.GetProperty("Item").GetProperty("Id").GetString()));
        Assert.Equal(9, new ItemRepo().GetItemById(c).Importance);
    }

    // ── Notes and hidden years ───────────────────────────────────────────

    [Fact]
    public void ANoteFromTheNotesPanelSavesAndReachesTheOtherWindows()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Notes");
        // TimelineNotesPanel's new note, as it builds it: the id is made in the page.
        var note = new
        {
            Id = Guid.NewGuid().ToString(), NoteContents = "Check the dates", ConnectedItemId = "",
            TimelineId = tlId, NearestYear = 1200, AbsoluteTime = 1200.5, UpdatedAt = DateTime.UtcNow.ToString("O"),
        };

        Assert.Equal(note.Id, b.Ask("SaveNote", note).GetProperty("noteId").GetString());
        Assert.Equal("Check the dates", Assert.Single(b.Pushed("NoteSaved")).GetProperty("NoteContents").GetString());

        Assert.Equal("ok", BridgeBench.Status(b.Ask("DeleteNote", new { noteId = note.Id })));
        Assert.Equal(note.Id, Assert.Single(b.Pushed("NoteDeleted")).GetProperty("NoteId").GetString());
        Assert.Empty(new NoteRepo().GetTimelineNotes(tlId));
    }

    [Fact]
    public void HiddenYearsSaveAndEveryPageTakesTheNewList()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Hidden");

        // HiddenRangesModal sends no id for a new range, and null for an empty label.
        var range = b.Ask("SaveHiddenRange", new { timelineId = tlId, startYear = 10, endYear = 20, label = (string?)null })
            .GetProperty("range");
        int id = range.GetProperty("Id").GetInt32();
        Assert.True(id > 0);
        var push = Assert.Single(b.Pushed("HiddenRangesChanged"));
        Assert.Equal(tlId, push.GetProperty("TimelineId").GetInt32());
        Assert.Equal(id, Assert.Single(push.GetProperty("Ranges").EnumerateArray()).GetProperty("Id").GetInt32());

        b.Ask("SaveHiddenRange", new { timelineId = tlId, startYear = 10, endYear = 30, label = "Gap", id });
        Assert.Equal(30, Assert.Single(new HiddenRangeRepo().GetByTimeline(tlId)).EndYear);

        b.Ask("DeleteHiddenRange", new { id });
        Assert.Equal(0, b.Pushed("HiddenRangesChanged")[^1].GetProperty("Ranges").GetArrayLength());
    }

    [Fact]
    public void DeletingAHiddenRangeThatIsAlreadyGoneStaysQuiet()
    {
        using var b = new BridgeBench();
        Assert.Equal("ok", BridgeBench.Status(b.Ask("DeleteHiddenRange", new { id = 999 })));
        Assert.Empty(b.Pushed("HiddenRangesChanged"));
    }

    // ── Tags ─────────────────────────────────────────────────────────────

    [Fact]
    public void TheTagManagerRenamesMergesAndDeletes_AndEveryPageFollows()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Tags");
        NewItem(b, tlId, "One", tags: ["war", "seige"]);
        NewItem(b, tlId, "Two", tags: ["war"]);

        var list = b.Ask("GetTagList").EnumerateArray().ToDictionary(t => t.GetProperty("Name").GetString()!);
        Assert.Equal(2, list["war"].GetProperty("UsageCount").GetInt32());
        int war = list["war"].GetProperty("Id").GetInt32(), seige = list["seige"].GetProperty("Id").GetInt32();

        Assert.Equal("war", b.Ask("GetTopTags", new { timelineId = tlId, limit = 1 })
            .EnumerateArray().Single().GetProperty("Name").GetString());
        Assert.Equal(seige, Assert.Single(b.Ask("SearchTags", new { query = "sei" }).EnumerateArray()).GetProperty("Id").GetInt32());

        b.Ask("RenameTag", new { id = seige, name = "siege" });
        var renamed = b.Pushed("TagsChanged")[^1];
        Assert.Equal(seige, renamed.GetProperty("Id").GetInt32());
        Assert.Equal("siege", renamed.GetProperty("Into").GetProperty("TagName").GetString());

        b.Ask("MergeTag", new { fromId = seige, intoId = war });
        var merged = b.Pushed("TagsChanged")[^1];
        Assert.Equal((seige, war), (merged.GetProperty("Id").GetInt32(), merged.GetProperty("Into").GetProperty("TagId").GetInt32()));

        Assert.Equal(2, b.Ask("DeleteTag", new { id = war }).GetProperty("unlinked").GetInt32());
        Assert.Equal(JsonValueKind.Null, b.Pushed("TagsChanged")[^1].GetProperty("Into").ValueKind);
        Assert.Equal(0, b.Ask("GetTagList").GetArrayLength());
    }

    // ── Settings that ride on the timeline ───────────────────────────────

    [Fact]
    public void TimelineSettingsSaveWhatTheyNameAndHandTheRestToTheHost()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Settings");
        SettingsItem? applied = null;
        b.Data.OnSettingsApplied = s => applied = s;

        Assert.Equal("ok", BridgeBench.Status(b.Ask("SaveSettings", new
        {
            timelineId = tlId, layoutPresetId = "ls_jade", pixelsPerSubtick = 40, showGuides = true, displayRadius = 3,
            isFullscreen = true, useCustomScaling = true, customScale = 1.25, panSpeedMultiplier = 2.0,
            panDeadzone = 4, keyboardPanSpeed = 1.5, defaultItemColor = "#abcdef", headerMode = 2,
        })));

        var saved = new SettingsRepo().GetOrCreateSettings(tlId);
        Assert.Equal((40, true, 3, true, 1.25f, "#abcdef", 2),
            (saved.PixelsPerSubtick, saved.ShowGuides, saved.DisplayRadius, saved.IsFullscreen, saved.CustomScale, saved.DefaultItemColor, saved.HeaderMode));
        Assert.Equal("ls_jade", new TimelineRepo().GetTimelineById(tlId).LayoutSettings.Id);
        Assert.True(applied!.IsFullscreen);
    }

    [Fact]
    public void TheFullscreenAndScalingKeysFlipTheSettingWithoutAReply()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Toggles");
        var applied = new List<SettingsItem>();
        b.Data.OnSettingsApplied = applied.Add;

        b.Send("ToggleFullscreen", new { timelineId = tlId });
        b.Send("ToggleCustomScaling", new { timelineId = tlId });
        b.Send("ToggleFullscreen", new { timelineId = 0 });   // a page with no timeline: nothing to flip

        var saved = new SettingsRepo().GetOrCreateSettings(tlId);
        Assert.True(saved.IsFullscreen);
        Assert.True(saved.UseCustomScaling);
        Assert.Equal(2, applied.Count);
        Assert.Empty(b.Replies.Posted);
    }

    [Fact]
    public void MinimisingTheTimelineIsRemembered()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Minimised");
        b.Ask("SaveTimelineMinimised", new { timelineId = tlId, minimised = true });
        Assert.True(new SettingsRepo().GetOrCreateSettings(tlId).TimelineMinimised);
    }

    [Fact]
    public void AMiscSettingIsPerTimeline_AndAnUnsetOneComesBackEmpty()
    {
        using var b = new BridgeBench();
        b.Ask("SetMiscSetting", new { key = "k", value = "one", timelineId = 1 });
        b.Ask("SetMiscSetting", new { key = "k", value = "two", timelineId = 2 });

        Assert.Equal("one", b.Ask("GetMiscSetting", new { key = "k", timelineId = 1 }).GetProperty("value").GetString());
        Assert.Equal("two", b.Ask("GetMiscSetting", new { key = "k", timelineId = 2 }).GetProperty("value").GetString());
        var unset = b.Ask("GetMiscSetting", new { key = "never" }).GetProperty("value");
        Assert.True(unset.ValueKind == JsonValueKind.Null || unset.GetString() == "");
    }

    [Fact]
    public void FilterRulesAndPresetsRoundTrip()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Filters");
        var rule = new { Id = "r1", TimelineId = tlId, Dimension = "tag", ParamsJson = "{}", Label = "War", State = "include", SortOrder = 0 };
        var preset = new { Id = "p1", Name = "Battles", RulesJson = "[]", AndMode = 1, CreatedAt = "2026-11-24" };

        b.Ask("SaveFilterRule", rule);
        b.Ask("SaveFilterPreset", preset);
        Assert.Equal("include", Assert.Single(b.Ask("GetFilterRules", new { timelineId = tlId }).GetProperty("rules").EnumerateArray())
            .GetProperty("State").GetString());
        Assert.Equal("Battles", Assert.Single(b.Ask("GetFilterPresets").GetProperty("presets").EnumerateArray())
            .GetProperty("Name").GetString());

        b.Ask("DeleteFilterRule", new { id = "r1" });
        b.Ask("DeleteFilterPreset", new { id = "p1" });
        Assert.Equal(0, b.Ask("GetFilterRules", new { timelineId = tlId }).GetProperty("rules").GetArrayLength());
        Assert.Equal(0, b.Ask("GetFilterPresets").GetProperty("presets").GetArrayLength());
    }

    [Fact]
    public void AFrontendErrorIsLoggedAndTheReplyNamesTheLog()
    {
        using var b = new BridgeBench();
        var reply = b.Ask("LogFrontendError", new { context = "Test", message = "boom", stack = 42 });   // a stack that is not text
        Assert.Equal("ok", BridgeBench.Status(reply));
        Assert.Equal(Logger.LogPath, reply.GetProperty("logPath").GetString());
    }
}
