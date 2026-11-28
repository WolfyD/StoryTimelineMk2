import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue'

/**
 * The map window's stage on its own: the picture, the layers over it, and every way the view moves.
 * Konva is the shared fake, whose animations run only when a test steps them, so a flight can be
 * stopped halfway. The page test (MapApp.test.ts) covers the same stage through the window's buttons.
 */

vi.mock('konva', async () => ({ default: (await import('@/test/utils/fakeKonva')).Konva }))

import { konvaState, resetKonva } from '@/test/utils/fakeKonva'
import { useMapStage, aimedAt, TURN_STEP, type MapStageHooks } from '@/composables/useMapStage'
import { fitRectScale } from '@/utils/mapFootprint'
import { MAP_LABEL } from '@/utils/mapMarker'
import type { LocationItem, MapItem } from '@/types/models'

const bad = new Set<string>()
const fetched: string[] = []
class FakeImage {
    src = ''
    naturalWidth = 1000
    naturalHeight = 500
    decode() {
        fetched.push(this.src)
        return bad.has(this.src) ? Promise.reject(new Error('EncodingError')) : Promise.resolve()
    }
}

let resized: (() => void) | null = null
let disconnected = false
class FakeObserver {
    constructor(fn: () => void) { resized = fn }
    observe() {}
    disconnect() { disconnected = true }
}

const loc = (Id: string, X: number, Y: number) => ({ Id, X, Y, Name: Id }) as unknown as LocationItem
const map = (over: Record<string, unknown> = {}) => ({
    Id: 'm', Name: 'M', OverviewPath: 'Maps/m.webp', DetailPath: 'Maps/m-big.webp',
    PictureWidth: 2000, PictureHeight: 1000, GridCols: 0,
    Locations: [loc('a', 0.5, 0.5), loc('b', 0.1, 0.2)],
    ...over,
}) as unknown as MapItem

const scopes: EffectScope[] = []

function setup(m: MapItem | null = map()) {
    const current = shallowRef<MapItem | null>(m)
    const calls = {
        busy: false,
        click: [] as boolean[],
        hover: [] as { at: { x: number; y: number }; shift: boolean }[],
        menu: [] as MouseEvent[],
        panning: [] as boolean[],
        /** The stage's scale when the pins were asked for: before the view is placed. */
        drawPins: [] as number[],
        shown: [] as { map: MapItem; scale: number }[],
    }
    let api!: ReturnType<typeof useMapStage>
    const hooks: MapStageHooks = {
        current: () => current.value,
        busy: () => calls.busy,
        click: shift => calls.click.push(shift),
        hover: (at, shift) => calls.hover.push({ at, shift }),
        menu: e => calls.menu.push(e),
        panning: on => calls.panning.push(on),
        drawPins: () => calls.drawPins.push(api.ms.stage!.scaleX()),
        shown: m => calls.shown.push({ map: m, scale: api.ms.stage!.scaleX() }),
    }
    const scope = effectScope()
    scopes.push(scope)
    api = scope.run(() => useMapStage(hooks))!
    api.stageHost.value = document.createElement('div')
    return { api, current, calls, scope }
}

/** A stage with the picture drawn and the whole map in view. */
async function drawn(m: MapItem | null = map()) {
    const s = setup(m)
    await s.api.drawCurrent()
    return { ...s, stage: s.api.ms.stage as any }
}

/** The map point under a point of the screen, read off the fake's own transform. */
const under = (stage: any, x: number, y: number) => stage.getAbsoluteTransform().copy().invert().point({ x, y })

/** What the picture node is showing. */
const shown = (api: ReturnType<typeof useMapStage>) => (api.ms.imageNode as any).image()?.src as string | undefined

/** Long enough for a picture to decode and whatever waits on it to run. */
const settle = () => new Promise(r => setTimeout(r, 0))

/** Every animation running, stepped to `ms` after its start. */
const step = (ms: number) => [...konvaState.running].forEach(a => a.fn({ time: ms }))

