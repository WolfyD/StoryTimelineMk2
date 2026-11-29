/**
 * The cast drawn on the map: a head per person followed, where the date puts them, the roads behind them
 * in each movement style, the rings where they stayed, the amber ring round a gathering, the picked-out
 * person's whole way, and the picture that stands in for the trails during a drag. The real `useMapCast`
 * says who is drawn and how brightly; Konva is the shared fake, so what was drawn is read off the nodes.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'
import { flushPromises } from '@vue/test-utils'

vi.mock('konva', async () => ({ default: (await import('@/test/utils/fakeKonva')).Konva }))
vi.mock('@/utils/mapTree', async orig => {
    const real = await orig<typeof import('@/utils/mapTree')>()
    return { ...real, pinStandingFor: vi.fn(real.pinStandingFor) }
})

import Konva from 'konva'
import { resetKonva } from '@/test/utils/fakeKonva'
import { useMapCast, type CastWeb } from '@/composables/useMapCast'
import { useCastDrawing } from '@/composables/useCastDrawing'
import { dwellRadius, fanRadius, strandWeight, DWELL_MAX, FAN_GAP, FAN_RADIUS } from '@/utils/mapPaths'
import { blankCharacter } from '@/utils/characterItems'
import { pinStandingFor } from '@/utils/mapTree'
import type { LocationItem, MapEvent, MapEventCast, MapItem } from '@/types/models'

const place = (Id: string, Name: string, X: number): LocationItem =>
    ({ Id, MapId: 'world', ChildMapId: null, Name, Description: null, X, Y: 0.5, Color: null, FootprintW: null, MarkerStyle: null }) as LocationItem

/** Drawn 1000 × 800: the inn is at x 100, the well at 500, the fort at 900, all at y 400. */
const world = (): MapItem => ({
    Id: 'world', TimelineId: 1, Name: 'The world', Description: null,
    PictureId: null, PicturePath: null, PictureWidth: 1000, PictureHeight: 800,
    NorthOffset: 0, CompassX: 1, CompassY: 0, CompassSize: 38,
    ScaleLength: 10, ScaleUnit: 'miles', ScaleFraction: 0.2,
    GridCols: 0, MarkerStyle: null,
    OverviewPath: null, DetailPath: null, ViewError: null,
    Locations: [place('inn', 'The Inn', 0.1), place('fort', 'Fort', 0.9), place('well', 'Well', 0.5)],
})

const ANA: MapEventCast = { CharacterId: 'ana', Name: 'Ana', Color: '#ff0000' }
const BO: MapEventCast = { CharacterId: 'bo', Name: 'Bo', Color: null }
const CY: MapEventCast = { CharacterId: 'cy', Name: 'Cy', Color: '#00ff00' }

function ev(ItemId: string, Title: string, LocationId: string, from: number, to: number, Cast: MapEventCast[]): MapEvent {
    return {
        ItemId, Title, TypeId: 1, Color: null, Year: Math.floor(from), EndYear: to > from ? Math.floor(to) : 0,
        AbsoluteStart: from, AbsoluteEnd: to > from ? to : 0, LocationId, MapId: 'world', Cast,
    }
}

/** Ana: the inn 10–12, the fort 20–21 and at 25. Bo: the inn with her, then the well at 30. Cy: the fort twice. */
const EVENTS = [
    ev('e1', 'Feast', 'inn', 10, 12, [ANA, BO]),
    ev('e2', 'Siege', 'fort', 20, 21, [ANA, CY]),
    ev('e4', 'Truce', 'fort', 25, 25, [ANA, CY]),
    ev('e3', 'Wedding', 'well', 30, 30, [BO]),
]
/** Ana and Bo walk from the inn to the well together, and are there at 15. */
const CAMP = ev('e5', 'Camp', 'well', 15, 15, [ANA, BO])
/** All three at the inn at 40. */
const COUNCIL = ev('e6', 'Council', 'inn', 40, 40, [ANA, BO, CY])

const person = (Id: string, FirstName: string, Faction = '') =>
    ({ ...blankCharacter(1), Id, FirstName, LastName: '', Name: FirstName, Faction })
/** Ana and Cy ride for the Reds; Bo for nobody. */
const WEB: CastWeb = {
    Characters: [person('ana', 'Ana', 'Reds'), person('bo', 'Bo'), person('cy', 'Cy', 'Reds')],
    Relations: [],
    Types: [],
}

