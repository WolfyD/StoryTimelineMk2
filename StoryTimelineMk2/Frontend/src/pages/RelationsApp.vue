<script setup lang="ts">
/**
 * BL-73 / BL-76 / BL-77: the relations window. Seven views over the same web — a force graph with
 * its knots pulled apart, an adjacency grid, a genogram, an arc along the birth years, factions in
 * boxes, a chord circle and the chain between two people — sharing one Konva stage, one selection
 * and one set of node drawings.
 */
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { BackendAPI } from '@/bridge/api'
import { failureReporter } from '@/utils/failureReporter'
import WindowTitleBar from '@/components/WindowTitleBar.vue'
import HoverTip from '@/components/HoverTip.vue'
import RelationsSidebar, { type Mode } from '@/components/RelationsSidebar.vue'
import { keepOnScreen, noNativeMenu } from '@/utils/modal'
import { useSideWidth } from '@/composables/useSideWidth'
import { relationLabel, relationOtherId } from '@/utils/characterRelations'
import * as G from '@/utils/relationsGraph'
import * as L from '@/utils/relationsLayouts'
import { shotFit, pngOf, copyPng, downloadPng, type ShotBack } from '@/utils/imageExport'
import {
    PhTreeStructure, PhMagnifyingGlass, PhPushPinSlash, PhPath, PhCrosshair,
    PhFrameCorners, PhCopy, PhDownloadSimple, PhSlidersHorizontal,
} from '@phosphor-icons/vue'
import type { CharacterItem, CharacterRelationship, RelationshipType } from '@/types/models'
import { loadGroupColours } from '@/utils/timelinePrefs'
import {
    factionsOf, chordMatrix as chordMatrixOf, chordRows as chordRowsOf, chordPickLabel as chordPickLabelOf,
    type ChordBy, type ChordPick,
} from '@/utils/relationsChord'
import {
    createStage, zoomAtPointer, fitStage, markSelection, holdSelection, drawnBox,
    type RelStage, type DiscHooks,
} from '@/utils/relationsStage'
import * as V from '@/utils/relationsViews'
import { useKnotsGraph } from '@/composables/useKnotsGraph'

const params = new URLSearchParams(location.search)
// A ref, not a const: the host pre-navigates this page before it knows which timeline to show,
// so on that path the ids arrive later as a SetRelationsContext push.
const timelineId = ref(parseInt(params.get('timelineId') ?? '0', 10))
let openOnCharacterId = params.get('characterId')

const characters = ref<CharacterItem[]>([])
const relations = ref<CharacterRelationship[]>([])
const types = ref<RelationshipType[]>([])
const loading = ref(true)
const error = ref('')
/** Into the banner, and the whole exception to the log. */
const failed = failureReporter(error, 'RelationsApp')

/** BL-88: opened as the family tree window — the genogram alone, no sidebar, re-rooted by the host. */
const treeOnly = params.get('only') === 'tree'

const mode = ref<Mode>(treeOnly ? 'tree' : 'clusters')

const selectedId = ref<string | null>(null)
const treeRootId = ref<string | null>(null)
const search = ref('')
const yearOn = ref(false)
const year = ref(0)
const hiddenCategories = ref<string[]>([])
/**
 * The genogram's kind checkboxes are not the other views'. The tree is drawn from descent and
 * marriage whatever you tick, so these only decide which ties are laid *over* it — and they start
 * all off, because a chart you have to clear before you can read it is one nobody reads twice.
 *
 * Held apart from `hiddenCategories`, and listed as what to *show* rather than what to hide, for
 * two reasons: switching views must not carry the genogram's blank overlay into the knots, and an
 * empty show-list needs nothing seeded from `categories`, which does not exist until the cast
 * loads. The path finder keeps reading `visibleEdges`, so clearing the overlay here does not make
 * two people stop being related.
 */
const treeShown = ref<string[]>([])
/** The arc's spacing knob, 0–100 for the slider. See `arcLayout`. */
const arcSpread = ref(50)
/**
 * One row per generation rather than one line. Session-only, like the chain's side circles: it is
 * a way of looking at the cast for a minute, not a property of the timeline, and the two remembered
 * sliders are remembered because they are fiddled with until they are right.
 */
const arcRows = ref(false)
/** 0-100 on the sidebar slider; `KNOT_ROOM` turns it into the px per √member the sim wants. */
const knotRoom = ref(50)
/**
 * How much of their opacity the sociogram's crossing ties keep, 0–100. Starts at 100, which is
 * exactly what the view looked like before the slider existed — the crossings are the point of
 * it. On a cast where every house deals with every other the middle of the ring fills in, and
 * then turning them down is the only way to see the boxes at all.
 */
