/**
 * Who met whom (`ChartMet`): a name and a square on the diagonal per person, a square each way for
 * every two who met, and what a click on either does. CastCharts.test.ts proves the Met tab shows it.
 */
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ChartMet from '@/components/ChartMet.vue'
import { WHO_TIP } from '@/composables/useChartPeople'
import type { CastState, ChartState } from '@/utils/mapCast'

type Met = Extract<ChartState, { chart: 'met' }>

const who = (id: string, name: string, n = 1) => ({ id, name, colour: '#123456', n })
const CHART = {
    kind: 'chart', chart: 'met', lo: 0, hi: 100, ticks: [],
    people: [who('ann', 'Ann', 3), who('ben', 'Bartholomew Longname', 2), who('cy', 'Sixteen letters!', 1)],
    pairs: [[0, 1, 2], [0, 2, 4]],
} as Met
const crowd = (n: number, pairs: Met['pairs'] = []) =>
    ({ ...CHART, people: Array.from({ length: n }, (_, i) => who(`p${i}`, `Person ${i}`)), pairs }) as Met

function met(o: { chart?: Met; state?: Partial<CastState>; all?: boolean } = {}) {
    return mount(ChartMet, {
        props: { chart: o.chart ?? CHART, state: { spotlight: null, hover: null, ...o.state } as CastState, ...(o.all ? { all: true } : {}) },
    })
}
type W = ReturnType<typeof met>
const sent = (w: W) => (w.emitted('send') ?? []).map(e => e[0])
const readouts = (w: W) => (w.emitted('update:readout') ?? []).map(e => e[0])
const cell = (w: W, x: number, y: number) => w.findAll('.met-cell').find(c => c.attributes('x') === String(96 + x * 10 + 0.5) && c.attributes('y') === String(y * 10 + 0.5))

describe('ChartMet — the people', () => {
    it('names them down the side, a long name cut short, each with their own square on the diagonal', () => {
        const w = met()
        expect(w.find('svg').attributes()).toMatchObject({ width: '126', height: '30' })
        expect(w.findAll('.met-who text').map(t => t.text())).toEqual(['Ann', 'Bartholomew Lon…', 'Sixteen letters!'])
        const text = w.findAll('.met-who text')[1]!.attributes()
        expect([text.x, text.y]).toEqual(['91', '15'])
        const own = w.findAll('.met-who rect')[2]!.attributes()
        expect(own).toMatchObject({ x: '116', y: '20', width: '10', height: '10', fill: '#123456' })
    })

    it('a click picks them out, a double-click goes to them, right-click has the menu', async () => {
        const w = met()
        const ann = w.find('.met-who')
        await ann.trigger('click', { detail: 1 })
        await ann.trigger('click', { detail: 2 })
        await ann.trigger('dblclick')
        await ann.trigger('contextmenu')
        expect(sent(w)).toEqual([{ kind: 'spot', id: 'ann' }, { kind: 'fly', id: 'ann' }])
        expect(w.emitted('menu')![0]![1]).toBe('ann')
        expect(w.emitted('go')).toBeUndefined()
    })

    it('pointing says how often they met anyone, and swells their dot; leaving clears both', async () => {
        const w = met()
        await w.find('.met-who').trigger('mouseenter')
        await w.find('.met-who').trigger('mouseleave')
        expect(readouts(w)).toEqual([`Ann: 3 events with someone else shown${WHO_TIP}`, ''])
        expect(sent(w)).toEqual([{ kind: 'hover', id: 'ann' }, { kind: 'hover', id: null }])
        const one = met()
        await one.findAll('.met-who')[2]!.trigger('mouseenter')
        expect(readouts(one)[0]).toMatch(/^Sixteen letters!: 1 event with/)
    })

    it('with someone picked out the rest step back; the one picked out and the one pointed at stand out', () => {
        const w = met({ state: { spotlight: 'ann', hover: 'ben' } })
        expect(w.findAll('.met-who').map(g => g.classes().filter(c => c !== 'met-who'))).toEqual([['lit'], ['lit'], ['dim']])
    })
})

describe('ChartMet — who met whom', () => {
    it('a square each way per two, darker the more often; the line above says how often', async () => {
        const w = met()
        expect(w.findAll('.met-cell')).toHaveLength(4)
        expect(cell(w, 1, 0)!.attributes()).toMatchObject({ width: '9', height: '9' })
        expect(Number(cell(w, 1, 0)!.attributes('fill-opacity'))).toBeCloseTo(0.6)
        expect(Number(cell(w, 0, 1)!.attributes('fill-opacity'))).toBeCloseTo(0.6)
        expect(cell(w, 2, 0)!.attributes('fill-opacity')).toBe('1')
        await cell(w, 0, 2)!.trigger('mouseenter')
        await cell(w, 0, 2)!.trigger('mouseleave')
        expect(readouts(w)).toEqual(['Ann & Sixteen letters!: 4 events together — click for how far apart they were', ''])
        expect(cell(w, 2, 1)).toBeUndefined()
    })

    it("a click measures from the row's person to the column's", async () => {
        const w = met()
        await cell(w, 1, 0)!.trigger('click')
        await cell(w, 0, 1)!.trigger('click')
        expect(w.emitted('go')).toEqual([['apart', { a: 'ann', b: 'ben' }], ['apart', { a: 'ben', b: 'ann' }]])
        expect(sent(w)).toEqual([])
    })

    it('one meeting is still a square that shows, and is one event', async () => {
        const w = met({ chart: { ...CHART, pairs: [[0, 1, 1]] } })
        expect(w.find('.met-cell').attributes('fill-opacity')).toBe('1')
        await w.find('.met-cell').trigger('mouseenter')
        expect(readouts(w)[0]).toMatch(/^Ann & Bartholomew Longname: 1 event together/)
    })
})

describe('ChartMet — the best-connected first', () => {
    it('as many as fit, the rest on asking, and only the meetings between those shown', async () => {
        const w = met({ chart: crowd(30, [[0, 25, 1], [0, 26, 1]]) })
        expect(w.findAll('.met-who')).toHaveLength(26)
        expect(w.find('svg').attributes()).toMatchObject({ width: '356', height: '260' })
        expect(w.findAll('.met-cell')).toHaveLength(2)
        expect(w.find('.chart-more').text()).toBe('+4 more people')
        await w.find('.chart-more').trigger('click')
        expect(w.emitted('update:all')).toEqual([[true]])
        expect(w.findAll('.met-who')).toHaveLength(30)
        expect(w.findAll('.met-cell')).toHaveLength(4)
        expect(w.find('.chart-more').exists()).toBe(false)
    })

    it('one more is a person; everyone asked for already shows them all', () => {
        expect(met({ chart: crowd(27) }).find('.chart-more').text()).toBe('+1 more person')
        expect(met({ chart: crowd(26) }).find('.chart-more').exists()).toBe(false)
        const all = met({ chart: crowd(30), all: true })
        expect(all.findAll('.met-who')).toHaveLength(30)
        expect(all.find('.chart-more').exists()).toBe(false)
    })
})
