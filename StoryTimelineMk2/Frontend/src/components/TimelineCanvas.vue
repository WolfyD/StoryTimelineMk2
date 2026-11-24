<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { mediaUrl } from '@/utils/mediaUrl';
import { useTimelineStore } from '@/stores/timelineStore';
import Konva from 'konva';
import 'splitpanes/dist/splitpanes.css';
import type { LayoutSettings, HiddenRange, TimelineItem, TimelineProject, TimelineSettings } from '@/types/models';
import type { Stage } from 'konva/lib/Stage';
import { BackendAPI } from '@/bridge/api';
import { canvasColor, textHalo } from '@/utils/canvasTheme';
import { characterAbsolute } from '@/utils/characterItems';
import { PhTreeStructure, PhUserCircle, PhUserFocus } from '@phosphor-icons/vue';

import {
	BREAK_TICKS, absoluteToVisual, visualToAbsolute, clampYear,
	getXFromTime, getTimeFromX, tickDistanceOf, gridTicks, eraLabel, dayOfYearAt, boundaryDays, snapToTick,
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
const boundaryStartPx = ref<number | null>(null);
const boundaryEndPx   = ref<number | null>(null);

let localYearCache = store.currentNowYear;
let _lastPanelUpdateMs = 0;
let stage: Stage | null = null;
let _canvasResizeObserver: ResizeObserver | null = null;
let _fpsRafId: number | null = null;
let _keydownHandler: ((e: KeyboardEvent) => void) | null = null;
let _keyupHandler:   ((e: KeyboardEvent) => void) | null = null;
let _mouseupHandler: ((e: MouseEvent) => void) | null = null;
let _windowMoveHandler: ((e: MouseEvent) => void) | null = null;
let _jumpRafId: number | null = null;
let _midMouseRafId: number | null = null;

// Custom SVG arrow cursors — Windows renders e-resize/w-resize identically to ew-resize (all ↔)
const MID_CURSOR_LEFT   = `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><polygon points='0,10 14,2 14,8 20,8 20,12 14,12 14,18' fill='white' stroke='%23444' stroke-width='1.5' stroke-linejoin='round'/></svg>") 0 10, w-resize`;
const MID_CURSOR_RIGHT  = `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><polygon points='20,10 6,2 6,8 0,8 0,12 6,12 6,18' fill='white' stroke='%23444' stroke-width='1.5' stroke-linejoin='round'/></svg>") 20 10, e-resize`;
const MID_CURSOR_CENTER = `ew-resize`;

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
    dimmableItems?: TimelineItem[],
    timelineSettings: TimelineSettings | null,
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

const expandedRangeIds = new Set<number>();
const getActiveRanges = () => store.hiddenRanges.filter(r => !expandedRangeIds.has(r.Id));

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

// Pan state: gridPanOffset tracks how far we've panned since the last full grid rebuild.
// When it exceeds DRIFT_THRESHOLD, the grid ticks are stale and we rebuild them.
// Between rebuilds, only renderWithDimming() is called (fast: position updates + batchDraw).
// GRID_EXTRA_PX is how many extra pixels of grid ticks are rendered beyond the viewport
// on each side so panning a bit doesn't immediately hit an empty area.
let gridPanOffset = 0;
const DRIFT_THRESHOLD = 300;
const GRID_EXTRA_PX   = 500;
const toggleRange = (id: number) => {
    if (expandedRangeIds.has(id)) expandedRangeIds.delete(id);
    else expandedRangeIds.add(id);
    clearLanes();
    if (props.layoutSettings) {
        renderGrid(gridLayer, props.layoutSettings);
        renderWithDimming(props.layoutSettings);
    }
};

// --- SAFE PROPERTY ACCESSORS ---
const getId = (item: any) => (item.Id ?? item.id)?.toString() || '';
const getAbsoluteStart = (item: any) => item.AbsoluteStart ?? item.absolute_start ?? item.Year;
const getAbsoluteEnd = (item: any) => item.AbsoluteEnd ?? item.absolute_end ?? getAbsoluteStart(item);
const getLodMask = (item: any) => item.LodVisibilityMask ?? item.lod_visibility_mask ?? 255;
const getItemIndex = (item: any) => item.ItemIndex ?? item.item_index ?? 0;
const getTitle = (item: any) => item.Title ?? item.title ?? 'Untitled';
const getColor = (item: any) => item.Color ?? item.color ?? '#ffffff';
const getTypeId = (item: any) => item.TypeId ?? item.type_id ?? 1;

const getTypeName = (item: any) => {
    const tId = getTypeId(item);
    if (store.ItemTypes && store.ItemTypes.length > 0) return store.ItemTypes[tId - 1] || "Event";
    if (tId === 2) return "Period";
    if (tId === 4) return "Picture";
    if ([3, 6, 8, 9].includes(tId)) return "Age";
    return "Event";
};

const contextMenu = reactive({
    isOpen: false,
    x: 0,
    y: 0,
    type: 'canvas', // 'canvas' | 'item' | 'boundary'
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

function setCanvasDistancePoint(which: 'from' | 'to') {
    if (which === 'from') store.setDistanceFrom(contextMenu.absoluteTime);
    else store.setDistanceTo(contextMenu.absoluteTime);
    store.setNotesDistanceTab('distance');
    closeContextMenu();
}

function setItemDistancePoint(which: 'from' | 'to' | 'both') {
    if (which === 'from' || which === 'both') store.setDistanceFrom(contextMenu.itemAbsoluteStart);
    if (which === 'to'   || which === 'both') store.setDistanceTo(contextMenu.itemAbsoluteEnd);
    store.setNotesDistanceTab('distance');
    closeContextMenu();
}

// Helper to close the menu when interacting elsewhere
const closeContextMenu = () => {
    contextMenu.isOpen = false;
};

// --- BOUNDARY HELPERS ---
const getBoundaries = () => {
    const items = store.items;
    const startItem = items.find(i => getTypeId(i) === 8);
    const endItem   = items.find(i => getTypeId(i) === 9);
    return {
        min:     startItem != null ? getAbsoluteStart(startItem) : -Infinity,
        max:     endItem   != null ? getAbsoluteStart(endItem)   :  Infinity,
        startId: startItem ? getId(startItem) : null,
        endId:   endItem   ? getId(endItem)   : null,
    };
};

// Every write to viewport.centerTime comes through here (the jump animation only interpolates
// between two values that did), so this is also where the view is kept inside MAX_YEAR.
const clampToBoundaries = (time: number): number => {
    const { min, max } = getBoundaries();
    return clampYear(Math.max(isFinite(min) ? min : -Infinity, Math.min(isFinite(max) ? max : Infinity, time)));
};

const hasTimelineStart = computed(() => store.items.some(i => getTypeId(i) === 8));
const hasTimelineEnd   = computed(() => store.items.some(i => getTypeId(i) === 9));

const addBoundaryItem = async (typeId: 8 | 9, absoluteTime: number) => {
    closeContextMenu();
    const year = Math.floor(absoluteTime);
    const id   = crypto.randomUUID();
    const item: TimelineItem = {
        Id: id, Title: typeId === 8 ? 'Timeline Start' : 'Timeline End',
        Description: '', Content: '', StoryId: null,
        TypeId: typeId,
        Year: year, AbsoluteStart: absoluteTime,
        EndYear: year, AbsoluteEnd: absoluteTime,
        BookTitle: '', Chapter: '', Page: '',
        Color: typeId === 8 ? '#22c55e' : '#ef4444',
        CreationGranularity: store.currentLodIndex,
        TimelineId: props.timelineInfo.Id,
        ItemIndex: 0, ShowInNotes: false, Importance: 0, MinLodLevel: 0, LodVisibilityMask: 255,
    };
    const result = await BackendAPI.SaveItem(item, [], [], [], []);
    if (result?.status === 'ok') {
        store.addItem({ ...item, Id: result.itemId });
        if (props.layoutSettings) {
            renderGrid(gridLayer, props.layoutSettings);
            renderWithDimming(props.layoutSettings);
        }
    }
};

const addBookmark = async (absoluteTime: number) => {
    closeContextMenu();
    const year = Math.floor(absoluteTime);
    const id = crypto.randomUUID();
    const bm: TimelineItem = {
        Id: id, Title: `Bookmark ${year}`,
        Description: '', Content: '', StoryId: null,
        TypeId: 6,
        Year: year, AbsoluteStart: absoluteTime,
        EndYear: year, AbsoluteEnd: absoluteTime,
        BookTitle: '', Chapter: '', Page: '',
        Color: '#4b5563',
        CreationGranularity: store.currentLodIndex,
        TimelineId: props.timelineInfo.Id,
        ItemIndex: 0, ShowInNotes: false, Importance: 5, MinLodLevel: 0, LodVisibilityMask: 255,
    };
    const result = await BackendAPI.SaveItem(bm, [], [], [], []);
    if (result?.status === 'ok') {
        store.addItem({ ...bm, Id: result.itemId });
        if (props.layoutSettings) {
            renderGrid(gridLayer, props.layoutSettings);
            renderWithDimming(props.layoutSettings);
        }
    }
};

const removeBoundaryItem = async (itemId: string) => {
    closeContextMenu();
    const result = await BackendAPI.DeleteItem(itemId);
    if (result?.status === 'ok') {
        store.removeItem(itemId);
        viewport.centerTime = clampToBoundaries(viewport.centerTime);
        if (props.layoutSettings) {
            clearLanes();
            renderGrid(gridLayer, props.layoutSettings);
            renderWithDimming(props.layoutSettings);
        }
    }
};

const deleteItem = async (itemId: string) => {
    closeContextMenu();

    // Snapshot full item + relations for undo before deletion
    const timelineId = store.currentProject?.Id;
    if (timelineId) {
        const snapshot = await BackendAPI.GetItemForEdit(timelineId, itemId);
        if (snapshot?.Item) {
            store.setLastDeleted({
                item: snapshot.Item,
                tagNames: snapshot.Tags.map(t => t.Name),
                characterAppearances: snapshot.Characters.map(c => ({ CharacterId: c.CharacterId, Role: c.Role })),
                storyRefs: snapshot.StoryRefs.map(s => s.StoryId),
                chapterRefs: snapshot.ChapterRefs.map(c => c.ChapterId),
            });
        }
    }

    const result = await BackendAPI.DeleteItem(itemId);
    if (result?.status === 'ok') {
        store.removeItem(itemId);
        evictNode(itemId);
        if (props.layoutSettings) {
            clearLanes();
            renderGrid(gridLayer, props.layoutSettings);
            renderWithDimming(props.layoutSettings);
        }
    }
};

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
    renderGrid(gridLayer, newLs);
    RenderUiLayer(uiLayer, newLs);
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
        renderGrid(gridLayer, props.layoutSettings);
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
    if (stage && props.layoutSettings) renderGrid(gridLayer, props.layoutSettings);
});

// Re-render when hidden ranges change (added/deleted from settings)
watch(() => store.hiddenRanges, () => {
    if (!stage || !props.layoutSettings) return;
    clearLanes();
    renderGrid(gridLayer, props.layoutSettings);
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
            const ease = 1 - Math.pow(1 - progress, 3); // Cubic ease-out

            // Dynamically stretch the math over time
            viewport.lodStepFraction = oldStep + (targetStep - oldStep) * ease;
            viewport.tickDistance = oldDist + (targetDist - oldDist) * ease;

            // FIX: Clear the lane cache EVERY frame so they dynamically dodge
            // each other and re-pack as they compress or expand!
            clearLanes();

            renderGrid(gridLayer, props.layoutSettings);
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
        renderGrid(gridLayer, props.layoutSettings);
        if (lodSettleTimer) clearTimeout(lodSettleTimer);
        lodSettleTimer = setTimeout(()=>{
			lodSettleTimer = null;
			renderWithDimming(props.layoutSettings);
		}, 100)
    }
});

