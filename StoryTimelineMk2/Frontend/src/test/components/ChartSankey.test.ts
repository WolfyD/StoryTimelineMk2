/**
 * The roads travelled (`ChartSankey`): where journeys set off from and arrived, a band per road, and a
 * place's own chart from its name. CastCharts.test.ts proves the Flows tab shows it; the layout itself is
 * mapCharts.test.ts's.
 */
import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ChartSankey from '@/components/ChartSankey.vue'
import { PLACE_TIP } from '@/composables/useChartPeople'
import type { ChartState } from '@/utils/mapCast'

// A place's colour is a hashed hsl, which jsdom drops; fixed ones show which place it was asked for.
vi.mock('@/utils/relationsGraph', () => ({ categoryColor: (id: string) => ({ ash: '#111111', bel: '#222222', cor: '#333333' })[id] ?? '#000000' }))

type Sankey = Extract<ChartState, { chart: 'sankey' }>

const CHART = {
    kind: 'chart', chart: 'sankey', lo: 0, hi: 100, ticks: [],
    places: [{ id: 'ash', name: 'Ashvale' }, { id: 'bel', name: 'Belmoor' }, { id: 'cor', name: 'Corrin' }],
    links: [{ from: 'ash', to: 'bel', trips: 3, people: 2 }, { from: 'bel', to: 'cor', trips: 1, people: 1 }],
} as Sankey
const roads = (n: number) =>
    ({ ...CHART, places: [], links: Array.from({ length: n }, (_, i) => ({ from: `a${i}`, to: `b${i}`, trips: 1, people: 1 })) }) as Sankey

function sankey(o: { chart?: Sankey; all?: boolean } = {}) {
    return mount(ChartSankey, { props: { chart: o.chart ?? CHART, ...(o.all ? { all: true } : {}) } })
}
type W = ReturnType<typeof sankey>
const side = (w: W, k: number) => w.findAll('.sankey-side')[k]!.findAll('.sankey-node')
const readouts = (w: W) => (w.emitted('update:readout') ?? []).map(e => e[0])

describe('ChartSankey — the places', () => {
    it('set off from on the left, arrived at on the right, the busiest at the top, each in its colour', () => {
        const w = sankey()
        expect(w.find('.sankey-head').text()).toBe('Set off fromArrived at')
        expect(side(w, 0).map(n => n.text())).toEqual(['Ashvale', 'Belmoor'])
        expect(side(w, 1).map(n => n.text())).toEqual(['Belmoor', 'Corrin'])
        expect(w.findAll('.sankey-side')[1]!.classes()).toContain('right')
        // Six pixels a journey, none shorter than its name, five between two.
        expect(side(w, 0).map(n => n.attributes('style'))).toEqual([
            'top: 0px; height: 18px; line-height: 18px; border-color: #111111;',
            'top: 23px; height: 14px; line-height: 14px; border-color: #222222;',
        ])
        expect(w.findAll('.sankey-side').map(s => s.attributes('style'))).toEqual(['height: 37px;', 'height: 37px;'])
    })

    it('a place opens its own chart, and pointing at it says so', async () => {
        const w = sankey()
        await side(w, 0)[0]!.trigger('click')
        await side(w, 1)[1]!.trigger('click')
        expect(w.emitted('go')).toEqual([['crowd', { place: 'ash' }], ['crowd', { place: 'cor' }]])
        await side(w, 1)[1]!.trigger('mouseenter')
        await side(w, 1)[1]!.trigger('mouseleave')
        await side(w, 0)[1]!.trigger('mouseenter')
        expect(readouts(w)).toEqual([`Corrin${PLACE_TIP}`, '', `Belmoor${PLACE_TIP}`])
    })

    it('a place the map did not name is a blank, not a crash', () => {
        const w = sankey({ chart: { ...CHART, places: [] } })
        expect(side(w, 0).map(n => n.text())).toEqual(['', ''])
    })
})

describe('ChartSankey — the roads', () => {
    it('a band per road, as thick as its journeys, in the colour it set off from', async () => {
        const w = sankey()
        expect(w.find('.sankey-bands').attributes()).toMatchObject({ viewBox: '0 0 1000 37', style: 'height: 37px;' })
        const [a, b] = w.findAll('.sankey-bands path').map(p => p.attributes())
        expect(a).toMatchObject({ d: 'M0 9.0C500 9.0 500 9.0 1000 9.0', stroke: '#111111', 'stroke-width': '18' })
        expect(b).toMatchObject({ d: 'M0 30.0C500 30.0 500 30.0 1000 30.0', stroke: '#222222', 'stroke-width': '6' })
        await w.findAll('.sankey-bands path')[0]!.trigger('mouseenter')
        await w.findAll('.sankey-bands path')[0]!.trigger('mouseleave')
        await w.findAll('.sankey-bands path')[1]!.trigger('mouseenter')
        expect(readouts(w)).toEqual(['Ashvale → Belmoor: 3 journeys by 2 people', '', 'Belmoor → Corrin: 1 journey by 1 person'])
    })

    it('a road bends from where it set off to where it arrived', () => {
        const w = sankey({ chart: { ...CHART, links: [{ from: 'ash', to: 'bel', trips: 3, people: 1 }, { from: 'ash', to: 'cor', trips: 1, people: 1 }] } })
        expect(w.findAll('.sankey-bands path')[1]!.attributes('d')).toBe('M0 21.0C500 21.0 500 30.0 1000 30.0')
    })

    it('a road among far busier ones is still a hairline', () => {
        const w = sankey({ chart: { ...CHART, links: [{ from: 'ash', to: 'bel', trips: 800, people: 1 }, { from: 'bel', to: 'cor', trips: 1, people: 1 }] } })
        expect(w.findAll('.sankey-bands path').map(p => p.attributes('stroke-width'))).toEqual(['160', '1'])
    })

    it('the busiest thirty, the quieter on asking; all asked for shows them all', async () => {
        const w = sankey({ chart: roads(32) })
        expect(w.findAll('.sankey-bands path')).toHaveLength(30)
        expect(w.find('.chart-more').text()).toBe('+2 quieter roads')
        await w.find('.chart-more').trigger('click')
        expect(w.emitted('update:all')).toEqual([[true]])
        expect(w.findAll('.sankey-bands path')).toHaveLength(32)
        expect(w.find('.chart-more').exists()).toBe(false)
        expect(sankey({ chart: roads(31) }).find('.chart-more').text()).toBe('+1 quieter road')
        expect(sankey({ chart: roads(30) }).find('.chart-more').exists()).toBe(false)
        expect(sankey({ chart: roads(32), all: true }).findAll('.sankey-bands path')).toHaveLength(32)
    })
})
