/**
 * The relations window's stage: the one Konva stage every view draws on, the character discs they
 * all share, and the fitting that puts a finished picture on screen. Knows nothing about which view
 * is up; what a click on a disc means is the page's, through `DiscHooks`.
 */
import Konva from 'konva'
import { mediaUrl } from '@/utils/mediaUrl'
import { initials } from '@/utils/characterItems'
import { genderKey } from '@/utils/characterRelations'
import { clampPan } from '@/utils/relationsGraph'
import { fitView } from '@/utils/relationsLayouts'
import type { CharacterItem } from '@/types/models'

/** What a disc does when it is clicked, opened, right-clicked or dragged. The page decides. */
export interface DiscHooks {
    /** Who is selected, so a disc is built with its ring already on. */
    selected(): string | null
    click(id: string): void
    /** Double-click: open them in the characters window. */
    open(id: string): void
    /** Right-click, at the pointer's viewport position. */
    menu(id: string, x: number, y: number): void
    /** A drag began. */
    grab(): void
    /** A drag ended here. */
    drop(id: string, x: number, y: number): void
}

/** The stage and what is on it. One per window; every view clears and refills the groups. */
export interface RelStage {
    stage: Konva.Stage
    layer: Konva.Layer
    /** The knots' blobs: behind everything and deaf to clicks. */
    hulls: Konva.Group
    /** Lines, grids, boxes: deaf to clicks. */
    links: Konva.Group
    /** Discs and everything else that answers a click. */
    nodes: Konva.Group
    /** The disc drawn for each character in the view that is up. */
    shapes: Map<string, Konva.Group>
    /** Portraits, loaded once per character and kept across views. */
    images: Map<string, HTMLImageElement>
    on: DiscHooks
}

export const NODE_R = 26
/** How far outside the portrait disc the genogram's sex frame and death cross sit. */
export const FRAME_R = 34
/** Below this a portrait is a dot and a name is a smudge, so there is no point fitting past it. */
export const MIN_READABLE_SCALE = 0.45

/** The stage, its layer and its three groups, in the order they stack. */
export function createStage(host: HTMLDivElement, on: DiscHooks): RelStage {
    const stage = new Konva.Stage({
        container: host,
        width: host.clientWidth || 800,
        height: host.clientHeight || 600,
        draggable: true,
    })
    const layer = new Konva.Layer()
    // Behind everything and deaf to clicks: the knot blobs are a backdrop, and a blob that ate
    // the click meant for the character standing on it would be worse than no blob at all.
    const hulls = new Konva.Group({ listening: false })
    const links = new Konva.Group({ listening: false })
    const nodes = new Konva.Group()
    layer.add(hulls, links, nodes)
    stage.add(layer)
    return { stage, layer, hulls, links, nodes, shapes: new Map(), images: new Map(), on }
}

/** Every view starts from an empty stage. The knots' blobs are theirs to put away. */
export function clearStage(s: RelStage) {
    s.links.destroyChildren()
    s.nodes.destroyChildren()
    s.shapes.clear()
}

/** Wheel zoom about the pointer, which is the only zoom that does not lose what you aimed at. */
export function zoomAtPointer(stage: Konva.Stage, deltaY: number) {
    const old = stage.scaleX()
    const pointer = stage.getPointerPosition()
    if (!pointer) return
    const next = Math.min(3, Math.max(0.15, old * (deltaY > 0 ? 0.92 : 1.08)))
    const rel = { x: (pointer.x - stage.x()) / old, y: (pointer.y - stage.y()) / old }
    stage.scale({ x: next, y: next })
    stage.position({ x: pointer.x - rel.x * next, y: pointer.y - rel.y * next })
    stage.batchDraw()
}

/** The portrait, loaded once per character and painted in when it arrives. */
function portrait(s: RelStage, c: CharacterItem, circle: Konva.Circle) {
    if (!c.PortraitPath) return
    const cached = s.images.get(c.Id)
    const paint = (img: HTMLImageElement) => {
        const scale = (NODE_R * 2) / Math.min(img.width, img.height)
        circle.fillPriority('pattern')
        circle.fillPatternImage(img)
        circle.fillPatternScale({ x: scale, y: scale })
        circle.fillPatternOffset({ x: img.width / 2, y: img.height / 2 })
        s.layer.batchDraw()
    }
    if (cached) {
        paint(cached)
        return
    }
    const img = new window.Image()
    img.onload = () => {
        s.images.set(c.Id, img)
        paint(img)
    }
    // A missing portrait file leaves the initials showing, which is the same as having none.
    img.onerror = () => console.warn(`[RelationsApp] portrait missing for ${c.Name}`)
    img.src = mediaUrl(c.PortraitPath)
}

