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
    public void LoadReadsTheSavedSettings_AndRetiresTheOldUnreadableGreys()
    {
        var saved = new AppConfig { DataRoot = @"D:\Stories", BackupInterval = "weekly", SkippedVersion = "1.1.0" };
        saved.ChromeTheme.TbSub = "#3D5166";          // the first presets' 2.3 : 1 hint text
        saved.ChromeTheme.AppAccent = "#123456";      // the user's own pick
        saved.Save();

        var cfg = AppConfig.Load();

        Assert.Equal(@"D:\Stories", cfg.DataRoot);
        Assert.Equal("weekly", cfg.BackupInterval);
        Assert.Equal("1.1.0", cfg.SkippedVersion);
        Assert.Equal("#71849e", cfg.ChromeTheme.TbSub);
        Assert.Equal("#123456", cfg.ChromeTheme.AppAccent);
    }

    [Theory]
    [InlineData(null)]                              // first run: no file yet
    [InlineData("""{ "dataRoot": "  " }""")]        // a file with no data folder in it
    public void LoadFallsBackToTheDefaults_WhenThereIsNothingToRead(string? json)
    {
        if (json != null) File.WriteAllText(AppConfig.ConfigPath, json);

        var cfg = AppConfig.Load();

        Assert.Equal(AppConfig.DefaultDataRoot, cfg.DataRoot);
        Assert.Equal("never", cfg.BackupInterval);
    }

    [Fact]
    public void ACorruptConfigFileIsReportedToTheUser_NotSilentlyReplaced()
    {
        // Falling back quietly opens a different, empty database: the user's timelines "vanish".
        File.WriteAllText(AppConfig.ConfigPath, """{ "dataRoot": "D:\\Stories", """);
        (string Message, Exception Error)? shown = null;
        var hook = AppConfig.OnLoadError;
        AppConfig.OnLoadError = (message, ex) => shown = (message, ex);
        try
        {
            var cfg = AppConfig.Load();

            Assert.Equal(AppConfig.DefaultDataRoot, cfg.DataRoot);
            Assert.NotNull(shown);
            Assert.Contains(AppConfig.ConfigPath, shown.Value.Message);
            Assert.IsType<JsonException>(shown.Value.Error, exactMatch: false);
            Assert.Contains("ERROR [AppConfig.Load]", File.ReadAllText(Logger.LogPath));
        }
        finally { AppConfig.OnLoadError = hook; }
    }

    [Theory]
    [InlineData("#0f172a", true)]
    [InlineData("#f0edf9", false)]
    [InlineData("#7f0000", true)]                   // the boundary: red 127 is still dark
    [InlineData("#800000", false)]
    [InlineData("rgb(0,0,0)", true)]                // not a hex colour: dark, the app's default
    [InlineData("", true)]
    public void IsDarkReadsTheBackgroundsRedChannel(string appBg, bool dark)
    {
        Assert.Equal(dark, new ChromeTheme { AppBg = appBg }.IsDark());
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
