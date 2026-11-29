import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'
import { flushPromises } from '@vue/test-utils'

/**
 * The map's line to its Who is where window on its own: when the window is told things, the chart it has
 * up, and the hello and goodbye. The page test (MapApp.test.ts) covers what is in the messages.
 */

vi.mock('@/bridge/api', () => ({
    BackendAPI: { MapCast: vi.fn(), OpenMapCastWindow: vi.fn(), CloseMapCastWindow: vi.fn() },
}))
vi.mock('@/utils/mapCharts', () => ({ buildChart: vi.fn() }))

import { BackendAPI } from '@/bridge/api'
import { buildChart } from '@/utils/mapCharts'
import { CAST_SEND_MS, useCastLink } from '@/composables/useCastLink'

const api = vi.mocked(BackendAPI)
const build = vi.mocked(buildChart)
const scopes: EffectScope[] = []

function setup(o: { timeOn?: boolean; cast?: boolean } = {}) {
    const timeOn = ref(o.timeOn ?? false)
    const holding = ref(false)
    const hasJob = ref(true)
    let n = 0
    const calls = {
        command: vi.fn(), closed: vi.fn(), say: vi.fn(), failed: vi.fn(),
        snapshot: vi.fn(() => ({ kind: 'state', n: ++n }) as never),
    }
    const words = { date: String, long: String, leg: () => '' } as never
    const scope = effectScope()
    scopes.push(scope)
    const link = scope.run(() => useCastLink({
        timelineId: 7, timeOn, holding, hasCast: () => o.cast ?? true,
        snapshot: calls.snapshot,
        chartJob: (id, ask) => (hasJob.value ? ({ id, ask } as never) : null),
        chartWords: words,
        command: calls.command, closed: calls.closed, say: calls.say, failed: calls.failed,
    }))!
    const push = async (action: string, payload: unknown = null) => {
        link.onCastMessage({ action, payload } as never)
        await nextTick()
    }
    return { link, timeOn, holding, hasJob, calls, words, push, scope }
}

/** Everything sent to the window, by kind. */
const sent = (kind: string) => api.MapCast.mock.calls.map(c => c[0] as { kind: string }).filter(m => m.kind === kind)

beforeEach(() => {
    vi.useFakeTimers()
    api.MapCast.mockReset().mockResolvedValue(undefined as never)
    api.OpenMapCastWindow.mockReset().mockResolvedValue({ status: 'ok' })
    api.CloseMapCastWindow.mockReset().mockResolvedValue({ status: 'ok' })
    build.mockReset().mockImplementation(job => ({ kind: 'chart', job }) as never)
})
afterEach(() => {
    for (const s of scopes.splice(0)) s.stop()
    vi.useRealTimers()
})

describe('the state', () => {
    it('is not sent before the window has said hello', () => {
        const { link } = setup()
        link.queueCast()
        vi.advanceTimersByTime(CAST_SEND_MS * 3)
        expect(api.MapCast).not.toHaveBeenCalled()
    })

    it('a hello is answered at once with the whole state', async () => {
        const { push } = setup()
        await push('MapCast', { kind: 'hello' })
        expect(sent('state')).toEqual([{ kind: 'state', n: 1 }])
    })

    it('changes after that go out together, once, and as they stand when sent', async () => {
        const { link, push, calls } = setup()
        await push('MapCast', { kind: 'hello' })
        link.queueCast()
        link.queueCast()
        vi.advanceTimersByTime(CAST_SEND_MS - 1)
        expect(sent('state')).toHaveLength(1)
        link.queueCast()
        vi.advanceTimersByTime(1)
        expect(sent('state')).toHaveLength(2)
        expect(calls.snapshot).toHaveBeenCalledTimes(2)
        // The next change starts a new wait.
        link.queueCast()
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(sent('state')).toHaveLength(3)
    })

    it('a hello while a send is waiting sends now, and the wait is dropped', async () => {
        const { link, push } = setup()
        await push('MapCast', { kind: 'hello' })
        link.queueCast()
        await push('MapCast', { kind: 'hello' })
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(sent('state')).toHaveLength(2)
    })

    it('a state that will not go is reported', async () => {
        const { push, calls } = setup()
        const boom = new Error('window gone')
        api.MapCast.mockRejectedValueOnce(boom)
        await push('MapCast', { kind: 'hello' })
        await flushPromises()
        expect(calls.failed).toHaveBeenCalledWith('Could not update the cast window', boom)
    })

    it('stops once the window has closed, and lets go of whatever it pointed at', async () => {
        const { link, push, calls } = setup()
        await push('MapCast', { kind: 'hello' })
        link.queueCast()
        await push('MapCastClosed')
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(sent('state')).toHaveLength(1)
        expect(calls.closed).toHaveBeenCalledTimes(1)
    })

    it('stops sending when the page goes', async () => {
        const { link, push, scope } = setup()
        await push('MapCast', { kind: 'hello' })
        await push('MapCast', { kind: 'tab', tab: 'story' })
        link.queueCast()
        scope.stop()
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(sent('state')).toHaveLength(1)
        expect(sent('chart')).toHaveLength(0)
    })
})

