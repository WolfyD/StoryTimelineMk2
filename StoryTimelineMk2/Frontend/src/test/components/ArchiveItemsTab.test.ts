import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'

/**
 * The Archive's Items tab on its own: the chips, the search, the sort, each row's buttons and the
 * ticks for the bulk edit. The page test (ArchiveApp.test.ts) covers the trash these feed.
 */

vi.mock('@/bridge/api', () => ({ BackendAPI: { OpenAddEditItemWindow: vi.fn() } }))
vi.mock('@/components/ArchiveMultiSwitch.vue', () => ({
    default: { name: 'ArchiveMultiSwitch', template: '<i></i>', props: ['modelValue', 'all', 'some', 'empty'], emits: ['update:modelValue', 'all'] },
}))
vi.mock('@/components/ArchiveBulkBar.vue', () => ({
    default: { name: 'ArchiveBulkBar', template: '<div></div>', props: ['timelineId', 'items', 'tags', 'binned', 'stories'], emits: ['trash', 'clear'] },
}))

import ArchiveItemsTab from '@/components/ArchiveItemsTab.vue'
import { BackendAPI } from '@/bridge/api'
import type { TimelineItem } from '@/types/models'

const item = (Id: string, TypeId: number, at: number, over: Record<string, unknown> = {}) =>
    ({ Id, Title: Id, TypeId, TimelineId: 1, AbsoluteStart: at, AbsoluteEnd: at, Description: '', Color: null, ...over }) as unknown as TimelineItem

const ITEMS = [
    item('flood', 1, 100, { Description: 'Water everywhere' }),
    item('winter', 2, 150, { AbsoluteEnd: 160, Color: '#abcdef' }),
    item('fire', 1, 200),
    item('start', 8, 0),
    item('birth', 7, 50),
]

const mounted: VueWrapper[] = []
function open(props: Record<string, unknown> = {}) {
    const w = mount(ArchiveItemsTab, {
        props: {
            timelineId: 3, items: ITEMS, hidden: new Set(['birth']), loading: false, icons: {},
            when: (i: TimelineItem) => `at ${i.AbsoluteStart}`, tags: [], binned: [], stories: [], revealing: null,
            ...props,
        },
    })
    mounted.push(w)
    return w
}
const titles = (w: VueWrapper) => w.findAll('.ar-row-title').map(b => b.text())
const row = (w: VueWrapper, title: string) => w.findAll('.ar-row').find(r => r.find('.ar-row-title').text() === title)!
const chip = (w: VueWrapper, label: string) => w.findAll('.ar-chip').find(c => c.text().startsWith(label))!
async function multi(w: VueWrapper) {
    w.findComponent({ name: 'ArchiveMultiSwitch' }).vm.$emit('update:modelValue', true)
    await flushPromises()
}
const bar = (w: VueWrapper) => w.findComponent({ name: 'ArchiveBulkBar' })

beforeEach(() => vi.clearAllMocks())
afterEach(() => { while (mounted.length) mounted.pop()!.unmount() })