const crossFade = ref(100)
/** The chain's side circles. Off when the route is all you want to read. */
const haloOn = ref(true)
/** The chain folded into rows to fit the window, rather than run off both edges of it. */
const chainWrap = ref(false)
/** The matrix's staircase and the genogram's numbered trail. Session-only, like the arc's rows. */
const showPath = ref(false)
const pathFrom = ref('')
const pathTo = ref('')
/** An open right-click menu. `id` is who it is about, or `''` for the one about the view. */
const menu = ref<{ x: number; y: number; id: string } | null>(null)
const menuEl = ref<HTMLElement | null>(null)
// Opened at the pointer, then pulled whole into the window as drawn: right-clicked near the bottom
// or the right edge it used to hang off the screen.
watch(menu, m => { if (m) void nextTick(() => keepOnScreen(menuEl.value, m)) })
/** The template's narrowing of `menu?.id` is not worth fighting; this is the same thing, typed. */
const menuId = computed(() => menu.value?.id ?? '')
/** Said out loud for a moment after something worked, where the errors are said for longer. */
const notice = ref('')
let noticeTimer = 0
/** How wide the sidebar is, dragged by the grip beside it. */
const { width: sideWidth, startResize } = useSideWidth('relationsSideWidth')

// ── Derived ───────────────────────────────────────────────────────────────────

const charById = computed(() => new Map(characters.value.map(c => [c.Id, c])))
const typeById = computed(() => new Map(types.value.map(t => [t.Id, t])))
const relById = computed(() => new Map(relations.value.map(r => [r.Id, r])))
const knownIds = computed(() => new Set(characters.value.map(c => c.Id)))
const allEdges = computed(() => G.buildEdges(relations.value, typeById.value, knownIds.value))
const categories = computed(() => [...new Set(allEdges.value.map(e => e.category))].sort())
/** Null means "whenever" — the scrubber is opt-in, because most relations were never dated. */
const asOfYear = computed(() => (yearOn.value ? year.value : null))
const range = computed(() => G.yearRange(characters.value, relations.value))

/**
 * Every recorded tie that held in the chosen year. The year is a claim about the story, so it
 * belongs here; the kind checkboxes are about what a picture draws and do not. This is what the
 * path finder and the genogram read.
 */
const datedEdges = computed(() =>
    allEdges.value.filter(e => {
        const rel = relById.value.get(e.id)
        return !rel || G.relationActiveAt(rel, asOfYear.value)
    }),
)

/** The above, less the kinds unticked in the legend. What the views that own that legend draw. */
const visibleEdges = computed(() =>
    datedEdges.value.filter(e => !hiddenCategories.value.includes(e.category)),
)

/** The knots both the clustered layout and the grid order by — one pass over the same web. */
const clusters = computed(() => L.communities(sorted.value.map(c => c.Id), visibleEdges.value))
/**
 * The one view the sim runs in. Every other view builds its own shapes and never moves them, so
 * this doubles as "is this the view `knots.paint` paints" — there used to be a second computed
 * saying exactly that, back when Rings and Rows were also circles-and-lines.
 */
const isForce = computed(() => mode.value === 'clusters')

/** Who is in which faction, flat — the matrix groups rows by it, the sociogram draws boxes. */
const factionOf = computed(() => new Map(characters.value.map(c => [c.Id, c.Faction ?? ''])))
const factions = computed(() => factionsOf(sorted.value))
const chordBy = ref<ChordBy>('faction')
const chordPick = ref<ChordPick | null>(null)
const chordMatrix = computed(() => chordMatrixOf(chordBy.value, visibleEdges.value, categories.value, factions.value))
const chordRows = computed(() => chordRowsOf(chordPick.value, chordMatrix.value, visibleEdges.value,
    id => charById.value.get(id)?.Name ?? 'someone'))
const chordPickLabel = computed(() => chordPickLabelOf(chordPick.value, chordMatrix.value, chordRows.value.length))

const loners = computed(() => G.unconnected(characters.value, relations.value))
const sorted = computed(() => [...characters.value].sort((a, b) => a.Name.localeCompare(b.Name)))

const matches = computed(() => {
    const q = search.value.trim().toLowerCase()
    if (!q) return []
    return sorted.value.filter(c => c.Name.toLowerCase().includes(q)).slice(0, 8)
})

const selected = computed(() => (selectedId.value ? charById.value.get(selectedId.value) ?? null : null))

/** The selected character's ties, worded from their end — the review list the graph is for. */
const selectedTies = computed(() => {
    const id = selectedId.value
    if (!id) return []
    return relations.value
        .filter(r => r.Character1Id === id || r.Character2Id === id)
        .map(r => {
            const otherId = relationOtherId(r, id)
            return {
                id: r.Id,
                otherId,
                other: charById.value.get(otherId)?.Name ?? 'someone',
                label: relationLabel(r, id, typeById.value.get(r.RelationshipType), selected.value?.Gender ?? null),
                color: G.categoryColor(G.categoryOf(typeById.value.get(r.RelationshipType))),
            }
        })
})