beforeEach(() => {
    resetKonva()
    bad.clear()
    fetched.length = 0
    resized = null
    disconnected = false
    vi.stubGlobal('Image', FakeImage)
    vi.stubGlobal('ResizeObserver', FakeObserver)
})

afterEach(() => {
    while (scopes.length) scopes.pop()!.stop()
    vi.unstubAllGlobals()
})

// The whole map in view: min(800 / 2000, 600 / 1000) × 0.96, centred on (1000, 500).
const FIT = 0.384

describe('useMapStage — drawing the map', () => {
    it('mounts once, the layers in order, the picture at the map’s own size and the whole of it in view', async () => {
        const { api, calls, stage } = await drawn()
        expect(konvaState.stages).toHaveLength(1)
        expect(stage.width()).toBe(800)
        expect(stage.height()).toBe(600)
        const layer = stage.children[0]
        expect(layer.children.map((n: any) => n.className)).toEqual(['Image', 'Group', 'Group', 'Group', 'Group', 'Group', 'Group'])
        const { ms } = api
        const order = [ms.imageNode, ms.gridBox, ms.plots, ms.summary, ms.marks, ms.pinLayer, ms.movers]
        expect(layer.children.every((n: unknown, i: number) => n === order[i])).toBe(true)
        expect(ms.marks!.listening()).toBe(false)
        expect(ms.gridBox!.listening()).toBe(false)
        expect([ms.baseW, ms.baseH, api.baseWidth.value, api.baseHeight.value]).toEqual([2000, 1000, 2000, 1000])
        expect(ms.imageNode!.size()).toEqual({ width: 2000, height: 1000 })
        expect(shown(api)).toContain('Maps/m.webp')
        expect(stage.scaleX()).toBeCloseTo(FIT, 9)
        expect(stage.x()).toBeCloseTo(400 - 1000 * FIT, 9)
        expect(stage.y()).toBeCloseTo(300 - 500 * FIT, 9)
        expect(api.zoom.value).toBeCloseTo(FIT, 9)
        // Pins first, at the old view; the warming after, with the view placed.
        expect(calls.drawPins).toEqual([1])
        expect(calls.shown).toHaveLength(1)
        expect(calls.shown[0]!.scale).toBeCloseTo(FIT, 9)

        await api.drawCurrent()
        expect(konvaState.stages).toHaveLength(1)
    })

    it('takes the picture’s own size when the map does not say, and opens where it is told to', async () => {
        const s = setup(map({ PictureWidth: null, PictureHeight: null }))
        await s.api.drawCurrent((w, h) => ({ scale: 2, x: -w, y: -h, rot: 30 }))
        expect([s.api.ms.baseW, s.api.ms.baseH]).toEqual([1000, 500])
        const stage = s.api.ms.stage!
        expect([stage.scaleX(), stage.x(), stage.y(), stage.rotation(), s.api.viewRot.value]).toEqual([2, -1000, -500, 30, 30])
    })

    it('clears the last map off the canvas for one with no picture, and draws nothing new', async () => {
        const { api, current, calls } = await drawn()
        api.ms.pinLayer!.add({ className: 'Group', parent: null } as any)
        api.ms.plots!.add({} as any)
        api.ms.marks!.add({} as any)
        api.ms.gridBox!.add({} as any)
        current.value = map({ OverviewPath: null })
        await api.drawCurrent()
        expect(shown(api)).toBeUndefined()
        for (const g of [api.ms.pinLayer, api.ms.plots, api.ms.marks, api.ms.gridBox]) expect(g!.getChildren()).toHaveLength(0)
        expect(calls.shown).toHaveLength(1)
    })

    it('does nothing at all without a picture or a host to put the stage in', async () => {
        const blank = setup(map({ OverviewPath: null }))
        await blank.api.drawCurrent()
        const hostless = setup()
        hostless.api.stageHost.value = null
        await hostless.api.drawCurrent()
        expect(konvaState.stages).toHaveLength(0)
        expect(hostless.calls.drawPins).toEqual([])
    })

    it('keeps up with the window: the stage takes the host’s size, but not a host folded to nothing', async () => {
        const { api, stage } = await drawn()
        const host = api.stageHost.value!
        Object.defineProperty(host, 'clientWidth', { value: 0, configurable: true })
        resized!()
        expect(stage.width()).toBe(800)
        Object.defineProperty(host, 'clientWidth', { value: 1200, configurable: true })
        Object.defineProperty(host, 'clientHeight', { value: 700, configurable: true })
        resized!()
        expect([stage.width(), stage.height(), api.viewW.value, api.viewH.value]).toEqual([1200, 700, 1200, 700])
    })

    it('lets go of the stage when the window does', async () => {
        const { api, scope, stage } = await drawn()
        scope.stop()
        expect(disconnected).toBe(true)
        expect(stage.destroyed()).toBe(true)
        expect(api.ms.stage).toBeNull()
    })
})