describe('what the window asks', () => {
    it('everything but the hello and the tab goes to the page', async () => {
        const { push, calls } = setup()
        const asks = [
            { kind: 'follow', ids: ['a'] }, { kind: 'clock', at: 5 }, { kind: 'spot', id: null },
            { kind: 'key', key: ' ' }, { kind: 'fly', id: 'a' },
        ]
        for (const m of asks) await push('MapCast', m)
        expect(calls.command.mock.calls.map(c => c[0])).toEqual(asks)
    })

    it('what the map sent coming back, an empty message, or another action, is nobody’s', async () => {
        const { push, calls } = setup()
        await push('MapCast', { kind: 'state' })
        await push('MapCast', { kind: 'chart' })
        await push('MapCast', null)
        await push('SomethingElse', { kind: 'follow', ids: null })
        expect(calls.command).not.toHaveBeenCalled()
        expect(calls.closed).not.toHaveBeenCalled()
    })
})

describe('the chart', () => {
    it('is worked out only for the tab that is up, and only after the hello', async () => {
        const { link, push, words } = setup()
        await push('MapCast', { kind: 'tab', tab: 'story', ask: { place: 'p' } })
        expect(link.chartOpen.value).toBe('story')
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(build).not.toHaveBeenCalled()

        await push('MapCast', { kind: 'hello' })
        // A window that has just opened is on its people tab.
        expect(link.chartOpen.value).toBeNull()
        await push('MapCast', { kind: 'tab', tab: 'story', ask: { place: 'p' } })
        vi.advanceTimersByTime(CAST_SEND_MS - 1)
        expect(build).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(build).toHaveBeenCalledWith({ id: 'story', ask: { place: 'p' } }, words)
        expect(sent('chart')).toHaveLength(1)
    })

    it('tabs flicked through quickly are worked out once, for the last', async () => {
        const { push } = setup()
        await push('MapCast', { kind: 'hello' })
        await push('MapCast', { kind: 'tab', tab: 'story' })
        await push('MapCast', { kind: 'tab', tab: 'met' })
        await push('MapCast', { kind: 'tab', tab: 'sankey' })
        vi.advanceTimersByTime(CAST_SEND_MS * 3)
        expect(build.mock.calls.map(c => (c[0] as unknown as { id: string }).id)).toEqual(['sankey'])
    })

    it('a chart put away while it waited to go is not worked out', async () => {
        const { push } = setup()
        await push('MapCast', { kind: 'hello' })
        await push('MapCast', { kind: 'tab', tab: 'story' })
        await push('MapCast', { kind: 'tab', tab: 'people' })
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(build).not.toHaveBeenCalled()
    })

    it('the people tab closes it, and a tab asked nothing asks nothing', async () => {
        const { link, push } = setup()
        await push('MapCast', { kind: 'tab', tab: 'met', ask: { a: 'x' } })
        await push('MapCast', { kind: 'tab', tab: 'met' })
        expect(link.chartAsk.value).toEqual({})
        await push('MapCast', { kind: 'tab', tab: 'people' })
        expect(link.chartOpen.value).toBeNull()
        expect(link.chartJob.value).toBeNull()
    })

    it('a chart that cannot be worked out yet is not sent', async () => {
        const { push, hasJob } = setup()
        await push('MapCast', { kind: 'hello' })
        hasJob.value = false
        await push('MapCast', { kind: 'tab', tab: 'story' })
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(build).not.toHaveBeenCalled()
    })

    it('waits while the handles are held, and goes once when they are let go', async () => {
        const { push, holding } = setup()
        await push('MapCast', { kind: 'hello' })
        holding.value = true
        await nextTick()
        await push('MapCast', { kind: 'tab', tab: 'story' })
        vi.advanceTimersByTime(CAST_SEND_MS * 4)
        expect(build).not.toHaveBeenCalled()
        holding.value = false
        await nextTick()
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(build).toHaveBeenCalledTimes(1)
        // Held and let go again with nothing new: nothing to send.
        holding.value = true
        await nextTick()
        holding.value = false
        await nextTick()
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(build).toHaveBeenCalledTimes(1)
    })

    it('a hand that comes down while a chart is waiting holds it back until let go', async () => {
        const { push, holding } = setup()
        await push('MapCast', { kind: 'hello' })
        await push('MapCast', { kind: 'tab', tab: 'story' })
        holding.value = true
        await nextTick()
        vi.advanceTimersByTime(CAST_SEND_MS * 2)
        expect(build).not.toHaveBeenCalled()
        holding.value = false
        await nextTick()
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(build).toHaveBeenCalledTimes(1)
    })

    it('a chart that will not work out, or will not go, is reported', async () => {
        const { push, calls } = setup()
        await push('MapCast', { kind: 'hello' })
        const bad = new Error('no stops')
        build.mockImplementationOnce(() => { throw bad })
        await push('MapCast', { kind: 'tab', tab: 'story' })
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(calls.failed).toHaveBeenCalledWith('Could not work the chart out', bad)
        expect(sent('chart')).toHaveLength(0)

        const gone = new Error('window gone')
        api.MapCast.mockRejectedValueOnce(gone)
        await push('MapCast', { kind: 'tab', tab: 'met' })
        vi.advanceTimersByTime(CAST_SEND_MS)
        await flushPromises()
        expect(calls.failed).toHaveBeenCalledWith('Could not send the chart to the cast window', gone)
    })

    it('closes with the window', async () => {
        const { link, push } = setup()
        await push('MapCast', { kind: 'hello' })
        await push('MapCast', { kind: 'tab', tab: 'story' })
        await push('MapCastClosed')
        expect(link.chartOpen.value).toBeNull()
        vi.advanceTimersByTime(CAST_SEND_MS)
        expect(build).not.toHaveBeenCalled()
    })
})

