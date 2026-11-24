<script setup lang="ts">
// The timeline window. Its controls live in TimelineToolbar (what this window does) and
// TimelineActivityStrip (the way to the rest of the project); both only name a command. `commands`
// carries every one out and the keyboard goes through the same table, so a button and its key can
// never do two different things.
import { ref, reactive, computed, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { Splitpanes, Pane } from 'splitpanes'
import { PhArrowCircleUp, PhCaretLeft, PhCaretRight, PhMagnifyingGlass, PhMinus, PhPlus, PhSpinnerGap, PhX } from '@phosphor-icons/vue'
import type { TimelineItem } from '@/types/models'
import { useTimelineStore, withoutMarkers } from '@/stores/timelineStore'
import { BackendAPI, logError, type BridgeMessage } from '@/bridge/api'
import { useAppTheme, applyAppTheme } from '@/utils/useAppTheme'
import { keyHint, useShortcuts } from '@/utils/shortcuts'
import { plural } from '@/utils/plural'
import { placeTip } from '@/utils/modal'
import { lodLevelLabel } from '@/utils/timelinePrefs'
import { MAX_YEAR } from '@/utils/timelineLayout'
import { mediaUrl } from '@/utils/mediaUrl'
import NotificationContainer from '@/components/NotificationContainer.vue'
import HoverTip from '@/components/HoverTip.vue'
import WindowTitleBar from '@/components/WindowTitleBar.vue'
import TimelineActivityStrip from '@/components/TimelineActivityStrip.vue'
import TimelineToolbar from '@/components/TimelineToolbar.vue'
import TimelineFilterPanel from '@/components/TimelineFilterPanel.vue'
import TimelineFilterSetupModal from '@/components/TimelineFilterSetupModal.vue'
import TimelineCanvas from '@/components/TimelineCanvas.vue'
import TimelineGalleryPanel from '@/components/TimelineGalleryPanel.vue'
import TimelineNotesPanel from '@/components/TimelineNotesPanel.vue'
import TimelineDataPanel from '@/components/TimelineDataPanel.vue'
import TimelineMinimap from '@/components/TimelineMinimap.vue'
import TimelineSearchPanel from '@/components/TimelineSearchPanel.vue'
import TimelineItemViewModal from '@/components/TimelineItemViewModal.vue'
import TimelineSettingsModal from '@/components/TimelineSettingsModal.vue'
import AboutModal from '@/components/AboutModal.vue'
import HelpModal from '@/components/HelpModal.vue'
import ShortcutsModal from '@/components/ShortcutsModal.vue'
import TagManagerModal from '@/components/TagManagerModal.vue'
import MassAddItemsModal from '@/components/MassAddItemsModal.vue'
import ExportTimelineModal from '@/components/ExportTimelineModal.vue'
import ItemTypePickerModal from '@/components/ItemTypePickerModal.vue'
import ReferenceTimelineModal from '@/components/ReferenceTimelineModal.vue'
import HiddenRangesModal from '@/components/HiddenRangesModal.vue'
import ShiftItemsModal from '@/components/ShiftItemsModal.vue'
import ItemVisibilityModal from '@/components/ItemVisibilityModal.vue'
import ArrangeSidebarModal from '@/components/ArrangeSidebarModal.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'

const store = useTimelineStore()
useAppTheme()

const waitingForId = ref(false)
const timelineCanvasRef = ref()
const toolbarRef = ref<InstanceType<typeof TimelineToolbar> | null>(null)
const searchRef = ref<InstanceType<typeof TimelineSearchPanel> | null>(null)

// One dialog at a time: each is modal, so a second could only ever be opened from the first.
type Dialog = 'settings' | 'about' | 'help' | 'shortcuts' | 'tags' | 'massAdd' | 'export' | 'reference'
    | 'typePicker' | 'hideYears' | 'shiftItems' | 'itemVisibility' | 'sidebar'
const dialog = ref<Dialog | null>(null)
const show = (d: Dialog) => () => { dialog.value = d }
const closeDialog = () => { dialog.value = null }

const showSearch = ref(false)
const showFilterSetup = ref(false)
const lastTypeId = ref<number | null>(null)   // the `N` flow remembers the last type per session
const viewItemId = ref<string | null>(null)
const refViewItemId = ref<string | null>(null)   // BL-66 underlay: Alt+click / data panel → view only
const lightboxUrl = ref<string | null>(null)
const yearCalendarOpen = ref(false)
const updateBanner = ref<{ version: string; url: string } | null>(null)

// The project's windows that are up, as the host announces them — whoever opened them.
const openWindows = reactive(new Set<string>())
// Reading view: the panels big, the timeline a strip. Saved on the timeline's settings row, so a
// timeline opens the way it was left.
const isMinimised = computed(() => !!store.settings?.TimelineMinimised)

// ...and what is up or on in this one, so the control that opened it shows it — wherever that
// control sits, the toolbar, the ⋯ menu or a pin on the sidebar.
const openTools = computed(() => {
    const on = new Set(openWindows)
    if (yearCalendarOpen.value) on.add('yearCalendar')
    if (showSearch.value) on.add('search')
    if (store.filterPanelOpen) on.add('filter')
    if (store.panelsOpen) on.add('panels')
    if (isMinimised.value) on.add('miniMode')
    if (store.reference) on.add('reference')
    const d = dialog.value
    if (d) on.add(d === 'shortcuts' || d === 'about' ? 'help' : d)
    return on
})
async function toggleReadingView() {
    const s = store.settings
    if (!s) return
    s.TimelineMinimised = !s.TimelineMinimised
    if (store.currentProject?.Id && !store.readOnly) await BackendAPI.SaveTimelineMinimised(store.currentProject.Id, s.TimelineMinimised)
}

// ── Commands ─────────────────────────────────────────────────────────────────
// Anything that edits, or opens what edits, is off in a reference or character window (BL-66).
const rw = (fn: () => void) => () => store.readOnly ? false : fn()
const projectId = () => store.currentProject?.Id ?? 0

const commands: Record<string, () => void | false> = {
    search: openSearch,
    filter: () => { store.setFilterPanelOpen(!store.filterPanelOpen) },
    panels: () => { store.setPanelsOpen(!store.panelsOpen) },
    miniMode: () => { toggleReadingView() },
    addItem: rw(show('typePicker')),
    addItemLast: rw(() => { if (lastTypeId.value) onTypePicked(lastTypeId.value); else dialog.value = 'typePicker' }),
    undoDelete: rw(() => { undoDelete() }),
    tags: rw(show('tags')),
    massAdd: rw(show('massAdd')),
    yearCalendar: rw(() => { toggleYearCalendar() }),
    reference: rw(show('reference')),
    // A character window is read-only, but that one life can still be exported.
    export: () => store.readOnly && !store.characterFocus ? false : show('export')(),
    hideYears: rw(show('hideYears')),
    shiftItems: rw(show('shiftItems')),
    itemVisibility: rw(show('itemVisibility')),
    settings: rw(show('settings')),
    help: show('help'),
    shortcuts: show('shortcuts'),
    about: show('about'),
    sidebar: show('sidebar'),
    actionsMenu: () => { toolbarRef.value?.openMenu() },
    // `true`: a second click on a lit button closes that window.
    characters: () => { BackendAPI.OpenCharactersWindow(projectId(), undefined, true) },
    relations: () => { BackendAPI.OpenRelationsWindow(projectId(), undefined, true) },
    map: () => { BackendAPI.OpenMapWindow(projectId(), undefined, undefined, store.characterFocusId ?? undefined, true) },
    archive: rw(() => { BackendAPI.OpenArchiveWindow(projectId(), true) }),
    customScaling: () => BackendAPI.send('ToggleCustomScaling', { timelineId: store.currentProject?.Id }),
    fullscreen: () => BackendAPI.send('ToggleFullscreen', { timelineId: store.currentProject?.Id }),
    // Only the search panel answers to it here; everything else with an Esc handles its own.
    escape: () => showSearch.value ? void (showSearch.value = false) : false,
}
const run = (id: string) => { commands[id]?.() }

useShortcuts('timeline', {
    ...commands,
    pan: startPan,
    panFast: startPan,
    stepTick: e => timelineCanvasRef.value?.stepTick(e.key === 'ArrowUp'),
    stepYear: e => timelineCanvasRef.value?.stepTick(e.key === 'ArrowUp', true),
    zoomIn: () => store.lodZoomIn(),
    zoomOut: () => store.lodZoomOut(),
    jumpStart: () => jumpToEdge(false),
    jumpEnd: () => jumpToEdge(true),
    focusJump: () => { jumpInputRef.value?.focus(); jumpInputRef.value?.select() },
})

/** Ctrl+F again while it is open goes back to the box, the way a browser's find bar does. */
function openSearch() {
    if (showSearch.value) searchRef.value?.focus()
    else showSearch.value = true
}

function onSearchJump(item: TimelineItem) {
    jumpTo(item.AbsoluteStart)
    store.pulseItem(item.Id)
}

async function exportTimeline(includeIds: boolean, includeMedia: boolean) {
    const id = store.currentProject?.Id
    if (id == null) return
    try {
        await BackendAPI.ExportTimeline(id, includeIds, includeMedia, store.characterFocus?.Id)
    } catch (e) {
        void logError('TimelineApp: ExportTimeline', e)
        store.loadNotice = { title: 'Timeline export failed', message: e instanceof Error ? e.message : String(e) }
    } finally {
        closeDialog()
    }
}

const flashedRuleId = ref<string | null>(null)
let _flashTimer = 0
function onAlreadyExists(id: string) {
    flashedRuleId.value = id
    clearTimeout(_flashTimer)
    _flashTimer = window.setTimeout(() => { flashedRuleId.value = null }, 900)
}

// A line at the foot of the window for what just happened: "Shifted 12 items by +5 years."
const toast = ref('')
let _toastTimer = 0
function flash(text: string) {
    toast.value = text
    clearTimeout(_toastTimer)
    _toastTimer = window.setTimeout(() => { toast.value = '' }, 4000)
}

// ── Host pushes ──────────────────────────────────────────────────────────────
function onHostPush(msg: BridgeMessage) {
    if (msg?.action === 'UpdateAvailable') updateBanner.value = { version: msg.payload.version, url: msg.payload.url }
    // Host persisted a Ctrl+wheel / F10 zoom — keep the store in step so a settings Save keeps it
    if (msg?.action === 'ZoomChanged' && store.settings) {
        store.settings.UseCustomScaling = !!msg.payload.useCustomScaling
        store.settings.CustomScale = msg.payload.customScale
    }
    // BL-15: the characters window clicked one of a character's appearances. The absolute start
    // travels with it, so the item does not have to be one this window has loaded.
    if (msg?.action === 'FocusTimelineItem') {
        jumpTo(msg.payload.AbsoluteStart)
        store.pulseItem(msg.payload.ItemId)
    }
    if (msg?.action === 'WindowOpened') openWindows.add(msg.payload.Window)
    if (msg?.action === 'WindowClosed') openWindows.delete(msg.payload.Window)
    if (msg?.action === 'YearCalendarClosed') yearCalendarOpen.value = false
    // The app theme was saved, in this window or another. useAppTheme recolours the chrome; a
    // timeline that follows the theme also takes the theme's layout preset (D-47).
    if (msg?.action === 'ChromeThemeChanged' && projectId() > 0)
        BackendAPI.GetTimelineLayout(projectId()).then(ls => { if (ls) store.setLayoutSettings(ls) })
}
function dismissUpdate() { updateBanner.value = null }
async function skipUpdate() {
    if (updateBanner.value) await BackendAPI.SkipVersion(updateBanner.value.version)
    updateBanner.value = null
}
function openUpdateUrl() {
    if (updateBanner.value) BackendAPI.OpenExternalUrl(updateBanner.value.url)
}

async function toggleYearCalendar() {
    const calendarId = store.calendar?.Id ?? ''
    const res = await BackendAPI.OpenYearCalendarWindow(projectId(), calendarId, Math.floor(store.centerAbsoluteTime))
    yearCalendarOpen.value = res?.status === 'opened'
}

watch(() => store.filterPanelOpen, (open) => { if (!open) showFilterSetup.value = false })

// Debounced year sender — fires SetCalendarYear when centerAbsoluteTime crosses a year boundary
let _yearSendTimer = 0
let _lastSentYear = -Infinity
watch(() => store.centerAbsoluteTime, (t) => {
    const year = Math.floor(t)
    // The year-calendar slot is the active timeline's; a reference window must not steer it.
    if (store.readOnly || year === _lastSentYear) return
    clearTimeout(_yearSendTimer)
    _yearSendTimer = window.setTimeout(() => {
        _lastSentYear = year
        BackendAPI.SetCalendarYear(year)
    }, 300)
})

// Reading view's strip has no room for labels: the title follows the pointer instead.
const miniHoverState = ref<{ item: TimelineItem; x: number; y: number } | null>(null)
const miniTipEl = ref<HTMLElement | null>(null)
async function onMiniHover(payload: { item: TimelineItem; x: number; y: number } | null) {
    miniHoverState.value = payload
    if (!payload) return
    await nextTick()
    placeTip(miniTipEl.value, payload.x, payload.y)
}

// ── Items ────────────────────────────────────────────────────────────────────
function onItemClick(itemId: string) {
    if (store.readOnly) { onViewItem(itemId); return }   // reference window: Shift+click / Edit → view only
    BackendAPI.send('OpenAddEditItemWindow', {
        timelineId: store.currentProject?.Id,
        itemId,
    })
}

async function onViewItem(itemId: string) {
    const storeItem = store.items.find((i: { Id?: string; id?: string; TypeId?: number }) => (i.Id ?? i.id) === itemId)
    if (storeItem?.TypeId === 4) {
        const data = await BackendAPI.GetItemForEdit(store.currentProject!.Id, itemId, 4)
        const fp = data?.Pictures?.[0]?.FilePath
        if (fp) lightboxUrl.value = mediaUrl(fp)
    } else {
        viewItemId.value = itemId
    }
}

/**
 * BL-15: a birth/death item's own editor is the character, not the item. The id is resolved here
 * rather than carried on the item, so the canvas never has to know characters exist.
 */
/** BL-15 phase 3: the same right-click, one step further — that character's own timeline. */
async function onCharacterTimeline(itemId: string) {
    try {
        const { characterId } = await BackendAPI.GetCharacterIdForItem(itemId)
        if (!characterId) return
        BackendAPI.OpenCharacterTimeline(store.currentProject!.Id, characterId)
    } catch (e) {
        void logError('TimelineApp: onCharacterTimeline', e)
        store.loadNotice = { title: "Could not open that character's timeline", message: e instanceof Error ? e.message : String(e) }
    }
}

async function onEditCharacter(itemId: string) {
    try {
        const { characterId } = await BackendAPI.GetCharacterIdForItem(itemId)
        if (!characterId) return
        await BackendAPI.OpenCharactersWindow(store.currentProject!.Id, characterId)
    } catch (e) {
        void logError('TimelineApp: onEditCharacter', e)
        store.loadNotice = { title: 'Could not open that character', message: e instanceof Error ? e.message : String(e) }
    }
}

async function onFamilyTree(itemId: string) {
    try {
        const { characterId } = await BackendAPI.GetCharacterIdForItem(itemId)
        if (!characterId) return
        await BackendAPI.OpenFamilyTreeWindow(store.currentProject!.Id, characterId)
    } catch (e) {
        void logError('TimelineApp: onFamilyTree', e)
        store.loadNotice = { title: 'Could not open the family tree', message: e instanceof Error ? e.message : String(e) }
    }
}

function onAddItem(typeId: number, absoluteTime: number, lodIndex: number) {
    if (store.readOnly) return
    BackendAPI.send('OpenAddEditItemWindow', {
        timelineId: store.currentProject?.Id,
        typeId,
        year: absoluteTime,
        granularity: lodIndex,
    })
}

// `N` (picker) / `Shift+N` (last type): a new item at the NOW line, at the current level of detail.
function onTypePicked(typeId: number) {
    closeDialog()
    lastTypeId.value = typeId
    onAddItem(typeId, store.centerAbsoluteTime, store.currentLodIndex)
}

async function undoDelete() {
    const d = store.lastDeleted
    if (!d) return
    try {
        const result = await BackendAPI.SaveItem(d.item, d.tagNames, d.characterAppearances, d.storyRefs, d.chapterRefs)
        if (result?.status !== 'ok') throw new Error(result?.message || `The save came back "${result?.status ?? 'empty'}".`)
        store.addItem(d.item)
        store.clearLastDeleted()
    } catch (e) {
        void logError('TimelineApp: undoDelete', e)
        store.loadNotice = { title: `"${d.item.Title}" could not be restored`, message: e instanceof Error ? e.message : String(e) }
    }
}

// ── Where you are ────────────────────────────────────────────────────────────
async function HandleLoadTimeline() {
    const urlParams = new URLSearchParams(window.location.search)
    const id = parseInt(urlParams.get('id') ?? '0', 10)
    store.readOnly = urlParams.get('readOnly') === '1'   // BL-66 reference window (cold-start path)
    store.characterFocusId = urlParams.get('characterId')   // BL-15 phase 3 appearances window

    if (id > 0) {
        await store.loadTimelineData(id)
    } else {
        // Pre-warmed: no id in URL — wait for SetTimelineId push from C#
        waitingForId.value = true
    }
}

// The year box says where you are and takes a year to go to. It follows the view except while you
// type in it; leaving it without Enter puts the current year back.
const jumpYear = ref(store.currentNowYear)
const jumpInputRef = ref<HTMLInputElement | null>(null)
watch(() => store.currentNowYear, y => { if (document.activeElement !== jumpInputRef.value) jumpYear.value = y })

function jump() {
    const year = jumpYear.value
    // Number.isFinite: v-model.number yields '' when cleared, and global
    // isFinite('') coerces to 0 → jumped to year 0 on empty input.
    if (!Number.isFinite(year)) return
    // Past the furthest year an item can be stored at. The box's own min/max carry the number, so
    // the browser's validity message says what the limit is; landing at the edge would say nothing.
    if (Math.abs(year) > MAX_YEAR) { jumpInputRef.value?.reportValidity(); return }
    jumpTo(year)
}

function jumpTo(year: number) {
    if (store.layoutSettings?.TimelineAnimateOnJumpToYear) {
        timelineCanvasRef.value?.animateJumpToYear(year, store.layoutSettings.TimelineJumpToYearAnimationLength)
    } else {
        timelineCanvasRef.value?.jumpToYear(year)
    }
}

// Home / End: the start / end boundary when the timeline has one, otherwise the first / last item.
function jumpToEdge(end: boolean) {
    const boundary = store.items.find(i => i.TypeId === (end ? 9 : 8))
    const rest = withoutMarkers(store.items)
    const target = boundary ? boundary.AbsoluteStart
        : !rest.length ? null
        : end ? Math.max(...rest.map(i => i.AbsoluteEnd ?? i.AbsoluteStart))
        : Math.min(...rest.map(i => i.AbsoluteStart))
    if (target != null && Number.isFinite(target)) jumpTo(target)
}

async function onShiftComplete(delta: number) {
    const targetYear = store.currentNowYear + delta
    await store.loadTimelineData(store.currentProject!.Id)
    timelineCanvasRef.value?.animateJumpToYear(targetYear, store.layoutSettings?.TimelineJumpToYearAnimationLength ?? 600)
}

// "In view" already skips the markers.
const countText = computed(() => {
    const all = withoutMarkers(store.items).length
    const shown = withoutMarkers(store.filteredItems).length
    return `${shown === all ? plural(all, 'item') : `${shown} of ${plural(all, 'item')}`} · ${store.visibleItems} in view`
})
const lodLabel = computed(() => {
    const lod = store.lodProfile?.find(l => l.index === store.currentLodIndex)
    return lod ? lodLevelLabel(lod) : store.currentLodTitle
})

// ← / → and the on-screen buttons pan at a constant px/s while held (Shift = 3×); keydown
// auto-repeat keeps `fast` current.
const keyPan = { dir: 0, fast: false, raf: 0, last: 0 }
function panFrame(t: number) {
    if (!keyPan.dir) { keyPan.raf = 0; return }
    const dt = keyPan.last ? (t - keyPan.last) / 1000 : 0
    keyPan.last = t
    const speed = (store.settings?.KeyboardPanSpeed ?? 400) * (keyPan.fast ? 3 : 1)
    timelineCanvasRef.value?.applyPan(keyPan.dir * speed * dt)
    keyPan.raf = requestAnimationFrame(panFrame)
}
function panBy(dir: number, fast = false) {
    keyPan.dir = dir
    keyPan.fast = fast
    if (!keyPan.raf) { keyPan.last = 0; keyPan.raf = requestAnimationFrame(panFrame) }
}
function startPan(e: KeyboardEvent) {
    panBy(e.key === 'ArrowLeft' ? 1 : -1, e.shiftKey)   // positive deltaX drags the view towards earlier years
}
function stopPan(e?: KeyboardEvent) {
    if (!e || e.key === 'ArrowLeft' || e.key === 'ArrowRight') keyPan.dir = 0
}
// On-screen controls. Capturing the pointer means the release still lands on the button when the
// cursor slides off it mid-hold, so a held button can never get stuck panning.
function oscDown(e: PointerEvent, dir: number) {
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    panBy(dir, e.shiftKey)
}
const onWindowBlur = () => stopPan()

let _stopListening: (() => void)[] = []

onMounted(async () => {
    HandleLoadTimeline()

    // Listen for SetTimelineId — sent by C# when the window was pre-warmed
    // (no ?id in URL, so Vue waited for this push to know which timeline to load)
    const stopSetId = BackendAPI.onHostMessage((msg: BridgeMessage) => {
        if (msg.action !== 'SetTimelineId') return
        stopSetId()
        waitingForId.value = false
        const id = msg.payload?.id
        if (id > 0) {
            store.readOnly = !!msg.payload?.readOnly
            store.characterFocusId = msg.payload?.characterId ?? null
            history.replaceState(null, '', '?id=' + id + (store.readOnly ? '&readOnly=1' : '')
                + (store.characterFocusId ? '&characterId=' + store.characterFocusId : '')) // pre-warmed URL has no ?id; F5 must still work
            store.loadTimelineData(id)
            BackendAPI.GetAppConfig().then(cfg => {
                if (cfg) store.setPerformantPanning(cfg.performantPanning ?? true)
                // Pre-warmed at app start: the theme applied on mount may have been changed since
                if (cfg?.chromeTheme) applyAppTheme(cfg.chromeTheme)
            })
        }
    })
    _stopListening.push(stopSetId)

    // For the cold-start path (id in URL) the bridge is already ready — call GetAppConfig now
    const urlId = parseInt(new URLSearchParams(window.location.search).get('id') ?? '0', 10)
    if (urlId > 0) {
        const cfg = await BackendAPI.GetAppConfig()
        if (cfg) store.setPerformantPanning(cfg.performantPanning ?? true)
    }

    window.addEventListener('keyup', stopPan)
    window.addEventListener('blur', onWindowBlur)
    _stopListening.push(BackendAPI.onHostMessage(onHostPush))
})

onBeforeUnmount(() => {
    window.removeEventListener('keyup', stopPan)
    window.removeEventListener('blur', onWindowBlur)
    stopPan()
    if (keyPan.raf) cancelAnimationFrame(keyPan.raf)
    for (const stop of _stopListening) stop()
    _stopListening = []
    clearTimeout(_toastTimer)
})
</script>

<template>
    <div
        id="timeline-center"
        :class="{ 'is-character-window': !!store.characterFocus }"
        :style="{ '--focus-tint': store.characterFocus?.Color || '#6366f1' }"
    >
        <WindowTitleBar :title="(store.title || 'Story Timeline') + (store.characterFocus ? ' — ' + store.characterFocus.Name : store.readOnly ? ' (reference)' : '')" />

        <div v-if="store.isLoading || waitingForId" id="status-container" role="status">
            <PhSpinnerGap class="spin" :size="28" />
            <span>Loading timeline…</span>
        </div>

        <div v-else id="timeline-layout">
            <TimelineActivityStrip :open-tools="openTools" @run="run" />

            <div id="timeline-workspace">
                <div v-if="updateBanner" class="update-banner" role="status">
                    <PhArrowCircleUp class="update-icon" :size="18" weight="fill" />
                    <span class="update-text">Story Timeline <strong>{{ updateBanner.version }}</strong> is available.</span>
                    <button class="btn btn--sm btn--primary" type="button" @click="openUpdateUrl">Download</button>
                    <button class="btn btn--sm btn--ghost" type="button" @click="skipUpdate">Skip this version</button>
                    <button class="btn btn--sm btn--ghost btn--icon" type="button" aria-label="Dismiss" data-tip="Dismiss" @click="dismissUpdate"><PhX :size="14" /></button>
                </div>

                <TimelineToolbar ref="toolbarRef" :open-tools="openTools" @run="run" />

                <div v-if="store.filterPanelOpen" class="filter-area">
                    <TimelineFilterPanel :flashed-rule-id="flashedRuleId" :setup-open="showFilterSetup" @open-setup="showFilterSetup = !showFilterSetup" />
                    <TimelineFilterSetupModal
                        v-if="showFilterSetup"
                        @close="showFilterSetup = false"
                        @already-exists="onAlreadyExists"
                    />
                </div>

                <!-- The panels over the timeline. Toggled with Panels (⋯, Shift+P, or its pin); the canvas pane stays mounted. -->
                <Splitpanes v-if="!isMinimised" horizontal class="timeline-splitpanes-wrapper">
                    <Pane v-if="store.panelsOpen" id="timeline-data" :size="30" min-size="15" max-size="70">
                        <Splitpanes>
                            <Pane id="timeline-data-images" class="timeline-data-block" :size="27">
                                <TimelineGalleryPanel :layout-settings="store.layoutSettings ?? null" />
                            </Pane>
                            <Pane id="timeline-data-notes" class="timeline-data-block" :size="27">
                                <TimelineNotesPanel :layout-settings="store.layoutSettings ?? null" />
                            </Pane>
                            <Pane id="timeline-data-contents" class="timeline-data-block" :size="46">
                                <TimelineDataPanel :layout-settings="store.layoutSettings ?? null" />
                            </Pane>
                        </Splitpanes>
                    </Pane>

                    <Pane id="timeline-main" :style="{ backgroundColor: store.layoutSettings?.TimelineCanvasBackgroundColor }">
                        <TimelineCanvas
                            ref="timelineCanvasRef"
                            :timeline-items="store.filteredItems"
                            :dimmable-items="store.dimmableItems"
                            :timeline-settings="store.settings ?? null"
                            :timeline-info="store.currentProject"
                            :layout-settings="store.layoutSettings ?? null"
                            :mini-mode="false"
                            @item-click="onItemClick"
                            @edit-character="onEditCharacter"
                            @character-timeline="onCharacterTimeline"
                            @family-tree="onFamilyTree"
                            @view-item="onViewItem"
                            @view-reference-item="refViewItemId = $event"
                            @add-item="onAddItem"
                        />

                        <!-- On-screen scroll controls (App settings → Appearance). The wrapper is click-through,
                             so everything that is not a button still reaches the canvas underneath. -->
                        <div v-if="store.onScreenControls" class="osc">
                            <button
                                class="osc-btn osc-btn--left"
                                aria-label="Scroll towards earlier years"
                                data-tip="Hold to scroll towards earlier years (Shift = 3×)"
                                @pointerdown="oscDown($event, 1)"
                                @pointerup="stopPan()"
                                @pointercancel="stopPan()"
                                @contextmenu.prevent
                            ><PhCaretLeft :size="26" weight="bold" /></button>
                            <button
                                class="osc-btn osc-btn--right"
                                aria-label="Scroll towards later years"
                                data-tip="Hold to scroll towards later years (Shift = 3×)"
                                @pointerdown="oscDown($event, -1)"
                                @pointerup="stopPan()"
                                @pointercancel="stopPan()"
                                @contextmenu.prevent
                            ><PhCaretRight :size="26" weight="bold" /></button>
                        </div>
                    </Pane>
                </Splitpanes>

                <!-- Reading view: the panels take the room, the timeline is a 100px strip under them. -->
                <div v-else class="mini-timeline-layout">
                    <div class="mini-data-area">
                        <Splitpanes>
                            <Pane id="timeline-data-images" class="timeline-data-block" :size="12">
                                <TimelineGalleryPanel :layout-settings="store.layoutSettings ?? null" />
                            </Pane>
                            <Pane id="timeline-data-notes" class="timeline-data-block" :size="13">
                                <TimelineNotesPanel :layout-settings="store.layoutSettings ?? null" />
                            </Pane>
                            <Pane id="timeline-data-contents" class="timeline-data-block" :size="75">
                                <TimelineDataPanel :layout-settings="store.layoutSettings ?? null" />
                            </Pane>
                        </Splitpanes>
                    </div>
                    <div class="mini-rail" :style="{ backgroundColor: store.layoutSettings?.TimelineCanvasBackgroundColor }">
                        <TimelineCanvas
                            ref="timelineCanvasRef"
                            :timeline-items="store.filteredItems"
                            :dimmable-items="store.dimmableItems"
                            :timeline-settings="store.settings ?? null"
                            :timeline-info="store.currentProject"
                            :layout-settings="store.layoutSettings ?? null"
                            :mini-mode="true"
                            @item-click="onItemClick"
                            @edit-character="onEditCharacter"
                            @character-timeline="onCharacterTimeline"
                            @family-tree="onFamilyTree"
                            @view-item="onViewItem"
                            @add-item="onAddItem"
                            @mini-hover="onMiniHover"
                        />
                    </div>
                </div>

                <!-- What just happened, above the overview: an undo for a deletion, or a line of news. -->
                <div class="toast-anchor">
                    <div class="toasts" role="status">
                        <div v-if="store.lastDeleted" id="undo-delete-bar" class="toast">
                            <span class="undo-text">Deleted <em>{{ store.lastDeleted.item.Title }}</em></span>
                            <button class="btn btn--sm undo-btn" type="button" @click="undoDelete">
                                Undo <span class="kbd">{{ keyHint('timeline', 'undoDelete') }}</span>
                            </button>
                            <button class="btn btn--sm btn--ghost btn--icon undo-dismiss" type="button" aria-label="Dismiss" data-tip="Dismiss" @click="store.clearLastDeleted()">
                                <PhX :size="14" />
                            </button>
                        </div>
                        <div v-if="toast" class="toast">{{ toast }}</div>
                    </div>
                </div>

                <!-- Low-resource mode drops the overview, and its room goes to the canvas. -->
                <div v-if="!store.lowResourceMode" id="timeline-overview">
                    <TimelineMinimap @jump-to-year="jumpTo" />
                </div>

                <footer id="timeline-status">
                    <label class="st-year" :data-tip="`Type a year and press Enter to go there (${keyHint('timeline', 'focusJump')})`">
                        <span>Year</span>
                        <input
                            id="jump-to-year-input"
                            ref="jumpInputRef"
                            v-model.number="jumpYear"
                            type="number"
                            step="1"
                            :min="-MAX_YEAR"
                            :max="MAX_YEAR"
                            @keydown.enter="jump"
                            @blur="jumpYear = store.currentNowYear"
                        >
                    </label>
                    <span id="timeline-info-left">{{ countText }}</span>
                    <span class="st-fill" />
                    <!-- The everyday actions, where the hand already is for the zoom and the year. New item is centred so it is the same reach from either side. -->
                    <button
                        v-if="!store.readOnly" class="btn btn--primary btn--sm st-new" type="button"
                        :data-tip="`New item (${keyHint('timeline', 'addItem')})`" @click="run('addItem')"
                    >
                        <PhPlus :size="14" weight="bold" />
                        <span>New item</span>
                    </button>
                    <button
                        class="btn btn--ghost btn--sm st-search" :class="{ on: openTools.has('search') }" type="button"
                        :data-tip="`Find items by title, description or tag (${keyHint('timeline', 'search')})`" @click="run('search')"
                    >
                        <PhMagnifyingGlass :size="14" />
                        <span>Search</span>
                    </button>
                    <span v-if="store.showFps" class="st-fps">{{ store.fps }} fps</span>
                    <div id="timeline-lod-container" class="st-zoom">
                        <button
                            class="btn btn--ghost btn--icon btn--sm" type="button" aria-label="Zoom out"
                            :data-tip="`Zoom out (${keyHint('timeline', 'zoomOut')})`" @click="store.lodZoomOut()"
                        ><PhMinus :size="14" /></button>
                        <span class="st-lod" data-tip="Level of detail — what one step on the ruler is">{{ lodLabel }}</span>
                        <button
                            class="btn btn--ghost btn--icon btn--sm" type="button" aria-label="Zoom in"
                            :data-tip="`Zoom in (${keyHint('timeline', 'zoomIn')})`" @click="store.lodZoomIn()"
                        ><PhPlus :size="14" /></button>
                    </div>
                </footer>

                <!-- Dialogs -->
                <TimelineSettingsModal
                    v-if="dialog === 'settings'"
                    :settings="store.settings"
                    :layout-settings="store.layoutSettings"
                    @close="closeDialog"
                />
                <AboutModal v-if="dialog === 'about'" @close="closeDialog" />
                <HelpModal v-if="dialog === 'help'" @close="closeDialog" />
                <ShortcutsModal v-if="dialog === 'shortcuts'" context="timeline" @close="closeDialog" />
                <TagManagerModal v-if="dialog === 'tags'" @close="closeDialog" />
                <MassAddItemsModal v-if="dialog === 'massAdd'" @close="closeDialog" />
                <ExportTimelineModal
                    v-if="dialog === 'export'"
                    :title="(store.currentProject?.Title ?? '') + (store.characterFocus ? ' — ' + store.characterFocus.Name : '')"
                    :session-timeline-id="store.characterFocus ? undefined : store.currentProject?.Id"
                    @close="closeDialog"
                    @confirm="exportTimeline"
                />
                <ItemTypePickerModal v-if="dialog === 'typePicker'" :last-type-id="lastTypeId" @pick="onTypePicked" @close="closeDialog" />
                <ReferenceTimelineModal v-if="dialog === 'reference'" :current-id="store.currentProject?.Id" @close="closeDialog" />
                <HiddenRangesModal v-if="dialog === 'hideYears'" @close="closeDialog" />
                <ShiftItemsModal
                    v-if="dialog === 'shiftItems'"
                    @shifted="(delta, message) => { flash(message); onShiftComplete(delta) }"
                    @close="closeDialog"
                />
                <ItemVisibilityModal v-if="dialog === 'itemVisibility'" @done="flash" @close="closeDialog" />
                <ArrangeSidebarModal v-if="dialog === 'sidebar'" @close="closeDialog" />
                <TimelineSearchPanel v-if="showSearch" ref="searchRef" @jump="onSearchJump" @close="showSearch = false" />
                <ConfirmModal v-if="store.loadNotice" :title="store.loadNotice.title" :message="store.loadNotice.message" confirm-label="I understand" hide-cancel @confirm="store.loadNotice = null" @cancel="store.loadNotice = null" />

                <TimelineItemViewModal
                    v-if="viewItemId && store.currentProject"
                    :item-id="viewItemId"
                    :timeline-id="store.currentProject.Id"
                    :layout-settings="store.layoutSettings ?? null"
                    @close="viewItemId = null"
                />
                <TimelineItemViewModal
                    v-if="refViewItemId && store.reference"
                    :item-id="refViewItemId"
                    :timeline-id="store.reference.project.Id"
                    :layout-settings="store.layoutSettings ?? null"
                    view-only
                    @close="refViewItemId = null"
                />

                <Teleport to="body">
                    <div v-if="lightboxUrl" class="picture-lightbox-backdrop" @click="lightboxUrl = null">
                        <img :src="lightboxUrl" class="picture-lightbox-img" @click.stop>
                    </div>
                    <div v-if="miniHoverState" ref="miniTipEl" class="mini-hover-tooltip">{{ miniHoverState.item.Title }}</div>
                </Teleport>
            </div>
        </div>
    </div>
    <NotificationContainer />
    <HoverTip />
</template>

<style scoped lang="scss">
#timeline-center {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100vh;
    background-color: var(--app-bg);
}

