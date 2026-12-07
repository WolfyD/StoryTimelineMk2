using Microsoft.Web.WebView2.Core;
using System;
using System.ComponentModel;
using System.Drawing;
using System.Globalization;
using System.Text.Json;
using System.Windows.Forms;

namespace StoryTimelineMk2.Forms
{
    /// <summary>
    /// The item editor, one more page on <see cref="WebViewForm"/>, but one window for the whole app:
    /// hidden instead of closed, and handed the next item as a <c>LoadItem</c> push rather than a new
    /// address. A close from the title bar asks the page about unsaved edits first (<c>CloseRequested</c>).
    /// </summary>
    public class f_AddEditItem : WebViewForm
    {
        /// <summary>Warmed by the timeline window until the one window exists; after that it is reused.</summary>
        internal static readonly Prewarmer<f_AddEditItem> Prewarm = new(() => new f_AddEditItem(), f => f.WarmAsync());

        private static f_AddEditItem? _instance;

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int TimelineId { get; set; }

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public string? ItemId { get; set; }

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int DefaultTypeId { get; set; } = 1;

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public double? DefaultYear { get; set; }

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int? DefaultGranularity { get; set; }

        private bool _isForceClosing;
        private bool _closeConfirmed;   // the page has checked for unsaved edits — see OnFormClosing
        private bool _isPageReady;      // true once the first navigation has completed

        public f_AddEditItem() : base("editItem.html", "edit", new Size(940, 1000), "Edit Item") { }

        internal static void BeginPrewarm()
        {
            if (_instance is { IsDisposed: false }) return;   // the one window is up, and reused
            _ = Prewarm.Begin();
        }

        /// <summary>The one window: the live one, else the warm one, else a new one.</summary>
        internal static f_AddEditItem GetOrCreate()
        {
            if (_instance is { IsDisposed: false }) return _instance;
            return _instance = Prewarm.Take() ?? new f_AddEditItem();
        }

        /// <summary>Closes the one window for real (the timeline closing). Bypasses hide-instead-of-close.</summary>
        internal static void ForceCloseInstance()
        {
            if (_instance == null || _instance.IsDisposed || !_instance.IsHandleCreated) return;
            _instance.BeginInvoke((MethodInvoker)_instance.ForceClose);
        }

        /// <summary>Closes this window for real, bypassing hide-instead-of-close.</summary>
        public void ForceClose()
        {
            _isForceClosing = true;
            Close();
        }

        /// <summary>The page asked, having already dealt with unsaved edits: hide without asking it again.</summary>
        public override void CloseFromPage()
        {
            _closeConfirmed = true;
            Close();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // Windows, the app exiting and the owner closing go through; everything else hides.
            if (!_isForceClosing
                && e.CloseReason != CloseReason.ApplicationExitCall
                && e.CloseReason != CloseReason.WindowsShutDown
                && e.CloseReason != CloseReason.FormOwnerClosing)
            {
                e.Cancel = true;
                // Title-bar X / Alt+F4: the page checks for unsaved edits and answers with WindowClose.
                if (!_closeConfirmed && _isPageReady)
                {
                    Router?.SendToVue("CloseRequested", new { });
                    return;
                }
                _closeConfirmed = false;
                // Hide() lets Windows activate the next window in Z-order, which after an Alt+Tab
                // round trip is some other app — activate the owner (timeline) first.
                Owner?.Activate();
                Hide();
                return;
            }
            base.OnFormClosing(e);
        }

        /// <summary>
        /// The next item to edit. A page already up gets it as a LoadItem push (it blanks, asks about
        /// unsaved edits and refetches, with no reload); otherwise the first Load puts it in the address.
        /// </summary>
        public void ReopenWithParams(int timelineId, string? itemId, int typeId, double? year, int? granularity)
        {
            TimelineId = timelineId;
            ItemId = itemId;
            DefaultTypeId = typeId;
            DefaultYear = year;
            DefaultGranularity = granularity;

            if (Browser.CoreWebView2 != null && _isPageReady)
                Browser.CoreWebView2.PostWebMessageAsString(LoadItemMessage);
        }

        internal string LoadItemMessage => JsonSerializer.Serialize(new
        {
            action = "LoadItem",
            payload = new { timelineId = TimelineId, itemId = ItemId, typeId = DefaultTypeId, year = DefaultYear, granularity = DefaultGranularity },
        });

        /// <summary>An item to edit, or the type and place of a new one.</summary>
        protected internal override string Query
            => $"?timelineId={TimelineId}" + (!string.IsNullOrEmpty(ItemId)
                ? $"&itemId={Uri.EscapeDataString(ItemId)}"
                : $"&typeId={DefaultTypeId}"
                  + (DefaultYear is double y ? $"&year={y.ToString("R", CultureInfo.InvariantCulture)}" : "")
                  + (DefaultGranularity is int g ? $"&granularity={g}" : ""));

        protected override void OnBrowserReady(CoreWebView2 core)
        {
            ServeMedia(core);
            core.NavigationCompleted += (_, navArgs) => { if (navArgs.IsSuccess) _isPageReady = true; };
        }
    }
}
