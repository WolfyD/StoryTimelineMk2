/**
 * The map window's tools — the three things a writer does *to* a map rather than looking at it:
 *
 * - `useMapModes`: one on-map edit at a time (move a place, set its footprint, design its label, place
 *   the compass), each handed over by an editor and handed back to it on Finish, with the label designer.
 * - `useMapCompass`: where the rose sits, how big it is, and which way is north.
 * - `useMapRuler`: the two-point pick that measures, and that tells the map its scale; and the scale bar.
 *
 * They share a file and nothing else: each is handed the page state it reads, so each can be tested on
 * its own.
 */
import { ref, computed, watch, type Ref } from 'vue'
import Konva from 'konva'
import { BackendAPI } from '@/bridge/api'
import { aimedAt, type MapStageNodes } from '@/composables/useMapStage'
import { scaleBar, distanceInUnits, formatDistance, lockAxis } from '@/utils/mapScale'
import { LABEL_LIFT, fitFontSize, labelDesigned, labelLineFrom, labelStartLine } from '@/utils/mapMarker'
import { diffMarker, mapMarkerStyle, pinMarkerStyle, serializeMarker, type MarkerStyle } from '@/utils/markerStyle'
import type { LocationItem, MapItem } from '@/types/models'

type Point = { x: number; y: number }
type Failed = (what: string, ex: unknown) => void

/**
 * Which on-map edit is running. Nothing on a map moves unless its own mode is on: a reader panning
 * about used to drag a village into the sea, and a modal's "Move on the map" button is the deliberate
 * act that earns the drag. Every mode came from an editor and goes back to it when it finishes.
 */
export type MapMode = null | 'place' | 'footprint' | 'label' | 'compass'

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

// ── Editing on the map: one mode at a time, handed over by an editor ───────────