/**
 * The route between the finder's two ends, or null. Off `datedEdges` rather than `visibleEdges`,
 * because a kind unticked to unclutter a picture is not an answer to "how are they related" — and
 * the answer said so all along: *not through the relations recorded here*. The genogram made the
 * gap plain. Its legend edits `treeShown` and shows `hiddenCategories` nowhere, so a list left
 * behind in another view reported a married couple, drawn side by side with their children under
 * them, as unconnected.
 *
 * One search rather than one per reader: the sentence, the trail and the chain view all want the
 * same route, and a BFS over a few hundred people is not free to run three times a frame.
 */
const pathFound = computed(() =>
    pathFrom.value && pathTo.value && pathFrom.value !== pathTo.value
        ? G.shortestPath(datedEdges.value, pathFrom.value, pathTo.value)
        : null,
)

const pathText = computed(() => {
    if (!pathFrom.value || !pathTo.value) return ''
    if (pathFrom.value === pathTo.value) return 'Pick two different characters.'
    if (!pathFound.value) return 'Nothing connects them — not through the relations recorded here.'
    return G.describePath(pathFound.value, relById.value, charById.value, typeById.value)
})

/** The route between the two ends in order, ends included. Empty when there is none. */
const pathRoute = computed(() => pathFound.value?.nodes ?? [])

/** The nodes on the path, so the stage can trace it. Empty when there is no route. */
const pathNodes = computed(() => new Set(pathRoute.value))

// ── Loading ───────────────────────────────────────────────────────────────────

/**
 * Faction colours set by hand in the map's Who is where window, so a faction is one colour in both.
 * ponytail: read when the window loads; one changed while it is open shows at the next open.
 */
const groupColours = ref<Record<string, string>>({})

async function load() {
    loading.value = true
    error.value = ''
    try {
        const data = await BackendAPI.GetTimelineRelations(timelineId.value)
        characters.value = data?.Characters ?? []
        relations.value = data?.Relations ?? []
        types.value = data?.Types ?? []

        const first = characters.value[0]?.Id ?? null
        selectedId.value = openOnCharacterId ?? first
        treeRootId.value = selectedId.value
        pathFrom.value = selectedId.value ?? ''

        const span = range.value
        if (span) year.value = span.max
        await knots.loadPinned()
        // Reads in a row rather than one `Promise.all`: they are settings, not the cast, and the
        // window is already drawn by the time any of them land.
        arcSpread.value = await arcSpreadPref.load()
        knotRoom.value = await knotRoomPref.load()
        crossFade.value = await crossFadePref.load()
        groupColours.value = await loadGroupColours(timelineId.value)
    } catch (ex) {
        failed('Could not load the relations', ex)
    } finally {
        loading.value = false
    }
    await nextTick()
    mountStage()
    rebuild()
}

/**
 * The pre-warmed path: the page was navigated with no query string, so the host pushes the ids
 * once the window is actually asked for. Mirrors SetCharactersContext on the characters window.
 */
const stopContextListener = BackendAPI.onHostMessage(msg => {
    // FocusCharacter is broadcast for the relations window; the family tree has its own push.
    if (msg?.action === (treeOnly ? 'SetTreeRoot' : 'FocusCharacter')) {
        const id = msg.payload?.CharacterId as string | undefined
        if (id) focusCharacter(id)
        return
    }
    if (msg?.action !== 'SetRelationsContext') return
    timelineId.value = msg.payload.timelineId
    openOnCharacterId = msg.payload.characterId ?? null
    // The pre-warmed URL carries no ids, so without this F5 would land on an empty window.
    history.replaceState(null, '', `?timelineId=${timelineId.value}`
        + (openOnCharacterId ? `&characterId=${encodeURIComponent(openOnCharacterId)}` : ''))
    load()
})

onMounted(() => { if (timelineId.value) load() })

// ── Remembered sliders ────────────────────────────────────────────────────────

/**
 * A slider the window remembers, per timeline. Both of them are 0-100 numbers nobody would open a
 * dialog over, so a failed read starts in the middle and only a failed *write* is worth saying
 * out loud — losing a setting you deliberately moved is the one you would notice.
 */
function rememberedSlider(key: string, what: string, fallback = 50) {
    let timer = 0
    /** What is stored, so putting it back on opening, or moving away and back inside the wait,
     *  writes nothing. After a failed read it is the fallback, so that is not written over the
     *  setting that could not be read either. */
    let stored = fallback
    return {
        async load(): Promise<number> {
            try {
                const res = await BackendAPI.GetMiscSetting(key, timelineId.value)
                const n = res?.value ? Number(res.value) : NaN
                stored = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : fallback
            } catch (ex) {
                // Same reasoning as the pinned positions: a forgotten slider is not a dialog.
                failed(`Could not read the ${what}, so it starts at ${fallback}`, ex)
                stored = fallback
            }
            return stored
        },
        saveSoon(value: number) {
            window.clearTimeout(timer)
            if (value === stored) return
            timer = window.setTimeout(() => {
                BackendAPI.SetMiscSetting(key, String(value), timelineId.value).then(() => { stored = value }).catch(ex => {
                    failed(`Could not remember the ${what}`, ex)
                })
            }, 600)
        },
    }
}

