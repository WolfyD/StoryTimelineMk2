<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { mediaUrl } from '@/utils/mediaUrl';
import { useTimelineStore } from '@/stores/timelineStore';
import Konva from 'konva';
import { SIDELESS_TYPE_IDS, type LayoutSettings, type HiddenRange, type TimelineItem, type TimelineProject } from '@/types/models';
import type { Stage } from 'konva/lib/Stage';
import { BackendAPI } from '@/bridge/api';
import { canvasColor } from '@/utils/canvasTheme';
import { characterAbsolute } from '@/utils/characterItems';
import TimelineContextMenu, { type ContextMenuState } from './TimelineContextMenu.vue';
import { useTimelineItemActions } from '@/composables/useTimelineItemActions';
import { useTimelineNavigation, easeOutCubic } from '@/composables/useTimelineNavigation';
import { useTimelineGrid } from '@/composables/useTimelineGrid';

import {
    timelineBounds, clampToBounds, getXFromTime, getTimeFromX, tickDistanceOf, snapToTick, cursorLabel,
    isLeftOfNow, getAssignedLane, laneSpanFor, type LaneLock
} from '@/utils/timelineLayout';
import {
    buildNode, updateAbsolutePositions, setNodeVisibility, isPortraitType, KIN_SCALE,
    buildMiniNode, setMiniNodePosition, setMiniNodeVisibility,
    type MiniNodeElements,
} from '@/utils/timelineNodes';

const stemsMaster = new Konva.Group();
const boxesMaster = new Konva.Group();

const store = useTimelineStore();
const containerRef = ref<HTMLElement | null>(null);

let stage: Stage | null = null;
let _canvasResizeObserver: ResizeObserver | null = null;
let _fpsRafId: number | null = null;
let _keydownHandler: ((e: KeyboardEvent) => void) | null = null;
let _keyupHandler:   ((e: KeyboardEvent) => void) | null = null;

const gridLayer = new Konva.Layer();
const uiLayer = new Konva.Layer();
uiLayer.listening(false);
const itemLayer = new Konva.Layer();
const miniLayer = new Konva.Layer();
const miniNodeCache = new Map<string, MiniNodeElements>();
// Persistent lane assignments for mini mode — keyed by item ID, cleared on mode/layout change.
// Using absolute time for conflict detection keeps assignments stable across panning.
const miniPinLanes = new Map<string, { absKey: number; idx: number }>();
const miniBarLanes = new Map<string, { rowIdx: number; absStart: number; absEnd: number; typeName: string }>();
const boundaryOverlayLayer = new Konva.Layer();
// BL-66 underlay: another timeline's items, ghosted under the active ones, on the active time→x mapping.
// Own groups / caches / lanes so the active layout never moves for it. Not on the minimap, ignores filters.
const referenceLayer = new Konva.Layer({ opacity: 0.4 });
const refStems = new Konva.Group();
const refBoxes = new Konva.Group();
// BL-66: ages sit in the centre band and cannot take a lane, so a real one simply covers the
// ghost behind it. This layer goes over the items and paints diagonal slits across the stretch
// where a ghost age is hidden. Same 0.4 as the underlay, so the ghost reads the same either way.
// BL-15: the character lifeline, drawn only in an appearances window. Under the items on
// purpose — an age the character is tied to keeps its place and thins out instead (see renderItems).
const lifelineLayer = new Konva.Layer({ listening: false });
// ponytail: a fixed wave — tall enough to read under an age bar, short enough not to reach the
// lanes. Settings for these three only if someone asks for them.
const WAVE_AMP = 7, WAVE_LEN = 44, WAVE_STEP = 4;
const refStripeLayer = new Konva.Layer({ opacity: 0.4, listening: false });
const refStripes = new Konva.Group();
refStripeLayer.add(refStripes);
const STRIPE_SPACING = 16;   // half color, half gap — strokeWidth is half the spacing
referenceLayer.add(refStems, refBoxes);
const refNodeCache = new Map<string, any>();
const refLanes = new Map<string, LaneLock>();
let refRenderedFor: object | null = null;   // store.reference object last drawn — a new one means rebuild
const tooltip = ref({ visible: false, text: '', x: 0, y: 0 });
const cursor = ref({ visible: false, x: 0, lineY0: 0, lineY1: 0, labelRight: true, labelY: 0, labelText: '', fracText: '' });

let _fpsFrameCount = 0;
let _fpsWindowStart = 0;

const props = defineProps<{
    timelineItems: TimelineItem[] | null,
	layoutSettings: LayoutSettings | null,
    timelineInfo: TimelineProject,
    miniMode?: boolean,
}>();

const emit = defineEmits<{
    itemClick: [itemId: string]
    editCharacter: [itemId: string]
    characterTimeline: [itemId: string]
    familyTree: [itemId: string]
    viewItem: [itemId: string]
    viewReferenceItem: [itemId: string]
    addItem: [typeId: number, absoluteTime: number, lodIndex: number]
    miniHover: [payload: { item: TimelineItem; x: number; y: number } | null]
}>();