export function useMapModes(o: {
    current: Ref<MapItem | null>
    ms: MapStageNodes
    mode: Ref<MapMode>
    editingPin: Ref<boolean>
    editingMap: Ref<boolean>
    placing: Ref<boolean>
    selectedId: Ref<string | null>
    stopPicking: () => void
    redrawPins: () => void
    failed: Failed
}) {
    const { current, ms, mode } = o
    /**
     * Which place the running mode is about. A drag on a map is only ever wanted right after asking for
     * it, so every one of these comes from a button in an editor and hands the editor back on Finish.
     */
    const modePin = ref('')
    const modeLoc = computed(() => current.value?.Locations.find(l => l.Id === modePin.value) ?? null)
    /** The name as it is being typed in the label designer, live on the map above its line. */
    const labelText = ref('')
    /** The line being drawn, as its two ends: screen pixels, offset from the pin. */
    let labelEnds = { a: { x: 0, y: 0 }, b: { x: 0, y: 0 } }
    let designGroup: Konva.Group | null = null
    /** The designer's own redraw, so typing a name can reach it. */
    let designPlace: (() => void) | null = null

    /** The two ends being dragged, as the style stores them. */
    const labelGeometry = () => labelLineFrom(labelEnds.a, labelEnds.b)

    /**
     * What one of a stored label pixel is worth on screen. A name held to the glass is stored in screen
     * pixels, so one is one; a name written on the ground is stored in map pixels, and the designer works
     * in screen pixels like every other overlay — so it multiplies on the way in and divides on the way
     * out. That the unit is the current zoom is the whole of it: a ground-written label is designed at the
     * zoom it is being looked at, and looks then exactly as it will at that zoom.
     */
    const labelUnit = (style: MarkerStyle) => (style.labelScales && ms.stage ? ms.stage.scaleX() : 1)

    /** The modal closes, the map lets go of exactly one thing, and Finish puts the modal back. */
    function enterMode(what: 'place' | 'footprint' | 'label', pin: LocationItem) {
        o.editingPin.value = false
        o.stopPicking()
        o.placing.value = false
        o.selectedId.value = pin.Id
        modePin.value = pin.Id
        labelText.value = pin.Name
        mode.value = what
    }

    /** The compass belongs to the map, not to a place, so it is handed over by the map's editor. */
    function placeCompass() {
        o.editingMap.value = false
        modePin.value = ''
        mode.value = 'compass'
    }

    /** Out of a mode without going back to any editor — what changing maps does. */
    function leaveMode() {
        mode.value = null
        modePin.value = ''
        clearDesign()
    }

    /** Finish: save whatever was designed, then put the editor back up where it came from. */
    async function finishMode() {
        const what = mode.value
        const pin = modeLoc.value
        if (what === 'label' && pin) await saveLabelDesign(pin)
        leaveMode()
        if (what === 'compass') o.editingMap.value = true
        else if (pin) o.editingPin.value = true
    }

    // A mode changes what is draggable, which is drawn into the nodes themselves.
    watch(mode, () => o.redrawPins())
    watch(labelText, () => designPlace?.())

    /**
     * What the designer drew, stored the way every other marker field is: the difference from what this
     * map's places look like anyway, so the line is this pin's and the rest keeps following the map.
     */
    async function saveLabelDesign(pin: LocationItem) {
        const map = current.value
        if (!map || !designGroup) return
        const style = pinMarkerStyle(pin, map)
        const { mid, len, angle } = labelGeometry()
        const unit = labelUnit(style)
        style.labelDx = Math.round(mid.x / unit)
        style.labelDy = Math.round(mid.y / unit)
        style.labelW = Math.round(len / unit)
        style.labelAngle = Math.round(angle)
        // `labelSide` is left alone: a drawn line is reason enough to draw the name, hidden or not.
        pin.Name = labelText.value.trim() || pin.Name
        pin.MarkerStyle = serializeMarker(diffMarker(style, mapMarkerStyle(map)))
        try {
            await BackendAPI.SaveLocation(pin)
        } catch (ex) {
            o.failed('Could not save the label', ex)
        }
    }

    function clearDesign() {
        designGroup?.destroy()
        designGroup = null
        designPlace = null
        ms.layer?.batchDraw()
    }

    /**
     * The label designer: the name standing on a line with an end to drag at either side. The line is the
     * whole of the setting — how long it is *is* the text size, and how it tilts is the label's angle, so
     * the two numbers a writer could never picture are now the thing they are looking at. Dragging the name
     * itself moves the line with it, and shift on an end keeps the line straight.
     *
     * It hangs off the pin inside `pinLayer`, so it is inverse-scaled with every other marker and stays the
     * same size on screen at every zoom — which is what the label it stands for is.
     */
    function drawDesign() {
        clearDesign()
        const map = current.value
        const pin = modeLoc.value
        if (!ms.pinLayer || !ms.stage || !map || !pin || mode.value !== 'label') return

        const style = pinMarkerStyle(pin, map)
        const start = labelStartLine(style, pin.Name, !!pin.ChildMapId)
        // A line already drawn for a ground-written name is in map pixels and has to come up to the screen.
        // A line being drawn for the first time was measured off the text itself, so it is screen pixels
        // already — which is also why the first drag of a ground-written name is where its scale is decided.
        const unit = labelDesigned(style) ? labelUnit(style) : 1
        const rad = (start.angle * Math.PI) / 180
        const len = start.len * unit
        const mid = { x: start.dx * unit, y: start.dy * unit }
        const half = { x: (Math.cos(rad) * len) / 2, y: (Math.sin(rad) * len) / 2 }
        labelEnds = {
            a: { x: mid.x - half.x, y: mid.y - half.y },
            b: { x: mid.x + half.x, y: mid.y + half.y },
        }

        const anchor = new Konva.Group({ x: pin.X * ms.baseW, y: pin.Y * ms.baseH })
        const line = new Konva.Group({ draggable: true })
        const rule = new Konva.Line({
            stroke: '#818cf8', strokeWidth: 2, dash: [6, 4],
            strokeScaleEnabled: false, hitStrokeWidth: 14,
        })
        // Listening, and inside the draggable group: dragging the name is dragging its line.
        const text = new Konva.Text({
            fontFamily: style.labelFont, fontStyle: '600', fill: style.labelColor ?? '#e2e8f0',
        })
        const ends = [0, 1].map(() => new Konva.Circle({
            radius: 6, fill: '#818cf8', stroke: '#0f172a', strokeWidth: 1.5,
            strokeScaleEnabled: false, draggable: true,
        }))
        /** One line's width at one pixel of font size: text width is linear in it, so it is measured once. */
        const probe = new Konva.Text({ fontSize: 100, fontFamily: style.labelFont, fontStyle: '600' })

        const place = () => {
            const { mid, len, angle } = labelGeometry()
            probe.text(labelText.value || 'Name')
            text.text(probe.text())
            text.fontSize(fitFontSize(len, probe.width() / 100))
            line.position(mid)
            line.rotation(angle)
            rule.points([-len / 2, 0, len / 2, 0])
            // Standing on the line, centred across it — the same lift `buildMarker` draws it with.
            text.position({ x: -text.width() / 2, y: -text.height() - LABEL_LIFT })
            ends[0]!.position({ x: -len / 2, y: 0 })
            ends[1]!.position({ x: len / 2, y: 0 })
            ms.layer?.batchDraw()
        }

        const cursor = (node: Konva.Node, shape: string) => {
            node.on('mouseenter', () => { if (ms.stage) ms.stage.container().style.cursor = shape })
            node.on('mouseleave', () => { if (ms.stage) ms.stage.container().style.cursor = '' })
        }
        cursor(rule, 'move')
        cursor(text, 'move')

        // The group moved; the ends it was built from have to agree, or the next drag jumps back.
        line.on('dragmove', () => {
            const { mid } = labelGeometry()
            const dx = line.x() - mid.x
            const dy = line.y() - mid.y
            for (const end of [labelEnds.a, labelEnds.b]) {
                end.x += dx
                end.y += dy
            }
        })
        ends.forEach((handle, i) => {
            cursor(handle, 'grab')
            handle.on('dragmove', e => {
                // In the anchor's frame, which is screen pixels from the pin — what is stored.
                const at = anchor.getRelativePointerPosition()
                if (!at) return
                const other = i === 0 ? labelEnds.b : labelEnds.a
                const moved = lockAxis(other, at, e.evt.shiftKey)
                if (i === 0) labelEnds.a = moved
                else labelEnds.b = moved
                place()
            })
        })

        line.add(rule)
        line.add(text)
        for (const handle of ends) line.add(handle)
        anchor.add(line)
        ms.pinLayer.add(anchor)
        designGroup = anchor
        designPlace = place
        place()
    }

    return { modePin, modeLoc, labelText, enterMode, placeCompass, leaveMode, finishMode, drawDesign }
}

