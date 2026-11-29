/**
 * The cast window's chart tabs: which charts have a tab (per machine), the one up and what it asks the
 * map about — a place, two people, a stretch of time zoomed into — and the flyout that picks the tabs.
 * The map works a chart out only while its tab is up, so every change of tab or ask is sent at once.
 */
import { computed, nextTick, ref, watch, type Component, type Ref } from 'vue'
import {
    PhArrowsLeftRight, PhChartBarHorizontal, PhFlowArrow, PhGridNine, PhHandshake, PhMapPinArea, PhRows, PhTable, PhWaveSine,
} from '@phosphor-icons/vue'
import { keepOnScreen } from '@/utils/modal'
import { isTimed, type CastCommand, type CastState, type ChartAsk, type ChartId, type ChartState } from '@/utils/mapCast'

export const CHARTS: { id: ChartId; label: string; icon: Component; about: string }[] = [
    { id: 'story', label: 'Storyline', icon: PhRows, about: 'Every place on this map as a row, and each person a line moving between them' },
    { id: 'strips', label: 'Life strips', icon: PhChartBarHorizontal, about: 'A bar per person across time, coloured by where they were' },
    { id: 'heat', label: 'Busy places', icon: PhGridNine, about: 'How many people were at each place, slice by slice of time' },
    { id: 'tables', label: 'Tables', icon: PhTable, about: "Each person's and each place's numbers, sortable" },
    { id: 'met', label: 'Who met whom', icon: PhHandshake, about: 'How often each two were at the same event' },
    { id: 'crowd', label: 'At one place', icon: PhMapPinArea, about: 'One place: how busy it was, and who was there when' },
    { id: 'apart', label: 'How far apart', icon: PhArrowsLeftRight, about: 'The distance between two people over time' },
    { id: 'weave', label: 'Weave', icon: PhWaveSine, about: 'Each person a thread; threads in one band are at one place together' },
    { id: 'sankey', label: 'Flows', icon: PhFlowArrow, about: 'Journeys from place to place, as thick as they were travelled' },
]
/** What "How to read this" says under each chart, with a made-up story to show it. */
export const CHART_HELP: Record<ChartId, { how: string; eg: string }> = {
    story: {
        how: 'Each row is a place, top to bottom as they lie on the map. Each person is a line: it runs along a row while they stay, '
            + 'and jumps to another row when they travel. Lines side by side in one row are people there together. '
            + "Click a line or a name to pick that person out, or a place's name to open At one place.",
        eg: "Ada's line runs along the Mill's row from 1203 to 1210, then drops to the Harbour's, where Bo's line joins it.",
    },
    strips: {
        how: 'One strip per person, with time running left to right. Each bar is a stay, coloured by the place; grey is '
            + 'somewhere off this map, and a gap is time on the road. Click a bar to open At one place for that place.',
        eg: "Ada's strip is blue for the Mill until 1210, breaks for the journey, then turns green for the Harbour.",
    },
    heat: {
        how: 'Each row is a place, the busiest at the top, with time running left to right. The brighter a square, the more '
            + 'people were there in that slice of time; point at one for the count and the dates. '
            + "Click a place's name to open At one place.",
        eg: "The Harbour's row is brightest around 1205, when six of the people on the map were there.",
    },
    tables: {
        how: 'The numbers for each person, or each place, over the story, or the range while one is open. Click a heading '
            + 'to sort by it, and again to turn the order round. Click a person to pick them out, or a place to open At one place.',
        eg: 'Sort People by Distance, and Ada comes top with 1,200 miles travelled.',
    },
    met: {
        how: 'Everyone on the map is both a row and a column. A lit square means those two were at the same event at least '
            + 'once, and the brighter, the more often. Read along a row for everyone that person met. '
            + 'Click a square to see how far apart those two were over time.',
        eg: "Ada's row lights up under Bo and Cy, brightest under Bo: Ada met both, and Bo far more often.",
    },
    crowd: {
        how: 'One place, chosen at the top: the busiest, unless you pick another. The bars along the top show how many people '
            + "were there in each slice of time, and below them are each person's visits. Visits that overlap are people there together.",
        eg: "The Mill is busiest around 1206, when Ada's and Bo's visits overlap for two years.",
    },
    apart: {
        how: "Pick two people at the top. The line is the distance between them over time, in the map's own units: high is far "
            + 'apart, and it drops to zero where they are in the same place. A gap means one of them was off this map. '
            + 'Point along the line to read the distance on any date.',
        eg: 'Ada and Bo start 300 miles apart, and the line falls to 0 in 1205 when both reach the Harbour.',
    },
    weave: {
        how: 'Each person is a thread, with time running left to right. Threads inside one shaded band are people at the '
            + "same place, and the place's name is written where its band starts. How high a band sits means nothing: "
            + 'places move up and down to keep the threads from crossing. A thread that bends into another band is someone '
            + 'travelling. Point along a thread to read where that person was; click it or a name to pick them out.',
        eg: "Ada's and Bo's threads run together in the Mill's band from 1200 to 1205, then Bo's bends away into the Harbour's.",
    },
    sankey: {
        how: 'Where people set off from is on the left, and where they arrived on the right. Each band is the journeys between '
            + 'two places, as thick as there were journeys. Point at a band for the numbers; click a place to open At one place.',
        eg: 'A thick band from the Mill to the Harbour: 12 journeys, made by 5 people.',
    },
}
export const TIMED_HELP = "Over the whole story, a click on the chart moves the map's clock to that moment. "
    + 'Drag across the chart to zoom in on a stretch of time; Zoom out, at the top, or Escape goes back one step.'

