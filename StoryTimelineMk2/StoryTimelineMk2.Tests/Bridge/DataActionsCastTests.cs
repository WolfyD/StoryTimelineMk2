using System.Text.Json;
using StoryTimelineMk2.Database;
using StoryTimelineMk2.Tests.Database;

namespace StoryTimelineMk2.Tests.Bridge;

/// <summary>
/// The characters, relations, Archive and picture actions through the bridge, with the payloads the
/// pages send. Run with the other DataActions groups (`FullyQualifiedName~Bridge`) after touching
/// CharacterRepo, StoryRepo, BookRepo, MediaRepo or a page that calls them.
/// </summary>
[Collection("Database")]
public class DataActionsCastTests
{
    /// <summary>blankCharacter() in characterItems.ts, field for field.</summary>
    private static Dictionary<string, object?> BlankCharacter(int timelineId) => new()
    {
        ["Id"] = Guid.NewGuid().ToString(), ["Name"] = "", ["FirstName"] = "", ["LastName"] = "",
        ["Nicknames"] = null, ["Aliases"] = null, ["Race"] = null, ["Faction"] = null, ["Description"] = null, ["Notes"] = null,
        ["BirthYear"] = null, ["BirthDate"] = null, ["BirthAlternativeYear"] = null,
        ["DeathYear"] = null, ["DeathDate"] = null, ["DeathAlternativeYear"] = null,
        ["BirthGranularity"] = 3, ["DeathGranularity"] = 3, ["AbsoluteStart"] = null, ["AbsoluteEnd"] = null,
        ["Color"] = "#6366f1", ["Importance"] = 5, ["PortraitPictureId"] = null, ["PortraitPath"] = null,
        ["State"] = null, ["Gender"] = null, ["ShowOnTimeline"] = false, ["UseHighlightColor"] = false,
        ["BirthItemId"] = null, ["DeathItemId"] = null, ["Shared"] = false, ["TimelineId"] = timelineId,
    };

    private static string NewCharacter(BridgeBench b, int tlId, string name)
    {
        var c = BlankCharacter(tlId);
        c["Name"] = name;
        return b.Ask("SaveCharacter", c).GetProperty("character").GetProperty("Id").GetString()!;
    }

    private static string NewItem(int tlId, string title = "Event")
    {
        var item = CharacterRepoTests.MakeGeneratedItem(Guid.NewGuid().ToString(), tlId);
        item.TypeId = 1;
        item.Title = title;
        return new ItemRepo().SaveItemFull(item, [], [], [], []);
    }

    // ── Characters ───────────────────────────────────────────────────────

    [Fact]
    public void ACharacterMadeFromTheEditWindowsFilterGetsTheTypedNameSplit()
    {
        // EditItem's createCharacterFromFilter sends blankCharacter() with only Name filled in.
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Cast");
        var c = BlankCharacter(tlId);
        c["Name"] = "Risha Vale";

        var saved = b.Ask("SaveCharacter", c).GetProperty("character");

        Assert.Equal(("Risha", "Vale", "Risha Vale"), (saved.GetProperty("FirstName").GetString(),
            saved.GetProperty("LastName").GetString(), saved.GetProperty("Name").GetString()));
        Assert.Equal("Risha Vale", Assert.Single(b.Ask("GetTimelineCharacters", new { timelineId = tlId }).EnumerateArray())
            .GetProperty("Name").GetString());
    }

    [Fact]
    public void ACharactersAppearancesListTheItemsTheyAreOn_AndTheTimelineCanBeAskedToJump()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Appearances");
        string who = NewCharacter(b, tlId, "Ash");
        string itemId = NewItem(tlId, "Duel");
        new ItemRepo().SaveItemFull(new ItemRepo().GetItemById(itemId), [],
            [new ItemRepo.CharacterAppearanceInput { CharacterId = who, Role = "duellist" }], [], []);

