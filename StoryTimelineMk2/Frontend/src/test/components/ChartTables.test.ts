/**
 * The cast window's tables (`ChartTables`): a row per person or place, every column sortable, and what a
 * click on a row does. CastCharts.test.ts proves the Tables tab shows it.
 */
import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ChartTables from '@/components/ChartTables.vue'
import { PhCaretDown, PhCaretUp } from '@phosphor-icons/vue'
import type { CastState, ChartState, PersonRow, PlaceRow } from '@/utils/mapCast'

// A place's colour is a hashed hsl, which jsdom drops; fixed ones show which place it was asked for.
vi.mock('@/utils/relationsGraph', () => ({ categoryColor: (id: string) => ({ mill: '#111111', ash: '#222222' })[id] ?? '#000000' }))

type Tables = Extract<ChartState, { chart: 'tables' }>

const person = (id: string, name: string, n: number, o: Partial<PersonRow> = {}): PersonRow => ({
    id, name, colour: '#123456', trips: n, places: n + 10, road: n * 2, roadText: `${n * 2} days`, distance: n * n, distanceText: `${n * n} mi`,
    first: n, firstText: `${n} AD`, last: 20 - n, lastText: `${20 - n} AD`, ...o,
})
const place = (id: string, name: string, n: number): PlaceRow => ({ id, name, people: n, visits: 10 - n, time: n * 4, timeText: `${n * 4} days`, most: n + 1 })
const CHART = {
    kind: 'chart', chart: 'tables', lo: 0, hi: 100, ticks: [],
    people: [person('ann', 'Ann', 1), person('ben', 'Ben', 5), person('cy', 'ava', 3)],
    places: [place('ash', 'Ashvale', 2), place('mill', 'Mill', 4)],
} as Tables

function tables(state: Partial<CastState> = {}, chart: Tables = CHART) {
    return mount(ChartTables, { props: { chart, state: { spotlight: null, hover: null, ...state } as CastState } })
}
type W = ReturnType<typeof tables>
const names = (w: W) => w.findAll('tbody tr').map(r => r.find('td').text())
const heads = (w: W) => w.findAll('th').map(t => t.text())
const sent = (w: W) => (w.emitted('send') ?? []).map(e => e[0])
const toPlaces = (w: W) => w.findAll('.chart-toggle')[1]!.trigger('click')

describe('ChartTables — people', () => {
    it('says how many of each, with People up; every column, in words where it has them', () => {
        const w = tables()
        expect(w.findAll('.chart-toggle').map(b => b.text())).toEqual(['People · 3', 'Places · 2'])
        expect(w.findAll('.chart-toggle')[0]!.classes()).toContain('on')
        expect(heads(w)).toEqual(['Name', 'Journeys', 'Places', 'On the road', 'Distance', 'First seen', 'Last seen'])
        expect(w.findAll('tbody tr')[0]!.findAll('td').map(t => t.text())).toEqual(['Ben', '5', '15', '10 days', '25 mi', '5 AD', '15 AD'])
        expect(w.find('tbody td').attributes('data-tip')).toBe('Ben')
        expect(w.find('.dot').attributes('style')).toContain('background: #123456')
    })

    it('the most travelled first; a header sorts by it, biggest first, again the other way; names A to Z', async () => {
        const w = tables()
        expect(names(w)).toEqual(['Ben', 'ava', 'Ann'])
        expect(w.findAll('th')[1]!.classes()).toContain('on')
        expect(w.findAll('th')[1]!.findComponent(PhCaretDown).exists()).toBe(true)
        expect(w.findAllComponents(PhCaretDown)).toHaveLength(1)
        expect(w.findAllComponents(PhCaretUp)).toHaveLength(0)
        await w.findAll('th')[1]!.trigger('click')
        expect(names(w)).toEqual(['Ann', 'ava', 'Ben'])
        expect(w.findAll('th')[1]!.findComponent(PhCaretUp).exists()).toBe(true)
        expect(w.findAllComponents(PhCaretUp)).toHaveLength(1)
        expect(w.findAllComponents(PhCaretDown)).toHaveLength(0)
        // Numbers as numbers: 25 over 9 over 1, not "9" over "25".
        await w.findAll('th')[4]!.trigger('click')
        expect(names(w)).toEqual(['Ben', 'ava', 'Ann'])
        await w.findAll('th')[6]!.trigger('click')
        expect(names(w)).toEqual(['Ann', 'ava', 'Ben'])
        expect(w.findAll('th.on').map(t => t.text())).toEqual(['Last seen'])
        // Names by letter whatever their case, A first; then Z first.
        await w.findAll('th')[0]!.trigger('click')
        expect(names(w)).toEqual(['Ann', 'ava', 'Ben'])
        await w.findAll('th')[0]!.trigger('click')
        expect(names(w)).toEqual(['Ben', 'ava', 'Ann'])
    })

    it('a column whose sum mixes units says so', () => {
        const tips = tables().findAll('th').map(t => t.attributes('data-tip'))
        expect(tips[4]).toContain('different units')
        expect(tips[1]).toBe('Sort by this')
    })

    it('a row picks them out, a double-click goes to them, right-click has the menu, pointing swells their dot', async () => {
        const w = tables()
        const ben = w.findAll('tbody tr')[0]!
        expect(ben.attributes('data-tip')).toContain('Pick them out')
        await ben.trigger('click', { detail: 1 })
        await ben.trigger('click', { detail: 2 })
        await ben.trigger('dblclick')
        await ben.trigger('mouseenter')
        await ben.trigger('mouseleave')
        await ben.trigger('contextmenu')
        expect(sent(w)).toEqual([{ kind: 'spot', id: 'ben' }, { kind: 'fly', id: 'ben' }, { kind: 'hover', id: 'ben' }, { kind: 'hover', id: null }])
        expect(w.emitted('menu')![0]![1]).toBe('ben')
        expect(w.emitted('go')).toBeUndefined()
    })

    it('the one picked out and the one pointed at are marked', () => {
        const w = tables({ spotlight: 'ann', hover: 'cy' })
        const row = (name: string) => w.findAll('tbody tr').find(r => r.find('td').text() === name)!
        expect(row('Ann').classes()).toEqual(['on'])
        expect(row('ava').classes()).toEqual(['hot'])
        expect(row('Ben').classes()).toEqual([])
    })
})

