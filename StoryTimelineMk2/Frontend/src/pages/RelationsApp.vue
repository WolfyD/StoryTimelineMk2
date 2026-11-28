<script setup lang="ts">
/**
 * BL-73 / BL-76 / BL-77: the relations window. Seven views over the same web — a force graph with
 * its knots pulled apart, an adjacency grid, a genogram, an arc along the birth years, factions in
 * boxes, a chord circle and the chain between two people — sharing one Konva stage, one selection
 * and one set of node drawings.
 */
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import Konva from 'konva'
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
import { plural } from '@/utils/plural'
import {
    createStage, clearStage, zoomAtPointer, buildNode, fitStage, markSelection, holdSelection, drawnBox,
    type RelStage, type DiscHooks,
} from '@/utils/relationsStage'
import * as V from '@/utils/relationsViews'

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
 * this doubles as "is this the view `paintGraph` paints" — there used to be a second computed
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
        pinned = await loadPinned()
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

// ── Pinned positions ──────────────────────────────────────────────────────────
// A dragged node stays put, and staying put is only worth anything if it survives the window.
// misc_settings already keys on (key, timeline_id), so this needs no table of its own.

const POSITIONS_KEY = 'relations_positions'
let pinned: Record<string, { x: number; y: number }> = {}
let saveTimer = 0

async function loadPinned(): Promise<Record<string, { x: number; y: number }>> {
    try {
        const res = await BackendAPI.GetMiscSetting(POSITIONS_KEY, timelineId.value)
        const parsed = res?.value ? JSON.parse(res.value) : null
        return parsed && typeof parsed === 'object' ? parsed : {}
    } catch (ex) {
        // A lost layout is not worth an error dialog over the window it was opening: the banner.
        failed('Could not read where you put them, so they start loose', ex)
        return {}
    }
}

function savePinnedSoon() {
    window.clearTimeout(saveTimer)
    saveTimer = window.setTimeout(() => {
        BackendAPI.SetMiscSetting(POSITIONS_KEY, JSON.stringify(pinned), timelineId.value).catch(ex => {
            failed('Could not remember where you put them', ex)
        })
    }, 600)
}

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
    pinned = {}
    for (const n of simNodes) n.pinned = false
    savePinnedSoon()
    kick()
}

// ── The stage ─────────────────────────────────────────────────────────────────

const stageHost = ref<HTMLDivElement | null>(null)
/** The stage, once the cast has loaded and there is a host to put it in. */
let rs: RelStage | null = null
let simNodes: G.SimNode[] = []
let raf = 0
/** How hot the sim is. A kick reheats it; every tick cools it, and at ALPHA_MIN it stops. */
let alpha = 1
/** True once the current gesture has moved the view, so the click that ends it picks nothing. */
let panned = false
/**
 * Set when the selection came from opening a context menu rather than from a click, so the watcher
 * can ring the character without moving the picture. Cleared on every `mousedown`, which always
 * comes before both the menu and the click that would read it.
 */
let menuPick = false
/** Fit the view once the sim first settles — knots shoved apart can end up wider than the stage. */
let fitOnSettle = false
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
    // Grabbing somebody ends the opening fit. The view is not allowed to move under the hand that
    // is moving somebody in it, and the fit now runs every frame rather than once at the end.
    grab() { fitOnSettle = false },
    drop(id, x, y) {
        const node = simNodes.find(n => n.id === id)
        if (!node) return
        node.x = x
        node.y = y
        node.pinned = true
        pinned[id] = { x, y }
        savePinnedSoon()
        kick()
    },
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
    window.clearTimeout(saveTimer)
    cancelAnimationFrame(raf)
    observer?.disconnect()
    rs?.stage.destroy()
})

// ── Graph mode ────────────────────────────────────────────────────────────────

function buildGraph() {
    if (!rs) return
    clearStage(rs)

    const width = rs.stage.width()
    const height = rs.stage.height()
    const ids = characters.value.map(c => c.Id)
    // Only the clusters view is a force layout, so only it gets here.
    simNodes = L.clusterSeed(ids, clusters.value, width, height)
    for (const n of simNodes) {
        const saved = pinned[n.id]
        if (!saved) continue
        n.x = saved.x
        n.y = saved.y
        n.pinned = true
    }

    for (const e of allEdges.value) {
        rs.links.add(new Konva.Line({
            name: `edge-${e.id}`,
            points: [0, 0, 0, 0],
            stroke: G.categoryColor(e.category),
            strokeWidth: G.edgeWidth(e.strength),
            dash: G.edgeDash(e.modifier),
        }))
    }
    for (const c of characters.value) {
        const group = buildNode(rs, c, true)
        rs.shapes.set(c.Id, group)
        rs.nodes.add(group)
    }
    paintGraph()
    // Only on the way in. The fit then runs every frame until the sim stops, and grabbing anybody
    // cancels it, so the view never moves under a hand that is dragging somebody about.
    fitOnSettle = mode.value === 'clusters'
    kick()
}