// --- VIEWPORT & CACHE STATE ---
const viewport = reactive({
    width: 0,
    height: 0,
    centerTime: store.centerAbsoluteTime || props.timelineInfo?.StartYear || 0,
    lodStepFraction: 1, // Controls the physical math independent of the store
    // BL-80: pixels per tick, tweened alongside the step. Both are divisors of the same position
    // maths, so a rung whose distance changed has to arrive over the same animation — set straight
    // to the target and the whole view jumps out by the ratio before the step eases it back.
    tickDistance: 100
});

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

const { renderGrid, renderUi, pan: panGrid, getActiveRanges, boundaryStartPx, boundaryEndPx } = useTimelineGrid({
    viewport,
    layers: { grid: gridLayer, boundary: boundaryOverlayLayer, ui: uiLayer },
    layoutSettings: () => props.layoutSettings,
    miniMode: () => !!props.miniMode,
    rangesChanged: () => { clearLanes(); renderWithDimming(props.layoutSettings); },
});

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

// --- PROPERTY ACCESSORS ---
// The bridge sends PascalCase only; these keep the defaults for a field a row left empty.
const getId = (item: TimelineItem) => item.Id ?? '';
const getAbsoluteStart = (item: TimelineItem) => item.AbsoluteStart ?? item.Year;
const getAbsoluteEnd = (item: TimelineItem) => item.AbsoluteEnd ?? getAbsoluteStart(item);
const getLodMask = (item: TimelineItem) => item.LodVisibilityMask ?? 255;
const getItemIndex = (item: TimelineItem) => item.ItemIndex ?? 0;
const getTitle = (item: TimelineItem) => item.Title ?? 'Untitled';
const getColor = (item: TimelineItem) => item.Color ?? '#ffffff';
const getTypeId = (item: TimelineItem) => item.TypeId ?? 1;

const getTypeName = (item: TimelineItem) => {
    const tId = getTypeId(item);
    if (store.ItemTypes && store.ItemTypes.length > 0) return store.ItemTypes[tId - 1] || "Event";
    if (tId === 2) return "Period";
    if (tId === 4) return "Picture";
    if (SIDELESS_TYPE_IDS.includes(tId)) return "Age";
    return "Event";
};


const contextMenu = reactive({
    isOpen: false,
    x: 0,
    y: 0,
    type: 'addItems' as ContextMenuState['type'],
    itemId: null as string | null,
    itemTitle: '',
    absoluteTime: 0,
    displayYear: 0,
    displayFraction: 0,
    boundaryLabel: '',
    itemTypeId: 1,
    itemAbsoluteStart: 0,
    itemAbsoluteEnd: 0,
});

// --- MEASUREMENT OVERLAY ---
const measureFromX = computed(() => {
    if (store.distanceFrom === null || !props.layoutSettings) return null;
    return getXFromTime(store.distanceFrom, viewport.centerTime, viewport.lodStepFraction, viewport.width, viewport.tickDistance, store.hiddenRanges);
});
const measureToX = computed(() => {
    if (store.distanceTo === null || !props.layoutSettings) return null;
    return getXFromTime(store.distanceTo, viewport.centerTime, viewport.lodStepFraction, viewport.width, viewport.tickDistance, store.hiddenRanges);
});
const measureColor = computed(() => props.layoutSettings?.MeasureLineColor || '#0077aa');
const showMeasureOverlay = computed(() =>
    store.showMeasureInTimeline && (measureFromX.value !== null || measureToX.value !== null)
);

function setDistancePoint(which: 'from' | 'to' | 'both') {
    const onItem = contextMenu.type === 'item';
    if (which !== 'to')   store.setDistanceFrom(onItem ? contextMenu.itemAbsoluteStart : contextMenu.absoluteTime);
    if (which !== 'from') store.setDistanceTo(onItem ? contextMenu.itemAbsoluteEnd : contextMenu.absoluteTime);
    store.setNotesDistanceTab('distance');
    closeContextMenu();
}

// Helper to close the menu when interacting elsewhere
const closeContextMenu = () => {
    contextMenu.isOpen = false;
};

// --- BOUNDARY HELPERS ---
const getBoundaries = () => timelineBounds(store.items);
// Every write to viewport.centerTime comes through here (the jump animation only interpolates
// between two values that did), so this is also where the view is kept inside MAX_YEAR.
const clampToBoundaries = (time: number) => clampToBounds(time, store.items);

const { hasTimelineStart, hasTimelineEnd, addBookmark, addBoundary, removeItem } =
    useTimelineItemActions(() => props.timelineInfo.Id);

/** Runs a menu action; once the store holds its change, redraws — re-packing the lanes if asked. */
async function fromMenu(action: Promise<boolean>, relayout: boolean, after?: () => void) {
    closeContextMenu();
    if (!await action) return;
    after?.();
    if (!props.layoutSettings) return;
    if (relayout) clearLanes();
    renderGrid(props.layoutSettings);
    renderWithDimming(props.layoutSettings);
}

// The view may sit past where a removed flag was; an undoable delete drops the item's nodes too.
const removeFlag = (id: string) =>
    fromMenu(removeItem(id, false), true, () => { viewport.centerTime = clampToBoundaries(viewport.centerTime); });
const deleteItem = (id: string) => fromMenu(removeItem(id, true), true, () => evictNode(id));