// BL-17: this window is one life, not the timeline. A title suffix is easy to miss, so the whole
// frame takes the character's color. Pure CSS on the page, which is why the browser build gets it
// for free. Under --z-modal (9000) on purpose: a dialog should cover the glow, not fight it.
// ponytail: only the character window. The reference window wants the same in a neutral color —
// one more class here the day someone asks.
.is-character-window::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 100;
    pointer-events: none;
    border: 2px solid var(--focus-tint, #6366f1);
    box-shadow: inset 0 0 24px -6px var(--focus-tint, #6366f1);
}

#status-container {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    font-size: var(--fs-md);
    color: var(--app-text-muted);
}

.spin {
    color: var(--app-accent);
    animation: spin 1.2s linear infinite;
}

@keyframes spin {
    to { transform: rotate(360deg); }
}

#timeline-layout {
    flex: 1;
    min-height: 0;
    display: flex;
}

#timeline-workspace {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.update-banner {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px 6px 16px;
    font-size: var(--fs-md);
    color: var(--app-text);
    background: color-mix(in srgb, var(--app-accent) 14%, var(--app-surface));
    border-bottom: 1px solid color-mix(in srgb, var(--app-accent) 35%, transparent);

    .update-icon { flex-shrink: 0; color: var(--app-accent-hover); }
    .update-text { flex: 1; min-width: 0; }
}

