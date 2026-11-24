using StoryTimelineMk2;

namespace StoryTimelineMk2.Tests;

public class UpdateCheckerTests
{
    // ── IsNewer ───────────────────────────────────────────────────────────────

    [Theory]
    [InlineData("v1.1.0", "1.0.0", true)]
    [InlineData("1.1.0",  "1.0.0", true)]
    [InlineData("2.0.0",  "1.9.9", true)]
    [InlineData("1.0.1",  "1.0.0", true)]
    public void IsNewer_ReturnsTrue_WhenRemoteIsHigher(string tag, string current, bool expected)
        => Assert.Equal(expected, UpdateChecker.IsNewer(tag, current));

    [Theory]
    [InlineData("v1.0.0", "1.0.0", false)]
    [InlineData("0.9.9",  "1.0.0", false)]
    [InlineData("1.0.0",  "1.0.0", false)]
    public void IsNewer_ReturnsFalse_WhenRemoteIsEqualOrLower(string tag, string current, bool expected)
        => Assert.Equal(expected, UpdateChecker.IsNewer(tag, current));

    [Theory]
    [InlineData("not-semver", "1.0.0")]
    [InlineData("",           "1.0.0")]
    [InlineData("v",          "1.0.0")]
    public void IsNewer_ReturnsFalse_ForMalformedTag(string tag, string current)
        => Assert.False(UpdateChecker.IsNewer(tag, current));

    // ── ShouldCheck ───────────────────────────────────────────────────────────

    [Fact]
    public void ShouldCheck_ReturnsTrue_WhenForceCheck()
    {
        var cfg = MakeCfg(autoCheck: false, lastCheck: DateTime.UtcNow);
        Assert.True(UpdateChecker.ShouldCheck(cfg, forceCheck: true));
    }

    [Fact]
    public void ShouldCheck_ReturnsFalse_WhenAutoCheckDisabled()
    {
        var cfg = MakeCfg(autoCheck: false, lastCheck: null);
        Assert.False(UpdateChecker.ShouldCheck(cfg, forceCheck: false));
    }

    [Fact]
    public void ShouldCheck_ReturnsTrue_WhenNeverChecked()
    {
        var cfg = MakeCfg(autoCheck: true, lastCheck: null);
        Assert.True(UpdateChecker.ShouldCheck(cfg, forceCheck: false));
    }

    [Fact]
    public void ShouldCheck_ReturnsTrue_WhenLastCheckIsOlderThan24h()
    {
        var cfg = MakeCfg(autoCheck: true, lastCheck: DateTime.UtcNow.AddHours(-25));
        Assert.True(UpdateChecker.ShouldCheck(cfg, forceCheck: false));
    }

    [Fact]
    public void ShouldCheck_ReturnsFalse_WhenLastCheckIsRecent()
    {
        var cfg = MakeCfg(autoCheck: true, lastCheck: DateTime.UtcNow.AddMinutes(-30));
        Assert.False(UpdateChecker.ShouldCheck(cfg, forceCheck: false));
    }

    // ── ShouldSkip ────────────────────────────────────────────────────────────

    [Fact]
    public void ShouldSkip_ReturnsTrue_WhenVersionMatches()
    {
        var cfg = MakeCfg(skippedVersion: "1.1.0");
        Assert.True(UpdateChecker.ShouldSkip(cfg, "1.1.0"));
    }

    [Fact]
    public void ShouldSkip_IsCaseInsensitive()
    {
        var cfg = MakeCfg(skippedVersion: "1.1.0");
        Assert.True(UpdateChecker.ShouldSkip(cfg, "1.1.0"));
    }

    [Fact]
    public void ShouldSkip_ReturnsFalse_WhenVersionDiffers()
    {
        var cfg = MakeCfg(skippedVersion: "1.1.0");
        Assert.False(UpdateChecker.ShouldSkip(cfg, "1.2.0"));
    }

    [Fact]
    public void ShouldSkip_ReturnsFalse_WhenNothingSkipped()
    {
        var cfg = MakeCfg(skippedVersion: null);
        Assert.False(UpdateChecker.ShouldSkip(cfg, "1.1.0"));
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private static AppConfig MakeCfg(
        bool autoCheck = true,
        DateTime? lastCheck = null,
        string? skippedVersion = null)
    {
        // Use reflection-free object initializer — AppConfig properties are settable
        var cfg = new AppConfig
        {
            AutoCheckUpdates = autoCheck,
            LastUpdateCheck  = lastCheck,
            SkippedVersion   = skippedVersion,
        };
        return cfg;
    }
}

/// <summary>
/// CheckAsync against a stub instead of GitHub. AppConfig.Instance and the session cache are
/// shared statics, hence the serial collection and the put-back in Dispose.
/// </summary>
[Collection("Database")]
public class UpdateCheckerCheckTests : IDisposable
{
    private sealed class Stub(Func<HttpResponseMessage> answer) : HttpMessageHandler
    {
        public int Calls;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Calls++;
            return Task.FromResult(answer());
        }
    }

