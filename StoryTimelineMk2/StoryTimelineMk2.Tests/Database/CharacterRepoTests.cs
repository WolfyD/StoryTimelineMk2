using StoryTimelineMk2.Database;
using Dapper;

namespace StoryTimelineMk2.Tests.Database;

[Collection("Database")]
public class CharacterRepoTests
{
    private static int InsertTimeline(DbTestContext ctx, string title = "Test Timeline")
    {
        using var db = ctx.OpenConnection();
        db.Execute("INSERT INTO timelines (title, author, description, start_year) VALUES (@T, '', '', 0)", new { T = title });
        return db.QuerySingle<int>("SELECT last_insert_rowid()");
    }

    internal static CharacterItem MakeCharacter(int timelineId, string name = "Test Character") => new()
    {
        Id = Guid.NewGuid().ToString(),
        Name = name,
        Nicknames = "Nick",
        Aliases = "Alias",
        Race = "Human",
        Description = "A test character",
        Notes = "Some notes",
        BirthYear = 1000,
        BirthDate = "1000-01-01",
        BirthAlternativeYear = null,
        DeathYear = 1080,
        DeathDate = "1080-06-15",
        DeathAlternativeYear = null,
        Importance = 7,
        Color = "#FF0000",
        TimelineId = timelineId
    };

    // ── GetCharactersByTimeline ───────────────────────────────────────────────

    [Fact]
    public void GetCharactersByTimeline_ReturnsEmpty_WhenNoCharactersExist()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var chars = repo.GetCharactersByTimeline(tlId).ToList();