let scope: EffectScope
let t: ReturnType<typeof setup>

function setup(over: { focus?: string | null; events?: MapEvent[] } = {}) {
    const ms = {
        stage: new Konva.Stage({ width: 800, height: 600 }), layer: new Konva.Layer({}),
        movers: new Konva.Group({}), summary: new Konva.Group({}), baseW: 1000, baseH: 800,
    } as any
    ms.layer.batchDraw = vi.fn()
    const events = ref(over.events ?? EVENTS)
    const focusId = ref<string | null>(over.focus ?? null)
    const maps = ref([world()])
    const web = ref<CastWeb | null>(null)
    const now = ref(16)
    const rangeOn = ref(false)
    const zoom = ref(1)
    const currentId = ref('world')
    const timeOn = ref(true)
    const span = ref<{ min: number; max: number } | null>({ min: 10, max: 30 })
    const oneDay = ref(0.01)
    const scalePins = vi.fn()
    const mapPointAt = vi.fn((p: { x: number; y: number }) => p)
    const openWhoMenu = vi.fn()
    scope = effectScope()
    const { people, d } = scope.run(() => {
        const people = useMapCast({
            timelineId: 7, events, focusId, maps, web, now, rangeOn, window0: ref(0), failed: vi.fn(),
            ensureWeb: async () => { web.value = WEB },
            dateOf: at => `Y${at}`,
            howLong: years => `${years}y`,
        })
        const d = useCastDrawing({
            ms, zoom, scalePins, mapPointAt, maps, currentId, timeOn, rangeOn, now, span, oneDay, focusId,
            people, openWhoMenu,
        })
        return { people, d }
    })!
    d.drawCast()
    return { ms, d, people, events, focusId, maps, now, rangeOn, zoom, currentId, timeOn, span, oneDay, scalePins, mapPointAt, openWhoMenu }
}

const heads = () => t.ms.movers.children.filter((c: any) => c.attrs.name === 'cast-mark')
const headOf = (name: string) => heads().find((h: any) => h.children[2].attrs.text === name)
const names = () => heads().map((h: any) => h.children[2].attrs.text)
const shown = () => heads().filter((h: any) => h.visible()).map((h: any) => h.children[2].attrs.text)
const ground = () => t.ms.movers.children[0]
const swells = () => t.ms.movers.children[1]
/** The road pool, then one ring pool per person in flow. */
const pools = () => ground().children.filter((c: any) => c.className === 'Group')
const roads = () => pools()[0].children.filter((l: any) => l.visible())
const roadIn = (colour: string) => roads().filter((l: any) => l.stroke() === colour)
/** The picked-out person's way: walked, then still to walk. */
const route = () => ground().children.filter((c: any) => c.className === 'Line')
const ringsOf = (nth: number) => pools()[1 + nth].children.filter((r: any) => r.visible())
const marks = () => swells().children.filter((m: any) => m.visible())
const xy = (n: any) => ({ x: n.x(), y: n.y() })
const ends = (l: any) => { const p = l.points(); return [p[0], p[1], p.at(-2), p.at(-1)] }

/** Sets a movement style and how far back its trail reaches, and lets the rebuild happen. */
async function style(movement: 'glide' | 'trail' | 'flow' | 'comet', percent = 50) {
    t.d.movement.value = movement
    t.d.trailPercent.value = percent
    await nextTick()
}

/** Moves the clock, as the page does: a repaint, not a rebuild. */
function at(when: number) {
    t.now.value = when
    t.d.paintCast()
}

beforeEach(() => {
    resetKonva()
    t = setup()
})
afterEach(() => scope.stop())

