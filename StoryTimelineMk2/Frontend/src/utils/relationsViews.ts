/**
 * The relations window's six laid-out views — matrix, genogram, arc, sociogram, chord and chain —
 * each drawn from scratch onto the shared stage. The knots stay with the page, because they run a
 * simulation; these place everyone once and are redrawn whenever what they show changes.
 *
 * One signature for all six: the stage, and the page's own refs. They read the refs and write back
 * only what a click on them means (a selection, a pair for the finder, a pick on the circle).
 */
import Konva from 'konva'
import type { Ref } from 'vue'
import * as G from '@/utils/relationsGraph'
import * as L from '@/utils/relationsLayouts'
import { relationLabel } from '@/utils/characterRelations'
import { inPick, type ChordMatrix, type ChordPick, type Factions } from '@/utils/relationsChord'
import {
    NODE_R, FRAME_R, clearStage, placeNode, genderFrame, deathCross, drawnBox, fitStage, fitOrHold,
    type RelStage,
} from '@/utils/relationsStage'
import type { CharacterItem, CharacterRelationship, RelationshipType } from '@/types/models'

type R<T> = Readonly<Ref<T>>

/** What the views read off the page, as the page's own refs, and the few they write. */
export interface RelViews {
    characters: R<CharacterItem[]>
    relations: R<CharacterRelationship[]>
    /** The cast by name. */
    sorted: R<CharacterItem[]>
    charById: R<Map<string, CharacterItem>>
    relById: R<Map<CharacterRelationship['Id'], CharacterRelationship>>
    typeById: R<Map<RelationshipType['Id'], RelationshipType>>
    /** The ties that held in the chosen year, less the kinds unticked in the legend. */
    visibleEdges: R<G.GraphEdge[]>
    /** The ties that held in the chosen year, whatever the legend says. */
    datedEdges: R<G.GraphEdge[]>
    clusters: R<Map<string, number>>
    factionOf: R<Map<string, string>>
    factions: R<Factions>
    selectedId: Ref<string | null>
    treeRootId: R<string | null>
    pathFrom: Ref<string>
    pathTo: Ref<string>
    pathFound: R<ReturnType<typeof G.shortestPath>>
    pathRoute: R<string[]>
    pathText: R<string>
    showPath: R<boolean>
    treeShown: R<string[]>
    asOfYear: R<number | null>
    arcSpread: R<number>
    arcRows: R<boolean>
    crossFade: R<number>
    chordMatrix: R<ChordMatrix>
    chordPick: Ref<ChordPick | null>
    groupColours: R<Record<string, string>>
    haloOn: R<boolean>
    chainWrap: R<boolean>
    /** Set by the genogram: true when the root has nobody recorded round them. */
    treeEmpty: Ref<boolean>
    /** True once the gesture that ends in this click has moved the view, so the click picks nothing. */
    panned(): boolean
}

// ── Matrix ─────────────────────────────────────────────────────────────────

const CELL = 22
/** Room for the names down the side and up the top. */
const GUTTER = 150