.filter-area {
    position: relative;
    flex-shrink: 0;
    z-index: 50;
}

.timeline-splitpanes-wrapper {
    flex: 1;
    min-height: 0;
}

#timeline-data .timeline-data-block { height: 100%; }

// Splitpanes leaves its panes statically positioned, so the OSC layer needs this to anchor to.
#timeline-main { position: relative; }

// On-screen scroll controls: two thumb-sized discs over the canvas edges, dim until you reach for
// them so they read as furniture rather than chrome.
.osc {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 20;

    .osc-btn {
        position: absolute;
        top: 50%;
        transform: translateY(-50%);
        pointer-events: auto;
        touch-action: none;   // a held button must not scroll the page under a finger
        display: flex;
        align-items: center;
        justify-content: center;
        width: 54px;
        height: 54px;
        padding: 0;
        border-radius: 50%;
        border: 1px solid color-mix(in srgb, var(--app-accent) 40%, transparent);
        background: color-mix(in srgb, var(--app-bg) 72%, transparent);
        backdrop-filter: blur(6px);
        color: var(--app-text-muted);
        cursor: pointer;
        opacity: 0.32;
        transition: opacity 0.15s ease, transform 0.1s ease, color 0.15s ease, box-shadow 0.15s ease;

        &--left  { left: 18px; }
        &--right { right: 18px; }

        &:hover, &:focus-visible {
            opacity: 1;
            color: var(--app-text);
        }

        &:active {
            opacity: 1;
            transform: translateY(-50%) scale(0.93);
            color: var(--app-accent-hover);
            box-shadow: 0 0 0 4px color-mix(in srgb, var(--app-accent) 18%, transparent);
        }
    }
}

