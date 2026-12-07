using Microsoft.Web.WebView2.Core;
using System;
using System.ComponentModel;
using System.Drawing;

namespace StoryTimelineMk2.Forms
{
    /// <summary>
    /// BL-16: the map window, one more page on <see cref="WebViewForm"/>.
    /// ponytail: the pre-warm stops at the Chromium process; unlike relations there is no
    /// pre-navigate-and-push-the-ids, so the page keeps getting everything from its query string. Add
    /// the second stage (and a SetMapContext push) if opening the window still feels slow.
    /// ponytail: no saved window position — it opens centred.
    /// </summary>
    public class f_Map : WebViewForm
    {
        /// <summary>One kept warm: closing the map is the best hint it will be opened again.</summary>
        internal static readonly Prewarmer<f_Map> Prewarm = new(() => new f_Map(), f => f.WarmAsync());

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public int TimelineId { get; set; }

        /// <summary>Map to open on. Null starts on the timeline's first root map.</summary>
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public string? MapId { get; set; }

        /// <summary>Place to land on once <see cref="MapId"/> is up. Null arrives on the map itself.</summary>
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public string? LocationId { get; set; }

        /// <summary>Opened from one character's timeline: the map shows only who they appear with.</summary>
        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public string? CharacterId { get; set; }

        public f_Map() : base("map.html", "map", new Size(1280, 860), "Map") { }

        protected internal override string Query
        {
            get
            {
                var query = $"?timelineId={TimelineId}";
                if (!string.IsNullOrEmpty(MapId)) query += $"&mapId={Uri.EscapeDataString(MapId)}";
                if (!string.IsNullOrEmpty(LocationId)) query += $"&locationId={Uri.EscapeDataString(LocationId)}";
                if (!string.IsNullOrEmpty(CharacterId)) query += $"&characterId={Uri.EscapeDataString(CharacterId)}";
                return query;
            }
        }

        // The map image and its derived views come from the media folder, like every other picture.
        protected override void OnBrowserReady(CoreWebView2 core) => ServeMedia(core);
    }
}
