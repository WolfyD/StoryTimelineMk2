using Microsoft.Web.WebView2.Core;
using System;
using System.Text.Json;
using System.Windows.Forms;

namespace StoryTimelineMk2.Bridge
{
    /// <summary>
    /// One WebView2 page as a bridge channel. Serialization lives here rather than in the hub
    /// because the wire format belongs to the transport — WebView2 takes a JSON string, the
    /// local server (BL-68) will take bytes — while the JSON shape must stay identical.
    /// </summary>
    internal sealed class WebViewChannel : IBridgeChannel
    {
        private readonly Action<string> _post;
        private readonly Control? _ui;
        // Made where its WebView2 was: the router builds it on the UI thread.
        private readonly int _uiThread = Environment.CurrentManagedThreadId;

        public WebViewChannel(CoreWebView2 webView, Control? ui = null) : this(webView.PostWebMessageAsJson, ui) { }

        /// <summary>For tests: a CoreWebView2 cannot be made outside a window.</summary>
        internal WebViewChannel(Action<string> post, Control? ui = null)
        {
            _post = post;
            _ui = ui;
        }

        /// <summary>
        /// Once the WebView2 control is disposed (browser process killed, window torn down)
        /// posting throws InvalidOperationException, and a caller like f_Timeline's FormClosing
        /// must not die on it — there is simply nobody left to tell, so log it and report failure.
        /// </summary>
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

            // Replies run on the UI thread already; achievement broadcasts come off a Task.Run,
            // and PostWebMessageAsJson is UI-thread only.
            if (Environment.CurrentManagedThreadId != _uiThread)
            {
                var ui = _ui ?? (Application.OpenForms.Count > 0 ? Application.OpenForms[0] : null);
                // The window closed (its handle goes first) while the pump was still on its last
                // message. Nobody is left to tell; posting from here anyway threw "UI thread only".
                if (ui is not { IsDisposed: false, IsHandleCreated: true })
                {
                    Logger.Warn("Bridge/Post", "The page has closed; a message to it was dropped.");
                    return false;
                }
                try
                {
                    ui.BeginInvoke((MethodInvoker)(() => PostCore(json)));
                    return true;
                }
                catch (Exception ex)
                {
                    Logger.Error("Bridge/Post", ex);
                    return false;
                }
            }

            return PostCore(json);
        }

        private bool PostCore(string json)
        {
            try
            {
                _post(json);
                return true;
            }
            catch (Exception ex)
            {
                Logger.Error("Bridge/Post", ex);
                return false;
            }
        }
    }
}
