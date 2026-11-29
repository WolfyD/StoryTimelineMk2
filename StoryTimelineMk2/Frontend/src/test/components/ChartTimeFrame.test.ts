/**
 * The time charts' frame (`ChartTimeFrame`): names down the left, the chart beside them and the dates
 * along the bottom, for the storyline, the weave, busy places, one place, the life strips and how far
 * apart. CastCharts.test.ts proves the window shows it and says what it reads; the lines themselves are
 * useChartLines.test.ts's.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import ChartTimeFrame from '@/components/ChartTimeFrame.vue'
import { CLICK_TIP, PLACE_TIP, WHO_TIP, ZOOM_TIP } from '@/composables/useChartPeople'
import type { CastState, ChartState } from '@/utils/mapCast'

vi.mock('@/utils/relationsGraph', () => ({ categoryColor: (id: string) => ({ ash: '#111111', bel: '#222222' })[id] ?? '#000000' }))

const STATE = {
    kind: 'state', timeOn: true, cast: [], sections: [], following: null, grouping: 'none', focus: null,
    facts: null, prefs: {}, clock: { at: 50, from: null, text: '' }, timing: null, spotlight: null,
    hover: null, detail: null,
} as unknown as CastState
const FRAME = { kind: 'chart' as const, lo: 0, hi: 100, ticks: [{ at: 0, text: '1 AD' }, { at: 50, text: 'mid' }, { at: 100, text: '2 AD' }] }
const ANN = { id: 'ann', name: 'Ann', colour: '#f00' }
const BEN = { id: 'ben', name: 'Ben', colour: '#0f0' }
type Of<K extends ChartState['chart']> = Extract<ChartState, { chart: K }>

const strips = (): ChartState => ({
    ...FRAME, chart: 'strips', people: [
        { ...ANN, bars: [{ from: 0, to: 50, colour: '#f00', text: 'at Ashvale', place: 'ash' }] },
        { ...BEN, bars: [{ from: 25, to: 75, colour: '#0f0', text: 'on the road' }] },
    ],
})
const heat = (): ChartState => ({
    ...FRAME, chart: 'heat', rows: [{ id: 'ash', name: 'Ashvale' }, { id: 'bel', name: 'Belmoor' }],
    cells: [[0, 1, 4], [2, 0, 0]], max: 4, cuts: ['1', '2', '3', '4'],
})
const crowd = (): Of<'crowd'> => ({
    ...FRAME, chart: 'crowd', places: [{ id: 'ash', name: 'Ashvale', n: 2 }], place: 'ash',
    counts: [1, 0, 4], cuts: ['1', '2', '3', '4'], people: [{ ...ANN, bars: [] }, { ...BEN, bars: [] }],
})
const apart = (): Of<'apart'> => ({
    ...FRAME, chart: 'apart', people: [ANN, BEN], a: 'ann', b: 'ben', unit: 'mi',
    points: [10, null, 40, 20], when: ['1', '2', '3', '4'], met: 'each other',
})
const weave = (): ChartState => ({
    ...FRAME, chart: 'weave', places: [{ id: 'ash', name: 'Ashvale' }],
    people: [{ ...ANN, at: [...Array(30).fill('ash'), 'bel', 'bel'] }, { ...BEN, at: [null, null, ...Array(28).fill('ash'), null, '~'] }],
})

let w: VueWrapper | undefined
afterEach(() => w?.unmount())

function frame(chart: ChartState, state: Partial<CastState> = {}, apartAt?: number | null) {
    w = mount(ChartTimeFrame, {
        props: { chart, state: { ...STATE, ...state }, ...(apartAt !== undefined ? { apartAt } : {}) },
        attachTo: document.body,
    })
    return w
}
const sent = () => (w!.emitted('send') ?? []).map(e => e[0])
const readouts = () => (w!.emitted('update:readout') ?? []).map(e => e[0])
const styleOf = (sel: string) => w!.find(sel).attributes('style')
/** 1000px wide from x = 0, so a clientX is a tenth of a share of the chart. */
function size(el: Element) {
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 100, right: 1000, bottom: 100, x: 0, y: 0, toJSON: () => ({}) })
}

