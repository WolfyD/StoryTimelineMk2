/**
 * The map's clock dock (`MapClockDock`), driven by a real `useMapClock`: the ages and the shown chip,
 * the stepper and player, the date box, the range, the track's wiring, the tail's buttons and count, and
 * what it hands back to the page as events. The clock's own arithmetic is `useMapClock.test.ts`'s.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, ref, effectScope } from 'vue'
import MapClockDock from '@/components/MapClockDock.vue'
import TimeTrack from '@/components/TimeTrack.vue'
import { useMapClock } from '@/composables/useMapClock'
import { DEFAULT_CALENDAR_CONFIG } from '@/utils/timelineLayout'
import { PhPause, PhPlay } from '@phosphor-icons/vue'

let queued = new Map<number, FrameRequestCallback>()
let nextId = 0
let T = 0
/** Run frames until nothing is queued. */
function settle() {
    for (let n = 0; queued.size && n < 2000; n++) {
        T += 16
        const run = [...queued.values()]
        queued = new Map()
        run.forEach(f => f(T))
    }
}

beforeEach(() => {
    queued = new Map()
    nextId = 0
    T = 0
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => { queued.set(++nextId, f); return nextId })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { queued.delete(id) })
    vi.spyOn(performance, 'now').mockImplementation(() => T)
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = '' })

const SPAN = { min: 2000, max: 2010 }
const BEATS = [2000, 2004, 2010]

function make(props: Partial<{ ages: string[]; shown: { count: number; of: number } | null; here: string[]; autoFollow: boolean }> = {}) {
    const say = vi.fn()
    const clock = effectScope().run(() => useMapClock({ span: ref(SPAN), beats: ref(BEATS), say, trailPercent: () => 20 }))!
    clock.now.value = 2000
    const w = mount(MapClockDock, {
        props: { clock, span: SPAN, beats: BEATS, ages: [], shown: null, here: [], autoFollow: false, ...props },
        attachTo: document.body,
    })
    return { w, clock, say }
}
type W = ReturnType<typeof make>['w']
const aria = (w: W, label: string) => w.find(`[aria-label="${label}"]`)
const NEXT = 'On to the next thing that happens (→)'
const BACK = 'Back to the previous thing that happened (←)'
const PLAY = 'Play: walk from one happening to the next (Space)'
const RANGE = 'Open a date range: every path between the two dates, drawn at once'
const dates = (w: W) => w.findAll('.date-btn > span:first-child').map(s => s.text())

describe('MapClockDock: what stands above the clock', () => {
    it('no ages, no strip; a few are named; past three the rest are counted, and all are in the tip', async () => {
        const { w } = make()
        expect(w.find('.age-strip').exists()).toBe(false)
        await w.setProps({ ages: ['Old Kingdom', 'The Long War'] })
        expect(w.find('.age-names').text()).toBe('Old Kingdom · The Long War')
        expect(w.find('.age-more').exists()).toBe(false)
        await w.setProps({ ages: ['A', 'B', 'C', 'D', 'E'] })
        expect(w.find('.age-names').text()).toBe('A · B · C')
        expect(w.find('.age-more').text()).toBe('+2')
        expect(w.find('.age-strip').attributes('data-tip')).toBe('A\nB\nC\nD\nE')
    })

    it('a thinned cast says how many of how many, and Show all asks for everyone back', async () => {
        const { w } = make()
        expect(w.find('.shown-chip').exists()).toBe(false)
        await w.setProps({ shown: { count: 2, of: 5 } })
        const chip = w.find('.shown-chip')
        expect(chip.text()).toBe('Showing 2 of 5 · Show all')
        expect(chip.attributes('data-tip')).toBe('Put everyone back on the map')
        await chip.trigger('click')
        expect(w.emitted('showAll')).toHaveLength(1)
    })
})

