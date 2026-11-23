namespace StoryTimelineMk2.Tests;

/// <summary>
/// The log is static, so these join the serial Database collection and point it at a temp folder
/// for the duration. dotnet test has no isolated root, so the default path is the user's real log.
/// </summary>
[Collection("Database")]
public class LoggerTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("st-log-").FullName;
    private readonly string _saved = Logger.LogPath;

    public LoggerTests() => Logger.LogPath = Path.Combine(_dir, "app.log");

    public void Dispose()
    {
        Logger.LogPath = _saved;
        Directory.Delete(_dir, recursive: true);
    }

    private static void FillToRollSize() => File.WriteAllBytes(Logger.LogPath, new byte[5 * 1024 * 1024]);

    [Fact]
    public void AFullLogRollsToOnePreviousGeneration()
    {
        FillToRollSize();

        Logger.Info("Test", "after the roll");

        Assert.Equal(5 * 1024 * 1024, new FileInfo(Path.Combine(_dir, "app.1.log")).Length);
        Assert.Contains("after the roll", File.ReadAllText(Logger.LogPath));
    }

    [Fact]
    public void ALogThatCannotRollStillWritesTheLine()
    {
        FillToRollSize();
        // A directory where the roll target goes: File.Move cannot overwrite it.
        Directory.CreateDirectory(Path.Combine(_dir, "app.1.log"));

        Logger.Error("Test", "must not be lost");

        Assert.Contains("must not be lost", File.ReadAllText(Logger.LogPath));
    }
}
