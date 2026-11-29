import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, effectScope, h, nextTick, ref, type EffectScope } from 'vue'
import { mount } from '@vue/test-utils'

/**
 * A date range on the map on its own: when the summary is worked out, how it is drawn, its hover cards,
 * and the same range in words. `summarise` is a stand-in here (mapSummary.test.ts covers the counting),
 * so each test says exactly what the range held; Konva is the shared fake, so what was drawn can be read
 * back off the nodes. The page test (MapApp.test.ts) drives the same thing through the clock.
 */

vi.mock('konva', async () => ({ default: (await import('@/test/utils/fakeKonva')).Konva }))
vi.mock('@/utils/mapSummary', async orig => ({ ...(await orig<object>()), summarise: vi.fn() }))
vi.mock('@/utils/modal', async orig => ({ ...(await orig<object>()), placeTip: vi.fn() }))

import Konva from 'konva'
import { resetKonva } from '@/test/utils/fakeKonva'
import { summarise, type Lane, type RangeSummary } from '@/utils/mapSummary'
import { placeTip } from '@/utils/modal'
import { GATHER_MIN, strandWeight } from '@/utils/mapPaths'
import { STALE_ALPHA, useRangeSummary, type SummaryJob } from '@/composables/useRangeSummary'
import type { MapPlacesShow } from '@/utils/timelinePrefs'
import type { MapItem } from '@/types/models'

const sumOf = vi.mocked(summarise)

const map = {
    Id: 'm',
    Locations: [
        { Id: 'inn', Name: 'Inn', X: 0.1, Y: 0.5 },
        { Id: 'fort', Name: 'Fort', X: 0.9, Y: 0.5 },
        { Id: 'well', Name: '', X: 0.5, Y: 0.2 },
    ],
} as unknown as MapItem

const NAMES: Record<string, string> = { a: 'Ann', b: 'Bo', c: 'Cy' }

function lane(from: string, to: string, over: Partial<Lane> = {}): Lane {
    const byWho = over.byWho ?? new Map([['a', 1]])
    return {
        key: `${from}>${to}`, from, to,
        strands: [{ colour: '#f00', ids: [...byWho.keys()] }],
        trips: [...byWho.values()].reduce((s, n) => s + n, 0),
        byWho, when: [1], ...over,
    }
}

function summary(over: Partial<RangeSummary> = {}): RangeSummary {
    return {
        lanes: [], stays: new Map(), meetings: new Map(), travellers: 0, parties: [],
        arrivals: new Map(), departures: new Map(), ...over,
    }
}

const scopes: EffectScope[] = []

function setup() {
    const ms = {
        stage: new Konva.Stage({}), layer: new Konva.Layer({}), summary: new Konva.Group({}),
        baseW: 1000, baseH: 500,
    } as any
    ms.layer.batchDraw = vi.fn()
    const cost = { frame: 0, sum: -1, draw: -1, paint: 0 }
    const job = ref<SummaryJob | null>(null)
    const holding = ref(false)
    const roadsShown = ref(0)
    const placesShow = ref<MapPlacesShow>('time')
    const zoom = ref(1)
    const current = ref<MapItem | null>(map)
    const spot = ref<string | null>(null)
    const pinOf = (id: string) => id
    const scalePins = vi.fn()
    const scope = effectScope()
    scopes.push(scope)
    const s = scope.run(() => useRangeSummary({
        ms, cost, zoom, current, holding, roadsShown, placesShow, scalePins,
        job: () => job.value,
        pinOf: () => pinOf,
        nameOf: id => NAMES[id] ?? 'Someone',
        lightFor: ids => (!spot.value || ids.includes(spot.value) ? 1 : 0.25),
        dateOf: at => `day ${at}`,
        howLong: years => `${years} years`,
    }))!
    return { s, ms, cost, job, holding, roadsShown, placesShow, zoom, current, spot, pinOf, scalePins, scope }
}

/** Opens a range holding `sum`, and lets the frame it is worked out in go by. */
async function open(t: ReturnType<typeof setup>, sum: RangeSummary) {
    sumOf.mockReturnValue(sum)
    t.job.value = { journeys: [], lo: 0, hi: 10 }
    await nextTick()
    frame()
    await nextTick()
}

const frame = () => vi.advanceTimersByTime(20)
const kids = (ms: any, cls: string) => ms.summary.children.filter((c: any) => c.className === cls)
const lines = (ms: any) => kids(ms, 'Line')
const discs = (ms: any) => kids(ms, 'Group').filter((g: any) => g.children[0]?.className === 'Circle')
const texts = (ms: any) => kids(ms, 'Group').filter((g: any) => g.children[0]?.className === 'Text')