describe('MapClockDock: one date', () => {
    it('steps on and back between happenings, each button off at its end', async () => {
        const { w, clock } = make()
        expect(dates(w)).toEqual(['2000'])
        expect(aria(w, BACK).attributes('disabled')).toBeDefined()
        expect(aria(w, NEXT).attributes('disabled')).toBeUndefined()
        expect(aria(w, NEXT).attributes('data-tip')).toBe(NEXT)
        await aria(w, NEXT).trigger('click')
        settle()
        await nextTick()
        expect(clock.now.value).toBe(2004)
        expect(dates(w)).toEqual(['2004'])
        expect(aria(w, BACK).attributes('disabled')).toBeUndefined()
        await aria(w, NEXT).trigger('click')
        settle()
        await nextTick()
        expect(clock.now.value).toBe(2010)
        expect(aria(w, NEXT).attributes('disabled')).toBeDefined()
        await aria(w, BACK).trigger('click')
        settle()
        expect(clock.now.value).toBe(2004)
    })

    it('play becomes pause and back', async () => {
        const { w, clock } = make()
        await aria(w, PLAY).trigger('click')
        expect(clock.playing.value).toBe(true)
        expect(aria(w, 'Pause (Space)').attributes('data-tip')).toBe('Pause (Space)')
        expect(aria(w, PLAY).exists()).toBe(false)
        expect(w.findComponent(PhPause).exists()).toBe(true)
        expect(w.findComponent(PhPlay).exists()).toBe(false)
        await aria(w, 'Pause (Space)').trigger('click')
        expect(clock.playing.value).toBe(false)
        expect(aria(w, PLAY).exists()).toBe(true)
        expect(w.findComponent(PhPause).exists()).toBe(false)
        expect(w.findComponent(PhPlay).exists()).toBe(true)
    })

    it('the speed list is the clock’s, and picking one sets it as a number', async () => {
        const { w, clock } = make()
        const speed = w.find('select[aria-label^="How fast play walks"]')
        expect(speed.findAll('option').map(o => o.text())).toEqual(['¼×', '½×', '1×', '2×', '4×'])
        await speed.setValue('8')
        expect(clock.speed.value).toBe(8)
    })

    it('the date and the count are as wide as their widest readings', () => {
        const { w, clock } = make()
        expect(w.findAll('.date-btn .sizer').map(s => s.text())).toEqual(clock.dateSizers.value)
        expect(w.findAll('.time-count .sizer').map(s => s.text())).toEqual(['nothing here', '88 events'])
    })
})

describe('MapClockDock: the date box', () => {
    it('the date opens it at the clock’s date, in the calendar’s months, with the year picked out', async () => {
        const select = vi.spyOn(HTMLInputElement.prototype, 'select')
        const { w, clock } = make()
        clock.now.value = 2000 + 40 / 365
        await nextTick()
        await w.find('.date-btn').trigger('click')
        await nextTick()
        const box = w.find('.date-edit')
        expect(box.find('.range-tag').text()).toBe('Go to')
        expect((box.find('input[aria-label="Day"]').element as HTMLInputElement).value).toBe('10')
        expect(box.find('input[aria-label="Day"]').attributes('max')).toBe('28')
        const month = box.find('select[aria-label="Month"]')
        expect(month.findAll('option')).toHaveLength(DEFAULT_CALENDAR_CONFIG.months.length)
        expect((month.element as HTMLSelectElement).value).toBe('1')
        expect(select.mock.contexts.at(-1)).toBe(box.find('input[aria-label="Year"]').element)
    })

    it('Go and Enter take the typed date; a date past the story stops at its end and says why', async () => {
        const { w, clock, say } = make()
        await w.find('.date-btn').trigger('click')
        await w.find('input[aria-label="Year"]').setValue(2006)
        await w.find('.date-edit .tool').trigger('click')
        settle()
        expect(clock.now.value).toBe(2006)
        expect(w.find('.date-edit').exists()).toBe(false)
        await w.find('.date-btn').trigger('click')
        await w.find('input[aria-label="Year"]').setValue(2050)
        await w.find('.date-edit').trigger('keydown', { key: 'Enter' })
        settle()
        expect(clock.now.value).toBe(2010)
        expect(say).toHaveBeenCalledWith('The story runs 2000 – 2010, so that is as far as it goes.', 4000)
    })

    it('Escape and the cross both shut it with the clock where it was', async () => {
        const { w, clock } = make()
        await w.find('.date-btn').trigger('click')
        await w.find('input[aria-label="Year"]').setValue(2006)
        await w.find('.date-edit').trigger('keydown', { key: 'Escape' })
        expect(w.find('.date-edit').exists()).toBe(false)
        await w.find('.date-btn').trigger('click')
        await aria(w, 'Cancel').trigger('click')
        expect(w.find('.date-edit').exists()).toBe(false)
        expect(clock.now.value).toBe(2000)
    })

    it('a calendar without months has no month to pick', async () => {
        const { w, clock } = make()
        clock.calendarCfg.value = { ...DEFAULT_CALENDAR_CONFIG, yearLength: 10, months: [] }
        await w.find('.date-btn').trigger('click')
        expect(w.find('select[aria-label="Month"]').exists()).toBe(false)
        expect(w.find('input[aria-label="Day"]').attributes('max')).toBe('10')
    })
})