describe('the heads', () => {
    it('is one per person followed, named, each a dot in their colour over a glow of it', () => {
        expect(names()).toEqual(['Ana', 'Bo', 'Cy'])
        const [halo, dot, name] = headOf('Ana').children
        expect(dot.className).toBe('Circle')
        expect(dot.radius()).toBe(6)
        expect(dot.fill()).toBe('#ff0000')
        expect(halo.radius()).toBe(13)
        expect(halo.fillRadialGradientStartRadius()).toBe(6)
        expect(halo.fillRadialGradientColorStops()).toEqual([0, 'rgba(255, 0, 0, 0.7)', 1, 'rgba(255, 0, 0, 0)'])
        expect(name.x()).toBe(9)
        expect(name.listening()).toBe(false)
    })

    it('gives someone with no colour of their own the sky blue, glow and all', () => {
        const [halo, dot] = headOf('Bo').children
        expect(dot.fill()).toBe('#38bdf8')
        expect(halo.fillRadialGradientColorStops()[1]).toBe('rgba(56, 189, 248, 0.7)')
    })

    it('glows sky blue round a colour that cannot be read, rather than failing', () => {
        scope.stop()
        t = setup({ events: [ev('e1', 'Feast', 'inn', 10, 12, [{ ...ANA, Color: 'tomato' }])] })
        const [halo, dot] = headOf('Ana').children
        expect(dot.fill()).toBe('tomato')
        expect(halo.fillRadialGradientColorStops()[1]).toBe('rgba(56, 189, 248, 0.7)')
    })

    it('draws the one the map was opened from as a bigger white-edged star, on top of everyone', () => {
        scope.stop()
        t = setup({ focus: 'ana' })
        const [halo, dot, name] = headOf('Ana').children
        expect(dot.className).toBe('Star')
        expect(dot.numPoints()).toBe(5)
        expect(dot.outerRadius()).toBe(10)
        expect(dot.stroke()).toBe('#f8fafc')
        expect(halo.radius()).toBe(17)
        expect(halo.fillRadialGradientStartRadius()).toBe(4.5)
        expect(name.x()).toBe(13)
        expect(headOf('Bo').children[1].className).toBe('Circle')
        expect(heads().at(-1)).toBe(headOf('Ana'))
    })

    it('puts the one picked out over even the star', () => {
        scope.stop()
        t = setup({ focus: 'ana' })
        t.people.spotlight.value = 'bo'
        t.d.drawCast()
        expect(heads().slice(-2)).toEqual([headOf('Ana'), headOf('Bo')])
    })

    it('holds every new head at screen size, and then paints them where they are', () => {
        expect(t.scalePins).toHaveBeenCalled()
        expect(shown()).toEqual(['Ana', 'Bo'])
    })

    it('draws nobody with the clock off, and says so on screen', () => {
        t.ms.layer.batchDraw.mockClear()
        t.timeOn.value = false
        t.d.drawCast()
        expect(t.ms.movers.children).toHaveLength(0)
        expect(t.ms.layer.batchDraw).toHaveBeenCalled()
        t.ms.layer.batchDraw.mockClear()
        t.d.paintCast()
        expect(t.ms.layer.batchDraw).not.toHaveBeenCalled()
    })

    it('does nothing at all before the stage is built', () => {
        t.ms.movers = null
        t.ms.layer.batchDraw.mockClear()
        expect(() => { t.d.drawCast(); t.d.paintCast() }).not.toThrow()
        expect(t.ms.layer.batchDraw).not.toHaveBeenCalled()
    })
})

describe('clicks and the pointer', () => {
    it('picks someone out with a left-click and lets them go with a second, without the map seeing either', () => {
        const e = headOf('Ana').fire('click')
        expect(t.people.spotlight.value).toBe('ana')
        expect(e.cancelBubble).toBe(true)
        headOf('Ana').fire('click')
        expect(t.people.spotlight.value).toBeNull()
    })

    it('ignores any other button', () => {
        const e = headOf('Ana').fire('click', { button: 2 })
        expect(t.people.spotlight.value).toBeNull()
        expect(e.cancelBubble).toBe(false)
    })

    it('opens their own menu on a right-click, instead of the map\'s or the browser\'s', () => {
        const preventDefault = vi.fn()
        const e = headOf('Bo').fire('contextmenu', { preventDefault })
        expect(t.openWhoMenu).toHaveBeenCalledWith(e.evt, 'bo')
        expect(preventDefault).toHaveBeenCalled()
        expect(e.cancelBubble).toBe(true)
    })

    it('shows the hand over a dot and swells its glow and dot, not its name, until the pointer leaves', async () => {
        const ana = headOf('Ana')
        ana.fire('mouseenter')
        expect(t.ms.stage.container().style.cursor).toBe('pointer')
        expect(t.people.hovered.value).toBe('ana')
        t.ms.layer.batchDraw.mockClear()
        await nextTick()
        expect(ana.children.map((n: any) => n.scaleX())).toEqual([1.35, 1.35, 1])
        expect(heads().at(-1)).toBe(ana)
        expect(t.ms.layer.batchDraw).toHaveBeenCalled()

        ana.fire('mouseleave')
        expect(t.ms.stage.container().style.cursor).toBe('')
        expect(t.people.hovered.value).toBeNull()
        await nextTick()
        expect(ana.children.map((n: any) => n.scaleX())).toEqual([1, 1, 1])
    })

    it('moves the swell from one dot to the next, as the cast window points at another name', async () => {
        t.people.hovered.value = 'ana'
        await nextTick()
        t.people.hovered.value = 'bo'
        await nextTick()
        expect(headOf('Ana').children[1].scaleX()).toBe(1)
        expect(headOf('Bo').children[1].scaleX()).toBe(1.35)
    })

    it('rebuilds someone still pointed at already swollen', async () => {
        t.people.hovered.value = 'bo'
        await nextTick()
        t.d.drawCast()
        expect(headOf('Bo').children[1].scaleX()).toBe(1.35)
        expect(headOf('Ana').children[1].scaleX()).toBe(1)
    })

    it('takes the hand away when the dot under it is rebuilt, and leaves any other cursor alone', () => {
        t.ms.stage.container().style.cursor = 'pointer'
        t.d.drawCast()
        expect(t.ms.stage.container().style.cursor).toBe('')
        t.ms.stage.container().style.cursor = 'grab'
        t.d.drawCast()
        expect(t.ms.stage.container().style.cursor).toBe('grab')
    })
})