describe('ChartTimeFrame — the frame', () => {
    it('dates along the bottom, each pulled back by as much of itself as it is along', () => {
        frame(strips())
        expect(w!.findAll('.chart-ticks span').map(s => [s.text(), s.attributes('style')])).toEqual([
            ['1 AD', 'left: 0%; transform: translateX(-0%);'],
            ['mid', 'left: 50%; transform: translateX(-50%);'],
            ['2 AD', 'left: 100%; transform: translateX(-100%);'],
        ])
    })

    it("the clock's line over the whole story, and none outside the chart or over a range", async () => {
        frame(strips(), { clock: { at: 30, from: null, text: '' } })
        expect(styleOf('.chart-now')).toContain('left: 30%')
        await w!.setProps({ state: { ...STATE, clock: { at: 120, from: null, text: '' } } })
        expect(w!.find('.chart-now').exists()).toBe(false)
        await w!.setProps({ state: { ...STATE, clock: { at: -1, from: null, text: '' } } })
        expect(w!.find('.chart-now').exists()).toBe(false)
        await w!.setProps({ state: { ...STATE, clock: { at: 0, from: null, text: '' } } })
        expect(styleOf('.chart-now')).toContain('left: 0%')
        await w!.setProps({ state: { ...STATE, clock: { at: 100, from: null, text: '' } } })
        expect(styleOf('.chart-now')).toContain('left: 100%')
        await w!.setProps({ state: { ...STATE, clock: { at: 30, from: 10, text: '' } } })
        expect(w!.find('.chart-now').exists()).toBe(false)
    })

    it('a click sets the clock where it lands, over the whole story only', async () => {
        frame({ ...strips(), lo: 100, hi: 300 })
        const plot = w!.find('.chart-plot')
        size(plot.element)
        await plot.trigger('click', { clientX: 250 })
        expect(sent()).toEqual([{ kind: 'clock', at: 150 }])
        await w!.setProps({ state: { ...STATE, clock: { at: 50, from: 10, text: '' } } })
        await plot.trigger('click', { clientX: 700 })
        expect(sent()).toHaveLength(1)
    })

    it('a drag zooms into the stretch it swept, whichever way; the right button drags nothing', async () => {
        frame({ ...strips(), lo: 100, hi: 300 })
        const plot = w!.find('.chart-plot')
        size(plot.element)
        await plot.trigger('pointerdown', { button: 0, clientX: 200 })
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 203 }))
        await w!.vm.$nextTick()
        // Under four pixels it is still a press.
        expect(w!.find('.chart-sweep').exists()).toBe(false)
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 1200 }))
        await w!.vm.$nextTick()
        expect(styleOf('.chart-sweep')).toContain('left: 20%; width: 80%')
        // Once a drag, a move back under four pixels is still one.
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 202 }))
        await w!.vm.$nextTick()
        expect(styleOf('.chart-sweep')).toContain('left: 20%; width: 0.2')
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 900 }))
        window.dispatchEvent(new MouseEvent('pointerup', { clientX: 900 }))
        expect(w!.emitted('zoom')).toEqual([[{ from: 140, to: 280 }]])

        await plot.trigger('pointerdown', { button: 0, clientX: 900 })
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: -50 }))
        window.dispatchEvent(new MouseEvent('pointerup', { clientX: -50 }))
        expect(w!.emitted('zoom')![1]).toEqual([{ from: 100, to: 280 }])

        await plot.trigger('pointerdown', { button: 2, clientX: 100 })
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 600 }))
        window.dispatchEvent(new MouseEvent('pointerup', { clientX: 600 }))
        expect(w!.emitted('zoom')).toHaveLength(2)
    })

    it('a sweep too thin to read zooms nowhere, and a drag ended stops listening', async () => {
        frame(strips())
        const plot = w!.find('.chart-plot')
        size(plot.element)
        await plot.trigger('pointerdown', { button: 0, clientX: 4000 })
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 1004 }))
        window.dispatchEvent(new MouseEvent('pointerup', { clientX: 1004 }))
        expect(w!.emitted('zoom')).toBeUndefined()
        window.dispatchEvent(new MouseEvent('pointermove', { clientX: 300 }))
        await w!.vm.$nextTick()
        expect(w!.find('.chart-sweep').exists()).toBe(false)
        window.dispatchEvent(new MouseEvent('pointerup', { clientX: 300 }))
        expect(w!.emitted('zoom')).toBeUndefined()
    })
})

