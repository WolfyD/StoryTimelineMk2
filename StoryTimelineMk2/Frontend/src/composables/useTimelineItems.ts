import { watch } from 'vue';
import Konva from 'konva';
import { SIDELESS_TYPE_IDS, type HiddenRange, type LayoutSettings, type TimelineItem } from '@/types/models';
import { useTimelineStore } from '@/stores/timelineStore';
import { BackendAPI } from '@/bridge/api';
import { mediaUrl } from '@/utils/mediaUrl';
import { canvasColor } from '@/utils/canvasTheme';
import { characterAbsolute } from '@/utils/characterItems';
import { timelineBounds, getXFromTime, isLeftOfNow, getAssignedLane, laneSpanFor, type LaneLock } from '@/utils/timelineLayout';
import {
    buildNode, updateAbsolutePositions, setNodeVisibility, isPortraitType, KIN_SCALE,
    buildMiniNode, setMiniNodePosition, setMiniNodeVisibility,
    type MiniNodeElements,
} from '@/utils/timelineNodes';

// --- PROPERTY ACCESSORS ---
// The bridge sends PascalCase only; these keep the defaults for a field a row left empty.
export const getId = (item: TimelineItem) => item.Id ?? '';
export const getAbsoluteStart = (item: TimelineItem) => item.AbsoluteStart ?? item.Year;
export const getAbsoluteEnd = (item: TimelineItem) => item.AbsoluteEnd ?? getAbsoluteStart(item);
export const getLodMask = (item: TimelineItem) => item.LodVisibilityMask ?? 255;
export const getItemIndex = (item: TimelineItem) => item.ItemIndex ?? 0;
export const getTitle = (item: TimelineItem) => item.Title ?? 'Untitled';
export const getColor = (item: TimelineItem) => item.Color ?? '#ffffff';
export const getTypeId = (item: TimelineItem) => item.TypeId ?? 1;

export interface ItemsDeps {
    viewport: { width: number; height: number; centerTime: number; lodStepFraction: number; tickDistance: number };
    stage: () => Konva.Stage | null;
    timelineId: () => number;
    /** The filtered items; the store's own list when the parent passes none. */
    items: () => TimelineItem[] | null;
    miniMode: () => boolean;
    activeRanges: () => HiddenRange[];
    /** Mounts the conditional layers (reference, slits, lifeline, mini rail) once they are wanted. */
    syncLayers: () => void;
    tooltip: { show: (text: string, x: number, y: number) => void; hide: () => void };
    miniHover: (payload: { item: TimelineItem; x: number; y: number } | null) => void;
    /** An item was clicked: `edit` for its edit window (Shift), otherwise its view. */
    open: (itemId: string, edit: boolean) => void;
}

/**
 * The timeline canvas's items: the full-size boxes, bars and stems with their lanes, the mini
 * rail, bookmarks, picture thumbnails, BL-15's lifeline and BL-66's reference underlay with its
 * age slits. It owns the five layers they draw on and every node cache; the canvas decides when
 * to draw (`renderWithDimming`) and stacks the layers.
 */