export function buildMatrix(s: RelStage, v: RelViews) {
    clearStage(s)

    const order = L.matrixOrder(
        v.sorted.value.map(c => c.Id), v.visibleEdges.value, v.clusters.value, v.factionOf.value,
    )
    const at = new Map(order.map((id, i) => [id, i]))
    const size = order.length * CELL

    s.links.add(new Konva.Rect({
        x: GUTTER, y: GUTTER, width: size, height: size,
        fill: '#0b1220', stroke: '#1e293b', strokeWidth: 1,
    }))
    // A line every fifth row and column, so the eye can count across a wide grid.
    for (let i = 5; i < order.length; i += 5) {
        const p = GUTTER + i * CELL
        s.links.add(new Konva.Line({ points: [p, GUTTER, p, GUTTER + size], stroke: '#1e293b' }))
        s.links.add(new Konva.Line({ points: [GUTTER, p, GUTTER + size, p], stroke: '#1e293b' }))
    }
    // The diagonal is nobody's relation with themselves; it is there to follow a row across.
    for (let i = 0; i < order.length; i++) {
        s.links.add(new Konva.Rect({
            x: GUTTER + i * CELL, y: GUTTER + i * CELL, width: CELL, height: CELL, fill: '#1e293b',
        }))
    }

    const focusAt = v.selectedId.value ? at.get(v.selectedId.value) : undefined
    if (focusAt !== undefined) {
        for (const band of [
            { x: GUTTER, y: GUTTER + focusAt * CELL, width: size, height: CELL },
            { x: GUTTER + focusAt * CELL, y: GUTTER, width: CELL, height: size },
        ]) s.links.add(new Konva.Rect({ ...band, fill: '#6366f1', opacity: 0.14 }))
    }

    // Which square the finder is asking about. A click off the diagonal filled the two
    // dropdowns and changed nothing on the grid, so there was no telling what you had just hit —
    // and on an eighty-row grid the bands are how you find it again.
    const fromAt = at.get(v.pathFrom.value)
    const toAt = at.get(v.pathTo.value)
    const pair = fromAt !== undefined && toAt !== undefined && fromAt !== toAt
        ? { row: fromAt, col: toAt }
        : null
    if (pair) {
        for (const band of [
            { x: GUTTER, y: GUTTER + pair.row * CELL, width: size, height: CELL },
            { x: GUTTER + pair.col * CELL, y: GUTTER, width: CELL, height: size },
        ]) s.links.add(new Konva.Rect({ ...band, fill: '#f8fafc', opacity: 0.07 }))
    }

    for (const e of v.visibleEdges.value) {
        const i = at.get(e.aId)
        const j = at.get(e.bId)
        if (i === undefined || j === undefined) continue
        const fill = G.categoryColor(e.category)
        const opacity = 0.35 + (Math.max(0, Math.min(e.strength, 100)) / 100) * 0.65
        // Both halves: the grid is symmetric because a relation is stored once and read both ways.
        for (const [r, c] of [[i, j], [j, i]]) {
            s.links.add(new Konva.Rect({
                x: GUTTER + c! * CELL + 1.5, y: GUTTER + r! * CELL + 1.5,
                width: CELL - 3, height: CELL - 3,
                fill, opacity, cornerRadius: 3,
            }))
        }
    }

    // Over the squares rather than under them: the mark has to read on a filled cell and on an
    // empty one, and an empty one is exactly the pair you asked about to find out there is
    // nothing there. Both halves, because the grid is symmetric.
    for (const cell of pair ? [[pair.row, pair.col], [pair.col, pair.row]] : []) {
        s.links.add(new Konva.Rect({
            x: GUTTER + cell[1]! * CELL, y: GUTTER + cell[0]! * CELL,
            width: CELL, height: CELL,
            stroke: '#f8fafc', strokeWidth: 2, cornerRadius: 3,
        }))
    }

    // The route as a staircase. Each step is the square where its two people meet, and the elbow
    // joining one step to the next turns on the diagonal square of the person they have in common
    // — which is what going *through* somebody looks like on a grid. Only with a middle step to
    // draw: two people directly related are the pair mark above, and saying it twice says less.
    const route = v.showPath.value && v.pathRoute.value.length > 2 ? v.pathRoute.value : []
    const mid = (i: number) => GUTTER + i * CELL + CELL / 2
    for (const [k, id] of route.slice(0, -1).entries()) {
        const i = at.get(id)
        const j = at.get(route[k + 1]!)
        if (i === undefined || j === undefined) continue
        const next = k + 2 < route.length ? at.get(route[k + 2]!) : undefined
        if (next !== undefined) {
            s.links.add(new Konva.Line({
                points: [mid(j), mid(i), mid(j), mid(j), mid(next), mid(j)],
                stroke: '#f8fafc', strokeWidth: 2.5, dash: [5, 3], opacity: 0.95, listening: false,
            }))
        }
        s.links.add(new Konva.Rect({
            x: GUTTER + j * CELL, y: GUTTER + i * CELL, width: CELL, height: CELL,
            stroke: '#f8fafc', strokeWidth: 2, cornerRadius: 3,
        }))
        s.links.add(new Konva.Text({
            text: String(k + 1), x: GUTTER + j * CELL, y: GUTTER + i * CELL + 5,
            width: CELL, align: 'center', fontSize: 11, fontStyle: 'bold',
            fill: '#f8fafc', listening: false,
        }))
    }

    // One transparent sheet over the whole grid rather than a listening rect per pair: every
    // square answers, including the empty ones. "How are these two related" is a question you ask
    // precisely about the pairs with no line between them.
    const sheet = new Konva.Rect({
        x: GUTTER, y: GUTTER, width: size, height: size, fill: 'transparent',
    })
    sheet.on('mouseenter', () => { s.stage.container().style.cursor = 'crosshair' })
    sheet.on('mouseleave', () => { s.stage.container().style.cursor = 'default' })
    sheet.on('click tap', () => {
        if (v.panned()) return
        // Relative to the sheet, whose own origin is already the grid's top-left corner —
        // taking the gutter off again would read a click seven rows up and to the left of itself.
        const p = sheet.getRelativePointerPosition()
        if (!p) return
        const row = order[Math.floor(p.y / CELL)]
        const col = order[Math.floor(p.x / CELL)]
        if (!row || !col) return
        // The diagonal is nobody's relation with themselves, so it means the other obvious thing.
        if (row === col) { v.selectedId.value = row; return }
        v.pathFrom.value = row
        v.pathTo.value = col
    })
    s.nodes.add(sheet)

    for (const [i, id] of order.entries()) {
        const c = v.charById.value.get(id)
        if (!c) continue
        const on = id === v.selectedId.value
        const style = {
            fontSize: 11,
            fill: on ? '#f8fafc' : '#94a3b8',
            fontStyle: on ? 'bold' : 'normal',
            wrap: 'none' as const,
            ellipsis: true,
            width: GUTTER - 20,
        }
        const row = new Konva.Text({
            ...style, text: c.Name, x: 8, y: GUTTER + i * CELL + CELL / 2 - 6, align: 'right',
        })
        // Rotated a quarter turn: the column names read upward out of their own column.
        const col = new Konva.Text({
            ...style, text: c.Name, x: GUTTER + i * CELL + CELL / 2, y: GUTTER - 10,
            offsetY: 6, rotation: -90, align: 'left',
        })
        // Down the side is A and across the top is B, so a name does half of what a cell does
        // and two names do the whole of it. Selecting as well, because the name is still the only
        // way to band a row, and a click that only filled a dropdown would feel like it missed.
        for (const [label, slot] of [[row, v.pathFrom], [col, v.pathTo]] as const) {
            label.on('click tap', () => {
                if (v.panned()) return
                slot.value = id
                v.selectedId.value = id
            })
            label.on('mouseenter', () => { s.stage.container().style.cursor = 'pointer' })
            label.on('mouseleave', () => { s.stage.container().style.cursor = 'default' })
            s.nodes.add(label)
        }
    }

    fitStage(s, 0, 0, GUTTER + size + 10, GUTTER + size + 10)
    s.layer.batchDraw()
}