// ── Reading view ──────────────────────────────────────────────────────────────
.mini-timeline-layout {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.mini-data-area {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;

    .splitpanes { height: 100%; }
}

.mini-rail {
    position: relative;
    flex-shrink: 0;
    height: 100px;
    border-top: 1px solid var(--app-border);
}

// ── Toasts ────────────────────────────────────────────────────────────────────
// A zero-height anchor between the work area and the overview: the toasts sit just above whatever
// comes under it, overview or status bar.
.toast-anchor {
    position: relative;
    height: 0;
    z-index: 60;
}

.toasts {
    position: absolute;
    bottom: 12px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    pointer-events: none;
}

.toast {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 36px;
    padding: 4px 14px;
    font-size: var(--fs-md);
    white-space: nowrap;
    color: var(--app-text);
    background: var(--app-surface-high);
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
    pointer-events: auto;
}

#undo-delete-bar {
    padding-right: 6px;

    .undo-text {
        max-width: 320px;
        overflow: hidden;
        text-overflow: ellipsis;
        color: var(--app-text-muted);

        em { font-style: normal; font-weight: 600; color: var(--app-text); }
    }
}

// ── Overview and status bar ───────────────────────────────────────────────────
#timeline-overview {
    flex-shrink: 0;
    height: 80px;
    border-top: 1px solid var(--app-border);
}

