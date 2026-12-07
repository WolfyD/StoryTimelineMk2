using Microsoft.Web.WebView2.Core;
using System;
using System.ComponentModel;
using System.Drawing;
using System.Windows.Forms;

namespace StoryTimelineMk2.Forms
{
    /// <summary>
    /// BL-88: the Archive — every item, story, picture, character, place and tag of the open timeline,
    /// in one window that stays up while you act on it. Owned by the timeline window: it closes with it.
    /// Deletes wait in the page's trash until the window closes, so a close from the title bar or the
    /// sidebar goes through the page first (<c>CloseRequested</c>), the way the item editor's does.
    /// ponytail: no pre-warm and no remembered bounds — it opens centred on the timeline. Add either
    /// once opening it feels slow or people keep moving it to the same place.
    /// </summary>
    public class f_Archive : WebViewForm
    {
        private bool _closeConfirmed;   // the page has dealt with its trash — see OnFormClosing
        private bool _isPageReady;      // until the page is up there is no trash to ask about

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int TimelineId { get; set; }

        // The map's environment: the Archive shows pictures and places, and a warm process.
        public f_Archive() : base("archive.html", "map", new Size(960, 760), "Archive")
        {
            Browser.AllowExternalDrop = false;
            StartPosition = FormStartPosition.Manual;
        }

        protected internal override string Query => $"?timelineId={TimelineId}";

        protected override void OnLoad(EventArgs e)
        {
            CenterToParent();
            base.OnLoad(e);
        }

        protected override void OnBrowserReady(CoreWebView2 core)
        {
            ServeMedia(core);
            core.NavigationCompleted += (_, navArgs) => { if (navArgs.IsSuccess) _isPageReady = true; };
        }

        /// <summary>Close asked for by the page itself, which has already dealt with its trash.</summary>
        public void ConfirmedClose()
        {
            _closeConfirmed = true;
            Close();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // The title-bar X, Alt+F4, the sidebar icon and a window.close() from the page: the page
            // lists what it is about to delete and answers with WindowClose. Its owner closing, or
            // Windows, drops the trash instead.
            if (!_closeConfirmed && _isPageReady
                && e.CloseReason != CloseReason.ApplicationExitCall
                && e.CloseReason != CloseReason.WindowsShutDown
                && e.CloseReason != CloseReason.FormOwnerClosing)
            {
                e.Cancel = true;
                Router?.SendToVue("CloseRequested", new { });
                return;
            }
            base.OnFormClosing(e);
        }
    }
}