describe('useMapStage — the pictures', () => {
    it('fetches a picture once, however many times it is asked for', async () => {
        const { api } = setup()
        const a = api.loadImage('/media/x.webp')
        expect(api.loadImage('/media/x.webp')).toBe(a)
        await a
        expect(fetched).toEqual(['/media/x.webp'])
    })

    it('says which picture would not load, and tries it again when asked again', async () => {
        const { api } = setup()
        bad.add('/media/x.webp')
        const first = api.loadImage('/media/x.webp')
        await expect(first).rejects.toThrow('The map image at /media/x.webp could not be loaded: EncodingError')
        bad.clear()
        await expect(api.loadImage('/media/x.webp')).resolves.toBeInstanceOf(FakeImage)
        expect(fetched).toEqual(['/media/x.webp', '/media/x.webp'])
    })

    it('keeps the last eight, dropping the oldest', async () => {
        const { api } = setup()
        const first = api.loadImage('/0')
        for (let i = 1; i <= 7; i++) void api.loadImage(`/${i}`)
        expect(api.loadImage('/0')).toBe(first)
        void api.loadImage('/8')
        expect(api.loadImage('/0')).not.toBe(first)
    })

    it('swaps in the sharper copy once the overview is stretched past its pixels, and only once', async () => {
        const { api, stage } = await drawn()
        // 0.384 × 2000 = 768 of a 1000-pixel copy: nothing to gain yet.
        await api.maybeSwapToDetail()
        expect(shown(api)).toContain('Maps/m.webp')
        // 0.575 × 2000 = 1150, the edge, is still the overview.
        stage.scale({ x: 0.575, y: 0.575 })
        await api.maybeSwapToDetail()
        expect(shown(api)).toContain('Maps/m.webp')
        stage.scale({ x: 0.6, y: 0.6 })
        await api.maybeSwapToDetail()
        expect(shown(api)).toContain('Maps/m-big.webp')
        fetched.length = 0
        await api.maybeSwapToDetail()
        expect(fetched).toEqual([])
    })

    it('has no sharper copy to swap to when the overview is the whole picture', async () => {
        const { api, stage } = await drawn(map({ DetailPath: 'Maps/m.webp' }))
        stage.scale({ x: 5, y: 5 })
        fetched.length = 0
        await api.maybeSwapToDetail()
        expect(fetched).toEqual([])
    })
})

