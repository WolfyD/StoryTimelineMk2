import { onScopeDispose, type Ref } from 'vue'
import Konva from 'konva'
import { BackendAPI } from '@/bridge/api'
import * as G from '@/utils/relationsGraph'
import * as L from '@/utils/relationsLayouts'
import { plural } from '@/utils/plural'
import { clearStage, buildNode, fitStage, type RelStage } from '@/utils/relationsStage'
import type { CharacterItem } from '@/types/models'

type R<T> = Readonly<Ref<T>>

/** What the knots read off the relations window. */
export interface KnotsInput {
    /** The stage, once there is one. */
    stage: () => RelStage | null
    /** True while the knots are the view up: the sim only runs then. */
    active: () => boolean
    timelineId: R<number>
    characters: R<CharacterItem[]>
    allEdges: R<G.GraphEdge[]>
    visibleEdges: R<G.GraphEdge[]>
    clusters: R<Map<string, number>>
    selectedId: R<string | null>
    asOfYear: R<number | null>
    pathNodes: R<Set<string>>
    /** The sidebar's 0–100 knot distance. */
    knotRoom: R<number>
    /** Into the banner, and the whole exception to the log. */
    failed: (what: string, ex: unknown) => void
}

// A dragged node stays put, and staying put is only worth anything if it survives the window.
// misc_settings already keys on (key, timeline_id), so this needs no table of its own.
const POSITIONS_KEY = 'relations_positions'

/** A knot of one is a stray, not a group; a blob drawn round a lone character is just noise. */
const HULL_MIN = 2
const HULL_FILL = 0.16
const HULL_LABEL = 0.78

/**
 * The relations window's Knots view: the force sim that pulls the knots apart, the blobs behind
 * them, and the positions the writer pinned by dragging somebody. Every other view is laid out
 * once by relationsViews; this is the one that moves.
 */