export function useTimelineItems(d: ItemsDeps) {
    const store = useTimelineStore();
    const { viewport } = d;

    const stemsMaster = new Konva.Group();
    const boxesMaster = new Konva.Group();
    const itemLayer = new Konva.Layer();
    const miniLayer = new Konva.Layer();
    const miniNodeCache = new Map<string, MiniNodeElements>();
    // Persistent lane assignments for mini mode — keyed by item ID, cleared on mode/layout change.
    // Using absolute time for conflict detection keeps assignments stable across panning.
    const miniPinLanes = new Map<string, { absKey: number; idx: number }>();
    const miniBarLanes = new Map<string, { rowIdx: number; absStart: number; absEnd: number; typeName: string }>();
    // BL-66 underlay: another timeline's items, ghosted under the active ones, on the active time→x mapping.
    // Own groups / caches / lanes so the active layout never moves for it. Not on the minimap, ignores filters.
    const referenceLayer = new Konva.Layer({ opacity: 0.4 });
    const refStems = new Konva.Group();
    const refBoxes = new Konva.Group();
    // BL-15: the character lifeline, drawn only in an appearances window. Under the items on
    // purpose — an age the character is tied to keeps its place and thins out instead (see renderItems).
    const lifelineLayer = new Konva.Layer({ listening: false });
    // ponytail: a fixed wave — tall enough to read under an age bar, short enough not to reach the
    // lanes. Settings for these three only if someone asks for them.
    const WAVE_AMP = 7, WAVE_LEN = 44, WAVE_STEP = 4;
    // BL-66: ages sit in the centre band and cannot take a lane, so a real one simply covers the
    // ghost behind it. This layer goes over the items and paints diagonal slits across the stretch
    // where a ghost age is hidden. Same 0.4 as the underlay, so the ghost reads the same either way.
    const refStripeLayer = new Konva.Layer({ opacity: 0.4, listening: false });
    const refStripes = new Konva.Group();
    refStripeLayer.add(refStripes);
    const STRIPE_SPACING = 16;   // half color, half gap — strokeWidth is half the spacing
    referenceLayer.add(refStems, refBoxes);
    const refNodeCache = new Map<string, any>();
    const refLanes = new Map<string, LaneLock>();
    let refRenderedFor: object | null = null;   // store.reference object last drawn — a new one means rebuild

    itemLayer.add(stemsMaster, boxesMaster);

    const nodeCache = new Map<string, any>();
    const bookmarkNodeCache = new Map<string, { group: Konva.Group; line: Konva.Line; dot: Konva.Circle }>();
    const pictureImageCache = new Map<string, HTMLImageElement>();
    const pictureLoadingSet = new Set<string>();
    const lockedLanes = new Map<string, LaneLock>();
    // BL-66: ghosts pack around the real items, so their locks are only valid while the real
    // ones are. Every site that re-packs the world calls this rather than clearing one map.
    const clearLanes = () => { lockedLanes.clear(); refLanes.clear(); };
    // Item object last rendered per id — upsertItem replaces the object, which is the signal to rebuild that node
    const renderedItem = new Map<string, TimelineItem>();

    // Drops every cached node/image for an item so the next render rebuilds it
    function evictNode(itemId: string) {
        const els = nodeCache.get(itemId);
        if (els) {
            // Everything buildNode made, rather than a list of names the next new shape gets left out
            // of. BL-72's arrowheads were exactly that: not destroyed here, so toggling an open side
            // left an orphan pinned to the canvas at whatever stage coordinates it last had. `fade` is
            // bookkeeping rather than a node, which is what the test is for.
            for (const n of Object.values(els)) if (n instanceof Konva.Node) n.destroy();
            nodeCache.delete(itemId);
        }
        const bm = bookmarkNodeCache.get(itemId);
        if (bm) { bm.group.destroy(); bookmarkNodeCache.delete(itemId); }
        const mini = miniNodeCache.get(itemId);
        if (mini) { (mini.kind === 'pin' ? mini.group : mini.rect).destroy(); miniNodeCache.delete(itemId); }
        pictureImageCache.delete(itemId);
        renderedItem.delete(itemId);
    }

    /**
     * BL-72: how wide one year is in pixels at the current zoom, for the fade on an open-ended span —
     * 0 for every item that does not fade, which is nearly all of them. Measured from the item's own
     * start rather than once per frame because a hidden range in between changes the answer, and
     * `getXFromTime` already knows about those. Under a pixel a year this rounds to nothing, and so
     * does the fade — correct, since at that zoom the whole span is a few pixels wide.
     */
    const yearPx = (item: TimelineItem, absoluteStart: number, itemX: number, ls: LayoutSettings, ranges: HiddenRange[]) =>
        item.OpenFade && (item.OpenStart || item.OpenEnd)
            ? getXFromTime(absoluteStart + 1, viewport.centerTime, viewport.lodStepFraction, viewport.width, viewport.tickDistance, ranges) - itemX
            : 0;

    const getTypeName = (item: TimelineItem) => {
        const tId = getTypeId(item);
        if (store.ItemTypes && store.ItemTypes.length > 0) return store.ItemTypes[tId - 1] || "Event";
        if (tId === 2) return "Period";
        if (tId === 4) return "Picture";
        if (SIDELESS_TYPE_IDS.includes(tId)) return "Age";
        return "Event";
    };

    /** Every node and lane, for new layout settings: the next render builds them all again. */
    function resetNodes() {
        nodeCache.clear();
        pictureLoadingSet.clear();
        for (const bm of bookmarkNodeCache.values()) bm.group.destroy();
        bookmarkNodeCache.clear();
        resetMini();
        clearLanes();
        stemsMaster.destroyChildren();
        boxesMaster.destroyChildren();
        clearReferenceNodes();
    }

    /** The mini rail's shapes and lanes, rebuilt on its next render. */
    function resetMini() {
        for (const el of miniNodeCache.values()) {
            if (el.kind === 'pin') el.group.destroy(); else el.rect.destroy();
        }
        miniNodeCache.clear();
        miniPinLanes.clear();
        miniBarLanes.clear();
    }

    const renderItems = (items: any[], ls: LayoutSettings, dimmableIds?: Set<string>) => {
        itemLayer.x(0);
        const screenBuffer = 400;
        const activeItemIds = new Set();
        const isMini = d.miniMode();
        const stageCenterY = viewport.height / 2;
        // Rebuild pin-column occupancy snapshot from persistent assignments for new-item lookup.
        const miniPinColUsed = new Map<number, Set<number>>();
        if (isMini) {
            for (const [, lane] of miniPinLanes) {
                let s = miniPinColUsed.get(lane.absKey);
                if (!s) { s = new Set(); miniPinColUsed.set(lane.absKey, s); }
                s.add(lane.idx);
            }
        }
        const currentLodIndex = store.currentLodIndex;
        const activeStep = viewport.lodStepFraction;
        const ranges = d.activeRanges();
        // Two linear scans of a reactive array for a pair of numbers that cannot change inside one
        // render. This used to run once per item, so a thousand-item timeline paid two million proxy
        // reads a frame for the same two numbers.
        const bounds = timelineBounds(store.items);

        // Ages and periods first: they are the backdrop the rest has to clear, and getAssignedLane
        // measures that backdrop off the locks, so every bar has to be placed before the first box
        // asks. It also builds their nodes first, which puts them behind the boxes for good.
        const isBand = (x: TimelineItem) => getTypeName(x) === 'Age' || getTypeName(x) === 'Period';
        const sortedItems = [...items].sort((a, b) =>
            (isBand(a) ? 0 : 1) - (isBand(b) ? 0 : 1) || getAbsoluteStart(a) - getAbsoluteStart(b));

        for (let i = 0; i < sortedItems.length; i++) {
            const item = sortedItems[i];
            const itemIdStr = getId(item);
            const typeName = getTypeName(item);

            // upsertItem replaces the item object — rebuild its node so title/color/picture edits show without a reload
            if (renderedItem.get(itemIdStr) !== item) {
                evictNode(itemIdStr);
                renderedItem.set(itemIdStr, item);
            }

            if (!(getLodMask(item) & (1 << currentLodIndex))) continue;

            const absoluteStart = getAbsoluteStart(item);
            if (absoluteStart === undefined) continue;
            const absoluteEnd = getAbsoluteEnd(item);

            // Hide items that are entirely contained within a hidden range
            const fullyHidden = ranges.some(r => absoluteStart >= r.StartYear && absoluteEnd <= r.EndYear);
            if (fullyHidden) {
                const cached = nodeCache.get(itemIdStr);
                if (cached) setNodeVisibility(cached, false);
                lockedLanes.delete(itemIdStr);
                continue;
            }

            // Boundary markers render in their own overlay layer — skip them here
            const typeId = getTypeId(item);
            if (typeId === 8 || typeId === 9) continue;

            // Hide items entirely outside the timeline boundaries. Both marker types are already gone
            // by here, which is all the condition this replaced was testing for.
            if (absoluteEnd < bounds.min || absoluteStart > bounds.max) {
                const cached = nodeCache.get(itemIdStr);
                if (cached) setNodeVisibility(cached, false);
                lockedLanes.delete(itemIdStr);
                continue;
            }

            const itemX = getXFromTime(absoluteStart, viewport.centerTime, activeStep, viewport.width, viewport.tickDistance, ranges);
            const isAgeOrPeriod = typeName === "Age" || typeName === "Period";
            let endX = itemX;

            if (isAgeOrPeriod) {
                // `> start` not truthiness: an end of exactly 0.0 (period ending on year 0) is a valid end.
                const absEnd = absoluteEnd > absoluteStart ? absoluteEnd : absoluteStart + activeStep;
                endX = getXFromTime(absEnd, viewport.centerTime, activeStep, viewport.width, viewport.tickDistance, ranges);
                if (Math.max(itemX, endX) < -screenBuffer || Math.min(itemX, endX) > viewport.width + screenBuffer) {
                    lockedLanes.delete(itemIdStr);
                    miniPinLanes.delete(itemIdStr); miniBarLanes.delete(itemIdStr);
                    continue;
                }
            } else {
                if (itemX < -screenBuffer || itemX > viewport.width + screenBuffer) {
                    lockedLanes.delete(itemIdStr);
                    miniPinLanes.delete(itemIdStr); miniBarLanes.delete(itemIdStr);
                    continue;
                }
            }

            activeItemIds.add(itemIdStr);

            // ── Mini mode render path ─────────────────────────────────────────────
            if (isMini) {
                // Bookmarks are invisible at this scale — hide any cached node
                if (typeId === 6) {
                    const bm = bookmarkNodeCache.get(itemIdStr);
                    if (bm) bm.group.visible(false);
                    continue;
                }
                let el = miniNodeCache.get(itemIdStr);
                if (!el) {
                    el = buildMiniNode(itemIdStr, typeName, getColor(item), miniLayer, ls);
                    miniNodeCache.set(itemIdStr, el);

                    // Hover + click: emit screen-space coords for tooltip, viewItem on click
                    const hitTarget = (el.kind === 'pin' ? el.dot : el.rect) as Konva.Shape;
                    hitTarget.listening(true);
                    hitTarget.on('mouseenter', () => {
                        document.body.style.cursor = 'pointer';
                        const container = d.stage()?.container();
                        if (!container) return;
                        const rect = container.getBoundingClientRect();
                        const pos = d.stage()?.getPointerPosition() ?? { x: 0, y: 0 };
                        d.miniHover({ item, x: rect.left + pos.x, y: rect.top + pos.y });
                    });
                    hitTarget.on('mouseleave', () => { document.body.style.cursor = 'default'; d.miniHover(null); });
                    hitTarget.on('click', (e) => { if (e.evt.shiftKey) d.open(itemIdStr, true); else d.open(itemIdStr, false); });
                }
                setMiniNodeVisibility(el, true);
                if (el.kind === 'pin') {
                    let pinLane = miniPinLanes.get(itemIdStr);
                    if (!pinLane) {
                        // Bucket by absolute start time (0.0001-unit resolution ≈ stable across panning)
                        const absKey = Math.round(absoluteStart * 10000);
                        const used = miniPinColUsed.get(absKey) ?? new Set<number>();
                        let idx = 0; while (used.has(idx)) idx++;
                        pinLane = { absKey, idx };
                        miniPinLanes.set(itemIdStr, pinLane);
                        if (!miniPinColUsed.has(absKey)) miniPinColUsed.set(absKey, new Set());
                        miniPinColUsed.get(absKey)!.add(idx);
                    }
                    setMiniNodePosition(el, typeName, itemX, endX, pinLane.idx);
                } else {
                    let barLane = miniBarLanes.get(itemIdStr);
                    if (!barLane) {
                        let rowIdx = 0;
                        // Ages always occupy row 0 (no stacking); only Periods stack
                        if (typeName === 'Period') {
                            const occupiedRows = new Set<number>();
                            for (const [, bl] of miniBarLanes) {
                                // Strict overlap: touching (end == start) does NOT conflict
                                if (bl.typeName === 'Period'
                                    && bl.absEnd > absoluteStart
                                    && bl.absStart < absoluteEnd) {
                                    occupiedRows.add(bl.rowIdx);
                                }
                            }
                            while (occupiedRows.has(rowIdx)) rowIdx++;
                        }
                        barLane = { rowIdx, absStart: absoluteStart, absEnd: absoluteEnd, typeName };
                        miniBarLanes.set(itemIdStr, barLane);
                    }
                    setMiniNodePosition(el, typeName, itemX, endX, barLane.rowIdx);
                }
                continue;
            }

            // Bookmarks: custom full-height dashed line + center dot
            if (typeId === 6) {
                const color = getColor(item);
                let bm = bookmarkNodeCache.get(itemIdStr);
                if (!bm) {
                    const line = new Konva.Line({
                        points: [0, 0, 0, viewport.height],
                        stroke: color,
                        strokeWidth: 3,
                        dash: [10, 6],
                        id: `bookmark-${itemIdStr}`,
                        listening: true,
                    });
                    const dot = new Konva.Circle({
                        x: 0,
                        y: stageCenterY,
                        radius: 5,
                        fill: color,
                        id: `bookmark-${itemIdStr}`,
                        listening: true,
                    });
                    const group = new Konva.Group();
                    group.add(line, dot);
                    group.on('mouseenter', () => {
                        line.strokeWidth(6);
                        dot.radius(9);
                        group.getLayer()?.batchDraw();
                        document.body.style.cursor = 'pointer';
                    });
                    group.on('mouseleave', () => {
                        line.strokeWidth(3);
                        dot.radius(5);
                        group.getLayer()?.batchDraw();
                        document.body.style.cursor = 'default';
                    });
                    itemLayer.add(group);
                    bm = { group, line, dot };
                    bookmarkNodeCache.set(itemIdStr, bm);
                }
                bm.group.visible(true);
                bm.group.x(itemX);
                bm.line.points([0, 0, 0, viewport.height]);
                bm.dot.y(stageCenterY);
                const bmDimmed = dimmableIds?.has(itemIdStr) ?? false;
                bm.group.opacity(bmDimmed ? 0.25 : 1);
                bm.group.listening(!bmDimmed);
                continue;
            }

            // BL-17: a relative's birth or death. Cached with the node, which is safe because the kin
            // set is filled once at load and a focus window never changes character.
            const scale = store.focusKinItemIds.has(itemIdStr) ? KIN_SCALE : 1;

            let elements = nodeCache.get(itemIdStr);
            if (!elements) {
                elements = buildNode(itemIdStr, typeName, getTitle(item), getColor(item), stemsMaster, boxesMaster, ls, !!item.ShowTitle, store.lowResourceMode, !!item.UseHighlightColor, scale, !!item.OpenStart, !!item.OpenEnd, !!item.OpenFade);
                nodeCache.set(itemIdStr, elements);
                if (typeName === 'Age' || typeName === 'Period' || isPortraitType(typeName)) {
                    const itemTitle = getTitle(item);
                    elements.box.on('mouseenter', () => {
                        const pos = d.stage()?.getPointerPosition();
                        if (pos) d.tooltip.show(itemTitle, pos.x, pos.y);
                    });
                    elements.box.on('mouseleave', d.tooltip.hide);
                }
                if (isPortraitType(typeName)) {
                    loadPictureImage(itemIdStr);
                }
            }

            setNodeVisibility(elements, true);
            const isDimmed = dimmableIds?.has(itemIdStr) ?? false;
            // BL-15: an age in an appearances window is a backdrop to the life running under it.
            // Kin are dimmed for the same reason they are small — they are there, they are not the point.
            const base = store.characterFocus && typeName === 'Age' ? 0.55 : scale < 1 ? 0.8 : 1;
            if (elements.box)   { elements.box.opacity(isDimmed ? 0.25 : base);   elements.box.listening(!isDimmed); }
            if (elements.label) { elements.label.opacity(isDimmed ? 0.25 : base); elements.label.listening(!isDimmed); }
            if (elements.stem)  { elements.stem.opacity(isDimmed ? 0.25 : base);  elements.stem.listening(!isDimmed); }
            // BL-72: the open-end arrows belong to the bar and dim with it; they are never click targets.
            for (const a of [elements.arrowStart, elements.arrowEnd]) {
                if (a) { a.opacity(isDimmed ? 0.25 : base); a.listening(false); }
            }

            let targetY = 0;
            // Must match the size buildNode used, or the packer reserves lanes the portrait never fills.
            const boxWidth = isAgeOrPeriod ? Math.max(1, endX - itemX)
                : isPortraitType(typeName) ? (ls.TimelineBoxTypesBoxWidth || ls.TimelineEventBoxHeight) * scale
                : ls.TimelineEventBoxWidth;

            if (typeName === "Age") {
                targetY = stageCenterY - ls.TimelineAgeHeight / 2;
            } else {
                // Persisted side (backend balances new items against their neighbours); parity only for
                // rows that predate the placement column.
                const isAboveLine = item.Placement ? item.Placement === 1 : getItemIndex(item) % 2 !== 0;
                targetY = stageCenterY + getAssignedLane(
                    itemIdStr, itemX, boxWidth, isAboveLine, isAgeOrPeriod,
                    absoluteStart, absoluteEnd, viewport.centerTime, activeStep,
                    viewport.height - ls.TimelineEdgeMarginWidth * 2 + (isAboveLine ? 20 : 0), viewport.width, lockedLanes, ls, ranges,
                    undefined,  // no ghosts to avoid: this is the real pass
                    isPortraitType(typeName) ? laneSpanFor(boxWidth, ls) : 1,
                    isPortraitType(typeName) ? boxWidth : undefined, viewport.tickDistance  // a portrait is square
                );
            }

            const isLeft = isLeftOfNow(itemX, viewport.width);
            // BL-72: the fade reaches a year into the bar, and a year is a different number of pixels
            // at every zoom — so it is measured here, where the time→x mapping lives, rather than
            // guessed as a constant in the node builder. Below a pixel per year it rounds to nothing,
            // which is right: at that zoom the whole span is a smudge and there is no fade to see.
            updateAbsolutePositions(elements, typeName, itemX, endX, targetY, boxWidth, isLeft, stageCenterY, ls, !!item.Centered, yearPx(item, absoluteStart, itemX, ls, ranges));
        }

        if (isMini) {
            for (const [id, el] of miniNodeCache.entries()) {
                if (!activeItemIds.has(id)) setMiniNodeVisibility(el, false);
            }
            miniLayer.batchDraw();
        } else {
            for (const [id, elements] of nodeCache.entries()) {
                if (!activeItemIds.has(id)) setNodeVisibility(elements, false);
            }
            for (const [id, bm] of bookmarkNodeCache.entries()) {
                if (!activeItemIds.has(id)) bm.group.visible(false);
            }
            itemLayer.batchDraw();
        }

        store.setVisibleItems(activeItemIds.size);
    };

    // Null until the timeline has loaded — and for good if it never does: the canvas is still mounted
    // under the notice that says so, and a resize used to throw here on every frame.
    const renderWithDimming = (ls: LayoutSettings | null) => {
        if (!ls) return;
        const visible: TimelineItem[] = d.items() ?? store.items ?? [];
        // Read directly from store (not props) to avoid Vue update-flush race where
        // the watcher fires before the parent re-renders and propagates the new prop value.
        const dimmed: TimelineItem[] = store.dimmableItems;
        if (dimmed.length > 0) {
            renderItems([...visible, ...dimmed], ls, new Set(dimmed.map(i => i.Id)));
        } else {
            renderItems(visible, ls);
        }
        renderReference(ls);
        renderLifeline(ls);
    };

    /**
     * BL-15: one character's life as a wave along the centre axis — birth to death, in their own
     * color. Wavy rather than a bar so it stays legible where it passes under an age band, and
     * unmistakable for the axis it rides on. An end with no date runs off that edge of the window
     * dashed: an unrecorded death is not a short life.
     */
    function renderLifeline(ls: LayoutSettings) {
        const c = store.characterFocus;
        // Only an appearances window ever has a character in focus, so nowhere else pays for this layer.
        // Mounted for as long as there is one, on screen or not: a layer that came and went as the wave
        // scrolled off the edge would rebuild the whole stack mid-pan.
        d.syncLayers();
        // Every other window pans past this on every frame: no layer work at all unless there is,
        // or was, a lifeline to draw.
        if (!c && !lifelineLayer.hasChildren()) return;
        lifelineLayer.destroyChildren();
        const birth = c ? characterAbsolute('Birth', c) : null;
        const death = c ? characterAbsolute('Death', c) : null;
        if (!c || d.miniMode() || (birth === null && death === null)) { lifelineLayer.batchDraw(); return; }

        const ranges = d.activeRanges();
        const toX = (t: number) => getXFromTime(t, viewport.centerTime, viewport.lodStepFraction, viewport.width, viewport.tickDistance, ranges);
        const from = birth !== null ? toX(birth) : -WAVE_AMP;
        const to   = death !== null ? toX(death) : viewport.width + WAVE_AMP;
        const lo = Math.max(from, -WAVE_AMP);
        const hi = Math.min(to, viewport.width + WAVE_AMP);
        if (hi <= lo) { lifelineLayer.batchDraw(); return; }   // wholly off screen

        // Phase runs from whichever end of the life is dated, not from the window, so the wave travels
        // with the character while panning instead of crawling along underneath them.
        const cy = viewport.height / 2;
        const anchor = birth !== null ? from : to;
        const yAt = (x: number) => cy + WAVE_AMP * Math.sin((x - anchor) * 2 * Math.PI / WAVE_LEN);
        const pts: number[] = [];
        for (let x = lo; x < hi; x += WAVE_STEP) pts.push(x, yAt(x));
        pts.push(hi, yAt(hi));

        lifelineLayer.add(new Konva.Line({
            points: pts,
            stroke: c.Color || ls.TimelineAxisColor || '#ffffff',
            strokeWidth: 3,
            lineCap: 'round',
            dash: birth === null || death === null ? [10, 6] : [],
            listening: false,
        }));
        lifelineLayer.batchDraw();
    }

    function clearReferenceNodes() {
        refNodeCache.clear();
        refLanes.clear();
        refStems.destroyChildren();
        refBoxes.destroyChildren();
        refStripes.destroyChildren();
    }

    /**
     * BL-66 — diagonal slits across the stretch where a reference age sits behind a real one.
     * Only that stretch: solid everywhere the ghost does not reach, so the slits themselves show
     * where it starts and ends.
     *
     * ponytail: the slits paint the ghost's color over the real age rather than cutting a hole in
     * it, so the ghost's own label stays hidden. Clip the age node itself if the label ever needs
     * to read through.
     */
    function renderAgeStripes(
        ghostAges: { start: number; end: number; color: string }[],
        ls: LayoutSettings,
        ranges: HiddenRange[],
    ) {
        refStripes.destroyChildren();
        if (!ghostAges.length) { refStripeLayer.batchDraw(); return; }

        const realItems: TimelineItem[] = d.items() ?? store.items ?? [];
        const height = ls.TimelineAgeHeight;
        const top = viewport.height / 2 - height / 2;
        const activeStep = viewport.lodStepFraction;
        const toX = (t: number) => getXFromTime(t, viewport.centerTime, activeStep, viewport.width, viewport.tickDistance, ranges);

        for (const real of realItems) {
            if (getTypeName(real) !== 'Age') continue;
            const realStart = getAbsoluteStart(real);
            const realEnd = getAbsoluteEnd(real);

            for (const ghost of ghostAges) {
                const from = Math.max(realStart, ghost.start);
                const to = Math.min(realEnd, ghost.end);
                if (to <= from) continue;   // nothing of this ghost hides behind this age

                const x1 = toX(from);
                const x2 = toX(to);
                const left = Math.min(x1, x2);
                const width = Math.abs(x2 - x1);
                if (width <= 0 || left > viewport.width || left + width < 0) continue;

                const slits = new Konva.Group({
                    x: left, y: top,
                    clipX: 0, clipY: 0, clipWidth: width, clipHeight: height,
                });
                // 45°, so each line is shifted by the band height to cover the full width. An age can
                // be far wider than the window, so only the lines that land on screen get built —
                // snapped to the same grid, or they would crawl along the box as it pans.
                const lo = Math.max(-height, -left - height);
                const hi = Math.min(width + height, viewport.width - left);
                const first = -height + Math.ceil((lo + height) / STRIPE_SPACING) * STRIPE_SPACING;
                for (let sx = first; sx < hi; sx += STRIPE_SPACING) {
                    slits.add(new Konva.Line({
                        points: [sx, 0, sx + height, height],
                        stroke: ghost.color, strokeWidth: STRIPE_SPACING / 2, listening: false,
                    }));
                }
                refStripes.add(slits);
            }
        }
        refStripeLayer.batchDraw();
    }

    // Same placement math as renderItems, minus everything the ghost doesn't need: no dimming,
    // no bookmarks, no picture loading, no visible-count. Node ids are `ref:<id>` so clicks can tell them apart.
    function renderReference(ls: LayoutSettings) {
        const ref = store.reference;
        if (!ref) {
            if (refNodeCache.size) clearReferenceNodes();
            refRenderedFor = null;
        }
        if (!ref || d.miniMode()) { d.syncLayers(); return; }
        if (refRenderedFor !== ref) { clearReferenceNodes(); refRenderedFor = ref; }
        d.syncLayers();   // both of these exist only while a reference timeline is loaded
        const ghostAges: { start: number; end: number; color: string }[] = [];

        const screenBuffer = 400;
        const stageCenterY = viewport.height / 2;
        const activeStep = viewport.lodStepFraction;
        const ranges = d.activeRanges();
        const { min: bMin, max: bMax } = timelineBounds(store.items);
        // ponytail: the active LOD index against the reference items' own masks — a reference with a
        // different LOD profile shows whatever its mask says at this index. Map profiles if it ever matters.
        const lodBit = 1 << store.currentLodIndex;
        const shown = new Set<string>();

        for (const item of ref.items) {
            const typeId = getTypeId(item);
            if (typeId === 6 || typeId === 8 || typeId === 9) continue;
            if (!(getLodMask(item) & lodBit)) continue;
            const id = 'ref:' + getId(item);
            const absoluteStart = getAbsoluteStart(item) + ref.shift;
            const absoluteEnd = getAbsoluteEnd(item) + ref.shift;
            if (ranges.some(r => absoluteStart >= r.StartYear && absoluteEnd <= r.EndYear)) { refLanes.delete(id); continue; }
            if (absoluteEnd < bMin || absoluteStart > bMax) { refLanes.delete(id); continue; }

            const typeName = getTypeName(item);
            const isAgeOrPeriod = typeName === 'Age' || typeName === 'Period';
            const itemX = getXFromTime(absoluteStart, viewport.centerTime, activeStep, viewport.width, viewport.tickDistance, ranges);
            let endX = itemX;
            if (isAgeOrPeriod) {
                const absEnd = absoluteEnd > absoluteStart ? absoluteEnd : absoluteStart + activeStep;
                endX = getXFromTime(absEnd, viewport.centerTime, activeStep, viewport.width, viewport.tickDistance, ranges);
            }
            if (Math.max(itemX, endX) < -screenBuffer || Math.min(itemX, endX) > viewport.width + screenBuffer) { refLanes.delete(id); continue; }
            shown.add(id);

            let elements = refNodeCache.get(id);
            if (!elements) {
                elements = buildNode(id, typeName, getTitle(item), getColor(item), refStems, refBoxes, ls, false, store.lowResourceMode, !!item.UseHighlightColor, 1, !!item.OpenStart, !!item.OpenEnd, !!item.OpenFade);
                refNodeCache.set(id, elements);
                const tip = `${getTitle(item)} — ${ref.project.Title || 'Untitled'} (reference · Alt+click to view)`;
                elements.box.on('mouseenter', () => { const pos = d.stage()?.getPointerPosition(); if (pos) d.tooltip.show(tip, pos.x, pos.y); });
                elements.box.on('mouseleave', d.tooltip.hide);
            }
            setNodeVisibility(elements, true);

            const boxWidth = isAgeOrPeriod ? Math.max(1, endX - itemX)
                : isPortraitType(typeName) ? (ls.TimelineBoxTypesBoxWidth || ls.TimelineEventBoxHeight)
                : ls.TimelineEventBoxWidth;
            let targetY = stageCenterY - ls.TimelineAgeHeight / 2;
            if (typeName === 'Age') {
                // BL-66: ages have no lane to move to, so note where this one runs and let the stripes
                // show it through whatever real age ends up on top.
                ghostAges.push({ start: absoluteStart, end: absoluteEnd, color: getColor(item) });
            } else {
                const isAboveLine = item.Placement ? item.Placement === 1 : getItemIndex(item) % 2 !== 0;
                targetY = stageCenterY + getAssignedLane(
                    id, itemX, boxWidth, isAboveLine, isAgeOrPeriod,
                    absoluteStart, absoluteEnd, viewport.centerTime, activeStep,
                    viewport.height - ls.TimelineEdgeMarginWidth * 2 + (isAboveLine ? 20 : 0), viewport.width, refLanes, ls, ranges,
                    lockedLanes,  // BL-66: pack around the real items, never under them
                    isPortraitType(typeName) ? laneSpanFor(boxWidth, ls) : 1,
                    isPortraitType(typeName) ? boxWidth : undefined, viewport.tickDistance
                );
            }
            updateAbsolutePositions(elements, typeName, itemX, endX, targetY, boxWidth, isLeftOfNow(itemX, viewport.width), stageCenterY, ls, !!item.Centered, yearPx(item, absoluteStart, itemX, ls, ranges));
        }

        for (const [id, elements] of refNodeCache) if (!shown.has(id)) setNodeVisibility(elements, false);
        referenceLayer.batchDraw();
        renderAgeStripes(ghostAges, ls, ranges);
    }

    // Pulse-highlight a specific item node (triggered from the data panel focus button)
    watch(() => store.pulseItemId, (id) => {
        if (!id) return;

        // Mini mode: pulse the pin dot or bar rect
        const miniEl = miniNodeCache.get(id);
        if (miniEl) { pulse((miniEl.kind === 'pin' ? miniEl.dot : miniEl.rect) as Konva.Shape, 12); return; }

        const els = nodeCache.get(id);
        const target = els?.box ?? els?.stem;
        if (target) pulse(target, 32);
    });

    /** A glow that swells and fades on one node. */
    function pulse(node: Konva.Node, blur: number) {
        const glowIn = new Konva.Tween({
            node,
            duration: 0.3,
            shadowBlur: blur,
            shadowColor: canvasColor('--app-accent-hover', '#818cf8'),
            shadowOpacity: 0.95,
            shadowOffsetX: 0,
            shadowOffsetY: 0,
            easing: Konva.Easings.EaseOut,
            onFinish() {
                new Konva.Tween({
                    node,
                    duration: 0.9,
                    shadowBlur: 0,
                    shadowOpacity: 0,
                    easing: Konva.Easings.EaseOut,
                    onFinish() { glowIn.destroy(); },
                }).play();
            },
        });
        glowIn.play();
    }

    function loadPictureImage(itemId: string) {
        if (pictureLoadingSet.has(itemId)) return;
        const cached = pictureImageCache.get(itemId);
        if (cached) {
            const els = nodeCache.get(itemId);
            if (els?.box) {
                els.box.image(cached);
                itemLayer.batchDraw();
            }
            return;
        }
        pictureLoadingSet.add(itemId);
        // typeId 4 = Picture — ensures the backend includes the Pictures relation
        BackendAPI.GetItemForEdit(d.timelineId(), itemId, 4).then(result => {
            pictureLoadingSet.delete(itemId);
            const filePath = result?.Pictures?.[0]?.ThumbPath;
            if (!filePath) return;
            const url = mediaUrl(filePath);
            // Use Konva's own image loader so WebView2 URL resolution is handled correctly
            Konva.Image.fromURL(url, (konvaImg) => {
                const htmlImg = (konvaImg as Konva.Image).image() as HTMLImageElement;
                (konvaImg as Konva.Image).destroy();
                pictureImageCache.set(itemId, htmlImg);
                const els = nodeCache.get(itemId);
                if (els?.box) {
                    els.box.image(htmlImg);
                    itemLayer.batchDraw();
                }
            });
        });
    }

    /** Teardown: the caches hold nodes of a stage that is gone. */
    function dispose() {
        nodeCache.clear();
        bookmarkNodeCache.clear();
        pictureImageCache.clear();
        pictureLoadingSet.clear();
        renderedItem.clear();
    }

    return {
        layers: { item: itemLayer, mini: miniLayer, reference: referenceLayer, refStripe: refStripeLayer, lifeline: lifelineLayer },
        renderWithDimming, clearLanes, evictNode, resetNodes, resetMini, dispose,
    };
}