describe('useMapStage — moving the view', () => {
    it('zooms about the middle from the buttons, within 0.02× and 12×', async () => {
        const { api, stage } = await drawn()
        const mid = under(stage, 400, 300)
        api.zoomBy(2)
        expect(stage.scaleX()).toBeCloseTo(FIT * 2, 9)
        expect(under(stage, 400, 300).x).toBeCloseTo(mid.x, 6)
        expect(under(stage, 400, 300).y).toBeCloseTo(mid.y, 6)
        api.zoomBy(1000)
        expect(stage.scaleX()).toBe(12)
        api.zoomBy(1e-6)
        expect(stage.scaleX()).toBe(0.02)
    })

    it('zooms about the pointer on the wheel — out on a pull, in on a push', async () => {
        const { stage } = await drawn()
        konvaState.screenPointer = { x: 120, y: 80 }
        const aim = under(stage, 120, 80)
        const prevent = vi.fn()
        stage.fire('wheel', { deltaY: 1, preventDefault: prevent })
        expect(prevent).toHaveBeenCalled()
        expect(stage.scaleX()).toBeCloseTo(FIT * 0.9, 9)
        expect(under(stage, 120, 80).x).toBeCloseTo(aim.x, 6)
        stage.fire('wheel', { deltaY: -1 })
        expect(stage.scaleX()).toBeCloseTo(FIT * 0.9 * 1.1, 9)
        konvaState.screenPointer = null
        stage.fire('wheel', { deltaY: -1 })
        expect(stage.scaleX()).toBeCloseTo(FIT * 0.9 * 1.1, 9)
    })

    it('pans a fifth of the view per arrow', async () => {
        const { api, stage } = await drawn()
        const [x, y] = [stage.x(), stage.y()]
        api.panBy(1, -1)
        expect(stage.x()).toBeCloseTo(x + 160, 9)
        expect(stage.y()).toBeCloseTo(y - 120, 9)
    })

    it('centres on a place, no further out than close and no further in than the reader already is', async () => {
        const { api, stage } = await drawn()
        api.centreOn('b')
        // The place is in the middle, close up: 2 × 4096 / 2000 capped at 2.
        expect(stage.scaleX()).toBe(2)
        expect(under(stage, 400, 300).x).toBeCloseTo(200, 6)
        expect(under(stage, 400, 300).y).toBeCloseTo(200, 6)
        // Arrived, it sharpened.
        await settle()
        expect(shown(api)).toContain('Maps/m-big.webp')
        stage.scale({ x: 5, y: 5 })
        api.centreOn('a')
        expect(stage.scaleX()).toBe(5)
    })

    it('does not tween to where the stage already stands, or to a place that is not on this map', async () => {
        const { api, stage } = await drawn()
        api.centreOn('a')
        const to = vi.fn()
        stage.to = to
        api.centreOn('a')
        api.centreOn('nowhere')
        expect(to).not.toHaveBeenCalled()
        // The right zoom somewhere else is not "already there": the scale alone does not settle it.
        api.centreOn('b')
        expect(to).toHaveBeenCalledTimes(1)
    })

    it('reads the view back and puts a place in the middle at any scale', async () => {
        const { api, stage } = await drawn()
        expect(api.currentView()).toEqual({ scale: stage.scaleX(), x: stage.x(), y: stage.y(), rot: 0 })
        const v = api.placeView(loc('c', 0.25, 0.75), 3)
        expect(v).toEqual({ scale: 3, rot: 0, x: 400 - 500 * 3, y: 300 - 750 * 3 })
        expect(api.closeScale()).toBe(2)
        api.applyView({ scale: 7, x: 1, y: 2 })
        api.fitView()
        expect(stage.scaleX()).toBeCloseTo(FIT, 9)
    })

    it('holds everything drawn at a fixed size upright and at screen size, and the ground-names at the zoom', async () => {
        const { api, stage } = await drawn()
        const { Konva } = await import('@/test/utils/fakeKonva')
        const pin = new Konva.Group()
        const label = new Konva.Group({ name: MAP_LABEL })
        pin.add(label)
        api.ms.pinLayer!.add(pin as any)
        const nodes = [
            [api.ms.marks, 'pick-mark'], [api.ms.plots, 'plot-handle'],
            [api.ms.movers, 'cast-mark'], [api.ms.summary, 'cast-mark'],
        ].map(([g, name]) => {
            const n = new Konva.Rect({ name })
            ;(g as any).add(n)
            return n
        })
        const deaf = new Konva.Rect({ name: 'other' })
        api.ms.marks!.add(deaf as any)
        api.applyView({ scale: 4, x: 0, y: 0, rot: 30 })
        expect(stage.rotation()).toBe(30)
        expect(api.viewRot.value).toBe(30)
        expect(api.zoom.value).toBe(4)
        for (const n of [pin, ...nodes]) {
            expect((n as any).scale()).toEqual({ x: 0.25, y: 0.25 })
            expect((n as any).rotation()).toBe(-30)
        }
        expect((label as any).scale()).toEqual({ x: 4, y: 4 })
        expect((label as any).rotation()).toBe(30)
        expect((deaf as any).scale()).toEqual({ x: 1, y: 1 })
    })

    it('draws the stage when the view is placed, except inside a flight', async () => {
        const { api, stage } = await drawn()
        const draw = vi.fn()
        stage.batchDraw = draw
        api.applyView({ scale: 1, x: 0, y: 0 }, false)
        expect(draw).not.toHaveBeenCalled()
        api.applyView({ scale: 1, x: 0, y: 0 })
        expect(draw).toHaveBeenCalledTimes(1)
    })
})