// ── Tree mode ─────────────────────────────────────────────────────────────────

export function buildTree(s: RelStage, v: RelViews) {
    clearStage(s)

    const rootId = v.treeRootId.value ?? v.selectedId.value
    const tree = rootId
        ? G.hourglassLayout(v.characters.value, v.relations.value, rootId)
        : { nodes: [], unions: [], width: 0, height: 0 }
    v.treeEmpty.value = tree.nodes.length <= 1

    const centre = tree.nodes.find(n => n.id === rootId)
    const dx = s.stage.width() / 2 - (centre?.x ?? 0)
    const dy = s.stage.height() / 2 - (centre?.y ?? 0)
    const at = new Map(tree.nodes.map(n => [n.id, { x: n.x + dx, y: n.y + dy }]))
    /** Each union's sibling bar, filled in as the elbows are drawn and read back by the route. */
    const barAt = new Map<(typeof tree.unions)[number], number>()

    // Orthogonal elbows: parents drop into the union, the union drops to a sibling bar, each
    // child rises to it. The convention, and the one you can actually follow with your eye.
    for (const union of tree.unions) {
        const ux = union.x + dx
        const uy = union.y + dy
        for (const parentId of union.parentIds) {
            const p = at.get(parentId)
            if (!p) continue
            s.links.add(new Konva.Line({
                points: [p.x, p.y + NODE_R, p.x, uy, ux, uy],
                stroke: '#475569',
                strokeWidth: 1.6,
            }))
        }
        const kids = union.childIds.map(id => at.get(id)).filter((p): p is { x: number; y: number } => !!p)
        if (!kids.length) continue
        const barY = Math.min(...kids.map(k => k.y)) - NODE_R - 22
        barAt.set(union, barY)
        s.links.add(new Konva.Line({
            points: [ux, uy, ux, barY, Math.min(...kids.map(k => k.x)), barY, Math.max(...kids.map(k => k.x)), barY],
            stroke: '#475569',
            strokeWidth: 1.6,
        }))
        for (const kid of kids) {
            s.links.add(new Konva.Line({
                points: [kid.x, barY, kid.x, kid.y - NODE_R],
                stroke: '#475569',
                strokeWidth: 1.6,
            }))
        }
        s.links.add(new Konva.Rect({
            x: ux - 5, y: uy - 5, width: 10, height: 10,
            fill: '#64748b', cornerRadius: 2,
        }))
    }

    // Everything the chart is not built from. Drawn after the kinship elbows so it sits over
    // them, and before the nodes so it runs under the faces rather than across them.
    for (const e of G.overlayEdges(v.datedEdges.value, new Set(at.keys()))) {
        if (!v.treeShown.value.includes(e.category)) continue
        const a = at.get(e.aId)
        const b = at.get(e.bId)
        if (!a || !b) continue
        const hostile = e.category === 'hostile'
        s.links.add(new Konva.Line({
            points: hostile ? G.jaggedPoints(a, b, FRAME_R) : G.bowPoints(a, b, FRAME_R),
            stroke: G.categoryColor(e.category),
            strokeWidth: G.edgeWidth(e.strength),
            dash: G.edgeDash(e.modifier),
            // A bow is three points; the tension rounds it into the curve. A sawtooth is already
            // the shape it wants to be, and smoothing it would round the teeth off.
            tension: hostile ? 0 : 0.5,
            // Faded by how far it reaches: near ties are the ones a genogram is read for.
            opacity: L.overlayFade(Math.hypot(b.x - a.x, b.y - a.y)),
            listening: false,
        }))
    }

    // Past the last year the scrubber knows about, so an undated 'as of' still marks anyone with
    // a death date — on a genogram the cross is a fact about the person, not about the moment.
    const asOf = v.asOfYear.value ?? Number.POSITIVE_INFINITY
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const node of tree.nodes) {
        const c = v.charById.value.get(node.id)
        const pos = at.get(node.id)
        if (!c || !pos) continue
        minX = Math.min(minX, pos.x - FRAME_R)
        minY = Math.min(minY, pos.y - FRAME_R)
        maxX = Math.max(maxX, pos.x + FRAME_R)
        maxY = Math.max(maxY, pos.y + FRAME_R + 22)
        const group = placeNode(s, c, pos)
        const frame = genderFrame(c)
        group.add(frame)
        frame.moveToBottom()
        if (G.lifeStateAt(c, asOf) === 'dead') group.add(deathCross())
        if (node.id === rootId) {
            const ring = group.findOne<Konva.Circle>('Circle')
            ring?.strokeWidth(5)
        }
    }
    // The route between the finder's two ends — but found *inside this chart*. The genogram is
    // one hourglass around one root, not the whole cast, so a shortest path through the whole web
    // can step through people who are not drawn here, and a numbered trail with gaps in it is
    // worse than no trail. Searching only the ties this chart draws also keeps the legend honest:
    // a category it has hidden is not a step the route is allowed to take.
    const onChart = new Set(at.keys())
    const hiddenHere = new Set(G.overlayEdges(v.datedEdges.value, onChart)
        .filter(e => !v.treeShown.value.includes(e.category)).map(e => e.id))
    const route = v.showPath.value && v.pathFrom.value !== v.pathTo.value
        && onChart.has(v.pathFrom.value) && onChart.has(v.pathTo.value)
        ? G.shortestPath(
            v.datedEdges.value.filter(e => onChart.has(e.aId) && onChart.has(e.bId) && !hiddenHere.has(e.id)),
            v.pathFrom.value, v.pathTo.value,
        )?.nodes ?? []
        : []

    for (const [k, id] of route.slice(0, -1).entries()) {
        const nextId = route[k + 1]!
        const a = at.get(id)
        const b = at.get(nextId)
        if (!a || !b) continue
        // Traced along the chart's own elbows rather than cut straight across it: a line drawn
        // from a grandparent to a grandchild says nothing about how they are related, and the
        // elbows are what the eye follows in a genogram anyway. Each end of a step is either a
        // parent dropping into the union or a child rising to the sibling bar, which is the same
        // two shapes the loop above drew. Anything that is not kin — a friendship, a rivalry —
        // has no union to follow and takes the bow the overlay already drew it as.
        const union = tree.unions.find(u =>
            (u.parentIds.includes(id) && (u.parentIds.includes(nextId) || u.childIds.includes(nextId)))
            || (u.childIds.includes(id) && u.parentIds.includes(nextId)))
        const legs: number[][] = []
        if (union) {
            const ux = union.x + dx
            const uy = union.y + dy
            const barY = barAt.get(union)
            const ends: [{ x: number; y: number }, string][] = [[a, id], [b, nextId]]
            for (const [who, whoId] of ends) {
                if (union.parentIds.includes(whoId)) legs.push([who.x, who.y + NODE_R, who.x, uy, ux, uy])
                else if (barY !== undefined) legs.push([ux, uy, ux, barY, who.x, barY, who.x, who.y - NODE_R])
            }
        } else {
            legs.push(G.bowPoints(a, b, FRAME_R))
        }
        for (const points of legs) {
            s.links.add(new Konva.Line({
                points,
                stroke: '#f8fafc',
                strokeWidth: 3,
                opacity: 0.95,
                // Same rule as the overlay: a three-point bow needs the tension to become a curve,
                // an elbow is already the shape it means and smoothing would round the corners off.
                tension: union ? 0 : 0.5,
                listening: false,
            }))
        }
    }
    // Into `nodeGroup` after every face, or the numbers end up buried under the people they
    // belong to — the same mistake the chain's step wording made. Numbered by person rather than
    // by step, so the digits count off the names in the sentence in the sidebar.
    for (const [k, id] of route.entries()) {
        const p = at.get(id)
        if (!p) continue
        s.nodes.add(new Konva.Circle({
            x: p.x, y: p.y, radius: FRAME_R + 7,
            stroke: '#f8fafc', strokeWidth: 2.5, listening: false,
        }))
        s.nodes.add(new Konva.Text({
            text: String(k + 1), x: p.x - FRAME_R - 30, y: p.y - FRAME_R - 24,
            fontSize: 15, fontStyle: 'bold', fill: '#f8fafc', listening: false,
        }))
    }

    // A whole family on screen at once, rather than the root at whatever zoom the last view
    // happened to leave behind — a chart you have to hunt around to read is not a chart.
    if (Number.isFinite(minX)) fitOrHold(s, minX, minY, maxX, maxY, rootId ? at.get(rootId) : undefined)
    s.layer.batchDraw()
}

