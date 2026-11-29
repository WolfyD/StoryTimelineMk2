/**
 * The map's clock (`useMapClock`): stepping, gliding and playing between moments, a date range and how
 * it opens, a typed date, a chart click, and the calendar words — dates, lengths and the sizers.
 *
 * Frames are run by hand: `requestAnimationFrame` queues and `frame(ms)` runs what is queued at that
 * many milliseconds after the clock started moving.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nextTick, ref, effectScope } from 'vue'
import { useMapClock } from '@/composables/useMapClock'
import { DEFAULT_CALENDAR_CONFIG, type CalendarFormatConfig } from '@/utils/timelineLayout'

let queued = new Map<number, FrameRequestCallback>()
let nextId = 0
let T = 0
/** Run every queued frame at `ms` after the start. */
function frame(ms: number) {
    T = ms
    const run = [...queued.values()]
    queued = new Map()
    run.forEach(f => f(ms))
}
/** Run frames until nothing is queued, a frame every `every` ms. */
function settle(every = 16) {
    for (let n = 0; queued.size && n < 2000; n++) frame(T + every)
}

beforeEach(() => {
    queued = new Map()
    nextId = 0
    T = 0
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => { queued.set(++nextId, f); return nextId })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { queued.delete(id) })
    vi.spyOn(performance, 'now').mockImplementation(() => T)
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const Y = 1 / 365
const NO_MONTHS: CalendarFormatConfig = { ...DEFAULT_CALENDAR_CONFIG, yearLength: 10, months: [] }

function setup(o: { span?: { min: number; max: number } | null; beats?: number[]; trail?: number } = {}) {
    const span = ref(o.span === undefined ? { min: 10, max: 30 } : o.span)
    const beats = ref(o.beats ?? [10, 12, 20, 30])
    const say = vi.fn()
    const trail = { v: o.trail ?? 25 }
    const scope = effectScope()
    const clock = scope.run(() => useMapClock({ span, beats, say, trailPercent: () => trail.v }))!
    return { ...clock, span, beats, say, trail, scope }
}

describe('dates in the timeline\'s calendar', () => {
    it('a year boundary is the year alone, anything inside names its day', () => {
        const c = setup()
        expect(c.dateOf(2000)).toBe('2000')
        expect(c.dateOf(2000 + 31 * Y)).toBe('1 Feb 2000')
        expect(c.dateOf(2000 + 364 * Y)).toBe('31 Dec 2000')
        // The first day, but a hair into it, is a day and not the year.
        expect(c.dateOf(2000 + 0.5 * Y)).toBe('1 Jan 2000')
    })

    it('follows a calendar loaded later, and one with no months counts days', () => {
        const c = setup()
        c.calendarCfg.value = NO_MONTHS
        expect(c.dateOf(5.3)).toBe('Day 4 5')
        expect(c.oneDay.value).toBeCloseTo(0.1)
    })

    it('one day is a fraction of the year, and a zero-length year is one whole', () => {
        const c = setup()
        expect(c.oneDay.value).toBeCloseTo(Y, 9)
        c.calendarCfg.value = { ...NO_MONTHS, yearLength: 0 }
        expect(c.oneDay.value).toBe(1)
    })

    it('a length of time in days, then years and days', () => {
        const c = setup()
        expect(c.howLong(0)).toBe('0 days')
        expect(c.howLong(10 * Y)).toBe('10 days')
        expect(c.howLong(1 * Y)).toBe('1 day')
        // Rounded to the day, not cut down to it.
        expect(c.howLong(2.6 * Y)).toBe('3 days')
        expect(c.howLong(1)).toBe('1 year')
        expect(c.howLong(2 + 3 * Y)).toBe('2 years, 3 days')
        c.calendarCfg.value = NO_MONTHS
        expect(c.howLong(2.5)).toBe('2 years, 5 days')
        c.calendarCfg.value = { ...NO_MONTHS, yearLength: 0 }
        expect(c.howLong(3)).toBe('3 years')
    })

    it('the sizers are each month\'s last day in both end years, once each', () => {
        const c = setup({ span: { min: 2000.2, max: 2003.9 } })
        expect(c.dateSizers.value).toHaveLength(24)
        expect(c.dateSizers.value).toContain('31 Jan 2000')
        expect(c.dateSizers.value).toContain('28 Feb 2000')
        expect(c.dateSizers.value).toContain('31 Dec 2003')
        expect(c.dateSizers.value).not.toContain('31 Dec 2001')
        c.span.value = { min: 2000.1, max: 2000.9 }
        expect(c.dateSizers.value).toHaveLength(12)
    })

    it('no span, no sizers; no months, the year\'s last day', () => {
        const c = setup({ span: null })
        expect(c.dateSizers.value).toEqual([])
        c.span.value = { min: 5, max: 6.5 }
        c.calendarCfg.value = NO_MONTHS
        expect(c.dateSizers.value).toEqual(['Day 10 5', 'Day 10 6'])
    })
})

