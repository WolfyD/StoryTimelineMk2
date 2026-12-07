using System.Windows.Forms;
using StoryTimelineMk2.Forms;

namespace StoryTimelineMk2.Tests.Forms;

/// <summary>
/// One window kept warm before it is asked for (R-H2). Plain forms stand in for the WebView2 windows,
/// whose browser needs the runtime; the real ones are opened by the e2e-real specs.
/// </summary>
[Collection("Database")] // a failed warm writes the shared log
public class PrewarmerTests
{
    private sealed class Counted
    {
        public int Made;
        public readonly List<Form> Forms = new();
        public Form Make() { Made++; var f = new Form(); Forms.Add(f); return f; }
    }

    [Fact]
    public async Task OneIsWarmedAndHandedOutOnce()
    {
        var c = new Counted();
        var warm = new Prewarmer<Form>(c.Make, _ => Task.CompletedTask);

        await warm.Begin();

        Assert.Same(c.Forms[0], warm.Take());
        Assert.Null(warm.Take());
    }

    [Fact]
    public async Task NoSecondIsBuiltWhileOneIsWarmOrWarming()
    {
        var c = new Counted();
        var gate = new TaskCompletionSource();
        var warm = new Prewarmer<Form>(c.Make, _ => gate.Task);

        var first = warm.Begin();
        await warm.Begin().WaitAsync(TimeSpan.FromSeconds(5));   // still warming: returns at once, or the guard is gone
        Assert.Null(warm.Take());       // and not ready yet
        gate.SetResult();
        await first;
        await warm.Begin();             // warm already

        Assert.Equal(1, c.Made);
        Assert.Same(c.Forms[0], warm.Take());
        await warm.Begin();             // taken: the next one warms
        Assert.Equal(2, c.Made);
    }

    [Fact]
    public async Task OneClosedWhileWaitingIsNotHandedOut()
    {
        var c = new Counted();
        var warm = new Prewarmer<Form>(c.Make, _ => Task.CompletedTask);
        await warm.Begin();

        c.Forms[0].Dispose();

        Assert.Null(warm.Take());
    }

    [Fact]
    public async Task AFailedWarmIsLoggedThrownAwayAndTriedAgainNextTime()
    {
        var c = new Counted();
        bool fail = true;
        var warm = new Prewarmer<Form>(c.Make, _ => fail ? throw new InvalidOperationException("no runtime") : Task.CompletedTask);

        await warm.Begin();

        Assert.Null(warm.Take());
        Assert.True(c.Forms[0].IsDisposed);
        Assert.Contains("Form.Prewarm", File.ReadAllText(Logger.LogPath));
        Assert.Contains("no runtime", File.ReadAllText(Logger.LogPath));

        fail = false;
        await warm.Begin();
        Assert.Same(c.Forms[1], warm.Take());
    }

    [Fact]
    public async Task AWindowThatCannotBeBuiltIsLoggedAndTriedAgainNextTime()
    {
        int tries = 0;
        var warm = new Prewarmer<Form>(() => ++tries == 1 ? throw new InvalidOperationException("no handle") : new Form(), _ => Task.CompletedTask);

        await warm.Begin();
        Assert.Null(warm.Take());
        Assert.Contains("no handle", File.ReadAllText(Logger.LogPath));

        await warm.Begin();
        using var built = warm.Take();
        Assert.NotNull(built);
    }
}