// ── The compass: where it sits, how big, and which way is north ───────────────

/** Never nothing — a rose of no size could not be grabbed to make it bigger again. */
const compassSize = (map: MapItem | null) => Math.min(160, Math.max(24, map?.CompassSize || 38))

export function useMapCompass(o: {
    current: Ref<MapItem | null>
    mode: Ref<MapMode>
    viewRot: Ref<number>
    viewW: Ref<number>
    viewH: Ref<number>
    stageHost: Ref<HTMLElement | null>
    turnViewTo: (deg: number) => void
    straighten: () => void
    failed: Failed
}) {
    const { current, mode, viewRot } = o
    const rose = ref<HTMLElement | null>(null)

    /**
     * Where the rose sits: its stored 0..1 of the free space in the view, so a map placed on a wide
     * window still has its compass on screen on a narrow one.
     */
    const compassStyle = computed(() => {
        const map = current.value
        const size = compassSize(map)
        return {
            width: `${size}px`,
            height: `${size}px`,
            left: `${12 + clamp01(map?.CompassX ?? 1) * Math.max(0, o.viewW.value - size - 24)}px`,
            top: `${12 + clamp01(map?.CompassY ?? 0) * Math.max(0, o.viewH.value - size - 24)}px`,
        }
    })

    /**
     * A drag on a piece of the map's furniture: `move` gets every step of it and letting go saves the
     * map, since all three of these write a column.
     */
    function dragFurniture(move: (ev: PointerEvent) => void) {
        const map = current.value
        if (!map) return
        const up = () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            BackendAPI.SaveMap(map).catch(ex => o.failed('Could not save the compass', ex))
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
    }

    /**
     * Drag the rose and the needle follows the pointer — but which of the two angles gives way depends on
     * which one the reader is entitled to move.
     *
     * In *Place the compass* it is the map's own north, a fact about a picture that was not drawn square, and
     * it is saved. Any other time it is the view: the needle is held still under the finger and the map turns
     * under it, which is a reader tilting a map on a table and is not written down anywhere.
     */
    function turnNorth(e: PointerEvent) {
        const map = current.value
        const box = rose.value?.getBoundingClientRect()
        if (!map || !box) return
        // Where the needle is being pointed — the same reading the dial takes.
        const aimed = (ev: PointerEvent) => aimedAt(box, ev)

        if (mode.value === 'compass') {
            // The needle on screen is drawn at `NorthOffset + viewRot`, so a turned view has to come back out
            // of the angle before it is stored — otherwise placing north while tilted stores the tilt too.
            const move = (ev: PointerEvent) => {
                map.NorthOffset = Math.round((aimed(ev) - viewRot.value + 360) % 360)
            }
            dragFurniture(move)
            move(e)
            return
        }

        const move = (ev: PointerEvent) => o.turnViewTo(aimed(ev) - map.NorthOffset)
        const up = () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        move(e)
    }

    /** Double-click: north back to up in compass mode, otherwise the map back to square. */
    async function resetNorth() {
        const map = current.value
        if (!map) return
        if (mode.value !== 'compass') return o.straighten()
        map.NorthOffset = 0
        await BackendAPI.SaveMap(map)
    }

    /** The grip on the rose: the pointer becomes the middle of it, inside the view. */
    function moveCompass(e: PointerEvent) {
        const map = current.value
        const host = o.stageHost.value?.getBoundingClientRect()
        if (!map || !host) return
        const size = compassSize(map)
        const freeW = Math.max(1, host.width - size - 24)
        const freeH = Math.max(1, host.height - size - 24)
        const move = (ev: PointerEvent) => {
            map.CompassX = clamp01((ev.clientX - host.left - 12 - size / 2) / freeW)
            map.CompassY = clamp01((ev.clientY - host.top - 12 - size / 2) / freeH)
        }
        dragFurniture(move)
        move(e)
    }

    /** The corner on the rose: out from where it was grabbed, in whichever direction went further. */
    function sizeCompass(e: PointerEvent) {
        const map = current.value
        if (!map) return
        const from = { x: e.clientX, y: e.clientY, size: compassSize(map) }
        dragFurniture(ev => {
            const by = ((ev.clientX - from.x) + (ev.clientY - from.y)) / 2
            map.CompassSize = Math.min(160, Math.max(24, from.size + by))
        })
    }

    return { rose, compassStyle, turnNorth, resetNorth, moveCompass, sizeCompass }
}