describe('ArchiveItemsTab', () => {
    it('lists the items by date, each with its date, description and colour', () => {
        const w = open()
        expect(titles(w)).toEqual(['start', 'birth', 'flood', 'winter', 'fire'])
        expect(row(w, 'flood').find('.ar-row-date').text()).toBe('at 100')
        expect(row(w, 'flood').find('.ar-row-desc').text()).toBe('Water everywhere')
        expect(row(w, 'fire').find('.ar-row-desc').exists()).toBe(false)
        expect(row(w, 'winter').classes()).toContain('ar-row--coloured')
        expect(row(w, 'winter').attributes('style')).toContain('--item-colour: #abcdef')
    })

    it('the chips count each kind and narrow to one; All counts the markers too', async () => {
        const w = open()
        expect(chip(w, 'All').text()).toBe('All 5')
        expect(chip(w, 'Events').text()).toBe('Events 2')
        expect(chip(w, 'Ages').text()).toBe('Ages 0')
        await chip(w, 'Events').trigger('click')
        expect(chip(w, 'Events').classes()).toContain('ar-chip--on')
        expect(titles(w)).toEqual(['flood', 'fire'])
        await chip(w, 'Ages').trigger('click')
        expect(w.find('.ar-empty').text()).toBe('Nothing of this kind yet.')
    })

    it('the search narrows by title and says when nothing matches; the sort reorders', async () => {
        const w = open()
        await w.find('.ar-search input').setValue('fi')
        expect(titles(w)).toEqual(['fire'])
        await w.find('.ar-search input').setValue('zebra')
        expect(w.find('.ar-empty').text()).toBe('Nothing matches “zebra”.')
        await w.find('.ar-search input').setValue('')
        await w.find('.ar-sort').setValue('name')
        expect(titles(w)).toEqual(['birth', 'fire', 'flood', 'start', 'winter'])
    })

    it('says it is loading until the page has read the timeline', () => {
        expect(open({ loading: true }).find('.ar-empty').text()).toBe('Loading…')
    })

    it('a title opens, the crosshair jumps, the pencil edits, the bin trashes', async () => {
        const w = open()
        await row(w, 'fire').find('.ar-row-title').trigger('click')
        await row(w, 'fire').find('[aria-label="Jump to it"]').trigger('click')
        await row(w, 'fire').find('[aria-label="Move to the trash"]').trigger('click')
        await row(w, 'fire').find('[aria-label="Edit"]').trigger('click')
        expect(w.emitted('open')).toEqual([[ITEMS[2]]])
        expect(w.emitted('jump')).toEqual([[ITEMS[2]]])
        expect(w.emitted('trash')).toEqual([[ITEMS[2]]])
        expect(BackendAPI.OpenAddEditItemWindow).toHaveBeenCalledWith(3, 'fire')
        // The timeline's own markers are not edited from here.
        expect(row(w, 'start').find('[aria-label="Edit"]').exists()).toBe(false)
    })

    it('a hidden birth is marked, and offers Show on timeline instead of a jump, once at a time', async () => {
        const w = open()
        const birth = row(w, 'birth')
        expect(birth.classes()).toContain('ar-row--hidden')
        expect(birth.find('.ar-pill').text()).toBe('hidden')
        expect(birth.find('[aria-label="Jump to it"]').exists()).toBe(false)
        expect(row(w, 'fire').find('.ar-pill').exists()).toBe(false)
        await birth.find('.ar-btn').trigger('click')
        expect(w.emitted('reveal')).toEqual([[ITEMS[4]]])

        await w.setProps({ revealing: 'birth' })
        expect(row(w, 'birth').find('.ar-btn').attributes('disabled')).toBeDefined()
    })

    it('ticks only what can be edited together, and hands the ticked ones to the bulk bar', async () => {
        const w = open()
        expect(w.find('input.ar-pick').exists()).toBe(false)
        await multi(w)
        // The markers are the timeline's own and a hidden birth is rebuilt, not read.
        expect(row(w, 'start').find('input.ar-pick').exists()).toBe(false)
        expect(row(w, 'birth').find('input.ar-pick').exists()).toBe(false)
        expect(bar(w).exists()).toBe(false)

        await row(w, 'fire').find('input.ar-pick').trigger('click')
        await row(w, 'flood').find('input.ar-pick').trigger('click')
        expect(row(w, 'fire').classes()).toContain('ar-row--picked')
        expect((bar(w).props('items') as TimelineItem[]).map(i => i.Id)).toEqual(['flood', 'fire'])
        expect(bar(w).props('timelineId')).toBe(3)

        bar(w).vm.$emit('trash')
        expect(w.emitted('trash')).toEqual([[ITEMS[0]], [ITEMS[2]]])
        bar(w).vm.$emit('clear')
        await flushPromises()
        expect(bar(w).exists()).toBe(false)
    })

    it('the switch says whether there is anything to tick, and whether all of it is', async () => {
        const w = open()
        await multi(w)
        const sw = () => w.findComponent({ name: 'ArchiveMultiSwitch' })
        expect(sw().props()).toMatchObject({ all: false, some: false, empty: false })
        sw().vm.$emit('all')
        await flushPromises()
        expect(sw().props()).toMatchObject({ all: true, some: true })
        expect((bar(w).props('items') as TimelineItem[]).map(i => i.Id)).toEqual(['flood', 'winter', 'fire'])
        await chip(w, 'Ages').trigger('click')
        expect(sw().props('empty')).toBe(true)
    })

    it('a ticked item that leaves the list comes back unticked; one a chip hides stays ticked', async () => {
        const w = open()
        await multi(w)
        await row(w, 'fire').find('input.ar-pick').trigger('click')
        await row(w, 'flood').find('input.ar-pick').trigger('click')

        await chip(w, 'Periods').trigger('click')
        await chip(w, 'All').trigger('click')
        expect((bar(w).props('items') as TimelineItem[]).map(i => i.Id)).toEqual(['flood', 'fire'])

        await w.setProps({ items: ITEMS.filter(i => i.Id !== 'fire') })
        await w.setProps({ items: ITEMS })
        expect(row(w, 'fire').classes()).not.toContain('ar-row--picked')
        expect((bar(w).props('items') as TimelineItem[]).map(i => i.Id)).toEqual(['flood'])
    })
})