        Assert.Empty(chars);
    }

    [Fact]
    public void GetCharactersByTimeline_ReturnsOnlyCharactersForGivenTimeline()
    {
        using var ctx = new DbTestContext();
        int tl1 = InsertTimeline(ctx, "Timeline One");
        int tl2 = InsertTimeline(ctx, "Timeline Two");

        var repo = new CharacterRepo();
        repo.SaveCharacter(MakeCharacter(tl1, "Character A"));
        repo.SaveCharacter(MakeCharacter(tl2, "Character B"));

        var tl1Chars = repo.GetCharactersByTimeline(tl1).ToList();
        Assert.Single(tl1Chars);
        Assert.Equal("Character A", tl1Chars[0].Name);
    }

    [Fact]
    public void GetCharactersByTimeline_ReturnsOrderedByName()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        repo.SaveCharacter(MakeCharacter(tlId, "Zelda"));
        repo.SaveCharacter(MakeCharacter(tlId, "Arthur"));
        repo.SaveCharacter(MakeCharacter(tlId, "Merlin"));

        var chars = repo.GetCharactersByTimeline(tlId).ToList();

        Assert.Equal("Arthur", chars[0].Name);
        Assert.Equal("Merlin", chars[1].Name);
        Assert.Equal("Zelda", chars[2].Name);
    }

    // ── SaveCharacter (insert) ────────────────────────────────────────────────

    [Fact]
    public void SaveCharacter_InsertsNewCharacter_WithAllFields()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var character = MakeCharacter(tlId, "Aragorn");
        repo.SaveCharacter(character);

        using var db = ctx.OpenConnection();
        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM characters WHERE id = @Id", new { character.Id });
        Assert.Equal(1, count);
    }

    [Fact]
    public void SaveCharacter_PersistsAllFields()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var character = new CharacterItem
        {
            Id = Guid.NewGuid().ToString(),
            Name = "Gandalf",
            Nicknames = "The Grey",
            Race = "Wizard",
            Faction = "The Istari",
            Description = "A powerful wizard",
            Notes = "Has a staff",
            BirthYear = -1000,
            DeathYear = null,
            Importance = 10,
            Color = "#FFFFFF",
            TimelineId = tlId
        };
        repo.SaveCharacter(character);

        var chars = repo.GetCharactersByTimeline(tlId).ToList();
        var retrieved = chars.Single(c => c.Id == character.Id);

        Assert.Equal("Gandalf", retrieved.Name);
        Assert.Equal("The Grey", retrieved.Nicknames);
        Assert.Equal("Wizard", retrieved.Race);
        Assert.Equal("The Istari", retrieved.Faction);
        Assert.Equal(-1000, retrieved.BirthYear);
        Assert.Null(retrieved.DeathYear);
        Assert.Equal(10, retrieved.Importance);
    }

    // ── SaveCharacter (update / upsert) ───────────────────────────────────────

    [Fact]
    public void SaveCharacter_UpdatesExistingCharacter_OnConflict()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var character = MakeCharacter(tlId, "Initial Name");
        repo.SaveCharacter(character);

        // Renaming goes through the two halves now; `name` is derived from them on save.
        character.FirstName = "Updated";
        character.LastName = "Name";
        character.Race = "Elf";
        character.Importance = 9;
        repo.SaveCharacter(character);

        var chars = repo.GetCharactersByTimeline(tlId).ToList();
        Assert.Single(chars);
        Assert.Equal("Updated Name", chars[0].Name);
        Assert.Equal("Elf", chars[0].Race);
        Assert.Equal(9, chars[0].Importance);
    }

    [Fact]
    public void SaveCharacter_Update_DoesNotCreateDuplicateRow()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var character = MakeCharacter(tlId, "Frodo");
        repo.SaveCharacter(character);
        character.Description = "Modified";
        repo.SaveCharacter(character);

        using var db = ctx.OpenConnection();
        var count = db.QuerySingle<int>("SELECT COUNT(*) FROM characters WHERE id = @Id", new { character.Id });
        Assert.Equal(1, count);
    }

    // ── DeleteCharacter ───────────────────────────────────────────────────────

    [Fact]
    public void DeleteCharacter_RemovesCharacterFromDatabase()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var character = MakeCharacter(tlId);
        repo.SaveCharacter(character);

        repo.DeleteCharacter(character.Id);

        var chars = repo.GetCharactersByTimeline(tlId).ToList();
        Assert.DoesNotContain(chars, c => c.Id == character.Id);
    }

    [Fact]
    public void DeleteCharacter_OnNonExistentId_DoesNotThrow()
    {
        using var ctx = new DbTestContext();

        var repo = new CharacterRepo();
        var ex = Record.Exception(() => repo.DeleteCharacter(Guid.NewGuid().ToString()));
        Assert.Null(ex);
    }

    [Fact]
    public void DeleteCharacter_LeavesOtherCharactersIntact()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var keep = MakeCharacter(tlId, "Keeper");
        var del = MakeCharacter(tlId, "Deleter");
        repo.SaveCharacter(keep);
        repo.SaveCharacter(del);

        repo.DeleteCharacter(del.Id);

        var chars = repo.GetCharactersByTimeline(tlId).ToList();
        Assert.Single(chars);
        Assert.Equal(keep.Id, chars[0].Id);
    }

    // ── name is derived from the two halves ───────────────────────────────────

    [Fact]
    public void SaveCharacter_DerivesName_FromFirstAndLast()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var character = MakeCharacter(tlId, "ignored");
        character.FirstName = "Anna Maria";
        character.LastName = "Vas";
        repo.SaveCharacter(character);

        var saved = repo.GetCharactersByTimeline(tlId).Single();
        Assert.Equal("Anna Maria Vas", saved.Name);
        Assert.Equal("Anna Maria Vas", character.Name);   // the caller's copy matches what was stored
    }

    [Fact]
    public void SaveCharacter_SplitsName_WhenTheCallerOnlyKnowsAFullOne()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        repo.SaveCharacter(MakeCharacter(tlId, "Anna Maria Vas"));   // what the v1 importer sends

        var saved = repo.GetCharactersByTimeline(tlId).Single();
        Assert.Equal("Anna Maria Vas", saved.Name);
        Assert.Equal("Anna Maria", saved.FirstName);
        Assert.Equal("Vas", saved.LastName);
    }

    [Fact]
    public void SaveCharacter_PersistsTheNewCharacterWindowFields()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var character = MakeCharacter(tlId, "Risha");
        character.State = "missing";
        character.ShowOnTimeline = true;
        character.BirthItemId = "birth-item";
        character.DeathItemId = "death-item";
        character.AbsoluteStart = 1000 + 47 / 12.0;
        character.BirthGranularity = 5;
        character.AbsoluteEnd = 1080;
        character.UseHighlightColor = true;
        repo.SaveCharacter(character);

        var saved = repo.GetCharactersByTimeline(tlId).Single();
        Assert.Equal("missing", saved.State);
        Assert.True(saved.ShowOnTimeline);
        Assert.Equal("birth-item", saved.BirthItemId);
        Assert.Equal("death-item", saved.DeathItemId);
        Assert.Equal(1000 + 47 / 12.0, saved.AbsoluteStart!.Value, 9);
        Assert.Equal(5, saved.BirthGranularity);
        Assert.Equal(1080, saved.AbsoluteEnd!.Value, 9);
        Assert.Equal(3, saved.DeathGranularity);
        Assert.True(saved.UseHighlightColor);
    }

    // ── SaveCharacterFull (the character window's save) ───────────────────────

    /// <summary>A generated birth/death item as the character window builds one.</summary>
    internal static TimelineItem MakeGeneratedItem(string id, int timelineId) => new()
    {
        Id = id, Title = "written by the repo", Description = "", Content = "",
        TypeId = 7, Year = 1000, EndYear = 1000, AbsoluteStart = 1000, AbsoluteEnd = 1000,
        BookTitle = "", Chapter = "", Page = "", Color = "#6366f1", CreationGranularity = 3,
        TimelineId = timelineId, Importance = 5, MinLodLevel = 3, LodVisibilityMask = 255,
        ShowTitle = true, ShowInNotes = true, ItemNotes = "",
    };

    private static int CountItems(DbTestContext ctx, string itemId)
    {
        using var db = ctx.OpenConnection();
        return db.QuerySingle<int>("SELECT COUNT(*) FROM items WHERE id = @Id", new { Id = itemId });
    }

    [Fact]
    public void SaveCharacterFull_WritesTheGeneratedItems_AndDropsTheOnesTheCharacterNoLongerOwns()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);
        var repo = new CharacterRepo();

        // A character who already owns a birth item from an earlier save.
        var character = MakeCharacter(tlId);
        character.FirstName = "Risha";
        character.LastName  = "Vale";
        character.ShowOnTimeline = true;
        string oldBirth = Guid.NewGuid().ToString();
        character.BirthItemId = oldBirth;
        repo.SaveCharacterFull(character, new List<string>(), MakeGeneratedItem(oldBirth, tlId), null);
        Assert.Equal(1, CountItems(ctx, oldBirth));

        // Now the birth date is cleared and a death date given: one item is dropped, one is new.
        string newDeath = Guid.NewGuid().ToString();
        character.BirthItemId = null;
        character.DeathItemId = newDeath;
        repo.SaveCharacterFull(character, new List<string> { oldBirth }, null, MakeGeneratedItem(newDeath, tlId));

        var saved = repo.GetCharacter(character.Id)!;
        Assert.Null(saved.BirthItemId);
        Assert.Equal(newDeath, saved.DeathItemId);
        Assert.Equal(0, CountItems(ctx, oldBirth));
        Assert.Equal(1, CountItems(ctx, newDeath));

        using var db = ctx.OpenConnection();
        // Titled from the derived name, which the page cannot know for a character it just renamed.
        Assert.Equal("Death of Risha Vale",
            db.QuerySingle<string>("SELECT title FROM items WHERE id = @Id", new { Id = newDeath }));
        // And linked the way the item editor would have linked it.
        Assert.Equal("death", db.QuerySingle<string>(
            "SELECT role FROM item_character_appearances WHERE item_id = @I AND character_id = @C",
            new { I = newDeath, C = character.Id }));
    }

    /// <summary>
    /// The whole point of the single call: the character row and its items land together or not at
    /// all. Five separate saves used to leave a character pointing at items nothing had written.
    /// </summary>
    [Fact]
    public void SaveCharacterFull_RollsBackTheCharacter_WhenAGeneratedItemCannotBeWritten()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);
        var repo = new CharacterRepo();

        var character = MakeCharacter(tlId, "Doomed");
        character.ShowOnTimeline = true;
        character.BirthItemId = Guid.NewGuid().ToString();
        character.DeathItemId = Guid.NewGuid().ToString();

        var death = MakeGeneratedItem(character.DeathItemId, tlId);
        death.TimelineId = 999_999;   // no such timeline: the FK fails after the birth item is in

        Assert.ThrowsAny<Exception>(() => repo.SaveCharacterFull(
            character, new List<string>(), MakeGeneratedItem(character.BirthItemId, tlId), death));

        Assert.Null(repo.GetCharacter(character.Id));
        Assert.Equal(0, CountItems(ctx, character.BirthItemId));
    }

    /// <summary>
    /// A birth item is generated from the character *and* an ordinary event a writer opens and fills
    /// in — where it happened, what it was like, who else was in the room. So a later character save
    /// must not rebuild it: the character's half is enforced, everything else is left alone. It used
    /// to blank the description and the notes and silently delete every link on the item.
    /// </summary>
    [Fact]
    public void SaveCharacterFull_MergesTheGeneratedItem_AndKeepsWhatTheWriterPutOnIt()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);
        var repo = new CharacterRepo();
        var items = new ItemRepo();

        var character = MakeCharacter(tlId, "Risha Vale");
        character.FirstName = "Risha";
        character.LastName  = "Vale";
        character.ShowOnTimeline = true;
        string birthId = Guid.NewGuid().ToString();
        character.BirthItemId = birthId;
        repo.SaveCharacterFull(character, new List<string>(), MakeGeneratedItem(birthId, tlId), null);

        // The writer opens the generated event and makes it a real one.
        var maps = new MapRepo();
        string mapId = maps.SaveMap(new MapItem { TimelineId = tlId, Name = "The world" });
        string locId = maps.SaveLocation(new LocationItem { MapId = mapId, Name = "Ashvale", X = 0.4, Y = 0.6 });
        var midwife = MakeCharacter(tlId, "The midwife");
        repo.SaveCharacter(midwife);

        var written = items.GetItemById(birthId);
        written.Description = "A hard winter birth.";
        written.ItemNotes   = "Check against the almanac.";
        written.LocationId  = locId;
        items.SaveItemFull(written,
            new List<string> { "birth", "kingsguard" },
            new List<ItemRepo.CharacterAppearanceInput>
            {
                new() { CharacterId = character.Id, Role = "birth" },
                new() { CharacterId = midwife.Id,   Role = "present" },
            },
            new List<string>(), new List<string>());

        // Now the character is saved again, renamed, with a new date and colour.
        character.LastName = "of Ashvale";
        character.Color    = "#22c55e";
        var regenerated = MakeGeneratedItem(birthId, tlId);
        regenerated.Year = regenerated.EndYear = 1002;
        regenerated.AbsoluteStart = regenerated.AbsoluteEnd = 1002;
        regenerated.Color = "#22c55e";
        repo.SaveCharacterFull(character, new List<string>(), regenerated, null);

        var after = items.GetItemById(birthId);
        // The character's half, enforced.
        Assert.Equal("Birth of Risha of Ashvale", after.Title);
        Assert.Equal(1002, after.Year);
        Assert.Equal("#22c55e", after.Color);
        // The writer's half, untouched.
        Assert.Equal("A hard winter birth.", after.Description);
        Assert.Equal("Check against the almanac.", after.ItemNotes);
        Assert.Equal(locId, after.LocationId);

        using var db = ctx.OpenConnection();
        Assert.Equal(new[] { "birth", "kingsguard" }, db.Query<string>(@"
            SELECT t.name FROM item_tags it INNER JOIN tags t ON t.id = it.tag_id
            WHERE it.item_id = @I ORDER BY t.name", new { I = birthId }).ToArray());
        Assert.Equal("present", db.QuerySingle<string>(@"
            SELECT role FROM item_character_appearances WHERE item_id = @I AND character_id = @C",
            new { I = birthId, C = midwife.Id }));
    }

    // ── portrait ──────────────────────────────────────────────────────────────

    [Fact]
    public void SetPortrait_ReturnsTheReplacedPicture_SoTheCallerCanDeleteIt()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var character = MakeCharacter(tlId);
        repo.SaveCharacter(character);

        Assert.Null(repo.SetPortrait(character.Id, "pic-1"));         // nothing to replace yet
        Assert.Null(repo.SetPortrait(character.Id, "pic-1"));         // same picture: not an orphan
        Assert.Equal("pic-1", repo.SetPortrait(character.Id, "pic-2"));
        Assert.Equal("pic-2", repo.GetCharactersByTimeline(tlId).Single().PortraitPictureId);
    }

    [Fact]
    public void SaveCharacter_LeavesThePortraitAlone()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var character = MakeCharacter(tlId);
        repo.SaveCharacter(character);
        repo.SetPortrait(character.Id, "pic-1");

        character.Race = "Elf";
        repo.SaveCharacter(character);   // the page never sends a portrait id back

        Assert.Equal("pic-1", repo.GetCharactersByTimeline(tlId).Single().PortraitPictureId);
    }

    /// <summary>
    /// Deleting takes what the character owned with it, in one transaction: the items <i>Show on
    /// timeline</i> generated and the portrait. The items come back so the caller can tell the
    /// windows still drawing them.
    /// </summary>
    [Fact]
    public void DeleteCharacter_TakesTheGeneratedItemsAndThePortraitWithIt()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);
        using (var db = ctx.OpenConnection())
        {
            db.Execute(@"INSERT INTO items
                (id, title, description, type_id, year, end_year, absolute_start, absolute_end,
                 timeline_id, item_index, show_in_notes, importance, min_lod_level)
                VALUES ('birth-item', 'Birth', '', 7, 1000, 1000, 1000.0, 1000.0, @Tl, 0, 1, 5, 3)", new { Tl = tlId });
            db.Execute("INSERT INTO pictures (id, file_path, file_name, file_size, file_type) VALUES ('pic-1', 'x.png', 'x.png', 1, 'png')");
        }

        var repo = new CharacterRepo();
        var character = MakeCharacter(tlId);
        character.BirthItemId = "birth-item";
        repo.SaveCharacter(character);
        repo.SetPortrait(character.Id, "pic-1");

        Assert.Equal(new[] { "birth-item" }, repo.DeleteCharacter(character.Id));

        Assert.Null(repo.GetCharacter(character.Id));
        using var check = ctx.OpenConnection();
        Assert.Equal(0, check.QuerySingle<int>("SELECT COUNT(*) FROM items WHERE id = 'birth-item'"));
        Assert.Equal(0, check.QuerySingle<int>("SELECT COUNT(*) FROM pictures WHERE id = 'pic-1'"));
        Assert.Empty(repo.DeleteCharacter(Guid.NewGuid().ToString()));   // a stale id is a no-op, not a throw
    }

    /// <summary>A portrait can be a picture an item, a map or another character also shows. Only the
    /// last use takes the picture out of the library.</summary>
    [Fact]
    public void DeleteCharacter_KeepsAPortraitSomethingElseStillShows()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);
        using (var db = ctx.OpenConnection())
        {
            db.Execute(@"INSERT INTO items
                (id, title, description, type_id, year, end_year, absolute_start, absolute_end,
                 timeline_id, item_index, show_in_notes, importance, min_lod_level)
                VALUES ('scene', 'Scene', '', 1, 1000, 1000, 1000.0, 1000.0, @Tl, 0, 1, 5, 3)", new { Tl = tlId });
            db.Execute("INSERT INTO pictures (id, file_path, file_name) VALUES ('pic-1', 'pic-1.png', 'x.png')");
            db.Execute("INSERT INTO item_pictures (item_id, picture_id) VALUES ('scene', 'pic-1')");
        }
        var repo = new CharacterRepo();
        var character = MakeCharacter(tlId);
        repo.SaveCharacter(character);
        repo.SetPortrait(character.Id, "pic-1");

        repo.DeleteCharacter(character.Id);

        using var check = ctx.OpenConnection();
        Assert.Equal(1, check.QuerySingle<int>("SELECT COUNT(*) FROM item_pictures WHERE picture_id = 'pic-1'"));
    }

    [Fact]
    public void ImportPortrait_KeepsTheReplacedPictureWhenSomethingElseStillShowsIt()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);
        var repo = new CharacterRepo();
        var alice = MakeCharacter(tlId, "Alice");
        var bob = MakeCharacter(tlId, "Bob");
        repo.SaveCharacter(alice);
        repo.SaveCharacter(bob);
        using (var db = ctx.OpenConnection())
            db.Execute("INSERT INTO pictures (id, file_path, file_name) VALUES ('pic-1', 'pic-1.png', 'x.png')");
        repo.SetPortrait(alice.Id, "pic-1");
        repo.SetPortrait(bob.Id, "pic-1");   // the same face for both, chosen from the library
        string file = Path.Combine(ctx.TempDir, "new.png");
        File.WriteAllBytes(file, new byte[] { 1 });

        StoryTimelineMk2.Bridge.DataActions.ImportPortrait(alice.Id, file);

        using var check = ctx.OpenConnection();
        Assert.Equal(1, check.QuerySingle<int>("SELECT COUNT(*) FROM pictures WHERE id = 'pic-1'"));
        Assert.Equal("pic-1", repo.GetCharacter(bob.Id)!.PortraitPictureId);
    }

    // ── GetNetwork (BFS) ──────────────────────────────────────────────────────

    [Fact]
    public void GetNetwork_ReturnsSelf_WhenNoRelationshipsExist()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var character = MakeCharacter(tlId, "Loner");
        repo.SaveCharacter(character);

        var network = repo.GetNetwork(tlId, character.Id, maxDepth: 2).ToList();

        Assert.Single(network);
        Assert.Contains(character.Id, network);
    }

    // ── Relations (BL-15 phase 4) ───────────────────────────────────────

    /// <summary>
    /// One row per pair, read from either end: the parent's panel and the child's panel both have
    /// to find it, because there is no mirror row. An undated end stays NULL rather than becoming
    /// year 0 — the difference between "since birth, as their kind implies" and "since year 0".
    /// </summary>
    [Fact]
    public void SaveRelationship_RoundTrips_AndIsFoundFromBothEnds()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var parent = MakeCharacter(tlId, "Alpha");
        var child = MakeCharacter(tlId, "Beta");
        repo.SaveCharacter(parent);
        repo.SaveCharacter(child);

        long id = repo.SaveRelationship(new CharacterRepo.CharacterRelationship
        {
            Character1Id = parent.Id,
            Character2Id = child.Id,
            RelationshipType = "parent",
            Notes = "adopted",
            StartYear = 1020,
            StartGranularity = 5,
            AbsoluteStart = 1020 + 4 / 12.0,
            RelationshipStrength = 80,
            RelationshipModifier = "adoptive",
            RelationshipDegree = "half-",
            TimelineId = tlId
        });

        Assert.NotEqual(0, id);

        var fromParent = Assert.Single(repo.GetRelationships(parent.Id));
        var fromChild = Assert.Single(repo.GetRelationships(child.Id));
        Assert.Equal(id, fromChild.Id);
        Assert.Equal("parent", fromParent.RelationshipType);
        Assert.Equal("adopted", fromParent.Notes);
        Assert.Equal(1020, fromParent.StartYear);
        Assert.Equal(1020 + 4 / 12.0, fromParent.AbsoluteStart!.Value, 9);
        Assert.Equal(5, fromParent.StartGranularity);
        Assert.Equal(80, fromParent.RelationshipStrength);
        Assert.Equal("adoptive", fromParent.RelationshipModifier);
        Assert.Equal("half-", fromParent.RelationshipDegree);
        Assert.Null(fromParent.EndYear);
        Assert.Null(fromParent.AbsoluteEnd);
    }

    // ── shared characters (BL-75) ─────────────────────────────────────────────

    [Fact]
    public void SharedCharacter_IsInEveryTimelinesCast_WithoutLeavingTheirOwn()
    {
        using var ctx = new DbTestContext();
        int home = InsertTimeline(ctx, "Home");
        int other = InsertTimeline(ctx, "Other");

        var repo = new CharacterRepo();
        var wanderer = MakeCharacter(home, "Wanderer");
        wanderer.Shared = true;
        repo.SaveCharacter(wanderer);
        repo.SaveCharacter(MakeCharacter(other, "Local"));

        Assert.Equal(new[] { "Local", "Wanderer" }, repo.GetCharactersByTimeline(other).Select(c => c.Name));
        var seenFromAway = repo.GetCharactersByTimeline(other).Single(c => c.Name == "Wanderer");
        Assert.True(seenFromAway.Shared);
        Assert.Equal(home, seenFromAway.TimelineId);   // shared, not moved

        // Unticking puts them back rather than stranding them.
        wanderer.Shared = false;
        repo.SaveCharacter(wanderer);
        Assert.Equal(new[] { "Local" }, repo.GetCharactersByTimeline(other).Select(c => c.Name));
        Assert.Single(repo.GetCharactersByTimeline(home));
    }

    [Fact]
    public void GetRelationshipsByTimeline_FollowsSharedCharacters_IntoTheirOtherTimelines()
    {
        using var ctx = new DbTestContext();
        int home = InsertTimeline(ctx, "Home");
        int other = InsertTimeline(ctx, "Other");

        var repo = new CharacterRepo();
        var a = MakeCharacter(home, "Alpha");
        var b = MakeCharacter(home, "Beta");
        a.Shared = b.Shared = true;
        repo.SaveCharacter(a);
        repo.SaveCharacter(b);
        var stayHome = MakeCharacter(home, "Gamma");
        repo.SaveCharacter(stayHome);

        repo.SaveRelationship(new CharacterRepo.CharacterRelationship
        {
            Character1Id = a.Id, Character2Id = b.Id, RelationshipType = "spouse", TimelineId = home
        });
        repo.SaveRelationship(new CharacterRepo.CharacterRelationship
        {
            Character1Id = a.Id, Character2Id = stayHome.Id, RelationshipType = "friend", TimelineId = home
        });

        // Both ends shared: the tie travels. One end left at home: it does not.
        Assert.Equal(new[] { "spouse" }, repo.GetRelationshipsByTimeline(other).Select(r => r.RelationshipType));
        Assert.Equal(2, repo.GetRelationshipsByTimeline(home).Count());
    }

    [Fact]
    public void SaveRelationship_UpdatesInPlace_AndDeleteRemovesIt()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var a = MakeCharacter(tlId, "Alpha");
        var b = MakeCharacter(tlId, "Beta");
        repo.SaveCharacter(a);
        repo.SaveCharacter(b);

        var rel = new CharacterRepo.CharacterRelationship
        {
            Character1Id = a.Id,
            Character2Id = b.Id,
            RelationshipType = "ally",
            TimelineId = tlId
        };
        rel.Id = repo.SaveRelationship(rel);

        rel.RelationshipType = "rival";
        rel.EndYear = 1075;
        Assert.Equal(rel.Id, repo.SaveRelationship(rel));

        var saved = Assert.Single(repo.GetRelationships(a.Id));
        Assert.Equal("rival", saved.RelationshipType);
        Assert.Equal(1075, saved.EndYear);

        repo.DeleteRelationship(rel.Id);
        Assert.Empty(repo.GetRelationships(a.Id));
    }

    /// <summary>
    /// BL-88: the Archive's batch relation. A reparent with Replace drops the old parent but not a
    /// sibling, a tie that already exists takes the new modifier rather than being written twice,
    /// a kind that reads the same both ways has no ends to match, and the other is never tied to itself.
    /// </summary>
    [Fact]
    public void BulkRelate_Reparents_UpdatesInPlace_AndSkipsTheOther()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var (oldDad, newDad, kid1, kid2, sib) = (MakeCharacter(tlId, "Old"), MakeCharacter(tlId, "New"),
            MakeCharacter(tlId, "Kid One"), MakeCharacter(tlId, "Kid Two"), MakeCharacter(tlId, "Sib"));
        foreach (var c in new[] { oldDad, newDad, kid1, kid2, sib }) repo.SaveCharacter(c);
        CharacterRepo.CharacterRelationship Tie(string a, string b, string type) =>
            new() { Character1Id = a, Character2Id = b, RelationshipType = type, TimelineId = tlId };
        repo.SaveRelationship(Tie(oldDad.Id, kid1.Id, "parent"));
        repo.SaveRelationship(Tie(newDad.Id, kid2.Id, "parent"));
        repo.SaveRelationship(Tie(kid1.Id, sib.Id, "sibling"));

        int n = repo.BulkRelate(new CharacterRepo.BulkRelation
        {
            Ids = new() { kid1.Id, kid2.Id, newDad.Id },
            OtherId = newDad.Id,
            RelationshipType = "parent",
            TickedFirst = false,
            RelationshipModifier = "adoptive",
            Replace = true,
            TimelineId = tlId,
        });

        Assert.Equal(2, n);
        var kid1Ties = repo.GetRelationships(kid1.Id).ToList();
        Assert.DoesNotContain(kid1Ties, r => r.Character1Id == oldDad.Id);
        Assert.Contains(kid1Ties, r => r.RelationshipType == "sibling");
        Assert.Contains(kid1Ties, r => r.Character1Id == newDad.Id && r.RelationshipModifier == "adoptive");
        var kid2Tie = Assert.Single(repo.GetRelationships(kid2.Id));
        Assert.Equal("adoptive", kid2Tie.RelationshipModifier);
        Assert.DoesNotContain(repo.GetRelationships(newDad.Id), r => r.Character1Id == r.Character2Id);

        // Sib is kid1's sibling from the other end; a mirrored kind finds the tie anyway.
        repo.BulkRelate(new CharacterRepo.BulkRelation
        {
            Ids = new() { sib.Id }, OtherId = kid1.Id, RelationshipType = "sibling", TickedFirst = true,
            RelationshipDegree = "half-", TimelineId = tlId,
        });
        var sibTie = Assert.Single(repo.GetRelationships(sib.Id));
        Assert.Equal("half-", sibTie.RelationshipDegree);
    }

    /// <summary>
    /// BL-73: the relations window asks for the whole web at once, so the timeline query has to be
    /// the timeline's relations and only those — a second project's ties must not leak in.
    /// </summary>
    [Fact]
    public void GetRelationshipsByTimeline_ReturnsTheWholeWeb_AndNoOtherTimelines()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);
        int otherId = InsertTimeline(ctx, "Other Timeline");

        var repo = new CharacterRepo();
        var a = MakeCharacter(tlId, "Alpha");
        var b = MakeCharacter(tlId, "Beta");
        var c = MakeCharacter(tlId, "Gamma");
        var outsider = MakeCharacter(otherId, "Elsewhere");
        repo.SaveCharacter(a);
        repo.SaveCharacter(b);
        repo.SaveCharacter(c);
        repo.SaveCharacter(outsider);

        repo.SaveRelationship(new CharacterRepo.CharacterRelationship
        {
            Character1Id = a.Id, Character2Id = b.Id, RelationshipType = "parent", TimelineId = tlId
        });
        repo.SaveRelationship(new CharacterRepo.CharacterRelationship
        {
            Character1Id = b.Id, Character2Id = c.Id, RelationshipType = "spouse", TimelineId = tlId
        });
        repo.SaveRelationship(new CharacterRepo.CharacterRelationship
        {
            Character1Id = outsider.Id, Character2Id = outsider.Id, RelationshipType = "ally", TimelineId = otherId
        });

        var web = repo.GetRelationshipsByTimeline(tlId).ToList();

        Assert.Equal(2, web.Count);
        Assert.All(web, r => Assert.Equal(tlId, r.TimelineId));
        Assert.Contains(web, r => r.RelationshipType == "parent");
        Assert.Contains(web, r => r.RelationshipType == "spouse");
        Assert.Single(repo.GetRelationshipsByTimeline(otherId));
    }

    /// <summary>
    /// The kinds are app-wide, so a user's own kind survives alongside the seeded ones, and
    /// deleting a kind leaves the relations that used it alone — they keep the id they were saved
    /// with rather than vanishing with it.
    /// </summary>
    [Fact]
    public void RelationshipTypes_AreSeeded_AndUserKindsSurviveTheRelationsThatUseThem()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var a = MakeCharacter(tlId, "Alpha");
        var b = MakeCharacter(tlId, "Beta");
        repo.SaveCharacter(a);
        repo.SaveCharacter(b);

        var seeded = repo.GetRelationshipTypes().ToList();
        Assert.Contains(seeded, t => t.Id == "parent" && t.AToB == "parent of" && t.BToA == "child of");
        Assert.Contains(seeded, t => t.Id == "mentor" && t.Type == "social");

        repo.SaveRelationshipType(new CharacterRepo.RelationshipType
        {
            Id = "liege",
            Name = "Liege / sworn",
            Type = "social",
            AToB = "liege of",
            BToA = "sworn to",
            OneWay = 0
        });
        repo.SaveRelationship(new CharacterRepo.CharacterRelationship
        {
            Character1Id = a.Id,
            Character2Id = b.Id,
            RelationshipType = "liege",
            TimelineId = tlId
        });

        repo.DeleteRelationshipType("liege");

        Assert.DoesNotContain(repo.GetRelationshipTypes(), t => t.Id == "liege");
        Assert.Equal("liege", Assert.Single(repo.GetRelationships(a.Id)).RelationshipType);
    }

    [Fact]
    public void GetNetwork_ReturnsConnectedCharacters()
    {
        using var ctx = new DbTestContext();
        int tlId = InsertTimeline(ctx);

        var repo = new CharacterRepo();
        var c1 = MakeCharacter(tlId, "Alpha");
        var c2 = MakeCharacter(tlId, "Beta");
        repo.SaveCharacter(c1);
        repo.SaveCharacter(c2);

        using var db = ctx.OpenConnection();
        db.Execute(
            @"INSERT INTO character_relationships
              (character_1_id, character_2_id, relationship_type, timeline_id)
              VALUES (@C1, @C2, 'friend', @TlId)",
            new { C1 = c1.Id, C2 = c2.Id, TlId = tlId });

        var network = repo.GetNetwork(tlId, c1.Id, maxDepth: 2).ToList();

        Assert.Contains(c1.Id, network);
        Assert.Contains(c2.Id, network);
    }
}
