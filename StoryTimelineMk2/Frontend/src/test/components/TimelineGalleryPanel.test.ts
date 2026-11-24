import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({ logError: vi.fn(async () => 'logged'), BackendAPI: {} }))
vi.mock('@/utils/itemDetails', () => ({ getItemDetails: vi.fn() }))

import TimelineGalleryPanel from '@/components/TimelineGalleryPanel.vue'
import CalendarPanel from '@/components/CalendarPanel.vue'
import { getItemDetails } from '@/utils/itemDetails'
import { useTimelineStore } from '@/stores/timelineStore'
import type { ItemForEdit, LayoutSettings, TimelineItem } from '@/types/models'

const details = getItemDetails as ReturnType<typeof vi.fn>
// A range of one year either side of the centre.
const LS = { TimelineDataRangeWidth: 200, TimelineTickDistance: 100 } as LayoutSettings
const item = (Id: string, AbsoluteStart: number, TypeId = 1, AbsoluteEnd = AbsoluteStart) =>
  ({ Id, TimelineId: 1, Title: `Item ${Id}`, TypeId, AbsoluteStart, AbsoluteEnd }) as unknown as TimelineItem
const pic = (Id: string, Title = '') => ({ Id, Title, FileName: `${Id}.png`, FilePath: `${Id}.png`, ThumbPath: `${Id}.thumb.png` })
const withPics = (map: Record<string, ReturnType<typeof pic>[]>) =>
  details.mockImplementation(async (i: TimelineItem) => ({ Pictures: map[i.Id] ?? [] }) as unknown as ItemForEdit)

let store: ReturnType<typeof useTimelineStore>
async function make(items: TimelineItem[], layoutSettings: LayoutSettings | null = LS) {
  store.items = items
  const w = mount(TimelineGalleryPanel, { props: { layoutSettings }, global: { stubs: { LightboxOverlay: true } } })
  await vi.advanceTimersByTimeAsync(300)
  return w
}
type W = Awaited<ReturnType<typeof make>>
const imgs = (w: W) => w.findAll('.gallery-grid img').map(i => i.attributes('src'))

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  setActivePinia(createPinia())
  store = useTimelineStore()
  store.centerAbsoluteTime = 100
  store.lodProfile = [{ index: 3, formatKey: 'YEARS', stepFraction: 1 } as never]
  store.currentLodIndex = 3
  store.layoutSettings = LS
})
afterEach(() => vi.useRealTimers())

describe('TimelineGalleryPanel', () => {
  it('shows the pictures of the items in range, each picture once', async () => {
    withPics({ a: [pic('p1'), pic('p2')], b: [pic('p1')], far: [pic('p9')], bm: [pic('p8')] })
    const w = await make([item('a', 100), item('b', 100.5), item('far', 105), item('bm', 100, 6)])
    expect(imgs(w)).toEqual([expect.stringContaining('p1.thumb.png'), expect.stringContaining('p2.thumb.png')])
    expect(w.findAll('.gallery-grid-item')[0]!.attributes('data-tip')).toBe('Item a – p1.png')
  })

  it('a span counts when any of it is in range; nothing in range says so', async () => {
    withPics({ long: [pic('p1')] })
    const w = await make([item('long', 50, 2, 150)])
    expect(imgs(w)).toHaveLength(1)
    const none = await make([item('far', 200)])
    expect(none.find('.gallery-empty').text()).toBe('No images in range')
  })

  it('with no layout settings nothing is in range', async () => {
    withPics({ a: [pic('p1')] })
    const w = await make([item('a', 100)], null)
    expect(w.find('.gallery-empty').exists()).toBe(true)
  })

  it('the stack shows the front card and Next cycles through them', async () => {
    withPics({ a: [pic('p1')], b: [pic('p2')] })
    const w = await make([item('a', 100), item('b', 100)])
    await w.find('[aria-label="Stack view"]').trigger('click')
    expect(w.find('.gallery-card-label').text()).toBe('Item a')
    await w.find('.gallery-next-btn').trigger('click')
    expect(w.find('.gallery-card-label').text()).toBe('Item b')
    await w.find('.gallery-next-btn').trigger('click')
    expect(w.find('.gallery-card-label').text()).toBe('Item a')
  })

  it('a single picture has no Next', async () => {
    withPics({ a: [pic('p1')] })
    const w = await make([item('a', 100)])
    await w.find('[aria-label="Stack view"]').trigger('click')
    expect(w.find('.gallery-next-btn').exists()).toBe(false)
  })

  it('the calendar view swaps the pictures for the calendar panel', async () => {
    withPics({})
    const w = await make([])
    await w.find('[aria-label="Calendar view"]').trigger('click')
    expect(w.findComponent(CalendarPanel).exists()).toBe(true)
    expect(w.find('.gallery-empty').exists()).toBe(false)
  })

  it('a picture clicked opens the lightbox', async () => {
    withPics({ a: [pic('p1')] })
    const w = await make([item('a', 100)])
    await w.find('.gallery-grid-item').trigger('click')
    expect(w.findComponent({ name: 'LightboxOverlay' }).exists()).toBe(true)
  })

  it('regression: a slow fetch from where the view was does not overwrite where it is now', async () => {
    let release!: (v: unknown) => void
    details.mockImplementation((i: TimelineItem) => i.Id === 'old'
      ? new Promise(r => { release = r })
      : Promise.resolve({ Pictures: [pic('new')] }))
    const w = await make([item('old', 100)])
    store.items = [item('now', 100)]
    await vi.advanceTimersByTimeAsync(300)
    expect(imgs(w)).toEqual([expect.stringContaining('new.thumb.png')])
    release({ Pictures: [pic('stale')] })
    await vi.advanceTimersByTimeAsync(0)
    expect(imgs(w)).toEqual([expect.stringContaining('new.thumb.png')])
  })
})
