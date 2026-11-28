/**
 * The map window's canvas: one Konva stage holding the picture and the layers drawn over it, and every
 * way the view moves — the wheel, the shift-drag box, the pad's buttons, a turn, a flight between two
 * views. What is drawn into the layers belongs to the page; this is the ground it is drawn on.
 *
 * The nodes live on `ms`, a plain object rather than refs: Konva redraws them itself, and a proxy over a
 * node is a cost on every frame of a flight for nothing Vue would show.
 */
import { ref, computed, watch, onScopeDispose } from 'vue'
import Konva from 'konva'
import { mediaUrl } from '@/utils/mediaUrl'
import { columnName, gridOf, squareOf } from '@/utils/mapGrid'
import {
    anchoredAt, betweenViews, centredOn, closeScaleFor, fitRectScale, turnedBy, turnedExtent, type View,
} from '@/utils/mapFootprint'
import { MAP_LABEL } from '@/utils/mapMarker'
import type { CastTiming } from '@/utils/mapCast'
import type { LocationItem, MapItem } from '@/types/models'

type Point = { x: number; y: number }

/** What the page answers for: the map on screen, and what a click, a move or a drag on it means. */
export interface MapStageHooks {
    current: () => MapItem | null
    /** A mode, a measurement or a pin drop is running — where shift already means "keep it straight". */
    busy: () => boolean
    /** The picture itself was clicked, not a pin on it, with no flight in the air. */
    click: (shift: boolean) => void
    /** The pointer moved over the stage; `at` is the map point under it. */
    hover: (at: Point, shift: boolean) => void
    /** A right-click on the backdrop. */
    menu: (e: MouseEvent) => void
    /** The map itself began (true) or finished (false) being dragged about. */
    panning: (on: boolean) => void
    /** The picture is in: draw what goes on it, before the view is placed. */
    drawPins: () => void
    /** The picture is on screen and the view placed — the moment to warm what comes next. */
    shown: (map: MapItem) => void
}

/** The stage and its layers, bottom to top in the order they are listed. */
export interface MapStageNodes {
    stage: Konva.Stage | null
    layer: Konva.Layer | null
    imageNode: Konva.Image | null
    /** The lettered squares, ruled straight onto the picture and under everything else. */
    gridBox: Konva.Group | null
    /** The footprints of the pins that are doors — map coordinates, so they zoom with the picture. */
    plots: Konva.Group | null
    /** A date range's roads and stays, under the pins so a pin at the end of a road is still a pin to click. */
    summary: Konva.Group | null
    marks: Konva.Group | null
    pinLayer: Konva.Group | null
    /** The characters crossing the map, above the pins: a traveller passing a town is in front of it. */
    movers: Konva.Group | null
    /** Set while a flight is in the air: calling it lands immediately on the destination. */
    skipFlight: (() => void) | null
    /** Map-image pixels: the canvas' own coordinate space, and what a pin's fraction multiplies up by. */
    baseW: number
    baseH: number
}

/** One press of a turn button. Fifteen degrees is a step a reader can see and count in. */
export const TURN_STEP = 15

/** How near north a dial drag has to come before it is taken as meaning north. Degrees. */
const DIAL_SNAP = 5

/**
 * Every map picture this window has already decoded is kept. A 2048px copy costs ~16 MB decoded and a
 * second or two of stutter to decode, and a journey passes through the same maps on the way back.
 *
 * ponytail: the last eight, oldest out first — enough for any trail a writer is actually walking, and
 * an LRU is not worth the bookkeeping until someone has more maps open than that at once.
 */
const PICTURE_CACHE = 8

/** Where a pointer is about the middle of `box`, clockwise from up, as the screen sees it. */
export const aimedAt = (box: DOMRect, ev: PointerEvent) =>
    (Math.atan2(ev.clientX - (box.left + box.width / 2),
                (box.top + box.height / 2) - ev.clientY) * 180 / Math.PI + 360) % 360

