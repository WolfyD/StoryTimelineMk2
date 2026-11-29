import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { effectScope, nextTick, ref, shallowRef, type EffectScope } from 'vue'
import { flushPromises } from '@vue/test-utils'

/**
 * The map window's tools on their own: the on-map edit modes with the label designer, the compass, and
 * the ruler. Konva is the shared fake, so what each tool drew can be read back off the nodes. The page
 * test (MapApp.test.ts) drives the same tools through the window's buttons.
 */

vi.mock('konva', async () => ({ default: (await import('@/test/utils/fakeKonva')).Konva }))
vi.mock('@/bridge/api', () => ({
    logError: vi.fn(),
    BackendAPI: { SaveMap: vi.fn(), SaveLocation: vi.fn() },
}))

import Konva from 'konva'
import { konvaState, resetKonva } from '@/test/utils/fakeKonva'
import { BackendAPI } from '@/bridge/api'
import { clamp01, useMapCompass, useMapModes, useMapRuler, type MapMode } from '@/composables/useMapTools'
import { scaleBar } from '@/utils/mapScale'
import type { LocationItem, MapItem } from '@/types/models'

const saveMap = vi.mocked(BackendAPI.SaveMap)
const saveLocation = vi.mocked(BackendAPI.SaveLocation)

const loc = (over: Record<string, unknown> = {}) =>
    ({ Id: 'p', Name: 'Inn', X: 0.5, Y: 0.25, MarkerStyle: null, ChildMapId: null, ...over }) as unknown as LocationItem
const map = (over: Record<string, unknown> = {}) => ({
    Id: 'm', Name: 'M', OverviewPath: 'Maps/m.webp', MarkerStyle: null,
    ScaleFraction: 0.2, ScaleLength: 10, ScaleUnit: 'miles',
    NorthOffset: 0, CompassX: undefined, CompassY: undefined, CompassSize: 0,
    Locations: [loc()],
    ...over,
}) as unknown as MapItem

/** The stage nodes the tools draw into, as `useMapStage` would have made them (its `MapStageNodes`). */
function nodes(): any {
    const ms = {
        stage: new Konva.Stage({}), layer: new Konva.Layer({}), imageNode: new Konva.Image({} as never),
        gridBox: null, plots: null, summary: null, movers: null, skipFlight: null,
        marks: new Konva.Group({}), pinLayer: new Konva.Group({}),
        baseW: 1000, baseH: 500,
    } as any
    ms.layer.batchDraw = vi.fn()
    return ms
}

const scopes: EffectScope[] = []
function inScope<T>(fn: () => T): T {
    const scope = effectScope()
    scopes.push(scope)
    return scope.run(fn)!
}

const ev = (clientX: number, clientY: number) => ({ clientX, clientY }) as PointerEvent
const pointer = (type: string, clientX = 0, clientY = 0) =>
    window.dispatchEvent(new MouseEvent(type, { clientX, clientY }))

beforeEach(() => {
    resetKonva()
    saveMap.mockReset().mockResolvedValue(undefined as never)
    saveLocation.mockReset().mockResolvedValue(undefined as never)
})
afterEach(() => {
    for (const s of scopes.splice(0)) s.stop()
    pointer('pointerup')
})

it('clamp01 holds a value between nothing and all of it', () => {
    expect([clamp01(-0.5), clamp01(0.3), clamp01(7)]).toEqual([0, 0.3, 1])
})

// ── The ruler ────────────────────────────────────────────────────────────────