/** Reheats the sim; called whenever something moved or the set of edges changed. */
function kick(heat = 1) {
    if (!isForce.value || !rs) return
    alpha = Math.max(alpha, heat)
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(tick)
}

function tick() {
    if (!rs || !isForce.value) return
    const moved = G.stepForces(simNodes, visibleEdges.value, {
        width: rs.stage.width(),
        height: rs.stage.height(),
        clusterOf: mode.value === 'clusters' ? clusters.value : undefined,
        clusterRoom: L.knotRoomPx(knotRoom.value),
        alpha,
    })
    alpha *= G.ALPHA_DECAY
    paintGraph()
    // Two ways to stop. Settled: under a twentieth of a pixel a frame each, which is a total
    // across the cast, not a fixed number — at eighty nodes a fixed one asks for stillness no
    // spring sim ever reaches. Or cooled off: a big enough web never quite settles, and a layout
    // that keeps crawling is unreadable and eats the battery.
    raf = alpha > G.ALPHA_MIN && moved > simNodes.length * 0.05 ? requestAnimationFrame(tick) : 0
    if (!fitOnSettle) return
    // Keep the picture framed while it is still moving, rather than only once it stops. Fitting on
    // the settle alone made the first seconds of the window the layout flying out of view and then
    // snapping back: the fit was always right, it just arrived three seconds late. `fitStage` eases
    // the closing-in and not the widening, so nothing ever leaves the frame on the way; the last
    // call is exact and lands where the eased one had all but arrived.
    fitOnSettle = !!raf
    // Room for the blob round the outermost node and the name sitting above it.
    const pad = L.HULL_PAD + 34
    fitStage(rs,
        Math.min(...simNodes.map(n => n.x)) - pad, Math.min(...simNodes.map(n => n.y)) - pad,
        Math.max(...simNodes.map(n => n.x)) + pad, Math.max(...simNodes.map(n => n.y)) + pad,
        raf ? 0.1 : 1,
    )
}

function paintGraph() {
    if (!rs || !isForce.value) return
    const byId = new Map(simNodes.map(n => [n.id, n]))
    paintHulls(byId)
    // Dimming belongs to the views that move: in a fixed layout the shape is the answer, and
    // greying out everyone but one person hides it. There the selection gets a ring instead.
    const focus = isForce.value && selectedId.value ? G.oneHop(visibleEdges.value, selectedId.value) : null
    const shown = new Set(visibleEdges.value.map(e => e.id))
    const path = pathNodes.value

    for (const e of allEdges.value) {
        const line = rs.links.findOne<Konva.Line>(`.edge-${e.id}`)
        const a = byId.get(e.aId)
        const b = byId.get(e.bId)
        if (!line || !a || !b) continue
        const onPath = path.has(e.aId) && path.has(e.bId)
        const dim = focus ? !(focus.has(e.aId) && focus.has(e.bId)) : false
        line.points([a.x, a.y, b.x, b.y])
        line.visible(shown.has(e.id))
        line.strokeWidth(onPath ? 3.4 : G.edgeWidth(e.strength))
        line.opacity(onPath ? 1 : dim ? 0.1 : 0.55)
    }

    for (const c of characters.value) {
        const group = rs.shapes.get(c.Id)
        const node = byId.get(c.Id)
        if (!group || !node) continue
        group.position({ x: node.x, y: node.y })
        const state = G.lifeStateAt(c, asOfYear.value)
        const dim = focus ? !focus.has(c.Id) : false
        // Not born yet is a stronger statement than dead: one is "not here", the other "was".
        const life = state === 'unborn' ? 0.12 : state === 'dead' ? 0.45 : 1
        group.opacity(path.size && !path.has(c.Id) ? 0.15 : dim ? 0.18 : life)
        group.findOne<Konva.Circle>('Circle')?.strokeWidth(c.Id === selectedId.value ? 5 : 2.5)
    }
    rs.layer.batchDraw()
}

// ── Knots ─────────────────────────────────────────────────────────────────────

/** A knot of one is a stray, not a group; a blob drawn round a lone character is just noise. */
const HULL_MIN = 2
const HULL_FILL = 0.16
const HULL_LABEL = 0.78

