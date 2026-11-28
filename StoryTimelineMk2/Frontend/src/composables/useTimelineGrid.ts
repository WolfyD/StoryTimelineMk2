import { ref, reactive } from 'vue';
import Konva from 'konva';
import type { LayoutSettings } from '@/types/models';
import { useTimelineStore } from '@/stores/timelineStore';
import { canvasColor, textHalo } from '@/utils/canvasTheme';
import {
    BREAK_TICKS, timelineBounds, getXFromTime, gridTicks, eraLabel, boundaryDays, overlayBand, bandStarts, bandRects,
} from '@/utils/timelineLayout';

export interface GridDeps {
    viewport: { width: number; height: number; centerTime: number; lodStepFraction: number; tickDistance: number };
    layers: { grid: Konva.Layer; boundary: Konva.Layer; ui: Konva.Layer };
    layoutSettings: () => LayoutSettings | null;
    miniMode: () => boolean;
    /** A hidden range was opened or folded: the items re-pack and draw again. */
    rangesChanged: () => void;
}

/**
 * The timeline canvas's ruler: the calendar bands, the ticks and their names, the hidden-range
 * strips with their open and fold buttons, the note dots, the start and end flags, and the fixed
 * now line and axis. It owns which hidden ranges are open, since the ruler is where they open.
 */