describe('the window and the span', () => {
    it('the window is the instant, or back to the near handle with a range open', () => {
        const c = setup()
        c.now.value = 20
        c.rangeFrom.value = 14
        expect(c.window0.value).toBe(20)
        c.rangeOn.value = true
        expect(c.window0.value).toBe(14)
        c.rangeFrom.value = 25
        expect(c.window0.value).toBe(20)
    })

    it('a new span pulls both handles onto the track', async () => {
        const c = setup()
        c.now.value = 28
        c.rangeFrom.value = 11
        c.span.value = { min: 15, max: 22 }
        await nextTick()
        expect(c.now.value).toBe(22)
        expect(c.rangeFrom.value).toBe(15)
        c.span.value = { min: 0, max: 18 }
        await nextTick()
        expect(c.now.value).toBe(18)
        expect(c.rangeFrom.value).toBe(15)
        c.span.value = { min: 25, max: 40 }
        await nextTick()
        expect(c.now.value).toBe(25)
        expect(c.rangeFrom.value).toBe(25)
    })

    it('the near handle is never left past the far one', async () => {
        const c = setup()
        c.now.value = 20
        c.rangeFrom.value = 25
        c.span.value = { min: 10, max: 22 }
        await nextTick()
        expect(c.now.value).toBe(20)
        expect(c.rangeFrom.value).toBe(20)
    })

    it('no span leaves the handles where they are', async () => {
        const c = setup()
        c.now.value = 28
        c.span.value = null
        await nextTick()
        expect(c.now.value).toBe(28)
    })
})

describe('stepping and gliding', () => {
    it('a step glides to the next moment, eased, over STEP_MS', () => {
        const c = setup()
        c.now.value = 12
        c.step(1)
        expect(c.heading()).toBe(20)
        frame(c.STEP_MS / 4)
        // A quarter of the way in time is an eighth of the way there, eased.
        expect(c.now.value).toBeCloseTo(12 + 8 * 0.125)
        frame((c.STEP_MS * 3) / 4)
        expect(c.now.value).toBeCloseTo(12 + 8 * 0.875)
        frame(400)
        expect(c.now.value).toBeLessThan(20)
        frame(c.STEP_MS)
        expect(c.STEP_MS).toBe(420)
        expect(c.now.value).toBe(20)
        expect(queued.size).toBe(0)
        expect(c.heading()).toBe(20)
    })

    it('back steps the other way, and a step with nothing beyond does nothing', () => {
        const c = setup()
        c.now.value = 20
        c.step(-1)
        settle()
        expect(c.now.value).toBe(12)
        c.now.value = 30
        c.step(1)
        expect(queued.size).toBe(0)
        expect(c.now.value).toBe(30)
    })

    it('a second press mid-glide counts on from where the first was going', () => {
        const c = setup()
        c.now.value = 10
        c.step(1)
        frame(50)
        c.step(1)
        expect(c.heading()).toBe(20)
        settle()
        expect(c.now.value).toBe(20)
    })

    it('heading is the clock itself when nothing is moving', () => {
        const c = setup()
        c.now.value = 17
        expect(c.heading()).toBe(17)
    })

    it('a glide that is cut short by another starts the new one from where it got to', () => {
        const c = setup()
        c.now.value = 10
        c.glideTo(20, 100, false)
        frame(50)
        expect(c.now.value).toBeCloseTo(15)
        c.glideTo(10, 100, false)
        expect(queued.size).toBe(1)
        frame(100)
        expect(c.now.value).toBeCloseTo(12.5)
    })

    it('a glide calls on when it lands, not before', () => {
        const c = setup()
        const then = vi.fn()
        c.glideTo(20, 100, true, then)
        frame(99)
        expect(then).not.toHaveBeenCalled()
        frame(100)
        expect(then).toHaveBeenCalledOnce()
    })

    it('a step stops play', () => {
        const c = setup()
        c.now.value = 10
        c.startPlay()
        c.step(1)
        expect(c.playing.value).toBe(false)
    })
})