describe('where they stand', () => {
    it('puts someone between two places partway along the road, by how far between the dates it is', () => {
        expect(xy(headOf('Ana'))).toEqual({ x: 500, y: 400 })
        expect(headOf('Bo').x()).toBeCloseTo(100 + 400 * (4 / 18))
        expect(headOf('Ana').offset()).toEqual({ x: 0, y: 0 })
    })

    it('hides someone before their first event and after their last', () => {
        expect(headOf('Cy').visible()).toBe(false)
        at(100)
        expect(shown()).toEqual([])
        at(25)
        expect(shown()).toEqual(['Ana', 'Bo', 'Cy'])
    })

    it('fans a crowd on one place apart, in screen pixels, rather than stacking them', () => {
        at(11)
        expect(xy(headOf('Ana'))).toEqual({ x: 100, y: 400 })
        expect(xy(headOf('Bo'))).toEqual({ x: 100, y: 400 })
        const r = fanRadius(2, FAN_GAP, FAN_RADIUS)
        expect(headOf('Ana').offset().x).toBeCloseTo(-r)
        expect(headOf('Bo').offset().x).toBeCloseTo(r)
        at(16)
        expect(headOf('Ana').offset()).toEqual({ x: 0, y: 0 })
    })

    it('does not fan two walking the same road side by side: they are one party, not a crowd', () => {
        scope.stop()
        t = setup({ events: [...EVENTS, CAMP] })
        at(13)
        expect(headOf('Ana').x()).toBeCloseTo(100 + 400 / 3)
        expect(xy(headOf('Bo'))).toEqual(xy(headOf('Ana')))
        expect(headOf('Ana').offset()).toEqual({ x: 0, y: 0 })
        expect(headOf('Bo').offset()).toEqual({ x: 0, y: 0 })
    })

    it('dims everyone but the one picked out', () => {
        t.people.spotlight.value = 'ana'
        t.d.paintCast()
        expect(headOf('Ana').opacity()).toBe(1)
        expect(headOf('Bo').opacity()).toBe(0.25)
    })

    it('hides whoever is somewhere this map has nothing to stand for', () => {
        t.currentId.value = 'elsewhere'
        t.d.paintCast()
        expect(shown()).toEqual([])
    })

    it('remembers which pin stands for a place, but reads a dragged pin where it is now', () => {
        const ask = t.d.standingPin.value
        const inn = ask('inn')
        vi.mocked(pinStandingFor).mockClear()
        expect(ask('inn')).toBe(inn)
        expect(pinStandingFor).not.toHaveBeenCalled()
        t.maps.value[0]!.Locations[0]!.X = 0.2
        expect(t.d.standingPin.value).toBe(ask)
        at(11)
        expect(headOf('Ana').x()).toBe(200)
    })

    it('forgets what it remembered when a door changes or another map is on screen', () => {
        const ask = t.d.standingPin.value
        t.maps.value[0]!.Locations[1]!.ChildMapId = 'keep'
        expect(t.d.standingPin.value).not.toBe(ask)
        t.currentId.value = 'elsewhere'
        expect(t.d.standingPin.value('inn')).toBeNull()
    })
})