const arcSpreadPref = rememberedSlider('relations_arc_spread', 'spread')
const crossFadePref = rememberedSlider('relations_cross_fade', 'crossing ties', 100)
const knotRoomPref = rememberedSlider('relations_knot_room', 'knot distance')

function unpinAll() {
    menu.value = null
    knots.unpinAll()
}

// ── The stage ─────────────────────────────────────────────────────────────────

const stageHost = ref<HTMLDivElement | null>(null)
/** The stage, once the cast has loaded and there is a host to put it in. */
let rs: RelStage | null = null
/** True once the current gesture has moved the view, so the click that ends it picks nothing. */
let panned = false
/**
 * Set when the selection came from opening a context menu rather than from a click, so the watcher
 * can ring the character without moving the picture. Cleared on every `mousedown`, which always
 * comes before both the menu and the click that would read it.
 */
let menuPick = false
let observer: ResizeObserver | null = null

/** What a click, a right-click or a drag on somebody's disc means in this window. */
const discHooks: DiscHooks = {
    selected: () => selectedId.value,
    click(id) {
        menu.value = null
        selectedId.value = id
        // In the tree a click is a re-root: there is no dimming there, and "show me their
        // family" is the only thing clicking a relative could sensibly mean.
        if (mode.value === 'tree') treeRootId.value = id
    },
    open: id => openInCharacters(id),
    menu(id, x, y) {
        // Ringed, so you can see whose menu this is; the watcher does the rest of a selection —
        // re-laying out and re-fitting three of the views — and a picture that re-fits under an
        // open menu walks the character out from under the cursor that picked them.
        menuPick = true
        selectedId.value = id
        menu.value = { x, y, id }
    },
    grab: () => knots.grab(),
    drop: (id, x, y) => knots.drop(id, x, y),
}

function mountStage() {
    const host = stageHost.value
    if (!host || rs) return
    rs = createStage(host, discHooks)
    const { stage, layer } = rs
    // The size the panel quotes is read off the layer, which changes extent without telling
    // anyone — switch view or move the year with the panel open and the number would be the one
    // from before. Guarded, so it costs nothing at all while the panel is shut.
    layer.on('draw', () => { if (shotOpen.value) refreshShotDims() })

    stage.on('wheel', e => {
        e.evt.preventDefault()
        zoomAtPointer(stage, e.evt.deltaY)
    })
    // A pan that starts on the grid ends in a click on the grid, and picking a pair out of the
    // matrix every time you shove the view sideways would make it unusable. Konva bubbles the
    // stage's own drag, so one flag at the top catches every pan however it started.
    stage.on('contextmenu', e => {
        // A character's own handler stops the bubble, so anything reaching here is the backdrop:
        // the grid, a faction box, the empty dark. The menu that belongs to those is the view's.
        e.evt.preventDefault()
        menu.value = { x: e.evt.clientX, y: e.evt.clientY, id: '' }
    })
    stage.on('mousedown touchstart', () => { panned = false; menuPick = false; shotOpen.value = false })
    stage.on('dragmove', () => { panned = true })
    stage.on('click tap', e => {
        if (e.target === stage) {
            selectedId.value = null
            chordPick.value = null
        }
        menu.value = null
    })

    observer = new ResizeObserver(() => {
        if (!host.clientWidth) return
        stage.width(host.clientWidth)
        stage.height(host.clientHeight)
        stage.batchDraw()
    })
    observer.observe(host)
}

onBeforeUnmount(() => {
    stopContextListener()
    observer?.disconnect()
    rs?.stage.destroy()
})

// ── The knots ─────────────────────────────────────────────────────────────────

const knots = useKnotsGraph({
    stage: () => rs, active: () => isForce.value, timelineId, characters, allEdges, visibleEdges,
    clusters, selectedId, asOfYear, pathNodes, knotRoom, failed,
})

// ── The laid-out views ───────────────────────────────────────────────────────

/** Set by the genogram: true when the root has nobody recorded round them. */
const treeEmpty = ref(false)

/** What the six laid-out views read off the page, and the few they write back. */
const views: V.RelViews = {
    characters, relations, sorted, charById, relById, typeById, visibleEdges, datedEdges, clusters,
    factionOf, factions, selectedId, treeRootId, pathFrom, pathTo, pathFound, pathRoute, pathText,
    showPath, treeShown, asOfYear, arcSpread, arcRows, crossFade, chordMatrix, chordPick,
    groupColours, haloOn, chainWrap, treeEmpty,
    panned: () => panned,
}

/** Every laid-out view starts the same way: the sim stopped and nobody left in it. */
function draw(build: (s: RelStage, v: V.RelViews) => void) {
    if (!rs) return
    knots.stop()
    build(rs, views)
}
const buildMatrix = () => draw(V.buildMatrix)
const buildTree = () => draw(V.buildTree)
const buildArc = () => draw(V.buildArc)
const buildSociogram = () => draw(V.buildSociogram)
const buildChord = () => draw(V.buildChord)
const buildChain = () => draw(V.buildChain)

