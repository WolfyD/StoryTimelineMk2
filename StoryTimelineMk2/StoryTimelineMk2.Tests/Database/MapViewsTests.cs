using SkiaSharp;
using StoryTimelineMk2.Database;

namespace StoryTimelineMk2.Tests.Database;

/// <summary>
/// The capped copies a map is drawn from (BL-16). The pictures are written with absolute paths into
/// the test's own folder; the copies land in its media folder, as they do in the app.
/// </summary>
[Collection("Database")]
public class MapViewsTests : IDisposable
{
    private readonly DbTestContext _db = new();

    public void Dispose() => _db.Dispose();

    private string Picture(int w, int h, string name, SKEncodedImageFormat format = SKEncodedImageFormat.Png)
    {
        using var bmp = new SKBitmap(w, h);
        using (var canvas = new SKCanvas(bmp)) canvas.Clear(SKColors.SeaGreen);
        string path = Path.Combine(_db.TempDir, name);
        using var data = bmp.Encode(format, 90);
        using var fs = File.Create(path);
        data.SaveTo(fs);
        return path;
    }

    private static MapItem Map(string pictureId, string path, int? w, int? h) =>
        new() { Id = Guid.NewGuid().ToString(), Name = "World", PictureId = pictureId, PicturePath = path, PictureWidth = w, PictureHeight = h };

    private static int LongEdge(string relative)
    {
        using var codec = SKCodec.Create(MediaRepo.ResolvePath(relative));
        return Math.Max(codec.Info.Width, codec.Info.Height);
    }

    [Fact]
    public void ASmallPictureIsDrawnAsItIs()
    {
        string path = Picture(800, 600, "small.png");
        var map = Map("p-small", path, 800, 600);

        MapViews.Ensure(map);

        Assert.Equal(path, map.OverviewPath);
        Assert.Equal(path, map.DetailPath);
        Assert.Null(map.ViewError);
    }

    [Fact]
    public void ABigPictureGetsBothCappedCopies_AndTheNextLookFindsThemOnDisk()
    {
        string path = Picture(5000, 1000, "big.jpg", SKEncodedImageFormat.Jpeg);
        var map = Map("p-big", path, 5000, 1000);

        MapViews.Ensure(map);

        Assert.Equal("mapviews/p-big-ov.webp", map.OverviewPath);
        Assert.Equal("mapviews/p-big-dt.webp", map.DetailPath);
        Assert.Equal(MapViews.OverviewCap, LongEdge(map.OverviewPath!));
        Assert.Equal(MapViews.DetailCap, LongEdge(map.DetailPath!));

        // GetMaps' look: no generating, and nothing missing.
        var again = Map("p-big", path, 5000, 1000);
        MapViews.Attach([again]);
        Assert.Equal("mapviews/p-big-ov.webp", again.OverviewPath);
        Assert.Equal(MapViews.FilesFor("p-big").ToList(),
            new[] { "ov", "dt" }.Select(t => MediaRepo.ResolvePath($"mapviews/p-big-{t}.webp")).ToList());
    }

    [Fact]
    public void BetweenTheCaps_OnlyTheOverviewIsACopy()
    {
        string path = Picture(3000, 3000, "mid.jpg", SKEncodedImageFormat.Jpeg);
        var map = Map("p-mid", path, 3000, 3000);

        MapViews.Ensure(map);

        Assert.Equal("mapviews/p-mid-ov.webp", map.OverviewPath);
        Assert.Equal(path, map.DetailPath);
    }

    [Fact]
    public void WithNoSizeOnRecordTheHeaderIsRead_AndAnUnreadableFileIsDrawnAsItIs()
    {
        // Pictures imported before the size columns were written.
        string path = Picture(4500, 100, "old.jpg", SKEncodedImageFormat.Jpeg);
        var map = Map("p-old", path, null, null);
        MapViews.Ensure(map);
        Assert.Equal("mapviews/p-old-dt.webp", map.DetailPath);

        string junk = Path.Combine(_db.TempDir, "junk.png");
        File.WriteAllText(junk, "not a picture");
        var broken = Map("p-junk", junk, null, null);
        MapViews.Ensure(broken);
        Assert.Equal(junk, broken.OverviewPath);
    }

    [Fact]
    public void AMapWithNoPictureNeedsNothing()
    {
        var map = new MapItem { Id = "m", Name = "Blank" };
        MapViews.Ensure(map);
        MapViews.Attach([map]);
        Assert.Null(map.OverviewPath);
        Assert.Null(map.ViewError);
    }

    [Fact]
    public void ACopyThatCannotBeWrittenSaysWhyOnTheMap()
    {
        // Claims to be big, but is not a picture at all: there is nothing to reduce.
        string junk = Path.Combine(_db.TempDir, "fake.jpg");
        File.WriteAllText(junk, "not a picture");
        var map = Map("p-fake", junk, 9000, 9000);

        MapViews.Ensure(map);

        Assert.Null(map.OverviewPath);
        Assert.False(string.IsNullOrEmpty(map.ViewError));
    }

    [Fact]
    public async Task OpeningAMapWhileItsCopiesAreStillBeingWrittenWaitsForThem()
    {
        // The Map window lists its maps (GetMaps → Attach starts writing the missing copies off the
        // pump) and at once asks for the one it shows (EnsureMapViews → Ensure). When the background
        // had already started on that picture, Ensure took what was on disk — nothing — and the map
        // opened as a blank canvas with no word of why, until the window was opened again.
        string path = Picture(6000, 6000, "huge.png");
        var listed = Map("p-huge", path, 6000, 6000);
        var shown = Map("p-huge", path, 6000, 6000);

        var background = Task.Run(() => MapViews.Ensure(listed));
        // A 6000² PNG takes well over this to open, reduce twice and encode.
        await Task.Delay(150);
        Assert.False(background.IsCompleted, "the first writer finished before the second asked; the test proves nothing");

        MapViews.Ensure(shown);

        Assert.Equal("mapviews/p-huge-ov.webp", shown.OverviewPath);
        Assert.Equal("mapviews/p-huge-dt.webp", shown.DetailPath);
        await background;
    }
}