// ── Arc ───────────────────────────────────────────────────────────────────────

/** A disc and then some: the closest two people are ever placed along the axis. */
const ARC_GAP = 72
/** Where an arc stops climbing. Past this a tie across the whole cast is a ceiling, not a bow. */
const ARC_RISE_MAX = 260
/** The drop between two generations' rows: a disc, the two heights its name sits at, and daylight. */
const ARC_ROW = 170

export function buildArc(s: RelStage, v: RelViews) {
    clearStage(s)

    const years = new Map(v.characters.value.map(c => [c.Id, c.BirthYear]))
    const layout = L.arcLayout(v.sorted.value.map(c => c.Id), years, v.arcSpread.value / 100, ARC_GAP)
    const at = new Map(layout.placed.map(p => [p.id, p]))

    // `arcLayout` puts everyone on one line and has nothing to say about who anyone's parents
    // are, so the rows are written onto its answer here: same x, one row down per generation.
    const gens = v.arcRows.value ? G.generationOf(v.relations.value, layout.placed.map(p => p.id)) : null
    if (gens) for (const p of layout.placed) p.y = (gens.get(p.id) ?? 0) * ARC_ROW
    const rows = gens?.size ? Math.max(...gens.values()) + 1 : 1

    for (let row = 0; row < rows; row++) {
        const y = row * ARC_ROW
        s.links.add(new Konva.Line({
            points: [-ARC_GAP, y, layout.width + ARC_GAP, y],
            stroke: '#334155', strokeWidth: 1.5, listening: false,
        }))
        // Under the line at the left end: above it is where the first person's name and year are.
        if (gens) {
            s.links.add(new Konva.Text({
                text: `generation ${row + 1}`, x: -ARC_GAP, y: y + NODE_R + 10,
                fontSize: 11, fill: '#64748b', listening: false,
            }))
        }
    }
    // The undated wait past a fence, rather than at the end of a century they were never in.
    if (layout.undatedFrom !== null && layout.undatedFrom > 0) {
        const fence = layout.undatedFrom - ARC_GAP
        s.links.add(new Konva.Line({
            points: [fence, -90, fence, (rows - 1) * ARC_ROW + 90],
            stroke: '#334155', dash: [4, 4], listening: false,
        }))
        s.links.add(new Konva.Text({
            text: 'no birth year', x: fence + 8, y: -88,
            fontSize: 11, fill: '#64748b', listening: false,
        }))
    }

    const lit = v.selectedId.value
    for (const e of v.visibleEdges.value) {
        const pa = at.get(e.aId)
        const pb = at.get(e.bId)
        if (!pa || !pb) continue
        const [l, r] = pa.x <= pb.x ? [pa, pb] : [pb, pa]
        // Descent and marriage over the line, everything chosen rather than inherited under it:
        // twice the room, and which side a curve is on already says which kind it is. A positive
        // bow offsets towards +y on a left-to-right chord, so "above" is the negative one.
        const above = e.category === 'family'
        // In rows, a bow is capped at less than half the drop: past that it wanders into the
        // discs of the row below and stops reading as this row's tie.
        const rise = Math.max(30, Math.min(gens ? ARC_ROW * 0.45 : ARC_RISE_MAX, (r.x - l.x) * 0.42))
        s.links.add(new Konva.Line({
            points: G.bowPoints(l, r, 0, above ? -rise : rise),
            stroke: G.categoryColor(e.category),
            strokeWidth: G.edgeWidth(e.strength),
            dash: G.edgeDash(e.modifier),
            tension: 0.5,
            // Selecting somebody leaves their own ties lit and everyone else's a whisper: the
            // only way to follow one person's threads across a cast this wide.
            opacity: !lit || e.aId === lit || e.bId === lit ? 0.85 : 0.1,
            listening: false,
        }))
    }

    // How many are already on each row, so the names can alternate along it. Counted per row and
    // not by position in the list, because once the rows are on, the person to your left is not
    // the one before you in birth order.
    const alongRow = new Map<number, number>()
    for (const p of layout.placed) {
        const c = v.charById.value.get(p.id)
        if (!c) continue
        const i = alongRow.get(p.y) ?? 0
        alongRow.set(p.y, i + 1)
        const group = placeNode(s, c, { x: p.x, y: p.y })
        // Name and year above the disc; below the line belongs to the ties. A full name is wider
        // than the closest two people are ever placed, so the names alternate between two rows:
        // the nearest name on your own row is two people away, which is two gaps of room.
        group.findOne<Konva.Text>('.label')?.setAttrs({
            y: -(NODE_R + (i % 2 ? 44 : 28)), width: ARC_GAP * 2, offsetX: ARC_GAP,
            wrap: 'none', ellipsis: true,
        })
        group.add(new Konva.Text({
            text: c.BirthYear === null ? '—' : String(c.BirthYear),
            fontSize: 10, fill: '#64748b',
            width: ARC_GAP, offsetX: ARC_GAP / 2, y: -(NODE_R + 14),
            align: 'center', listening: false,
        }))
        if (p.id === lit) group.findOne<Konva.Circle>('Circle')?.strokeWidth(5)
    }

    // What got drawn, not what the constants allow: the bows are nearly all on one side on a
    // real cast, and reserving symmetric room for them centres the axis in a half-empty stage.
    const r = drawnBox(s)
    if (r) {
        fitOrHold(s, r.x, r.y, r.x + r.width, r.y + r.height,
            (lit ? at.get(lit) : undefined) ?? layout.placed[0], 1)
    }
    s.layer.batchDraw()
}