describe('useMapRuler', () => {
    function setup(m: MapItem | null = map()) {
        const current = shallowRef<MapItem | null>(m)
        const ms = nodes()
        const zoom = ref(1)
        const placing = ref(true)
        const scalePins = vi.fn()
        const r = inScope(() => useMapRuler({ current, ms, baseWidth: ref(1000), zoom, placing, scalePins }))
        return { r, ms, current, zoom, placing, scalePins }
    }
    const at = (x: number, y: number) => { konvaState.pointer = { x, y } }
    const lines = (ms: any) => ms.marks.getChildren().filter((c: any) => c.className === 'Line')
    const crosses = (ms: any) => ms.marks.getChildren().filter((c: any) => c.className === 'Group')
    const tagText = (ms: any) => ms.marks.findOne('Label')?.findOne('Text')?.text()

    it('will not pick on a map with no picture', () => {
        const { r, placing } = setup(map({ OverviewPath: '' }))
        r.startPicking('measure')
        expect(r.picking.value).toBeNull()
        expect(placing.value).toBe(true)
    })

    it('starting a pick ends placing, loads the map’s scale and clears the old points', () => {
        const { r, placing } = setup(map({ ScaleLength: 42, ScaleUnit: 'leagues' }))
        r.pickPoints.value = [{ x: 1, y: 1 }]
        r.calError.value = 'old'
        r.startPicking('calibrate')
        expect(r.picking.value).toBe('calibrate')
        expect(placing.value).toBe(false)
        expect([r.calLength.value, r.calUnit.value, r.calError.value]).toEqual([42, 'leagues', ''])
        expect(r.pickPoints.value).toEqual([])
    })

    it('stopping ends the pick and wipes its marks', () => {
        const { r, ms } = setup()
        r.startPicking('measure')
        at(0, 0); r.addPickPoint()
        r.stopPicking()
        expect(r.picking.value).toBeNull()
        expect(r.pickPoints.value).toEqual([])
        expect(ms.marks.getChildren()).toHaveLength(0)
    })

    it('a click adds a point, shift keeps the second straight, and a third starts a fresh pair', () => {
        const { r } = setup()
        r.startPicking('calibrate')
        r.calError.value = 'old'
        at(10, 20); r.addPickPoint()
        expect(r.calError.value).toBe('')
        at(100, 30); r.addPickPoint(true)
        expect(r.pickPoints.value).toEqual([{ x: 10, y: 20 }, { x: 100, y: 20 }])
        at(5, 5); r.addPickPoint()
        expect(r.pickPoints.value).toEqual([{ x: 5, y: 5 }])
    })

    it('a click with no picture node under it adds nothing', () => {
        const { r, ms } = setup()
        ms.imageNode = null
        r.addPickPoint()
        expect(r.pickPoints.value).toEqual([])
    })

    it('the rubber band follows the pointer only while one end is down', () => {
        const { r, ms } = setup()
        r.hoverAt({ x: 50, y: 50 }, false)
        expect(ms.marks.getChildren()).toHaveLength(0)

        r.startPicking('measure')
        at(0, 0); r.addPickPoint()
        r.hoverAt({ x: 300, y: 10 }, true)
        expect(lines(ms).map((l: any) => l.dash())).toEqual([[7, 5], [7, 5]])
        expect(lines(ms)[0].points()).toEqual([0, 0, 300, 0])
        // The plate reads the rubber band too, so the second click's distance is known before it is made.
        expect(tagText(ms)).toBe('15 miles')

        at(300, 400); r.addPickPoint()
        r.hoverAt({ x: 1, y: 1 }, false)
        expect(lines(ms)[0].points()).toEqual([0, 0, 300, 400])
    })

    it('points left over from a pick that has ended draw no rubber band', () => {
        const { r, ms } = setup()
        r.pickPoints.value = [{ x: 0, y: 0 }]
        r.hoverAt({ x: 50, y: 50 }, false)
        expect(ms.marks.getChildren()).toHaveLength(0)
    })

    it('two points draw a solid line, the distance on a plate, and a cross at each end', () => {
        const { r, ms, scalePins } = setup()
        r.startPicking('measure')
        at(0, 0); r.addPickPoint()
        scalePins.mockClear()
        at(300, 400); r.addPickPoint()
        expect(lines(ms).map((l: any) => l.dash())).toEqual([undefined, undefined])
        expect(lines(ms).map((l: any) => l.stroke())).toEqual(['#0f172a', '#ffffff'])
        // 500 image px at 10 miles per 200 px.
        expect(tagText(ms)).toBe('25 miles')
        expect(ms.marks.findOne('Label').position()).toEqual({ x: 150, y: 200 })
        expect(crosses(ms).map((c: any) => c.position())).toEqual([{ x: 0, y: 0 }, { x: 300, y: 400 }])
        expect(crosses(ms)[0].getChildren()).toHaveLength(4)
        expect(scalePins).toHaveBeenCalledTimes(1)
        expect(ms.layer.batchDraw).toHaveBeenCalled()
        expect(r.pickedUnits.value).toBe(25)
    })

    it('with no map there is no plate to read, and with no marks group nothing is drawn', () => {
        const { r, ms, current, scalePins } = setup()
        r.startPicking('measure')
        at(0, 0); r.addPickPoint()
        at(30, 40); r.addPickPoint()
        current.value = null
        r.drawPickMarks()
        expect(ms.marks.findOne('Label')).toBeUndefined()
        expect(lines(ms)).toHaveLength(2)
        expect(r.pickedUnits.value).toBe(0)

        scalePins.mockClear()
        ms.marks = null
        r.drawPickMarks()
        expect(scalePins).not.toHaveBeenCalled()
    })

    it('measuring from a point starts fresh; measuring again adds the far end; a third starts over', () => {
        const { r } = setup()
        r.measureAt({ x: 1, y: 2 })
        expect(r.picking.value).toBe('measure')
        expect(r.measuringFrom.value).toBe(true)
        r.measureAt({ x: 3, y: 4 })
        expect(r.pickPoints.value).toEqual([{ x: 1, y: 2 }, { x: 3, y: 4 }])
        expect(r.measuringFrom.value).toBe(false)
        r.measureAt({ x: 5, y: 6 })
        expect(r.pickPoints.value).toEqual([{ x: 5, y: 6 }])
    })

    it('measuring during a calibration starts a measurement instead of finishing the calibration', () => {
        const { r } = setup()
        r.startPicking('calibrate')
        at(1, 1); r.addPickPoint()
        expect(r.measuringFrom.value).toBe(false)
        r.measureAt({ x: 9, y: 9 })
        expect(r.picking.value).toBe('measure')
        expect(r.pickPoints.value).toEqual([{ x: 9, y: 9 }])
    })

    it('calibrating needs two points further apart than a fifth of a percent of the width', async () => {
        const { r, current } = setup()
        r.startPicking('calibrate')
        r.pickPoints.value = [{ x: 0, y: 0 }, { x: 2, y: 0 }]
        await r.applyCalibration()
        expect(r.calError.value).toMatch(/practically the same spot/)
        expect(saveMap).not.toHaveBeenCalled()
        expect(current.value!.ScaleFraction).toBe(0.2)
    })

    it('calibrating needs a distance of more than nothing', async () => {
        const { r } = setup()
        r.startPicking('calibrate')
        r.pickPoints.value = [{ x: 0, y: 0 }, { x: 3, y: 0 }]
        r.calLength.value = 0
        await r.applyCalibration()
        expect(r.calError.value).toBe('A distance has to be more than nothing.')
        r.calLength.value = NaN
        await r.applyCalibration()
        expect(r.calError.value).toBe('A distance has to be more than nothing.')
        expect(saveMap).not.toHaveBeenCalled()
    })

    it('a good calibration writes the three scale columns, saves and ends the pick', async () => {
        const { r, current } = setup()
        r.startPicking('calibrate')
        r.pickPoints.value = [{ x: 0, y: 0 }, { x: 300, y: 400 }]
        r.calLength.value = 7
        r.calUnit.value = '  '
        await r.applyCalibration()
        expect(current.value).toMatchObject({ ScaleFraction: 0.5, ScaleLength: 7, ScaleUnit: 'miles' })
        expect(saveMap).toHaveBeenCalledWith(current.value)
        expect(r.picking.value).toBeNull()

        r.startPicking('calibrate')
        r.pickPoints.value = [{ x: 0, y: 0 }, { x: 100, y: 0 }]
        r.calUnit.value = ' km '
        await r.applyCalibration()
        expect(current.value!.ScaleUnit).toBe('km')
    })

    it('calibrating with fewer than two points, or no map, does nothing', async () => {
        const { r, current } = setup()
        r.pickPoints.value = [{ x: 0, y: 0 }]
        await r.applyCalibration()
        current.value = null
        r.pickPoints.value = [{ x: 0, y: 0 }, { x: 300, y: 400 }]
        await r.applyCalibration()
        expect(saveMap).not.toHaveBeenCalled()
        expect(r.calError.value).toBe('')
    })

    it('the scale bar follows the zoom, and is nothing with no map', () => {
        const { r, current, zoom } = setup()
        zoom.value = 2.5
        expect(r.bar.value).toEqual(scaleBar(current.value!, 1000, 2.5))
        current.value = null
        expect(r.bar.value).toEqual({ px: 0, label: '' })
    })
})