describe('ChartTimeFrame — the life strips', () => {
    it('a lane a person, a bar a stay, as tall as the names', () => {
        frame(strips())
        expect(w!.findAll('.chart-name.who').map(b => [b.text(), b.attributes('style')])).toEqual([
            ['Ann', 'top: 0px; height: 14px; line-height: 14px;'],
            ['Ben', 'top: 14px; height: 14px; line-height: 14px;'],
        ])
        expect(w!.findAll('.chart-lane').map(l => l.attributes('style'))).toEqual(['top: 0px;', 'top: 14px;'])
        expect(styleOf('.chart-names')).toBe('height: 28px;')
        expect(styleOf('.chart-plot')).toBe('height: 28px;')
        const bars = w!.findAll('.chart-bar')
        expect(bars[0]!.attributes('style')).toBe('left: 0%; width: 50%; background: #f00;')
        expect(bars.map(b => b.classes('link'))).toEqual([true, false])
    })

    it('a bar says where they were, and one at a place opens its chart without moving the clock', async () => {
        frame(strips())
        const [at, road] = w!.findAll('.chart-bar')
        await at!.trigger('mouseenter')
        await at!.trigger('mouseleave')
        await road!.trigger('mouseenter')
        expect(readouts()).toEqual([`Ann: at Ashvale${PLACE_TIP}`, '', 'Ben: on the road'])
        size(w!.find('.chart-plot').element)
        await at!.trigger('click', { clientX: 100 })
        expect(w!.emitted('go')).toEqual([['crowd', { place: 'ash' }]])
        expect(sent()).toEqual([])
    })

    it('a name or a lane points them out; a name picks them out, flies and has the menu', async () => {
        frame(strips(), { spotlight: 'ben' })
        const ann = w!.findAll('.chart-name.who')[0]!
        await ann.trigger('mouseenter')
        await ann.trigger('click', { detail: 1 })
        await ann.trigger('click', { detail: 2 })
        await ann.trigger('dblclick')
        await ann.trigger('contextmenu')
        await w!.findAll('.chart-lane')[1]!.trigger('mouseenter')
        await w!.findAll('.chart-lane')[1]!.trigger('mouseleave')
        expect(sent()).toEqual([
            { kind: 'hover', id: 'ann' }, { kind: 'spot', id: 'ann' }, { kind: 'fly', id: 'ann' },
            { kind: 'hover', id: 'ben' }, { kind: 'hover', id: null },
        ])
        expect(readouts()).toEqual([`Ann${WHO_TIP}`])
        expect(w!.emitted('menu')![0]![1]).toBe('ann')
        expect(w!.findAll('.chart-name.who').map(b => b.classes().filter(c => c === 'dim' || c === 'lit'))).toEqual([['dim'], ['lit']])
        expect(w!.findAll('.chart-lane').map(l => l.classes('dim'))).toEqual([true, false])
    })
})

