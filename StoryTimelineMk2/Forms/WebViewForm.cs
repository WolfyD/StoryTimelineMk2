using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Bridge;
using System;
using System.ComponentModel;
using System.Drawing;
using System.IO;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace StoryTimelineMk2.Forms
{
    /// <summary>
    /// R-H1: a window that is one page in one WebView2, built in code rather than by a Designer file.
    /// It starts the browser (early through a <see cref="Prewarmer{T}"/>, or on Load), makes the
    /// router, picks the page's address (the built files when they ship beside the app, Vite while
    /// developing), passes TopMost on to the page, and logs, shows and closes on a failed open.
    /// A window names its page and its browser environment, and says what follows the page's name.
    /// </summary>
    public class WebViewForm : BorderlessFormBase
    {
        /// <summary>Every frame's colour until the theme's arrives with the handle: never white (D-48).</summary>
        internal static readonly Color Navy = Color.FromArgb(15, 23, 42);

        protected readonly WebView2 Browser = new();
        protected MessageRouter? Router { get; private set; }

        private readonly string _page;
        private readonly string _environment;

        protected WebViewForm(string page, string environment, Size clientSize, string title)
        {
            _page = page;
            _environment = environment;

            // In the order the Designer files had it: the font scaling at ResumeLayout sizes the window.
            ((ISupportInitialize)Browser).BeginInit();
            SuspendLayout();
            Browser.AllowExternalDrop = true;
            Browser.CreationProperties = null;
            Browser.BackColor = Navy;
            Browser.DefaultBackgroundColor = Navy;
            Browser.Dock = DockStyle.Fill;
            Browser.Name = "browser";
            Browser.ZoomFactor = 1D;
            AutoScaleDimensions = new SizeF(7F, 15F);
            AutoScaleMode = AutoScaleMode.Font;
            ClientSize = clientSize;
            Controls.Add(Browser);
            BackColor = Navy;
            Name = GetType().Name;
            StartPosition = FormStartPosition.CenterScreen;
            Text = title;
            ((ISupportInitialize)Browser).EndInit();
            ResumeLayout(false);

            FormBorderStyle = FormBorderStyle.None;
            Load += OnLoadPage;
        }

        /// <summary>What follows the page's name in its address, <c>?</c> included; empty for nothing.</summary>
        protected internal virtual string Query => "";

        /// <summary>The page's address: the files built beside the app, or Vite's while developing.</summary>
        internal static string PageUrl(string page, string query, bool built)
            => (built ? "https://app.local/" : "http://localhost:5173/") + page + query;

        /// <summary>
        /// For a page that can be loaded before its window knows what to show: the action that then
        /// hands it what <see cref="Query"/> would have. Null, the default: the page waits for Load.
        /// </summary>
        protected internal virtual string? ContextAction => null;

        /// <summary>What <see cref="ContextAction"/> carries.</summary>
        protected internal virtual object? ContextPayload => null;

        /// <summary>The push a page loaded early waits on, as it is posted.</summary>
        internal string ContextMessage => JsonSerializer.Serialize(new { action = ContextAction, payload = ContextPayload });

        private bool _loadedEarly;      // the page was loaded before Load, which only hands it its context, if any
        private bool _earlyLoadDone;    // ...and that load has finished, so the push can go at once

        /// <summary>
        /// Starts the browser without showing the window, so that it opens warm. A page with a
        /// <see cref="ContextAction"/> is loaded too, in builds that ship the built files: the Chromium
        /// process is half the wait, and fetching, mounting and the first bridge calls the other half.
        /// In development the page comes from Vite on Load, as for every other window.
        /// </summary>
        internal async Task WarmAsync()
        {
            _ = Handle;
            await StartBrowserAsync();
            if (ContextAction != null && Directory.Exists(BuiltFiles))
            {
                Browser.CoreWebView2!.NavigationCompleted += (_, _) => _earlyLoadDone = true;
                LoadPage("");
                _loadedEarly = true;
            }
        }

        /// <summary>
        /// Loads the page, address and all, while the window is still hidden: for the landing page,
        /// which is shown only once its page is up. Load then leaves the page alone.
        /// </summary>
        protected async Task LoadBeforeShowAsync()
        {
            _ = Handle;
            await StartBrowserAsync();
            LoadPage(Query);
            _loadedEarly = true;
        }

        protected static string BuiltFiles => Path.Combine(Application.StartupPath, "Frontend", "dist");

        private async Task StartBrowserAsync()
        {
            if (Browser.CoreWebView2 == null)
                await Browser.EnsureCoreWebView2Async(await WebView2EnvironmentFactory.GetAsync(_environment));
        }

        private async void OnLoadPage(object? sender, EventArgs e)
        {
            // async void: an exception that got out of here would crash the app. Log, show, close.
            try
            {
                await StartBrowserAsync();
                var core = Browser.CoreWebView2!;
                core.WindowCloseRequested += (_, _) => Invoke((MethodInvoker)CloseFromPage);
                if (_loadedEarly)
                {
                    ApplyChromeColor();
                    if (ContextAction != null) SendContext(core);
                }
                else LoadPage(Query);
                OnOpening(core);
            }
            catch (Exception ex)
            {
                FailedToOpen(ex);
            }
        }

        private void LoadPage(string query)
        {
            var core = Browser.CoreWebView2!;
            ApplyChromeColor();
            Router = new MessageRouter(core, this);   // before Navigate: the page calls the bridge on mount
            OnBrowserReady(core);

            bool built = Directory.Exists(BuiltFiles);
            if (built)
                core.SetVirtualHostNameToFolderMapping("app.local", BuiltFiles, CoreWebView2HostResourceAccessKind.Allow);
            core.Navigate(PageUrl(_page, query, built));
        }

        /// <summary>The page loaded early is up, or on its way, and waits on this for what its address could not carry.</summary>
        private void SendContext(CoreWebView2 core)
        {
            string message = ContextMessage;
            void Send()
            {
                Logger.Info($"{Name}.Load", $"Sending {ContextAction}");
                core.PostWebMessageAsString(message);
            }
            if (_earlyLoadDone) Send();
            else core.NavigationCompleted += (_, _) => Send();
        }

        /// <summary>
        /// The page closing its own window (<c>WindowClose</c>, <c>window.close()</c>). A window that asks
        /// its page before closing (<c>CloseRequested</c>) overrides this to skip the asking: the page has
        /// already done its check.
        /// </summary>
        public virtual void CloseFromPage() => Close();

        /// <summary>
        /// On Load, once the page is asked for or (loaded early) handed its context: what only the
        /// window being opened knows, which <see cref="OnBrowserReady"/> may run too early for.
        /// </summary>
        protected virtual void OnOpening(CoreWebView2 core) { }

        /// <summary>The browser is up and the router made; the page has not been asked for yet.</summary>
        protected virtual void OnBrowserReady(CoreWebView2 core) { }

        /// <summary>Lets the page show the app's pictures, at https://media.app/.</summary>
        protected static void ServeMedia(CoreWebView2 core)
        {
            string mediaFolder = AppConfig.Instance.GetMediaFolder();
            Directory.CreateDirectory(mediaFolder);
            core.SetVirtualHostNameToFolderMapping("media.app", mediaFolder, CoreWebView2HostResourceAccessKind.Allow);
        }

        /// <summary>A window that could not open logs why, says so, and closes.</summary>
        protected void FailedToOpen(Exception ex)
        {
            Logger.Error($"{Name}.Load", ex);
            MessageBox.Show($"Failed to open \"{Text}\":\n\n{ex}", "Error",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }

        public override void PropagateTopMost(bool topmost)
        {
            base.PropagateTopMost(topmost);
            Router?.SendToVue("TopMostChanged", new { isTopmost = topmost });
        }
    }
}
