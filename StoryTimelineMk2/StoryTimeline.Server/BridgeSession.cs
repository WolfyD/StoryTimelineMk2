using System.Buffers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using StoryTimelineMk2.Bridge;

namespace StoryTimelineMk2.Server
{
    /// <summary>
    /// One open page, talking the same JSON the WebView2 bridge talks: <c>{ action, payload,
    /// messageId }</c> in, <c>{ messageId, payload }</c> back for a reply and <c>{ action,
    /// payload }</c> for an unprompted push. Only the pipe is different; the dispatching is the
    /// shared <see cref="BridgeDispatcher"/>.
    /// </summary>
    internal sealed class BridgeSession
    {
        /// <summary>A page that sends more than this in one message is not one of ours.</summary>
        internal const int MaxMessageBytes = 8 * 1024 * 1024;

        /// <summary>Its own type so the catch in <see cref="RunAsync"/> cannot take anything else.</summary>
        private sealed class MessageTooBigException(string message) : Exception(message);

        /// <summary>
        /// Outbound messages queue here instead of being written straight to the socket: a
        /// WebSocket allows one send at a time, and <see cref="IBridgeChannel.Post"/> is a
        /// fire-and-forget bool that handlers call from wherever they happen to be.
        /// </summary>
        private sealed class Outbox : IBridgeChannel
        {
            private readonly Channel<string> _queue =
                Channel.CreateUnbounded<string>(new UnboundedChannelOptions { SingleReader = true });

            public ChannelReader<string> Reader => _queue.Reader;

            public bool Post(object message)
            {
                string json;
                try
                {
                    json = JsonSerializer.Serialize(message);
                }
                catch (Exception ex)
                {
                    Logger.Error("Bridge/Serialize", ex);
                    return false;
                }
                // False once the page has gone: the hub drops the channel rather than retrying.
                return _queue.Writer.TryWrite(json);
            }

            public void Close() => _queue.Writer.TryComplete();
        }

        /// <summary>
        /// Runs one connection until the page closes it or <paramref name="cancel"/> fires.
        /// </summary>
        public static async Task RunAsync(WebSocket socket, CancellationToken cancel)
        {
            var outbox = new Outbox();
            // The server has no window to put a box on; a failure with no reply goes to the
            // terminal the server was started from, and to the log like everything else.
            var dispatcher = new BridgeDispatcher(new DataActions(outbox), outbox,
                host: message => NotAvailable(message, outbox),
                showError: text => Console.Error.WriteLine(text));
            BridgeHub.Register(outbox);

            Task pump = PumpAsync(socket, outbox, cancel);
            try
            {
                await ReceiveAsync(socket, dispatcher, cancel);
            }
            catch (OperationCanceledException)
            {
                // The page navigated away or closed. Not an error.
            }
            catch (WebSocketException ex)
            {
                Logger.Warn("Bridge/Receive", ex.Message);
            }
            catch (MessageTooBigException ex)
            {
                // The page hears it as a closed socket and tells the user to reload (api.ts).
                Logger.Error("Bridge/Receive", ex);
                try
                {
                    await socket.CloseOutputAsync(WebSocketCloseStatus.MessageTooBig, ex.Message, CancellationToken.None);
                }
                catch (Exception closeEx) { Logger.Warn("Bridge/Receive", closeEx.Message); }
            }
            finally
            {
                BridgeHub.Unregister(outbox);
                outbox.Close();
                try { await pump; }
                catch (OperationCanceledException) { }
                catch (Exception ex) { Logger.Error("Bridge/Pump", ex); }
            }
        }

        /// <summary>
        /// Windows, file dialogs and the shell have no server equivalent yet (BL-68 phase 3).
        /// Answer rather than hang, and say which action it was.
        /// </summary>
        private static void NotAvailable(BridgeMessage message, IBridgeChannel channel)
        {
            Logger.Warn("Bridge/Route", $"Action not available in the browser build: {message.Action}");
            if (message.MessageId == null) return;
            channel.Post(new
            {
                messageId = message.MessageId,
                payload = new
                {
                    status = "error",
                    message = $"'{message.Action}' is not available in the browser build yet.",
                },
            });
        }

        /// <summary>Drains the outbox to the socket, one message at a time.</summary>
        private static async Task PumpAsync(WebSocket socket, Outbox outbox, CancellationToken cancel)
        {
            await foreach (string json in outbox.Reader.ReadAllAsync(cancel))
            {
                if (socket.State != WebSocketState.Open) break;
                await socket.SendAsync(Encoding.UTF8.GetBytes(json), WebSocketMessageType.Text,
                                       endOfMessage: true, cancel);
            }
        }

        private static async Task ReceiveAsync(WebSocket socket, BridgeDispatcher dispatcher,
                                               CancellationToken cancel)
        {
            byte[] buffer = ArrayPool<byte>.Shared.Rent(16 * 1024);
            try
            {
                while (socket.State == WebSocketState.Open && !cancel.IsCancellationRequested)
                {
                    string? json = await ReadMessageAsync(socket, buffer, cancel);
                    if (json == null) return;               // the page closed the connection
                    dispatcher.Enqueue(json);
                }
            }
            finally
            {
                ArrayPool<byte>.Shared.Return(buffer);
            }
        }

        /// <summary>Reassembles one logical message; null when the socket closed instead.</summary>
        private static async Task<string?> ReadMessageAsync(WebSocket socket, byte[] buffer,
                                                            CancellationToken cancel)
        {
            using var message = new MemoryStream();
            while (true)
            {
                ValueWebSocketReceiveResult result = await socket.ReceiveAsync(buffer.AsMemory(), cancel);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    await socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, cancel);
                    return null;
                }

                message.Write(buffer, 0, result.Count);
                if (message.Length > MaxMessageBytes)
                    throw new MessageTooBigException(
                        $"Bridge message exceeded {MaxMessageBytes} bytes; closing the connection.");

                if (result.EndOfMessage) break;
            }
            return Encoding.UTF8.GetString(message.GetBuffer(), 0, (int)message.Length);
        }
    }
}