beforeEach(() => {
    vi.useFakeTimers()
    resetKonva()
    sumOf.mockReset().mockReturnValue(summary())
    vi.mocked(placeTip).mockReset()
})
afterEach(() => {
    for (const s of scopes.splice(0)) s.stop()
    vi.useRealTimers()
})

describe('when it is worked out', () => {
    it('in the next frame, from the job, the pins here and the gathering size', async () => {
        const t = setup()
        const journeys = [{ id: 'a', colour: '#f00', stops: [] }]
        t.job.value = { journeys, lo: 2, hi: 9 }
        await nextTick()
        expect(sumOf).not.toHaveBeenCalled()
        frame()
        expect(sumOf).toHaveBeenCalledWith(journeys, 2, 9, t.pinOf, GATHER_MIN)
        expect(t.s.rangeSummary.value).toEqual(summary())
        expect(t.cost.sum).toBeGreaterThanOrEqual(0)
    })

    it('once a frame, however often the range moved in it', async () => {
        const t = setup()
        for (const hi of [3, 4, 5]) {
            t.job.value = { journeys: [], lo: 0, hi }
            await nextTick()
        }
        frame()
        expect(sumOf).toHaveBeenCalledTimes(1)
        expect(sumOf.mock.calls[0]![2]).toBe(5)
    })

    it('outside a range there is none, and the map is cleared', async () => {
        const t = setup()
        await open(t, summary({ stays: new Map([['inn', 1]]) }))
        expect(discs(t.ms)).toHaveLength(1)
        t.job.value = null
        await nextTick()
        frame()
        await nextTick()
        expect(t.s.rangeSummary.value).toBeNull()
        expect(t.ms.summary.children).toHaveLength(0)
        expect(sumOf).toHaveBeenCalledTimes(1)
    })

    it('waits while a hand is on the handles, fading the last one, and goes once when it lets go', async () => {
        const t = setup()
        await open(t, summary({ stays: new Map([['inn', 1]]) }))
        t.ms.layer.batchDraw.mockClear()
        t.holding.value = true
        t.job.value = { journeys: [], lo: 0, hi: 11 }
        await nextTick()
        frame()
        expect(sumOf).toHaveBeenCalledTimes(1)
        expect(t.ms.summary.opacity()).toBe(STALE_ALPHA)
        expect(t.ms.layer.batchDraw).toHaveBeenCalled()
        // Redrawn while held, by a zoom, it is still the old window, and still faded.
        t.zoom.value = 2
        await nextTick()
        expect(t.ms.summary.opacity()).toBe(STALE_ALPHA)

        sumOf.mockReturnValue(summary({ stays: new Map([['fort', 1]]) }))
        t.holding.value = false
        await nextTick()
        frame()
        await nextTick()
        expect(sumOf).toHaveBeenCalledTimes(2)
        expect(t.ms.summary.opacity()).toBe(1)
    })

    it('a hand let go with nothing moved works nothing out', async () => {
        const t = setup()
        await open(t, summary())
        t.holding.value = true
        await nextTick()
        t.holding.value = false
        await nextTick()
        frame()
        expect(sumOf).toHaveBeenCalledTimes(1)
    })

    it('leaving the range with a hand down clears it at once', async () => {
        const t = setup()
        await open(t, summary())
        t.holding.value = true
        t.job.value = null
        await nextTick()
        frame()
        expect(t.s.rangeSummary.value).toBeNull()
    })

    it('a frame still to come when the page goes never comes', async () => {
        const t = setup()
        t.job.value = { journeys: [], lo: 0, hi: 1 }
        await nextTick()
        t.scope.stop()
        frame()
        expect(sumOf).not.toHaveBeenCalled()
    })
})