// ── The modes and the label designer ─────────────────────────────────────────

describe('useMapModes', () => {
    function setup(m: MapItem | null = map()) {
        const current = shallowRef<MapItem | null>(m)
        const ms = nodes()
        const mode = ref<MapMode>(null)
        const editingPin = ref(true)
        const editingMap = ref(true)
        const placing = ref(true)
        const selectedId = ref<string | null>(null)
        const stopPicking = vi.fn()
        const redrawPins = vi.fn()
        const failed = vi.fn()
        const md = inScope(() => useMapModes({
            current, ms, mode, editingPin, editingMap, placing, selectedId, stopPicking, redrawPins, failed,
        }))
        return { md, ms, current, mode, editingPin, editingMap, placing, selectedId, stopPicking, redrawPins, failed }
    }
    /** A pin whose label line is already drawn: 100 px long, its middle 10 right and 20 up. */
    const designed = (over: Record<string, unknown> = {}) =>
        loc({ MarkerStyle: JSON.stringify({ labelW: 100, labelDx: 10, labelDy: -20, labelAngle: 0, ...over }) })
    const parts = (ms: any) => {
        const anchor = ms.pinLayer.getChildren()[0]
        const line = anchor?.getChildren()[0]
        return {
            anchor, line,
            rule: line?.findOne('Line'),
            text: line?.findOne('Text'),
            ends: line?.find('Circle') ?? [],
        }
    }
    const stored = (pin: LocationItem) => JSON.parse(pin.MarkerStyle ?? '{}')

    it('entering a mode closes the editor, stops other picks and hands over exactly one pin', () => {
        const s = setup()
        const pin = s.current.value!.Locations[0]!
        s.md.enterMode('footprint', pin)
        expect([s.editingPin.value, s.placing.value]).toEqual([false, false])
        expect(s.stopPicking).toHaveBeenCalled()
        expect(s.selectedId.value).toBe('p')
        expect(s.mode.value).toBe('footprint')
        expect(s.md.modeLoc.value).toBe(pin)
        expect(s.md.labelText.value).toBe('Inn')
    })

    it('placing the compass closes the map’s editor and is about no pin', () => {
        const s = setup()
        s.md.enterMode('place', s.current.value!.Locations[0]!)
        s.md.placeCompass()
        expect(s.editingMap.value).toBe(false)
        expect(s.mode.value).toBe('compass')
        expect(s.md.modeLoc.value).toBeNull()
    })

    it('a mode change redraws the pins, since it changes what can be dragged', async () => {
        const s = setup()
        s.mode.value = 'place'
        await nextTick()
        expect(s.redrawPins).toHaveBeenCalledTimes(1)
    })

    it('leaving a mode goes back to no editor and takes the designer off the map', () => {
        const s = setup(map({ Locations: [designed()] }))
        s.md.enterMode('label', s.current.value!.Locations[0]!)
        s.md.drawDesign()
        const { anchor } = parts(s.ms)
        s.editingPin.value = false
        s.md.leaveMode()
        expect(s.mode.value).toBeNull()
        expect(s.md.modePin.value).toBe('')
        expect(anchor.destroyed()).toBe(true)
        expect(s.ms.pinLayer.getChildren()).toHaveLength(0)
        expect(s.editingPin.value).toBe(false)
    })

    it('finishing a pin’s mode puts its editor back; finishing the compass puts the map’s back', async () => {
        const s = setup()
        s.md.enterMode('place', s.current.value!.Locations[0]!)
        await s.md.finishMode()
        expect([s.mode.value, s.editingPin.value]).toEqual([null, true])

        s.md.placeCompass()
        s.editingPin.value = false
        await s.md.finishMode()
        expect([s.editingMap.value, s.editingPin.value]).toEqual([true, false])
    })

    it('finishing a mode whose pin has gone opens no editor', async () => {
        const s = setup()
        s.md.enterMode('footprint', s.current.value!.Locations[0]!)
        s.current.value = map({ Locations: [] })
        await s.md.finishMode()
        expect(s.editingPin.value).toBe(false)
    })

    it('the designer is drawn only in label mode, and only with a stage, a map and its pin', () => {
        const s = setup(map({ Locations: [designed()] }))
        s.md.drawDesign()
        expect(s.ms.pinLayer.getChildren()).toHaveLength(0)
        s.md.enterMode('place', s.current.value!.Locations[0]!)
        s.md.drawDesign()
        expect(s.ms.pinLayer.getChildren()).toHaveLength(0)

        s.mode.value = 'label'
        s.ms.stage = null
        s.md.drawDesign()
        expect(s.ms.pinLayer.getChildren()).toHaveLength(0)
    })

    it('the designer stands on the pin with the line already drawn, the name above it', () => {
        const s = setup(map({ Locations: [designed()] }))
        s.md.enterMode('label', s.current.value!.Locations[0]!)
        s.md.drawDesign()
        const { anchor, line, rule, text, ends } = parts(s.ms)
        expect(anchor.position()).toEqual({ x: 500, y: 125 })
        expect(line.position()).toEqual({ x: 10, y: -20 })
        expect([line.rotation(), line.draggable()]).toEqual([0, true])
        expect(rule.points()).toEqual([-50, 0, 50, 0])
        expect(text.text()).toBe('Inn')
        expect(ends.map((e: any) => e.position())).toEqual([{ x: -50, y: 0 }, { x: 50, y: 0 }])
        expect(ends.every((e: any) => e.draggable())).toBe(true)
    })

    it('drawing the designer again replaces the old one rather than stacking a second', () => {
        const s = setup(map({ Locations: [designed()] }))
        s.md.enterMode('label', s.current.value!.Locations[0]!)
        s.md.drawDesign()
        s.md.drawDesign()
        expect(s.ms.pinLayer.getChildren()).toHaveLength(1)
    })

    it('typing the name redraws it on the line, and an empty name shows a placeholder', async () => {
        const s = setup(map({ Locations: [designed()] }))
        s.md.enterMode('label', s.current.value!.Locations[0]!)
        s.md.drawDesign()
        s.md.labelText.value = 'The Gilded Goose'
        await nextTick()
        expect(parts(s.ms).text.text()).toBe('The Gilded Goose')
        s.md.labelText.value = ''
        await nextTick()
        expect(parts(s.ms).text.text()).toBe('Name')
    })

    it('the line and the name show a move cursor, the ends a grab one', () => {
        const s = setup(map({ Locations: [designed()] }))
        s.md.enterMode('label', s.current.value!.Locations[0]!)
        s.md.drawDesign()
        const { rule, text, ends } = parts(s.ms)
        const style = s.ms.stage.container().style
        rule.fire('mouseenter'); expect(style.cursor).toBe('move')
        rule.fire('mouseleave'); expect(style.cursor).toBe('')
        text.fire('mouseenter'); expect(style.cursor).toBe('move')
        ends[1].fire('mouseenter'); expect(style.cursor).toBe('grab')
        ends[1].fire('mouseleave'); expect(style.cursor).toBe('')
    })

    it('dragging an end with shift keeps the line level, and Finish stores the new line', async () => {
        const s = setup(map({ Locations: [designed()] }))
        const pin = s.current.value!.Locations[0]!
        s.md.enterMode('label', pin)
        s.md.drawDesign()
        konvaState.pointer = { x: 100, y: -5 }
        parts(s.ms).ends[1].fire('dragmove', { shiftKey: true })
        expect(parts(s.ms).rule.points()).toEqual([-70, 0, 70, 0])
        await s.md.finishMode()
        expect(stored(pin)).toMatchObject({ labelDx: 30, labelDy: -20, labelW: 140 })
        expect(saveLocation).toHaveBeenCalledWith(pin)
        expect(s.editingPin.value).toBe(true)
    })

    it('dragging the first end without shift tilts the line', async () => {
        const s = setup(map({ Locations: [designed()] }))
        const pin = s.current.value!.Locations[0]!
        s.md.enterMode('label', pin)
        s.md.drawDesign()
        konvaState.pointer = { x: -40, y: -120 }
        parts(s.ms).ends[0].fire('dragmove')
        // From (-40,-120) to (60,-20): 45° down to the right.
        expect(parts(s.ms).line.rotation()).toBeCloseTo(45)
        await s.md.finishMode()
        expect(stored(pin)).toMatchObject({ labelDx: 10, labelDy: -70, labelAngle: 45, labelW: 141 })
    })

    it('an end dragged with no pointer position stays where it was', () => {
        const s = setup(map({ Locations: [designed()] }))
        s.md.enterMode('label', s.current.value!.Locations[0]!)
        s.md.drawDesign()
        konvaState.pointer = null as never
        parts(s.ms).ends[0].fire('dragmove')
        expect(parts(s.ms).rule.points()).toEqual([-50, 0, 50, 0])
    })

    it('dragging the name moves both ends with it', async () => {
        const s = setup(map({ Locations: [designed()] }))
        const pin = s.current.value!.Locations[0]!
        s.md.enterMode('label', pin)
        s.md.drawDesign()
        const { line } = parts(s.ms)
        line.position({ x: 60, y: 5 })
        line.fire('dragmove')
        // A later end drag starts from the moved line, not from where it was.
        konvaState.pointer = { x: 110, y: 5 }
        parts(s.ms).ends[1].fire('dragmove')
        expect(parts(s.ms).line.position()).toEqual({ x: 60, y: 5 })
        await s.md.finishMode()
        expect(stored(pin)).toMatchObject({ labelDx: 60, labelDy: 5, labelW: 100 })
    })

    it('a name written on the ground is designed in screen pixels and stored in map pixels', async () => {
        const s = setup(map({ Locations: [designed({ labelScales: true })] }))
        const pin = s.current.value!.Locations[0]!
        s.ms.stage.scaleX(2)
        s.md.enterMode('label', pin)
        s.md.drawDesign()
        expect(parts(s.ms).line.position()).toEqual({ x: 20, y: -40 })
        expect(parts(s.ms).rule.points()).toEqual([-100, 0, 100, 0])
        await s.md.finishMode()
        expect(stored(pin)).toMatchObject({ labelDx: 10, labelDy: -20, labelW: 100 })
    })

    it('Finish takes the typed name, trimmed, but never blanks it', async () => {
        const s = setup(map({ Locations: [designed()] }))
        const pin = s.current.value!.Locations[0]!
        s.md.enterMode('label', pin)
        s.md.drawDesign()
        s.md.labelText.value = '  Goose  '
        await s.md.finishMode()
        expect(pin.Name).toBe('Goose')

        s.md.enterMode('label', pin)
        s.md.drawDesign()
        s.md.labelText.value = '   '
        await s.md.finishMode()
        expect(pin.Name).toBe('Goose')
    })

    it('only what differs from the map’s own look is stored', async () => {
        const s = setup(map({
            MarkerStyle: JSON.stringify({ labelW: 100, labelDx: 10, labelDy: -20 }),
            Locations: [loc()],
        }))
        const pin = s.current.value!.Locations[0]!
        s.md.enterMode('label', pin)
        s.md.drawDesign()
        await s.md.finishMode()
        expect(pin.MarkerStyle).toBeNull()
    })

    it('Finish saves a label only from label mode, even with a designer still standing', async () => {
        const s = setup(map({ Locations: [designed()] }))
        const pin = s.current.value!.Locations[0]!
        s.md.enterMode('label', pin)
        s.md.drawDesign()
        s.md.enterMode('place', pin)
        await s.md.finishMode()
        expect(saveLocation).not.toHaveBeenCalled()
    })

    it('a first-time line for a ground-written name is measured off the text, so zoom does not stretch it', () => {
        // The fake measures no text; this one is 60 × 12 at any size, enough to place a line under it.
        const T = (Konva as any).Text.prototype
        T.width = function () { return this.attrs.width ?? 60 }
        T.height = function () { return this.attrs.height ?? 12 }
        try {
            const at = (zoom: number) => {
                const s = setup(map({ Locations: [loc({ MarkerStyle: JSON.stringify({ labelScales: true }) })] }))
                s.ms.stage.scaleX(zoom)
                s.md.enterMode('label', s.current.value!.Locations[0]!)
                s.md.drawDesign()
                return { pos: parts(s.ms).line.position(), points: parts(s.ms).rule.points() }
            }
            const one = at(1)
            expect(Number.isFinite(one.pos.x)).toBe(true)
            expect(at(3)).toEqual(one)
        } finally {
            delete T.width
            delete T.height
        }
    })

    it('Finish in label mode with no designer drawn saves nothing', async () => {
        const s = setup()
        s.md.enterMode('label', s.current.value!.Locations[0]!)
        await s.md.finishMode()
        expect(saveLocation).not.toHaveBeenCalled()
        expect(s.editingPin.value).toBe(true)
    })

    it('a label that will not save is reported, and the editor still comes back', async () => {
        const s = setup(map({ Locations: [designed()] }))
        const boom = new Error('disk full')
        saveLocation.mockRejectedValueOnce(boom)
        s.md.enterMode('label', s.current.value!.Locations[0]!)
        s.md.drawDesign()
        await s.md.finishMode()
        expect(s.failed).toHaveBeenCalledWith('Could not save the label', boom)
        expect(s.editingPin.value).toBe(true)
    })
})