describe('the roads behind them', () => {
    it('in glide draws no road at all, only the two lines kept for someone picked out', () => {
        expect(pools()).toHaveLength(0)
        expect(route().map((l: any) => l.visible())).toEqual([false, false])
    })

    it('in trail is the old even dashed line, from where they were to where they are', async () => {
        await style('trail')
        const [ana] = roadIn('#ff0000')
        expect(roads()).toHaveLength(2)
        expect(ana.dash()).toEqual([8, 6])
        expect(ana.strokeWidth()).toBe(2)
        expect(ana.opacity()).toBe(0.75)
        expect(ends(ana)).toEqual([100, 400, 500, 400])
        expect(ana.points().filter((_: number, i: number) => i % 2).every((y: number) => y === 400)).toBe(true)
        expect(roadIn('#38bdf8')).toHaveLength(1)
        expect(pools()).toHaveLength(1)
    })

    it('dims the roads of everyone but the one picked out', async () => {
        await style('trail')
        t.people.spotlight.value = 'ana'
        t.d.paintCast()
        expect(roadIn('#ff0000')[0].opacity()).toBe(0.75)
        expect(roadIn('#38bdf8')[0].opacity()).toBe(0.75 * 0.25)
    })

    it('fuses two people walking together into one cable, re-spaced when the zoom changes', async () => {
        scope.stop()
        t = setup({ events: [...EVENTS, CAMP] })
        await style('trail')
        const red = roadIn('#ff0000')
        const blue = roadIn('#38bdf8')
        // Ana: inn → well with Bo, then on alone towards the fort. Bo waits at the well, which is no leg.
        expect(red).toHaveLength(2)
        expect(blue).toHaveLength(1)
        const redTogether = red.find((l: any) => l.points()[0] === 100)
        const gap = () => Math.abs(redTogether.points()[1] - blue[0].points()[1])
        expect(gap()).toBeCloseTo(3)
        expect(blue[0].opacity()).toBeCloseTo(0.9 * 0.75)

        t.ms.stage.scaleX(2)
        t.zoom.value = 2
        await nextTick()
        expect(gap()).toBeCloseTo(1.5)
    })

    it('leaves a lone road alone when the zoom changes', async () => {
        await style('trail')
        t.ms.layer.batchDraw.mockClear()
        t.zoom.value = 2
        await nextTick()
        expect(t.ms.layer.batchDraw).not.toHaveBeenCalled()
    })

    it('in flow is a solid bowed ribbon, with a ring where they stayed sized by how long', async () => {
        await style('flow')
        const [ana] = roadIn('#ff0000')
        expect(ana.dash()).toEqual([])
        expect(ana.strokeWidth()).toBe(5)
        expect(ends(ana)).toEqual([100, 400, 500, 400])
        expect(ana.points().some((v: number, i: number) => i % 2 === 1 && Math.abs(v - 400) > 1)).toBe(true)

        const [ring] = ringsOf(0)
        expect(ringsOf(0)).toHaveLength(1)
        expect(xy(ring)).toEqual({ x: 100, y: 400 })
        expect(ring.attrs.name).toBe('cast-mark')
        expect(ring.children[0].radius()).toBeCloseTo(dwellRadius(2, 10, DWELL_MAX))
        expect(ring.children[0].stroke()).toBe('#ff0000')
        expect(ring.opacity()).toBeCloseTo(0.6 * 0.75)
        expect(ringsOf(1)[0].children[0].stroke()).toBe('#38bdf8')
    })

    it('rings only a stay, not a passing visit, and puts spare rings away', async () => {
        await style('flow')
        at(21)
        expect(ringsOf(0).map(xy)).toEqual([{ x: 100, y: 400 }, { x: 900, y: 400 }])
        at(26)
        // The inn is past the trail's reach, and the truce at 25 held them no time at all.
        expect(ringsOf(0).map(xy)).toEqual([{ x: 900, y: 400 }])
        expect(pools()[1].children).toHaveLength(2)
    })

    it('holds a ring made while the clock runs at screen size too', async () => {
        await style('flow')
        t.scalePins.mockClear()
        at(21)
        expect(t.scalePins).toHaveBeenCalledTimes(1)
        at(21)
        expect(t.scalePins).toHaveBeenCalledTimes(1)
    })

    it('in comet is a thicker tail that fades and thins by the cube of its age, with no rings', async () => {
        scope.stop()
        t = setup({ events: [...EVENTS, CAMP] })
        await style('comet')
        expect(pools()).toHaveLength(1)
        const fresh = roadIn('#ff0000').find((l: any) => l.points()[0] === 500)
        expect(fresh.strokeWidth()).toBe(7)
        const [old] = roadIn('#38bdf8')
        const cubed = 0.9 ** 3
        expect(old.opacity()).toBeCloseTo(cubed * 0.75)
        expect(old.strokeWidth()).toBeCloseTo(7 * (1 - 0.9 * (1 - cubed)) * strandWeight(1))
    })

    it('stands every trail and ring down for a date range, which draws its own summary', async () => {
        await style('flow')
        t.rangeOn.value = true
        t.d.paintCast()
        expect(roads()).toHaveLength(0)
        expect(ringsOf(0)).toHaveLength(0)
        expect(shown()).toEqual(['Ana', 'Bo'])
    })

    it('reaches back a share of the story, set live from the cast window', async () => {
        await style('trail', 50)
        expect(roads()).toHaveLength(2)
        // 10% of twenty years is two: the inn, left four years ago, is out of reach.
        t.d.trailPercent.value = 10
        await nextTick()
        expect(roads()).toHaveLength(0)
    })

    it('draws no trail at a share of nothing, or with nothing placed', async () => {
        // A day as long as the trail would be: the floor must not bring back a trail switched off.
        t.oneDay.value = 10
        await style('trail', 0)
        expect(roads()).toHaveLength(0)
        t.d.trailPercent.value = 50
        await nextTick()
        expect(roads()).toHaveLength(2)
        t.span.value = null
        await nextTick()
        expect(roads()).toHaveLength(0)
    })

    it('reaches back at least a day, so a story told inside one still has a trail', async () => {
        t.span.value = { min: 10, max: 10.001 }
        await style('trail', 50)
        expect(roads()).toHaveLength(0)
        t.oneDay.value = 10
        await nextTick()
        expect(roads()).toHaveLength(2)
    })
})