// --- LAYER STACK ---
// Konva gives every layer a scene canvas and a hit canvas sized to the whole stage, and
// `visible(false)` frees neither -- eight layers cost eight stages' worth of pixels whether or not a
// window uses them. Four are conditional (the reference underlay and its age slits, the character
// lifeline, the mini rail), so a plain timeline window now carries four instead of eight, and Konva
// stops warning about the count into the bargain.
//
// Stacking is DOM order: `Stage.add` appends the canvas and `layer.zIndex()` only renumbers children
// without touching the DOM, so mounting one layer means re-adding the whole stack in order. That is
// also what brings a parked canvas back -- `Stage.add` sizes the layer and redraws its children,
// which `remove()` left alone.
const LAYER_STACK = () => [
    uiLayer,
    referenceLayer,      // BL-66 underlay — below the grid and the active items
    lifelineLayer,       // BL-15 lifeline — under the items it runs beneath
    ...(store.layoutSettings?.TimelineTickMarkerTextAlwaysOnTop ? [itemLayer, gridLayer] : [gridLayer, itemLayer]),
    refStripeLayer,      // BL-66 age slits — above the items in either grid order
    boundaryOverlayLayer,
    miniLayer,           // mini mode overlay, above everything
];

/** The one place that knows when a conditional layer is needed, so callers only have to say "recheck". */
function layerWanted(layer: Konva.Layer): boolean {
    if (layer === referenceLayer || layer === refStripeLayer) return !!store.reference && !props.miniMode;
    if (layer === lifelineLayer) return !!store.characterFocus && !props.miniMode;
    if (layer === miniLayer) return !!props.miniMode;
    if (layer === itemLayer) return !props.miniMode;
    return true;
}

/**
 * A layer that never answers a hit test carries a second full-size buffer nothing ever reads
 * (`Layer.getIntersection` bails on `isListening()` before it looks). Konva re-inflates it on every
 * stage resize, so this is idempotent and runs again after one.
 */
function dropDeadHitCanvases() {
    for (const layer of LAYER_STACK()) {
        if (layer.getStage() && !layer.listening() && layer.getHitCanvas().getWidth()) layer.getHitCanvas().setSize(0, 0);
    }
}

/**
 * Mount exactly the layers this window wants, in order, and hand the rest of their pixels back.
 * Called from the render path, so it returns on the spot unless the set has actually changed.
 */
function syncLayers(force = false) {
    const st = stage;
    if (!st) return;
    const stack = LAYER_STACK();
    if (!force && stack.every(l => !!l.getStage() === layerWanted(l))) return;
    for (const layer of stack) {
        if (layer.getStage()) layer.remove();   // detach first: the re-add is what puts the canvas in the right DOM slot
        if (!layerWanted(layer)) { layer.setSize({ width: 0, height: 0 }); continue; }   // sizes both canvases to nothing
        // Retina doubles every canvas in both directions. `Konva.pixelRatio` covers canvases made from
        // here on; the layers were built before it, and one mounted later never saw it either.
        if (store.lowResourceMode) layer.getCanvas().setPixelRatio(1);
        st.add(layer);   // sizes both canvases, redraws the children, appends the canvas on top
    }
    dropDeadHitCanvases();
}

// --- LAYOUT SETTINGS WATCHER ---
// Re-render the full canvas whenever layout settings change (e.g. after saving settings)
watch(() => props.layoutSettings, (newLs) => {
    if (!stage || !newLs) return;
    nodeCache.clear();
    pictureLoadingSet.clear();
    for (const bm of bookmarkNodeCache.values()) bm.group.destroy();
    bookmarkNodeCache.clear();
    for (const el of miniNodeCache.values()) {
        if (el.kind === 'pin') el.group.destroy(); else el.rect.destroy();
    }
    miniNodeCache.clear();
    miniPinLanes.clear();
    miniBarLanes.clear();
    clearLanes();
    stemsMaster.destroyChildren();
    boxesMaster.destroyChildren();
    clearReferenceNodes();
    syncLayers(true);   // TimelineTickMarkerTextAlwaysOnTop swaps two of the slots
    renderGrid(newLs);
    renderUi(newLs);
    renderWithDimming(newLs);
});

// --- REFERENCE UNDERLAY WATCHER (BL-66) ---
watch([() => store.reference, () => store.reference?.shift], () => {
    if (stage && props.layoutSettings) renderWithDimming(props.layoutSettings);
});

// --- MINI MODE WATCHER ---
watch(() => props.miniMode, (isMini) => {
    if (!stage || !props.layoutSettings) return;
    // Destroy mini node shapes on exit (they'll be rebuilt on re-enter)
    for (const el of miniNodeCache.values()) {
        if (el.kind === 'pin') el.group.destroy(); else el.rect.destroy();
    }
    miniNodeCache.clear();
    miniPinLanes.clear();
    miniBarLanes.clear();
    syncLayers();   // the rail and the item layer trade places rather than hiding
    clearLanes();
    renderWithDimming(props.layoutSettings);
});

// Clamp viewport when items first load (boundary markers may already exist)
watch(() => store.items, (items) => {
    if (!items.length || !props.layoutSettings) return;
    const clamped = clampToBoundaries(viewport.centerTime);
    if (clamped !== viewport.centerTime) {
        viewport.centerTime = clamped;
        store.setNowYear(Math.floor(clamped));
        renderGrid(props.layoutSettings);
        renderWithDimming(props.layoutSettings);
    }
}, { deep: false });

