using System.Windows.Forms;
using StoryTimelineMk2.Bridge;

namespace StoryTimelineMk2.Tests.Bridge;

/// <summary>
/// The page end of the bridge. Data actions reply and broadcast from the dispatcher's pump, and
/// WebView2 takes a message only on the thread that made it, so the channel hops there first.
/// </summary>
public class WebViewChannelTests
{
    private sealed class Poster
    {
        public readonly List<(string Json, int Thread)> Calls = new();
        public void Post(string json) { lock (Calls) Calls.Add((json, Environment.CurrentManagedThreadId)); }
    }

    /// <summary>Runs <paramref name="post"/> on a thread that is surely not this one. Blocking on a
    /// Task.Run can inline it onto the waiting thread, which is the window's own: the hop under test
    /// was then skipped, and the closed-window test failed about one run in four.</summary>
    private static bool OffThread(Func<bool> post)
    {
        bool posted = false;
        var thread = new Thread(() => posted = post());
        thread.Start();
        thread.Join();
        return posted;
    }

    [Fact]
    public void AMessageFromThePumpIsPostedOnTheWindowsThread()
    {
        var poster = new Poster();
        using var window = new Control();
        window.CreateControl();
        _ = window.Handle;
        var channel = new WebViewChannel(poster.Post, window);

        Assert.True(OffThread(() => channel.Post(new { action = "Ping" })));
        Application.DoEvents();

        var call = Assert.Single(poster.Calls);
        Assert.Equal(Environment.CurrentManagedThreadId, call.Thread);
        Assert.Equal("{\"action\":\"Ping\"}", call.Json);
    }

    [Fact]
    public void AReplyToAWindowThatHasJustClosedIsDroppedNotPostedFromThePump()
    {
        // The pump was still on the page's last message when its window closed (the handle goes
        // first). The reply then went straight to WebView2 from the pump, which threw "UI thread
        // only" into the log as an error — seen in the real-app run of 2026-11-24.
        var poster = new Poster();
        var window = new Control();
        window.CreateControl();
        _ = window.Handle;
        var channel = new WebViewChannel(poster.Post, window);
        window.Dispose();

        Assert.False(OffThread(() => channel.Post(new { action = "Ping" })));
        Application.DoEvents();
        Assert.Empty(poster.Calls);

        // On its own thread it still tries: there it is the caller's own WebView2 to ask.
        Assert.True(channel.Post(new { action = "Ping" }));
        Assert.Single(poster.Calls);
    }
}