describe('the one picked out', () => {
    it('shows their whole way, walked solid and still to walk dashed, from where they are now', () => {
        t.people.spotlight.value = 'ana'
        t.d.paintCast()
        const [walked, ahead] = route()
        expect(walked.visible()).toBe(true)
        expect(ahead.visible()).toBe(true)
        expect(walked.stroke()).toBe('#ff0000')
        expect(walked.points()).toEqual([100, 400, 500, 400])
        expect(ahead.points()).toEqual([500, 400, 900, 400, 900, 400])
        expect(ahead.dash()).toEqual([2, 7])
    })

    it('shows the way of someone not on the map yet as all still to come', () => {
        t.people.spotlight.value = 'cy'
        t.d.paintCast()
        const [walked, ahead] = route()
        expect(walked.points()).toEqual([])
        expect(ahead.points()).toEqual([900, 400, 900, 400])
    })

    it('puts the way away again when they are let go', () => {
        t.people.spotlight.value = 'ana'
        t.d.paintCast()
        t.people.spotlight.value = null
        t.d.paintCast()
        expect(route().map((l: any) => l.visible())).toEqual([false, false])
    })

    it('lets go of someone no longer followed', async () => {
        t.people.spotlight.value = 'bo'
        t.people.toggleFollow('bo')
        await nextTick()
        expect(names()).toEqual(['Ana', 'Cy'])
        expect(t.people.spotlight.value).toBeNull()
    })
})

