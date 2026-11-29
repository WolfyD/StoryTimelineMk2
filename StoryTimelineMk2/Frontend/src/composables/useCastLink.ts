/**
 * The map's side of the line to its *Who is where* window: whether there is a window to talk to, how often
 * it hears what changed, the chart it has up, and the hello and goodbye that open and close the line.
 *
 * What the window is told is the page's to build (`snapshot`, `chartJob`), and what it asks for the page's
 * to do (`command`): this only decides when, and whether anyone is listening.
 */
import { ref, computed, watch, onScopeDispose, type Ref } from 'vue'
import { BackendAPI, type BridgeMessage } from '@/bridge/api'
import { buildChart, type ChartJob, type ChartWords } from '@/utils/mapCharts'
import type { CastCommand, CastState, ChartAsk, ChartId, ChartState } from '@/utils/mapCast'

/** How often the window hears about a running clock: a list re-sorting itself every frame is noise. */
export const CAST_SEND_MS = 150

/** What the window asks of the map itself — every command but the two the line answers on its own. */
export type MapCastCommand = Exclude<CastCommand, { kind: 'hello' } | { kind: 'tab' }>

export function useCastLink(o: {
    timelineId: number
    /** The clock is on: the window comes and goes with it. */
    timeOn: Ref<boolean>
    /** A hand is on the scrubber: no chart is worked out until it lets go. */
    holding: Ref<boolean>
    /** Whether there is anybody to list. Nobody is no reason for a window. */
    hasCast: () => boolean
    /** Everything the window shows, as it stands. Built when it is sent, never kept. */
    snapshot: () => CastState
    /** What the open chart is worked out from, or null while it cannot be. */
    chartJob: (id: ChartId, ask: ChartAsk) => ChartJob | null
    chartWords: ChartWords
    command: (m: MapCastCommand) => void
    /** The window has gone: whatever it was pointing at is not pointed at any more. */
    closed: () => void
    say: (text: string, ms?: number) => void
    failed: (what: string, ex: unknown) => void
}) {
    /** The chart tab the window has up: nobody looking, nothing worked out. */
    const chartOpen = ref<ChartId | null>(null)
    /** What that chart was asked about beyond the cast: a place, or two people. */
    const chartAsk = ref<ChartAsk>({})
    /**
     * A computed of the inputs only, like `summaryJob`: the chart itself waits for the send, so a playing
     * clock does not work it out on every frame.
     */
    const chartJob = computed(() => (chartOpen.value ? o.chartJob(chartOpen.value, chartAsk.value) : null))

    let castTimer = 0
    let chartTimer = 0
    /**
     * Whether there is a window to talk to: its hello says it is, the host says when it closes. The
     * snapshot goes to every open page, so a clock playing with nobody listening is not worth sending.
     */
    let castOpen = false
    /** Closed by the reader while the clock ran, so turning the clock on stops opening it. Until it says hello again. */
    let castDismissed = false
    /** Whether the chart in the window is for a range the handles have since left. */
    let chartStale = false

    function sendCast() {
        window.clearTimeout(castTimer)
        castTimer = 0
        if (!castOpen) return
        BackendAPI.MapCast(o.snapshot()).catch(ex => o.failed('Could not update the cast window', ex))
    }

    /** Trailing: whatever changed in the meantime goes out with the one send. */
    function queueCast() {
        if (castOpen && !castTimer) castTimer = window.setTimeout(sendCast, CAST_SEND_MS)
    }

    /** As often as the list at most, and not at all while the handles are held — see `queueSummary`. */
    function queueChart() {
        if (o.holding.value) {
            chartStale = true
            return
        }
        if (!chartTimer) chartTimer = window.setTimeout(sendChart, CAST_SEND_MS)
    }

    function sendChart() {
        window.clearTimeout(chartTimer)
        chartTimer = 0
        const job = chartJob.value
        if (!job || !castOpen) return
        // A hand came down on the scrubber while this one was waiting to go.
        if (o.holding.value) return queueChart()
        let chart: ChartState
        try {
            chart = buildChart(job, o.chartWords)
        } catch (ex) {
            return o.failed('Could not work the chart out', ex)
        }
        BackendAPI.MapCast(chart).catch(ex => o.failed('Could not send the chart to the cast window', ex))
    }

    watch(chartJob, queueChart)
    watch(o.holding, held => {
        if (held || !chartStale) return
        chartStale = false
        queueChart()
    })

    function onCastMessage(data: BridgeMessage) {
        // A window shut with a name under the pointer never says it left.
        if (data?.action === 'MapCastClosed') {
            // Shut by hand with the clock still on: it stays shut until asked for, not back on the next toggle.
            if (o.timeOn.value) castDismissed = true
            castOpen = false
            chartOpen.value = null
            o.closed()
        }
        if (data?.action !== 'MapCast') return
        const m = data.payload as CastCommand | CastState | ChartState
        if (!m) return
        switch (m.kind) {
            // A window just opened starts on its people tab.
            case 'hello': castOpen = true; castDismissed = false; chartOpen.value = null; sendCast(); break
            case 'tab':
                chartOpen.value = m.tab === 'people' ? null : m.tab
                chartAsk.value = m.ask ?? {}
                break
            // What the map sends out comes back to every page, this one too.
            case 'state': case 'chart': break
            default: o.command(m)
        }
    }

    function openCastWindow(activate: boolean) {
        BackendAPI.OpenMapCastWindow(o.timelineId, activate)
            .then(r => {
                // In a browser, opened with no click behind it: pop-ups need one.
                if (r?.status === 'blocked') o.say('The browser held back the Who is where window — the people button opens it.', 8000)
            })
            .catch(ex => o.failed('Could not open the cast window', ex))
    }

    watch(o.timeOn, on => {
        if (on) {
            if (o.hasCast() && !castDismissed) openCastWindow(false)
        } else {
            BackendAPI.CloseMapCastWindow().catch(ex => o.failed('Could not close the cast window', ex))
        }
    })

    onScopeDispose(() => {
        window.clearTimeout(castTimer)
        window.clearTimeout(chartTimer)
    })

    return { chartOpen, chartAsk, chartJob, sendCast, queueCast, onCastMessage, openCastWindow }
}