/**
 * `decode()` rather than `onload`, because a picture that has loaded is still decoded on the first
 * frame that draws it — which is exactly the frame a flight starts on, and is what made going into a
 * map feel like it stuck.
 */
async function decodePicture(url: string) {
    const img = new window.Image()
    img.src = url
    try {
        await img.decode()
    } catch (ex) {
        throw new Error(`The map image at ${url} could not be loaded: ${
            ex instanceof Error ? ex.message : String(ex)}`)
    }
    return img
}

export function useMapStage(hooks: MapStageHooks) {
    const ms: MapStageNodes = {
        stage: null, layer: null, imageNode: null, gridBox: null, plots: null, summary: null,
        marks: null, pinLayer: null, movers: null, skipFlight: null, baseW: 1, baseH: 1,
    }
    const stageHost = ref<HTMLDivElement | null>(null)
    let observer: ResizeObserver | null = null
    /** What the last frame of a drag cost, for the Debug build's readout in the cast window. */
    const cost: CastTiming = { frame: 0, sum: 0, draw: 0, paint: 0 }
    /** The three of those the overlays need, where Vue can see them change. */
    const baseWidth = ref(1)
    const baseHeight = ref(1)
    const zoom = ref(1)
    /**
     * Degrees the map is turned on screen. One angle for the window rather than one per map: it is how
     * the reader is holding the map, not a fact about any map — which is `NorthOffset`, and is saved.
     * Keeping it across a descent is also what makes the flight into a child map seamless while the view
     * is turned.
     */
    const viewRot = ref(0)
    /** The stage's own size, for the furniture that is placed as a fraction of it. */
    const viewW = ref(1)
    const viewH = ref(1)
    /** Natural width of the copy currently drawn — the swap to the sharper one is measured against it. */
    let drawnWidth = 0
    let detailShown = false
    /** The shift-drag zoom: the rectangle being drawn, and the map point the drag started from. */
    let band: Konva.Rect | null = null
    let bandFrom: Point | null = null

    function mountStage() {
        const host = stageHost.value
        if (!host || ms.stage) return
        viewW.value = host.clientWidth || 800
        viewH.value = host.clientHeight || 600
        const stage = ms.stage = new Konva.Stage({
            container: host,
            width: viewW.value,
            height: viewH.value,
            draggable: true,
        })
        const layer = ms.layer = new Konva.Layer()
        const imageNode = ms.imageNode = new Konva.Image({ image: undefined, x: 0, y: 0 })
        ms.pinLayer = new Konva.Group()
        ms.marks = new Konva.Group({ listening: false })
        ms.plots = new Konva.Group()
        // Listening for the heads' own menu; everything under them (roads, rings) is built deaf.
        ms.movers = new Konva.Group()
        ms.gridBox = new Konva.Group({ listening: false })
        ms.summary = new Konva.Group()
        layer.add(imageNode)
        // Ruled onto the picture, so everything a writer put on the map sits on top of the squares.
        layer.add(ms.gridBox)
        layer.add(ms.plots)
        layer.add(ms.summary)
        layer.add(ms.marks)
        layer.add(ms.pinLayer)
        layer.add(ms.movers)
        stage.add(layer)
        if (import.meta.env.DEV) {
            let t0 = 0
            layer.on('beforeDraw', () => { t0 = performance.now() })
            layer.on('draw', () => { cost.paint = performance.now() - t0 })
        }

        stage.on('wheel', e => {
            e.evt.preventDefault()
            // Reaching for the wheel mid-flight means "get me there" — it lands rather than fights.
            if (ms.skipFlight) return ms.skipFlight()
            const pointer = stage.getPointerPosition()
            if (pointer) zoomAbout(pointer, e.evt.deltaY > 0 ? 0.9 : 1.1)
        })

        // Shift-drag a rectangle and the view zooms until it fills the screen — the shortest way from a
        // continent to one bay. Not while a mode or a measurement is running, where shift already means
        // "keep this line straight".
        stage.on('mousedown', e => {
            if (!e.evt.shiftKey || e.evt.button !== 0) return
            if (hooks.busy() || !hooks.current()?.OverviewPath) return
            if (ms.skipFlight) return ms.skipFlight()
            const at = imageNode.getRelativePointerPosition()
            if (!at || !ms.marks) return
            bandFrom = { x: at.x, y: at.y }
            band = new Konva.Rect({
                x: at.x, y: at.y, width: 0, height: 0,
                // Map coordinates, so it stays over the ground it was drawn on, but an unscaled stroke, so
                // the line is one pixel whether the map is at 0.05× or 8×. Its own turn undoes the view's,
                // so the box a reader drags is square to the screen even while the map is held at an angle.
                rotation: -viewRot.value,
                stroke: '#fff', strokeWidth: 1, strokeScaleEnabled: false, dash: [6, 4],
                fill: 'rgba(255, 255, 255, 0.12)', listening: false,
            })
            ms.marks.add(band)
            window.addEventListener('mouseup', endBand, { once: true })
        })

        // The stage pans on a left drag, so a band has to take that drag away from it. Vetoed here rather
        // than by turning `draggable` off and on again: switching it back on makes Konva re-register its
        // own drag listener *behind* ours, so only the very first shift-drag would have won and every one
        // after it panned the map. `dragstart` fires before the stage is moved, so cancelling it moves
        // nothing.
        stage.on('dragstart', e => {
            if (band) stage.stopDrag()
            // A pin being moved says so here too, on its way up: only the map itself freezes the trails.
            else if (e.target === stage) hooks.panning(true)
        })
        stage.on('dragend', e => { if (e.target === stage) hooks.panning(false) })

        stage.on('mousemove', () => {
            if (!band || !bandFrom) return
            const at = imageNode.getRelativePointerPosition()
            if (!at) return
            // The corner stays where the drag began and only the size follows the pointer, in the band's
            // own screen-square frame. Dragging up or left makes that negative, which canvas draws the
            // same either way — and saves normalising a corner that is turned with the map.
            const size = turnedBy(at.x - bandFrom.x, at.y - bandFrom.y, viewRot.value)
            band.size({ width: size.x, height: size.y })
            layer.batchDraw()
        })

        // A click on the map itself lands a flight, or is the page's to read: a measurement, a pin
        // dropped, or the selection cleared.
        imageNode.on('click', e => {
            if (ms.skipFlight) ms.skipFlight()
            else hooks.click(e.evt.shiftKey)
        })

        stage.on('mousemove', e => {
            const at = imageNode.getRelativePointerPosition()
            if (at) hooks.hover(at, e.evt.shiftKey)
        })

        // Nothing on the map itself has a menu of the browser's worth having, so the stage grows its own —
        // and a right-click on the backdrop is about the map, not about any one place.
        stage.on('contextmenu', e => {
            e.evt.preventDefault()
            hooks.menu(e.evt)
        })

        observer = new ResizeObserver(() => {
            if (!ms.stage || !host.clientWidth) return
            viewW.value = host.clientWidth
            viewH.value = host.clientHeight
            ms.stage.width(host.clientWidth)
            ms.stage.height(host.clientHeight)
            ms.stage.batchDraw()
        })
        observer.observe(host)
    }

    onScopeDispose(() => {
        observer?.disconnect()
        ms.stage?.destroy()
        ms.stage = null
    })

    const pictures = new Map<string, Promise<HTMLImageElement>>()

    /**
     * A map picture, ready to be drawn without a hitch. The promise is what is kept, so the picture a
     * journey is warming and the one it then asks for are the same single fetch.
     */
    function loadImage(url: string) {
        const had = pictures.get(url)
        if (had) return had
        const load = decodePicture(url)
        pictures.set(url, load)
        // A picture that would not load is not remembered as one: asking again should try again.
        void load.catch(() => { if (pictures.get(url) === load) pictures.delete(url) })
        if (pictures.size > PICTURE_CACHE) pictures.delete(pictures.keys().next().value!)
        return load
    }

    /**
     * Draw the map on screen. `view` is where the stage has to be the instant it appears, for the flight
     * out — otherwise it opens with the whole map in view, which is where every map starts.
     */
    async function drawCurrent(view?: (w: number, h: number) => View) {
        const map = hooks.current()
        if (!map?.OverviewPath) {
            // A map with no image of its own must not leave the last one's on the canvas.
            ms.imageNode?.image(undefined)
            ms.pinLayer?.destroyChildren()
            ms.plots?.destroyChildren()
            ms.marks?.destroyChildren()
            ms.gridBox?.destroyChildren()
            ms.layer?.batchDraw()
            return
        }
        mountStage()
        if (!ms.stage || !ms.imageNode) return

        const img = await loadImage(mediaUrl(map.OverviewPath))
        ms.baseW = map.PictureWidth || img.naturalWidth
        ms.baseH = map.PictureHeight || img.naturalHeight
        baseWidth.value = ms.baseW
        baseHeight.value = ms.baseH
        drawnWidth = img.naturalWidth
        detailShown = map.DetailPath === map.OverviewPath
        ms.imageNode.image(img)
        ms.imageNode.size({ width: ms.baseW, height: ms.baseH })
        hooks.drawPins()
        // The squares are this picture's, so they are ruled on with it rather than a tick later.
        drawGrid()
        applyView(view ? view(ms.baseW, ms.baseH) : fitTransform())
        hooks.shown(map)
    }

    /**
     * The sharper copy, brought in once the overview is being stretched past its own pixels. Loaded once
     * and kept: it is the same bitmap the browser has already cached, and swapping back and forth on
     * every scroll tick would only flicker.
     */
    async function maybeSwapToDetail() {
        const map = hooks.current()
        if (detailShown || !ms.stage || !ms.imageNode || !map?.DetailPath) return
        if (ms.stage.scaleX() * ms.baseW <= drawnWidth * 1.15) return
        detailShown = true
        const img = await loadImage(mediaUrl(map.DetailPath))
        drawnWidth = img.naturalWidth
        ms.imageNode.image(img)
        ms.layer?.batchDraw()
    }

    /**
     * The scale at which a map of these dimensions is wholly in view. One definition of "fits" — and it
     * is the *turned* map that has to fit, or pressing Fit on a map held at an angle crops its corners off.
     */
    const fitScaleFor = (w: number, h: number) => {
        if (!ms.stage) return 1
        const box = turnedExtent(w, h, viewRot.value)
        return Math.min(ms.stage.width() / box.w, ms.stage.height() / box.h) * 0.96
    }

    /** The scale at which the whole map is in view. */
    const fitScale = () => fitScaleFor(ms.baseW, ms.baseH)

    /**
     * How close "looking at a place" is. Four times into the map left the arrival looking at the quarter
     * of the world the place sits in rather than at the place, which is not what anyone means by "show me
     * this on the map"; `closeScaleFor` says how far in this particular picture can go before it is only
     * a bigger blur. The wheel still goes to 12× for anyone who wants the brush strokes.
     */
    const closeScale = () => closeScaleFor(fitScale(), Math.max(ms.baseW, ms.baseH))

    /** Where the stage sits with one place in the middle of the screen. */
    const placeView = (loc: LocationItem, scale: number): View => centredOn(
        loc.X * ms.baseW, loc.Y * ms.baseH, scale, ms.stage?.width() ?? 0, ms.stage?.height() ?? 0, viewRot.value)

    /** Where the stage is standing, as the flights and the turns all want it. */
    const currentView = (): View =>
        ({ scale: ms.stage!.scaleX(), x: ms.stage!.x(), y: ms.stage!.y(), rot: ms.stage!.rotation() })

    /** The map point under a point of the screen, through whatever the view is doing — turn, zoom and all. */
    const mapPointAt = (at: Point) => ms.stage!.getAbsoluteTransform().copy().invert().point(at)

    /**
     * Slide and zoom until a place sits in the middle, so following a search result is a journey rather
     * than a jump cut. Going *into* a place is the page's descent, which is a different move.
     */
    function centreOn(locId: string) {
        const map = hooks.current()
        const loc = map?.Locations.find(l => l.Id === locId)
        const stage = ms.stage
        if (!stage || !loc || !map?.OverviewPath) return
        // Stay where the view already is if it is closer than this: arriving zoomed in and then being
        // pushed back out to a fixed distance is not what "show me this place" means. (The cap belongs to
        // how close to *go*, not to how close the reader is allowed to already be — outside it, this
        // pulled someone standing at 5× back out to 2× for the crime of asking where something was.)
        const to = placeView(loc, Math.max(stage.scaleX(), closeScale()))
        // The stage is already turned; only the scale and the position are being tweened here.
        // A flight that already landed here has nothing to correct, and 0.4s of tweening to where the
        // stage is standing reads as a hitch at the end of every journey.
        if (Math.abs(to.scale - stage.scaleX()) < 1e-3
            && Math.abs(to.x - stage.x()) < 1 && Math.abs(to.y - stage.y()) < 1) return
        stage.to({
            x: to.x,
            y: to.y,
            scaleX: to.scale,
            scaleY: to.scale,
            duration: 0.4,
            easing: Konva.Easings.EaseInOut,
            onUpdate: scalePins,
            onFinish: () => { scalePins(); void maybeSwapToDetail() },
        })
    }

    /**
     * Zoom about a point on the stage — the only zoom that does not lose what you were aiming at. The
     * wheel aims at the pointer, the +/− buttons at the middle of the view; the maths is the same.
     */
    function zoomAbout(at: Point, factor: number) {
        if (!ms.stage) return
        const next = Math.min(12, Math.max(0.02, ms.stage.scaleX() * factor))
        // Whatever was under that point stays under it: read the map point off the view as it stands,
        // then build the view that puts it back there. Turned or straight, the sentence is the same one.
        const on = mapPointAt(at)
        applyView(anchoredAt(on.x, on.y, at, next, ms.stage.rotation()))
        void maybeSwapToDetail()
    }

    /**
     * Letting go of a shift-drag: the rectangle becomes the view. Bound to the window rather than the
     * stage so a drag that finishes past the edge of the canvas still counts.
     */
    function endBand() {
        const rect = band
        band = null
        bandFrom = null
        if (!rect) return
        // Sides of the box as the screen sees them — which is what "fits the screen" is about, and what
        // the band was drawn in. The signs only said which way the drag went; the lengths are what is left.
        const w = Math.abs(rect.width())
        const h = Math.abs(rect.height())
        const corner = { x: rect.x(), y: rect.y() }
        const half = turnedBy(rect.width() / 2, rect.height() / 2, -viewRot.value)
        rect.destroy()
        ms.layer?.batchDraw()
        const stage = ms.stage
        // Measured on screen rather than on the map, so the floor means the same at every zoom: a
        // shift-click or a twitch is not a request to go anywhere.
        if (!stage || !ms.layer || w * zoom.value < 8 || h * zoom.value < 8) return
        // The same limits the wheel has — a box drawn round a doorway cannot zoom further than scrolling
        // to it.
        const scale = Math.min(12, Math.max(0.02, fitRectScale({ x: 0, y: 0, w, h }, stage.width(), stage.height())))
        void fly(
            centredOn(corner.x + half.x, corner.y + half.y, scale, stage.width(), stage.height(), viewRot.value),
            () => void maybeSwapToDetail(),
            0.25,
        )
    }

    /** The +/− buttons, about the middle of what is on screen. */
    const zoomBy = (factor: number) => {
        if (ms.skipFlight) return ms.skipFlight()
        if (ms.stage) zoomAbout({ x: ms.stage.width() / 2, y: ms.stage.height() / 2 }, factor)
    }

    /** The arrows: a fifth of the view at a time, gliding rather than jumping. */
    function panBy(dx: number, dy: number) {
        if (ms.skipFlight) return ms.skipFlight()
        const stage = ms.stage
        if (!stage) return
        stage.to({
            x: stage.x() + dx * stage.width() * 0.2,
            y: stage.y() + dy * stage.height() * 0.2,
            duration: 0.18,
            easing: Konva.Easings.EaseInOut,
            onUpdate: scalePins,
            onFinish: scalePins,
        })
    }

    /** Where the stage sits with the whole map in view: where every map opens, and where a flight out ends. */
    function fitTransform(): View {
        return centredOn(ms.baseW / 2, ms.baseH / 2, fitScale(), ms.stage?.width() ?? 0, ms.stage?.height() ?? 0,
            viewRot.value)
    }

    /**
     * Put the stage somewhere, with everything that has to hear about it. `draw` is false only inside a
     * flight, where the animation draws the layer itself and a second batched draw is a wasted frame on a
     * picture this big.
     */
    function applyView(at: View, draw = true) {
        const stage = ms.stage
        if (!stage) return
        stage.scale({ x: at.scale, y: at.scale })
        stage.rotation(at.rot ?? 0)
        stage.position({ x: at.x, y: at.y })
        // The stage is where the angle really lives; this is the copy the overlays and the rose read.
        viewRot.value = stage.rotation()
        scalePins()
        if (draw) stage.batchDraw()
    }

    /** The whole map in view, which is where every map starts. */
    const fitView = () => applyView(fitTransform())

    /**
     * Pins are drawn at a fixed size on screen, so zooming in does not grow them into blobs — and the
     * measurement's end crosses and the footprint handles with them. Everything that moves or scales the
     * view calls this, which makes it the one place the overlays can hear about it from.
     */
    function scalePins() {
        const stage = ms.stage
        if (!ms.pinLayer || !stage) return
        const inverse = 1 / stage.scaleX()
        // Turning the map turns its ground, never its writing: everything held at a fixed size on screen
        // is turned back the other way, so names stay readable and a grip stays square however the map is
        // held. It is also what keeps the editors honest — a drag inside an upright group is still screen
        // pixels.
        const back = -stage.rotation()
        const upright = (n: Konva.Node) => {
            n.scale({ x: inverse, y: inverse })
            n.rotation(back)
        }
        ms.pinLayer.getChildren().forEach(upright)
        // And back again for the names that asked to be part of the ground: a wrapper at the zoom inside a
        // pin group at its inverse is map space, so those names grow with the valley they are written across.
        const scale = stage.scaleX()
        const forward = stage.rotation()
        ms.pinLayer.find(`.${MAP_LABEL}`).forEach((n) => {
            n.scale({ x: scale, y: scale })
            n.rotation(forward)
        })
        ms.marks?.find('.pick-mark').forEach(upright)
        ms.plots?.find('.plot-handle').forEach(upright)
        ms.movers?.find('.cast-mark').forEach(upright)
        ms.summary?.find('.cast-mark').forEach(upright)
        zoom.value = stage.scaleX()
    }

    /**
     * The one flight, and the one way out of the air: the promise settles once the stage is at `to`,
     * whether the flight took it there or a wheel, a click or a button cut it short. `land` is the
     * caller's moment to put its own nodes in their final state, so a cut short and a finish look the same.
     *
     * Driven frame by frame rather than by a tween on the stage's own scale, because zoom has to move
     * geometrically to look like anything — `betweenViews` is where that is worked out and tested.
     */
    function fly(to: View, land: () => void, secs: number) {
        const from = currentView()
        return new Promise<void>(landed => {
            const flight = new Konva.Animation(frame => {
                const t = Math.min(1, (frame?.time ?? 0) / (secs * 1000))
                const eased = Konva.Easings.EaseInOut(t, 0, 1, 1)
                applyView(betweenViews(from, to, eased, ms.stage!.width(), ms.stage!.height()), false)
                if (t >= 1) ms.skipFlight?.()
            }, ms.layer)
            ms.skipFlight = () => {
                ms.skipFlight = null
                flight.stop()
                applyView(to)
                land()
                ms.layer!.batchDraw()
                landed()
            }
            flight.start()
        })
    }

    // ── Turning the map ──────────────────────────────────────────────────────────

    /**
     * The view that has the map held at `deg`, turned about the middle of the screen: whatever the reader
     * was looking at stays where they were looking. Turning about the map's own corner would throw the
     * place they are reading off the screen entirely.
     */
    function turnedView(deg: number): View | null {
        if (!ms.stage) return null
        const mid = { x: ms.stage.width() / 2, y: ms.stage.height() / 2 }
        const on = mapPointAt(mid)
        return anchoredAt(on.x, on.y, mid, ms.stage.scaleX(), ((deg % 360) + 360) % 360)
    }

    /** Hold the map at an angle. Nothing is saved: an angle is how the map is held, not what it is. */
    function turnViewTo(deg: number) {
        const to = turnedView(deg)
        if (to) applyView(to)
    }

    const turnViewBy = (step: number) => {
        if (ms.skipFlight) return ms.skipFlight()
        turnViewTo(viewRot.value + step)
    }

    /** Back to north-up, flown rather than snapped — a jump of 137° tells the reader nothing about where. */
    function straighten() {
        if (ms.skipFlight) return ms.skipFlight()
        const to = turnedView(0)
        if (to && ms.stage) void fly(to, () => {}, 0.3)
    }

    /** The dial in the nav pad. */
    const dial = ref<HTMLElement | null>(null)

    /** What the dial reads. 359.6 rounds to 360, which is a number no compass shows. */
    const degrees = computed(() => Math.round(viewRot.value) % 360)

    /**
     * Drag the dial and the map is held wherever it is pointed — no steps, so a coastline can be laid
     * flat. Near north it snaps, because square is the one angle a reader means *exactly* and no pointer
     * lands on 0.0°. The buttons under it are the same turn in countable steps, and the keyboard's only
     * way in.
     */
    function turnDial(e: PointerEvent) {
        if (ms.skipFlight) return ms.skipFlight()
        const box = dial.value?.getBoundingClientRect()
        if (!box) return
        const move = (ev: PointerEvent) => {
            const deg = aimedAt(box, ev)
            turnViewTo(deg < DIAL_SNAP || deg > 360 - DIAL_SNAP ? 0 : deg)
        }
        const up = () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        move(e)
    }

    // ── The lettered grid ────────────────────────────────────────────────────────

    /** Whether the squares are being shown. Per window and not saved: it is a reader looking. */
    const showGrid = ref(false)

    /**
     * The squares over the map on screen, or nothing until there is a picture to rule them onto. Asked of
     * the map rather than left to the clear in `drawCurrent`: this is watched, and a watcher that ran after
     * the clear would rule the last map's squares onto an empty canvas.
     */
    const grid = computed(() => {
        const map = hooks.current()
        return map?.OverviewPath ? gridOf(map, baseWidth.value, baseHeight.value) : null
    })

    /**
     * The whole grid is **one** node with a `sceneFunc` rather than a few hundred lines and labels.
     *
     * Not for the node count on its own — for what a node count would cost every frame. Lines and text as
     * their own nodes would each need inverse-scaling and counter-rotating on every wheel tick, the way
     * the pins do, and a flight would drag four hundred of them through sixty frames. Drawn here they are
     * arithmetic on a path the canvas already has to walk.
     *
     * It also buys the thing a printed grid cannot do: the label is repeated in every square, so the
     * square a reader has zoomed into names itself instead of leaving them to count columns back to an
     * edge that is off screen. Only the squares actually in view are lettered, so that costs nothing on a
     * fine grid.
     */
    function drawGrid() {
        if (!ms.gridBox) return
        ms.gridBox.destroyChildren()
        const g = showGrid.value ? grid.value : null
        if (!g) {
            ms.layer?.batchDraw()
            return
        }

        ms.gridBox.add(new Konva.Shape({
            listening: false,
            sceneFunc: ctx => {
                const stage = ms.stage
                if (!stage) return
                const zoom = stage.scaleX()
                const deg = stage.rotation()

                ctx.lineWidth = 1 / zoom
                ctx.strokeStyle = 'rgba(248, 250, 252, 0.34)'
                ctx.beginPath()
                for (let c = 0; c <= g.cols; c++) {
                    const x = Math.min(c * g.side, g.w)
                    ctx.moveTo(x, 0)
                    ctx.lineTo(x, g.h)
                }
                for (let r = 0; r <= g.rows; r++) {
                    const y = Math.min(r * g.side, g.h)
                    ctx.moveTo(0, y)
                    ctx.lineTo(g.w, y)
                }
                ctx.stroke()

                // A square too small on screen to hold its own name is left bare rather than smeared over.
                const onScreen = g.side * zoom
                if (onScreen < 34) return
                const size = Math.min(13 / zoom, g.side * 0.3)

                const pad = 4 / zoom
                // The name sits just inside the square's own top-left corner, which on a turned map is not
                // the top-left a reader sees. So the text is laid out *towards* the square rather than
                // always down and to the right: `into` is where the square lies from that corner, once the
                // map is held.
                const into = turnedBy(1, 1, deg)

                const corners = [
                    { x: 0, y: 0 }, { x: stage.width(), y: 0 },
                    { x: 0, y: stage.height() }, { x: stage.width(), y: stage.height() },
                ].map(mapPointAt)
                const first = (v: number) => Math.max(0, Math.floor(v / g.side))
                const last = (v: number, n: number) => Math.min(n - 1, Math.floor(v / g.side))
                const xs = corners.map(p => p.x)
                const ys = corners.map(p => p.y)

                ctx.font = `600 ${size}px system-ui, sans-serif`
                ctx.textAlign = into.x >= 0 ? 'left' : 'right'
                ctx.textBaseline = into.y >= 0 ? 'top' : 'bottom'
                ctx.fillStyle = 'rgba(248, 250, 252, 0.72)'
                for (let c = first(Math.min(...xs)); c <= last(Math.max(...xs), g.cols); c++) {
                    for (let r = first(Math.min(...ys)); r <= last(Math.max(...ys), g.rows); r++) {
                        // The name is printed on the ground but read by a person, so it is turned back
                        // upright about its own corner — the same bargain the pins strike in `scalePins`.
                        ctx.save()
                        ctx.translate(c * g.side + pad, r * g.side + pad)
                        if (deg) ctx.rotate((-deg * Math.PI) / 180)
                        ctx.fillText(`${columnName(c)}${r + 1}`, 0, 0)
                        ctx.restore()
                    }
                }
            },
        }))
        ms.layer?.batchDraw()
    }

    /** Where a place is, as a writer would cite it: `D7`, or nothing while the grid is off. */
    const squareFor = (loc: LocationItem) => (showGrid.value ? squareOf(loc.X, loc.Y, grid.value) : '')

    // The grid is the map's own and its labels are worked out from the view, so both of those move it.
    watch([showGrid, grid], () => drawGrid())

    return {
        ms, cost, stageHost, baseWidth, baseHeight, zoom, viewRot, viewW, viewH, dial, degrees, showGrid, grid,
        loadImage, drawCurrent, maybeSwapToDetail, fitScaleFor, closeScale, placeView, currentView, mapPointAt,
        centreOn, zoomAbout, zoomBy, panBy, fitTransform, applyView, fitView, scalePins, fly,
        turnViewTo, turnViewBy, straighten, turnDial, squareFor,
    }
}
