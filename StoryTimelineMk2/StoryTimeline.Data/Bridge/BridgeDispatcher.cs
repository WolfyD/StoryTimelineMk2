using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    /// <summary>
    /// The half of the bridge both hosts share. A message comes in as the page sent it; it is
    /// parsed, run on the one pump, and answered whatever happens — a request that carried a
    /// messageId gets a reply, because the page's promise is waiting on it. The host supplies the
    /// two things that differ: where an action the data layer does not know goes (a window on the
    /// desktop, a refusal in the browser build), and how to tell the user about a failure when
    /// there is no reply to carry it (a MessageBox, or the console).
    /// </summary>
    public sealed class BridgeDispatcher
    {
        /// <summary>
        /// Where every message in the process runs, one at a time and in arrival order — what the
        /// shared UI thread used to give the single SQLite file for free. One chain for every
        /// window's router and every browser tab's session alike, so two tabs saving at the same
        /// moment can no longer race each other.
        /// ponytail: a continuation chain, not a worker with a queue. If one slow action ever has
        /// to stop holding up the rest, give the read-only actions a second chain.
        /// </summary>
        private static Task _pump = Task.CompletedTask;
        private static readonly object _pumpGate = new();

        /// <summary>What a message without a payload gets, so a handler can read it like any other.</summary>
        private static readonly JsonElement EmptyPayload = JsonSerializer.Deserialize<JsonElement>("{}");

        private readonly DataActions _data;
        private readonly IBridgeChannel _channel;
        private readonly Action<BridgeMessage> _host;
        private readonly Action<string> _showError;

        /// <param name="host">Runs an action the data layer did not take. Exceptions come back here.</param>
        /// <param name="showError">Tells the user about a failure that has no reply to carry it.</param>
        public BridgeDispatcher(DataActions data, IBridgeChannel channel,
                                Action<BridgeMessage> host, Action<string> showError)
        {
            _data = data;
            _channel = channel;
            _host = host;
            _showError = showError;
        }

        /// <summary>Queues one message, as the page sent it. Returns at once.</summary>
        public void Enqueue(string json)
        {
            lock (_pumpGate)
                _pump = _pump.ContinueWith(_ => Dispatch(json), TaskScheduler.Default);
        }

        /// <summary>
        /// Queues work that is not a message: what the desktop host does with the file a dialog
        /// returned. The dialog cannot run on the pump, because a modal dialog there stops every
        /// window's bridge until it closes. Running the work on the UI thread raced the pump (I-5).
        /// The work replies for itself. Anything it lets through is logged and shown here.
        /// </summary>
        public void Enqueue(Action work)
        {
            lock (_pumpGate)
                _pump = _pump.ContinueWith(_ =>
                {
                    try { work(); }
                    catch (Exception ex)
                    {
                        Logger.Error("Bridge/QueuedWork", ex);
                        _showError(Describe("A file action failed", ex));
                    }
                }, TaskScheduler.Default);
        }

        /// <summary>Runs one message to completion and answers it, whatever happens.</summary>
        internal void Dispatch(string json)
        {
            BridgeMessage? message = Parse(json);
            if (message == null) return;

            try
            {
                if (!_data.TryHandle(message)) _host(message);
            }
            catch (Exception ex)
            {
                // The one safety net: log the full stack and always answer, so the page's promise
                // rejects now instead of waiting out its 30s timeout. The page shows every error
                // reply it gets — in the dialog that asked, or through its own net — so telling
                // the user here as well would say it twice. Only a fire-and-forget message has
                // no reply to carry the news, and that one goes to the host.
                Logger.Error($"Bridge/{message.Action}", ex);
                if (message.MessageId != null) ReplyError(message.MessageId, ex);
                else _showError(Describe($"Action '{message.Action}' failed", ex));
            }
        }

        /// <summary>The message, or null once its failure has been logged and answered.</summary>
        private BridgeMessage? Parse(string json)
        {
            try
            {
                var message = JsonSerializer.Deserialize<BridgeMessage>(json)
                    ?? throw new JsonException("The message was empty.");
                if (message.Payload.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null)
                    message.Payload = EmptyPayload;
                return message;
            }
            catch (Exception ex)
            {
                // Not the shape of a message, or not JSON at all. Answer if the id is still
                // legible, so the page does not wait out its timeout; tell the user either way.
                Logger.Error("Bridge/Parse", ex);
                int? id = ReadMessageId(json);
                if (id != null) ReplyError(id, ex);
                else _showError(Describe("A message from the page could not be read", ex));
                return null;
            }
        }

        /// <summary>The id of a request whose shape was otherwise wrong, if that much is legible.</summary>
        private static int? ReadMessageId(string json)
        {
            try
            {
                using var doc = JsonDocument.Parse(json);
                return doc.RootElement.ValueKind == JsonValueKind.Object
                    && doc.RootElement.TryGetProperty("messageId", out var id)
                    && id.ValueKind == JsonValueKind.Number
                    && id.TryGetInt32(out int n) ? n : null;
            }
            catch (JsonException)
            {
                return null;
            }
        }

        private void ReplyError(int? messageId, Exception ex)
            => _channel.Post(new
            {
                messageId,
                payload = new { status = "error", message = ex.Message, detail = ex.ToString() },
            });

        private static string Describe(string what, Exception ex)
            => $"{what}:\n\n{ex.Message}\n\nThe full details were written to the error log:\n{Logger.LogPath}";
    }
}