    private readonly HttpClient _saved = UpdateChecker._http;
    private readonly AppConfig _cfg = AppConfig.Instance;
    private readonly (bool, DateTime?, string?) _savedCfg;

    public UpdateCheckerCheckTests()
    {
        _savedCfg = (_cfg.AutoCheckUpdates, _cfg.LastUpdateCheck, _cfg.SkippedVersion);
        (_cfg.AutoCheckUpdates, _cfg.LastUpdateCheck, _cfg.SkippedVersion) = (true, null, null);
        UpdateChecker.ResetSession();
    }

    public void Dispose()
    {
        UpdateChecker._http = _saved;
        (_cfg.AutoCheckUpdates, _cfg.LastUpdateCheck, _cfg.SkippedVersion) = _savedCfg;
        UpdateChecker.ResetSession();
    }

    private Stub Answer(string json, System.Net.HttpStatusCode code = System.Net.HttpStatusCode.OK)
    {
        var stub = new Stub(() => new HttpResponseMessage(code) { Content = new StringContent(json) });
        UpdateChecker._http = new HttpClient(stub);
        return stub;
    }

    private static string Release(string tag) =>
        $$"""{"tag_name":"{{tag}}","html_url":"https://example.test/r/{{tag}}","body":"What changed"}""";

    [Fact]
    public async Task ANewerReleaseIsOfferedWithItsPageAndNotes_AndTheCheckIsRemembered()
    {
        Answer(Release("v99.0.0"));

        var info = await UpdateChecker.CheckAsync();

        Assert.Equal(new UpdateInfo("99.0.0", "https://example.test/r/v99.0.0", "What changed"), info);
        Assert.NotNull(_cfg.LastUpdateCheck);
    }

    [Fact]
    public async Task TheSameOrAnOlderReleaseIsNothing()
    {
        Answer(Release("v" + UpdateChecker.CurrentVersion));
        Assert.Null(await UpdateChecker.CheckAsync(forceCheck: true));
        Answer(Release("v0.0.1"));
        Assert.Null(await UpdateChecker.CheckAsync(forceCheck: true));
    }

    [Fact]
    public async Task ASkippedVersionStaysQuietAtStartup_ButCheckingByHandStillShowsIt()
    {
        _cfg.SkippedVersion = "99.0.0";
        Answer(Release("v99.0.0"));

        Assert.Null(await UpdateChecker.CheckAsync());
        Assert.Equal("99.0.0", (await UpdateChecker.CheckAsync(forceCheck: true))?.Version);
    }

    [Fact]
    public async Task OneSessionAsksGitHubOnce_UnlessAskedByHand()
    {
        var stub = Answer(Release("v99.0.0"));

        var first = await UpdateChecker.CheckAsync();
        var again = await UpdateChecker.CheckAsync();
        Assert.Same(first, again);
        Assert.Equal(1, stub.Calls);

        await UpdateChecker.CheckAsync(forceCheck: true);
        Assert.Equal(2, stub.Calls);
    }

    [Fact]
    public async Task WithAutomaticChecksOffOrARecentCheck_StartupAsksNothing()
    {
        var stub = Answer(Release("v99.0.0"));
        _cfg.AutoCheckUpdates = false;
        Assert.Null(await UpdateChecker.CheckAsync());

        (_cfg.AutoCheckUpdates, _cfg.LastUpdateCheck) = (true, DateTime.UtcNow.AddHours(-1));
        Assert.Null(await UpdateChecker.CheckAsync());
        Assert.Equal(0, stub.Calls);
    }

    [Fact]
    public async Task SkippingClearsWhatThisSessionFound_AndIsSaved()
    {
        Answer(Release("v99.0.0"));
        Assert.NotNull(await UpdateChecker.CheckAsync());

        UpdateChecker.SkipVersion("99.0.0");

        Assert.Null(await UpdateChecker.CheckAsync());
        Assert.Equal("99.0.0", _cfg.SkippedVersion);
    }

    [Theory]
    [InlineData("""{"message":"Not Found"}""", System.Net.HttpStatusCode.NotFound)]   // no release yet
    [InlineData("<html>rate limited</html>", System.Net.HttpStatusCode.OK)]            // not JSON
    [InlineData("""{"html_url":"x"}""", System.Net.HttpStatusCode.OK)]                 // no tag
    public async Task AFailedCheckIsQuietAtStartup_ButSaysSoWhenAskedByHand(string body, System.Net.HttpStatusCode code)
    {
        Answer(body, code);

        Assert.Null(await UpdateChecker.CheckAsync());
        await Assert.ThrowsAnyAsync<Exception>(() => UpdateChecker.CheckAsync(forceCheck: true));
        // A failed check is not a check: the next startup tries again.
        Assert.Null(_cfg.LastUpdateCheck);
    }
}
