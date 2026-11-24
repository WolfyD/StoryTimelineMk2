using System.Text.Json;

namespace StoryTimelineMk2.Tests;

/// <summary>
/// The config path is static, so these join the serial Database collection and point it at a
/// folder of their own (TestIsolation already keeps the run as a whole off the real config.json).
/// </summary>
[Collection("Database")]
public class AppConfigTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("st-config-").FullName;
    private readonly string _saved = AppConfig.ConfigPath;

    public AppConfigTests() => AppConfig.ConfigPath = Path.Combine(_dir, "config.json");

    public void Dispose()
    {
        AppConfig.ConfigPath = _saved;
        Directory.Delete(_dir, recursive: true);
    }

    private static string DataRootOnDisk() =>
        JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(AppConfig.ConfigPath))!.DataRoot;

    [Fact]
    public void SavesAtTheSameTimeNeitherFailNorTearTheFile()
    {
        // The update checker saves on its own thread while the UI saves a setting.
        var cfg = new AppConfig { DataRoot = @"D:\Stories" };

        Parallel.For(0, 64, _ => cfg.Save());

        Assert.Equal(@"D:\Stories", DataRootOnDisk());
        Assert.Equal([AppConfig.ConfigPath], Directory.GetFiles(_dir));
    }

    [Fact]
    public void ASaveThatFailsLeavesTheOldFileWhole()
    {
        new AppConfig { DataRoot = @"D:\Stories" }.Save();
        // Something in the way of the new file, as a full disk or a crash mid-write would be:
        // the save must say so and must not have started on config.json itself.
        Directory.CreateDirectory(AppConfig.ConfigPath + ".tmp");

        Assert.ThrowsAny<Exception>(() => new AppConfig { DataRoot = @"E:\Elsewhere" }.Save());

        Assert.Equal(@"D:\Stories", DataRootOnDisk());
    }

    [Fact]
    public void TheTestRunNeverTouchesTheUsersOwnSettingsOrLog()
    {
        // Before TestIsolation every config save in a test wrote %APPDATA%\StoryTimelineMk2\config.json
        // and every logged error went into the user's own app.log.
        Assert.StartsWith(TestIsolation.Root, _saved);
        Assert.StartsWith(TestIsolation.Root, Logger.LogPath);
    }
}