// ── Sociogram ─────────────────────────────────────────────────────────────────

/** How faint a tie that stays inside one box gets. Present, but not what you are looking at. */
const SOCIO_INSIDE = 0.12
/** What a tie that leaves its box is worth at the top of the slider — near solid, never quite. */
const SOCIO_CROSS = 0.85
/** What everyone else's ties keep once somebody is selected — a backdrop, still the right shape. */
const SOCIO_BACKDROP = 0.35

export function buildSociogram(s: RelStage, v: RelViews) {
    clearStage(s)

    const { groups, loose } = v.factions.value
    const layout = L.sociogramLayout(groups, loose)
    const at = new Map(layout.placed.map(p => [p.id, p]))
    // Which box somebody is in, so a tie can be asked whether it leaves one.
    const home = new Map<string, string>()
    for (const g of groups) for (const id of g.ids) home.set(id, g.name)

    for (const b of layout.boxes) {
        s.links.add(new Konva.Rect({
            x: b.x, y: b.y, width: b.w, height: b.h, cornerRadius: 10,
            fill: '#0b1220', stroke: '#334155', strokeWidth: 1.5, listening: false,
        }))
        s.links.add(new Konva.Text({
            text: b.name, x: b.x + 10, y: b.y + 8, width: b.w - 20, align: 'center',
            fontSize: 14, fontStyle: 'bold', fill: '#94a3b8',
            wrap: 'none', ellipsis: true, listening: false,
        }))
    }

    const lit = v.selectedId.value
    for (const e of v.visibleEdges.value) {
        const pa = at.get(e.aId)
        const pb = at.get(e.bId)
        if (!pa || !pb) continue
        // Sharing a box is the expected thing and the grey mass; a tie that leaves one is the
        // whole point of the view. Nobody shares a box with the unaffiliated, so all of theirs
        // count as crossings — which is right: they owe the ring nothing.
        const inside = home.has(e.aId) && home.get(e.aId) === home.get(e.bId)
        s.links.add(new Konva.Line({
            // Straight, not bowed: a crossing tie is read by where it lands, and a ring of boxes
            // already leaves it an empty middle to be seen in.
            points: G.bowPoints(pa, pb, NODE_R, 0),
            stroke: G.categoryColor(e.category),
            strokeWidth: G.edgeWidth(e.strength),
            dash: G.edgeDash(e.modifier),
            // Selecting somebody dims the rest rather than flattening them: the window always
            // opens with somebody selected, so an override would mean the crossing contrast this
            // whole view is for is never what you see first.
            // The selected person's own ties stay lit whatever the slider says: turning the
            // crossings down is about the background, and losing the threads you actually asked
            // about would make the control useless at the bottom of its range.
            opacity: e.aId === lit || e.bId === lit
                ? 0.9
                : (inside ? SOCIO_INSIDE : SOCIO_CROSS * (v.crossFade.value / 100))
                    * (lit ? SOCIO_BACKDROP : 1),
            listening: false,
        }))
    }

    for (const p of layout.placed) {
        const c = v.charById.value.get(p.id)
        if (!c) continue
        const group = placeNode(s, c, { x: p.x, y: p.y })
        if (p.id === lit) group.findOne<Konva.Circle>('Circle')?.strokeWidth(5)
    }

    // Fit, with no floor under it: the genogram and the arc hold a minimum and pan because they
    // are read a branch at a time, but a ring is read whole — which box is fat, which is off on
    // its own, which pair of them the lines run between. Held at a floor it just gets clipped,
    // and a clipped ring is not a ring.
    // ponytail: two dozen factions would fit to something you need to zoom into anyway. A
    // minimum with panning, like the genogram's, if anyone ever has that many.
    const r = drawnBox(s)
    if (r) fitStage(s, r.x, r.y, r.x + r.width, r.y + r.height)
    s.layer.batchDraw()
}