export function useKnotsGraph(k: KnotsInput) {
    let pinned: Record<string, { x: number; y: number }> = {}
    let saveTimer = 0
    let simNodes: G.SimNode[] = []
    let raf = 0
    /** How hot the sim is. A kick reheats it; every tick cools it, and at ALPHA_MIN it stops. */
    let alpha = 1
    /** Fit the view once the sim first settles — knots shoved apart can end up wider than the stage. */
    let fitOnSettle = false
    /** What the knots were last built for, so they are only rebuilt when they actually change. */
    let hullSig = ''

    async function loadPinned() {
        try {
            const res = await BackendAPI.GetMiscSetting(POSITIONS_KEY, k.timelineId.value)
            const parsed = res?.value ? JSON.parse(res.value) : null
            pinned = parsed && typeof parsed === 'object' ? parsed : {}
        } catch (ex) {
            // A lost layout is not worth an error dialog over the window it was opening: the banner.
            k.failed('Could not read where you put them, so they start loose', ex)
            pinned = {}
        }
    }

    function savePinnedSoon() {
        window.clearTimeout(saveTimer)
        saveTimer = window.setTimeout(() => {
            BackendAPI.SetMiscSetting(POSITIONS_KEY, JSON.stringify(pinned), k.timelineId.value).catch(ex => {
                k.failed('Could not remember where you put them', ex)
            })
        }, 600)
    }

    function build() {
        const rs = k.stage()
        if (!rs) return
        clearStage(rs)
        hullSig = ''

        const width = rs.stage.width()
        const height = rs.stage.height()
        const ids = k.characters.value.map(c => c.Id)
        simNodes = L.clusterSeed(ids, k.clusters.value, width, height)
        for (const n of simNodes) {
            const saved = pinned[n.id]
            if (!saved) continue
            n.x = saved.x
            n.y = saved.y
            n.pinned = true
        }

        for (const e of k.allEdges.value) {
            rs.links.add(new Konva.Line({
                name: `edge-${e.id}`,
                points: [0, 0, 0, 0],
                stroke: G.categoryColor(e.category),
                strokeWidth: G.edgeWidth(e.strength),
                dash: G.edgeDash(e.modifier),
            }))
        }
        for (const c of k.characters.value) {
            const group = buildNode(rs, c, true)
            rs.shapes.set(c.Id, group)
            rs.nodes.add(group)
        }
        paint()
        // Only on the way in. The fit then runs every frame until the sim stops, and grabbing anybody
        // cancels it, so the view never moves under a hand that is dragging somebody about.
        fitOnSettle = true
        kick()
    }

    /** Reheats the sim; called whenever something moved or the set of edges changed. */
    function kick(heat = 1) {
        if (!k.active() || !k.stage()) return
        alpha = Math.max(alpha, heat)
        cancelAnimationFrame(raf)
        raf = requestAnimationFrame(tick)
    }

    function tick() {
        const rs = k.stage()
        if (!rs || !k.active()) return
        const moved = G.stepForces(simNodes, k.visibleEdges.value, {
            width: rs.stage.width(),
            height: rs.stage.height(),
            clusterOf: k.clusters.value,
            clusterRoom: L.knotRoomPx(k.knotRoom.value),
            alpha,
        })
        alpha *= G.ALPHA_DECAY
        paint()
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

    function paint() {
        const rs = k.stage()
        if (!rs || !k.active()) return
        const byId = new Map(simNodes.map(n => [n.id, n]))
        paintHulls(rs, byId)
        // Dimming belongs to the views that move: in a fixed layout the shape is the answer, and
        // greying out everyone but one person hides it. There the selection gets a ring instead.
        const selectedId = k.selectedId.value
        const focus = selectedId ? G.oneHop(k.visibleEdges.value, selectedId) : null
        const shown = new Set(k.visibleEdges.value.map(e => e.id))
        const path = k.pathNodes.value

        for (const e of k.allEdges.value) {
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

        for (const c of k.characters.value) {
            const group = rs.shapes.get(c.Id)
            const node = byId.get(c.Id)
            if (!group || !node) continue
            group.position({ x: node.x, y: node.y })
            const state = G.lifeStateAt(c, k.asOfYear.value)
            const dim = focus ? !focus.has(c.Id) : false
            // Not born yet is a stronger statement than dead: one is "not here", the other "was".
            const life = state === 'unborn' ? 0.12 : state === 'dead' ? 0.45 : 1
            group.opacity(path.size && !path.has(c.Id) ? 0.15 : dim ? 0.18 : life)
            group.findOne<Konva.Circle>('Circle')?.strokeWidth(c.Id === selectedId ? 5 : 2.5)
        }
        rs.layer.batchDraw()
    }

    /**
     * The soft blob behind each knot. Runs inside the sim loop, so it does as little as it can get
     * away with: the shapes are only rebuilt when the knots themselves change — which is when the
     * edges do, not when the nodes move — and every other frame is just new points on the same Line.
     */
    function paintHulls(rs: RelStage, byId: Map<string, G.SimNode>) {
        const hullGroup = rs.hulls
        hullGroup.visible(true)

        const byKnot = new Map<number, string[]>()
        for (const n of simNodes) {
            const key = k.clusters.value.get(n.id)
            if (key === undefined) continue
            const got = byKnot.get(key)
            if (got) got.push(n.id)
            else byKnot.set(key, [n.id])
        }
        const keys = [...byKnot.keys()]
            .filter(key => (byKnot.get(key)?.length ?? 0) >= HULL_MIN)
            .sort((a, b) => a - b)

        const sig = keys.map(key => `${key}:${byKnot.get(key)!.length}`).join('|')
        if (sig !== hullSig) {
            hullSig = sig
            hullGroup.destroyChildren()
            const degree = new Map<string, number>()
            for (const e of k.visibleEdges.value) {
                degree.set(e.aId, (degree.get(e.aId) ?? 0) + 1)
                degree.set(e.bId, (degree.get(e.bId) ?? 0) + 1)
            }
            for (const [i, key] of keys.entries()) {
                const ids = byKnot.get(key)!
                // Spread evenly round the wheel rather than hashed: a hash is free but it collides,
                // and two knots sitting side by side in the same dusty pink is the one thing this
                // view cannot afford. Keys are sorted, so a knot keeps its colour while you look.
                const color = `hsl(${Math.round((i / keys.length) * 360)}, 68%, 62%)`
                hullGroup.add(new Konva.Line({
                    name: `hull-${key}`,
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
                const name = k.characters.value.find(c => c.Id === lead)?.Name ?? ''
                hullGroup.add(new Konva.Text({
                    name: `hullname-${key}`,
                    text: `${name} and ${plural(ids.length - 1, 'other')}`,
                    fontSize: 13,
                    fontStyle: '600',
                    fill: color,
                    opacity: HULL_LABEL,
                    listening: false,
                }))
            }
        }

        for (const key of keys) {
            const line = hullGroup.findOne<Konva.Line>(`.hull-${key}`)
            if (!line) continue
            const pts: { x: number; y: number }[] = []
            for (const id of byKnot.get(key)!) {
                const n = byId.get(id)
                if (n) pts.push({ x: n.x, y: n.y })
            }
            if (!pts.length) continue
            const hull = L.convexHull(pts)
            line.points(hull.flatMap(p => [p.x, p.y]))
            // Two people make a capsule, not a polygon — closing it would double the line back.
            line.closed(hull.length >= 3)
            const label = hullGroup.findOne<Konva.Text>(`.hullname-${key}`)
            if (!label) continue
            label.position({
                x: hull.reduce((s, p) => s + p.x, 0) / hull.length,
                y: Math.min(...hull.map(p => p.y)) - L.HULL_PAD - 20,
            })
            label.offsetX(label.width() / 2)
        }
    }

    /** Another view is going up: the sim stops and nobody is left in it. */
    function stop() {
        cancelAnimationFrame(raf)
        raf = 0
        simNodes = []
    }

    onScopeDispose(() => {
        window.clearTimeout(saveTimer)
        cancelAnimationFrame(raf)
    })

    return {
        loadPinned,
        build,
        kick,
        paint,
        stop,
        /** Where somebody is in the sim, if the knots are up. */
        spot: (id: string) => simNodes.find(n => n.id === id),
        // Grabbing somebody ends the opening fit. The view is not allowed to move under the hand that
        // is moving somebody in it, and the fit now runs every frame rather than once at the end.
        grab() { fitOnSettle = false },
        /** Somebody let go of: they stay there, here and the next time the window opens. */
        drop(id: string, x: number, y: number) {
            const node = simNodes.find(n => n.id === id)
            if (!node) return
            node.x = x
            node.y = y
            node.pinned = true
            pinned[id] = { x, y }
            savePinnedSoon()
            kick()
        },
        /** The picture is about to change size: frame it while it moves and again when it stops. */
        refit() {
            fitOnSettle = true
            kick()
        },
        unpinAll() {
            pinned = {}
            for (const n of simNodes) n.pinned = false
            savePinnedSoon()
            kick()
        },
        unpinOne(id: string) {
            delete pinned[id]
            const node = simNodes.find(n => n.id === id)
            if (node) node.pinned = false
            savePinnedSoon()
            kick()
        },
    }
}
