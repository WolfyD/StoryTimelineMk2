/**
 * The cast window's chart tabs (`useCastChartTabs`): which charts have a tab, the one up and what it asks
 * the map, the zoom steps, a click through to another chart, and the flyout that picks the tabs. The
 * page's own tests (MapCastApp.test.ts) prove the strip, the keys and the messages reach it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'
import type { CastCommand, CastState, ChartId, ChartState } from '@/utils/mapCast'

const m = vi.hoisted(() => ({ keepOnScreen: vi.fn() }))
vi.mock('@/utils/modal', async importOriginal => ({ ...(await importOriginal<object>()), keepOnScreen: m.keepOnScreen }))

import { CHARTS, CHART_HELP, TIMED_HELP, useCastChartTabs } from '@/composables/useCastChartTabs'

let scope: EffectScope | undefined
const sent: CastCommand[] = []
const failed = vi.fn()
const clock = (at: number, from: number | null = null) => ({ state: { clock: { at, from, text: '' } } as CastState })

function tabs(stored?: string) {
    if (stored !== undefined) localStorage.setItem('mapCastCharts', stored)
    const state = ref<CastState | null>(null)
    scope = effectScope()
    const t = scope.run(() => useCastChartTabs({ state, send: c => sent.push(c), failed }))!
    return { ...t, state }
}
const tabSent = () => sent.filter(c => c.kind === 'tab')
const last = () => tabSent().at(-1)
const chartFor = (chart: ChartId) => ({ kind: 'chart', chart } as unknown as ChartState)

beforeEach(() => {
    localStorage.clear()
    sent.length = 0
    failed.mockClear()
    m.keepOnScreen.mockClear()
})
afterEach(() => scope?.stop())

describe('useCastChartTabs — the catalogue', () => {
    it('every chart says how to read it, with an example', () => {
        expect(CHARTS.map(c => c.id)).toEqual(['story', 'strips', 'heat', 'tables', 'met', 'crowd', 'apart', 'weave', 'sankey'])
        for (const c of CHARTS) {
            expect(c.label && c.about && c.icon).toBeTruthy()
            expect(CHART_HELP[c.id].how.length).toBeGreaterThan(40)
            expect(CHART_HELP[c.id].eg.length).toBeGreaterThan(20)
        }
        expect(TIMED_HELP).toContain('Escape goes back one step')
    })
})

describe('useCastChartTabs — which charts have a tab', () => {
    it('the Storyline alone the first time, and sends nothing until the reader does something', async () => {
        const t = tabs()
        await nextTick()
        expect(t.openCharts.value).toEqual(['story'])
        expect(t.shownCharts.value.map(c => c.label)).toEqual(['Storyline'])
        expect(t.tab.value).toBe('people')
        expect(t.chartInfo.value).toBeUndefined()
        expect(sent).toEqual([])
    })

    it('reads what this machine kept, in the strip\'s own order, and drops what it does not know', () => {
        expect(tabs('["sankey","tables","nope"]').openCharts.value).toEqual(['tables', 'sankey'])
        scope!.stop()
        expect(tabs('{"story":1}').openCharts.value).toEqual([])
        expect(failed).not.toHaveBeenCalled()
    })

    it('a kept list it cannot read says so and keeps the Storyline', () => {
        const t = tabs('{oops')
        expect(t.openCharts.value).toEqual(['story'])
        expect(failed).toHaveBeenCalledWith('Could not read which charts had a tab', expect.any(SyntaxError))
    })

    it('ticking adds a tab in its own place and keeps it; unticking takes it away', async () => {
        const t = tabs('["met"]')
        t.toggleChart('story')
        await nextTick()
        expect(t.openCharts.value).toEqual(['story', 'met'])
        expect(localStorage.getItem('mapCastCharts')).toBe('["story","met"]')
        t.toggleChart('met')
        await nextTick()
        expect(localStorage.getItem('mapCastCharts')).toBe('["story"]')
    })

    it('taking away the tab that is up goes back to People; another one leaves it up', async () => {
        const t = tabs('["story","met"]')
        t.tab.value = 'met'
        t.toggleChart('story')
        expect(t.tab.value).toBe('met')
        t.toggleChart('met')
        expect(t.tab.value).toBe('people')
    })

    it('the flyout opens under its button, and is kept on screen once drawn', async () => {
        const t = tabs()
        const button = { getBoundingClientRect: () => ({ left: 30, bottom: 70 }) }
        t.openPick({ currentTarget: button } as unknown as MouseEvent)
        expect(t.pickAt.value).toEqual({ x: 30, y: 72 })
        expect(m.keepOnScreen).not.toHaveBeenCalled()
        const el = document.createElement('div')
        t.pickEl.value = el
        await nextTick()
        expect(m.keepOnScreen).toHaveBeenCalledWith(el, { x: 30, y: 72 })
    })

    it('a flyout closed before it was drawn is not placed', async () => {
        const t = tabs()
        t.openPick({ currentTarget: { getBoundingClientRect: () => ({ left: 0, bottom: 0 }) } } as unknown as MouseEvent)
        t.pickAt.value = null
        await nextTick()
        expect(m.keepOnScreen).not.toHaveBeenCalled()
    })
})

describe('useCastChartTabs — the tab that is up', () => {
    it('tells the map which tab is up; People asks nothing, a chart asks about all of it', async () => {
        const t = tabs()
        t.tab.value = 'story'
        await nextTick()
        expect(t.chartInfo.value?.label).toBe('Storyline')
        t.tab.value = 'people'
        await nextTick()
        expect(tabSent()).toEqual([{ kind: 'tab', tab: 'story', ask: {} }, { kind: 'tab', tab: 'people', ask: undefined }])
    })

    it('shows a chart only for the tab still up, and lets it go when the tab changes', async () => {
        const t = tabs('["story","met"]')
        t.tab.value = 'story'
        await nextTick()
        t.take(chartFor('met'))
        expect(t.chart.value).toBeNull()
        t.take(chartFor('story'))
        expect(t.chart.value).toEqual(chartFor('story'))
        // A zoom is a new ask of the same chart: the old one stays up until the new one comes.
        t.zooms.value.push({ from: 1, to: 2 })
        await nextTick()
        expect(t.chart.value).toEqual(chartFor('story'))
        t.tab.value = 'met'
        await nextTick()
        expect(t.chart.value).toBeNull()
    })

    it('a chart asking about a place or two people is passed on, and kept for that chart', async () => {
        const t = tabs('["crowd","apart"]')
        t.ask({ place: 'mill' })
        await nextTick()
        expect(sent).toEqual([])
        t.tab.value = 'crowd'
        await nextTick()
        t.ask({ place: 'mill' })
        expect(last()).toEqual({ kind: 'tab', tab: 'crowd', ask: { place: 'mill' } })
        t.tab.value = 'apart'
        await nextTick()
        expect(last()).toEqual({ kind: 'tab', tab: 'apart', ask: {} })
        t.tab.value = 'crowd'
        await nextTick()
        expect(last()).toEqual({ kind: 'tab', tab: 'crowd', ask: { place: 'mill' } })
    })
})

describe('useCastChartTabs — zooming', () => {
    it('each zoom is asked for with what the chart asked; Zoom out goes back one, then to all of it', async () => {
        const t = tabs('["crowd"]')
        t.tab.value = 'crowd'
        await nextTick()
        t.ask({ place: 'mill' })
        t.zooms.value.push({ from: 10, to: 90 })
        await nextTick()
        t.zooms.value.push({ from: 20, to: 30 })
        await nextTick()
        expect(t.zoom.value).toEqual({ from: 20, to: 30 })
        expect(last()).toEqual({ kind: 'tab', tab: 'crowd', ask: { place: 'mill', from: 20, to: 30 } })
        t.zooms.value.pop()
        await nextTick()
        expect(last()).toEqual({ kind: 'tab', tab: 'crowd', ask: { place: 'mill', from: 10, to: 90 } })
        t.zooms.value.pop()
        await nextTick()
        expect(t.zoom.value).toBeNull()
        expect(last()).toEqual({ kind: 'tab', tab: 'crowd', ask: { place: 'mill' } })
    })

    it('a chart over all the map has open is not asked about a zoom', async () => {
        const t = tabs('["story","tables"]')
        t.tab.value = 'story'
        await nextTick()
        t.zooms.value.push({ from: 10, to: 90 })
        await nextTick()
        t.tab.value = 'tables'
        await nextTick()
        expect(last()).toEqual({ kind: 'tab', tab: 'tables', ask: {} })
    })

    it('Escape backs out one zoom of a time chart, and only there', async () => {
        const t = tabs('["story","tables"]')
        expect(t.unzoom()).toBe(false)
        t.zooms.value.push({ from: 10, to: 90 }, { from: 20, to: 30 })
        expect(t.unzoom()).toBe(false)
        t.tab.value = 'tables'
        expect(t.unzoom()).toBe(false)
        t.tab.value = 'story'
        expect(t.unzoom()).toBe(true)
        expect(t.zooms.value).toEqual([{ from: 10, to: 90 }])
        t.unzoom()
        expect(t.unzoom()).toBe(false)
    })

    it('a new range on the map, or the range closing, undoes the zoom; the clock moving alone does not', async () => {
        const t = tabs()
        const zoomIn = async () => { t.zooms.value = [{ from: 1, to: 2 }]; await nextTick() }
        t.state.value = clock(100).state
        await zoomIn()
        t.state.value = clock(150).state
        await nextTick()
        expect(t.zooms.value).toHaveLength(1)
        t.state.value = clock(150, 40).state
        await nextTick()
        expect(t.zooms.value).toEqual([])
        await zoomIn()
        t.state.value = clock(150, 40).state
        await nextTick()
        expect(t.zooms.value).toHaveLength(1)
        t.state.value = clock(160, 40).state
        await nextTick()
        expect(t.zooms.value).toEqual([])
        await zoomIn()
        t.state.value = clock(160, 50).state
        await nextTick()
        expect(t.zooms.value).toEqual([])
        await zoomIn()
        t.state.value = clock(160).state
        await nextTick()
        expect(t.zooms.value).toEqual([])
    })
})

describe('useCastChartTabs — a click through to another chart', () => {
    it('opens that chart on what was clicked, adding its tab if it had none', async () => {
        const t = tabs('["story"]')
        t.tab.value = 'story'
        t.go('apart', { a: 'ada', b: 'bo' })
        await nextTick()
        expect(t.tab.value).toBe('apart')
        expect(t.openCharts.value).toEqual(['story', 'apart'])
        expect(last()).toEqual({ kind: 'tab', tab: 'apart', ask: { a: 'ada', b: 'bo' } })
        t.go('story', { place: 'mill' })
        expect(t.openCharts.value).toEqual(['story', 'apart'])
    })

    it('from a time chart keeps the zoom; from a chart over everything starts at all of it', async () => {
        const t = tabs('["story","crowd","tables"]')
        t.tab.value = 'story'
        t.zooms.value.push({ from: 10, to: 90 })
        t.go('crowd', { place: 'mill' })
        await nextTick()
        expect(last()).toEqual({ kind: 'tab', tab: 'crowd', ask: { place: 'mill', from: 10, to: 90 } })
        t.tab.value = 'tables'
        await nextTick()
        t.go('crowd', { place: 'keep' })
        await nextTick()
        expect(t.zooms.value).toEqual([])
        expect(last()).toEqual({ kind: 'tab', tab: 'crowd', ask: { place: 'keep' } })
    })

    it('from People, keeps the zoom it had', () => {
        const t = tabs('["crowd"]')
        t.zooms.value.push({ from: 10, to: 90 })
        t.go('crowd', { place: 'mill' })
        expect(t.zooms.value).toHaveLength(1)
    })
})
