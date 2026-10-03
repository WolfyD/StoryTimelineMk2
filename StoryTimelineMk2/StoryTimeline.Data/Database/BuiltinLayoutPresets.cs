namespace StoryTimelineMk2.Database
{
    /// <summary>
    /// The layout presets the app ships, as values: what a fresh database seeds (migration step 29) and
    /// what <see cref="DbInitializer.ResetBuiltinPreset"/> restores, so the two cannot drift apart.
    /// Light and Dark are the pair an unlocked timeline follows (TimelineRepo.GetTimelineById); the
    /// other four are the film themes of video/seeds/themes.py with the data panel coloured too, which
    /// the films never did. Every preset shares one geometry: a theme changes colour, never where a
    /// box sits.
    /// </summary>
    internal static class BuiltinLayoutPresets
    {
        public const string Light = "ls_default";
        public const string Dark  = "ls_dark";

        public static readonly IReadOnlyList<string> Ids =
            [Light, Dark, "ls_parchment", "ls_jade", "ls_sakura", "ls_lagoon"];

        public static bool IsBuiltin(string id) => Ids.Contains(id);

        public static LayoutSettingsItem Build(string id) => id switch
        {
            Light          => LightPreset(),
            Dark           => DarkPreset(),
            "ls_parchment" => Parchment(),
            "ls_jade"      => Jade(),
            "ls_sakura"    => Sakura(),
            "ls_lagoon"    => Lagoon(),
            _ => throw new ArgumentOutOfRangeException(nameof(id), id, "not a built-in layout preset"),
        };

        // ── the one geometry ──────────────────────────────────────────────────────────────────────

        private static LayoutSettingsItem Geometry(string id, string name) => new()
        {
            Id = id, Name = name,
            TimelineEventBoxWidth = 130, TimelineEventBoxHeight = 30, TimelineEventBoxStemOffset = 10,
            TimelineEventBorderWidth = 1, TimelineEventBorderRadius = 3,
            TimelineEventPadding = "10", TimelineEventYMargin = 5,
            TimelineEventFontFamily = "Arial", TimelineEventFontSize = 16,
            TimelineEventTextUseEllipsis = true, TimelineEventBoxShowColor = true,
            TimelineEventBoxShowColorOnBottom = false, TimelineEventHasHoverHighlight = true,
            TimelineAgeHeight = 30, TimelineAgeCornerRounding = 0,
            TimelinePeriodHeight = 15, TimelinePeriodCornerRounding = 10,
            TimelinePeriodYMargin = 20, TimelinePeriodYOffset = 30,
            TimelineBoxTypesShowAsBox = true, TimelineBoxTypesBoxWidth = 100, TimelineBoxTypesShowImage = true,
            TimelinePictureCaptionFontSize = 16, TimelineCharacterCaptionFontSize = 16, // the event font's size, as step 12 set every row
            TimelineShowNowLine = true, TimelineShowNowLineText = true,
            TimelineNowLineStyle = "dashed", TimelineNowLineWidth = 2,
            TimelineTickDistance = 100, TimelineTickWidth = 1, TimelineNonYearTicksSmaller = true,
            TimelineTickMarkerFontFamily = "Arial", TimelineTickMarkerFontStyle = "normal", TimelineTickMarkerFontSize = 14,
            TimelineTickMarkerTextAlwaysOnTop = false, TimelineTickMarkerTextAngled = false,
            TimelineShowHoverLine = true, TimelineHoverLineStyle = "solid", TimelineHoverLineWidth = 1,
            TimelineEdgeMarginWidth = 10,
            TimelineDataRangeWidth = 100, TimelineIsDataRangeVisible = true,
            TimelineAnimateOnJumpToYear = true, TimelineJumpToYearAnimationLength = 600,
            TimelineAnimateLodChange = true, TimelineLodChangeAnimationLength = 200,
            NotesPanelFontSize = 13,
            DataPanelFontFamily = "Georgia, serif", DataPanelFontSize = 14,
            TimelineCalendarOverlayEnabled = false,
        };

        // ── the two defaults ──────────────────────────────────────────────────────────────────────

        private static LayoutSettingsItem LightPreset()
        {
            var p = Geometry(Light, "Default (Light)");
            p.TimelineEventBorderColor      = "#44A8";
            p.TimelineEventTextColor        = "#000";
            p.TimelineEventBackgroundColor  = "#fff";
            p.TimelineEventHoverColor       = "#33f";
            p.TimelineCanvasBackgroundColor = "#f1e7d5";
            p.TimelineNowLineColor          = "#f00";
            p.TimelineTickMarkerTextColor   = "#2a1a0e";
            p.TimelineHoverLineColor        = "#f00";
            p.TimelineDataRangeColor        = "#ff72";
            p.TimelineTickColor             = "#c8b9a4";
            p.TimelineAxisColor             = "#b5a692";
            Notes(p, "#f9f7fe", "#e8e4f5", "#1e1640", "#5b4d8a", "#6366f1");
            DataPanel(p, "#f5f0e8", "#ffffffaa", "#2c1f0f", "#3a2b1a", "#2c1f0f", "#5c4a38");
            Gallery(p, "#f5f0e8", "#d5cec4", "#5c4a38");
            Calendar(p, "#f5f0e8", "#d5cec4", "#5c4a38", "#6366f1");
            InkBands(p, "#2a1a0e");
            p.TimelineBreakFillColor   = "#1a2a3c12";
            p.TimelineBreakBorderColor = "#1a2a3c7d";
            p.MeasureLineColor         = "#0077aa";
            return p;
        }

        private static LayoutSettingsItem DarkPreset()
        {
            var p = Geometry(Dark, "Dark");
            p.TimelineEventBorderColor      = "#2d3a56";
            p.TimelineEventTextColor        = "#e2e8f0";
            p.TimelineEventBackgroundColor  = "#141e33";
            p.TimelineEventHoverColor       = "#3b6ec4";
            p.TimelineCanvasBackgroundColor = "#0f172a";
            p.TimelineNowLineColor          = "#ef4444";
            p.TimelineTickMarkerTextColor   = "#94a3b8";
            p.TimelineHoverLineColor        = "#3b6ec4";
            p.TimelineDataRangeColor        = "#3b6ec44d";
            p.TimelineTickColor             = "#334155";
            p.TimelineAxisColor             = "#1e2b44";
            Notes(p, "#0f172a", "#1e293b", "#e2e8f0", "#94a3b8", "#6366f1");
            DataPanel(p, "#0f172a", "#1e293b44", "#e2e8f0", "#cbd5e1", "#94a3b8", "#64748b");
            Gallery(p, "#0f172a", "#1e293b", "#94a3b8");
            Calendar(p, "#0f172a", "#1e293b", "#94a3b8", "#818cf8");
            p.TimelineCalendarOverlaySeasonColor = "#ffffff10";
            p.TimelineCalendarOverlayMonthColor  = "#ffffff0c";
            p.TimelineCalendarOverlayWeekColor   = "#ffffff08";
            p.TimelineCalendarOverlayDayColor    = "#ffffff06";
            p.TimelineBreakFillColor   = "#b4c8ff0d";
            p.TimelineBreakBorderColor = "#78a0dc88";
            p.MeasureLineColor         = "#00d4ff";
            return p;
        }

        // ── the film themes: Dark's geometry, themes.py's colours, plus the panels the films left ──

        private static LayoutSettingsItem Parchment()
        {
            var p = DarkPreset();
            p.Id = "ls_parchment"; p.Name = "Parchment";
            p.TimelineCanvasBackgroundColor = "#efe4cc";
            p.TimelineEventBackgroundColor  = "#f7efdc";
            p.TimelineEventBorderColor      = "#a08658";
            p.TimelineEventTextColor        = "#3b2a17";
            p.TimelineEventHoverColor       = "#7a1f1f";
            p.TimelineEventFontFamily       = "Georgia";
            p.TimelineEventBorderRadius     = 0;
            p.TimelinePeriodCornerRounding  = 3;
            p.TimelineTickMarkerTextColor   = "#5c4526";
            p.TimelineTickColor             = "#cdb991";
            p.TimelineAxisColor             = "#8b6b3d";
            p.TimelineNowLineColor          = "#7a1f1f";
            p.TimelineHoverLineColor        = "#7a1f1f";
            p.TimelineDataRangeColor        = "#7a1f1f1a";
            p.TimelineBreakFillColor        = "#8b6b3d14";
            p.TimelineBreakBorderColor      = "#8b6b3d80";
            Notes(p, "#efe4cc", "#e6d7b8", "#3b2a17", "#7a6040", "#7a1f1f");
            Gallery(p, "#efe4cc", "#d8c49c", "#5c4526");
            Calendar(p, "#efe4cc", "#d8c49c", "#5c4526", "#7a1f1f");
            DataPanel(p, "#efe4cc", "#f7efdcaa", "#3b2a17", "#5c4526", "#7a1f1f", "#5a4630");
            InkBands(p, "#3b2a17");
            p.MeasureLineColor = "#0077aa";
            return p;
        }

        private static LayoutSettingsItem Jade()
        {
            var p = DarkPreset();
            p.Id = "ls_jade"; p.Name = "Jade";
            p.TimelineCanvasBackgroundColor = "#0b1f19";
            p.TimelineEventBackgroundColor  = "#123027";
            p.TimelineEventBorderColor      = "#34d399";
            p.TimelineEventTextColor        = "#e8fff5";
            p.TimelineEventHoverColor       = "#fbbf24";
            p.TimelineEventBorderRadius     = 6;
            p.TimelineTickMarkerTextColor   = "#8fd8bb";
            p.TimelineTickColor             = "#1d4a3e";
            p.TimelineAxisColor             = "#34d399";
            p.TimelineNowLineColor          = "#34d399";
            p.TimelineHoverLineColor        = "#34d399";
            p.TimelineDataRangeColor        = "#34d3991a";
            p.TimelineBreakFillColor        = "#34d3990d";
            p.TimelineBreakBorderColor      = "#34d39966";
            Notes(p, "#0b1f19", "#123027", "#e8fff5", "#8fd8bb", "#34d399");
            Gallery(p, "#0b1f19", "#1d4a3e", "#8fd8bb");
            Calendar(p, "#0b1f19", "#1d4a3e", "#8fd8bb", "#34d399");
            DataPanel(p, "#0b1f19", "#12302744", "#e8fff5", "#8fd8bb", "#34d399", "#9fcbb8");
            p.MeasureLineColor = "#fbbf24";
            return p;
        }

        private static LayoutSettingsItem Sakura()
        {
            var p = DarkPreset();
            p.Id = "ls_sakura"; p.Name = "Sakura";
            p.TimelineCanvasBackgroundColor = "#f9dce7";
            p.TimelineEventBackgroundColor  = "#fff4f8";
            p.TimelineEventBorderColor      = "#e0679a";
            p.TimelineEventTextColor        = "#4a1830";
            p.TimelineEventHoverColor       = "#be185d";
            p.TimelineEventBorderRadius     = 12;
            p.TimelineAgeCornerRounding     = 10;
            p.TimelineTickMarkerTextColor   = "#9d3d66";
            p.TimelineTickColor             = "#efb8cb";
            p.TimelineAxisColor             = "#be185d";
            p.TimelineNowLineColor          = "#be185d";
            p.TimelineHoverLineColor        = "#be185d";
            p.TimelineDataRangeColor        = "#be185d1a";
            p.TimelineBreakFillColor        = "#be185d0d";
            p.TimelineBreakBorderColor      = "#be185d66";
            Notes(p, "#f9dce7", "#f4cadb", "#4a1830", "#9d3d66", "#be185d");
            Gallery(p, "#f9dce7", "#efb8cb", "#9d3d66");
            Calendar(p, "#f9dce7", "#efb8cb", "#9d3d66", "#be185d");
            DataPanel(p, "#f9dce7", "#fff4f8aa", "#4a1830", "#9d3d66", "#be185d", "#6b3a50");
            InkBands(p, "#4a1830");
            p.MeasureLineColor = "#0e7490";
            return p;
        }

        private static LayoutSettingsItem Lagoon()
        {
            var p = DarkPreset();
            p.Id = "ls_lagoon"; p.Name = "Lagoon";
            p.TimelineCanvasBackgroundColor = "#d6ebfd";
            p.TimelineEventBackgroundColor  = "#f3f9ff";
            p.TimelineEventBorderColor      = "#2f80c9";
            p.TimelineEventTextColor        = "#0d2a45";
            p.TimelineEventHoverColor       = "#0369a1";
            p.TimelineEventBorderRadius     = 4;
            p.TimelineTickMarkerTextColor   = "#2c5d8a";
            p.TimelineTickColor             = "#b3d4f0";
            p.TimelineAxisColor             = "#0369a1";
            p.TimelineNowLineColor          = "#0369a1";
            p.TimelineHoverLineColor        = "#0369a1";
            p.TimelineDataRangeColor        = "#0369a11a";
            p.TimelineBreakFillColor        = "#0369a10d";
            p.TimelineBreakBorderColor      = "#0369a166";
            Notes(p, "#d6ebfd", "#c4e0f8", "#0d2a45", "#2c5d8a", "#0369a1");
            Gallery(p, "#d6ebfd", "#b3d4f0", "#2c5d8a");
            Calendar(p, "#d6ebfd", "#b3d4f0", "#2c5d8a", "#0369a1");
            DataPanel(p, "#d6ebfd", "#f3f9ffaa", "#0d2a45", "#2c5d8a", "#0369a1", "#3d5a75");
            InkBands(p, "#0d2a45");
            p.MeasureLineColor = "#c2410c";
            return p;
        }

        // ── the panels ────────────────────────────────────────────────────────────────────────────

        private static void Notes(LayoutSettingsItem p, string bg, string card, string text, string heading, string accent)
        {
            p.NotesPanelBackgroundColor     = bg;
            p.NotesPanelCardBackgroundColor = card;
            p.NotesPanelTextColor           = text;
            p.NotesPanelHeadingColor        = heading;
            p.NotesPanelAccentColor         = accent;
        }

        /// <param name="h1">Age title.</param><param name="h2">Period title.</param>
        /// <param name="h3">Item title.</param><param name="h4">Body.</param>
        private static void DataPanel(LayoutSettingsItem p, string bg, string card, string h1, string h2, string h3, string h4)
        {
            p.DataPanelBackgroundColor     = bg;
            p.DataPanelCardBackgroundColor = card;
            p.DataPanelH1Color = h1; p.DataPanelH2Color = h2; p.DataPanelH3Color = h3; p.DataPanelH4Color = h4;
        }

        private static void Gallery(LayoutSettingsItem p, string bg, string border, string text)
        {
            p.GalleryPanelBackgroundColor = bg;
            p.GalleryPanelBorderColor     = border;
            p.GalleryPanelTextColor       = text;
        }

        /// <summary>The week and day highlights are the accent at 18 and 35 alpha, as the two defaults have them.</summary>
        private static void Calendar(LayoutSettingsItem p, string bg, string border, string text, string accent)
        {
            p.CalendarPanelBackgroundColor    = bg;
            p.CalendarPanelBorderColor        = border;
            p.CalendarPanelTextColor          = text;
            p.CalendarPanelWeekHighlightColor = accent + "18";
            p.CalendarPanelDayHighlightColor  = accent + "35";
        }

        /// <summary>Calendar-overlay bands on a light canvas: the preset's ink at the light default's alphas (white is invisible there).</summary>
        private static void InkBands(LayoutSettingsItem p, string ink)
        {
            p.TimelineCalendarOverlaySeasonColor = ink + "0a";
            p.TimelineCalendarOverlayMonthColor  = ink + "08";
            p.TimelineCalendarOverlayWeekColor   = ink + "06";
            p.TimelineCalendarOverlayDayColor    = ink + "05";
        }
    }
}