describe('the stays and the traffic', () => {
    it('a disc at each pin, as big by area as its share of the longest stay; one too small is left out', async () => {
        const t = setup()
        await open(t, summary({ stays: new Map([['inn', 4], ['fort', 1], ['well', 0.01]]) }))
        const [inn, fort] = discs(t.ms)
        expect(discs(t.ms)).toHaveLength(2)
        expect(inn.attrs).toMatchObject({ x: 100, y: 250 })
        expect(inn.children[0].radius()).toBeCloseTo(17 * 1.6 + 8)
        expect(fort.children[0].radius()).toBeCloseTo(17 * 1.6 * 0.5 + 8)
        expect(inn.children[0].fill()).toBe('rgba(226, 232, 240, 0.13)')
        expect(t.scalePins).toHaveBeenCalled()
        expect(t.cost.draw).toBeGreaterThanOrEqual(0)
    })

    it('a stay says how long, and a place with no name is a place', async () => {
        const t = setup()
        await open(t, summary({ stays: new Map([['well', 2]]) }))
        discs(t.ms)[0].fire('mouseenter', { clientX: 30, clientY: 40 })
        expect(t.s.tip.value).toEqual({ x: 30, y: 40, lines: ['a place', '2 years spent here, everyone together'] })
        await nextTick()
        expect(placeTip).toHaveBeenCalledWith(null, 30, 40)
        discs(t.ms)[0].fire('mouseleave')
        expect(t.s.tip.value).toBeNull()
    })

    it('asked for the traffic, a disc is the comings and goings, orange where they left and blue where they came', async () => {
        const t = setup()
        t.placesShow.value = 'flow'
        await open(t, summary({
            stays: new Map([['well', 9]]),
            departures: new Map([['inn', 3]]),
            arrivals: new Map([['fort', 2], ['inn', 1]]),
        }))
        const at = (x: number) => discs(t.ms).find((d: any) => d.x() === x)
        const inn = at(100), fort = at(900)
        expect(discs(t.ms)).toHaveLength(2)
        expect(inn.children[0].radius()).toBeCloseTo(17 * 1.6 + 8)
        expect(fort.children[0].radius()).toBeCloseTo(17 * 1.6 * Math.SQRT1_2 + 8)
        // Everyone who came, nobody who left: all the way to blue.
        expect(fort.children[0].fill()).toBe('rgba(56, 189, 248, 0.22)')
        // One came of four: a quarter of the way from orange to blue.
        expect(inn.children[0].stroke()).toBe('rgba(202, 157, 107, 0.7)')
        inn.fire('mousemove', { clientX: 1, clientY: 2 })
        expect(t.s.tip.value!.lines).toEqual(['Inn', '1 arrival, 3 departures'])
    })

    it('switching what the places show redraws them', async () => {
        const t = setup()
        await open(t, summary({ stays: new Map([['inn', 1]]), arrivals: new Map([['fort', 1]]) }))
        expect(discs(t.ms)[0].x()).toBe(100)
        t.placesShow.value = 'flow'
        await nextTick()
        expect(discs(t.ms)[0].x()).toBe(900)
    })
})

describe('the card', () => {
    it('is placed once it is on the page, by how big it came out', async () => {
        let t!: ReturnType<typeof setup>
        const w = mount(defineComponent({
            setup() {
                t = setup()
                return () => (t.s.tip.value ? h('div', { ref: t.s.tipEl, class: 'map-tip' }) : null)
            },
        }))
        await open(t, summary({ stays: new Map([['inn', 1]]) }))
        discs(t.ms)[0].fire('mouseenter', { clientX: 7, clientY: 8 })
        await nextTick()
        expect(placeTip).toHaveBeenCalledWith(w.find('.map-tip').element, 7, 8)
        w.unmount()
    })
})