// Re-render when the visible item set changes (lane positions may change).
// Spread so element replacements fire too: with no filters active the store hands back the
// same array instance, and upsertItem swaps items in place inside it.
watch(() => [...(props.timelineItems ?? [])], () => {
    if (!stage || !props.layoutSettings) return;
    clearLanes();
    renderWithDimming(props.layoutSettings);
}, { deep: false });

// Re-render when only dimming/display-mode changes (items stay in the same lanes)
watch([() => store.filterDisplayMode, () => store.dimmableItems], () => {
    if (!stage || !props.layoutSettings) return;
    renderWithDimming(props.layoutSettings);
}, { deep: false });

// BL-41: the offset numbering is drawn by renderGrid and read by nothing else, so a change to it
// costs one grid draw and no lane or node work.
watch([() => store.yearOffsetOn, () => store.yearOffset], () => {
    if (stage && props.layoutSettings) renderGrid(props.layoutSettings);
});

// Re-render when hidden ranges change (added/deleted from settings)
watch(() => store.hiddenRanges, () => {
    if (!stage || !props.layoutSettings) return;
    clearLanes();
    renderGrid(props.layoutSettings);
    renderWithDimming(props.layoutSettings);
}, { deep: true });

// The settled distance, for a global setting edited in the settings modal or a profile reloaded
// with different overrides. Deliberately not watching store.tickDistance, which also changes on a
// LOD change — that one is the animation's job.
watch(() => [props.layoutSettings?.TimelineTickDistance, store.lodProfile], () => {
    viewport.tickDistance = store.tickDistance;
});

// --- LOD ANIMATION WATCHER ---
// Both handles are cancelled in onBeforeUnmount: each callback renders into the stage, and a
// frame that lands after `stage.destroy()` draws into nodes that are gone.
let lodAnim: number | null = null;
let lodSettleTimer: ReturnType<typeof setTimeout> | null = null;
watch(() => store.currentLodIndex, (newIdx, oldIdx) => {
    clearLanes(); // Clear collision cache so shapes can re-evaluate on zoom

    const oldStep = store.lodProfile?.[oldIdx]?.stepFraction || 1;
    const targetStep = store.lodProfile?.[newIdx]?.stepFraction || 1;
    const base = props.layoutSettings?.TimelineTickDistance || 100;
    const oldDist = tickDistanceOf(store.lodProfile, oldIdx, base);
    const targetDist = tickDistanceOf(store.lodProfile, newIdx, base);

    if (props.layoutSettings?.TimelineAnimateLodChange && !store.lowResourceMode) {
        const duration = props.layoutSettings.TimelineLodChangeAnimationLength || 300;
        const startTime = performance.now();

        function step(currentTime: number) {
            const elapsed = currentTime - startTime;
            const progress = Math.min(elapsed / duration, 1);
            const ease = easeOutCubic(progress);

            // Dynamically stretch the math over time
            viewport.lodStepFraction = oldStep + (targetStep - oldStep) * ease;
            viewport.tickDistance = oldDist + (targetDist - oldDist) * ease;

            // FIX: Clear the lane cache EVERY frame so they dynamically dodge
            // each other and re-pack as they compress or expand!
            clearLanes();

            renderGrid(props.layoutSettings);
            renderWithDimming(props.layoutSettings);

            if (progress < 1) {
                lodAnim = requestAnimationFrame(step);
            }
        }

        if (lodAnim) cancelAnimationFrame(lodAnim);
        lodAnim = requestAnimationFrame(step);
    } else {
        viewport.lodStepFraction = targetStep;
        viewport.tickDistance = targetDist;
        renderGrid(props.layoutSettings);
        if (lodSettleTimer) clearTimeout(lodSettleTimer);
        lodSettleTimer = setTimeout(()=>{
			lodSettleTimer = null;
			renderWithDimming(props.layoutSettings);
		}, 100)
    }
});

// --- RENDER LOOPS ---