/**
 * The genogram convention: a man is a square, a woman a circle, anyone else a diamond. It is
 * drawn as a frame around the portrait disc rather than instead of it, so a face is still a face
 * — the shape is the one piece of information the disc cannot carry.
 *
 * Gender is free text, so this reads it through the same `genderKey` the relation wording uses:
 * a world that writes 'he/him' gets a square, and one that writes something else gets a diamond
 * rather than a guess.
 */
export function genderFrame(c: CharacterItem): Konva.Shape {
    const common = { stroke: c.Color || '#6366f1', strokeWidth: 2, listening: false }
    const key = genderKey(c.Gender)
    if (key === 'F') return new Konva.Circle({ ...common, radius: FRAME_R })
    return new Konva.Rect({
        ...common,
        width: FRAME_R * 1.8, height: FRAME_R * 1.8,
        offsetX: FRAME_R * 0.9, offsetY: FRAME_R * 0.9,
        rotation: key === 'M' ? 0 : 45,
    })
}

/** Dead: a cross through the frame, which is how a genogram has always said it. */
export function deathCross(): Konva.Shape {
    return new Konva.Line({
        points: [-FRAME_R, -FRAME_R, FRAME_R, FRAME_R],
        stroke: '#e2e8f0', strokeWidth: 2, opacity: 0.85, listening: false,
    })
}

export function buildNode(s: RelStage, c: CharacterItem, draggable: boolean): Konva.Group {
    const group = new Konva.Group({ id: c.Id, draggable })
    const circle = new Konva.Circle({
        radius: NODE_R,
        fill: '#1e293b',
        stroke: c.Color || '#6366f1',
        strokeWidth: 2.5,
    })
    group.add(circle)
    // Who you last clicked, in every view that draws discs. It is built hidden unless it is them
    // and flipped by `markSelection`, so a view that re-lays out under the click gets the mark for
    // free and one that does not still gets it.
    group.add(new Konva.Circle({
        name: 'sel',
        radius: NODE_R + 5,
        stroke: '#f8fafc',
        strokeWidth: 3,
        shadowColor: '#020617',
        shadowBlur: 6,
        visible: c.Id === s.on.selected(),
        listening: false,
    }))
    if (c.PortraitPath) portrait(s, c, circle)
    else
        group.add(new Konva.Text({
            text: initials(c),
            fontSize: 15,
            fontStyle: 'bold',
            fill: '#e2e8f0',
            width: NODE_R * 2,
            offsetX: NODE_R,
            offsetY: 7,
            align: 'center',
            listening: false,
        }))

    group.add(new Konva.Text({
        // Named so the arc can move it above the disc — below the line is where its ties hang.
        name: 'label',
        text: c.Name,
        fontSize: 12,
        fill: '#cbd5e1',
        width: 150,
        offsetX: 75,
        y: NODE_R + 7,
        align: 'center',
        listening: false,
    }))

    group.on('mouseenter', () => { s.stage.container().style.cursor = 'pointer' })
    group.on('mouseleave', () => { s.stage.container().style.cursor = 'default' })
    group.on('click tap', evt => {
        // Konva fires `click` for every mouse button — there is no button test anywhere in its
        // `_pointerup` — so a right-click ran this as well as the menu handler below, re-rooting
        // the genogram out from under the menu it had just opened. A tap carries no button at
        // all, which is why this asks whether there is one rather than comparing straight away.
        if ('button' in evt.evt && evt.evt.button !== 0) return
        evt.cancelBubble = true
        s.on.click(c.Id)
    })
    group.on('dblclick dbltap', evt => {
        evt.cancelBubble = true
        s.on.open(c.Id)
    })
    group.on('contextmenu', evt => {
        evt.evt.preventDefault()
        evt.cancelBubble = true
        // The menu is position: fixed, so the native event's viewport coords are the answer —
        // no adding up the sidebar width and the title bar height and getting it wrong.
        const e = evt.evt as MouseEvent
        s.on.menu(c.Id, e.clientX, e.clientY)
    })
    group.on('dragstart', () => s.on.grab())
    group.on('dragend', () => s.on.drop(c.Id, group.x(), group.y()))
    return group
}

