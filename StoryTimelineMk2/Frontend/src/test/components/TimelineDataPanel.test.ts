import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({ logError: vi.fn(async () => 'logged'), BackendAPI: {} }))
vi.mock('@/utils/itemDetails', () => ({ getItemDetails: vi.fn() }))

import TimelineDataPanel from '@/components/TimelineDataPanel.vue'
import { getItemDetails } from '@/utils/itemDetails'
import { useTimelineStore } from '@/stores/timelineStore'
import type { LayoutSettings, TimelineItem, TimelineProject } from '@/types/models'

const details = getItemDetails as ReturnType<typeof vi.fn>
// One year either side of the centre.
const LS = { TimelineDataRangeWidth: 200, TimelineTickDistance: 100 } as LayoutSettings
const item = (Id: string, TypeId: number, AbsoluteStart: number, extra: Partial<TimelineItem> = {}) =>
  ({ Id, TimelineId: 1, Title: `T-${Id}`, TypeId, AbsoluteStart, AbsoluteEnd: AbsoluteStart, Importance: 0, Description: '', Content: '', ...extra }) as unknown as TimelineItem

let store: ReturnType<typeof useTimelineStore>
async function make(items: TimelineItem[], layoutSettings: LayoutSettings | null = LS) {
  store.items = items
  const w = mount(TimelineDataPanel, { props: { layoutSettings }, global: { stubs: { LightboxOverlay: true, TimelineItemViewModal: true } } })
  await vi.advanceTimersByTimeAsync(300)
  return w
}
type W = Awaited<ReturnType<typeof make>>
const titles = (w: W, cls: string) => w.findAll(cls).map(t => t.text())
const views = (w: W) => w.findAllComponents({ name: 'TimelineItemViewModal' })

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  setActivePinia(createPinia())
  store = useTimelineStore()
  store.centerAbsoluteTime = 100
  store.lodProfile = [{ index: 3, formatKey: 'YEARS', stepFraction: 1 } as never]
  store.currentLodIndex = 3
  store.layoutSettings = LS
  details.mockResolvedValue({ Pictures: [] })
})
afterEach(() => vi.useRealTimers())

describe('TimelineDataPanel', () => {
  it('lists ages, then periods, then the rest: most important first, then nearest', async () => {
    const w = await make([
      item('age', 3, 50, { AbsoluteEnd: 150, Description: 'The long age' }),
      item('per', 2, 99.5, { AbsoluteEnd: 100.5 }),
      item('near', 1, 100.1), item('far', 1, 100.9), item('big', 1, 100.8, { Importance: 5 }),
      item('note', 5, 100.2, { Content: 'body text' }),
    ])
    expect(titles(w, '.data-age-title')).toEqual(['T-age'])
    expect(titles(w, '.data-age-desc')).toEqual(['The long age'])
    expect(titles(w, '.data-period-title')).toEqual(['T-per'])
    expect(titles(w, '.data-item-title')).toEqual(['T-big', 'T-near', 'T-note', 'T-far'])
    expect(titles(w, '.data-item-content')).toEqual(['body text'])
  })

  it('leaves out what is out of range, hidden from notes, bookmarks and the timeline ends', async () => {
    const w = await make([
      item('ok', 1, 100), item('out', 1, 102), item('hidden', 1, 100, { ShowInNotes: false }),
      item('bm', 6, 100), item('start', 8, 100), item('end', 9, 100),
    ])
    expect(titles(w, '.data-item-title')).toEqual(['T-ok'])
  })

  it('nothing in range, or no layout settings, says so', async () => {
    expect((await make([item('out', 1, 300)])).find('.data-empty').text()).toBe('Nothing in range')
    expect((await make([item('ok', 1, 100)], null)).find('.data-empty').exists()).toBe(true)
  })

  it("an item's first picture shows, once fetched, and opens the lightbox", async () => {
    details.mockResolvedValue({ Pictures: [{ ThumbPath: 'a.thumb.png', FilePath: 'a.png' }, { ThumbPath: 'b.thumb.png', FilePath: 'b.png' }] })
    const w = await make([item('pic', 1, 100)])
    expect(w.find('.data-item-image img').attributes('src')).toContain('a.thumb.png')
    await w.find('.data-item-image').trigger('click')
    expect(w.findComponent({ name: 'LightboxOverlay' }).props('src')).toContain('a.png')
  })

  it('each item is fetched once, not again on every pan', async () => {
    const it1 = item('a', 1, 100)
    await make([it1])
    store.centerAbsoluteTime = 100.2
    await vi.advanceTimersByTimeAsync(300)
    expect(details).toHaveBeenCalledTimes(1)
  })

  it('Locate pulses the item on the canvas, then opens it to read', async () => {
    const w = await make([item('a', 1, 100)])
    await w.find('.data-item .data-item-focus-btn').trigger('click')
    expect(store.pulseItemId).toBe('a')
    expect(w.find('.data-item').classes()).toContain('highlighted')
    expect(views(w)).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1000)
    expect(views(w)).toHaveLength(1)
    expect(views(w)[0]!.props('viewOnly')).toBeFalsy()
    views(w)[0]!.vm.$emit('close')
    await vi.advanceTimersByTimeAsync(0)
    expect(views(w)).toHaveLength(0)
  })

  it('the reference timeline has its own section, shifted, view only', async () => {
    store.reference = {
      project: { Title: 'Other' } as TimelineProject, shift: 5,
      items: [item('r1', 1, 95.5), item('r2', 1, 60), item('rb', 6, 95)],
    }
    const w = await make([])
    expect(w.find('.data-ref-title').text()).toBe('Reference — Other')
    expect(w.find('.data-ref-shift').text()).toBe('shifted +5 years')
    expect(titles(w, '.data-ref-item-title')).toEqual(['T-r1'])
    await w.find('.data-ref-item .data-item-focus-btn').trigger('click')
    expect(store.pulseItemId, 'nothing to locate on this canvas').toBeNull()
    expect(views(w)[0]!.props('viewOnly')).toBe(true)
  })

  it('a reference with nothing in range says so', async () => {
    store.reference = { project: { Title: '' } as TimelineProject, shift: 0, items: [] }
    const w = await make([])
    expect(w.find('.data-ref-title').text()).toBe('Reference — Untitled')
    expect(w.find('.data-ref-shift').exists()).toBe(false)
    expect(w.find('.data-ref-empty').exists()).toBe(true)
  })
})
