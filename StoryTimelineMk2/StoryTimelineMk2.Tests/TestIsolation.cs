using System.Runtime.CompilerServices;

namespace StoryTimelineMk2.Tests;

/// <summary>
/// dotnet test has no isolated data root, so without this every AppConfig.Save() in a test wrote
/// the user's real %APPDATA% config.json and every logged error went into their real app.log.
/// Runs before any test touches either; a test that needs its own file still sets it and puts
/// this one back.
/// </summary>
internal static class TestIsolation
{
    internal static readonly string Root =
        Path.Combine(Path.GetTempPath(), "StoryTimelineTests_run_" + Guid.NewGuid().ToString("N"));

    [ModuleInitializer]
    internal static void Init()
    {
        Directory.CreateDirectory(Root);
        AppConfig.ConfigPath = Path.Combine(Root, "config.json");
        Logger.LogPath = Path.Combine(Root, "app.log");
    }
}