const renderItems = (items: any[], ls: LayoutSettings, dimmableIds?: Set<string>) => {
    itemLayer.x(0);
    const screenBuffer = 400;
    const activeItemIds = new Set();
    const isMini = props.miniMode ?? false;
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
    const ranges = getActiveRanges();
    // Two linear scans of a reactive array for a pair of numbers that cannot change inside one
    // render. This used to run once per item, so a thousand-item timeline paid two million proxy
    // reads a frame for the same two numbers.
    const bounds = getBoundaries();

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
                    const container = stage?.container();
                    if (!container) return;
                    const rect = container.getBoundingClientRect();
                    const pos = stage?.getPointerPosition() ?? { x: 0, y: 0 };
                    emit('miniHover', { item, x: rect.left + pos.x, y: rect.top + pos.y });
                });
                hitTarget.on('mouseleave', () => { document.body.style.cursor = 'default'; emit('miniHover', null); });
                hitTarget.on('click', (e) => { if (e.evt.shiftKey) emit('itemClick', itemIdStr); else emit('viewItem', itemIdStr); });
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
                    const pos = stage?.getPointerPosition();
                    if (pos) showTooltip(itemTitle, pos.x, pos.y);
                });
                elements.box.on('mouseleave', hideTooltip);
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
    const visible: TimelineItem[] = props.timelineItems ?? store.items ?? [];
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
    syncLayers();
    // Every other window pans past this on every frame: no layer work at all unless there is,
    // or was, a lifeline to draw.
    if (!c && !lifelineLayer.hasChildren()) return;
    lifelineLayer.destroyChildren();
    const birth = c ? characterAbsolute('Birth', c) : null;
    const death = c ? characterAbsolute('Death', c) : null;
    if (!c || props.miniMode || (birth === null && death === null)) { lifelineLayer.batchDraw(); return; }

    const ranges = getActiveRanges();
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

    const realItems: TimelineItem[] = props.timelineItems ?? store.items ?? [];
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
    if (!ref || props.miniMode) { syncLayers(); return; }
    if (refRenderedFor !== ref) { clearReferenceNodes(); refRenderedFor = ref; }
    syncLayers();   // both of these exist only while a reference timeline is loaded
    const ghostAges: { start: number; end: number; color: string }[] = [];

    const screenBuffer = 400;
    const stageCenterY = viewport.height / 2;
    const activeStep = viewport.lodStepFraction;
    const ranges = getActiveRanges();
    const { min: bMin, max: bMax } = getBoundaries();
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
            elements.box.on('mouseenter', () => { const pos = stage?.getPointerPosition(); if (pos) showTooltip(tip, pos.x, pos.y); });
            elements.box.on('mouseleave', hideTooltip);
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

// --- CURSOR MARKER ---

let lastMouseX: number | null = null;
let lastMouseY: number | null = null;
let mouseOnCanvas = false;
let shiftHeld = false;

// Refresh when the view pans or LOD animates, even without mouse movement
watch(() => [viewport.centerTime, viewport.lodStepFraction], () => {
    if (mouseOnCanvas && lastMouseX !== null && lastMouseY !== null) updateCursor(lastMouseX, lastMouseY);
});

// Re-render when items are added externally (e.g. undo delete)
watch(() => store.items.length, (newLen, oldLen) => {
    if (newLen > oldLen && props.layoutSettings) {
        renderWithDimming(props.layoutSettings);
    }
});

// Note dots are drawn by renderGrid — redraw when notes are added/deleted
watch(() => store.notes.length, () => {
    if (stage && props.layoutSettings) renderGrid(props.layoutSettings);
});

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

