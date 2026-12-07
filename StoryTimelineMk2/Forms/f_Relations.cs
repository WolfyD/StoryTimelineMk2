using Microsoft.Web.WebView2.Core;
using System;
using System.ComponentModel;
using System.Drawing;

namespace StoryTimelineMk2.Forms
{
    /// <summary>
    /// BL-73: the relations window, one more page on <see cref="WebViewForm"/>. Its page can be
    /// loaded while warming and handed its ids later (<c>SetRelationsContext</c>). A second one with
    /// <see cref="TreeOnly"/> is the family tree (BL-88).
    /// ponytail: no saved window position — it opens centred.
    /// </summary>
    public class f_Relations : WebViewForm
    {
        /// <summary>One kept warm: the timeline window starts it, and every close starts the next.</summary>
        internal static readonly Prewarmer<f_Relations> Prewarm = new(() => new f_Relations(), f => f.WarmAsync());

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int TimelineId { get; set; }

        /// <summary>Character to centre the graph and the family tree on. Null picks the first.</summary>
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public string? CharacterId { get; set; }

        /// <summary>
        /// BL-88: the family tree window — the genogram alone. Never warmed, so it rides the query
        /// and <see cref="ContextPayload"/> need not carry it.
        /// </summary>
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public bool TreeOnly { get; set; }

        /// <summary>BL-88: re-root the family tree window's genogram on someone else.</summary>
        public void ShowTree(string characterId) =>
            Router?.SendToVue("SetTreeRoot", new { CharacterId = characterId });

        public f_Relations() : base("relations.html", "relations", new Size(1280, 860), "Relations") { }

        protected internal override string Query
            => $"?timelineId={TimelineId}"
             + (string.IsNullOrEmpty(CharacterId) ? "" : $"&characterId={Uri.EscapeDataString(CharacterId)}")
             + (TreeOnly ? "&only=tree" : "");

        protected internal override string? ContextAction => "SetRelationsContext";
        protected internal override object? ContextPayload => new { timelineId = TimelineId, characterId = CharacterId };

        // Portraits come from the media folder, like every other picture.
        protected override void OnBrowserReady(CoreWebView2 core) => ServeMedia(core);
    }
}