// ── Chord ─────────────────────────────────────────────────────────────────────

/** What a ribbon nobody clicked keeps once something else is picked out. */
const CHORD_BACKDROP = 0.14
const CHORD_LIT = 0.85
/** A ribbon at rest. They overlap heavily near the middle, so they are see-through by default. */
const CHORD_REST = 0.62
/**
 * A group's own loop, at rest. The same call the sociogram makes and for the same reason: on a
 * real cast most ties are internal, and drawn at full strength one big group's loop is a solid
 * wedge over half the circle with every crossing lost under it. Faint, it is still plainly there
 * — you can see at a glance which arc keeps to itself — and the crossings read over the top.
 */
const CHORD_SELF = 0.2
/** Screen pixels kept clear round the ring for the names, which do not shrink with the circle. */
const CHORD_LABEL_ROOM = 150
/** How big a name is on screen, whatever the circle got scaled to. */
const CHORD_LABEL_PX = 13

const deg = (rad: number) => (rad * 180) / Math.PI

export function buildChord(s: RelStage, v: RelViews) {
    clearStage(s)

    const m = v.chordMatrix.value
    const layout = L.chordLayout(m.names, m.counts)
    const R = layout.radius
    const pick = v.chordPick.value
    const on = (i: number, j: number) => !pick || inPick(i, j, pick)
    const colourOf = (name: string) => (m.by === 'faction' && v.groupColours.value[name]) || G.categoryColor(name)

    // Fit first, then draw: the names are laid out in whatever world units come to a fixed size
    // on screen, so they stay readable on a big cast instead of shrinking with the circle. The
    // ring is centred on the origin, so putting the origin at the middle of the stage centres it.
    const outer = R + L.CHORD_BAND
    const room = Math.min(s.stage.width(), s.stage.height()) - CHORD_LABEL_ROOM * 2
    const scale = Math.max(0.05, Math.min(1, room / (outer * 2)))
    s.stage.scale({ x: scale, y: scale })
    s.stage.position({ x: s.stage.width() / 2, y: s.stage.height() / 2 })
    const labelPx = CHORD_LABEL_PX / scale

    // Everything goes in `nodeGroup`: `linkGroup` is deaf to clicks, which is right for the views
    // with hundreds of edges nobody can click, and wrong for the one where the ribbon is the
    // thing you click. Own loops first, so the crossings sit over them rather than under — on a
    // real cast the loops are the bigger shapes, and which ties leave a group is the question.
    const ribbons = [...layout.ribbons].sort((x, y) => Number(x.a !== x.b) - Number(y.a !== y.b))
    for (const r of ribbons) {
        // Whichever end is the smaller group takes the colour, so a big faction does not paint
        // every ribbon on the circle its own shade and hide who it is dealing with.
        const lead = (layout.arcs[r.a]?.weight ?? 0) <= (layout.arcs[r.b]?.weight ?? 0) ? r.a : r.b
        s.nodes.add(new Konva.Shape({
            fill: colourOf(m.names[lead] ?? ''),
            opacity: pick
                ? (on(r.a, r.b) ? CHORD_LIT : CHORD_BACKDROP)
                : (r.a === r.b ? CHORD_SELF : CHORD_REST),
            sceneFunc: (ctx, shape) => {
                ctx.beginPath()
                ctx.arc(0, 0, R, r.a0, r.a1, false)
                // Through the middle rather than straight across: a fat ribbon drawn as a
                // quadrilateral would cover the circle, and the pinch is what lets them cross.
                ctx.quadraticCurveTo(0, 0, Math.cos(r.b0) * R, Math.sin(r.b0) * R)
                ctx.arc(0, 0, R, r.b0, r.b1, false)
                ctx.quadraticCurveTo(0, 0, Math.cos(r.a0) * R, Math.sin(r.a0) * R)
                ctx.closePath()
                ctx.fillStrokeShape(shape)
            },
        // Clicking the same ribbon again lets it go, so there is a way back to the whole
        // picture without having to find empty canvas.
        }).on('click', () => {
            v.chordPick.value = pick && pick.a === r.a && pick.b === r.b ? null : { a: r.a, b: r.b }
        }))
    }

    for (const arc of layout.arcs) {
        const lit = !pick || pick.a === arc.index || pick.b === arc.index
        const color = colourOf(arc.name)
        if (arc.end > arc.start) {
            s.nodes.add(new Konva.Arc({
                innerRadius: R, outerRadius: R + L.CHORD_BAND,
                angle: deg(arc.end - arc.start), rotation: deg(arc.start),
                fill: color, opacity: lit ? 1 : 0.35,
            }).on('click', () => {
                v.chordPick.value = pick && pick.b === null && pick.a === arc.index
                    ? null
                    : { a: arc.index, b: null }
            }))
        }

        // Names read outward, flipping on the left half so none of them are upside down. Sized
        // and placed off the real text rather than a fixed box, or every name on the left half
        // hangs off the end of a 260-wide one.
        const mid = (arc.start + arc.end) / 2
        const flip = Math.cos(mid) < 0
        const lr = outer + 8 / scale
        const label = new Konva.Text({
            text: arc.name,
            x: Math.cos(mid) * lr, y: Math.sin(mid) * lr,
            rotation: deg(mid) + (flip ? 180 : 0),
            fontSize: labelPx, fill: lit ? '#cbd5e1' : '#475569',
            wrap: 'none', listening: false,
        })
        label.offsetX(flip ? label.width() : 0)
        label.offsetY(label.height() / 2)
        s.nodes.add(label)
    }

    s.layer.batchDraw()
}