describe('play', () => {
    it('walks every moment at an even pace and stops at the last', () => {
        const c = setup()
        c.now.value = 10
        c.startPlay()
        expect(c.playing.value).toBe(true)
        frame(125)
        // Speed 2 is half a second a hop, walked evenly rather than eased.
        expect(c.now.value).toBeCloseTo(10.5, 9)
        frame(250)
        expect(c.now.value).toBeCloseTo(11, 9)
        frame(500)
        expect(c.now.value).toBe(12)
        settle(500)
        expect(c.now.value).toBe(30)
        expect(c.playing.value).toBe(false)
        expect(queued.size).toBe(0)
    })

    it('pressed at the end, starts again from the first moment', () => {
        const c = setup()
        c.now.value = 30
        c.startPlay()
        expect(c.now.value).toBe(10)
        expect(c.playing.value).toBe(true)
        expect(c.heading()).toBe(12)
    })

    it('nothing to walk, nothing plays', () => {
        const c = setup({ beats: [] })
        c.now.value = 14
        c.startPlay()
        expect(c.now.value).toBe(14)
        expect(c.playing.value).toBe(false)
        expect(queued.size).toBe(0)
    })

    it('pause stops it where it is', () => {
        const c = setup()
        c.now.value = 10
        c.startPlay()
        frame(250)
        c.pausePlay()
        expect(c.playing.value).toBe(false)
        expect(queued.size).toBe(0)
        expect(c.now.value).toBeCloseTo(11)
        expect(c.heading()).toBeCloseTo(11)
    })

    it('each hop reads the speed as it sets off', () => {
        const c = setup()
        c.now.value = 10
        c.startPlay()
        c.speed.value = 8
        frame(500)
        expect(c.now.value).toBe(12)
        frame(500 + 125 / 2)
        expect(c.now.value).toBeCloseTo(16)
    })

    it('offers the speeds, the default among them', () => {
        const c = setup()
        expect(c.SPEEDS.map(s => s.name)).toEqual(['¼×', '½×', '1×', '2×', '4×'])
        expect(c.SPEEDS.find(s => s.v === c.speed.value)?.name).toBe('1×')
    })
})

describe('the clock\'s keys', () => {
    it('arrows step, space plays and pauses', () => {
        const c = setup()
        c.now.value = 12
        c.timeKey('ArrowLeft')
        expect(c.heading()).toBe(10)
        c.pausePlay()
        c.now.value = 12
        c.timeKey('ArrowRight')
        expect(c.heading()).toBe(20)
        c.timeKey(' ')
        expect(c.playing.value).toBe(true)
        c.timeKey(' ')
        expect(c.playing.value).toBe(false)
    })
})

