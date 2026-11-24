import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({ logError: vi.fn(async () => 'logged'), BackendAPI: {} }))

import TimelineSearchPanel from '@/components/TimelineSearchPanel.vue'
import { useTimelineStore } from '@/stores/timelineStore'
import type { FilterRule, TimelineItem } from '@/types/models'

const item = (Id: string, AbsoluteStart: number, extra: Partial<TimelineItem> = {}) =>
  ({ Id, TimelineId: 1, Title: Id, TypeId: 1, AbsoluteStart, AbsoluteEnd: AbsoluteStart, Description: '', ...extra }) as unknown as TimelineItem

let store: ReturnType<typeof useTimelineStore>

beforeEach(() => {
  setActivePinia(createPinia())
  store = useTimelineStore()
  store.items = [
    item('Siege of Ard', 1210),
    item('Royal birth', 1150, { Description: 'the heir' }),
    item('Coronation', 1180.5),
    item('', 1300, { Description: 'a siege nobody named' }),
    item('Harvest', 1100),
  ]
  store.itemTagMap = new Map([['Harvest', [{ TagName: 'Siege supplies' }]]]) as never
  store.centerAbsoluteTime = 1160
  Element.prototype.setPointerCapture = vi.fn()
  Element.prototype.scrollIntoView = vi.fn()
})

const make = () => mount(TimelineSearchPanel, { attachTo: document.body, global: { stubs: { teleport: true } } })
type W = ReturnType<typeof make>
const box = (w: W) => w.find('input')
const count = (w: W) => w.find('.count').text()
const rows = (w: W) => w.findAll('.list .title').map(t => t.text())
const jumps = (w: W) => (w.emitted('jump') ?? []).map(([i]) => (i as TimelineItem).Id)
const key = (w: W, k: string, shiftKey = false) => box(w).trigger('keydown', { key: k, shiftKey })

describe('TimelineSearchPanel', () => {
  it('opens in the top right corner with the box focused, and says nothing until something is typed', async () => {
    const w = make()
    expect(document.activeElement).toBe(box(w).element)
    await flushPromises()
    expect(w.find('.tl-search').attributes('style')).toBe('left: 1000px; top: 92px;')
    expect(count(w)).toBe('')
    expect(w.find('.list').exists()).toBe(false)
    expect(w.findAll('.bar button').every(b => b.attributes('disabled') !== undefined)).toBe(true)
    w.unmount()
  })

  it('finds by title, description and tag, in date order, with each one\'s date', async () => {
    const w = make()
    await box(w).setValue('SIEGE')
    expect(rows(w)).toEqual(['Harvest', 'Siege of Ard', 'Untitled'])
    expect(count(w)).toBe('3 found')
    const when = w.findAll('.list .when').map(t => t.text())
    expect(when[0], 'a year boundary reads as the year alone').toBe('1100')
    await box(w).setValue('coronation')
    const mid = w.find('.list .when').text()
    expect(mid, 'inside a year it names the day').toMatch(/ 1180$/)
    expect(mid).not.toBe('1180')
    w.unmount()
  })

  it('Enter steps forward from the view and Shift+Enter back, wrapping, and each step jumps there', async () => {
    const w = make()
    await box(w).setValue('i')   // Harvest 1100, Royal birth 1150, Coronation 1180.5, Siege of Ard 1210 (and the unnamed 1300)
    await key(w, 'Enter')
    expect(jumps(w), 'the first match at or past the view (1160)').toEqual(['Coronation'])
    expect(count(w)).toBe('3 of 5')
    await key(w, 'Enter')
    await key(w, 'Enter', true)
    await key(w, 'Enter', true)
    expect(jumps(w)).toEqual(['Coronation', 'Siege of Ard', 'Coronation', 'Royal birth'])
    expect(w.find('.list .on .title').text()).toBe('Royal birth')
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    w.unmount()
  })

  it('Shift+Enter first goes to the last match before the view', async () => {
    const w = make()
    await box(w).setValue('i')
    await key(w, 'Enter', true)
    expect(jumps(w)).toEqual(['Royal birth'])
    w.unmount()
  })

  it('the arrows step too, and a click on a row jumps to that one', async () => {
    const w = make()
    await box(w).setValue('siege')
    await w.find('[aria-label="Next match"]').trigger('click')
    await w.find('[aria-label="Previous match"]').trigger('click')
    await w.findAll('.list button')[2].trigger('click')
    expect(jumps(w)).toEqual(['Siege of Ard', 'Harvest', ''])
    expect(count(w)).toBe('3 of 3')
    w.unmount()
  })

  it('a new query starts again from the view', async () => {
    const w = make()
    await box(w).setValue('siege')
    await key(w, 'Enter')
    await box(w).setValue('siege of')
    expect(count(w)).toBe('1 found')
    w.unmount()
  })

  it('says when nothing matches, and the arrows do nothing', async () => {
    const w = make()
    await box(w).setValue('dragons')
    expect(count(w)).toBe('No matches')
    expect(w.find('.list').exists()).toBe(false)
    await key(w, 'Enter')
    expect(w.emitted('jump')).toBeUndefined()
    w.unmount()
  })

  it('does not find what the filter hides, but does find what it only dims', async () => {
    const hideType2 = { Id: 'r', TimelineId: 1, Dimension: 'type', ParamsJson: '{"typeId":2}', Label: 'r', State: 'negative', SortOrder: 0 } as FilterRule
    store.items = [item('Siege', 1200, { TypeId: 2 }), item('Siege camp', 1201)]
    store.filterRules = [hideType2]
    store.filterDisplayMode = 'hidden' as never
    const w = make()
    await box(w).setValue('siege')
    expect(rows(w)).toEqual(['Siege camp'])
    store.filterDisplayMode = 'dimmed' as never
    await flushPromises()
    expect(rows(w)).toEqual(['Siege', 'Siege camp'])
    w.unmount()
  })

  it('Esc closes it, and goes no further', async () => {
    const outside = vi.fn()
    window.addEventListener('keydown', outside)
    const w = make()
    await key(w, 'Escape')
    expect(w.emitted('close')).toHaveLength(1)
    expect(outside).not.toHaveBeenCalled()
    window.removeEventListener('keydown', outside)
    w.unmount()
  })

  it('the X closes it, and pressing it starts no drag', async () => {
    const w = make()
    await w.find('.head button').trigger('pointerdown', { pointerId: 1 })
    await w.find('.head button').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
    expect(Element.prototype.setPointerCapture).not.toHaveBeenCalled()
    w.unmount()
  })

  it('dragged by its head it moves, stays on screen, and opens there next time', async () => {
    const w = make()
    const head = w.find('.head')
    await head.trigger('pointerdown', { clientX: 1000, clientY: 92, pointerId: 1 })
    await head.trigger('pointermove', { clientX: 600, clientY: 300 })
    expect(w.find('.tl-search').attributes('style')).toBe('left: 600px; top: 300px;')
    await head.trigger('pointermove', { clientX: -500, clientY: 5000 })
    expect(w.find('.tl-search').attributes('style'), 'pulled back inside the window').toBe('left: 4px; top: 764px;')
    await head.trigger('lostpointercapture')
    await head.trigger('pointermove', { clientX: 300, clientY: 300 })
    expect(w.find('.tl-search').attributes('style'), 'let go, it stays').toBe('left: 4px; top: 764px;')
    w.unmount()

    const again = make()
    await flushPromises()
    expect(again.find('.tl-search').attributes('style')).toBe('left: 4px; top: 764px;')
    again.unmount()
  })
})