describe('ChartTimeFrame — busy places and one place', () => {
    it('a cell per slice with anyone there, darker the busier, saying how many and when', async () => {
        frame(heat())
        expect(w!.find('.chart-svg.heat').attributes('viewBox')).toBe('0 0 48 2')
        const cells = w!.findAll('.chart-svg.heat rect')
        expect(cells.map(c => [c.attributes('x'), c.attributes('y'), c.attributes('fill-opacity')])).toEqual([
            ['1.05', '0.1', String(0.15 + 0.85 / 4)], ['2.05', '0.1', '1'], ['0.05', '1.1', String(0.15 + 0.85 / 2)],
        ])
        await cells[1]!.trigger('mouseenter')
        await cells[1]!.trigger('mouseleave')
        await cells[2]!.trigger('mouseenter')
        expect(readouts()).toEqual(['Ashvale: 4 people, 3 – 4', '', 'Belmoor: 2 people, 1 – 2'])
    })

    it('a place a row, which opens its chart and says so', async () => {
        frame(heat())
        const rows = w!.findAll('.chart-name.place')
        expect(rows.map(r => [r.text(), r.attributes('style')])).toEqual([
            ['Ashvale', 'top: 0px; height: 14px; line-height: 14px;'],
            ['Belmoor', 'top: 14px; height: 14px; line-height: 14px;'],
        ])
        expect(styleOf('.chart-plot')).toBe('height: 28px;')
        await rows[1]!.trigger('mouseenter')
        await rows[1]!.trigger('mouseleave')
        await rows[1]!.trigger('click')
        expect(readouts()).toEqual([`Belmoor${PLACE_TIP}`, ''])
        expect(w!.emitted('go')).toEqual([['crowd', { place: 'bel' }]])
    })

    it('one place: a strip of heads over its visitors, as tall as the busiest slice', async () => {
        frame(crowd())
        expect(w!.find('.chart-name.faint').text()).toBe('How many')
        const bars = w!.findAll('.crowd-counts rect')
        expect(bars.map(b => [b.attributes('x'), b.attributes('y'), b.attributes('height')])).toEqual([['0.1', '31', '9'], ['2.1', '4', '36']])
        await bars[0]!.trigger('mouseenter')
        expect(readouts()).toEqual(['1 person, 1 – 2'])
        expect(w!.findAll('.chart-lane').map(l => l.attributes('style'))).toEqual(['top: 40px;', 'top: 54px;'])
        expect(styleOf('.chart-plot')).toBe('height: 68px;')
    })

    it('nobody there at all is a strip with no heads', () => {
        frame({ ...crowd(), counts: [0, 0], people: [] })
        expect(w!.findAll('.crowd-counts rect')).toHaveLength(0)
        expect(styleOf('.chart-plot')).toBe('height: 40px;')
    })
})

describe('ChartTimeFrame — how far apart', () => {
    it('the line, its top and bottom down the side, and the frame its own height', () => {
        frame(apart())
        expect(w!.findAll('.chart-axis').map(a => a.text())).toEqual(['40 mi', '0'])
        expect(w!.find('.apart-line').attributes('d')).toBe('M0.0 73.0M666.7 4.0L1000.0 50.0')
        expect(styleOf('.chart-plot')).toBe('height: 150px;')
        expect(w!.find('.chart-cursor').exists()).toBe(false)
    })

    it('never apart at all still draws its line from the floor', () => {
        frame({ ...apart(), points: [0, 0] })
        expect(w!.find('.apart-line').attributes('d')).toBe('M0.0 96.0L1000.0 96.0')
    })

    it('the sample under the pointer goes to the line above, and the cursor stands on it', async () => {
        frame(apart(), {}, 2)
        expect(styleOf('.chart-cursor')).toContain(`left: ${(2 / 3) * 100}%`)
        const plot = w!.find('.chart-plot')
        size(plot.element)
        await plot.trigger('mousemove', { clientX: 400 })
        await plot.trigger('mousemove', { clientX: -50 })
        await plot.trigger('mouseleave')
        expect((w!.emitted('update:apartAt') ?? []).map(e => e[0])).toEqual([1, 0, null])
    })

    it('one sample has nowhere to point to', async () => {
        frame({ ...apart(), points: [5], when: ['1'] }, {}, 0)
        const plot = w!.find('.chart-plot')
        size(plot.element)
        await plot.trigger('mousemove', { clientX: 400 })
        expect((w!.emitted('update:apartAt') ?? []).map(e => e[0])).toEqual([null])
    })
})