// --- RENDER LOOPS ---

function renderCalendarOverlay(layer: Konva.Layer, layoutSettings: LayoutSettings) {
    if (!layoutSettings.TimelineCalendarOverlayEnabled) return;
    // The thin mini rail has no room for bands. Read the prop, like every other mini branch: the
    // saved flag this once read is what the page opened in, not what it shows now.
    if (props.miniMode) return;

    const cfg = store.calendarConfig;
    const step = viewport.lodStepFraction;
    const ranges = getActiveRanges();
    const yrLen  = cfg.yearLength || 365;
    const wkLen  = cfg.weekLength || 7;

    const hasSeasons = cfg.seasons.length > 0;
    const hasMonths  = cfg.months.length  > 0;
    const hasWeeks   = cfg.weekLength > 1;

    // Format key is the definitive signal for the current LOD — more reliable than
    // comparing step fractions against calendar-derived thresholds.
    const formatKey = store.lodProfile?.[store.currentLodIndex]?.formatKey ?? '';

    type DivType = 'season' | 'month' | 'week' | 'day';
    let primaryType: DivType;
    let primaryColor: string;

    switch (formatKey) {
        case 'MONTHS':
            if (hasSeasons && hasMonths) {
                primaryType = 'season'; primaryColor = layoutSettings.TimelineCalendarOverlaySeasonColor;
            } else if (hasWeeks) {
                primaryType = 'week'; primaryColor = layoutSettings.TimelineCalendarOverlayWeekColor;
            } else {
                primaryType = 'day'; primaryColor = layoutSettings.TimelineCalendarOverlayDayColor;
            }
            break;
        case 'DAYS':
            if (hasWeeks) {
                primaryType = 'week'; primaryColor = layoutSettings.TimelineCalendarOverlayWeekColor;
            } else {
                return;
            }
            break;
        case 'SEASONS':
            if (hasMonths) {
                primaryType = 'month'; primaryColor = layoutSettings.TimelineCalendarOverlayMonthColor;
            } else {
                return;
            }
            break;
        case 'WEEKS':
            primaryType = 'day'; primaryColor = layoutSettings.TimelineCalendarOverlayDayColor;
            break;
        default:
            // YEARS, QUARTERS, DECADES, etc. — seasons as coarse reference bands
            if (hasSeasons) {
                primaryType = 'season'; primaryColor = layoutSettings.TimelineCalendarOverlaySeasonColor;
            } else {
                return;
            }
            break;
    }

    // Visible absolute time range (with a margin for the overlay)
    const halfAbs  = ((viewport.width / 2 + GRID_EXTRA_PX) / viewport.tickDistance) * step;
    const leftAbs  = viewport.centerTime - halfAbs;
    const rightAbs = viewport.centerTime + halfAbs;
    const startYear = Math.floor(leftAbs) - 1;
    const endYear   = Math.ceil(rightAbs)  + 1;

    // Each entry carries a globally-stable index so band parity doesn't flip while panning.
    // (Array-position parity shifts whenever startYear changes; global idx never does.)
    type BandStart = { abs: number; idx: number };

    function buildStarts(divType: DivType): BandStart[] {
        const items: BandStart[] = [];

        if (divType === 'week') {
            // Weeks are global — they cross year boundaries, so don't reset per year.
            // anchor = start of the week that contains t=0 (year 0, day 1), derived from yearStartDow.
            const wFrac   = wkLen / yrLen;
            const anchor  = -(cfg.yearStartDow ?? 0) / yrLen;
            const firstWk = Math.floor((startYear - anchor) / wFrac) - 1;
            const lastWk  = Math.ceil((endYear + 1 - anchor) / wFrac) + 1;
            for (let w = firstWk; w <= lastWk; w++) {
                items.push({ abs: anchor + w * wFrac, idx: w });
            }
        } else {
            for (let y = startYear; y <= endYear; y++) {
                if (divType === 'season') {
                    if (hasSeasons) {
                        cfg.seasons.forEach((s, si) => items.push({ abs: y + s.start / yrLen, idx: y * cfg.seasons.length + si }));
                    } else {
                        for (let q = 0; q < 4; q++) items.push({ abs: y + q * 0.25, idx: y * 4 + q });
                    }
                } else if (divType === 'month') {
                    cfg.months.forEach((m, mi) => items.push({ abs: y + m.startDay / yrLen, idx: y * cfg.months.length + mi }));
                } else {
                    for (let d = 0; d < yrLen; d++) items.push({ abs: y + d / yrLen, idx: y * yrLen + d });
                }
            }
        }

        items.sort((a, b) => a.abs - b.abs);
        items.push({ abs: endYear + 2, idx: 0 }); // sentinel — closes the last band
        return items;
    }

    function paintBands(items: BandStart[], color: string): boolean {
        if (items.length < 2) return false;
        const px0 = getXFromTime(items[0]!.abs, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
        const px1 = getXFromTime(items[1]!.abs, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
        if (Math.abs(px1 - px0) < 2) return false;

        for (let i = 0; i < items.length - 1; i++) {
            if (items[i]!.idx % 2 !== 0) continue; // global idx keeps parity stable while panning
            const absStart = items[i]!.abs;
            const absEnd   = items[i + 1]!.abs;
            if (absEnd < leftAbs || absStart > rightAbs) continue;

            const xS = getXFromTime(absStart, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
            const xE = getXFromTime(absEnd,   viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
            if (xE <= -GRID_EXTRA_PX || xS >= viewport.width + GRID_EXTRA_PX) continue;

            const cx = Math.max(xS, -GRID_EXTRA_PX);
            const cw = Math.min(xE, viewport.width + GRID_EXTRA_PX) - cx;
            if (cw <= 0) continue;

            layer.add(new Konva.Rect({ x: cx, y: 0, width: cw, height: viewport.height, fill: color, listening: false }));
        }
        return true;
    }

    paintBands(buildStarts(primaryType), primaryColor);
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

const renderGrid = (layer: Konva.Layer, layoutSettings: LayoutSettings | null) => {
    if (!layoutSettings) return;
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
    const { min: bMin, max: bMax, startId, endId } = getBoundaries();
    const allLayoutItems = store.items || props.timelineItems || [];

    const startBoundaryItem = startId ? allLayoutItems.find(i => getId(i) === startId) : null;
    const endBoundaryItem   = endId   ? allLayoutItems.find(i => getId(i) === endId)   : null;

    if (startBoundaryItem) {
        const xS = getXFromTime(bMin, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
        boundaryStartPx.value = xS;
        boundaryOverlayLayer.add(new Konva.Line({ points: [xS, 0, xS, viewport.height], stroke: '#22c55e', strokeWidth: 2 }));
        const startFlag = new Konva.Rect({
            id: `boundary-${getId(startBoundaryItem)}`,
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

    if (endBoundaryItem) {
        const xE = getXFromTime(bMax, viewport.centerTime, step, viewport.width, viewport.tickDistance, ranges);
        boundaryEndPx.value = xE;
        boundaryOverlayLayer.add(new Konva.Line({ points: [xE, 0, xE, viewport.height], stroke: '#ef4444', strokeWidth: 2 }));
        const endFlag = new Konva.Rect({
            id: `boundary-${getId(endBoundaryItem)}`,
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

const applyDimming = (dimmableIds: Set<string>) => {
    for (const [id, elements] of nodeCache.entries()) {
        const isDimmed = dimmableIds.has(id);
        const opacity = isDimmed ? 0.25 : 1;
        const listen = !isDimmed;
        if (elements.box)   { elements.box.opacity(opacity);   elements.box.listening(listen); }
        if (elements.label) { elements.label.opacity(opacity); elements.label.listening(listen); }
        if (elements.stem)  { elements.stem.opacity(opacity);  elements.stem.listening(listen); }
    }
    for (const [id, bm] of bookmarkNodeCache.entries()) {
        const isDimmed = dimmableIds.has(id);
        bm.group.opacity(isDimmed ? 0.25 : 1);
        bm.group.listening(!isDimmed);
    }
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

function RenderUiLayer(ui_layer: Konva.Layer, ls: LayoutSettings | null) {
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
    if (stage && props.layoutSettings) renderGrid(gridLayer, props.layoutSettings);
});

// Pulse-highlight a specific item node (triggered from the data panel focus button)
watch(() => store.pulseItemId, (id) => {
    if (!id) return;

    // Mini mode: pulse the pin dot or bar rect
    const miniEl = miniNodeCache.get(id);
    if (miniEl) {
        const target = (miniEl.kind === 'pin' ? miniEl.dot : miniEl.rect) as Konva.Shape;
        const glowIn = new Konva.Tween({
            node: target,
            duration: 0.3,
            shadowBlur: 12,
            shadowColor: canvasColor('--app-accent-hover', '#818cf8'),
            shadowOpacity: 0.95,
            shadowOffsetX: 0,
            shadowOffsetY: 0,
            easing: Konva.Easings.EaseOut,
            onFinish() {
                new Konva.Tween({
                    node: target,
                    duration: 0.9,
                    shadowBlur: 0,
                    shadowOpacity: 0,
                    easing: Konva.Easings.EaseOut,
                    onFinish() { glowIn.destroy(); },
                }).play();
            },
        });
        glowIn.play();
        return;
    }

    const els = nodeCache.get(id);
    if (!els) return;
    const target = els.box ?? els.stem;
    if (!target) return;

    const glowIn = new Konva.Tween({
        node: target,
        duration: 0.3,
        shadowBlur: 32,
        shadowColor: '#818cf8',
        shadowOpacity: 0.95,
        shadowOffsetX: 0,
        shadowOffsetY: 0,
        easing: Konva.Easings.EaseOut,
        onFinish() {
            new Konva.Tween({
                node: target,
                duration: 0.9,
                shadowBlur: 0,
                shadowOpacity: 0,
                easing: Konva.Easings.EaseOut,
                onFinish() { glowIn.destroy() },
            }).play();
        },
    });
    glowIn.play();
});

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

    const year = Math.floor(snappedTime);
    const fraction = parseFloat((snappedTime - year).toFixed(8));
    const formatter = store.activeFormatRegistry[formatKey] || store.activeFormatRegistry['YEARS'];

    const mid = viewport.height / 2;
    const inTopHalf = mouseY < mid;
    const lineY0 = inTopHalf ? 0 : mid;
    const lineY1 = inTopHalf ? mid : viewport.height;
    const labelY = inTopHalf ? lineY0 + 8 : lineY1 - 22;

    const labelRight = snappedX + 8 + 180 <= viewport.width;

    let labelText: string;
    let fracText = '';
    if (shiftHeld && fraction > 0.000001) {
        labelText = String(year);
        fracText = fraction.toFixed(6).replace(/0+$/, '').substring(1); // ".002447"
    } else {
        // BL-44: the day the cursor is inside, so the label names that day rather than rounding to
        // whichever boundary is nearest.
        const { day } = dayOfYearAt(snappedTime, store.calendarConfig);
        const name = (d: number) => formatter ? formatter(year, d) : String(year);
        // At sub-year LODs the formatter returns only the sub-label ("Summer", "March" etc.) without
        // the year — append it so the cursor always shows the full date ("Summer 1995"). Resting
        // exactly on a year tick, the year alone is the whole answer; a whole-year rung still asks
        // its formatter there, because "2000s" is the answer a millennium wants to give.
        const onYearTick = fraction < 0.000001;
        labelText = onYearTick
            ? (boundaryDays(formatKey, store.calendarConfig) ? String(year) : name(0))
            : `${name(day)} ${year}`;
    }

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

function jumpToYear(targetYear: number) {
    viewport.centerTime = clampToBoundaries(targetYear);
    localYearCache = Math.trunc(targetYear);
    store.setNowYear(localYearCache);

    if (stage) {
		renderGrid(gridLayer, props.layoutSettings);
		renderWithDimming(props.layoutSettings);
		updateCurrentYearInStore(true);
	}
}

function updateStageSize() {
    if (!stage || !containerRef.value) return;
    stage.width(containerRef.value.clientWidth);
    stage.height(containerRef.value.clientHeight);
    viewport.width = containerRef.value.clientWidth;
    viewport.height = containerRef.value.clientHeight;
    store.setViewportWidth(viewport.width);
    dropDeadHitCanvases();   // Stage._resizeDOM just gave every layer a full-size hit canvas back

    renderGrid(gridLayer, props.layoutSettings);
    RenderUiLayer(uiLayer, props.layoutSettings);
    clearLanes();
    renderWithDimming(props.layoutSettings);
}

const updateCurrentYearInStore = (force = false) => {
    const now = performance.now();
    if (force || now - _lastPanelUpdateMs > 100) {
        store.setCenterAbsoluteTime(viewport.centerTime);
        _lastPanelUpdateMs = now;
    }
    const currentYear = Math.floor(viewport.centerTime);
    if (currentYear !== localYearCache) {
        localYearCache = currentYear;
        store.setNowYear(currentYear);
    }
};

function trackFps(now: number) {
    if (_fpsFrameCount === 0) _fpsWindowStart = now;
    _fpsFrameCount++;
    if (now - _fpsWindowStart >= 1000) {
        store.setFpsDisplay(Math.round(_fpsFrameCount * 1000 / (now - _fpsWindowStart)));
        _fpsFrameCount = 0;
    }
    _fpsRafId = requestAnimationFrame(trackFps);
}

function animateJumpToYear(targetYear: number, durationMs: number = 600) {
    if (store.lowResourceMode) { jumpToYear(targetYear); return; }   // every full redraw, skipped
    const startYear = viewport.centerTime;
    const yearDifference = clampToBoundaries(targetYear) - startYear;
    const startTime = performance.now();

    function step(currentTime: number) {
        // Guard: the stage is destroyed on unmount; a frame scheduled before
        // that would render onto dead layers.
        if (!stage) { _jumpRafId = null; return; }

        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / durationMs, 1);
        const easeProgress = 1 - Math.pow(1 - progress, 3);

        viewport.centerTime = startYear + (yearDifference * easeProgress);

        renderGrid(gridLayer, props.layoutSettings);
        renderWithDimming(props.layoutSettings);
        // Keeps the minimap/data panels following the animated viewport (throttled; forced on the last frame)
        updateCurrentYearInStore(progress >= 1);

        if (progress < 1) {
            _jumpRafId = requestAnimationFrame(step);
        } else {
            _jumpRafId = null;
            localYearCache = Math.floor(targetYear);
            store.setNowYear(localYearCache);
        }
    }

    if (_jumpRafId !== null) cancelAnimationFrame(_jumpRafId);
    _jumpRafId = requestAnimationFrame(step);
}

function findNextFullYear(nowY: number, positive: boolean) {
	if (viewport.lodStepFraction < 1) {
		jumpToYear(positive ? Math.floor(nowY) + 1 : Math.ceil(nowY) - 1);
	} else {
		jumpToYear(findNearestTick(positive));
	}
}

function findNearestTick(positive: boolean): number {
	const frac = viewport.lodStepFraction;
	const currentIndex = Math.round(viewport.centerTime / frac);
	return (currentIndex + (positive ? 1 : -1)) * frac;
}

function skipHiddenRange(targetYear: number, positive: boolean): number {
	const hit = getActiveRanges().find(r => targetYear > r.StartYear && targetYear < r.EndYear);
	if (!hit) return targetYear;
	const frac = viewport.lodStepFraction;
	// Land on the first tick STRICTLY outside the range so the NOW line
	// aligns with a tick mark rather than sitting at the boundary year
	// (which is BREAK_TICKS ticks away from the nearest real tick in visual space).
	return positive
		? (Math.floor(hit.EndYear / frac) + 1) * frac
		: (Math.ceil(hit.StartYear / frac) - 1) * frac;
}

/** One tick forward / back (wheel, ↑ / ↓); `byYear` = whole years below the Years LOD (Shift). */
function stepTick(positive: boolean, byYear = false) {
	const raw = byYear && viewport.lodStepFraction < 1
		? (positive ? Math.floor(viewport.centerTime) + 1 : Math.ceil(viewport.centerTime) - 1)
		: findNearestTick(positive);
	jumpToYear(skipHiddenRange(raw, positive));
}

// --- Shared pan logic: left-drag, middle-mouse velocity pan and the ← / → keys ---
function applyPan(deltaX: number) {
    const _ranges = getActiveRanges();
    const _step   = viewport.lodStepFraction;
    const _vc     = absoluteToVisual(viewport.centerTime, _ranges, _step);
    viewport.centerTime = clampToBoundaries(visualToAbsolute(
        _vc - (deltaX / viewport.tickDistance) * _step,
        _ranges, _step
    ));
    gridPanOffset += deltaX;
    if (!store.performantPanning || Math.abs(gridPanOffset) > DRIFT_THRESHOLD) {
        renderGrid(gridLayer, props.layoutSettings);
        renderWithDimming(props.layoutSettings);
    } else {
        gridLayer.x(gridPanOffset);
        boundaryOverlayLayer.x(gridPanOffset);
        gridLayer.batchDraw();
        renderWithDimming(props.layoutSettings);
    }
    hideTooltip();
    updateCurrentYearInStore();
    hideCursor();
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
            } else if ([3, 6, 8, 9].indexOf(tId) < 0) {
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
    updateCurrentYearInStore(true);

    const positionMenu = (clientX: number, clientY: number, menuW = 230, menuH = 320) => {
        contextMenu.x = Math.min(clientX, window.innerWidth  - menuW - 4);
        contextMenu.y = Math.min(clientY, window.innerHeight - menuH - 4);
    };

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

        if (targetId && targetId.startsWith('boundary-') && !store.readOnly) {
            const itemId = targetId.slice('boundary-'.length);
            const bItem = (store.items || []).find(i => getId(i) === itemId);
            contextMenu.type = 'boundary';
            contextMenu.itemId = itemId;
            contextMenu.boundaryLabel = bItem && getTypeId(bItem) === 8 ? 'Timeline Start' : 'Timeline End';
            positionMenu(e.evt.clientX, e.evt.clientY, 200, 120);
        } else if (targetId && !isRefHit && (targetId.startsWith('box-') || targetId.startsWith('label-') || targetId.startsWith('stem-') || targetId.startsWith('bookmark-'))) {
            const itemId = targetId.split('-').slice(1).join('-');
            const clickedItem = store.items.find(i => getId(i) === itemId);
            contextMenu.type = 'item';
            contextMenu.itemId = itemId;
            contextMenu.itemTitle = clickedItem ? getTitle(clickedItem) : 'Item';
            contextMenu.itemTypeId = clickedItem ? getTypeId(clickedItem) : 1;
            contextMenu.itemAbsoluteStart = clickedItem ? (getAbsoluteStart(clickedItem) ?? 0) : 0;
            contextMenu.itemAbsoluteEnd   = clickedItem ? (getAbsoluteEnd(clickedItem)   ?? contextMenu.itemAbsoluteStart) : 0;
            positionMenu(e.evt.clientX, e.evt.clientY, 200, 120);
        } else {
            // Empty canvas right-click → all item types + special
            contextMenu.type = 'addItems';
            contextMenu.itemId = null;
            positionMenu(e.evt.clientX, e.evt.clientY, 220, 380);
        }

        hideCursor();
        contextMenu.isOpen = true;
    });

    // 2. Left-click: item → emit itemClick; boundary flag → remove menu
    stage.on('click', (e) => {
        if (e.evt.button !== 0) return; // ignore right/middle clicks
        if (hasDragged) { hasDragged = false; return; }
        if (contextMenu.isOpen) { closeContextMenu(); return; }

        const pos = stage!.getPointerPosition();
        if (!pos) return;

        const targetId = e.target.id();
        if (targetId && (targetId.startsWith('box-') || targetId.startsWith('label-') || targetId.startsWith('stem-') || targetId.startsWith('bookmark-'))) {
            const itemId = targetId.split('-').slice(1).join('-');
            if (itemId.startsWith('ref:')) {   // BL-66 underlay: Alt+click views the reference item, a plain click is inert
                if (e.evt.altKey) emit('viewReferenceItem', itemId.slice(4));
            }
            else if (e.evt.shiftKey) emit('itemClick', itemId);   // Shift+click → straight to the edit window
            else emit('viewItem', itemId);
        } else if (targetId && targetId.startsWith('boundary-') && !store.readOnly) {
            // Left-click on boundary flag → show remove menu
            const itemId = targetId.slice('boundary-'.length);
            const bItem = (store.items || []).find(i => getId(i) === itemId);
            contextMenu.type = 'boundary';
            contextMenu.itemId = itemId;
            contextMenu.boundaryLabel = bItem && getTypeId(bItem) === 8 ? 'Timeline Start' : 'Timeline End';
            positionMenu(e.evt.clientX, e.evt.clientY, 200, 120);
            hideCursor();
            e.evt.stopPropagation();
            contextMenu.isOpen = true;
        }
    });

    stage.on('mousedown dragstart wheel', () => {
        if (contextMenu.isOpen) closeContextMenu();
    });

    const DRAG_THRESHOLD = 5;
    let isDragging = false;
    let hasDragged = false;
    let lastPointerX = 0;
    let dragStartX = 0;

    // --- Left-click drag ---
    stage.on('mousedown', (e) => {
        if (e.evt.button !== 0) return;
        isDragging = true;
        hasDragged = false;
        lastPointerX = e.evt.clientX;
        dragStartX = e.evt.clientX;
    });

    // --- Middle-mouse velocity pan ---
    let midMouseActive = false;
    let midMouseClientX = 0;

    stage.on('mousedown', (e) => {
        if (e.evt.button !== 1) return;
        e.evt.preventDefault(); // prevent autoscroll cursor
        midMouseActive = true;
        midMouseClientX = e.evt.clientX;

        const loop = () => {
            if (!midMouseActive || !stage || !store.layoutSettings) return;
            const rect = stage.container().getBoundingClientRect();
            const canvasX = midMouseClientX - rect.left;
            const halfWidth = viewport.width / 2;
            const offset = canvasX - halfWidth; // signed px from center
            const deadzoneHalf = (store.settings?.PanDeadzone ?? 100) / 2;
            const speedMult = store.settings?.PanSpeedMultiplier ?? 5.0;
            const inDeadzone = Math.abs(offset) <= deadzoneHalf;
            if (!inDeadzone) {
                const normalised = offset / halfWidth; // -1 … +1
                const maxPx = viewport.tickDistance * 0.35; // divided by 10 so default×10 = original speed
                const deltaX = -normalised * maxPx * speedMult;
                if (Math.abs(deltaX) > 0.5) applyPan(deltaX);
            }
            const cur = offset > deadzoneHalf ? MID_CURSOR_RIGHT : offset < -deadzoneHalf ? MID_CURSOR_LEFT : MID_CURSOR_CENTER;
            document.body.style.cursor = cur;
            _midMouseRafId = requestAnimationFrame(loop);
        };
        _midMouseRafId = requestAnimationFrame(loop);
    });

    _keydownHandler = (e) => { if (e.key === 'Shift') { shiftHeld = true;  if (mouseOnCanvas && lastMouseX !== null && lastMouseY !== null) updateCursor(lastMouseX, lastMouseY); } };
    _keyupHandler   = (e) => { if (e.key === 'Shift') { shiftHeld = false; if (mouseOnCanvas && lastMouseX !== null && lastMouseY !== null) updateCursor(lastMouseX, lastMouseY); } };
    window.addEventListener('keydown', _keydownHandler);
    window.addEventListener('keyup',   _keyupHandler);

    // Window-level mousemove so drag continues when cursor leaves the canvas
    _windowMoveHandler = (e: MouseEvent) => {
        // Track middle-mouse cursor position regardless of drag state
        if (midMouseActive) {
            midMouseClientX = e.clientX;
            return;
        }

        if (!isDragging) return;
        const clientX = e.clientX;
        if (!hasDragged && Math.abs(clientX - dragStartX) < DRAG_THRESHOLD) {
            lastPointerX = clientX;
            return;
        }
        hasDragged = true;
        const deltaX = clientX - lastPointerX;
        if (deltaX === 0) return;
        document.body.style.cursor = 'grabbing';
        applyPan(deltaX);
        lastPointerX = clientX;
    };
    window.addEventListener('mousemove', _windowMoveHandler);

    _mouseupHandler = (e: MouseEvent) => {
        if (e.button === 0) {
            isDragging = false;
            document.body.style.cursor = 'default';
        }
        if (e.button === 1) {
            midMouseActive = false;
            if (_midMouseRafId !== null) { cancelAnimationFrame(_midMouseRafId); _midMouseRafId = null; }
            document.body.style.cursor = 'default';
        }
    };
    window.addEventListener('mouseup', _mouseupHandler);

    // Stage mousemove: cursor marker updates only (drag is handled by window handler above)
    stage.on('mousemove', (e) => {
        if (isDragging || midMouseActive) return;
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
        if (!isDragging && !midMouseActive) hideCursor();
    });

    stage.on('mouseenter', () => {
        mouseOnCanvas = true;
    });

    stage.on('wheel', (event) => {
        const e = event.evt as WheelEvent;
        if (!e) return;
        // Ctrl/⌘+wheel is the host's zoom gesture (and a Mac trackpad pinch arrives as one
        // too). Stepping ticks on it as well made a single gesture do two things at once.
        if (e.ctrlKey || e.metaKey) return;
		if (e.deltaY) stepTick(e.deltaY < 0, e.shiftKey);
		else if (e.deltaX) stepTick(e.deltaX > 0);
    });

    RenderUiLayer(uiLayer, props.layoutSettings);
    renderGrid(gridLayer, props.layoutSettings);

    // Clamp initial viewport to boundaries. The canvas mounts AFTER items are
    // already loaded (v-else guard in TimelineApp), so the store.items watcher
    // never fires for the initial load. Clamp here instead.
    if (props.layoutSettings) {
        const initClamped = clampToBoundaries(viewport.centerTime);
        if (initClamped !== viewport.centerTime) {
            viewport.centerTime = initClamped;
            renderGrid(gridLayer, props.layoutSettings);
            renderWithDimming(props.layoutSettings);
        }
    }

    // Always set the initial year and visible count after all startup renders
    store.setNowYear(Math.floor(viewport.centerTime));

    _fpsRafId = requestAnimationFrame(trackFps);
});

onBeforeUnmount(() => {
    _canvasResizeObserver?.disconnect();
    if (_fpsRafId !== null) cancelAnimationFrame(_fpsRafId);
    if (_jumpRafId !== null) { cancelAnimationFrame(_jumpRafId); _jumpRafId = null; }
    if (_midMouseRafId !== null) { cancelAnimationFrame(_midMouseRafId); _midMouseRafId = null; }
    // A LOD change in flight when the window closes: both of these render into the stage, and
    // the stage is destroyed four lines down.
    if (lodAnim !== null) { cancelAnimationFrame(lodAnim); lodAnim = null; }
    if (lodSettleTimer !== null) { clearTimeout(lodSettleTimer); lodSettleTimer = null; }
    if (_keydownHandler) window.removeEventListener('keydown', _keydownHandler);
    if (_keyupHandler)   window.removeEventListener('keyup',   _keyupHandler);
    if (_mouseupHandler) window.removeEventListener('mouseup', _mouseupHandler);
    if (_windowMoveHandler) window.removeEventListener('mousemove', _windowMoveHandler);
    stage?.destroy();
    stage = null;
    nodeCache.clear();
    bookmarkNodeCache.clear();
    pictureImageCache.clear();
    pictureLoadingSet.clear();
    renderedItem.clear();
});

function refreshItems() {
    if (!props.layoutSettings) return;
    clearLanes();
    renderGrid(gridLayer, props.layoutSettings);
    renderWithDimming(props.layoutSettings);
}

defineExpose({
    animateJumpToYear,
	jumpToYear,
    stepTick,
    applyPan,
    updateStageSize,
    gridLayer,
    uiLayer,
    refreshItems,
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

    <!-- Context menu teleported to body so it escapes canvas overflow/z-index -->
    <Teleport to="body">
        <!-- Backdrop: catches outside clicks to close menu -->
        <div v-if="contextMenu.isOpen"
             class="context-menu-backdrop"
             @mousedown.stop="closeContextMenu"
             @contextmenu.stop.prevent="closeContextMenu">
        </div>

        <div v-if="contextMenu.isOpen"
             class="context-menu"
             :style="{ left: contextMenu.x + 'px', top: contextMenu.y + 'px' }"
             @click.stop
             @contextmenu.stop.prevent>

            <!-- Right-click on empty canvas: add item types + special submenu -->
            <template v-if="contextMenu.type === 'addItems'">
                <template v-if="!store.readOnly">
                <button class="menu-item" @click="emit('addItem', 1, contextMenu.absoluteTime, store.currentLodIndex); closeContextMenu()">
                    <i class="ri-calendar-event-fill"></i> Event
                </button>
                <button class="menu-item" @click="emit('addItem', 2, contextMenu.absoluteTime, store.currentLodIndex); closeContextMenu()">
                    <i class="ri-calendar-2-fill"></i> Period
                </button>
                <button class="menu-item" @click="emit('addItem', 3, contextMenu.absoluteTime, store.currentLodIndex); closeContextMenu()">
                    <i class="ri-hourglass-fill"></i> Age
                </button>
                <button class="menu-item" @click="emit('addItem', 4, contextMenu.absoluteTime, store.currentLodIndex); closeContextMenu()">
                    <i class="ri-image-fill"></i> Picture
                </button>
                <button class="menu-item" @click="emit('addItem', 5, contextMenu.absoluteTime, store.currentLodIndex); closeContextMenu()">
                    <i class="ri-sticky-note-fill"></i> Note
                </button>
                <div class="menu-separator"></div>
                </template>
                <button class="menu-item dist-from" @click="setCanvasDistancePoint('from')">
                    <i class="ri-map-pin-2-fill"></i> Distance – From
                </button>
                <button class="menu-item dist-to" @click="setCanvasDistancePoint('to')">
                    <i class="ri-map-pin-time-fill"></i> Distance – To
                </button>
                <template v-if="!store.readOnly">
                <div class="menu-separator"></div>
                <!-- Special flyout submenu -->
                <div class="has-submenu">
                    <div class="menu-item menu-item--special">
                        <i class="ri-magic-line"></i> Special
                        <i class="ri-arrow-right-s-line submenu-arrow"></i>
                    </div>
                    <div class="submenu">
                        <button class="menu-item" @click="addBookmark(contextMenu.absoluteTime)">
                            <i class="ri-bookmark-fill"></i> Bookmark
                        </button>
                        <button class="menu-item" :class="{ 'menu-item--disabled': hasTimelineStart }" :disabled="hasTimelineStart" @click="addBoundaryItem(8, contextMenu.absoluteTime)">
                            <i class="fas ri-quill-pen-ai-fill"></i> Timeline Start
                        </button>
                        <button class="menu-item" :class="{ 'menu-item--disabled': hasTimelineEnd }" :disabled="hasTimelineEnd" @click="addBoundaryItem(9, contextMenu.absoluteTime)">
                            <i class="ri-book-fill"></i> Timeline End
                        </button>
                    </div>
                </div>
                </template>
            </template>

            <!-- Right-click / left-click on boundary flag: remove -->
            <template v-else-if="contextMenu.type === 'boundary'">
                <div class="menu-header">{{ contextMenu.boundaryLabel }}</div>
                <button class="menu-item danger" @click="removeBoundaryItem(contextMenu.itemId!)">
                    <i class="ri-delete-bin-line"></i> Remove marker
                </button>
            </template>

            <!-- Right-click on item -->
            <template v-else-if="contextMenu.type === 'item'">
                <div class="menu-header" :data-tip="contextMenu.itemTitle">{{ contextMenu.itemTitle }}</div>
                <template v-if="!store.readOnly">
                <button class="menu-item" @click="emit('itemClick', contextMenu.itemId!); closeContextMenu()">
                    <i class="ri-edit-line"></i> Edit
                </button>
                <button
                    v-if="contextMenu.itemTypeId === 7"
                    class="menu-item"
                    @click="emit('editCharacter', contextMenu.itemId!); closeContextMenu()"
                >
                    <PhUserCircle :size="16" /> Edit character
                </button>
                <div class="menu-separator"></div>
                </template>
                <!-- Outside the read-only guard: it only ever opens another read-only window. -->
                <button
                    v-if="contextMenu.itemTypeId === 7"
                    class="menu-item"
                    @click="emit('characterTimeline', contextMenu.itemId!); closeContextMenu()"
                >
                    <PhUserFocus :size="16" /> Their timeline
                </button>
                <button
                    v-if="contextMenu.itemTypeId === 7"
                    class="menu-item"
                    @click="emit('familyTree', contextMenu.itemId!); closeContextMenu()"
                >
                    <PhTreeStructure :size="16" /> Family tree
                </button>
                <button class="menu-item dist-from" @click="setItemDistancePoint('from')">
                    <i class="ri-map-pin-2-fill"></i> Distance – From
                </button>
                <button class="menu-item dist-to" @click="setItemDistancePoint('to')">
                    <i class="ri-map-pin-time-fill"></i> Distance – To
                </button>
                <template v-if="contextMenu.itemTypeId === 2 || contextMenu.itemTypeId === 3">
                    <button class="menu-item dist-both" @click="setItemDistancePoint('both')">
                        <i class="ri-ruler-2-line"></i> Calculate Distance
                    </button>
                </template>
                <template v-if="!store.readOnly">
                <div class="menu-separator"></div>
                <button class="menu-item danger" @click="deleteItem(contextMenu.itemId!)">
                    <i class="ri-delete-bin-line"></i> Delete
                </button>
                </template>
            </template>

        </div>
    </Teleport>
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

.context-menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-menu-backdrop);
}

.context-menu {
    position: fixed;
    z-index: var(--z-menu);
    min-width: 190px;
    background-color: #1e293b;
    border: 1px solid #334155;
    border-radius: 8px;
    box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.5), 0 4px 6px -4px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    padding: 6px 0;
    font-family: sans-serif;
    color: #f8fafc;

    .menu-header {
        padding: 8px 12px;
        font-size: 0.85rem;
        font-weight: 600;
        color: var(--app-text-muted, #94a3b8);
        border-bottom: 1px solid #334155;
        margin-bottom: 4px;
    }

    .menu-separator {
        height: 1px;
        background-color: #334155;
        margin: 4px 0;
    }

    .menu-item {
        background: none;
        border: none;
        color: #f8fafc;
        text-align: left;
        padding: 8px 12px;
        font-size: 0.9rem;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        transition: background-color 0.1s ease;

        &:hover {
            background-color: #334155;
        }

        &.danger {
            color: #ef4444;
            &:hover { background-color: rgba(239, 68, 68, 0.1); }
        }

        &.dist-from {
            color: #34d399;
            &:hover { background-color: rgba(52, 211, 153, 0.1); }
        }
        &.dist-to {
            color: #60a5fa;
            &:hover { background-color: rgba(96, 165, 250, 0.1); }
        }
        &.dist-both {
            color: #a78bfa;
            &:hover { background-color: rgba(167, 139, 250, 0.1); }
        }

        &.menu-item--disabled {
            opacity: 0.4;
            cursor: not-allowed;
            &:hover { background-color: transparent; }
        }
    }

    /* Flyout submenu */
    .has-submenu {
        position: relative;

        .menu-item--special {
            color: #a78bfa;
            border-top: 1px solid #334155;
            margin-top: 2px;

            i:first-child { color: #a78bfa; }

            .submenu-arrow {
                margin-left: auto;
                font-size: 1.1em;
                transition: transform 0.15s;
            }
        }

        &:hover .menu-item--special {
            background-color: #2d1f6e;
            color: #c4b5fd;
            i:first-child { color: #c4b5fd; }
        }

        .submenu {
            display: none;
            position: absolute;
            left: 100%;
            top: -6px;
            min-width: 190px;
            background-color: #1e293b;
            border: 1px solid #334155;
            border-radius: 8px;
            box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.5);
            flex-direction: column;
            padding: 6px 0;
            z-index: var(--z-menu-sub);
        }

        &:hover .submenu {
            display: flex;
        }
    }
}
</style>