describe('useMapStage — flying', () => {
    it('flies there frame by frame, lands once, and settles', async () => {
        const { api, stage } = await drawn()
        const land = vi.fn()
        const done = vi.fn()
        void api.fly({ scale: FIT * 4, x: 0, y: 0, rot: 0 }, land, 1).then(done)
        expect(api.ms.skipFlight).not.toBeNull()
        step(500)
        // Zoom moves geometrically: halfway from 1× to 4× is 2×.
        expect(stage.scaleX()).toBeCloseTo(FIT * 2, 9)
        expect(land).not.toHaveBeenCalled()
        step(1000)
        await settle()
        expect(stage.scaleX()).toBeCloseTo(FIT * 4, 9)
        expect([stage.x(), stage.y()]).toEqual([0, 0])
        expect(land).toHaveBeenCalledTimes(1)
        expect(done).toHaveBeenCalled()
        expect(api.ms.skipFlight).toBeNull()
        expect(konvaState.running).toHaveLength(0)
    })

    it('lands at once on the wheel, a click on the map, the buttons or the dial', async () => {
        const { api, stage, calls } = await drawn()
        const target = { scale: 1, x: 5, y: 6, rot: 0 }
        const landings = [
            () => stage.fire('wheel', { deltaY: 1 }),
            () => api.ms.imageNode!.fire('click'),
            () => api.zoomBy(2),
            () => api.panBy(1, 0),
            () => api.turnViewBy(TURN_STEP),
            () => api.straighten(),
            () => api.turnDial({} as PointerEvent),
            () => stage.fire('mousedown', { shiftKey: true }),
        ]
        for (const land of landings) {
            const landed = vi.fn()
            void api.fly(target, landed, 1)
            land()
            expect(landed).toHaveBeenCalledTimes(1)
            expect(api.currentView()).toEqual(target)
            expect(api.ms.skipFlight).toBeNull()
        }
        expect(calls.click).toEqual([])
        expect(api.ms.marks!.getChildren()).toHaveLength(0)
    })
})