describe('ChartTables — places', () => {
    it('the busiest first, each in its place colour, every column, and a sort of its own', async () => {
        const w = tables()
        await w.findAll('th')[0]!.trigger('click')
        await toPlaces(w)
        expect(w.findAll('.chart-toggle')[1]!.classes()).toContain('on')
        expect(heads(w)).toEqual(['Place', 'People', 'Visits', 'Time there', 'Most at once'])
        expect(names(w)).toEqual(['Mill', 'Ashvale'])
        expect(w.findAll('tbody tr')[0]!.findAll('td').map(t => t.text())).toEqual(['Mill', '4', '6', '16 days', '5'])
        expect(w.findAll('th')[3]!.attributes('data-tip')).toContain('added up')
        expect(w.findAll('.dot').map(d => d.attributes('style'))).toEqual(['background: #111111;', 'background: #222222;'])
        await w.findAll('th')[4]!.trigger('click')
        expect(names(w)).toEqual(['Mill', 'Ashvale'])
        await w.findAll('th')[2]!.trigger('click')
        expect(names(w)).toEqual(['Ashvale', 'Mill'])
        // Each table keeps its own sort for when it comes back.
        await w.findAll('.chart-toggle')[0]!.trigger('click')
        expect(names(w)).toEqual(['Ann', 'ava', 'Ben'])
        await toPlaces(w)
        expect(names(w)).toEqual(['Ashvale', 'Mill'])
    })

    it("a row opens the place's chart, and does nothing else", async () => {
        const w = tables()
        await toPlaces(w)
        const mill = w.findAll('tbody tr')[0]!
        expect(mill.attributes('data-tip')).toBe('Click for who was there, and when')
        await mill.trigger('click', { detail: 1 })
        await mill.trigger('dblclick')
        await mill.trigger('mouseenter')
        await mill.trigger('mouseleave')
        await mill.trigger('contextmenu')
        expect(w.emitted('go')).toEqual([['crowd', { place: 'mill' }]])
        expect(sent(w)).toEqual([])
        expect(w.emitted('menu')).toBeUndefined()
    })
})

describe('ChartTables — empty', () => {
    it('says so for each table on its own', async () => {
        const w = tables({}, { ...CHART, people: [] })
        expect(w.find('.side-note').text()).toBe('Nobody shown turns up in this stretch of the story.')
        expect(w.find('table').exists()).toBe(false)
        await toPlaces(w)
        expect(w.find('.side-note').exists()).toBe(false)
        const v = tables({}, { ...CHART, places: [] })
        await toPlaces(v)
        expect(v.find('.side-note').text()).toBe('Nobody shown was at a place on this map.')
    })
})
