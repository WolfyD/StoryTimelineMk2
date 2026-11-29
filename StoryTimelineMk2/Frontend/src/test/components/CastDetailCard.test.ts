import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import type { CastDetail } from '@/utils/mapCast'

/**
 * The one picked out, in the cast window. The page's own tests (MapCastApp.test.ts) prove it is sent on
 * to the map; here it is what the card shows and what it asks for. `reveal` is watched rather than run:
 * jsdom lays nothing out, so there is no scrolling to see.
 */

const r = vi.hoisted(() => ({ reveal: vi.fn() }))
vi.mock('@/utils/modal', async importOriginal => ({ ...(await importOriginal<object>()), reveal: r.reveal }))

import CastDetailCard from '@/components/CastDetailCard.vue'

const detail = (over: Partial<CastDetail> = {}): CastDetail => ({
    id: 'ada', name: 'Ada', colour: '#112233',
    now: { text: 'At the Mill', why: 'The harvest' },
    stops: [
        { from: 50, to: 80, date: '1201', place: 'Mill', event: 'Born' },
        { from: 90, to: 120, date: '1203', place: 'Harbour', event: 'Sails' },
        { from: 150, to: 160, date: '1205', place: 'Keep', event: 'Crowned' },
    ],
    trips: 2, places: 3, road: '1 year', distance: '300 miles',
    company: [],
    ...over,
})
const clock = (at = 100, from: number | null = null) => ({ at, from, text: 'Spring 1203' })
const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `C${i}`, colour: '#000000', n: n - i }))

function card(props: Record<string, unknown> = {}, attrs: Record<string, unknown> = {}) {
    return mount(CastDetailCard, { props: { detail: detail(), clock: clock(), hover: null, ...props }, attrs })
}
const stops = (w: ReturnType<typeof card>) => w.findAll('.who-stops button')
const flags = (w: ReturnType<typeof card>, c: string) => stops(w).map(s => s.classes().includes(c))
const chips = (w: ReturnType<typeof card>) => w.findAll('.who-company .chip')
const text = (w: ReturnType<typeof card>) => w.text().replace(/\s+/g, ' ')

beforeEach(() => r.reveal.mockClear())

describe('CastDetailCard — who and where', () => {
    it('names them in their colour, says where they are and why, and the X puts them back', async () => {
        const w = card()
        expect(w.find('.who-name').text()).toBe('Ada')
        expect(w.find('.who-head .place-dot').attributes('style')).toContain('background: #112233')
        expect(w.find('.who-now').text()).toBe('At the Mill')
        expect(w.find('.side-note').text()).toBe('The harvest')
        await w.find('.who-head button').trigger('click')
        expect(w.emitted('spot')).toEqual([[null]])
    })

    it('with no reason given, says only where', () => {
        expect(card({ detail: detail({ now: { text: 'Somewhere', why: null } }) }).find('.side-note').exists()).toBe(false)
    })

    it('says how far they went over the story, or over the range while one is open', () => {
        expect(text(card())).toContain('In all: 2 journeys, 3 places, 1 year on the road, 300 miles')
        expect(text(card({ clock: clock(100, 85) }))).toContain('In this range: 2 journeys')
        // A range that starts at the story's very beginning is still a range.
        expect(text(card({ clock: clock(100, 0) }))).toContain('In this range: 2 journeys')
    })

    it('one of each in the singular; no road without a journey, no distance it could not measure', () => {
        const w = card({ detail: detail({ trips: 1, places: 1, distance: null, stops: [detail().stops[0]!] }) })
        expect(text(w)).toContain('In all: 1 journey, 1 place, 1 year on the road 1 stop')
        const still = card({ detail: detail({ trips: 0 }) })
        expect(text(still)).toContain('In all: 0 journeys, 3 places, 300 miles')
        expect(text(still)).not.toContain('on the road')
    })

    it('takes a height set on it from outside', () => {
        expect(card({}, { style: 'height: 240px' }).find('.who-block').attributes('style')).toContain('height: 240px')
    })
})