export function useTimelineGrid(d: GridDeps) {
    const store = useTimelineStore();
    const { viewport } = d;
    const { grid: gridLayer, boundary: boundaryOverlayLayer, ui: uiLayer } = d.layers;
    const boundaryStartPx = ref<number | null>(null);
    const boundaryEndPx   = ref<number | null>(null);

    // Reactive so the measure overlay, a template, moves with an opened range too.
    const expandedRangeIds = reactive(new Set<number>());
    const getActiveRanges = () => store.hiddenRanges.filter(r => !expandedRangeIds.has(r.Id));

    // Pan state: gridPanOffset tracks how far we've panned since the last full grid rebuild.
    // When it exceeds DRIFT_THRESHOLD, the grid ticks are stale and we rebuild them.
    // Between rebuilds, only renderWithDimming() is called (fast: position updates + batchDraw).
    // GRID_EXTRA_PX is how many extra pixels of grid ticks are rendered beyond the viewport
    // on each side so panning a bit doesn't immediately hit an empty area.
    let gridPanOffset = 0;
    const DRIFT_THRESHOLD = 300;
    const GRID_EXTRA_PX   = 500;
    /** Opens a hidden range for a look, or folds it again; the items then re-pack around it. */
    const toggleRange = (id: number) => {
        if (expandedRangeIds.has(id)) expandedRangeIds.delete(id);
        else expandedRangeIds.add(id);
        const ls = d.layoutSettings();
        if (!ls) return;
        renderGrid(ls);
        d.rangesChanged();
    };

    function renderCalendarOverlay(layer: Konva.Layer, layoutSettings: LayoutSettings) {
        if (!layoutSettings.TimelineCalendarOverlayEnabled) return;
        // The thin mini rail has no room for bands. Read the prop, like every other mini branch: the
        // saved flag this once read is what the page opened in, not what it shows now.
        if (d.miniMode()) return;

        // The format key is what names the rung; step fractions compared against the calendar did not.
        const band = overlayBand(store.lodProfile?.[store.currentLodIndex]?.formatKey ?? '', store.calendarConfig);
        if (!band) return;
        const color = {
            season: layoutSettings.TimelineCalendarOverlaySeasonColor, month: layoutSettings.TimelineCalendarOverlayMonthColor,
            week: layoutSettings.TimelineCalendarOverlayWeekColor, day: layoutSettings.TimelineCalendarOverlayDayColor,
        }[band];
        const step = viewport.lodStepFraction;
        const ranges = getActiveRanges();
        const halfAbs = ((viewport.width / 2 + GRID_EXTRA_PX) / viewport.tickDistance) * step;
        const toX = (t: number) => getXFromTime(t, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
        for (const r of bandRects(bandStarts(band, store.calendarConfig, Math.floor(viewport.centerTime - halfAbs) - 1, Math.ceil(viewport.centerTime + halfAbs) + 1),
                                  toX, viewport.centerTime - halfAbs, viewport.centerTime + halfAbs, viewport.width, GRID_EXTRA_PX)) {
            layer.add(new Konva.Rect({ x: r.x, y: 0, width: r.width, height: viewport.height, fill: color, listening: false }));
        }
    }

    // Callers hand this props.layoutSettings straight through, which is null until the settings
    // load. Guarding here rather than at six call sites: without it the body throws on the first read.
    /**
     * BL-85: the widest name this rung can print, measured once per calendar and kept.
     *
     * A sub-year formatter returns the unit's own name without the year ("Summer", "W50", "Jan 15"), so
     * one year of the calendar's boundary days is every label the rung has. Taking the widest of those,
     * rather than whatever happens to be on screen, is what stops the ruler changing its mind mid-pan.
     * Keyed on the calendar object itself: edit the calendar and the store hands out a new one, and the
     * measurements taken against the old one go with it.
     */
    const rungWidths = new WeakMap<object, Map<string, number>>();
    let measureCtx: CanvasRenderingContext2D | null = null;
    const rungLabelWidth = (formatKey: string, font: string): number => {
        const cfg = store.calendarConfig;
        let measured = rungWidths.get(cfg);
        if (!measured) rungWidths.set(cfg, measured = new Map());
        const hit = measured.get(font + formatKey);
        if (hit !== undefined) return hit;

        measureCtx ??= document.createElement('canvas').getContext('2d');
        const days = boundaryDays(formatKey, cfg);
        const formatter = store.activeFormatRegistry[formatKey];
        let widest = 0;
        if (measureCtx && days && formatter) {
            measureCtx.font = font;
            for (const d of days) widest = Math.max(widest, measureCtx.measureText(formatter(0, d)).width);
        }
        // ponytail: no canvas to measure with, or a rung the calendar cannot name -- fall back to the
        // fixed box the ruler used before it measured anything, which is what those rungs still get.
        const w = widest || 100;
        measured.set(font + formatKey, w);
        return w;
    };

    const renderGrid = (layoutSettings: LayoutSettings | null) => {
        if (!layoutSettings) return;
        const layer = gridLayer;
        gridPanOffset = 0;
        layer.x(0);
        boundaryOverlayLayer.x(0);
        layer.destroyChildren();

        renderCalendarOverlay(layer, layoutSettings);

        const currentLod = store.lodProfile?.[store.currentLodIndex];
        if (!currentLod) return;

        const step = viewport.lodStepFraction;
        const ranges = getActiveRanges();

        // BL-82: a rung with a short tick distance can put its labels closer together than the dates
        // are wide, and a horizontal ruler then reads as one run-on string. Angled, each label leans out
        // of its neighbour's way. 45 degrees fixed -- the angle every chart tool reaches for, and one
        // nobody has to tune. The label starts on its own tick and runs down and to the right, north-west
        // to south-east, which is the lean a rotated axis is usually drawn with.
        // ponytail: always on when the setting is on, never on collision. A ruler that changes angle as
        // you pan is worse than one that does not.
        const angledLabels = layoutSettings.TimelineTickMarkerTextAngled;
        const LABEL_W = 100;

        // BL-85: "smaller non-year ticks" is what tells a year apart from the units around it, so it
        // carries all three of the differences rather than tick height alone — a shorter mark, a name a
        // size down, and a pixel more on the year's own mark.
        const smallerUnits = layoutSettings.TimelineNonYearTicksSmaller;
        const fontSize = layoutSettings.TimelineTickMarkerFontSize;
        const unitFontSize = smallerUnits ? Math.max(7, Math.round(fontSize * 0.85)) : fontSize;

        // How much room a name needs before the next one may start. Angled, two labels clear each other
        // once their baselines are a line height apart measured across the slant, which at 45 degrees is
        // a gap of lineHeight * sqrt(2) — about a fifth of what the same names need side by side, and
        // most of why the angle is worth having. Measured at the unit size, because every label the gap
        // governs is a unit name: the year is never dropped.
        const font = `${layoutSettings.TimelineTickMarkerFontStyle} ${unitFontSize}px ${layoutSettings.TimelineTickMarkerFontFamily}`;
        const labelGapPx = angledLabels
            ? unitFontSize * 1.2 * Math.SQRT2
            : rungLabelWidth(currentLod.formatKey, font) + 6;

        // Angled there is no second row to move the year to: every label leans the same way, so dropping
        // one a row slides it along the slant instead of clearing it. The year keeps its place and the
        // unit name beside it gives way — year first, as asked. At the year's own size, which is the
        // bigger of the two. Plain, the year has its own row and asks for nothing.
        const yearGapPx = angledLabels ? fontSize * 1.2 * Math.SQRT2 : 0;

        const labelHalo = textHalo(layoutSettings.TimelineTickMarkerTextColor);

        // BL-41: the second year numbering, mirrored above the axis. Off is the normal case, and then
        // the loop below costs one boolean test per tick. The offset itself can legitimately be 0 —
        // that draws the same year on both sides — so the switch is what decides, not the number.
        const eraOn = store.yearOffsetOn;
        const eraOffset = store.yearOffset || 0;   // an emptied number field leaves '' in the ref

        // BL-44: which ticks exist, and the day-of-year each one falls on, is pure maths — it lives in
        // timelineLayout where it can be tested without a canvas. This loop only draws them.
        const ticks = gridTicks({
            centerTime: viewport.centerTime,
            width: viewport.width,
            step,
            tickDistance: viewport.tickDistance,
            ranges,
            formatKey: currentLod.formatKey,
            stepFraction: currentLod.stepFraction || 1,
            cfg: store.calendarConfig,
            extraPx: GRID_EXTRA_PX,
            labelGapPx,
            yearGapPx,
        });

        // A calendar with no YEARS entry would otherwise crash the whole grid draw.
        const formatter = store.activeFormatRegistry[currentLod.formatKey]
            ?? store.activeFormatRegistry['YEARS']
            ?? ((y: number) => String(y));

        for (const t of ticks) {
            const x = getXFromTime(t.absolute, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
            const unitTick = !t.isYearTick && smallerUnits;
            const tickHalfH = unitTick ? 6 : 10;
            // The extra pixel goes on a year's mark only where there are unit marks around for it to
            // stand out from. On a rung of nothing but years it would just thicken the whole ruler.
            const heavyMark = smallerUnits && t.subYear && t.isYearTick ? 1 : 0;

            layer.add(new Konva.Line({ points: [x, viewport.height / 2 - tickHalfH, x, viewport.height / 2 + tickHalfH], stroke: layoutSettings.TimelineTickColor || '#ffffff88', strokeWidth: layoutSettings.TimelineTickWidth + heavyMark, listening: false }));

            // The mark stays, the crowded name goes.
            if (!t.showLabel) continue;

            // BL-85: a year number on a sub-year rung gets a row of its own. It is the label most likely
            // to be crowded — the year boundary falls wherever the calendar puts day 0, which on a
            // calendar whose seasons start mid-year is a handful of days from one of them — and it is
            // also the one nobody wants to lose. On its own row neither has to give. Angled it has no
            // second row to go to (see `yearGapPx`), so there it keeps the one row and wins outright.
            const yearLabel = t.subYear && t.isYearTick;
            const secondRow = yearLabel && !angledLabels;

            layer.add(
                // `grid-label` is how the ruler tests find these among every other Text on the stage.
                new Konva.Text({ name: 'grid-label',
                    // Plain the box is centred on its tick. Angled the text starts there and leans away
                    // down-and-right, so the origin is the tick itself.
                    x: angledLabels ? x : x - LABEL_W / 2,
                    y: viewport.height / 2 + 15 + (secondRow ? fontSize + 4 : 0),
                    rotation: angledLabels ? 45 : 0, align: angledLabels ? 'left' : 'center',
                    // The grid's own convention: a sub-year rung prints the bare year where one begins,
                    // rather than repeating January. A whole-year rung always asks its formatter, since
                    // "2000s" is what a millennium tick is for.
                    text: yearLabel ? String(t.year) : formatter(t.year, t.day),
                    fill: layoutSettings.TimelineTickMarkerTextColor, ...labelHalo,
                    width: LABEL_W, fontStyle: layoutSettings.TimelineTickMarkerFontStyle, fontFamily: layoutSettings.TimelineTickMarkerFontFamily, fontSize: unitTick ? unitFontSize : fontSize, listening: false }),
            );

            // BL-41: the same tick numbered in the offset era, above the axis and the same 15px off it,
            // so the two numberings read as one ruler seen from both sides. Which ticks get one is
            // `eraLabel`'s to decide, not this loop's.
            const era = eraOn ? eraLabel(t, eraOffset, formatter) : null;
            if (!era) continue;
            layer.add(
                // `grid-label-era` rather than `grid-label`, which is what the ruler tests count.
                new Konva.Text({ name: 'grid-label-era',
                    // Angled, this row leans the other way — south-west to north-east — so the two rows
                    // mirror across the axis rather than both running down-and-right, which above the
                    // axis would lean a label back over the tick it belongs to. Same fixed 45°, negated.
                    x: angledLabels ? x : x - LABEL_W / 2,
                    // A Text draws downwards from its y; offsetting a line height puts its bottom edge on
                    // that y instead, so 15px of air off the axis means the same flat or leaning. Leaning
                    // it also moves what the rotation turns about — the box's bottom corner, mirroring the
                    // top corner the row below turns about. Turned about the top corner instead, the text
                    // would hang down-and-right of its tick where the row below hangs down-and-left, and
                    // the two numbers would not line up over each other.
                    y: viewport.height / 2 - 15, offsetY: fontSize,
                    rotation: angledLabels ? -45 : 0, align: angledLabels ? 'left' : 'center',
                    // ponytail: no gap rule of its own, angled or not. Only year ticks get one of these,
                    // and those are either BL-80's 130-300px apart on a coarse rung or a whole year apart
                    // on a sub-year one — never the crowding `labelGapPx` exists for.
                    text: era,
                    fill: layoutSettings.TimelineTickMarkerTextColor, ...labelHalo,
                    width: LABEL_W, fontStyle: layoutSettings.TimelineTickMarkerFontStyle, fontFamily: layoutSettings.TimelineTickMarkerFontFamily, fontSize, listening: false }),
            );
        }

        // --- Draw collapsed (active) break strips ---
        const stripPx = BREAK_TICKS * viewport.tickDistance;
        for (const r of ranges) {
            const xStart = getXFromTime(r.StartYear, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
            if (xStart + stripPx < 0 || xStart > viewport.width) continue;

            layer.add(new Konva.Rect({ x: xStart, y: 0, width: stripPx, height: viewport.height, fill: layoutSettings.TimelineBreakFillColor, listening: false }));
            layer.add(new Konva.Rect({ x: xStart, y: 0, width: 2, height: viewport.height, fill: layoutSettings.TimelineBreakBorderColor, listening: false }));
            layer.add(new Konva.Rect({ x: xStart + stripPx - 2, y: 0, width: 2, height: viewport.height, fill: layoutSettings.TimelineBreakBorderColor, listening: false }));

            const label = r.Label || `${r.StartYear} – ${r.EndYear}`;
            layer.add(new Konva.Text({ x: xStart, y: viewport.height / 2 + 18, text: label, fill: '#ffffffaa', fontSize: 10, width: stripPx, align: 'center', fontStyle: 'italic', listening: false }));

            // Expand button — centered on the strip, near the top
            const expandBtn = new Konva.Group({ x: xStart + stripPx / 2, y: 14 });
            expandBtn.add(new Konva.Rect({ x: -13, y: -8, width: 26, height: 16, fill: '#ffffffee', cornerRadius: 8, stroke: '#00000022', strokeWidth: 1 }));
            expandBtn.add(new Konva.Text({ x: -8, y: -6, text: '↔', fill: '#222222', fontSize: 12 }));
            expandBtn.on('click', () => toggleRange(r.Id));
            expandBtn.on('mouseenter', () => { document.body.style.cursor = 'pointer'; });
            expandBtn.on('mouseleave', () => { document.body.style.cursor = 'default'; });
            layer.add(expandBtn);
        }

        // --- Draw expanded (temporarily revealed) hidden ranges ---
        for (const r of store.hiddenRanges.filter(hr => expandedRangeIds.has(hr.Id))) {
            const xLeft  = getXFromTime(r.StartYear, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
            const xRight = getXFromTime(r.EndYear,   viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
            if (xRight < 0 || xLeft > viewport.width) continue;

            const zoneWidth = Math.max(xRight - xLeft, 0);
            layer.add(new Konva.Rect({ x: xLeft, y: 0, width: zoneWidth, height: viewport.height, fill: layoutSettings.TimelineBreakFillColor, listening: false }));

            // Diagonal stripe pattern — extend GRID_EXTRA_PX beyond viewport so stripes
            // don't clip abruptly while panning over the break boundary.
            const clampedLeft  = Math.max(xLeft,  -GRID_EXTRA_PX);
            const clampedRight = Math.min(xRight, viewport.width + GRID_EXTRA_PX);
            const clampedW = clampedRight - clampedLeft;
            if (clampedW > 0) {
                const stripeGroup = new Konva.Group({
                    x: clampedLeft, y: 0,
                    clipX: 0, clipY: 0, clipWidth: clampedW, clipHeight: viewport.height,
                });
                for (let sx = -viewport.height; sx < clampedW + viewport.height; sx += 24) {
                    stripeGroup.add(new Konva.Line({
                        points: [sx, 0, sx + viewport.height, viewport.height],
                        stroke: layoutSettings.TimelineBreakBorderColor, strokeWidth: 1, listening: false,
                    }));
                }
                layer.add(stripeGroup);
            }

            layer.add(new Konva.Rect({ x: xLeft, y: 0, width: 2, height: viewport.height, fill: layoutSettings.TimelineBreakBorderColor, listening: false }));
            layer.add(new Konva.Rect({ x: xRight - 2, y: 0, width: 2, height: viewport.height, fill: layoutSettings.TimelineBreakBorderColor, listening: false }));

            // Collapse button — centered within the visible portion of the zone
            const visLeft  = Math.max(xLeft,  0);
            const visRight = Math.min(xRight, viewport.width);
            const collapseBtn = new Konva.Group({ x: (visLeft + visRight) / 2, y: 14 });
            collapseBtn.add(new Konva.Rect({ x: -32, y: -8, width: 64, height: 16, fill: layoutSettings.TimelineBreakBorderColor, cornerRadius: 8, stroke: layoutSettings.TimelineBreakFillColor, strokeWidth: 1 }));
            collapseBtn.add(new Konva.Text({ x: -28, y: -6, text: '⟨ collapse ⟩', fill: '#ffffff', fontSize: 10 }));
            collapseBtn.on('click', () => toggleRange(r.Id));
            collapseBtn.on('mouseenter', () => { document.body.style.cursor = 'pointer'; });
            collapseBtn.on('mouseleave', () => { document.body.style.cursor = 'default'; });
            layer.add(collapseBtn);
        }

        // --- Note dots: small marker at the timeline center line for each note ---
        for (const note of store.notes) {
            const nx = getXFromTime(note.AbsoluteTime, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
            if (nx < -20 || nx > viewport.width + 20) continue;
            layer.add(new Konva.Circle({
                x: nx,
                y: viewport.height / 2,
                radius: 4,
                fill: canvasColor('--app-surface-high', '#1e293b'),
                stroke: canvasColor('--app-text-muted', '#94a3b8'),
                strokeWidth: 1.5,
                listening: false,
            }));
        }

        layer.batchDraw();

        // --- Boundary overlays and markers (always above items) ---
        boundaryOverlayLayer.destroyChildren();
        const { min: bMin, max: bMax, startId, endId } = timelineBounds(store.items);

        if (startId) {
            const xS = getXFromTime(bMin, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
            boundaryStartPx.value = xS;
            boundaryOverlayLayer.add(new Konva.Line({ points: [xS, 0, xS, viewport.height], stroke: '#22c55e', strokeWidth: 2 }));
            const startFlag = new Konva.Rect({
                id: `boundary-${startId}`,
                x: xS, y: 0, width: 56, height: 22,
                fill: '#22c55e', cornerRadius: [0, 0, 4, 0],
            });
            startFlag.on('mouseenter', () => { document.body.style.cursor = 'pointer'; });
            startFlag.on('mouseleave', () => { document.body.style.cursor = 'default'; });
            boundaryOverlayLayer.add(startFlag);
            boundaryOverlayLayer.add(new Konva.Text({
                x: xS + 4, y: 5, text: '▶ Start', fill: '#ffffff',
                fontSize: 11, fontStyle: 'bold', listening: false,
            }));
        } else {
            boundaryStartPx.value = null;
        }

        if (endId) {
            const xE = getXFromTime(bMax, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
            boundaryEndPx.value = xE;
            boundaryOverlayLayer.add(new Konva.Line({ points: [xE, 0, xE, viewport.height], stroke: '#ef4444', strokeWidth: 2 }));
            const endFlag = new Konva.Rect({
                id: `boundary-${endId}`,
                x: xE - 48, y: 0, width: 48, height: 22,
                fill: '#ef4444', cornerRadius: [0, 0, 0, 4],
            });
            endFlag.on('mouseenter', () => { document.body.style.cursor = 'pointer'; });
            endFlag.on('mouseleave', () => { document.body.style.cursor = 'default'; });
            boundaryOverlayLayer.add(endFlag);
            boundaryOverlayLayer.add(new Konva.Text({
                x: xE - 44, y: 5, text: 'End ◀', fill: '#ffffff',
                fontSize: 11, fontStyle: 'bold', listening: false,
            }));
        } else {
            boundaryEndPx.value = null;
        }

        boundaryOverlayLayer.batchDraw();
    };

    /** The now line and its label, the axis and the data range: what stays put while the grid moves. */
    function renderUi(ls: LayoutSettings | null) {
        const ui_layer = uiLayer;
        ui_layer.destroyChildren();
        if (!ls) return;

        const nowLine = new Konva.Line({ points: [viewport.width / 2, 0, viewport.width / 2, viewport.height], stroke: '#ff0000', strokeWidth: ls.TimelineNowLineWidth || 2});
        const nowText = new Konva.Text({ text: "Now", stroke: '#0000', fill: '#ff0000', x: viewport.width / 2 + 10, y: 0, fontFamily: "Times", fontSize: 32 });
        const nowTextBottom = new Konva.Text({ align: 'right', text: "Now", stroke: '#0000', fill: '#ff0000', x: -10, y: viewport.height - 32, fontFamily: "Times", fontSize: 32, width: viewport.width / 2 });
        const centerLine = new Konva.Line({ points: [0, viewport.height / 2, viewport.width, viewport.height / 2], stroke: ls.TimelineAxisColor || '#ffffff88', strokeWidth: 2 });
        const dataRange = new Konva.Rect({ x: viewport.width / 2 - (ls.TimelineDataRangeWidth / 2), width: ls.TimelineDataRangeWidth, y: 0, height: viewport.height, fill: ls.TimelineDataRangeColor });

        switch (ls.TimelineNowLineStyle) {
            case "dotted": nowLine.dash([1, 1]); break;
            case "solid": nowLine.dash([0]); break;
            default: nowLine.dash([5, 5]); break;
        }

        nowLine.stroke(ls.TimelineNowLineColor);
        nowText.fill(ls.TimelineNowLineColor);
        nowTextBottom.fill(ls.TimelineNowLineColor);

        if(ls.TimelineShowNowLine){ ui_layer.add(nowLine); }
        if(ls.TimelineShowNowLineText){ ui_layer.add(nowText, nowTextBottom); }

        if(ls.TimelineIsDataRangeVisible) {
            ui_layer.add(dataRange);
        }

        ui_layer.add(centerLine);
    }

    /** A pan of `deltaX` px: slide the drawn grid while it still covers the view, rebuild it once it drifts too far. */
    function pan(deltaX: number) {
        gridPanOffset += deltaX;
        if (!store.performantPanning || Math.abs(gridPanOffset) > DRIFT_THRESHOLD) {
            renderGrid(d.layoutSettings());
        } else {
            gridLayer.x(gridPanOffset);
            boundaryOverlayLayer.x(gridPanOffset);
            gridLayer.batchDraw();
        }
    }

    return { renderGrid, renderUi, pan, getActiveRanges, boundaryStartPx, boundaryEndPx };
}