describe('a date range', () => {
    it('opens on the stretch the trail was drawing, and pauses play', () => {
        const c = setup()
        c.now.value = 25
        c.startPlay()
        c.toggleRange()
        expect(c.rangeOn.value).toBe(true)
        expect(c.playing.value).toBe(false)
        // A quarter of a span of twenty years.
        expect(c.rangeFrom.value).toBeCloseTo(c.now.value - 5)
    })

    it('never opens behind the start, and never shorter than a day', () => {
        const c = setup()
        c.now.value = 12
        c.toggleRange()
        expect(c.rangeFrom.value).toBe(10)
        c.toggleRange()
        c.trail.v = 0
        c.now.value = 20
        c.toggleRange()
        expect(c.rangeFrom.value).toBeCloseTo(20 - Y, 9)
    })

    it('closing it only closes it, and either way the typed date goes', () => {
        const c = setup()
        c.now.value = 20
        c.toggleRange()
        c.rangeFrom.value = 13
        c.openDateEdit('from')
        c.toggleRange()
        expect(c.rangeOn.value).toBe(false)
        expect(c.rangeFrom.value).toBe(13)
        expect(c.dateEdit.value).toBeNull()
    })

    it('with no span it opens on the instant', () => {
        const c = setup({ span: null })
        c.now.value = 7
        c.toggleRange()
        expect(c.rangeFrom.value).toBe(7)
    })
})

