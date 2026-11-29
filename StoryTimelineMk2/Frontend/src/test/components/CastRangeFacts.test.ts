import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import CastRangeFacts from '@/components/CastRangeFacts.vue'
import type { RangeFacts } from '@/utils/mapCast'

/** A range on the map in words, in the cast window. The page's own tests (MapCastApp.test.ts) prove the wiring. */

const facts = (over: Partial<RangeFacts> = {}): RangeFacts => ({
    moved: 2, trips: 3, roads: 2, busiest: { text: 'the Mill', people: 4 }, stay: { text: 'Ada at the Keep', long: '2 years' },
    meetings: [{ text: 'the Harbour', n: 2 }, { text: 'the Mill', n: 5 }], faint: 2, parties: ['Ada + 2', 'Bo + 1'], ...over,
})
const lines = (w: ReturnType<typeof mount>) => w.findAll('p').map(p => p.text().replace(/\s+/g, ' '))

beforeEach(() => localStorage.clear())

describe('CastRangeFacts', () => {
    it('says who travelled, where was busiest, what was faint, who went together, the longest stay and the meetings', () => {
        const w = mount(CastRangeFacts, { props: { facts: facts() } })
        expect(lines(w)).toEqual([
            '2 people travelled, 3 journeys along 2 roads',
            'Busiest: the Mill 4',
            '+2 minor roads drawn faint',
            'Together: Ada + 2 · Bo + 1',
            'Longest stay: Ada at the Keep, 2 years',
            'Met at the Harbour 2',
            'Met at the Mill 5',
        ])
        expect(w.findAll('.pin-count').map(s => s.text())).toEqual(['4', '2', '5'])
        expect(w.find('[data-tip]').text()).toContain('Together')
        expect(w.find('.side-head').text()).toBe('In this range')
    })

    it('one of each is said in the singular', () => {
        const w = mount(CastRangeFacts, { props: { facts: facts({ moved: 1, trips: 1, roads: 1, faint: 1 }) } })
        expect(lines(w)).toContain('1 person travelled, 1 journey along 1 road')
        expect(lines(w)).toContain('+1 minor road drawn faint')
    })

    it('leaves out what is not there', () => {
        const w = mount(CastRangeFacts, {
            props: { facts: facts({ busiest: undefined, faint: 0, parties: [], stay: undefined, meetings: [] }) },
        })
        expect(lines(w)).toEqual(['2 people travelled, 3 journeys along 2 roads'])
    })

    it('with nobody moving says so, and still has the longest stay and the meetings', () => {
        const w = mount(CastRangeFacts, { props: { facts: facts({ trips: 0 }) } })
        expect(lines(w)).toEqual([
            'Nobody shown moved between places here.',
            'Longest stay: Ada at the Keep, 2 years',
            'Met at the Harbour 2',
            'Met at the Mill 5',
        ])
    })

    it('folds away to its heading and back, and remembers which on this machine', async () => {
        const w = mount(CastRangeFacts, { props: { facts: facts() } })
        const head = w.find('.fold-head')
        expect(head.attributes('aria-expanded')).toBe('true')
        expect(w.find('.fold-caret').classes()).toContain('open')
        await head.trigger('click')
        expect(head.attributes('aria-expanded')).toBe('false')
        expect(w.find('.fold-caret').classes()).not.toContain('open')
        expect(w.findAll('p')).toHaveLength(0)
        expect(localStorage.getItem('mapCastRangeFolded')).toBe('1')
        await head.trigger('click')
        expect(w.findAll('p')).toHaveLength(7)
        expect(localStorage.getItem('mapCastRangeFolded')).toBe('0')
    })

    it('opens folded if it was left folded, and open otherwise', () => {
        localStorage.setItem('mapCastRangeFolded', '1')
        expect(mount(CastRangeFacts, { props: { facts: facts() } }).findAll('p')).toHaveLength(0)
        localStorage.setItem('mapCastRangeFolded', '0')
        expect(mount(CastRangeFacts, { props: { facts: facts() } }).findAll('p')).toHaveLength(7)
    })
})