describe('the roads', () => {
    it('one line per strand, as wide as its people, with chevrons along it every 140 screen pixels', async () => {
        const t = setup()
        const road = lane('inn', 'fort', {
            byWho: new Map([['a', 1], ['b', 1], ['c', 1]]),
            strands: [{ colour: '#f00', ids: ['a', 'b'] }, { colour: '#0f0', ids: ['c'] }],
        })
        await open(t, summary({ lanes: [road] }))
        const [red, green, ...chevrons] = lines(t.ms)
        expect(red.stroke()).toBe('#f00')
        expect(red.strokeWidth()).toBe(3 * strandWeight(2))
        expect(green.strokeWidth()).toBe(3 * strandWeight(1))
        expect(red.opacity()).toBe(0.8)
        // 800 pixels on screen: five of them.
        expect(chevrons).toHaveLength(5)
        expect(chevrons.every((c: any) => c.listening() === false && c.stroke() === '#0f172a')).toBe(true)
        // A road of three people, each once, carries no count.
        expect(texts(t.ms)).toHaveLength(0)
    })

    it('zoomed in, the same road is longer on screen and carries more chevrons', async () => {
        const t = setup()
        await open(t, summary({ lanes: [lane('inn', 'fort')] }))
        t.ms.stage.scaleX(2)
        t.zoom.value = 2
        await nextTick()
        expect(lines(t.ms)).toHaveLength(1 + 11)
    })

    it('a short road still has one chevron', async () => {
        const t = setup()
        const near = { ...map, Locations: [...map.Locations, { Id: 'gate', Name: 'Gate', X: 0.12, Y: 0.5 }] } as MapItem
        t.current.value = near
        await open(t, summary({ lanes: [lane('inn', 'gate')] }))
        expect(lines(t.ms)).toHaveLength(2)
    })

    it('the same people over and over is a ×N, not a wider line', async () => {
        const t = setup()
        await open(t, summary({ lanes: [lane('inn', 'fort', { byWho: new Map([['a', 3]]) })] }))
        const [tag] = texts(t.ms)
        expect(tag.children[0].text()).toBe('×3')
        expect(tag.listening()).toBe(false)
    })

    it('past "Roads shown", the quieter roads are one faint hairline, drawn first', async () => {
        const t = setup()
        t.roadsShown.value = 1
        await open(t, summary({ lanes: [lane('inn', 'fort'), lane('fort', 'well')] }))
        const [faint] = lines(t.ms)
        expect(faint.strokeWidth()).toBe(1)
        expect(faint.opacity()).toBe(0.25)
        expect(faint.hitStrokeWidth()).toBe(8)
        faint.fire('mouseenter')
        expect(t.s.tip.value!.lines[0]).toBe('Fort → a place')
        // All of them, again.
        t.roadsShown.value = 0
        await nextTick()
        expect(lines(t.ms).filter((l: any) => l.strokeWidth() === 1)).toHaveLength(0)
    })

    it('someone picked out keeps their roads bright and dims the rest', async () => {
        const t = setup()
        t.spot.value = 'b'
        t.roadsShown.value = 1
        await open(t, summary({ lanes: [lane('inn', 'fort', { byWho: new Map([['b', 1]]) }), lane('fort', 'inn')] }))
        const [faint, full] = lines(t.ms)
        expect(faint.opacity()).toBeCloseTo(0.25 * 0.25)
        expect(full.opacity()).toBe(0.8)
    })

    it('a road to a place not on this map is not drawn', async () => {
        const t = setup()
        await open(t, summary({ lanes: [lane('inn', 'elsewhere')] }))
        expect(t.ms.summary.children).toHaveLength(0)
    })

    it('a road’s card says which way, how often, by whom, and when', async () => {
        const t = setup()
        const many = new Map<string, number>([['a', 1], ['b', 4]])
        for (let i = 0; i < 7; i++) many.set(`x${i}`, 1)
        await open(t, summary({ lanes: [lane('inn', 'well', { byWho: many, trips: 12, when: [1, 2, 3, 4, 5, 6] })] }))
        lines(t.ms)[0].fire('mouseenter', { clientX: 5, clientY: 6 })
        expect(t.s.tip.value!.lines).toEqual([
            'Inn → a place',
            '12 journeys by 9 people',
            'Bo ×4, Ann, Someone, Someone, Someone, Someone, Someone, Someone, and 1 more',
            'day 1 · day 2 · day 3 · day 4 +2',
        ])
    })

    it('a redraw takes the card down with what it was over', async () => {
        const t = setup()
        await open(t, summary({ lanes: [lane('inn', 'fort')] }))
        lines(t.ms)[0].fire('mouseenter')
        t.zoom.value = 3
        await nextTick()
        expect(t.s.tip.value).toBeNull()
    })
})

