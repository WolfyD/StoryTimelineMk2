using Microsoft.Web.WebView2.Core;
using System;
using System.ComponentModel;
using System.Drawing;

namespace StoryTimelineMk2.Forms
{
    /// <summary>
    /// BL-15: the characters window, one more page on <see cref="WebViewForm"/>. Its page can be
    /// loaded while warming and handed its ids later (<c>SetCharactersContext</c>).
    /// ponytail: no saved window position — it opens centred.
    /// </summary>
    public class f_Characters : WebViewForm
    {
        /// <summary>One kept warm: the timeline window starts it, and every close starts the next.</summary>
        internal static readonly Prewarmer<f_Characters> Prewarm = new(() => new f_Characters(), f => f.WarmAsync());

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int TimelineId { get; set; }

        /// <summary>Character to open on, when the window was opened from one. Null selects nothing.</summary>
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public string? CharacterId { get; set; }

        public f_Characters() : base("characters.html", "characters", new Size(1180, 840), "Characters") { }

        protected internal override string Query
            => $"?timelineId={TimelineId}" + (string.IsNullOrEmpty(CharacterId) ? "" : $"&characterId={Uri.EscapeDataString(CharacterId)}");

        protected internal override string? ContextAction => "SetCharactersContext";
        protected internal override object? ContextPayload => new { timelineId = TimelineId, characterId = CharacterId };

        // Portraits come from the media folder, like every other picture.
        protected override void OnBrowserReady(CoreWebView2 core) => ServeMedia(core);
    }
}
