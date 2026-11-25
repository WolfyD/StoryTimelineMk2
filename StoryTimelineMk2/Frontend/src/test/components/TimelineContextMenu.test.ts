import { describe, it, expect, afterEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import TimelineContextMenu, { type ContextMenuState } from '@/components/TimelineContextMenu.vue'

const menu = (over: Partial<ContextMenuState> = {}): ContextMenuState =>
    ({ x: 50, y: 60, type: 'addItems', itemTitle: '', itemTypeId: 1, boundaryLabel: '', ...over })

function make(m: ContextMenuState, over: { readOnly?: boolean; hasTimelineStart?: boolean; hasTimelineEnd?: boolean } = {}) {
    return mount(TimelineContextMenu, {
        props: { menu: m, readOnly: false, hasTimelineStart: false, hasTimelineEnd: false, ...over },
        global: { stubs: { teleport: true } },
    })
}
const rows = (w: ReturnType<typeof make>) => w.findAll('.menu-item').map(b => b.text())

afterEach(() => vi.restoreAllMocks())

describe('TimelineContextMenu', () => {
    it('on the empty canvas offers the five item types, the distance points and Special', () => {
        expect(rows(make(menu()))).toEqual(['Event', 'Period', 'Age', 'Picture', 'Note', 'Distance – From', 'Distance – To', 'Special', 'Bookmark', 'Timeline Start', 'Timeline End'])
    })

    it('read-only, only the distance points are left', () => {
        expect(rows(make(menu(), { readOnly: true }))).toEqual(['Distance – From', 'Distance – To'])
        expect(rows(make(menu({ type: 'item', itemTitle: 'X' }), { readOnly: true }))).toEqual(['Distance – From', 'Distance – To'])
    })

    it('each row says what was picked', async () => {
        const w = make(menu())
        const click = (text: string) => w.findAll('.menu-item').find(b => b.text() === text)!.trigger('click')
        await click('Period'); await click('Distance – To'); await click('Bookmark'); await click('Timeline End')
        expect(w.emitted('addItem')).toEqual([[2]])
        expect(w.emitted('distance')).toEqual([['to']])
        expect(w.emitted('bookmark')).toHaveLength(1)
        expect(w.emitted('boundary')).toEqual([[9]])
    })

    it('a boundary already there is disabled', () => {
        const w = make(menu(), { hasTimelineStart: true })
        const start = w.findAll('button.menu-item').find(b => b.text() === 'Timeline Start')!
        expect(start.attributes('disabled')).toBeDefined()
    })

    it('on an item: named in the header; a character adds its three rows; a range adds Calculate Distance', async () => {
        const plain = make(menu({ type: 'item', itemTitle: 'Coronation' }))
        expect(plain.find('.menu-header').text()).toBe('Coronation')
        expect(rows(plain)).toEqual(['Edit', 'Distance – From', 'Distance – To', 'Delete'])
        expect(rows(make(menu({ type: 'item', itemTypeId: 7 })))).toEqual(['Edit', 'Edit character', 'Their timeline', 'Family tree', 'Distance – From', 'Distance – To', 'Delete'])
        const period = make(menu({ type: 'item', itemTypeId: 2 }))
        await period.findAll('.menu-item').find(b => b.text() === 'Calculate Distance')!.trigger('click')
        expect(period.emitted('distance')).toEqual([['both']])
    })

    it('on a boundary flag: its name and Remove marker', async () => {
        const w = make(menu({ type: 'boundary', boundaryLabel: 'Timeline End' }))
        expect(w.find('.menu-header').text()).toBe('Timeline End')
        await w.find('.menu-item').trigger('click')
        expect(w.emitted('removeBoundary')).toHaveLength(1)
    })

    it('a press on the backdrop closes it', async () => {
        const w = make(menu())
        await w.find('.context-menu-backdrop').trigger('mousedown')
        expect(w.emitted('close')).toHaveLength(1)
    })

    it('opened at the corner, it is pulled whole into the window by its drawn size', async () => {
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 200, height: 330 } as DOMRect)
        const w = make(menu({ type: 'item', itemTypeId: 7, x: window.innerWidth - 1, y: window.innerHeight - 1 }))
        await nextTick()
        const style = w.find('.context-menu').attributes('style')
        expect(style).toContain(`left: ${window.innerWidth - 204}px`)
        expect(style).toContain(`top: ${window.innerHeight - 334}px`)
    })
})