describe('parties and meetings', () => {
    it('a party is named on its longest road, and two on one road are stacked', async () => {
        const t = setup()
        const both = [{ colour: '#f00', ids: ['a', 'b'], party: 'a' }, { colour: '#00f', ids: ['c', 'x'], party: 'c' }]
        await open(t, summary({
            lanes: [
                lane('inn', 'fort', { strands: both, byWho: new Map([['a', 1], ['b', 1], ['c', 1], ['x', 1]]) }),
                lane('inn', 'well', { strands: [both[0]!] }),
            ],
            parties: [{ id: 'a', ids: ['a', 'b'] }, { id: 'c', ids: ['c', 'x'] }],
        }))
        const tags = texts(t.ms).map((g: any) => g.children[0])
        expect(tags.map((x: any) => [x.text(), x.fill(), x.y()])).toEqual([['Ann + 1', '#f00', 4], ['Cy + 1', '#00f', 17]])
        // Both on the long road, in the middle of it.
        expect(texts(t.ms)[0].x()).toBeCloseTo(500)
    })

    it('a party stays on its longest road when a shorter one is drawn after it', async () => {
        const t = setup()
        const party = { colour: '#f00', ids: ['a', 'b'], party: 'a' }
        await open(t, summary({
            // The quieter road is drawn first: here, the long one.
            lanes: [lane('inn', 'well', { strands: [party] }), lane('inn', 'fort', { strands: [party] })],
            parties: [{ id: 'a', ids: ['a', 'b'] }],
        }))
        expect(texts(t.ms)[0].x()).toBeCloseTo(500)
    })

    it('a party with no road on this map is not named, and the next one still is', async () => {
        const t = setup()
        await open(t, summary({
            lanes: [lane('inn', 'fort', { strands: [{ colour: '#0f0', ids: ['c', 'x'], party: 'c' }] })],
            parties: [{ id: 'a', ids: ['a', 'b'] }, { id: 'c', ids: ['c', 'x'] }],
        }))
        expect(texts(t.ms).map((g: any) => g.children[0].text())).toEqual(['Cy + 1'])
    })

    it('a party with someone else picked out steps back', async () => {
        const t = setup()
        t.spot.value = 'c'
        await open(t, summary({
            lanes: [lane('inn', 'fort', { strands: [{ colour: '#f00', ids: ['a', 'b'], party: 'a' }] })],
            parties: [{ id: 'a', ids: ['a', 'b'] }],
        }))
        expect(texts(t.ms)[0].opacity()).toBe(0.25)
    })

    it('a meeting is a dashed amber ring with its headcount, and a card', async () => {
        const t = setup()
        await open(t, summary({ meetings: new Map([['fort', 4], ['elsewhere', 9]]) }))
        const [ring] = discs(t.ms)
        expect(discs(t.ms)).toHaveLength(1)
        expect(ring.x()).toBe(900)
        expect(ring.children[0].stroke()).toBe('#fbbf24')
        expect(ring.children[1].text()).toBe('4')
        ring.fire('mouseenter')
        expect(t.s.tip.value!.lines).toEqual(['Fort', '4 of them here together at once'])
    })
})

describe('drawing it at all', () => {
    it('with no summary group, or no map, nothing is drawn and nothing breaks', async () => {
        const t = setup()
        t.current.value = null
        await open(t, summary({ stays: new Map([['inn', 1]]) }))
        expect(t.ms.summary.children).toHaveLength(0)
        expect(t.ms.layer.batchDraw).toHaveBeenCalled()
        t.ms.summary = null
        expect(() => t.s.paintSummary()).not.toThrow()
    })

    it('a zoom with no range open draws nothing', async () => {
        const t = setup()
        t.zoom.value = 2
        await nextTick()
        expect(t.ms.layer.batchDraw).not.toHaveBeenCalled()
    })
})

describe('the range in words', () => {
    it('is nothing outside a range', () => {
        expect(setup().s.rangeFacts.value).toBeNull()
    })

    it('says how much moved, the busiest road, the longest stay, the biggest meetings and parties', async () => {
        const t = setup()
        t.roadsShown.value = 1
        await open(t, summary({
            travellers: 3,
            lanes: [lane('inn', 'fort', { byWho: new Map([['a', 2], ['b', 1]]) }), lane('fort', 'well')],
            stays: new Map([['inn', 1], ['fort', 5]]),
            meetings: new Map([['inn', 3], ['fort', 6], ['well', 4], ['gate', 3]]),
            parties: [{ id: 'a', ids: ['a', 'b'] }, { id: 'c', ids: ['c', 'x', 'y'] }, { id: 'b', ids: ['b', 'z'] }, { id: 'q', ids: ['q', 'r'] }],
        }))
        expect(t.s.rangeFacts.value).toEqual({
            moved: 3,
            trips: 4,
            roads: 2,
            busiest: { text: 'Inn → Fort', people: 2 },
            stay: { text: 'Fort', long: '5 years' },
            meetings: [{ text: 'Fort', n: 6 }, { text: 'a place', n: 4 }, { text: 'Inn', n: 3 }],
            faint: 1,
            parties: ['Cy + 2', 'Ann + 1', 'Bo + 1'],
        })
    })

    it('with nothing moving, there is no busiest road or longest stay', async () => {
        const t = setup()
        await open(t, summary())
        expect(t.s.rangeFacts.value).toMatchObject({ trips: 0, roads: 0, busiest: undefined, stay: undefined, faint: 0 })
    })
})