const CHARTS_KEY = 'mapCastCharts'

export function useCastChartTabs(o: {
    /** What the map last said: a new range on it undoes the zoom. */
    state: Ref<CastState | null>
    send: (command: CastCommand) => void
    /** Says what went wrong, in the window and the log. */
    failed: (what: string, ex: unknown) => void
}) {
    const { state, send, failed } = o

    const tab = ref<'people' | ChartId>('people')
    /** The chart whose tab is up, sent by the map only while it is. */
    const chart = ref<ChartState | null>(null)
    /** What each chart was last asked about, for as long as the window is open. */
    const asks: Partial<Record<ChartId, ChartAsk>> = {}
    /** Each stretch the time charts were zoomed into, one set for all of them, so Zoom out goes back one. */
    const zooms = ref<{ from: number; to: number }[]>([])
    /** The stretch they are in now; null is all the map has open. */
    const zoom = computed(() => zooms.value.at(-1) ?? null)
    /** The tab that is up and what it asks: the map works a chart out only while someone is looking at it. */
    function sendTab() {
        const t = tab.value
        send({ kind: 'tab', tab: t, ask: t === 'people' ? undefined : { ...asks[t], ...(isTimed(t) ? zoom.value : null) } })
    }
    watch([tab, zoom], ([t], [was]) => {
        if (t !== was) chart.value = null
        sendTab()
    })
    // A zoom is into the story or the range it was dragged across: a different one is all of it again.
    watch(() => {
        const c = state.value?.clock
        return c?.from == null ? 'whole' : `${c.from}-${c.at}`
    }, () => { zooms.value = [] })
    /** A chart asked about a different place, or a different two people. */
    function ask(a: ChartAsk) {
        const t = tab.value
        if (t === 'people') return
        asks[t] = a
        sendTab()
    }
    /** A chart the map sent; one for the tab before last is too late to show. */
    function take(c: ChartState) {
        if (c.chart === tab.value) chart.value = c
    }
    /** Escape on a time chart zoomed in: back one step. False when there is nothing to back out of. */
    function unzoom() {
        if (!zooms.value.length || tab.value === 'people' || !isTimed(tab.value)) return false
        zooms.value.pop()
        return true
    }

    function loadCharts(): ChartId[] {
        try {
            const ids: unknown = JSON.parse(localStorage.getItem(CHARTS_KEY) ?? '["story"]')
            return CHARTS.map(c => c.id).filter(id => Array.isArray(ids) && ids.includes(id))
        } catch (ex) {
            failed('Could not read which charts had a tab', ex)
            return ['story']
        }
    }

    const openCharts = ref<ChartId[]>(loadCharts())
    watch(openCharts, ids => localStorage.setItem(CHARTS_KEY, JSON.stringify(ids)))
    const shownCharts = computed(() => CHARTS.filter(c => openCharts.value.includes(c.id)))
    const chartInfo = computed(() => CHARTS.find(c => c.id === tab.value))

    /** A tab on or off; its place in the strip is always the same. Taking away the tab that is up goes back to People. */
    function toggleChart(id: ChartId) {
        const on = openCharts.value.includes(id)
        openCharts.value = CHARTS.map(c => c.id).filter(c => (c === id ? !on : openCharts.value.includes(c)))
        if (on && tab.value === id) tab.value = 'people'
    }

    /** A click on something another chart says more about: that chart, about it, its tab added if need be. */
    function go(t: ChartId, a: ChartAsk) {
        // Tables, who met whom and flows are over all the map has open, and so is the chart they lead to.
        if (tab.value !== 'people' && !isTimed(tab.value)) zooms.value = []
        if (!openCharts.value.includes(t)) toggleChart(t)
        asks[t] = a
        tab.value = t
    }

    /** The flyout that picks which charts have a tab. */
    const pickAt = ref<{ x: number; y: number } | null>(null)
    const pickEl = ref<HTMLElement | null>(null)

    function openPick(e: MouseEvent) {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
        pickAt.value = { x: r.left, y: r.bottom + 2 }
        void nextTick(() => pickAt.value && keepOnScreen(pickEl.value, pickAt.value))
    }

    return {
        tab, chart, zooms, zoom, ask, take, unzoom, go, openCharts, shownCharts, chartInfo, toggleChart, pickAt, pickEl, openPick,
    }
}