// ── Wiring ────────────────────────────────────────────────────────────────────

function rebuild() {
    if (!rs) return
    // The views that draw their own shapes never reach `paintHulls`, so the blobs have to be put
    // away here or a switch to the chord leaves last knot's backdrop sitting under it.
    rs.hulls.visible(mode.value === 'clusters')
    if (isForce.value) knots.build()
    else if (mode.value === 'tree') buildTree()
    else if (mode.value === 'matrix') buildMatrix()
    else if (mode.value === 'arc') buildArc()
    else if (mode.value === 'sociogram') buildSociogram()
    else if (mode.value === 'chord') buildChord()
    else buildChain()
    // Not in the knots: the sim goes on moving everyone for a second or two after a build, so a
    // hold there would aim at where somebody was rather than where they are about to be.
    if (!isForce.value) holdSelection(rs, selectedId.value)
}

watch(mode, () => {
    // What was picked out on the circle means nothing in any other view, and the groups may not
    // even be the same ones when you come back to it.
    chordPick.value = null
    rebuild()
})
// Declared before the rebuild below so it runs first in the same flush: switching what goes
// round the circle drops the pick, and the two changes then redraw once between them.
watch(chordBy, () => { chordPick.value = null })
watch([chordBy, chordPick], () => { if (mode.value === 'chord') buildChord() })
watch(treeRootId, () => { if (mode.value === 'tree') buildTree() })
watch(haloOn, () => { if (mode.value === 'chain') buildChain() })
watch(chainWrap, () => { if (mode.value === 'chain') buildChain() })
watch(arcRows, () => { if (mode.value === 'arc') buildArc() })
watch(showPath, () => {
    if (mode.value === 'matrix') buildMatrix()
    else if (mode.value === 'tree') buildTree()
})
watch(selectedId, () => {
    if (!rs) return
    // A right-click rings them and stops there. Everything below moves the picture one way or
    // another, and only a left click is allowed to do that.
    if (menuPick) {
        markSelection(rs, selectedId.value)
        rs.layer.batchDraw()
        return
    }
    // The matrix bands their row, and the arc and the sociogram light their threads alone: those
    // three lay out again. The knots only change what is lit.
    if (mode.value === 'matrix' || mode.value === 'arc' || mode.value === 'sociogram') rebuild()
    else if (isForce.value) knots.paint()
    markSelection(rs, selectedId.value)
    if (!isForce.value) holdSelection(rs, selectedId.value)
    rs.layer.batchDraw()
})

watch(arcSpread, () => {
    if (mode.value === 'arc') buildArc()
    arcSpreadPref.saveSoon(arcSpread.value)
})
watch(crossFade, () => {
    if (mode.value === 'sociogram') buildSociogram()
    crossFadePref.saveSoon(crossFade.value)
})
watch(knotRoom, () => {
    knotRoomPref.saveSoon(knotRoom.value)
    if (mode.value !== 'clusters') return
    // Reheat rather than rebuild: the knots have not changed, only how much room they want and
    // how much slack the ties between them get — `stepForces` reads both off `clusterRoom` — and
    // rebuilding would throw away a layout the writer may have spent a while dragging into shape.
    // The picture changes size, so it has to be re-framed while it moves and again when it stops.
    knots.refit()
})
watch([asOfYear, hiddenCategories, treeShown, pathNodes], () => {
    if (mode.value === 'matrix') buildMatrix()
    // The genogram draws the overlaid ties and the death crosses itself, so a year or a hidden
    // category changes the picture rather than only what is lit. The arc's bows likewise.
    else if (mode.value === 'tree') buildTree()
    else if (mode.value === 'arc') buildArc()
    else if (mode.value === 'sociogram') buildSociogram()
    // Hiding a kind or scrubbing the year changes what the ribbons are counting, and on a big
    // enough change a group can lose every tie it had, so the pick goes with it.
    else if (mode.value === 'chord') { chordPick.value = null; buildChord() }
    // `pathNodes` is in the list above, so picking either end redraws the chain from here.
    else if (mode.value === 'chain') buildChain()
    // A nudge, not a kick: dragging the year scrubber would otherwise reheat the sim every frame
    // and the layout would never stand still long enough to read.
    else if (isForce.value) { knots.paint(); knots.kick(0.4) }
}, { deep: true })

function toggleCategory(category: string) {
    // The genogram lists what to show and every other view lists what to hide, so the same
    // checkbox moves the same name into or out of whichever list is behind it.
    const list = mode.value === 'tree' ? treeShown : hiddenCategories
    const at = list.value.indexOf(category)
    if (at === -1) list.value.push(category)
    else list.value.splice(at, 1)
}