describe('useMapStage — the shift-drag box', () => {
    async function box(from: { x: number; y: number }, to: { x: number; y: number }, evt: Record<string, unknown> = {}) {
        const s = await drawn()
        konvaState.pointer = from
        s.stage.fire('mousedown', { shiftKey: true, ...evt })
        const rect = s.api.ms.marks!.getChildren()[0] as any
        konvaState.pointer = to
        s.stage.fire('mousemove')
        return { ...s, rect }
    }

    it('draws a box from where the drag began and flies until it fills the screen', async () => {
        const { api, stage, rect } = await box({ x: 100, y: 100 }, { x: 300, y: 200 })
        expect(rect.className).toBe('Rect')
        expect([rect.x(), rect.y(), rect.width(), rect.height()]).toEqual([100, 100, 200, 100])
        expect(rect.listening()).toBe(false)
        expect(rect.strokeScaleEnabled()).toBe(false)
        // The pan the drag would have been is vetoed while the box is out.
        stage.fire('dragstart')
        expect(stage.dragStopped()).toBe(true)
        window.dispatchEvent(new MouseEvent('mouseup'))
        expect(rect.destroyed()).toBe(true)
        api.ms.skipFlight!()
        expect(stage.scaleX()).toBeCloseTo(fitRectScale({ x: 0, y: 0, w: 200, h: 100 }, 800, 600), 9)
        expect(under(stage, 400, 300).x).toBeCloseTo(200, 6)
        expect(under(stage, 400, 300).y).toBeCloseTo(150, 6)
    })

    it('draws the box square to the screen on a turned map, and flies to its middle', async () => {
        const s = await drawn()
        s.api.turnViewTo(90)
        konvaState.pointer = { x: 100, y: 100 }
        s.stage.fire('mousedown', { shiftKey: true })
        const rect = s.api.ms.marks!.getChildren()[0] as any
        expect(rect.rotation()).toBe(-90)
        // 200 across the map and 100 down it is, held at 90°, 100 wide and 200 tall on screen — in the
        // box's own frame that is -100 across, since the drag went left as the screen sees it.
        konvaState.pointer = { x: 300, y: 200 }
        s.stage.fire('mousemove')
        expect(rect.width()).toBeCloseTo(-100, 9)
        expect(rect.height()).toBeCloseTo(200, 9)
        window.dispatchEvent(new MouseEvent('mouseup'))
        s.api.ms.skipFlight!()
        expect(under(s.stage, 400, 300).x).toBeCloseTo(200, 6)
        expect(under(s.stage, 400, 300).y).toBeCloseTo(150, 6)
    })

    it('takes a twitch for nothing', async () => {
        const { api, rect } = await box({ x: 100, y: 100 }, { x: 110, y: 130 })
        window.dispatchEvent(new MouseEvent('mouseup'))
        expect(rect.destroyed()).toBe(true)
        // 10 map pixels at 0.384× is under 8 on screen.
        expect(api.ms.skipFlight).toBeNull()
    })

    it('is not drawn without shift, on another button, while something else is running, or with no picture', async () => {
        const plain = await drawn()
        plain.stage.fire('mousedown')
        plain.stage.fire('mousedown', { shiftKey: true, button: 2 })
        plain.calls.busy = true
        plain.stage.fire('mousedown', { shiftKey: true })
        expect(plain.api.ms.marks!.getChildren()).toHaveLength(0)
        plain.calls.busy = false
        plain.current.value = map({ OverviewPath: null })
        plain.stage.fire('mousedown', { shiftKey: true })
        expect(plain.api.ms.marks!.getChildren()).toHaveLength(0)
        // And a move with no box out draws none.
        plain.stage.fire('mousemove')
        expect(plain.api.ms.marks!.getChildren()).toHaveLength(0)
    })

    it('leaves dragging the map to the page: only the map itself, not a pin on it', async () => {
        const { stage, calls } = await drawn()
        stage.fire('dragstart')
        stage.fire('dragend')
        const pin = { fire: stage.fire }
        for (const fn of stage.handlers.dragstart) fn({ target: pin, evt: {} })
        for (const fn of stage.handlers.dragend) fn({ target: pin, evt: {} })
        expect(calls.panning).toEqual([true, false])
        expect(stage.dragStopped()).toBeUndefined()
    })
})

describe('useMapStage — what the page hears', () => {
    it('passes on a click on the picture, a move and a right-click on the backdrop', async () => {
        const { api, stage, calls } = await drawn()
        api.ms.imageNode!.fire('click', { shiftKey: true })
        api.ms.imageNode!.fire('click')
        expect(calls.click).toEqual([true, false])
        konvaState.pointer = { x: 9, y: 8 }
        stage.fire('mousemove', { shiftKey: true })
        expect(calls.hover).toEqual([{ at: { x: 9, y: 8 }, shift: true }])
        const prevent = vi.fn()
        const e = stage.fire('contextmenu', { preventDefault: prevent })
        expect(prevent).toHaveBeenCalled()
        expect(calls.menu).toEqual([e.evt])
    })
})