#timeline-status {
    position: relative;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 16px;
    height: 36px;
    padding: 0 6px 0 12px;
    font-size: var(--fs-sm);
    color: var(--app-text-muted);
    background: var(--app-surface);
    border-top: 1px solid var(--app-border);
    user-select: none;
}

.st-year {
    display: flex;
    align-items: center;
    gap: 6px;

    input {
        width: 96px;
        height: 22px;
        padding: 0 6px;
        font-size: var(--fs-sm);
        font-variant-numeric: tabular-nums;
    }
}

.st-fill { flex: 1; }
.st-fps { font-variant-numeric: tabular-nums; }

// Dead centre of the bar whatever sits at its ends.
.st-new { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }
.st-search { color: var(--app-text-muted); }
// Lit while the search panel is up, in the theme's "tool active" colour.
.st-search.on { color: var(--app-tool-active-color); background: color-mix(in srgb, var(--app-tool-active-border) 14%, transparent); }

.st-zoom {
    display: flex;
    align-items: center;
    gap: 2px;
}

.st-lod {
    min-width: 72px;
    text-align: center;
    color: var(--app-text);
}

.picture-lightbox-backdrop {
    position: fixed;
    inset: 0;
    background: #000000cc;
    z-index: var(--z-lightbox);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: zoom-out;
}

.picture-lightbox-img {
    max-width: 90vw;
    max-height: 90vh;
    object-fit: contain;
    border-radius: 6px;
    box-shadow: 0 8px 60px #00000099;
    cursor: default;
}
</style>

<style lang="scss">
// Not scoped: teleported to the body. placeTip puts it by the pointer and on screen.
.mini-hover-tooltip {
    position: fixed;
    z-index: var(--z-menu);
    padding: 4px 8px;
    font-size: var(--fs-sm);
    white-space: nowrap;
    color: var(--app-text);
    background: var(--app-surface-high);
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-sm);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
    pointer-events: none;
}
</style>
