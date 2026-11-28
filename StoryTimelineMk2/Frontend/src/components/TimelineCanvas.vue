<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { useTimelineStore } from '@/stores/timelineStore';
import Konva from 'konva';
import { SIDELESS_TYPE_IDS, type LayoutSettings, type TimelineItem, type TimelineProject } from '@/types/models';
import type { Stage } from 'konva/lib/Stage';
import TimelineContextMenu, { type ContextMenuState } from './TimelineContextMenu.vue';
import { useTimelineItemActions } from '@/composables/useTimelineItemActions';
import { useTimelineNavigation, easeOutCubic } from '@/composables/useTimelineNavigation';
import { useTimelineGrid } from '@/composables/useTimelineGrid';
import {
    useTimelineItems, getId, getTypeId, getTitle, getAbsoluteStart, getAbsoluteEnd,
} from '@/composables/useTimelineItems';
import { clampToBounds, getXFromTime, getTimeFromX, tickDistanceOf, snapToTick, cursorLabel } from '@/utils/timelineLayout';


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
const boundaryOverlayLayer = new Konva.Layer();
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

const {
    layers: { item: itemLayer, mini: miniLayer, reference: referenceLayer, refStripe: refStripeLayer, lifeline: lifelineLayer },
    renderWithDimming, clearLanes, evictNode, resetNodes, resetMini, dispose: disposeItems,
} = useTimelineItems({
    viewport,
    stage: () => stage,
    timelineId: () => props.timelineInfo.Id,
    items: () => props.timelineItems,
    miniMode: () => !!props.miniMode,
    activeRanges: () => getActiveRanges(),
    syncLayers: () => syncLayers(),
    tooltip: { show: showTooltip, hide: hideTooltip },
    miniHover: (p) => emit('miniHover', p),
    open: (id, edit) => edit ? emit('itemClick', id) : emit('viewItem', id),
});

const { renderGrid, renderUi, pan: panGrid, getActiveRanges, boundaryStartPx, boundaryEndPx } = useTimelineGrid({
    viewport,
    layers: { grid: gridLayer, boundary: boundaryOverlayLayer, ui: uiLayer },
    layoutSettings: () => props.layoutSettings,
    miniMode: () => !!props.miniMode,
    rangesChanged: () => { clearLanes(); renderWithDimming(props.layoutSettings); },
});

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
    resetNodes();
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
    resetMini();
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
    disposeItems();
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