describe('useMapStage — turning the map', () => {
    it('turns in steps about the middle, wrapping round', async () => {
        const { api, stage } = await drawn()
        const mid = under(stage, 400, 300)
        api.turnViewBy(TURN_STEP)
        expect(api.viewRot.value).toBe(15)
        expect(under(stage, 400, 300).x).toBeCloseTo(mid.x, 6)
        expect(under(stage, 400, 300).y).toBeCloseTo(mid.y, 6)
        api.turnViewBy(-30)
        expect(api.viewRot.value).toBe(345)
        api.turnViewTo(720 + 10)
        expect(api.viewRot.value).toBe(10)
        expect(stage.scaleX()).toBeCloseTo(FIT, 9)
    })

    it('reads the dial in whole degrees, with 359.6 as 0', async () => {
        const { api } = await drawn()
        api.turnViewTo(359.6)
        expect(api.degrees.value).toBe(0)
        api.turnViewTo(44.4)
        expect(api.degrees.value).toBe(44)
    })

    it('flies back to north-up', async () => {
        const { api, stage } = await drawn()
        api.turnViewTo(137)
        const mid = under(stage, 400, 300)
        api.straighten()
        expect(api.viewRot.value).toBe(137)
        step(150)
        expect(api.viewRot.value).toBeCloseTo(68.5, 6)
        step(300)
        expect(api.viewRot.value).toBe(0)
        expect(under(stage, 400, 300).x).toBeCloseTo(mid.x, 6)
    })

    it('fits the turned map rather than the straight one', async () => {
        const { api } = await drawn()
        api.turnViewTo(90)
        // Held sideways the map is 1000 wide and 2000 tall.
        expect(api.fitScaleFor(2000, 1000)).toBeCloseTo(Math.min(800 / 1000, 600 / 2000) * 0.96, 9)
    })

    it('follows the dial wherever it is pointed, snapping near north, until it is let go', async () => {
        const { api } = await drawn()
        api.dial.value = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) } as unknown as HTMLElement
        // Right of the middle is 90°.
        api.turnDial({ clientX: 100, clientY: 50 } as PointerEvent)
        expect(api.viewRot.value).toBeCloseTo(90, 6)
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 50, clientY: 100 }))
        expect(api.viewRot.value).toBeCloseTo(180, 6)
        // 4° east of north is north; 6° is not.
        const near = (deg: number) => ({ clientX: 50 + 50 * Math.sin((deg * Math.PI) / 180), clientY: 50 - 50 * Math.cos((deg * Math.PI) / 180) })
        window.dispatchEvent(new MouseEvent('pointermove', near(4)))
        expect(api.viewRot.value).toBe(0)
        window.dispatchEvent(new MouseEvent('pointermove', near(-4)))
        expect(api.viewRot.value).toBe(0)
        window.dispatchEvent(new MouseEvent('pointermove', near(6)))
        expect(api.viewRot.value).toBeCloseTo(6, 6)
        window.dispatchEvent(new MouseEvent('pointermove', near(354)))
        expect(api.viewRot.value).toBeCloseTo(354, 6)
        window.dispatchEvent(new MouseEvent('pointerup'))
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 100, clientY: 50 }))
        expect(api.viewRot.value).toBeCloseTo(354, 6)
    })

    it('does nothing on a dial that is not there', async () => {
        const { api } = await drawn()
        api.turnDial({ clientX: 100, clientY: 50 } as PointerEvent)
        expect(api.viewRot.value).toBe(0)
    })

    it('measures a pointer clockwise from up', () => {
        const box = { left: 10, top: 10, width: 20, height: 20 } as DOMRect
        const at = (clientX: number, clientY: number) => aimedAt(box, { clientX, clientY } as PointerEvent)
        expect(at(20, 0)).toBeCloseTo(0, 9)
        expect(at(30, 20)).toBeCloseTo(90, 9)
        expect(at(20, 30)).toBeCloseTo(180, 9)
        expect(at(10, 20)).toBeCloseTo(270, 9)
    })
})