// ── Chain ───────────────────────────────────────────────────────────────

/** How small a satellite draws beside a chain member: a face, but plainly a footnote to one. */
const HALO_SCALE = 0.46

export function buildChain(s: RelStage, v: RelViews) {
    clearStage(s)

    /** What the chain drew, so a drag can put the lines and the words back where the people now are. */
    const chainLines: { line: Konva.Line; a: string; b: string }[] = []
    const chainWords: { text: Konva.Text; a: string; b: string }[] = []
    /** Everything hanging off a chain member: the satellites and the "+n", and how far off it they sit. */
    const chainRing: { node: Konva.Group; of: string; id: string; dx: number; dy: number }[] = []

    /**
     * Follow the discs. The chain is placed once and moved after that only by hand: a route of six
     * people with a ring each will overlap somewhere, and letting you shove one out of the way is
     * cheaper than a placer clever enough never to need it.
     *
     * Drag someone on the route and their whole ring travels with them, because it is theirs. Drag a
     * satellite and it stays where you put it, offset and all, so the next time its owner moves it
     * comes from there rather than from where the fan first dropped it.
     */
    function dragChain(evt?: Konva.KonvaEventObject<DragEvent>) {
        const target = evt?.target
        const movedId = target instanceof Konva.Group ? String(target.id() ?? '') : ''
        for (const r of chainRing) {
            const owner = s.shapes.get(r.of)?.position()
            if (!owner) continue
            if (r.id && r.id === movedId) {
                const p = r.node.position()
                r.dx = p.x - owner.x
                r.dy = p.y - owner.y
            } else if (r.of === movedId) {
                r.node.position({ x: owner.x + r.dx, y: owner.y + r.dy })
            }
        }
        const at = (id: string) => s.shapes.get(id)?.position()
        for (const { line, a, b } of chainLines) {
            const p = at(a)
            const q = at(b)
            if (p && q) line.points([p.x, p.y, q.x, q.y])
        }
        for (const { text, a, b } of chainWords) {
            const p = at(a)
            const q = at(b)
            if (p && q) text.position({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 - 20 })
        }
        s.layer.batchDraw()
    }

    const found = v.pathFound.value
    if (!found) {
        s.nodes.add(new Konva.Text({
            text: v.pathText.value
                || 'Pick two people under "How are they related?", or right-click anyone on any'
                    + ' other view and set them as Relation A or B.',
            fontSize: 15, fill: '#64748b', lineHeight: 1.5,
            width: 460, offsetX: 230, align: 'center', listening: false,
        }))
        fitStage(s, -240, -50, 240, 50)
        s.layer.batchDraw()
        return
    }

    // Wrapped, the row length is worked out from the window the chain has to fit in, so the
    // shape follows a resize or a narrowed sidebar rather than a number picked once.
    const steps = L.chainLayout(found.nodes, v.visibleEdges.value,
        v.chainWrap.value ? L.chainColumns(found.nodes.length, s.stage.width(), s.stage.height()) : 0)
    const at = new Map<string, { x: number; y: number }>()
    for (const step of steps) {
        at.set(step.id, step)
        for (const h of step.halo) at.set(h.id, h)
    }

    // One thin spoke from each satellite to whoever on the route knows them, and nothing else. A
    // satellite is here to say the person has other ties — drawing the web between them turns the
    // one line this view is about into the middle of a thicket. The full mesh is the knots' job.
    const spokes = new Map<string, G.GraphEdge>()
    for (const e of v.visibleEdges.value) {
        spokes.set(`${e.aId}|${e.bId}`, e)
        spokes.set(`${e.bId}|${e.aId}`, e)
    }
    for (const step of steps) {
        if (!v.haloOn.value) break
        for (const h of step.halo) {
            const e = spokes.get(`${step.id}|${h.id}`)
            const line = new Konva.Line({
                points: [step.x, step.y, h.x, h.y],
                stroke: e ? G.categoryColor(e.category) : '#475569',
                strokeWidth: 1.4,
                dash: e ? G.edgeDash(e.modifier) : undefined,
                opacity: 0.45,
                listening: false,
            })
            chainLines.push({ line, a: step.id, b: h.id })
            s.links.add(line)
        }
    }

    // The route itself over the top, thick and labelled: it is the whole question the view answers,
    // and the nth edge of a path found breadth-first joins its nth and (n+1)th people.
    for (const [i, e] of found.edges.entries()) {
        const a = steps[i]
        const b = steps[i + 1]
        if (!a || !b) continue
        const line = new Konva.Line({
            points: [a.x, a.y, b.x, b.y],
            stroke: G.categoryColor(e.category),
            strokeWidth: 4.5,
            dash: G.edgeDash(e.modifier),
            listening: false,
        })
        chainLines.push({ line, a: a.id, b: b.id })
        s.links.add(line)
        const rel = v.relById.value.get(e.id)
        const said = rel
            ? relationLabel(rel, a.id, v.typeById.value.get(rel.RelationshipType),
                v.charById.value.get(a.id)?.Gender ?? null)
            : e.kind
        const text = new Konva.Text({
            // Read left to right, so it is whose end it is said from that matters, not which of
            // the two the relation happens to have been written down against.
            text: said,
            x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 20,
            fontSize: 12, fill: '#94a3b8',
            width: L.CHAIN_GAP, offsetX: L.CHAIN_GAP / 2,
            align: 'center', wrap: 'none', ellipsis: true, listening: false,
        })
        chainWords.push({ text, a: a.id, b: b.id })
    }

    for (const step of steps) {
        if (!v.haloOn.value) break
        for (const h of step.halo) {
            const c = v.charById.value.get(h.id)
            if (!c) continue
            // The same disc as everywhere else, shrunk: a satellite is a character, so it wants
            // the portrait, the click, the double-click and the right-click menu that go with one.
            const small = placeNode(s, c, h, true)
            small.scale({ x: HALO_SCALE, y: HALO_SCALE })
            // No name under it: five of these round one person and the names run into each other
            // whatever the radius. The initials are on the disc, and a click says who in full.
            small.findOne<Konva.Text>('.label')?.destroy()
            small.findOne<Konva.Circle>('.sel')?.strokeWidth(3 / HALO_SCALE)
            small.on('dragmove', dragChain)
            chainRing.push({ node: small, of: step.id, id: c.Id, dx: h.x - step.x, dy: h.y - step.y })
        }
        if (step.extraAt) {
            const more = new Konva.Group({ ...step.extraAt, listening: false })
            more.add(new Konva.Circle({
                radius: NODE_R * HALO_SCALE,
                fill: '#0f172a', stroke: '#475569', strokeWidth: 1.5, dash: [3, 3],
            }))
            more.add(new Konva.Text({
                text: `+${step.extra}`,
                fontSize: 11, fill: '#94a3b8',
                width: NODE_R * 2, offsetX: NODE_R, offsetY: 5, align: 'center',
            }))
            chainRing.push({
                node: more, of: step.id, id: '',
                dx: step.extraAt.x - step.x, dy: step.extraAt.y - step.y,
            })
            s.nodes.add(more)
        }
    }

    for (const step of steps) {
        const c = v.charById.value.get(step.id)
        if (!c) continue
        const group = placeNode(s, c, step, true)
        group.findOne<Konva.Text>('.label')?.setAttrs({ y: NODE_R + 12, fontStyle: 'bold' })
        group.on('dragmove', dragChain)
    }

    // Last of all, and in the node group rather than the link group: what a step of the route is
    // called is the sentence this view exists to draw, and it was being written under the very
    // discs it names.
    for (const { text } of chainWords) s.nodes.add(text)

    const r = drawnBox(s)
    if (r) {
        // Wrapped, *fit* is the whole instruction — it is the button you pressed, and holding a
        // readable floor and panning instead is the thing you pressed it to stop doing.
        if (v.chainWrap.value) fitStage(s, r.x, r.y, r.x + r.width, r.y + r.height)
        else {
            fitOrHold(s, r.x, r.y, r.x + r.width, r.y + r.height,
                (v.selectedId.value ? at.get(v.selectedId.value) : undefined) ?? steps[0])
        }
    }
    s.layer.batchDraw()
}