describe('ChartTimeFrame — the storyline and the weave', () => {
    it('a row per place, every other one shaded, and the lines across them', async () => {
        frame({
            ...FRAME, chart: 'story', rows: [{ id: 'ash', name: 'Ashvale' }, { id: 'bel', name: 'Belmoor' }],
            people: [{ ...ANN, runs: [[{ pin: 'ash', from: 0, to: 40 }, { pin: 'bel', from: 60, to: 100 }]] }],
        })
        expect(w!.findAll('.chart-row').map(r => [r.classes('odd'), r.attributes('style')])).toEqual([
            [false, 'top: 0px; height: 15px;'], [true, 'top: 15px; height: 15px;'],
        ])
        expect(w!.findAll('.chart-name.place').map(r => r.attributes('style'))).toEqual([
            'top: 0px; height: 15px; line-height: 15px;', 'top: 15px; height: 15px; line-height: 15px;',
        ])
        expect(w!.find('.chart-svg.lines').attributes('viewBox')).toBe('0 0 1000 30')
        expect(w!.findAll('.chart-svg.lines g path').map(p => p.attributes('d'))).toEqual(['M0.0 7.5L400.0 7.5L600.0 22.5L1000.0 22.5', 'M0.0 7.5L400.0 7.5L600.0 22.5L1000.0 22.5'])
        expect(w!.find('.chart-svg.lines g path.lead').exists()).toBe(false)
    })

    it('a line picks them out without setting the clock, and the one picked out is drawn last', async () => {
        frame(weave(), { spotlight: 'ann' })
        const plot = w!.find('.chart-plot')
        size(plot.element)
        const g = w!.findAll('.chart-svg.lines g')
        expect(g.map(x => x.findAll('path').at(-1)!.attributes('stroke'))).toEqual(['#0f0', '#f00'])
        await g[1]!.trigger('click', { detail: 1 })
        await g[1]!.trigger('click', { detail: 2 })
        await g[0]!.trigger('dblclick')
        await g[0]!.trigger('contextmenu')
        expect(sent()).toEqual([{ kind: 'spot', id: null }, { kind: 'fly', id: 'ben' }])
        expect(w!.emitted('menu')![0]![1]).toBe('ben')
        expect(g.map(x => x.classes())).toEqual([['dim'], ['lit']])
    })

    it('a thread late to start has its dotted lead, in its colour', () => {
        frame(weave())
        const leads = w!.findAll('.chart-svg.lines path.lead')
        expect(leads.map(l => [l.attributes('d'), l.attributes('stroke')])).toEqual([['M0 28.0L62.5 28.0', '#0f0']])
    })

    it('names in their colours, centred on their threads; the frame as tall as the weave', () => {
        frame(weave())
        expect(w!.findAll('.weave-name').map(n => [n.text(), n.attributes('style')])).toEqual([
            ['Ann', 'top: 13px; color: #f00;'], ['Ben', 'top: 23px; color: #0f0;'],
        ])
        expect(styleOf('.chart-plot')).toBe('height: 64px;')
    })

    it('along a thread the line above says where they were there', async () => {
        frame(weave())
        const [ann, ben] = w!.findAll('.chart-svg.lines g')
        const svg = (ann!.element as SVGGElement).ownerSVGElement!
        size(svg)
        // The same words twice running are said once, so each move here says something new.
        await ann!.trigger('mousemove', { clientX: 5 })
        await ann!.trigger('mousemove', { clientX: 960 })
        await ben!.trigger('mousemove', { clientX: 5 })
        await ann!.trigger('mousemove', { clientX: 5000 })
        await ann!.trigger('mousemove', { clientX: -40 })
        await ben!.trigger('mousemove', { clientX: 999 })
        expect(readouts()).toEqual([
            `Ann, at Ashvale${WHO_TIP}`, `Ann, at a place${WHO_TIP}`, `Ben${WHO_TIP}`,
            `Ann, at a place${WHO_TIP}`, `Ann, at Ashvale${WHO_TIP}`, `Ben, off this map${WHO_TIP}`,
        ])
    })

    it('a long band is named over where it starts, and opens its place; any band says what a click does', async () => {
        frame(weave())
        const names = w!.findAll('.band-name')
        expect(names.map(n => [n.text(), n.attributes('style')])).toEqual([
            ['Ashvale', 'left: 0%; max-width: 93.75%; top: 13px; color: #111111;'],
        ])
        await names[0]!.trigger('mouseenter')
        await names[0]!.trigger('click')
        const bands = w!.findAll('.chart-svg.lines path.band')
        expect(bands.map(b => b.attributes('style'))).toEqual(['fill: #111111;', 'fill: #222222;'])
        await bands[1]!.trigger('mouseenter')
        await bands[1]!.trigger('mouseleave')
        await w!.setProps({ state: { ...STATE, clock: { at: 50, from: 10, text: '' } } })
        await bands[0]!.trigger('mouseenter')
        expect(readouts()).toEqual([`Ashvale${PLACE_TIP}`, `. ${CLICK_TIP}`, '', `Ashvale. ${ZOOM_TIP}`])
        expect(w!.emitted('go')).toEqual([['crowd', { place: 'ash' }]])
        expect(sent()).toEqual([])
    })
})
