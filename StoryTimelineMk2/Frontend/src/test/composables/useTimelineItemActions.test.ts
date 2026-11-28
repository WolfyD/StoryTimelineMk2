import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useTimelineStore } from '@/stores/timelineStore'
import type { TimelineItem, TimelineProject } from '@/types/models'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: { SaveItem: vi.fn(), DeleteItem: vi.fn(), GetItemForEdit: vi.fn() },
}))

import { BackendAPI } from '@/bridge/api'
import { useTimelineItemActions } from '@/composables/useTimelineItemActions'

const saved = () => vi.mocked(BackendAPI.SaveItem).mock.calls.at(-1)![0] as TimelineItem
const item = (Id: string, TypeId: number) => ({ Id, TypeId, AbsoluteStart: 10, AbsoluteEnd: 10, Year: 10, Title: Id }) as TimelineItem

describe('useTimelineItemActions', () => {
  let store: ReturnType<typeof useTimelineStore>
  beforeEach(() => {
    setActivePinia(createPinia())
    store = useTimelineStore()
    vi.clearAllMocks()
  })

  it('a bookmark is saved on the timeline at that moment and lands in the store under the id the backend gave it', async () => {
    vi.mocked(BackendAPI.SaveItem).mockResolvedValue({ status: 'ok', itemId: 'from-db' })
    const a = useTimelineItemActions(() => 7)
    expect(await a.addBookmark(1999.5)).toBe(true)
    expect(saved()).toMatchObject({ TypeId: 6, Title: 'Bookmark 1999', Year: 1999, AbsoluteStart: 1999.5, AbsoluteEnd: 1999.5, TimelineId: 7, Importance: 5 })
    expect(store.items.map(i => i.Id)).toEqual(['from-db'])
  })

  it('the start and end flags carry their own title and color, and the menu learns the timeline has one', async () => {
    vi.mocked(BackendAPI.SaveItem).mockImplementation(async (i: TimelineItem) => ({ status: 'ok', itemId: i.Id }))
    const a = useTimelineItemActions(() => 1)
    expect(a.hasTimelineStart.value).toBe(false)
    await a.addBoundary(8, 0)
    expect(saved()).toMatchObject({ TypeId: 8, Title: 'Timeline Start', Color: '#22c55e' })
    await a.addBoundary(9, 100)
    expect(saved()).toMatchObject({ TypeId: 9, Title: 'Timeline End', Color: '#ef4444' })
    expect([a.hasTimelineStart.value, a.hasTimelineEnd.value]).toEqual([true, true])
  })

  it('a save the backend did not confirm leaves the store alone', async () => {
    vi.mocked(BackendAPI.SaveItem).mockResolvedValue({ status: 'error', itemId: '' })
    expect(await useTimelineItemActions(() => 1).addBookmark(5)).toBe(false)
    expect(store.items).toEqual([])
  })

  it('a backend failure rejects rather than being swallowed, so the global net reports it', async () => {
    vi.mocked(BackendAPI.SaveItem).mockRejectedValue(new Error('disk full'))
    await expect(useTimelineItemActions(() => 1).addBookmark(5)).rejects.toThrow('disk full')
  })

  it('an undoable delete keeps a snapshot with its links first; a removed flag keeps none', async () => {
    store.items = [item('a', 1), item('flag', 9)]
    store.currentProject = { Id: 3 } as TimelineProject
    vi.mocked(BackendAPI.DeleteItem).mockResolvedValue({ status: 'ok' })
    vi.mocked(BackendAPI.GetItemForEdit).mockResolvedValue({
      Item: item('a', 1), Tags: [{ Name: 'war' }], Characters: [{ CharacterId: 'c1', Role: 'lead' }],
      StoryRefs: [{ StoryId: 's1' }], ChapterRefs: [{ ChapterId: 'ch1' }],
    } as never)
    const a = useTimelineItemActions(() => 3)

    expect(await a.removeItem('a', true)).toBe(true)
    expect(BackendAPI.GetItemForEdit).toHaveBeenCalledWith(3, 'a')
    expect(store.lastDeleted).toMatchObject({ tagNames: ['war'], characterAppearances: [{ CharacterId: 'c1', Role: 'lead' }], storyRefs: ['s1'], chapterRefs: ['ch1'] })

    vi.mocked(BackendAPI.GetItemForEdit).mockClear()
    expect(await a.removeItem('flag', false)).toBe(true)
    expect(BackendAPI.GetItemForEdit).not.toHaveBeenCalled()
    expect(store.items).toEqual([])
  })

  it('a delete the backend did not confirm keeps the item', async () => {
    store.items = [item('a', 1)]
    vi.mocked(BackendAPI.DeleteItem).mockResolvedValue({ status: 'error' })
    expect(await useTimelineItemActions(() => 1).removeItem('a', false)).toBe(false)
    expect(store.items.map(i => i.Id)).toEqual(['a'])
  })
})