/** Search or sidebar click: select them and bring them to the middle of the stage. */
function focusCharacter(id: string) {
    selectedId.value = id
    search.value = ''
    if (mode.value === 'tree') {
        treeRootId.value = id
        return
    }
    // The grid has no middle to bring anyone to; selecting them lights their row and column.
    if (mode.value === 'matrix') return
    // The sim only exists in the knots. Everywhere else the shape that got drawn knows where it
    // went, which is the same answer — and the only one the laid-out views have.
    const spot = knots.spot(id) ?? rs?.shapes.get(id)?.position()
    if (!rs || !spot) return
    const { stage } = rs
    const scale = stage.scaleX()
    stage.position({ x: stage.width() / 2 - spot.x * scale, y: stage.height() / 2 - spot.y * scale })
    stage.batchDraw()
}

function resetView() {
    if (!rs) return
    rs.stage.scale({ x: 1, y: 1 })
    rs.stage.position({ x: 0, y: 0 })
    rs.stage.batchDraw()
}

/**
 * Zoom and pan until everything drawn is on screen — which is not what *Reset view* does, and is
 * usually what you wanted. Asks the layer what it actually drew rather than the layout what it
 * meant to, so it is right in every view without knowing which one is up.
 */
function fitToWindow() {
    menu.value = null
    if (!rs) return
    const r = drawnBox(rs)
    if (!r.width || !r.height) return
    fitStage(rs, r.x - 20, r.y - 20, r.x + r.width + 20, r.y + r.height + 20)
}

/** Right-click → Relation A/B: fill one end of the finder without hunting through the dropdown. */
function relationSlot(slot: 'a' | 'b', id: string) {
    menu.value = null
    if (slot === 'a') pathFrom.value = id
    else pathTo.value = id
}

function say(what: string) {
    notice.value = what
    window.clearTimeout(noticeTimer)
    noticeTimer = window.setTimeout(() => { notice.value = '' }, 2500)
}

const SHOT_BACKS: { id: ShotBack; label: string }[] = [
    { id: 'plain', label: 'Plain' },
    { id: 'lines', label: 'Ruled paper' },
    { id: 'dots', label: 'Dotted paper' },
    { id: 'none', label: 'Transparent' },
]

/** How the picture comes out. Session-only, like the rest of this window's knobs, and shared by
 *  Copy and Save — the two are the same picture going to two places. */
const shotBack = ref<ShotBack>('plain')
const shotScale = ref(2)
const shotOpen = ref(false)
const shotDims = ref('')

/**
 * The crop and the ratio for the picture about to be taken. Asks the layer what it drew rather
 * than the layout what it meant to, so it is right in every view.
 */
function shotBox(want: number) {
    return shotFit(rs ? drawnBox(rs) : undefined, want)
}

/** What the next picture will measure, for the panel. Recomputed rather than watched: the layer
 *  changes size without telling anyone, so it is read when the panel opens and on every redraw
 *  while it is open. */
function refreshShotDims() {
    const fit = shotBox(shotScale.value)
    if (!fit) {
        shotDims.value = 'Nothing drawn yet.'
        return
    }
    const size = `${Math.round(fit.box.width * fit.ratio)} × ${Math.round(fit.box.height * fit.ratio)}`
    shotDims.value = fit.capped
        ? `${size} pixels — as large as a picture this size can be encoded.`
        : `${size} pixels.`
}

watch([shotScale, shotOpen], refreshShotDims)

/**
 * Everything drawn, as a PNG — not the window's worth of it you happen to be looking at. A chain
 * or a genogram runs several screens wide on a real cast, and a picture of the middle of one is
 * not a picture of it.
 */
async function stageBlob(): Promise<Blob> {
    if (!rs) throw new Error('the stage is not up yet')
    const { stage } = rs
    const fit = shotBox(shotScale.value)
    if (!fit) throw new Error('there is nothing drawn to make a picture of')
    // The crop is in the stage's own coordinates, which the zoom and the pan are part of, so they
    // come off first — and go back in the `finally`, because taking a picture of a view must not
    // move it.
    const scale = stage.scale()
    const pos = stage.position()
    let shot: HTMLCanvasElement
    try {
        stage.scale({ x: 1, y: 1 })
        stage.position({ x: 0, y: 0 })
        shot = stage.toCanvas({ ...fit.box, pixelRatio: fit.ratio })
    } finally {
        stage.scale(scale)
        stage.position(pos)
        stage.batchDraw()
    }
    return await pngOf(shot, fit.ratio, shotBack.value)
}

async function copyImage() {
    menu.value = null
    shotOpen.value = false
    try {
        await copyPng(stageBlob)
        say('Picture copied.')
    } catch (ex) {
        failed('Could not copy the picture', ex)
    }
}

async function saveImage() {
    menu.value = null
    shotOpen.value = false
    try {
        await downloadPng(stageBlob(), `relations-${mode.value}.png`)
        say('Picture saved.')
    } catch (ex) {
        failed('Could not save the picture', ex)
    }
}

function openTheirTimeline(id: string) {
    menu.value = null
    BackendAPI.OpenCharacterTimeline(timelineId.value, id)
}