describe('gatherings', () => {
    beforeEach(() => {
        scope.stop()
        t = setup({ events: [...EVENTS, COUNCIL] })
    })

    it('rings three or more on one place in amber, with the count on the ring', () => {
        at(40)
        const [mark] = marks()
        expect(marks()).toHaveLength(1)
        const r = fanRadius(3, FAN_GAP, FAN_RADIUS) + 11
        expect(xy(mark)).toEqual({ x: 100, y: 400 })
        expect(mark.attrs.name).toBe('cast-mark')
        expect(mark.children[0].radius()).toBe(r)
        expect(mark.children[0].stroke()).toBe('#fbbf24')
        expect(mark.children[1].text()).toBe('3')
        expect(xy(mark.children[1])).toEqual({ x: r * 0.7 + 1, y: -r * 0.7 - 11 })
    })

    it('does not ring two, and puts the ring away when the crowd breaks up', () => {
        at(11)
        expect(marks()).toHaveLength(0)
        at(40)
        at(16)
        expect(marks()).toHaveLength(0)
        expect(swells().children).toHaveLength(1)
    })

    it('leaves the meetings of a date range to its summary', () => {
        t.rangeOn.value = true
        at(40)
        expect(marks()).toHaveLength(0)
    })

    it('holds a ring made while the clock runs at screen size', () => {
        t.scalePins.mockClear()
        at(40)
        expect(t.scalePins).toHaveBeenCalledTimes(1)
        at(40)
        expect(t.scalePins).toHaveBeenCalledTimes(1)
    })
})

describe('a drag', () => {
    it('swaps the trails for one picture of them lying where they lay, and back when it ends', async () => {
        await style('trail')
        t.ms.stage.scaleX(2)
        t.ms.stage.rotation(30)
        t.d.freezeTrails()
        const still = t.ms.movers.children.find((c: any) => c.className === 'Image')
        expect(ground().visible()).toBe(false)
        expect(still.image()).toBeInstanceOf(HTMLCanvasElement)
        expect(xy(still)).toEqual({ x: -400, y: -300 })
        expect([still.width(), still.height()]).toEqual([1600, 1200])
        expect(still.attrs.scale).toEqual({ x: 0.5, y: 0.5 })
        expect(still.attrs.rotation).toBe(-30)
        expect(t.mapPointAt).toHaveBeenCalledWith({ x: -400, y: -300 })

        t.d.freezeTrails()
        expect(t.ms.movers.children.filter((c: any) => c.className === 'Image')).toHaveLength(1)

        t.ms.layer.batchDraw.mockClear()
        t.d.thawTrails()
        expect(ground().visible()).toBe(true)
        expect(still.attrs.destroyed).toBe(true)
        expect(t.ms.movers.children.filter((c: any) => c.className === 'Image')).toHaveLength(0)
        expect(t.ms.layer.batchDraw).toHaveBeenCalled()

        t.ms.layer.batchDraw.mockClear()
        t.d.thawTrails()
        expect(t.ms.layer.batchDraw).not.toHaveBeenCalled()
    })

    it('has nothing to freeze in glide', () => {
        t.d.freezeTrails()
        expect(ground().visible()).toBe(true)
        expect(t.ms.movers.children.some((c: any) => c.className === 'Image')).toBe(false)
    })

    it('freezes a date range\'s summary instead, once it has anything in it', async () => {
        await style('trail')
        t.rangeOn.value = true
        t.d.freezeTrails()
        expect(t.ms.summary.visible()).toBe(true)
        t.ms.layer.add(t.ms.summary)
        t.ms.summary.add(new Konva.Line({}))
        t.d.freezeTrails()
        expect(t.ms.summary.visible()).toBe(false)
        expect(ground().visible()).toBe(true)
        expect(t.ms.layer.children.some((c: any) => c.className === 'Image')).toBe(true)
    })
})

describe('when it redraws', () => {
    it('rebuilds when the clock is turned off', async () => {
        t.timeOn.value = false
        await nextTick()
        expect(t.ms.movers.children).toHaveLength(0)
    })

    it('rebuilds when someone new is on the map', async () => {
        t.events.value = [...EVENTS, ev('e7', 'Duel', 'well', 16, 16, [{ CharacterId: 'dee', Name: 'Dee', Color: null }])]
        await nextTick()
        expect(names()).toEqual(['Ana', 'Bo', 'Cy', 'Dee'])
    })

    it('rebuilds in the colours of the sides when the cast window groups them', async () => {
        t.people.grouping.value = 'faction'
        await flushPromises()
        const fill = (name: string) => headOf(name).children[1].fill()
        expect(fill('Ana')).toBe(fill('Cy'))
        expect(fill('Ana')).not.toBe('#ff0000')
        expect(fill('Bo')).not.toBe(fill('Ana'))
    })

    it('rebuilds when the movement style changes, and not when the clock moves', async () => {
        const before = headOf('Ana')
        at(11)
        expect(headOf('Ana')).toBe(before)
        await style('trail')
        expect(headOf('Ana')).not.toBe(before)
        expect(pools()).toHaveLength(1)
    })
})
