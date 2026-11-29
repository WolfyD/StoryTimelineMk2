/**
 * The map's clock: the moment it shows, or the window of time between two handles; how it steps, glides
 * and plays from one happening to the next; a date typed in; and the timeline's own calendar for reading
 * an absolute back as a date or a length of time.
 *
 * What the clock runs along — the span and the moments in it — is the page's to say, from what is on
 * the timeline and whose it is.
 */
import { ref, computed, watch, nextTick, type Ref } from 'vue'
import { plural } from '@/utils/plural'
import { stepTo } from '@/utils/mapTime'
import type { ClockKey } from '@/utils/mapCast'
import {
    DEFAULT_CALENDAR_CONFIG, buildFormatRegistry, dayOfYearAt, type CalendarFormatConfig,
} from '@/utils/timelineLayout'

export function useMapClock(o: {
    /** The first and last moment on the scrubber, or null with nothing placed. */
    span: Ref<{ min: number; max: number } | null>
    /** Every instant where something starts or stops. */
    beats: Ref<number[]>
    /** A word on the map for a moment. */
    say: (what: string, ms?: number) => void
    /** How far back the trail reaches, in percent of the span: where a range opens from. */
    trailPercent: () => number
}) {
    const { span, beats, say } = o

    /**
     * Where the scrubber is, as a timeline absolute — the year with the sub-year part in it. A whole year
     * is too coarse to be the unit here: someone can be in six places in one, and a year-wide scrubber
     * stacks all six on one tick and calls it standing still.
     */
    const now = ref(0)
    const playing = ref(false)
    /**
     * Moments a second while it plays — see `moments`. Shown as a multiple of the default rather than as
     * "2/s", which nobody reading it knew was a count of happenings and not of years.
     */
    const speed = ref(2)
    const SPEEDS = [
        { v: 0.5, name: '¼×' }, { v: 1, name: '½×' }, { v: 2, name: '1×' }, { v: 4, name: '2×' }, { v: 8, name: '4×' },
    ]

    /**
     * A date range rather than a single date: the second handle, and whether it is out at all. Off, the
     * map answers for one instant; on, it answers for everything between the two handles, which is how
     * you see a campaign as a shape instead of as a dot that moves while you watch.
     *
     * `now` is the far handle, so the range grows backwards from wherever the scrubber already was and
     * nobody has to set two dates to see anything.
     */
    const rangeOn = ref(false)
    const rangeFrom = ref(0)

    // A new character moves the scrubber's ends, and a handle left outside them would be off the track.
    watch(span, at => {
        if (!at) return
        now.value = Math.min(Math.max(now.value, at.min), at.max)
        rangeFrom.value = Math.min(Math.max(rangeFrom.value, at.min), now.value)
    })

    /**
     * The window the map is showing: one instant normally, and back to the near handle while a date range
     * is open. Everything that answers "what is going on" reads this rather than `now`, so the range costs
     * one definition instead of a branch in each of them.
     */
    const window0 = computed(() => rangeOn.value ? Math.min(rangeFrom.value, now.value) : now.value)

    /**
     * The timeline's own calendar, for turning an absolute back into a date a reader recognises. Loaded
     * with the maps; the Gregorian default stands in until it arrives, and for a timeline with no
     * calendar of its own.
     */
    const calendarCfg = ref<CalendarFormatConfig>(DEFAULT_CALENDAR_CONFIG)
    const dateFormat = computed(() => buildFormatRegistry(calendarCfg.value))

    /**
     * An absolute as a date. A position on a year boundary is just the year — a story written in whole
     * years reads exactly as it always has — and anything inside one names its day, because that is the
     * only way two councils a week apart look like two different moments.
     */
    function dateOf(at: number): string {
        const { year, day } = dayOfYearAt(at, calendarCfg.value)
        return day === 0 && Math.abs(at - year) < 1e-9 ? `${year}` : `${dateFormat.value.DAYS!(year, day)} ${year}`
    }

    /**
     * The widest the date can read, stacked unseen under it so its button is always that wide: a label
     * that grows and shrinks as it moves shoved the whole track sideways under the hand dragging it.
     *
     * Each month on its last day, because month names differ in width and the last day has the most
     * digits; and both ends' years, because every year between is no longer than the longer of them.
     */
    const dateSizers = computed(() => {
        const at = span.value
        if (!at) return []
        const { months, yearLength } = calendarCfg.value
        const lastDays = months.length
            ? months.map((_, i) => (months[i + 1]?.startDay ?? yearLength) - 1)
            : [yearLength - 1]
        const years = [Math.floor(at.min), Math.floor(at.max)]
        return [...new Set(years.flatMap(y => lastDays.map(d => `${dateFormat.value.DAYS!(y, d)} ${y}`)))]
    })

    /** One day of the calendar, as a fraction of a year: what one nudge of the scrubber is worth. */
    const oneDay = computed(() => 1 / Math.max(1, calendarCfg.value.yearLength))

    /**
     * ⏮ / ⏭: to the next instant where something actually changes, however far off that is.
     *
     * ponytail: every moment on the scrubber, not only the ones on this map or belonging to the people
     * being followed. "The next thing that happens" is the honest reading of the button, and narrowing it
     * would make it skip past a map the reader is about to be flown to. Filter `beats` by the followed
     * cast if watching one person's journey turns out to want it. (A character's own timeline already
     * narrows the scrubber to them — see `clockEvents`.)
     */
    function step(dir: 1 | -1) {
        // A second press while the first is still on its way counts on from where that one is going, or
        // two quick presses would both land on the same moment.
        const from = glideGoal ?? now.value
        pausePlay()
        const to = stepTo(beats.value, from, dir)
        if (to !== null) glideTo(to, STEP_MS, true)
    }

    /** How long one ⏮ / ⏭ takes to get there: long enough to see who went where, short enough to click on. */
    const STEP_MS = 420

    /**
     * The clock itself is what moves, not the heads: every frame of the way is a real date, so the trail
     * grows, the rings light and the count changes in step with the people walking — a tween on the heads
     * alone would carry them to a moment the rest of the map had already jumped to.
     */
    let glideFrame = 0
    /** Where the running glide ends, so a step pressed mid-way counts from there. */
    let glideGoal: number | null = null
    /** Where the clock is, or where it is on its way to: what a press counts on from. */
    const heading = () => glideGoal ?? now.value

    function stopGlide() {
        cancelAnimationFrame(glideFrame)
        glideFrame = 0
        glideGoal = null
    }

    /** `now` to `to` over `ms`, eased at both ends for a step, even for a hop of play so hops run on. */
    function glideTo(to: number, ms: number, eased: boolean, then?: () => void) {
        stopGlide()
        const from = now.value
        const t0 = performance.now()
        glideGoal = to
        const tick = (t: number) => {
            const k = Math.min(1, (t - t0) / ms)
            const e = !eased ? k : k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2
            now.value = from + (to - from) * e
            if (k < 1) { glideFrame = requestAnimationFrame(tick); return }
            glideFrame = 0
            glideGoal = null
            then?.()
        }
        glideFrame = requestAnimationFrame(tick)
    }

    /**
     * Play walks the moments rather than the years. A story told over three millennia has no watchable
     * speed in years a second — a century of empty scrubbing is a century of nothing moving — and one
     * told over a fortnight would be over before the first frame. Every stop is a stop worth seeing, and
     * the road between two of them is walked rather than jumped.
     *
     * Changing the speed mid-play needs nothing: each hop reads it as it sets off.
     */
    function startPlay() {
        if (!beats.value.length) return
        // Pressing play at the end starts again rather than doing nothing.
        if (stepTo(beats.value, now.value, 1) === null) now.value = beats.value[0]!
        playing.value = true
        hop()
    }

    function hop() {
        const to = playing.value ? stepTo(beats.value, now.value, 1) : null
        if (to === null) { pausePlay(); return }
        glideTo(to, 1000 / speed.value, false, hop)
    }

    function pausePlay() {
        playing.value = false
        stopGlide()
    }

    /**
     * The date being typed in, in the pieces the calendar has: day of the month, month, year. `which` is
     * the handle it goes to, so either end of a window can be typed.
     */
    const dateEdit = ref<{ which: 'at' | 'from'; day: number; month: number; year: number } | null>(null)

    /** Months as day ranges; a calendar with none is one long month the length of the year. */
    const monthStarts = computed(() => {
        const months = calendarCfg.value.months
        return months.length ? months.map(m => m.startDay) : [0]
    })

    /** Days in the month being typed, for the day box's upper limit. */
    const dateEditDays = computed(() => {
        const m = dateEdit.value?.month ?? 0
        return (monthStarts.value[m + 1] ?? calendarCfg.value.yearLength) - (monthStarts.value[m] ?? 0)
    })

    function openDateEdit(which: 'at' | 'from') {
        const { year, day } = dayOfYearAt(which === 'at' ? now.value : window0.value, calendarCfg.value)
        let month = 0
        monthStarts.value.forEach((start, i) => { if (start <= day) month = i })
        dateEdit.value = { which, year, month, day: day - monthStarts.value[month]! + 1 }
        // The year is what gets typed most, and a box that needs a second click to type in is a speed bump.
        void nextTick(() => yearInput.value?.select())
    }

    const yearInput = ref<HTMLInputElement | null>(null)

    /** Off to the typed date — gliding, like a step, so it reads as going there rather than appearing. */
    function applyDate() {
        const edit = dateEdit.value
        const at = span.value
        if (!edit || !at) return
        const day = Math.min(Math.max(1, Math.round(edit.day) || 1), dateEditDays.value)
        const abs = Math.round(edit.year || 0)
            + ((monthStarts.value[edit.month] ?? 0) + day - 1) / Math.max(1, calendarCfg.value.yearLength)
        const to = Math.min(Math.max(abs, at.min), at.max)
        if (to !== abs) say(`The story runs ${dateOf(at.min)} – ${dateOf(at.max)}, so that is as far as it goes.`, 4000)
        dateEdit.value = null
        pausePlay()
        if (edit.which === 'from') {
            rangeFrom.value = Math.min(to, now.value)
            return
        }
        if (rangeOn.value) {
            // The far end cannot go behind the near one; pushed past it, the window moves with it.
            rangeFrom.value = Math.min(rangeFrom.value, to)
            now.value = to
            return
        }
        glideTo(to, STEP_MS, true)
    }

    /** What the clock's keys do, pressed here or in the cast window. */
    function timeKey(key: ClockKey) {
        if (key !== ' ') step(key === 'ArrowLeft' ? -1 : 1)
        else if (playing.value) pausePlay()
        else startPlay()
    }

    /**
     * Open the range on the stretch the trail was already drawing, so turning it on shows what was there
     * a moment ago and the handle is somewhere worth dragging from rather than at the dawn of the world.
     */
    function toggleRange() {
        rangeOn.value = !rangeOn.value
        dateEdit.value = null
        if (!rangeOn.value) return
        // Play has no button in a window, so it cannot be left running behind one.
        pausePlay()
        const at = span.value
        const back = at ? Math.max(oneDay.value, ((at.max - at.min) * o.trailPercent()) / 100) : 0
        rangeFrom.value = Math.max(at?.min ?? 0, now.value - back)
    }

    /** A stretch of time in the timeline's own days and years, rounded to the day. */
    function howLong(years: number): string {
        const perYear = Math.max(1, calendarCfg.value.yearLength)
        const days = Math.round(years * perYear)
        if (days < perYear) return plural(days, 'day')
        const y = Math.floor(days / perYear)
        const d = days - y * perYear
        return plural(y, 'year') + (d ? `, ${plural(d, 'day')}` : '')
    }

    /** A click on a chart: the clock to there. A window keeps its length and slides with it. */
    function setClock(at: number) {
        const s = span.value
        if (!s) return
        const to = Math.min(s.max, Math.max(s.min, at))
        pausePlay()
        if (!rangeOn.value) return glideTo(to, STEP_MS, true)
        const len = now.value - window0.value
        now.value = Math.max(to, s.min + len)
        rangeFrom.value = now.value - len
    }

    return {
        now, playing, speed, SPEEDS, rangeOn, rangeFrom, window0,
        calendarCfg, dateOf, dateSizers, oneDay, howLong,
        step, STEP_MS, glideTo, heading, startPlay, pausePlay, setClock, timeKey, toggleRange,
        dateEdit, dateEditDays, openDateEdit, yearInput, applyDate,
    }
}