// ── The compass ──────────────────────────────────────────────────────────────

describe('useMapCompass', () => {
    function setup(m: MapItem | null = map()) {
        const current = shallowRef<MapItem | null>(m)
        const mode = ref<MapMode>(null)
        const viewRot = ref(0)
        const stageHost = ref<HTMLElement | null>(document.createElement('div'))
        stageHost.value!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300 }) as DOMRect
        const turnViewTo = vi.fn()
        const straighten = vi.fn()
        const failed = vi.fn()
        const c = inScope(() => useMapCompass({
            current, mode, viewRot, viewW: ref(400), viewH: ref(300), stageHost, turnViewTo, straighten, failed,
        }))
        c.rose.value = document.createElement('div')
        c.rose.value.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect
        return { c, current, mode, viewRot, stageHost, turnViewTo, straighten, failed }
    }

    it('sits top right by default, at the standard size', () => {
        const { c } = setup()
        expect(c.compassStyle.value).toEqual({ width: '38px', height: '38px', left: '350px', top: '12px' })
    })

    it('is never smaller than a grip nor bigger than a banner, and never off the view', () => {
        const { c, current } = setup(map({ CompassSize: 10, CompassX: -3, CompassY: 9 }))
        expect(c.compassStyle.value).toEqual({ width: '24px', height: '24px', left: '12px', top: '264px' })
        current.value = map({ CompassSize: 999, CompassX: 0.5, CompassY: 0.5 })
        expect(c.compassStyle.value).toMatchObject({ width: '160px', left: '120px', top: '70px' })
        current.value = null
        expect(c.compassStyle.value.width).toBe('38px')
    })

    it('in a view too small for it, it sits at the corner', () => {
        const current = shallowRef<MapItem | null>(map({ CompassSize: 100 }))
        const c = inScope(() => useMapCompass({
            current, mode: ref(null), viewRot: ref(0), viewW: ref(50), viewH: ref(50),
            stageHost: ref(null), turnViewTo: vi.fn(), straighten: vi.fn(), failed: vi.fn(),
        }))
        expect(c.compassStyle.value).toMatchObject({ left: '12px', top: '12px' })
    })

    it('placing the compass sets the map’s north, less the view’s own turn, and saves on letting go', async () => {
        const { c, current, mode, viewRot } = setup()
        mode.value = 'compass'
        viewRot.value = 30
        c.turnNorth(ev(100, 50))
        expect(current.value!.NorthOffset).toBe(60)
        pointer('pointermove', 50, 100)
        expect(current.value!.NorthOffset).toBe(150)
        expect(saveMap).not.toHaveBeenCalled()
        pointer('pointerup')
        expect(saveMap).toHaveBeenCalledWith(current.value)
        pointer('pointermove', 0, 50)
        expect(current.value!.NorthOffset).toBe(150)
    })

    it('any other time, turning the needle turns the view and writes nothing', () => {
        const { c, current, turnViewTo } = setup(map({ NorthOffset: 20 }))
        c.turnNorth(ev(100, 50))
        expect(turnViewTo).toHaveBeenLastCalledWith(70)
        pointer('pointermove', 50, 100)
        expect(turnViewTo).toHaveBeenLastCalledWith(160)
        pointer('pointerup')
        pointer('pointermove', 0, 50)
        expect(turnViewTo).toHaveBeenCalledTimes(2)
        expect(saveMap).not.toHaveBeenCalled()
        expect(current.value!.NorthOffset).toBe(20)
    })

    it('with no rose or no map, the needle cannot be turned', () => {
        const s = setup()
        s.c.rose.value = null
        s.c.turnNorth(ev(100, 50))
        s.current.value = null
        s.c.rose.value = document.createElement('div')
        s.c.turnNorth(ev(100, 50))
        expect(s.turnViewTo).not.toHaveBeenCalled()
    })

    it('a double-click puts north back up in compass mode, and the map back square otherwise', async () => {
        const { c, current, mode, straighten } = setup(map({ NorthOffset: 45 }))
        await c.resetNorth()
        expect(straighten).toHaveBeenCalledTimes(1)
        expect(current.value!.NorthOffset).toBe(45)
        expect(saveMap).not.toHaveBeenCalled()

        mode.value = 'compass'
        await c.resetNorth()
        expect(current.value!.NorthOffset).toBe(0)
        expect(saveMap).toHaveBeenCalledWith(current.value)
        expect(straighten).toHaveBeenCalledTimes(1)

        current.value = null
        await c.resetNorth()
        expect(saveMap).toHaveBeenCalledTimes(1)
    })

    it('the grip puts the rose’s middle under the pointer, inside the view, and saves on letting go', () => {
        const { c, current } = setup()
        // 338 × 238 px of free space for a 38 px rose in a 400 × 300 view.
        c.moveCompass(ev(12 + 19 + 169, 12 + 19 + 119))
        expect([current.value!.CompassX, current.value!.CompassY]).toEqual([0.5, 0.5])
        pointer('pointermove', 9999, -9999)
        expect([current.value!.CompassX, current.value!.CompassY]).toEqual([1, 0])
        pointer('pointerup')
        expect(saveMap).toHaveBeenCalledTimes(1)
        pointer('pointermove', 200, 150)
        expect(current.value!.CompassX).toBe(1)
    })

    it('the grip does nothing with no view to place it in', () => {
        const { c, current, stageHost } = setup()
        stageHost.value = null
        c.moveCompass(ev(200, 150))
        expect(current.value!.CompassX).toBeUndefined()
    })

    it('the corner sizes it by however far it went, within its limits', () => {
        const { c, current } = setup()
        c.sizeCompass(ev(0, 0))
        pointer('pointermove', 20, 40)
        expect(current.value!.CompassSize).toBe(68)
        pointer('pointermove', 1000, 1000)
        expect(current.value!.CompassSize).toBe(160)
        pointer('pointermove', -1000, -1000)
        expect(current.value!.CompassSize).toBe(24)
        pointer('pointerup')
        expect(saveMap).toHaveBeenCalledTimes(1)
    })

    it('a compass that will not save is reported', async () => {
        const { c, failed } = setup()
        const boom = new Error('locked')
        saveMap.mockRejectedValueOnce(boom)
        c.sizeCompass(ev(0, 0))
        pointer('pointerup')
        await flushPromises()
        expect(failed).toHaveBeenCalledWith('Could not save the compass', boom)
    })

    it('with no map, neither grip nor corner starts a drag', () => {
        const { c, current } = setup()
        current.value = null
        c.moveCompass(ev(1, 1))
        c.sizeCompass(ev(1, 1))
        pointer('pointerup')
        expect(saveMap).not.toHaveBeenCalled()
    })
})
