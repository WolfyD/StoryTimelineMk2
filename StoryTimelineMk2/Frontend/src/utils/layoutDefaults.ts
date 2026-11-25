import type { LayoutSettings } from '@/types/models'

/** A layout as the settings form edits it: every field there, the defaults where the row has none. */
export function initLayout(ls: LayoutSettings | null | undefined): LayoutSettings {
    const d = ls ?? ({} as LayoutSettings)
    return {
        Id: d.Id ?? 'ls_default',
        Name: d.Name ?? 'Default',
        TimelineEventBoxWidth: d.TimelineEventBoxWidth ?? 200,
        TimelineEventBoxHeight: d.TimelineEventBoxHeight ?? 60,
        TimelineEventBoxStemOffset: d.TimelineEventBoxStemOffset ?? 10,
        TimelineEventBorderColor: d.TimelineEventBorderColor ?? '#2d3a56',
        TimelineEventBorderWidth: d.TimelineEventBorderWidth ?? 1,
        TimelineEventBorderRadius: d.TimelineEventBorderRadius ?? 5,
        TimelineEventPadding: d.TimelineEventPadding ?? '[]',
        TimelineEventYMargin: d.TimelineEventYMargin ?? 10,
        TimelineEventTextColor: d.TimelineEventTextColor ?? '#e2e8f0',
        TimelineEventBackgroundColor: d.TimelineEventBackgroundColor ?? '#141e33',
        TimelineEventFontFamily: d.TimelineEventFontFamily ?? 'Arial',
        TimelineEventFontSize: d.TimelineEventFontSize ?? 12,
        TimelineEventTextUseEllipsis: d.TimelineEventTextUseEllipsis ?? true,
        TimelineEventBoxShowColor: d.TimelineEventBoxShowColor ?? true,
        TimelineEventBoxShowColorOnBottom: d.TimelineEventBoxShowColorOnBottom ?? false,
        TimelineEventHasHoverHighlight: d.TimelineEventHasHoverHighlight ?? false,
        TimelineEventHoverColor: d.TimelineEventHoverColor ?? '#3b6ec4',
        TimelineAgeHeight: d.TimelineAgeHeight ?? 30,
        TimelineAgeCornerRounding: d.TimelineAgeCornerRounding ?? 5,
        TimelinePeriodHeight: d.TimelinePeriodHeight ?? 15,
        TimelinePeriodCornerRounding: d.TimelinePeriodCornerRounding ?? 3,
        TimelinePeriodYMargin: d.TimelinePeriodYMargin ?? 20,
        TimelinePeriodYOffset: d.TimelinePeriodYOffset ?? 0,
        TimelineBoxTypesShowAsBox: d.TimelineBoxTypesShowAsBox ?? false,
        TimelineBoxTypesBoxWidth: d.TimelineBoxTypesBoxWidth ?? 80,
        TimelineBoxTypesShowImage: d.TimelineBoxTypesShowImage ?? true,
        TimelinePictureCaptionFontSize: d.TimelinePictureCaptionFontSize ?? 12,
        TimelineCharacterCaptionFontSize: d.TimelineCharacterCaptionFontSize ?? 12,
        TimelineCanvasBackgroundColor: d.TimelineCanvasBackgroundColor ?? '#0f172a',
        TimelineShowNowLine: d.TimelineShowNowLine ?? true,
        TimelineShowNowLineText: d.TimelineShowNowLineText ?? true,
        TimelineNowLineColor: d.TimelineNowLineColor ?? '#ef4444',
        TimelineNowLineStyle: d.TimelineNowLineStyle ?? 'dashed',
        TimelineNowLineWidth: d.TimelineNowLineWidth ?? 2,
        TimelineTickDistance: d.TimelineTickDistance ?? 50,
        TimelineTickWidth: d.TimelineTickWidth ?? 1,
        TimelineNonYearTicksSmaller: d.TimelineNonYearTicksSmaller ?? true,
        TimelineTickMarkerFontFamily: d.TimelineTickMarkerFontFamily ?? 'Arial',
        TimelineTickMarkerFontStyle: d.TimelineTickMarkerFontStyle ?? 'normal',
        TimelineTickMarkerTextColor: d.TimelineTickMarkerTextColor ?? '#94a3b8',
        TimelineTickMarkerFontSize: d.TimelineTickMarkerFontSize ?? 12,
        TimelineTickMarkerTextAlwaysOnTop: d.TimelineTickMarkerTextAlwaysOnTop ?? false,
        TimelineTickMarkerTextAngled: d.TimelineTickMarkerTextAngled ?? false,
        TimelineShowHoverLine: d.TimelineShowHoverLine ?? true,
        TimelineHoverLineColor: d.TimelineHoverLineColor ?? '#3b6ec4',
        TimelineHoverLineStyle: d.TimelineHoverLineStyle ?? 'dashed',
        TimelineHoverLineWidth: d.TimelineHoverLineWidth ?? 1,
        TimelineEdgeMarginWidth: d.TimelineEdgeMarginWidth ?? 30,
        TimelineDataRangeWidth: d.TimelineDataRangeWidth ?? 100,
        TimelineIsDataRangeVisible: d.TimelineIsDataRangeVisible ?? true,
        TimelineDataRangeColor: d.TimelineDataRangeColor ?? '#3b6ec4',
        TimelineAnimateOnJumpToYear: d.TimelineAnimateOnJumpToYear ?? true,
        TimelineJumpToYearAnimationLength: d.TimelineJumpToYearAnimationLength ?? 600,
        TimelineAnimateLodChange: d.TimelineAnimateLodChange ?? true,
        TimelineLodChangeAnimationLength: d.TimelineLodChangeAnimationLength ?? 300,
        TimelineTickColor: d.TimelineTickColor ?? '#c8b9a4',
        TimelineAxisColor: d.TimelineAxisColor ?? '#b5a692',
        NotesPanelBackgroundColor: d.NotesPanelBackgroundColor ?? '#0f172a',
        NotesPanelCardBackgroundColor: d.NotesPanelCardBackgroundColor ?? '#1e293b',
        NotesPanelTextColor: d.NotesPanelTextColor ?? '#e2e8f0',
        NotesPanelHeadingColor: d.NotesPanelHeadingColor ?? '#94a3b8',
        NotesPanelAccentColor: d.NotesPanelAccentColor ?? '#6366f1',
        NotesPanelFontSize: d.NotesPanelFontSize ?? 13,
        DataPanelBackgroundColor: d.DataPanelBackgroundColor ?? '#f5f0e8',
        DataPanelCardBackgroundColor: d.DataPanelCardBackgroundColor ?? '#ffffffaa',
        DataPanelH1Color: d.DataPanelH1Color ?? '#2c1f0f',
        DataPanelH2Color: d.DataPanelH2Color ?? '#3a2b1a',
        DataPanelH3Color: d.DataPanelH3Color ?? '#2c1f0f',
        DataPanelH4Color: d.DataPanelH4Color ?? '#5c4a38',
        DataPanelFontFamily: d.DataPanelFontFamily ?? 'Georgia, serif',
        DataPanelFontSize: d.DataPanelFontSize ?? 14,
        GalleryPanelBackgroundColor: d.GalleryPanelBackgroundColor ?? '#0f172a',
        GalleryPanelBorderColor: d.GalleryPanelBorderColor ?? '#1e293b',
        GalleryPanelTextColor: d.GalleryPanelTextColor ?? '#94a3b8',
        CalendarPanelBackgroundColor: d.CalendarPanelBackgroundColor ?? '#f5f0e8',
        CalendarPanelBorderColor: d.CalendarPanelBorderColor ?? '#d5cec4',
        CalendarPanelTextColor: d.CalendarPanelTextColor ?? '#5c4a38',
        CalendarPanelWeekHighlightColor: d.CalendarPanelWeekHighlightColor ?? '#6366f118',
        CalendarPanelDayHighlightColor: d.CalendarPanelDayHighlightColor ?? '#6366f135',
        TimelineCalendarOverlayEnabled: d.TimelineCalendarOverlayEnabled ?? false,
        TimelineCalendarOverlaySeasonColor: d.TimelineCalendarOverlaySeasonColor ?? '#ffffff0a',
        TimelineCalendarOverlayMonthColor:  d.TimelineCalendarOverlayMonthColor  ?? '#ffffff08',
        TimelineCalendarOverlayWeekColor:   d.TimelineCalendarOverlayWeekColor   ?? '#ffffff06',
        TimelineCalendarOverlayDayColor:    d.TimelineCalendarOverlayDayColor    ?? '#ffffff05',
        TimelineBreakFillColor:   d.TimelineBreakFillColor   ?? '#b4c8ff0d',
        TimelineBreakBorderColor: d.TimelineBreakBorderColor ?? '#78a0dc88',
        // `||`, not `??`: rows saved while the colour never read back (fixed in 1.2.0) hold "".
        MeasureLineColor:         d.MeasureLineColor         || '#0077aa',
    }
}

