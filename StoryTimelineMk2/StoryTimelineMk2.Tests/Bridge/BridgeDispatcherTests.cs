using System.Text.Json;
using StoryTimelineMk2.Bridge;

namespace StoryTimelineMk2.Tests.Bridge;

/// <summary>
/// The half of the bridge both hosts share: a message is answered whatever happens, and every
/// message in the process runs on the one pump.
/// </summary>
public class BridgeDispatcherTests
{
    /// <summary>A host as the dispatcher sees one: a channel, a fallback and a place to show errors.</summary>
    private sealed class Host
    {
        public readonly FakeChannel Channel = new();
        public readonly List<BridgeMessage> Fallen = new();
        public readonly List<string> Shown = new();
        public Action<BridgeMessage>? OnFallback;
        public readonly BridgeDispatcher Dispatcher;

        public Host()
        {
            Dispatcher = new BridgeDispatcher(new DataActions(Channel), Channel,
                m => { Fallen.Add(m); OnFallback?.Invoke(m); },
                Shown.Add);
        }
    }

    [Fact]
    public void AMessageThatCannotBeReadIsStillAnswered_WhenItsIdIsLegible()
    {
        var host = new Host();

        // A number where the action name belongs: not the shape of a message, but the id is there.
        // The page used to wait out its 30s timeout on this.
        host.Dispatcher.Dispatch("""{"action":5,"payload":{},"messageId":3}""");

        Assert.Equal(3, host.Channel.Last.GetProperty("messageId").GetInt32());
        Assert.Equal("error", host.Channel.LastPayload.GetProperty("status").GetString());
        Assert.NotEmpty(host.Channel.LastPayload.GetProperty("message").GetString()!);
        Assert.Empty(host.Shown);
    }

    [Fact]
    public void AMessageThatIsNotJsonIsShownToTheUser_SinceNoReplyCanCarryIt()
    {
        var host = new Host();

        host.Dispatcher.Dispatch("{not json");

        Assert.Empty(host.Channel.Posted);
        Assert.Contains("could not be read", Assert.Single(host.Shown));
    }

    [Fact]
    public void AMissingPayloadReadsLikeAnEmptyObject()
    {
        var host = new Host();

        // BackendAPI.send(action) posts payload: null. Handlers read it with TryGetProperty.
        host.Dispatcher.Dispatch("""{"action":"HostOnlyThing","payload":null}""");
        host.Dispatcher.Dispatch("""{"action":"HostOnlyThing"}""");

        Assert.Equal(2, host.Fallen.Count);
        Assert.All(host.Fallen, m =>
        {
            Assert.Equal(JsonValueKind.Object, m.Payload.ValueKind);
            Assert.False(m.Payload.TryGetProperty("anything", out _));
        });
    }

    [Fact]
    public void AFailureIsRepliedToARequest_AndShownForAFireAndForget()
    {
        var host = new Host();
        host.OnFallback = _ => throw new InvalidOperationException("the window is upside down");

        host.Dispatcher.Dispatch("""{"action":"HostOnlyThing","payload":{},"messageId":8}""");

        Assert.Equal(8, host.Channel.Last.GetProperty("messageId").GetInt32());
        Assert.Equal("the window is upside down", host.Channel.LastPayload.GetProperty("message").GetString());
        Assert.Contains("upside down", host.Channel.LastPayload.GetProperty("detail").GetString());
        Assert.Empty(host.Shown);   // the page shows an error reply; a box as well would say it twice

        host.Dispatcher.Dispatch("""{"action":"HostOnlyThing","payload":{}}""");

        Assert.Single(host.Channel.Posted);   // nothing to reply to
        Assert.Contains("the window is upside down", Assert.Single(host.Shown));
    }

    [Fact]
    public void EveryMessageInTheProcessRunsOnTheOnePump_OneAtATime()
    {
        // Two hosts — two browser tabs, or two windows — queueing at the same moment.
        var a = new Host();
        var b = new Host();
        int running = 0, overlaps = 0;
        var last = new ManualResetEventSlim();
        void Slow(BridgeMessage _)
        {
            if (Interlocked.Increment(ref running) > 1) Interlocked.Increment(ref overlaps);
            Thread.Sleep(2);
            Interlocked.Decrement(ref running);
        }
        a.OnFallback = Slow;
        b.OnFallback = m => { if (m.Action == "Last") last.Set(); else Slow(m); };

        Parallel.For(0, 20, i => (i % 2 == 0 ? a : b).Dispatcher.Enqueue("""{"action":"Slow","payload":{}}"""));
        // Queued after the twenty, so by the time it runs they all have.
        b.Dispatcher.Enqueue("""{"action":"Last","payload":{}}""");

        Assert.True(last.Wait(TimeSpan.FromSeconds(10)), "the pump never reached the last message");
        Assert.Equal(0, overlaps);
        Assert.Equal(21, a.Fallen.Count + b.Fallen.Count);
    }

    [Fact]
    public void WorkQueuedAfterADialogRunsOnThePump_InOrderWithMessages()
    {
        // I-5: what a host does with a picked file used to run on the UI thread, beside the pump.
        var host = new Host();
        var order = new List<string>();
        int running = 0, overlaps = 0;
        var done = new ManualResetEventSlim();
        void Step(string name)
        {
            if (Interlocked.Increment(ref running) > 1) Interlocked.Increment(ref overlaps);
            Thread.Sleep(2);
            lock (order) order.Add(name);
            Interlocked.Decrement(ref running);
        }
        host.OnFallback = m => { if (m.Action == "Last") done.Set(); else Step(m.Action); };

        host.Dispatcher.Enqueue("""{"action":"First","payload":{}}""");
        host.Dispatcher.Enqueue(() => Step("Work"));
        host.Dispatcher.Enqueue("""{"action":"Second","payload":{}}""");
        host.Dispatcher.Enqueue("""{"action":"Last","payload":{}}""");

        Assert.True(done.Wait(TimeSpan.FromSeconds(10)), "the pump never reached the last message");
        Assert.Equal(new[] { "First", "Work", "Second" }, order);
        Assert.Equal(0, overlaps);
    }

    [Fact]
    public void QueuedWorkThatThrowsIsShown_AndThePumpGoesOn()
    {
        var host = new Host();
        var done = new ManualResetEventSlim();
        host.OnFallback = _ => done.Set();

        host.Dispatcher.Enqueue(() => throw new IOException("the disk is full"));
        host.Dispatcher.Enqueue("""{"action":"Next","payload":{}}""");

        Assert.True(done.Wait(TimeSpan.FromSeconds(10)), "the pump stopped after the failed work");
        Assert.Contains("the disk is full", Assert.Single(host.Shown));
    }
}