describe('useMapStage — the lettered grid', () => {
    /** A canvas that only counts. */
    function ctx() {
        const c: Record<string, any> = { labels: [] as string[], rotations: [] as number[], moves: 0 }
        c.beginPath = c.stroke = c.lineTo = c.save = c.restore = c.translate = () => {}
        c.moveTo = () => { c.moves++ }
        c.rotate = (r: number) => c.rotations.push(r)
        c.fillText = (t: string) => c.labels.push(t)
        return c
    }
    const paint = (api: ReturnType<typeof useMapStage>) => {
        const shape = api.ms.gridBox!.getChildren()[0] as any
        const c = ctx()
        shape.attrs.sceneFunc(c)
        return c
    }

    it('rules nothing until it is asked for, then one shape of lines with every square in view named', async () => {
        const { api } = await drawn()
        expect(api.ms.gridBox!.getChildren()).toHaveLength(0)
        api.showGrid.value = true
        await nextTick()
        const shape = api.ms.gridBox!.getChildren()[0] as any
        expect(shape.className).toBe('Shape')
        expect(shape.listening()).toBe(false)
        const c = paint(api)
        // Twelve columns of 166⅔ make six rows: thirteen lines down and seven across.
        expect(c.moves).toBe(20)
        expect(c.labels).toHaveLength(72)
        expect(c.labels).toContain('A1')
        expect(c.labels).toContain('L6')
        expect(c.lineWidth).toBeCloseTo(1 / FIT, 9)
        expect([c.textAlign, c.textBaseline]).toEqual(['left', 'top'])
        expect(c.rotations).toEqual([])
        api.showGrid.value = false
        await nextTick()
        expect(api.ms.gridBox!.getChildren()).toHaveLength(0)
    })

    it('names only the squares on screen, and none too small to hold a name', async () => {
        const { api, current } = await drawn()
        api.showGrid.value = true
        await nextTick()
        api.zoomBy(4)
        const close = paint(api)
        expect(close.labels.length).toBeGreaterThan(0)
        expect(close.labels.length).toBeLessThan(72)
        expect(close.labels).not.toContain('A1')
        // 200 columns of 10 map pixels are under 34 on screen at the fit.
        current.value = map({ GridCols: 200 })
        await nextTick()
        api.fitView()
        expect(paint(api).labels).toEqual([])
    })

    it('turns the names upright on a turned map, laid out towards their squares', async () => {
        const { api } = await drawn()
        api.showGrid.value = true
        await nextTick()
        api.turnViewTo(180)
        const c = paint(api)
        expect([c.textAlign, c.textBaseline]).toEqual(['right', 'bottom'])
        expect(c.rotations.length).toBe(c.labels.length)
        expect(c.rotations[0]).toBeCloseTo(-Math.PI, 9)
    })

    it('cites a place by its square only while the grid is up', async () => {
        const { api } = await drawn()
        expect(api.squareFor(loc('c', 0.55, 0.55))).toBe('')
        api.showGrid.value = true
        expect(api.squareFor(loc('c', 0.55, 0.55))).toBe('G4')
        expect(api.squareFor(loc('c', 0, 0))).toBe('A1')
    })

    it('has no squares on a map with no picture, even with the grid left on', async () => {
        const { api, current } = await drawn()
        api.showGrid.value = true
        await nextTick()
        current.value = map({ OverviewPath: null })
        await api.drawCurrent()
        await nextTick()
        expect(api.grid.value).toBeNull()
        expect(api.ms.gridBox!.getChildren()).toHaveLength(0)
        expect(api.squareFor(loc('c', 0.55, 0.55))).toBe('')
    })

    it('draws nothing on a stage that has gone', async () => {
        const { api } = await drawn()
        api.showGrid.value = true
        await nextTick()
        const shape = api.ms.gridBox!.getChildren()[0] as any
        api.ms.stage = null
        const c = ctx()
        shape.attrs.sceneFunc(c)
        expect(c.moves).toBe(0)
    })
})
