using System.Text.Json;
using StoryTimelineMk2.Bridge;
using StoryTimelineMk2.Tests.Database;

namespace StoryTimelineMk2.Tests.Bridge;

/// <summary>
/// One page talking to <see cref="DataActions"/> over a fresh database: <see cref="Ask"/> sends what
/// the page sends and returns the reply's payload, <see cref="Pages"/> hears every broadcast. The hub
/// is static, so every user of this is in the Database collection.
/// </summary>
internal sealed class BridgeBench : IDisposable
{
    public readonly DbTestContext Db = new();
    public readonly FakeChannel Replies = new();
    public readonly FakeChannel Pages = new();
    public readonly DataActions Data;

    public BridgeBench()
    {
        BridgeHub.Clear();
        BridgeHub.Register(Pages);
        Data = new DataActions(Replies);
    }

    /// <summary>The payload as an object (serialized as the page would) or as raw JSON text.</summary>
    public JsonElement Ask(string action, object? payload = null)
    {
        string json = payload as string ?? JsonSerializer.Serialize(payload ?? new { });
        var message = JsonSerializer.Deserialize<BridgeMessage>(
            $$"""{"action":"{{action}}","payload":{{json}},"messageId":7}""")!;
        int before = Replies.Posted.Count;
        Assert.True(Data.TryHandle(message), $"{action} is not a data action");
        Assert.True(Replies.Posted.Count == before + 1, $"{action} sent {Replies.Posted.Count - before} replies");
        return Replies.LastPayload;
    }

    /// <summary>Sends an action the page fires and forgets: no reply is expected.</summary>
    public void Send(string action, object payload)
    {
        var message = JsonSerializer.Deserialize<BridgeMessage>(
            $$"""{"action":"{{action}}","payload":{{JsonSerializer.Serialize(payload)}}}""")!;
        Assert.True(Data.TryHandle(message));
    }

    /// <summary>The payloads of every broadcast named <paramref name="action"/>, oldest first.</summary>
    public List<JsonElement> Pushed(string action) => Pages.Posted
        .Where(p => p.GetProperty("action").GetString() == action)
        .Select(p => p.GetProperty("payload")).ToList();

    public static string Status(JsonElement reply) => reply.GetProperty("status").GetString()!;

    public void Dispose()
    {
        BridgeHub.Clear();
        Db.Dispose();
    }
}