function openInCharacters(id: string) {
    menu.value = null
    BackendAPI.OpenCharactersWindow(timelineId.value, id).catch(ex => {
        failed('Could not open the characters window', ex)
    })
}

function treeFrom(id: string) {
    menu.value = null
    treeRootId.value = id
    mode.value = 'tree'
}

function unpinOne(id: string) {
    menu.value = null
    knots.unpinOne(id)
}
</script>

<template>
    <div class="rel-root" @contextmenu="noNativeMenu">
        <WindowTitleBar
            :title="treeOnly ? 'Family tree' : 'Relations'"
            :subtitle="treeOnly ? (charById.get(treeRootId ?? '')?.Name ?? '') : `${characters.length}`"
            :show-maximize="true"
        />

        <div v-if="loading" class="rel-loading">Loading…</div>

        <div v-else class="rel-body">
            <RelationsSidebar
                v-if="!treeOnly"
                v-model:mode="mode"
                v-model:search="search"
                v-model:chord-by="chordBy"
                v-model:arc-spread="arcSpread"
                v-model:arc-rows="arcRows"
                v-model:knot-room="knotRoom"
                v-model:halo-on="haloOn"
                v-model:chain-wrap="chainWrap"
                v-model:cross-fade="crossFade"
                v-model:year-on="yearOn"
                v-model:year="year"
                v-model:path-from="pathFrom"
                v-model:path-to="pathTo"
                v-model:show-path="showPath"
                :style="{ flexBasis: `${sideWidth}px` }"
                :matches="matches"
                :has-factions="factions.groups.length > 0"
                :chord-pick-label="chordPickLabel"
                :chord-rows="chordRows"
                :range="range"
                :categories="categories"
                :tree-shown="treeShown"
                :hidden-categories="hiddenCategories"
                :sorted="sorted"
                :path-text="pathText"
                :selected="selected"
                :selected-ties="selectedTies"
                :loners="loners"
                @focus="focusCharacter"
                @toggle-category="toggleCategory"
                @reset-view="resetView"
                @unpin-all="unpinAll"
            />
            <div v-if="!treeOnly" class="side-grip" data-tip="Drag to resize" @pointerdown="startResize" />

            <!-- ── Stage ─────────────────────────────────────────────── -->
            <div class="rel-stage-wrap">
                <div ref="stageHost" class="rel-stage" />
                <div class="rel-shots">
                    <button aria-label="Copy the picture to the clipboard" data-tip="Copy the picture to the clipboard" @click="copyImage">
                        <PhCopy :size="15" />
                    </button>
                    <button aria-label="Save the picture as a PNG" data-tip="Save the picture as a PNG" @click="saveImage">
                        <PhDownloadSimple :size="15" />
                    </button>
                    <button
                        :class="{ on: shotOpen }"
                        aria-label="How the picture comes out"
                        data-tip="How the picture comes out"
                        @click="shotOpen = !shotOpen"
                    >
                        <PhSlidersHorizontal :size="15" />
                    </button>
                </div>
                <div v-if="shotOpen" class="rel-shot-opts">
                    <p class="rel-shot-head">Behind the picture</p>
                    <label v-for="b in SHOT_BACKS" :key="b.id" class="rel-check">
                        <input v-model="shotBack" type="radio" :value="b.id" />
                        {{ b.label }}
                    </label>
                    <p class="rel-shot-head">Size</p>
                    <div class="rel-shot-row">
                        <button
                            v-for="s in [1, 2, 4]"
                            :key="s"
                            class="rel-btn"
                            :class="{ on: shotScale === s }"
                            @click="shotScale = s"
                        >{{ s }}×</button>
                    </div>
                    <p class="rel-hint">Everything drawn, not just what is on screen. {{ shotDims }}</p>
                </div>
                <p v-if="mode === 'tree' && treeEmpty" class="rel-overlay">
                    No parents or children recorded for this character yet — add a
                    <b>parent</b> or <b>spouse</b> relation and the tree fills in.
                </p>
                <p v-else-if="!characters.length" class="rel-overlay">
                    This timeline has no characters yet.
                </p>
                <p v-if="error" class="rel-error">{{ error }}</p>
                <p v-else-if="notice" class="rel-notice">{{ notice }}</p>
            </div>
        </div>

        <!-- ── Right-click menu ──────────────────────────────────────── -->
        <div v-if="menu" ref="menuEl" class="rel-menu" :style="{ left: `${menu.x}px`, top: `${menu.y}px` }">
            <template v-if="menuId">
                <button @click="openTheirTimeline(menuId)">
                    <PhCrosshair :size="14" /> Their timeline
                </button>
                <button @click="openInCharacters(menuId)">
                    <PhMagnifyingGlass :size="14" /> Open in characters
                </button>
                <button @click="treeFrom(menuId)">
                    <PhTreeStructure :size="14" /> Centre the genogram here
                </button>
                <button v-if="isForce" @click="unpinOne(menuId)">
                    <PhPushPinSlash :size="14" /> Unpin
                </button>
                <!-- Always here, in every view: the two ends of the finder are the one thing you
                     want from a character you have just spotted and may not find again. The family
                     tree window has no finder to fill. -->
                <template v-if="!treeOnly">
                    <hr />
                    <button @click="relationSlot('a', menuId)">
                        <PhPath :size="14" /> Relation A
                    </button>
                    <button @click="relationSlot('b', menuId)">
                        <PhPath :size="14" /> Relation B
                    </button>
                </template>
            </template>
            <template v-else>
                <button @click="fitToWindow"><PhFrameCorners :size="14" /> Fit to window</button>
                <button v-if="isForce" @click="unpinAll">
                    <PhPushPinSlash :size="14" /> Unpin all
                </button>
            </template>
        </div>
        <div v-if="menu" class="rel-menu-backdrop" @click="menu = null" @contextmenu.prevent="menu = null" />
        <HoverTip />
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/relationsShared';