        var seen = Assert.Single(b.Ask("GetCharacterAppearances", new { characterId = who }).EnumerateArray());
        Assert.Contains(itemId, seen.GetRawText());

        Assert.Equal("ok", BridgeBench.Status(b.Ask("FocusTimelineItem", new { itemId, absoluteStart = 1000.5 })));
        var jump = Assert.Single(b.Pushed("FocusTimelineItem"));
        Assert.Equal((itemId, 1000.5), (jump.GetProperty("ItemId").GetString(), jump.GetProperty("AbsoluteStart").GetDouble()));

        // A link taken off by hand stays off: the matcher remembers the dismissal.
        b.Ask("DismissCharacterLink", new { itemId, characterId = who });
        Assert.Contains(who, new ItemRepo().GetDismissedCharacters(itemId));
        Assert.Equal(JsonValueKind.Null, b.Ask("GetCharacterIdForItem", new { itemId }).GetProperty("characterId").ValueKind);
    }

    [Fact]
    public void DeletingACharacterTakesTheirBirthAndDeathOffEveryPage()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Mortal");
        var character = CharacterRepoTests.MakeCharacter(tlId, "Brief");
        character.BirthItemId = Guid.NewGuid().ToString();
        character.ShowOnTimeline = true;
        var birth = CharacterRepoTests.MakeGeneratedItem(character.BirthItemId, tlId);
        b.Ask("SaveCharacterFull", new { character, droppedItemIds = Array.Empty<string>(), birthItem = birth, deathItem = (object?)null });
        Assert.Equal(character.Id, b.Ask("GetCharacterIdForItem", new { itemId = birth.Id }).GetProperty("characterId").GetString());

        Assert.Equal("ok", BridgeBench.Status(b.Ask("DeleteCharacter", new { id = character.Id })));

        Assert.Contains(b.Pushed("ItemDeleted"), p => p.GetProperty("ItemId").GetString() == birth.Id);
        Assert.Empty(new CharacterRepo().GetCharactersByTimeline(tlId));
    }

    [Fact]
    public void AClearedDateDropsTheItemItOwned_OnEveryPage()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Dropped");
        var character = CharacterRepoTests.MakeCharacter(tlId, "Undated");
        character.BirthItemId = Guid.NewGuid().ToString();
        character.ShowOnTimeline = true;
        var birth = CharacterRepoTests.MakeGeneratedItem(character.BirthItemId, tlId);
        b.Ask("SaveCharacterFull", new { character, droppedItemIds = Array.Empty<string>(), birthItem = birth, deathItem = (object?)null });

        string dropped = character.BirthItemId;
        character.BirthItemId = null;
        b.Pages.Posted.Clear();
        var reply = b.Ask("SaveCharacterFull", new { character, droppedItemIds = new[] { dropped }, birthItem = (object?)null, deathItem = (object?)null });

        Assert.Equal("ok", BridgeBench.Status(reply));
        Assert.Equal(dropped, Assert.Single(b.Pushed("ItemDeleted")).GetProperty("ItemId").GetString());
        Assert.Null(new ItemRepo().GetItemById(dropped));
    }

    [Fact]
    public void ASaveWithoutACharacterIsRefused()
    {
        using var b = new BridgeBench();
        Assert.Throws<InvalidOperationException>(() => b.Ask("SaveCharacterFull", new { droppedItemIds = Array.Empty<string>() }));
    }

    // ── Relations ────────────────────────────────────────────────────────

    [Fact]
    public void ARelationSavesWithItsNewId_ShowsInBothViews_AndDeletes()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Kin");
        string parent = NewCharacter(b, tlId, "Old Vale"), child = NewCharacter(b, tlId, "Young Vale");

        // blankRelation() in characterRelations.ts, filled in by CharacterRelateModal: no id yet.
        var relation = b.Ask("SaveCharacterRelation", new
        {
            Id = 0, Character1Id = parent, Character2Id = child, RelationshipType = "parent", Notes = (string?)null,
            StartYear = (int?)null, StartGranularity = 3, EndYear = (int?)null, EndGranularity = 3,
            AbsoluteStart = (double?)null, AbsoluteEnd = (double?)null, RelationshipStrength = 50,
            RelationshipModifier = (string?)null, RelationshipDegree = (string?)null, TimelineId = tlId,
        }).GetProperty("relation");
        long id = relation.GetProperty("Id").GetInt64();
        Assert.True(id > 0);

        var mine = b.Ask("GetCharacterRelations", new { characterId = child });
        Assert.Equal(id, Assert.Single(mine.GetProperty("Relations").EnumerateArray()).GetProperty("Id").GetInt64());
        Assert.Contains(mine.GetProperty("Types").EnumerateArray(), t => t.GetProperty("Id").GetString() == "parent");

        var web = b.Ask("GetTimelineRelations", new { timelineId = tlId });
        Assert.Equal(2, web.GetProperty("Characters").GetArrayLength());
        Assert.Single(web.GetProperty("Relations").EnumerateArray());
        Assert.True(web.GetProperty("Types").GetArrayLength() > 0);

        b.Ask("DeleteCharacterRelation", new { id });
        Assert.Equal(0, b.Ask("GetCharacterRelations", new { characterId = child }).GetProperty("Relations").GetArrayLength());
    }

    [Fact]
    public void NobodyIsTheirOwnRelation()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Self");
        string me = NewCharacter(b, tlId, "Narcissus");
        Assert.Throws<InvalidOperationException>(() =>
            b.Ask("SaveCharacterRelation", new { Character1Id = me, Character2Id = me, RelationshipType = "friend" }));
    }

    [Fact]
    public void TheArchivesBulkRelateReportsHowManyItRelated()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Bulk kin");
        string dad = NewCharacter(b, tlId, "Dad"), a = NewCharacter(b, tlId, "Kid One"), c = NewCharacter(b, tlId, "Kid Two");

        // The other one ticked as well is skipped, not related to themselves.
        var reply = b.Ask("BulkRelate", new
        {
            ids = new[] { a, c, dad }, otherId = dad, relationshipType = "parent", tickedFirst = false,
            relationshipModifier = (string?)null, relationshipDegree = (string?)null, replace = false, timelineId = tlId,
        });

        Assert.Equal(2, reply.GetProperty("affected").GetInt32());
    }

    [Fact]
    public void ARelationshipKindNeedsAnIdAndAName_AndCanBeAddedAndRemoved()
    {
        using var b = new BridgeBench();
        Assert.Throws<InvalidOperationException>(() => b.Ask("SaveRelationshipType", new { Id = "liege", Name = " " }));

        var kind = new { Id = "liege", Name = "Liege / sworn", Type = "social", AToB = "liege of", BToA = "sworn to", OneWay = 0 };
        Assert.Equal("liege", b.Ask("SaveRelationshipType", kind).GetProperty("type").GetProperty("Id").GetString());
        Assert.Contains(b.Ask("GetRelationshipTypes").EnumerateArray(), t => t.GetProperty("Id").GetString() == "liege");

        b.Ask("DeleteRelationshipType", new { id = "liege" });
        Assert.DoesNotContain(b.Ask("GetRelationshipTypes").EnumerateArray(), t => t.GetProperty("Id").GetString() == "liege");
    }

    // ── Stories, books and chapters ──────────────────────────────────────

    [Fact]
    public void AStoryMadeInTheEditWindowGetsAnId_AndEveryPageHearsOfIt()
    {
        // EditItem's quick add: an empty id and a null description.
        using var b = new BridgeBench();
        var story = b.Ask("SaveStory", new { story = new { Id = "", Title = "The Long Road", Description = (string?)null } })
            .GetProperty("story");

        string id = story.GetProperty("Id").GetString()!;
        Assert.False(string.IsNullOrEmpty(id));
        Assert.Single(b.Pushed("StoriesChanged"));
        Assert.Contains(b.Ask("GetAllStories").EnumerateArray(), s => s.GetProperty("Id").GetString() == id);

        b.Ask("DeleteStory", new { id });
        Assert.Equal(2, b.Pushed("StoriesChanged").Count);
        Assert.DoesNotContain(b.Ask("GetAllStories").EnumerateArray(), s => s.GetProperty("Id").GetString() == id);
    }

    [Fact]
    public void TheArchivesStoriesTabSeesAStorySavedForItsTimeline()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Stories");
        string id = b.Ask("SaveStory", new { story = new { Id = "", Title = "Mine", Description = "" }, timelineId = tlId })
            .GetProperty("story").GetProperty("Id").GetString()!;

        Assert.Contains(b.Ask("GetArchiveStories", new { timelineId = tlId }).EnumerateArray(), s => s.GetProperty("Id").GetString() == id);
    }

    [Fact]
    public void ABookAndItsChaptersMadeInTheEditWindowSaveWithNullsWhereThePageLeavesThem()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Books");
        // EditItem's quick adds: Author and Title null, no Description at all.
        string bookId = b.Ask("SaveBook", new { Id = "", Title = "Annals", Author = (string?)null })
            .GetProperty("book").GetProperty("Id").GetString()!;
        string chapterId = b.Ask("SaveChapter", new { Id = "", BookId = bookId, Number = 1, Title = (string?)null })
            .GetProperty("chapter").GetProperty("Id").GetString()!;
        Assert.Equal(2, b.Pushed("StoriesChanged").Count);

        Assert.Contains(b.Ask("SearchBooks", new { query = "Ann" }).EnumerateArray(), x => x.GetProperty("Id").GetString() == bookId);
        Assert.Equal(chapterId, Assert.Single(b.Ask("GetBookChapters", new { bookId }).EnumerateArray()).GetProperty("Id").GetString());
        Assert.Equal(JsonValueKind.Array, b.Ask("GetArchiveBooks", new { timelineId = tlId }).ValueKind);

        b.Ask("DeleteChapter", new { id = chapterId });
        Assert.Equal(0, b.Ask("GetBookChapters", new { bookId }).GetArrayLength());
        b.Ask("DeleteBook", new { id = bookId });
        Assert.Equal(0, b.Ask("SearchBooks", new { query = "Ann" }).GetArrayLength());
        Assert.Equal(4, b.Pushed("StoriesChanged").Count);
    }

    // ── Pictures ─────────────────────────────────────────────────────────

    [Fact]
    public void APictureIsLinkedRenamedUnlinkedAndPruned()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Pictures");
        string itemId = NewItem(tlId);
        string png = MediaRepoTests.WritePng(Path.Combine(b.Db.TempDir, "in", "harbour.png"), 8, 8);
        var picture = new MediaRepo().ImportAndSaveMedia(png, "harbour", "");

        Assert.Contains(b.Ask("GetAllPictures").EnumerateArray(), p => p.GetProperty("Id").GetString() == picture.Id);
        b.Ask("LinkImageToItem", new { pictureId = picture.Id, itemId });
        Assert.Single(new MediaRepo().GetItemPictures(itemId));
        Assert.Contains(b.Ask("GetArchiveMedia", new { timelineId = tlId }).EnumerateArray(), p => p.GetProperty("Id").GetString() == picture.Id);

        b.Ask("SavePictureInfo", new { id = picture.Id, title = "The harbour", description = "At dawn" });
        Assert.Equal("The harbour", new MediaRepo().GetItemPictures(itemId).Single().Title);

        // Off its only item, the picture has no use left and goes.
        b.Ask("RemoveImageFromItem", new { pictureId = picture.Id, itemId });
        Assert.Empty(new MediaRepo().GetItemPictures(itemId));
        Assert.DoesNotContain(b.Ask("GetAllPictures").EnumerateArray(), p => p.GetProperty("Id").GetString() == picture.Id);
    }

    [Fact]
    public void DeletingAPictureRedrawsTheItemsThatShowedIt()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Delete picture");
        string itemId = NewItem(tlId);
        var picture = new MediaRepo().ImportAndSaveMedia(
            MediaRepoTests.WritePng(Path.Combine(b.Db.TempDir, "in", "gone.png"), 8, 8), "gone", "");
        new MediaRepo().LinkPictureToItem(picture.Id, itemId);

        b.Ask("DeletePicture", new { id = picture.Id, timelineId = tlId });

        var push = Assert.Single(b.Pushed("ItemSaved"));
        Assert.Equal(itemId, push.GetProperty("Item").GetProperty("Id").GetString());
        Assert.False(push.GetProperty("HasPicture").GetBoolean());
    }

    [Fact]
    public void TheArchivesMediaBarAttachesAndDetachesInBulk()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Bulk media");
        string itemId = NewItem(tlId);
        var repo = new MediaRepo();
        string[] ids = new[] { "a", "b" }.Select(n => repo.ImportAndSaveMedia(
            MediaRepoTests.WritePng(Path.Combine(b.Db.TempDir, "in", n + ".png"), 8, 8), n, "").Id).ToArray();

        Assert.Equal(1, b.Ask("BulkEditMedia", new { ids, attachTo = itemId }).GetProperty("affected").GetInt32());
        Assert.Equal(2, repo.GetItemPictures(itemId).Count());
        Assert.True(Assert.Single(b.Pushed("ItemSaved")).GetProperty("HasPicture").GetBoolean());

        b.Ask("BulkEditMedia", new { ids, detachFrom = tlId });
        Assert.Empty(repo.GetItemPictures(itemId));
    }

    [Fact]
    public void PicturesUploadedInTheBrowserLandOnTheItemAndTheCharacter()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Uploads");
        string itemId = NewItem(tlId);
        string who = NewCharacter(b, tlId, "Sitter");
        string one = MediaRepoTests.WritePng(Path.Combine(b.Db.TempDir, "up", "one.png"), 8, 8);
        string two = MediaRepoTests.WritePng(Path.Combine(b.Db.TempDir, "up", "two.png"), 8, 8);

        var added = b.Ask("AddImagesToItem", new { itemId, paths = new[] { one, two } }).GetProperty("Pictures");
        Assert.Equal(2, added.GetArrayLength());
        Assert.Equal(2, new MediaRepo().GetItemPictures(itemId).Count());

        // A second portrait replaces the first, whose file has no other use and goes with it.
        string first = b.Ask("SetCharacterPortraitFromPath", new { characterId = who, path = one })
            .GetProperty("Picture").GetProperty("Id").GetString()!;
        string second = b.Ask("SetCharacterPortraitFromPath", new { characterId = who, path = two })
            .GetProperty("Picture").GetProperty("Id").GetString()!;
        Assert.Equal(second, new CharacterRepo().GetCharactersByTimeline(tlId).Single().PortraitPictureId);
        Assert.DoesNotContain(new MediaRepo().GetAllMedia(), m => m.Id == first);
    }

    [Fact]
    public void AnUploadThatIsNotThereFailsBeforeAnythingIsImported()
    {
        using var b = new BridgeBench();
        int tlId = new TimelineRepo().CreateTimeline("Missing");
        string itemId = NewItem(tlId);
        string missing = Path.Combine(b.Db.TempDir, "nope.png");

        Assert.Throws<FileNotFoundException>(() => b.Ask("AddImagesToItem", new { itemId, paths = new[] { missing } }));
        Assert.Throws<FileNotFoundException>(() => b.Ask("SetCharacterPortraitFromPath", new { characterId = "x", path = missing }));
        Assert.Throws<ArgumentException>(() => b.Ask("SetMapPictureFromPath", new { mapId = "x", path = " " }));
        Assert.Empty(new MediaRepo().GetAllMedia());
    }
}