/** A disc at `pos`, on the stage and findable by id — what every laid-out view does per person. */
export function placeNode(s: RelStage, c: CharacterItem, pos: { x: number; y: number }, draggable = false): Konva.Group {
    const group = buildNode(s, c, draggable)
    group.position({ x: pos.x, y: pos.y })
    s.shapes.set(c.Id, group)
    s.nodes.add(group)
    return group
}

/** What the layer actually drew, in layout units — the views fit to this rather than to a guess. */
export function drawnBox(s: RelStage) {
    return s.layer.getClientRect({ skipTransform: true })
}

/** Frame a rectangle of layout on the stage, centred. `ease` is `fitView`'s — see it. */
export function fitStage(s: RelStage, minX: number, minY: number, maxX: number, maxY: number, ease = 1) {
    const f = fitView(
        { w: maxX - minX, h: maxY - minY },
        { w: s.stage.width(), h: s.stage.height() },
        s.stage.scaleX(),
        ease,
    )
    s.stage.scale({ x: f.k, y: f.k })
    s.stage.position({ x: f.x - minX * f.k, y: f.y - minY * f.k })
}

/**
 * Show the whole layout while that is still readable; past that hold `floor`, open on `focus` and
 * let the writer pan. `clampPan` keeps the content covering the stage, so you are never looking at
 * half a screen of nothing with chart still off the edge. Both charts that use this run several
 * stages wide on a real cast, so the floor is the usual branch, not the corner.
 *
 * The genogram can stand 0.45, because its shape still reads when the faces have gone: you can see
 * a family is wide or deep from across the room. The arc is a row of names and years and nothing
 * else, so zooming it out leaves nothing to look at — it holds 1 and pans instead.
 */
export function fitOrHold(
    s: RelStage,
    minX: number, minY: number, maxX: number, maxY: number,
    focus?: { x: number; y: number },
    floor = MIN_READABLE_SCALE,
) {
    const { stage } = s
    const fit = Math.min(1,
        (stage.width() - 40) / Math.max(1, maxX - minX),
        (stage.height() - 40) / Math.max(1, maxY - minY))
    if (fit >= floor || !focus) {
        fitStage(s, minX, minY, maxX, maxY)
        return
    }
    stage.scale({ x: floor, y: floor })
    stage.position({
        x: clampPan(stage.width() / 2 - focus.x * floor, minX, maxX, stage.width(), floor),
        y: clampPan(stage.height() / 2 - focus.y * floor, minY, maxY, stage.height(), floor),
    })
}

/** Flip the selection ring onto whoever is picked, wherever discs are drawn. */
export function markSelection(s: RelStage, selectedId: string | null) {
    for (const [id, group] of s.shapes) {
        group.findOne<Konva.Circle>('.sel')?.visible(id === selectedId)
    }
}

/**
 * Keep the selected character on screen after a layout that moved them. The genogram re-roots under
 * the click, the arc and the sociogram re-thread, and switching views places everyone somewhere
 * else entirely — so the person you just picked can end up off the edge, which is exactly the
 * complaint: the chart jumps and you cannot find yourself in it.
 *
 * Only when they are actually out of sight. A view that already shows them should not lurch to
 * centre them every time you click, and the ring is enough on its own when they are on screen.
 */
export function holdSelection(s: RelStage, selectedId: string | null) {
    const { stage } = s
    if (!selectedId) return
    const group = s.shapes.get(selectedId)
    if (!group) return
    const scale = stage.scaleX()
    const x = group.x() * scale + stage.x()
    const y = group.y() * scale + stage.y()
    const pad = NODE_R * scale + 30
    if (x >= pad && x <= stage.width() - pad && y >= pad && y <= stage.height() - pad) return
    stage.position({
        x: stage.width() / 2 - group.x() * scale,
        y: stage.height() / 2 - group.y() * scale,
    })
}