.rel-root {
    display: flex;
    flex-direction: column;
    height: 100vh;
    background: var(--app-bg, #0f172a);
    color: var(--app-text, #e2e8f0);
    font-size: 0.82rem;
    overflow: hidden;
}

.rel-loading {
    flex: 1;
    display: grid;
    place-items: center;
    color: var(--app-text-dim, #64748b);
}

.rel-body {
    flex: 1;
    display: flex;
    min-height: 0;
}

.rel-stage-wrap {
    position: relative;
    flex: 1;
    min-width: 0;
}

.rel-stage {
    position: absolute;
    inset: 0;
}

.rel-overlay {
    position: absolute;
    left: 50%;
    top: 22%;
    transform: translateX(-50%);
    max-width: 380px;
    margin: 0;
    text-align: center;
    font-size: 0.8rem;
    line-height: 1.5;
    color: var(--app-text-dim, #64748b);
    pointer-events: none;

    b { color: var(--app-text-muted, #94a3b8); }
}

.rel-error,
.rel-notice {
    position: absolute;
    left: 14px;
    bottom: 12px;
    margin: 0;
    padding: 6px 10px;
    border-radius: var(--app-radius-sm, 4px);
    background: rgba(15, 23, 42, 0.92);
    font-size: 0.76rem;
    color: #f87171;
}

.rel-notice {
    color: var(--app-text-dim, #94a3b8);
}

// Where the native menu's "Save image as…" used to live, near enough. Top right rather than
// bottom, because the bottom left corner is already the error's and the views fill from there.
.rel-shots {
    position: absolute;
    top: 10px;
    right: 12px;
    display: flex;
    gap: 4px;

    button {
        display: grid;
        place-items: center;
        width: 28px;
        height: 28px;
        padding: 0;
        border: 1px solid var(--app-border, #1e293b);
        border-radius: var(--app-radius-sm, 4px);
        background: rgba(15, 23, 42, 0.82);
        color: var(--app-text-dim, #94a3b8);
        cursor: pointer;

        &:hover,
        &.on {
            color: var(--app-text, #e2e8f0);
            border-color: var(--app-accent, #6366f1);
        }
    }
}

// Under the buttons it belongs to. Over the stage rather than in the sidebar, because it is about
// the picture that is there and you close it again as soon as you have taken one.
.rel-shot-opts {
    position: absolute;
    top: 44px;
    right: 12px;
    z-index: 5;
    width: 196px;
    padding: 9px 11px 10px;
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: var(--app-radius-sm, 4px);
    background: var(--app-surface, #0c1524);
    box-shadow: 0 10px 30px -8px rgba(0, 0, 0, 0.7);

    .rel-check { margin: 3px 0; }
    .rel-hint { margin-top: 8px; }
}

.rel-shot-head {
    margin: 9px 0 4px;
    color: var(--app-text-muted, #94a3b8);
    font-size: 0.68rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;

    &:first-child { margin-top: 0; }
}

.rel-shot-row {
    display: flex;
    gap: 4px;

    button {
        flex: 1;
        justify-content: center;
    }
}

.rel-menu {
    position: fixed;
    z-index: var(--z-menu, 9999);
    display: flex;
    flex-direction: column;
    min-width: 190px;
    padding: 4px;
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: var(--app-radius-sm, 4px);
    background: var(--app-surface, #0c1524);
    box-shadow: 0 10px 30px -8px rgba(0, 0, 0, 0.7);

    button {
        display: flex;
        align-items: center;
        gap: 7px;
        padding: 5px 8px;
        border: none;
        border-radius: var(--app-radius-sm, 4px);
        background: transparent;
        color: var(--app-text, #e2e8f0);
        font: inherit;
        font-size: 0.78rem;
        text-align: left;
        cursor: pointer;

        &:hover { background: var(--app-surface-high, #1e2b44); }
    }

    hr {
        margin: 4px 6px;
        border: none;
        border-top: 1px solid var(--app-border, #2d3a56);
    }
}

.rel-menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-menu-backdrop, 9998);
}
</style>