/** What the knots were last built for, so they are only rebuilt when they actually change. */
let hullSig = ''

/**
 * The soft blob behind each knot. Runs inside the sim loop, so it does as little as it can get
 * away with: the shapes are only rebuilt when the knots themselves change — which is when the
 * edges do, not when the nodes move — and every other frame is just new points on the same Line.
 */
function paintHulls(byId: Map<string, G.SimNode>) {
    if (!rs) return
    const hullGroup = rs.hulls
    hullGroup.visible(mode.value === 'clusters')
    if (mode.value !== 'clusters') return

    const byKnot = new Map<number, string[]>()
    for (const n of simNodes) {
        const key = clusters.value.get(n.id)
        if (key === undefined) continue
        const got = byKnot.get(key)
        if (got) got.push(n.id)
        else byKnot.set(key, [n.id])
    }
    const keys = [...byKnot.keys()]
        .filter(k => (byKnot.get(k)?.length ?? 0) >= HULL_MIN)
        .sort((a, b) => a - b)

    const sig = keys.map(k => `${k}:${byKnot.get(k)!.length}`).join('|')
    if (sig !== hullSig) {
        hullSig = sig
        hullGroup.destroyChildren()
        const degree = new Map<string, number>()
        for (const e of visibleEdges.value) {
            degree.set(e.aId, (degree.get(e.aId) ?? 0) + 1)
            degree.set(e.bId, (degree.get(e.bId) ?? 0) + 1)
        }
        for (const [i, k] of keys.entries()) {
            const ids = byKnot.get(k)!
            // Spread evenly round the wheel rather than hashed: a hash is free but it collides,
            // and two knots sitting side by side in the same dusty pink is the one thing this
            // view cannot afford. Keys are sorted, so a knot keeps its colour while you look.
            const color = `hsl(${Math.round((i / keys.length) * 360)}, 68%, 62%)`
            hullGroup.add(new Konva.Line({
                name: `hull-${k}`,
                points: [0, 0],
                fill: color,
                stroke: color,
                // The stroke *is* the padding: half of it lands outside the hull, and round joins
                // and caps turn the corners over. No offsetting maths, no inflated polygon.
                strokeWidth: L.HULL_PAD * 2,
                lineJoin: 'round',
                lineCap: 'round',
                opacity: HULL_FILL,
            }))
            // Named after whoever in it has the most ties. "Knot 3" says nothing; this is usually
            // the character the rest of them are in the same knot because of.
            const lead = ids.reduce((a, b) => ((degree.get(b) ?? 0) > (degree.get(a) ?? 0) ? b : a))
            const name = characters.value.find(c => c.Id === lead)?.Name ?? ''
            hullGroup.add(new Konva.Text({
                name: `hullname-${k}`,
                text: `${name} and ${plural(ids.length - 1, 'other')}`,
                fontSize: 13,
                fontStyle: '600',
                fill: color,
                opacity: HULL_LABEL,
                listening: false,
            }))
        }
    }

    for (const k of keys) {
        const line = hullGroup.findOne<Konva.Line>(`.hull-${k}`)
        if (!line) continue
        const pts: { x: number; y: number }[] = []
        for (const id of byKnot.get(k)!) {
            const n = byId.get(id)
            if (n) pts.push({ x: n.x, y: n.y })
        }
        if (!pts.length) continue
        const hull = L.convexHull(pts)
        line.points(hull.flatMap(p => [p.x, p.y]))
        // Two people make a capsule, not a polygon — closing it would double the line back.
        line.closed(hull.length >= 3)
        const label = hullGroup.findOne<Konva.Text>(`.hullname-${k}`)
        if (!label) continue
        label.position({
            x: hull.reduce((s, p) => s + p.x, 0) / hull.length,
            y: Math.min(...hull.map(p => p.y)) - L.HULL_PAD - 20,
        })
        label.offsetX(label.width() / 2)
    }
}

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
    cancelAnimationFrame(raf)
    raf = 0
    simNodes = []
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
    hullSig = ''
    if (isForce.value) buildGraph()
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
    else if (isForce.value) paintGraph()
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
    fitOnSettle = true
    kick()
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
    else if (isForce.value) { paintGraph(); kick(0.4) }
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
    const spot = simNodes.find(n => n.id === id) ?? rs?.shapes.get(id)?.position()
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
    delete pinned[id]
    const node = simNodes.find(n => n.id === id)
    if (node) node.pinned = false
    savePinnedSoon()
    kick()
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