describe('CastDetailCard — their company', () => {
    it('has no company section when they met nobody', () => {
        expect(card().find('.who-company').exists()).toBe(false)
    })

    it('lists who they were with, how often, and who is pointed at', () => {
        const w = card({ detail: detail({ company: people(2) }), hover: 'c1' })
        expect(chips(w).map(c => c.text().replace(/\s+/g, ' '))).toEqual(['C0 2', 'C1 1'])
        expect(chips(w).map(c => c.classes().includes('hot'))).toEqual([false, true])
        expect(chips(w).map(c => c.attributes('data-tip'))).toEqual(['2 events together — pick them out', '1 event together — pick them out'])
        expect(chips(w)[0]!.find('.place-dot').attributes('style')).toContain('background: #000000')
    })

    it('a click picks them out; pointing at them and away says so', async () => {
        const w = card({ detail: detail({ company: people(2) }) })
        await chips(w)[1]!.trigger('click')
        await chips(w)[0]!.trigger('mouseenter')
        await chips(w)[0]!.trigger('mouseleave')
        expect(w.emitted('spot')).toEqual([['c1']])
        expect(w.emitted('hover')).toEqual([['c0'], [null]])
    })

    it('a dozen until asked for the rest; no "more" when a dozen is all', async () => {
        const w = card({ detail: detail({ company: people(15) }) })
        expect(chips(w)).toHaveLength(13)
        expect(chips(w).at(-1)!.text()).toBe('+3 more')
        await chips(w).at(-1)!.trigger('click')
        expect(chips(w)).toHaveLength(15)
        expect(w.text()).not.toContain('more')
        expect(chips(card({ detail: detail({ company: people(12) }) }))).toHaveLength(12)
    })

    it('the next person starts at a dozen again, but the same one sent anew keeps them all', async () => {
        const w = card({ detail: detail({ company: people(15) }) })
        await chips(w).at(-1)!.trigger('click')
        await w.setProps({ detail: detail({ company: people(15) }) })
        expect(chips(w)).toHaveLength(15)
        await w.setProps({ detail: detail({ id: 'bo', company: people(15) }) })
        expect(chips(w)).toHaveLength(13)
    })
})

describe('CastDetailCard — their stops', () => {
    it('lists each with its date, place and event, and a click sets the clock there', async () => {
        const w = card()
        expect(stops(w).map(s => [s.find('.stop-date').text(), s.find('.stop-place').text(), s.find('.stop-event').text()]))
            .toEqual([['1201', 'Mill', 'Born'], ['1203', 'Harbour', 'Sails'], ['1205', 'Keep', 'Crowned']])
        expect(stops(w)[1]!.attributes('data-tip')).toBe("Sails — set the map's clock here")
        expect(text(w)).toContain('3 stops')
        await stops(w)[2]!.trigger('click')
        expect(w.emitted('clock')).toEqual([[150]])
    })

    it('marks the last one reached, and fades the ones still to come', () => {
        const w = card()
        expect(flags(w, 'now')).toEqual([false, true, false])
        expect(flags(w, 'faint')).toEqual([false, false, true])
        // Reached the moment it starts, and so not still to come.
        expect(flags(card({ clock: clock(150) }), 'now')).toEqual([false, false, true])
        expect(flags(card({ clock: clock(150) }), 'faint')).toEqual([false, false, false])
        // Before any of them: none reached, all to come.
        const early = card({ clock: clock(10) })
        expect(flags(early, 'now')).toEqual([false, false, false])
        expect(flags(early, 'faint')).toEqual([true, true, true])
    })

    it('in a range, fades the ones outside it, touching ends counted in', () => {
        expect(flags(card({ clock: clock(100, 85) }), 'faint')).toEqual([true, false, true])
        expect(flags(card({ clock: clock(150, 80) }), 'faint')).toEqual([false, false, false])
    })

    it('keeps the one reached in view: on opening, as the clock passes another, and for the next person', async () => {
        const w = card()
        await flushPromises()
        expect(r.reveal).toHaveBeenCalledTimes(1)
        const [list, row] = r.reveal.mock.calls[0]!
        expect(list).toBe(w.find('.who-stops').element)
        expect(row).toBe(stops(w)[1]!.element)
        // A tick that stays at the same stop scrolls nothing.
        await w.setProps({ clock: clock(110) })
        await flushPromises()
        expect(r.reveal).toHaveBeenCalledTimes(1)
        await w.setProps({ clock: clock(155) })
        await flushPromises()
        expect(r.reveal).toHaveBeenCalledTimes(2)
        expect(r.reveal.mock.calls[1]![1]).toBe(stops(w)[2]!.element)
        await w.setProps({ detail: detail({ id: 'bo' }) })
        await flushPromises()
        expect(r.reveal).toHaveBeenCalledTimes(3)
    })
})
