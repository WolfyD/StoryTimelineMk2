using System.Text.Json;
using Dapper;
using StoryTimelineMk2.Bridge;
using StoryTimelineMk2.Tests.Bridge;
using StoryTimelineMk2.Tests.Database;

namespace StoryTimelineMk2.Tests;

/// <summary>
/// The service is fire-and-forget: every call returns at once and does its work on the pool, so
/// each test waits for what it expects to land. Seeded (StatsDbInitializer): the character
/// test_character earns 1 point for any "created" event and has tiers at 5 and 20 points.
/// </summary>
[Collection("Database")]
public class StatsServiceTests : IDisposable
{
    private readonly StatsDbContext _db = new();
    // Held here: the hub keeps only a weak reference.
    private readonly FakeChannel _page = new();

    public StatsServiceTests()
    {
        BridgeHub.Clear();
        BridgeHub.Register(_page);
    }

    public void Dispose()
    {
        BridgeHub.Clear();
        _db.Dispose();
    }

    private static async Task Until(Func<bool> done, string what)
    {
        for (var end = DateTime.UtcNow.AddSeconds(10); DateTime.UtcNow < end; await Task.Delay(25))
            if (done()) return;
        Assert.Fail($"timed out waiting for {what}");
    }

    private int Events() { using var c = _db.OpenConnection(); return c.QuerySingle<int>("SELECT COUNT(*) FROM item_events"); }
    private static int Points() => new StoryTimelineMk2.Database.StatsRepo().GetCharacterProgress("test_character")?.PointsTotal ?? 0;
    private List<string> Pushed() => _page.Posted.ToList()
        .Where(m => m.GetProperty("action").GetString() == "AchievementUnlocked")
        .Select(m => m.GetProperty("payload").GetProperty("achievementKey").GetString()!).ToList();

    [Fact]
    public async Task EachTierIsAnnouncedOnceWhenItsPointsAreReached()
    {
        for (int i = 1; i <= 21; i++)
        {
            StatsService.RecordItemEvent("created", 1, timelineId: 3);
            await Until(() => Events() == i, $"event {i}");
            await Until(() => Points() == i, $"point {i}");
            if (i == 4) Assert.Empty(Pushed());
            if (i == 5) await Until(() => Pushed().Count == 1, "the first tier");
        }
        await Until(() => Pushed().Count == 2, "the second tier");
        await Task.Delay(200);

        Assert.Equal(["test_character_tier_1", "test_character_tier_2"], Pushed());
        var first = _page.Posted.First().GetProperty("payload");
        Assert.Equal("milestone", first.GetProperty("tier").GetString());
        Assert.Equal("test_character", first.GetProperty("characterKey").GetString());
        Assert.Equal("Test Character", first.GetProperty("characterName").GetString());
        Assert.Equal("Apprentice Chronicler", first.GetProperty("title").GetString());
    }

    [Fact]
    public async Task EventsArrivingTogetherStillAnnounceEachTierOnce()
    {
        // A bulk create would fire one event per item, all at once. Each event adds its point, reads
        // the total back and then moves the tier on — not atomic, so two could both announce a tier.
        // ponytail: never seen in ten runs (SQLite's write lock spreads them out) and nothing calls
        // RecordItemEvent yet (BL-12); a lock around CheckCharacterProgress if this ever fails.
        for (int i = 0; i < 25; i++) StatsService.RecordItemEvent("created", 1, timelineId: null);

        await Until(() => Points() == 25, "every point");
        await Until(() => Pushed().Count >= 2, "both tiers");
        await Task.Delay(300);

        Assert.Equal(["test_character_tier_1", "test_character_tier_2"], Pushed().Order().ToList());
    }

    [Fact]
    public async Task AnEventNoCharacterCountsIsStoredAndAnnouncesNothing()
    {
        StatsService.RecordItemEvent("deleted", 1, timelineId: 3);
        await Until(() => Events() == 1, "the event");
        await Task.Delay(100);

        Assert.Empty(Pushed());
        Assert.Equal(0, Points());
    }

    [Fact]
    public async Task TheDevTriggersAnnounceAKnownDefAndIgnoreAnUnknownOne()
    {
        StatsService.TriggerTestAchievement("no_such_key");
        StatsService.TriggerTestAchievement("test_achievement");
        await Until(() => Pushed().Count == 1, "the known one");
        StatsService.TriggerRandom("milestone");
        await Until(() => Pushed().Count == 2, "the random milestone");
        StatsService.TriggerRandom("legendary"); // no def of that tier
        await Task.Delay(100);

        Assert.Equal(["test_achievement", "test_milestone"], Pushed());
        Assert.Equal(JsonValueKind.Null, _page.Posted[0].GetProperty("payload").GetProperty("imageBase64").ValueKind);
        Assert.Equal(["test_achievement", "test_milestone"], StatsService.GetAllKeysSummary()
            .Select(o => JsonSerializer.SerializeToElement(o).GetProperty("key").GetString()).ToList());
    }

    [Fact]
    public async Task APictureNextToTheAppGoesOutAsADataUriAndAMissingOneAsNothing()
    {
        string dir = Path.Combine(AppContext.BaseDirectory, "Resources");
        Directory.CreateDirectory(dir);
        string file = Path.Combine(dir, "stats-test.jpg");
        File.WriteAllBytes(file, [1, 2, 3]);
        try
        {
            using (var c = _db.OpenConnection())
            {
                c.Execute("UPDATE achievement_defs SET image_path = 'stats-test.jpg' WHERE achievement_key = 'test_achievement'");
                c.Execute("UPDATE achievement_defs SET image_path = 'not-there.png' WHERE achievement_key = 'test_milestone'");
            }
            StatsService.TriggerTestAchievement("test_achievement");
            await Until(() => Pushed().Count == 1, "the first");
            StatsService.TriggerTestAchievement("test_milestone");
            await Until(() => Pushed().Count == 2, "the second");

            string? Image(int i) => _page.Posted[i].GetProperty("payload").GetProperty("imageBase64").GetString();
            Assert.Equal("data:image/jpeg;base64,AQID", Image(0));
            Assert.Null(Image(1));

            // One that is there but cannot be read: still no picture, but it is in the log now. It
            // used to go without a word.
            using (new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.None))
            {
                StatsService.TriggerTestAchievement("test_achievement");
                await Until(() => Pushed().Count == 3, "the third");
            }
            Assert.Null(Image(2));
            Assert.Contains("StatsService/LoadImage", File.ReadAllText(Logger.LogPath));
        }
        finally { File.Delete(file); }
    }
}