describe('typing a date', () => {
    const G = 2000
    function greg() { return setup({ span: { min: G, max: G + 3 }, beats: [G, G + 3] }) }

    it('opens on the date the handle is at, and selects the year', async () => {
        const c = greg()
        const input = { select: vi.fn() } as unknown as HTMLInputElement
        c.yearInput.value = input
        c.now.value = G + 1 + 40 * Y
        c.openDateEdit('at')
        expect(c.dateEdit.value).toEqual({ which: 'at', year: G + 1, month: 1, day: 10 })
        await nextTick()
        expect(input.select).toHaveBeenCalled()
    })

    it('the first of a month is that month, not the last day before it', () => {
        const c = greg()
        c.now.value = G + 31 * Y
        c.openDateEdit('at')
        expect(c.dateEdit.value).toEqual({ which: 'at', year: G, month: 1, day: 1 })
    })

    it('the from end reads the near handle', () => {
        const c = greg()
        c.now.value = G + 2
        c.rangeOn.value = true
        c.rangeFrom.value = G + 364 * Y
        c.openDateEdit('from')
        expect(c.dateEdit.value).toEqual({ which: 'from', year: G, month: 11, day: 31 })
    })

    it('the day box knows how long the month is', () => {
        const c = greg()
        c.dateEdit.value = { which: 'at', year: G, month: 1, day: 1 }
        expect(c.dateEditDays.value).toBe(28)
        c.dateEdit.value.month = 11
        expect(c.dateEditDays.value).toBe(31)
        c.dateEdit.value = null
        expect(c.dateEditDays.value).toBe(31)
        c.calendarCfg.value = NO_MONTHS
        expect(c.dateEditDays.value).toBe(10)
    })

    it('with no months the date is a day of one long month', () => {
        const c = setup({ span: { min: 0, max: 50 } })
        c.calendarCfg.value = NO_MONTHS
        c.now.value = 5.3
        c.openDateEdit('at')
        expect(c.dateEdit.value).toEqual({ which: 'at', year: 5, month: 0, day: 4 })
    })

    it('Go glides there and closes the form', () => {
        const c = greg()
        c.now.value = G
        c.dateEdit.value = { which: 'at', year: G + 1, month: 1, day: 10 }
        c.applyDate()
        expect(c.dateEdit.value).toBeNull()
        expect(c.heading()).toBeCloseTo(G + 1 + 40 * Y, 9)
        settle()
        expect(c.now.value).toBeCloseTo(G + 1 + 40 * Y, 9)
        expect(c.say).not.toHaveBeenCalled()
    })

    it('a day past the month\'s end is its last, and none or nonsense is the first', () => {
        const c = greg()
        const go = (day: number) => {
            c.dateEdit.value = { which: 'at', year: G + 1, month: 1, day }
            c.applyDate()
            return c.heading()
        }
        expect(go(40)).toBeCloseTo(G + 1 + 58 * Y, 9)
        expect(go(0)).toBeCloseTo(G + 1 + 31 * Y, 9)
        expect(go(Number.NaN)).toBeCloseTo(G + 1 + 31 * Y, 9)
        expect(go(2.6)).toBeCloseTo(G + 1 + 33 * Y, 9)
        expect(go(-3)).toBeCloseTo(G + 1 + 31 * Y, 9)
    })

    it('a year typed with a fraction is rounded to the nearest', () => {
        const c = greg()
        c.dateEdit.value = { which: 'at', year: G + 1.6, month: 0, day: 1 }
        c.applyDate()
        expect(c.heading()).toBe(G + 2)
    })

    it('outside the story, it goes as far as the story does and says so', () => {
        const c = greg()
        c.dateEdit.value = { which: 'at', year: 1990, month: 0, day: 1 }
        c.applyDate()
        expect(c.heading()).toBe(G)
        expect(c.say).toHaveBeenCalledWith('The story runs 2000 – 2003, so that is as far as it goes.', 4000)
        c.say.mockClear()
        c.dateEdit.value = { which: 'at', year: Number.NaN, month: 0, day: 1 }
        c.applyDate()
        expect(c.say).toHaveBeenCalledOnce()
        c.dateEdit.value = { which: 'at', year: 2010, month: 0, day: 1 }
        c.applyDate()
        expect(c.heading()).toBe(G + 3)
    })

    it('the from end goes to the near handle, never past the far one', () => {
        const c = greg()
        c.rangeOn.value = true
        c.now.value = G + 2
        c.dateEdit.value = { which: 'from', year: G + 1, month: 0, day: 1 }
        c.applyDate()
        expect(c.rangeFrom.value).toBe(G + 1)
        expect(queued.size).toBe(0)
        c.dateEdit.value = { which: 'from', year: G + 3, month: 0, day: 1 }
        c.applyDate()
        expect(c.rangeFrom.value).toBe(G + 2)
    })

    it('in a range the far end jumps, and pushes the near one back with it', () => {
        const c = greg()
        c.rangeOn.value = true
        c.now.value = G + 2
        c.rangeFrom.value = G + 1
        c.dateEdit.value = { which: 'at', year: G + 3, month: 0, day: 1 }
        c.applyDate()
        expect(c.now.value).toBe(G + 3)
        expect(c.rangeFrom.value).toBe(G + 1)
        expect(queued.size).toBe(0)
        c.dateEdit.value = { which: 'at', year: G, month: 0, day: 1 }
        c.applyDate()
        expect(c.now.value).toBe(G)
        expect(c.rangeFrom.value).toBe(G)
    })

    it('stops play, and with no form or no span does nothing', () => {
        const c = greg()
        c.now.value = G
        c.startPlay()
        c.dateEdit.value = { which: 'at', year: G + 1, month: 0, day: 1 }
        c.applyDate()
        expect(c.playing.value).toBe(false)
        c.applyDate()
        expect(c.say).not.toHaveBeenCalled()
        const d = setup({ span: null })
        d.dateEdit.value = { which: 'at', year: 5, month: 0, day: 1 }
        d.applyDate()
        expect(d.dateEdit.value).not.toBeNull()
    })
})

describe('a click on a chart', () => {
    it('glides there, kept on the track, and stops play', () => {
        const c = setup()
        c.now.value = 10
        c.startPlay()
        c.setClock(17)
        expect(c.playing.value).toBe(false)
        expect(c.heading()).toBe(17)
        c.setClock(99)
        expect(c.heading()).toBe(30)
        c.setClock(-5)
        expect(c.heading()).toBe(10)
    })

    it('a range keeps its length and slides, stopping at the start', () => {
        const c = setup()
        c.rangeOn.value = true
        c.now.value = 20
        c.rangeFrom.value = 16
        c.setClock(26)
        expect(c.now.value).toBe(26)
        expect(c.rangeFrom.value).toBe(22)
        expect(queued.size).toBe(0)
        c.setClock(11)
        expect(c.now.value).toBe(14)
        expect(c.rangeFrom.value).toBe(10)
    })

    it('no span, no clock', () => {
        const c = setup({ span: null })
        c.now.value = 4
        c.setClock(9)
        expect(c.heading()).toBe(4)
    })
})