describe('the window comes and goes with the clock', () => {
    it('opens, unasked-for and in the background, when the clock comes on, and closes when it goes off', async () => {
        const { timeOn } = setup()
        timeOn.value = true
        await nextTick()
        expect(api.OpenMapCastWindow).toHaveBeenCalledWith(7, false)
        timeOn.value = false
        await nextTick()
        expect(api.CloseMapCastWindow).toHaveBeenCalledTimes(1)
    })

    it('does not open with nobody to list', async () => {
        const { timeOn } = setup({ cast: false })
        timeOn.value = true
        await nextTick()
        expect(api.OpenMapCastWindow).not.toHaveBeenCalled()
    })

    it('shut by hand with the clock on, it stays shut until it says hello again', async () => {
        const { timeOn, push } = setup({ timeOn: true })
        await push('MapCast', { kind: 'hello' })
        await push('MapCastClosed')
        timeOn.value = false
        await nextTick()
        timeOn.value = true
        await nextTick()
        expect(api.OpenMapCastWindow).not.toHaveBeenCalled()

        await push('MapCast', { kind: 'hello' })
        timeOn.value = false
        await nextTick()
        timeOn.value = true
        await nextTick()
        expect(api.OpenMapCastWindow).toHaveBeenCalledTimes(1)
    })

    it('closed with the clock off is not shut by hand, so the clock opens it again', async () => {
        const { timeOn, push } = setup()
        await push('MapCastClosed')
        timeOn.value = true
        await nextTick()
        expect(api.OpenMapCastWindow).toHaveBeenCalledTimes(1)
    })

    it('the people button opens it in front, and a window that opened needs no word', async () => {
        const { link, calls } = setup()
        link.openCastWindow(true)
        expect(api.OpenMapCastWindow).toHaveBeenCalledWith(7, true)
        await flushPromises()
        expect(calls.say).not.toHaveBeenCalled()
    })

    it('a browser that holds the window back is explained', async () => {
        const { link, calls } = setup()
        api.OpenMapCastWindow.mockResolvedValueOnce({ status: 'blocked' })
        link.openCastWindow(false)
        await flushPromises()
        expect(calls.say).toHaveBeenCalledWith(expect.stringMatching(/held back the Who is where window/), 8000)
    })

    it('a window that will not open or close is reported', async () => {
        const { link, timeOn, calls } = setup()
        const no = new Error('no host')
        api.OpenMapCastWindow.mockRejectedValueOnce(no)
        link.openCastWindow(true)
        await flushPromises()
        expect(calls.failed).toHaveBeenCalledWith('Could not open the cast window', no)

        timeOn.value = true
        await nextTick()
        api.CloseMapCastWindow.mockRejectedValueOnce(no)
        timeOn.value = false
        await nextTick()
        await flushPromises()
        expect(calls.failed).toHaveBeenCalledWith('Could not close the cast window', no)
    })
})