// ── The ruler: measuring, and telling the map its scale ───────────────────────

export function useMapRuler(o: {
    current: Ref<MapItem | null>
    ms: MapStageNodes
    baseWidth: Ref<number>
    zoom: Ref<number>
    placing: Ref<boolean>
    scalePins: () => void
}) {
    const { current, ms, baseWidth } = o
    /** Which two-point pick is running, if any — measuring and calibrating want the same two clicks. */
    const picking = ref<null | 'measure' | 'calibrate'>(null)
    const pickPoints = ref<Point[]>([])
    /** Where the pointer is while only one end has been picked: the far end of the rubber-band line. */
    let pickHover: Point | null = null
    const calLength = ref(10)
    const calUnit = ref('miles')
    const calError = ref('')

    /** What the two picked points are apart, in the map's own units. */
    const pickedUnits = computed(() => {
        const [a, b] = pickPoints.value
        return current.value && a && b ? distanceInUnits(current.value, baseWidth.value, a, b) : 0
    })

    /** The scale bar: how wide it should be at this zoom, and the round number it reads. */
    const bar = computed(() =>
        current.value ? scaleBar(current.value, baseWidth.value, o.zoom.value) : { px: 0, label: '' })

    /** Whether the next measuring click is the far end of one already started. */
    const measuringFrom = computed(() => picking.value === 'measure' && pickPoints.value.length === 1)

    function startPicking(what: 'measure' | 'calibrate') {
        if (!current.value?.OverviewPath) return
        o.placing.value = false
        picking.value = what
        calError.value = ''
        calLength.value = current.value.ScaleLength
        calUnit.value = current.value.ScaleUnit
        clearPickPoints()
    }

    function stopPicking() {
        picking.value = null
        clearPickPoints()
    }

    function clearPickPoints() {
        pickPoints.value = []
        pickHover = null
        drawPickMarks()
    }

    /**
     * Where the click landed, in image pixels. A third click starts a fresh pair, and shift on the second
     * one takes the straight line the rubber band was already showing.
     */
    function addPickPoint(lock = false) {
        const at = ms.imageNode?.getRelativePointerPosition()
        if (!at) return
        const first = pickPoints.value[0]
        pickPoints.value = pickPoints.value.length >= 2
            ? [at]
            : [...pickPoints.value, first ? lockAxis(first, at, lock) : at]
        pickHover = null
        calError.value = ''
        drawPickMarks()
    }

    /** The pointer over the map: with one end down, the rubber band follows it. */
    function hoverAt(at: Point, lock: boolean) {
        if (!picking.value || pickPoints.value.length !== 1) return
        pickHover = lockAxis(pickPoints.value[0]!, at, lock)
        drawPickMarks()
    }

    /** Measure from a point — or to it, if one end is already down. */
    function measureAt(at: Point) {
        const first = measuringFrom.value ? pickPoints.value[0]! : null
        startPicking('measure')
        pickPoints.value = first ? [first, at] : [at]
        pickHover = null
        drawPickMarks()
    }

    /** A white line in a dark edge, drawn twice — one colour was always invisible on somebody's map. */
    function measureLine(a: Point, b: Point, dashed: boolean) {
        return ([['#0f172a', 4.5], ['#ffffff', 1.6]] as const).map(([stroke, strokeWidth]) =>
            new Konva.Line({
                points: [a.x, a.y, b.x, b.y],
                stroke, strokeWidth,
                dash: dashed ? [7, 5] : undefined,
                lineCap: 'round', strokeScaleEnabled: false,
            }))
    }

    /** What the line measures, on the line and on a plate: a bare number on a map cannot be read. */
    function distanceTag(a: Point, b: Point) {
        const map = current.value!
        const tag = new Konva.Label({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, name: 'pick-mark' })
        tag.add(new Konva.Tag({ fill: '#0f172aee', stroke: '#ffffff59', strokeWidth: 1, cornerRadius: 3 }))
        tag.add(new Konva.Text({
            text: `${formatDistance(distanceInUnits(map, baseWidth.value, a, b))} ${map.ScaleUnit}`,
            fontSize: 12, fontFamily: 'Inter, system-ui, sans-serif', fontStyle: '600',
            fill: '#e2e8f0', padding: 4,
        }))
        tag.offset({ x: tag.width() / 2, y: tag.height() / 2 })
        return tag
    }

    /**
     * Crosses where the clicks landed, the line between them, and how far that is. With only one click
     * down the line runs to the pointer instead, dashed, so what the second click will do is visible.
     */
    function drawPickMarks() {
        if (!ms.marks) return
        ms.marks.destroyChildren()
        const [a, b] = pickPoints.value
        const far = b ?? pickHover
        if (a && far) {
            for (const line of measureLine(a, far, !b)) ms.marks.add(line)
            if (current.value) ms.marks.add(distanceTag(a, far))
        }
        for (const p of pickPoints.value) {
            const cross = new Konva.Group({ x: p.x, y: p.y, name: 'pick-mark' })
            for (const points of [[-7, 0, 7, 0], [0, -7, 0, 7]]) {
                cross.add(new Konva.Line({ points, stroke: '#0f172a', strokeWidth: 4, lineCap: 'round' }))
                cross.add(new Konva.Line({ points, stroke: '#ffffff', strokeWidth: 1.6, lineCap: 'round' }))
            }
            ms.marks.add(cross)
        }
        o.scalePins()
        ms.layer?.batchDraw()
    }

    /**
     * The distance the writer typed for the two points they picked, which is what the map's scale now
     * means. Both this and typing a number into the editor write the same three columns.
     */
    async function applyCalibration() {
        const map = current.value
        const [a, b] = pickPoints.value
        if (!map || !a || !b) return
        const fraction = Math.hypot(b.x - a.x, b.y - a.y) / ms.baseW
        if (!(fraction > 0.002)) {
            calError.value = 'Those are practically the same spot — pick two points further apart.'
            return
        }
        if (!(calLength.value > 0)) {
            calError.value = 'A distance has to be more than nothing.'
            return
        }
        map.ScaleFraction = fraction
        map.ScaleLength = calLength.value
        map.ScaleUnit = calUnit.value.trim() || 'miles'
        await BackendAPI.SaveMap(map)
        stopPicking()
    }

    return {
        picking, pickPoints, calLength, calUnit, calError, pickedUnits, bar, measuringFrom,
        startPicking, stopPicking, clearPickPoints, addPickPoint, hoverAt, measureAt, drawPickMarks,
        applyCalibration,
    }
}