/**
 * `#f00` and `#44A8` are valid CSS and the canvas draws them, but `<input type="color">` is a
 * six-digit control: hand it `#44A8` and it reads back `#4444aa`, taking the alpha with it. The
 * shipped light preset stores the short forms, so every color is expanded on the way in.
 *
 * ponytail: 3- and 4-digit hex only. A named CSS color (`red`) would survive a round trip as
 * itself and none of the presets hold one; upgrade is a 1px canvas draw to resolve any color.
 */
export function expandShortHex<T extends object>(ls: T): T {
    for (const [k, v] of Object.entries(ls)) {
        if (typeof v !== 'string' || !/^#[0-9a-f]{3,4}$/i.test(v)) continue
        ;(ls as Record<string, unknown>)[k] = '#' + v.slice(1).split('').map(c => c + c).join('')
    }
    return ls
}

/**
 * Alpha is the byte the hex actually holds, 0-255, not a percentage of it. As a percentage the
 * round trip lost a step every save -- `#ffffff10` is 6.27%, which stored 6 and came back `0f` --
 * and the calendar bands, which want 2-6%, all pinned to the far left of the slider where one nudge
 * reached zero. On the channel itself nothing is rounded and those bands have 16 usable notches.
 */
export function parseHexAlpha(hex: string): { rgb: string; alpha: number } {
    // Short forms never reach here: expandShortHex runs first, on the way in and on every adopt.
    const h = hex.replace('#', '')
    if (h.length === 8) return { rgb: `#${h.slice(0, 6)}`, alpha: parseInt(h.slice(6, 8), 16) }
    if (h.length === 6) return { rgb: `#${h}`, alpha: 255 }
    return { rgb: '#3b6ec4', alpha: 77 }
}

export function buildHexAlpha(rgb: string, alpha: number): string {
    return rgb + Math.max(0, Math.min(255, Math.round(alpha))).toString(16).padStart(2, '0')
}