describe('MapClockDock: a date range', () => {
    it('opening one swaps the stepper, player and speed for two dates, each opening its own end', async () => {
        const { w, clock } = make()
        clock.now.value = 2008
        await nextTick()
        await aria(w, RANGE).trigger('click')
        expect(clock.rangeOn.value).toBe(true)
        expect(w.find('.time-lead').exists()).toBe(false)
        expect(w.find('select[aria-label^="How fast play walks"]').exists()).toBe(false)
        const back = aria(w, 'Back to one date at a time')
        expect(back.classes()).toContain('on')
        expect(dates(w)).toEqual([clock.dateOf(clock.window0.value), '2008'])
        expect(w.findAll('.date-btn').map(b => b.attributes('data-tip'))).toEqual(['Type where the date range starts', 'Type where the date range ends'])
        await w.findAll('.date-btn')[0]!.trigger('click')
        expect(w.find('.range-tag').text()).toBe('From')
        await w.findAll('.date-btn')[1]!.trigger('click')
        expect(w.find('.range-tag').text()).toBe('To')
        await back.trigger('click')
        expect(clock.rangeOn.value).toBe(false)
        expect(w.find('.date-edit').exists()).toBe(false)
        expect(dates(w)).toEqual(['2008'])
    })

    it('an empty range says nothing here; one date between happenings says nothing at all', async () => {
        const { w } = make()
        expect(w.find('.time-count > span:first-child').text()).toBe('')
        await aria(w, RANGE).trigger('click')
        expect(w.find('.time-count > span:first-child').text()).toBe('nothing here')
        await w.setProps({ here: ['Landing'] })
        expect(w.find('.time-count > span:first-child').text()).toBe('1 event')
        await w.setProps({ here: ['Landing', 'Siege'] })
        expect(w.find('.time-count > span:first-child').text()).toBe('2 events')
        expect(w.find('.time-count').attributes('data-tip')).toBe('Landing\nSiege')
    })
})

describe('MapClockDock: the track', () => {
    it('is the clock’s span, beats, day and dates, and its handles move the clock', async () => {
        const { w, clock } = make()
        const track = w.findComponent(TimeTrack)
        expect(track.props()).toMatchObject({ at: 2000, from: null, min: 2000, max: 2010, ticks: BEATS, step: clock.oneDay.value })
        expect(track.props('label')).toBe(clock.dateOf)
        track.vm.$emit('update:at', 2003)
        await nextTick()
        expect(clock.now.value).toBe(2003)
        await aria(w, RANGE).trigger('click')
        expect(track.props('from')).toBe(clock.rangeFrom.value)
        // Not where the range opens (the trail's fifth of the span back, 2001), so only the event can put it here.
        track.vm.$emit('update:from', 2002.5)
        await nextTick()
        expect(clock.rangeFrom.value).toBe(2002.5)
        expect(track.props('from')).toBe(2002.5)
    })

    it('grabbing it stops play, and holding it is handed up', async () => {
        const { w, clock } = make()
        clock.startPlay()
        const track = w.findComponent(TimeTrack)
        track.vm.$emit('grab')
        expect(clock.playing.value).toBe(false)
        track.vm.$emit('hold', true)
        track.vm.$emit('hold', false)
        expect(w.emitted('hold')).toEqual([[true], [false]])
    })
})

describe('MapClockDock: what goes back to the page', () => {
    it('the camera says which way it is and asks to be turned; the people button asks for the cast window', async () => {
        const { w } = make()
        const fly = 'Fly with the people on the map: into the closest map that holds all of them, and back out when they part'
        expect(aria(w, fly).classes()).not.toContain('on')
        await aria(w, fly).trigger('click')
        expect(w.emitted('toggleAutoFollow')).toHaveLength(1)
        await w.setProps({ autoFollow: true })
        const stop = aria(w, 'Stop flying with them: the map stays where you put it')
        expect(stop.classes()).toContain('on')
        expect(stop.attributes('data-tip')).toBe('Stop flying with them: the map stays where you put it')
        await aria(w, 'Who is where: the cast, in its own window').trigger('click')
        expect(w.emitted('openCast')).toHaveLength(1)
    })

    it('the grip hands its press up, for the page to size the dock with', async () => {
        const { w } = make()
        await w.find('.dock-grip').trigger('pointerdown', { clientX: 40 })
        const e = w.emitted<[PointerEvent]>('resize')![0]![0]
        expect(e.type).toBe('pointerdown')
        expect(e.clientX).toBe(40)
    })
})