function updateCursor(mouseX: number, mouseY: number) {
    if (store.lowResourceMode) return;   // the marker re-renders an overlay on every mousemove
    if (!store.layoutSettings || !store.lodProfile) return;

    const step = viewport.lodStepFraction;
    const ranges = getActiveRanges();
    const currentLod = store.lodProfile[store.currentLodIndex];
    const formatKey = currentLod?.formatKey ?? 'YEARS';
    const rawTime = getTimeFromX(mouseX, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
    // BL-85: the ticks this rung actually draws, not an even slice of the year. Shift still frees it.
    const snappedTime = shiftHeld ? rawTime : snapToTick(rawTime, formatKey, store.calendarConfig, step);
    const snappedX = shiftHeld ? mouseX : getXFromTime(snappedTime, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);

    const mid = viewport.height / 2;
    const inTopHalf = mouseY < mid;
    const lineY0 = inTopHalf ? 0 : mid;
    const lineY1 = inTopHalf ? mid : viewport.height;
    const labelY = inTopHalf ? lineY0 + 8 : lineY1 - 22;

    const labelRight = snappedX + 8 + 180 <= viewport.width;

    const { labelText, fracText } = cursorLabel(snappedTime, shiftHeld, formatKey,
        store.activeFormatRegistry[formatKey] || store.activeFormatRegistry['YEARS'], store.calendarConfig);

    cursor.value = { visible: true, x: snappedX, lineY0, lineY1, labelRight, labelY, labelText, fracText };
}

function hideCursor() {
    cursor.value.visible = false;
}

function showTooltip(text: string, x: number, y: number) {
    tooltip.value = { visible: true, text, x: Math.min(x + 14, viewport.width - 160), y: Math.max(4, y - 34) };
}

function hideTooltip() {
    tooltip.value.visible = false;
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
    BackendAPI.GetItemForEdit(props.timelineInfo.Id, itemId, 4).then(result => {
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

// --- STATE MANAGEMENT ---

const nav = useTimelineNavigation({
    viewport,
    activeRanges: getActiveRanges,
    clamp: clampToBoundaries,
    alive: () => stage !== null,
    redraw: () => {
        renderGrid(props.layoutSettings);
        renderWithDimming(props.layoutSettings);
    },
    panned: (deltaX) => {
        panGrid(deltaX);
        renderWithDimming(props.layoutSettings);
        hideTooltip();
        hideCursor();
    },
});

function updateStageSize() {
    if (!stage || !containerRef.value) return;
    stage.width(containerRef.value.clientWidth);
    stage.height(containerRef.value.clientHeight);
    viewport.width = containerRef.value.clientWidth;
    viewport.height = containerRef.value.clientHeight;
    store.setViewportWidth(viewport.width);
    dropDeadHitCanvases();   // Stage._resizeDOM just gave every layer a full-size hit canvas back

    renderGrid(props.layoutSettings);
    renderUi(props.layoutSettings);
    clearLanes();
    renderWithDimming(props.layoutSettings);
}

function trackFps(now: number) {
    if (_fpsFrameCount === 0) _fpsWindowStart = now;
    _fpsFrameCount++;
    if (now - _fpsWindowStart >= 1000) {
        store.setFpsDisplay(Math.round(_fpsFrameCount * 1000 / (now - _fpsWindowStart)));
        _fpsFrameCount = 0;
    }
    _fpsRafId = requestAnimationFrame(trackFps);
}

// --- INITIALIZATION ---
onMounted(() => {
    let block_index = 1;
    let period_index = 1;
    if (props.timelineItems) {
        props.timelineItems.forEach(item => {
            const tId = getTypeId(item);
            if (tId == 2) {
                item.ItemIndex = period_index++;
            } else if (!SIDELESS_TYPE_IDS.includes(tId)) {
                item.ItemIndex = block_index++;
            }
        });
    }

    if (!containerRef.value) return;
    stage = new Konva.Stage({
        container: containerRef.value as HTMLDivElement,
        width: containerRef.value.clientWidth,
        height: containerRef.value.clientHeight
    });

    // The ruler tests read tick labels straight off the stage, and there is no other way in: Konva's
    // own list of live stages is a module export, not a property of the global it installs.
    (window as unknown as { __timelineStage?: Konva.Stage }).__timelineStage = stage;

    viewport.width = stage.width();
    viewport.height = stage.height();
    store.setViewportWidth(viewport.width);

    // Detect any container resize (filter panel toggle, splitpane drag, window resize)
    _canvasResizeObserver = new ResizeObserver(() => updateStageSize());
    _canvasResizeObserver.observe(containerRef.value);

    // Set initial LOD to prevent NaN issues
    viewport.lodStepFraction = store.lodProfile?.[store.currentLodIndex]?.stepFraction || 1;
    viewport.tickDistance = store.tickDistance;

    itemLayer.add(stemsMaster);
    itemLayer.add(boxesMaster);

    // Low resource mode, biggest win first: a Retina display doubles every canvas in both
    // directions, so each frame pushes four times the pixels. Drawing at 1:1 costs some crispness
    // and buys all of that back. This global covers every canvas Konva makes from here on — cache()
    // bitmaps, the minimap, mini mode; syncLayers sets the ratio on each layer as it mounts it.
    if (store.lowResourceMode) Konva.pixelRatio = 1;
    syncLayers();   // mounts the wanted layers bottom-to-top and sizes them to the stage

    renderWithDimming(props.layoutSettings);

    // Where it opens; TimelineContextMenu pulls it on screen once it is drawn.
    const positionMenu = (clientX: number, clientY: number) => {
        contextMenu.x = clientX;
        contextMenu.y = clientY;
    };

    // A boundary flag opens the same menu on a right-click and a left-click.
    const openBoundaryMenu = (itemId: string, evt: MouseEvent) => {
        const bItem = store.items.find(i => getId(i) === itemId);
        contextMenu.type = 'boundary';
        contextMenu.itemId = itemId;
        contextMenu.boundaryLabel = bItem && getTypeId(bItem) === 8 ? 'Timeline Start' : 'Timeline End';
        positionMenu(evt.clientX, evt.clientY);
        hideCursor();
        contextMenu.isOpen = true;
    };

    // The item an item's box, label, stem or bookmark node was drawn for; null for anything else.
    const hitItemId = (targetId: string) =>
        /^(box|label|stem|bookmark)-/.test(targetId) ? targetId.slice(targetId.indexOf('-') + 1) : null;

    const resolveTimeAtPos = (posX: number, shiftKey: boolean) => {
        if (!store.layoutSettings) return { absoluteTime: 0, year: 0, fraction: 0 };
        const step = viewport.lodStepFraction;
        const ranges = getActiveRanges();
        const formatKey = store.lodProfile?.[store.currentLodIndex]?.formatKey ?? 'YEARS';
        const rawTime = getTimeFromX(posX, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
        // BL-85: a new item lands on the tick the cursor was sitting on, not near it.
        const absoluteTime = shiftKey ? rawTime : snapToTick(rawTime, formatKey, store.calendarConfig, step);
        const cleanTime = parseFloat(absoluteTime.toFixed(8));
        return { absoluteTime, year: Math.floor(cleanTime), fraction: parseFloat((cleanTime - Math.floor(cleanTime)).toFixed(4)) };
    };

	stage.on('contextmenu', (e) => {
        e.evt.preventDefault();
        e.evt.stopPropagation();

        const pos = stage!.getPointerPosition();
        if (!pos || !store.layoutSettings) return;

        const { absoluteTime, year, fraction } = resolveTimeAtPos(pos.x, e.evt.shiftKey);
        contextMenu.absoluteTime = absoluteTime;
        contextMenu.displayYear = year;
        contextMenu.displayFraction = fraction;

        const targetId = e.target.id();
        const isRefHit = targetId.includes('-ref:');   // BL-66 underlay: right-click falls through to the add menu
        const itemId = isRefHit ? null : hitItemId(targetId);

        if (targetId.startsWith('boundary-') && !store.readOnly) {
            openBoundaryMenu(targetId.slice('boundary-'.length), e.evt);
            return;
        }
        if (itemId) {
            const clickedItem = store.items.find(i => getId(i) === itemId);
            contextMenu.type = 'item';
            contextMenu.itemId = itemId;
            contextMenu.itemTitle = clickedItem ? getTitle(clickedItem) : 'Item';
            contextMenu.itemTypeId = clickedItem ? getTypeId(clickedItem) : 1;
            contextMenu.itemAbsoluteStart = clickedItem ? (getAbsoluteStart(clickedItem) ?? 0) : 0;
            contextMenu.itemAbsoluteEnd   = clickedItem ? (getAbsoluteEnd(clickedItem)   ?? contextMenu.itemAbsoluteStart) : 0;
            positionMenu(e.evt.clientX, e.evt.clientY);
        } else {
            // Empty canvas right-click → all item types + special
            contextMenu.type = 'addItems';
            contextMenu.itemId = null;
            positionMenu(e.evt.clientX, e.evt.clientY);
        }

        hideCursor();
        contextMenu.isOpen = true;
    });

    // 2. Left-click: item → emit itemClick; boundary flag → remove menu
    stage.on('click', (e) => {
        if (e.evt.button !== 0) return; // ignore right/middle clicks
        if (nav.takeDrag()) return;
        if (contextMenu.isOpen) { closeContextMenu(); return; }

        const pos = stage!.getPointerPosition();
        if (!pos) return;

        const targetId = e.target.id();
        const itemId = hitItemId(targetId);
        if (itemId) {
            if (itemId.startsWith('ref:')) {   // BL-66 underlay: Alt+click views the reference item, a plain click is inert
                if (e.evt.altKey) emit('viewReferenceItem', itemId.slice(4));
            }
            else if (e.evt.shiftKey) emit('itemClick', itemId);   // Shift+click → straight to the edit window
            else emit('viewItem', itemId);
        } else if (targetId.startsWith('boundary-') && !store.readOnly) {
            e.evt.stopPropagation();
            openBoundaryMenu(targetId.slice('boundary-'.length), e.evt);
        }
    });

    stage.on('mousedown dragstart wheel', () => {
        if (contextMenu.isOpen) closeContextMenu();
    });

    nav.attachPointer(stage);

    _keydownHandler = (e) => { if (e.key === 'Shift') { shiftHeld = true;  if (mouseOnCanvas && lastMouseX !== null && lastMouseY !== null) updateCursor(lastMouseX, lastMouseY); } };
    _keyupHandler   = (e) => { if (e.key === 'Shift') { shiftHeld = false; if (mouseOnCanvas && lastMouseX !== null && lastMouseY !== null) updateCursor(lastMouseX, lastMouseY); } };
    window.addEventListener('keydown', _keydownHandler);
    window.addEventListener('keyup',   _keyupHandler);

    // Stage mousemove: cursor marker updates only (drag is handled by window handler above)
    stage.on('mousemove', (e) => {
        if (nav.isPanning()) return;
        if (contextMenu.isOpen) {
            hideCursor();
        } else {
            const pos = stage?.getPointerPosition();
            if (!pos) return;
            mouseOnCanvas = true;
            lastMouseX = pos.x;
            lastMouseY = pos.y;
            updateCursor(pos.x, pos.y);
        }
    });

    stage.on('mouseleave', () => {
        mouseOnCanvas = false;
        lastMouseX = null;
        if (!nav.isPanning()) hideCursor();
    });

    stage.on('mouseenter', () => {
        mouseOnCanvas = true;
    });

    renderUi(props.layoutSettings);
    renderGrid(props.layoutSettings);

    // Clamp initial viewport to boundaries. The canvas mounts AFTER items are
    // already loaded (v-else guard in TimelineApp), so the store.items watcher
    // never fires for the initial load. Clamp here instead.
    if (props.layoutSettings) {
        const initClamped = clampToBoundaries(viewport.centerTime);
        if (initClamped !== viewport.centerTime) {
            viewport.centerTime = initClamped;
            renderGrid(props.layoutSettings);
            renderWithDimming(props.layoutSettings);
        }
    }

    // The store learns where the view starts once every startup clamp is done.
    nav.syncStore(true);

    _fpsRafId = requestAnimationFrame(trackFps);
});

onBeforeUnmount(() => {
    _canvasResizeObserver?.disconnect();
    if (_fpsRafId !== null) cancelAnimationFrame(_fpsRafId);
    nav.stop();
    // A LOD change in flight when the window closes: both of these render into the stage, and
    // the stage is destroyed four lines down.
    if (lodAnim !== null) { cancelAnimationFrame(lodAnim); lodAnim = null; }
    if (lodSettleTimer !== null) { clearTimeout(lodSettleTimer); lodSettleTimer = null; }
    if (_keydownHandler) window.removeEventListener('keydown', _keydownHandler);
    if (_keyupHandler)   window.removeEventListener('keyup',   _keyupHandler);
    stage?.destroy();
    stage = null;
    nodeCache.clear();
    bookmarkNodeCache.clear();
    pictureImageCache.clear();
    pictureLoadingSet.clear();
    renderedItem.clear();
});

defineExpose({
    animateJumpToYear: nav.animateJumpToYear,
    jumpToYear: nav.jumpToYear,
    stepTick: nav.stepTick,
    applyPan: nav.applyPan,
});
</script>

<template>
    <div style="position: relative; width: 100%; height: 100%;">
        <div ref="containerRef" style="width: 100%; height: 100%;" @mousedown.middle.prevent></div>

        <!-- CSS blur overlays for out-of-bounds areas (pointer-events:none so canvas stays interactive) -->
        <div v-if="boundaryStartPx !== null && boundaryStartPx > 0"
             class="boundary-blur"
             :style="{ width: boundaryStartPx + 'px' }">
        </div>
        <div v-if="boundaryEndPx !== null"
             class="boundary-blur"
             :style="{ left: boundaryEndPx + 'px', right: '0' }">
        </div>

        <!-- Vue cursor line + label — above all Konva layers -->
        <template v-if="cursor.visible && props.layoutSettings?.TimelineShowHoverLine !== false">
            <div class="cursor-line"
                 :style="{ left: cursor.x + 'px', top: cursor.lineY0 + 'px', height: (cursor.lineY1 - cursor.lineY0) + 'px', borderLeft: `${props.layoutSettings?.TimelineHoverLineWidth ?? 1}px ${props.layoutSettings?.TimelineHoverLineStyle ?? 'solid'} ${props.layoutSettings?.TimelineHoverLineColor ?? 'rgba(255,80,80,0.8)'}` }">
            </div>
            <div class="cursor-label"
                 :style="{ left: cursor.x + 'px', top: cursor.labelY + 'px', transform: cursor.labelRight ? 'translateX(8px)' : 'translateX(calc(-100% - 8px))' }">
                {{ cursor.labelText }}<span v-if="cursor.fracText" class="cursor-frac">{{ cursor.fracText }}</span>
            </div>
        </template>

        <!-- Vue tooltip — above all Konva layers -->
        <div v-if="tooltip.visible"
             class="canvas-tooltip"
             :style="{ left: tooltip.x + 'px', top: tooltip.y + 'px' }">
            {{ tooltip.text }}
        </div>

        <!-- Measurement overlay — dotted bracket between distanceFrom and distanceTo -->
        <svg v-if="showMeasureOverlay"
             style="position:absolute;inset:0;pointer-events:none;overflow:hidden;"
             :width="viewport.width" :height="viewport.height">
            <line v-if="measureFromX !== null"
                  :x1="measureFromX" :y1="viewport.height / 2"
                  :x2="measureFromX" y2="8"
                  :stroke="measureColor" stroke-dasharray="6 4" stroke-width="2" stroke-linecap="round" />
            <line v-if="measureToX !== null"
                  :x1="measureToX" :y1="viewport.height / 2"
                  :x2="measureToX" y2="8"
                  :stroke="measureColor" stroke-dasharray="6 4" stroke-width="2" stroke-linecap="round" />
            <line v-if="measureFromX !== null && measureToX !== null"
                  :x1="measureFromX" y1="8"
                  :x2="measureToX" y2="8"
                  :stroke="measureColor" stroke-dasharray="6 4" stroke-width="2" stroke-linecap="round" />
        </svg>
    </div>

    <!-- Teleported to body so it escapes the canvas's overflow and z-index -->
    <TimelineContextMenu v-if="contextMenu.isOpen"
        :menu="contextMenu" :read-only="store.readOnly"
        :has-timeline-start="hasTimelineStart" :has-timeline-end="hasTimelineEnd"
        @close="closeContextMenu"
        @add-item="t => { emit('addItem', t, contextMenu.absoluteTime, store.currentLodIndex); closeContextMenu() }"
        @distance="setDistancePoint"
        @bookmark="fromMenu(addBookmark(contextMenu.absoluteTime), false)"
        @boundary="t => fromMenu(addBoundary(t, contextMenu.absoluteTime), false)"
        @remove-boundary="removeFlag(contextMenu.itemId!)"
        @edit="emit('itemClick', contextMenu.itemId!); closeContextMenu()"
        @edit-character="emit('editCharacter', contextMenu.itemId!); closeContextMenu()"
        @character-timeline="emit('characterTimeline', contextMenu.itemId!); closeContextMenu()"
        @family-tree="emit('familyTree', contextMenu.itemId!); closeContextMenu()"
        @delete="deleteItem(contextMenu.itemId!)" />
</template>

<style scoped lang="scss">
.boundary-blur {
    position: absolute;
    top: 0;
    height: 100%;
    backdrop-filter: blur(6px);
    background: rgba(255, 255, 255, 0.08);
    pointer-events: none;
    z-index: 5;
}

.cursor-line {
    position: absolute;
    width: 0;
    pointer-events: none;
    z-index: 10;
}

.cursor-label {
    position: absolute;
    color: #ff5050;
    font-size: 14px;
    font-family: sans-serif;
    pointer-events: none;
    z-index: 10;
    white-space: nowrap;
}

.cursor-frac {
    font-style: italic;
}

.canvas-tooltip {
    position: absolute;
    background: #1e293b;
    color: #f1f5f9;
    font-family: sans-serif;
    font-size: 12px;
    padding: 5px;
    border-radius: 3px;
    box-shadow: 0 3px 6px rgba(0, 0, 0, 0.35);
    pointer-events: none;
    z-index: 10;
    white-space: nowrap;
}
</style>
