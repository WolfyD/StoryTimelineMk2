using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Bridge;
using System;
using System.ComponentModel;
using System.Drawing;
using System.IO;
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

        /// <summary>Starts the browser without showing the window, so that it opens warm.</summary>
        internal async Task WarmAsync()
        {
            _ = Handle;
            await StartBrowserAsync();
        }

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
                ApplyChromeColor();

                core.WindowCloseRequested += (_, _) => Invoke((MethodInvoker)Close);
                Router = new MessageRouter(core, this);
                OnBrowserReady(core);

                string dist = Path.Combine(Application.StartupPath, "Frontend", "dist");
                bool built = Directory.Exists(dist);
                if (built)
                    core.SetVirtualHostNameToFolderMapping("app.local", dist, CoreWebView2HostResourceAccessKind.Allow);
                core.Navigate(PageUrl(_page, Query, built));
            }
            catch (Exception ex)
            {
                FailedToOpen(ex);
            }
        }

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
            MessageBox.Show($"Failed to open the {Text.ToLowerInvariant()}:\n\n{ex}", "Error",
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
