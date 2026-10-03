import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useTimelineStore } from '@/stores/timelineStore'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    SetTimelineItemsLodMask: vi.fn(),
    request: vi.fn(),
    send: vi.fn(),
  },
}))

vi.mock('@phosphor-icons/vue', () => ({ PhX: { template: '<span />' } }))

import ItemVisibilityModal from '@/components/ItemVisibilityModal.vue'
import { BackendAPI, logError } from '@/bridge/api'

describe('ItemVisibilityModal', () => {
  let pinia: ReturnType<typeof createPinia>
  let store: ReturnType<typeof useTimelineStore>

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    store = useTimelineStore()
    store.currentProject = { Id: 1, Title: 'Test Timeline' } as any
    store.lodProfile = [
      { index: 3, formatKey: 'Years', stepFraction: 1 },
      { index: 5, formatKey: 'Months', stepFraction: 1 / 12 },
    ]
    // Four items and the two boundary markers, which are not counted.
    store.items = [{ TypeId: 1 }, { TypeId: 1 }, { TypeId: 2 }, { TypeId: 5 }, { TypeId: 8 }, { TypeId: 9 }] as any
    vi.clearAllMocks()
  })

  const mountIt = () => mount(ItemVisibilityModal, { global: { plugins: [pinia] } })

  it('lists every level, starts at all of them, and writes the new mask to every item', async () => {
    vi.mocked(BackendAPI.SetTimelineItemsLodMask).mockResolvedValue({ status: 'ok', affected: 6 } as any)
    const reload = vi.spyOn(store, 'loadTimelineData').mockResolvedValue(undefined)

    const w = mountIt()
    const rows = w.findAll('.lod-row')
    expect(rows.map(r => r.find('.lod-name').text())).toEqual(['Years', 'Months'])
    expect(rows.map(r => (r.find('input').element as HTMLInputElement).checked)).toEqual([true, true])

    await rows[1]!.find('input').trigger('change')   // drop Months → 255 & ~32
    const apply = w.find('.lod-apply')
    expect(apply.classes()).toContain('btn--danger')   // it rewrites every item's own setting
    expect(apply.text()).toBe('Apply to 4 items')
    await apply.trigger('click')
    await flushPromises()

    expect(BackendAPI.SetTimelineItemsLodMask).toHaveBeenCalledWith(1, 255 & ~32)
    expect(reload).toHaveBeenCalledWith(1)
    expect(w.emitted('done')).toEqual([['Updated 4 items.']])
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('Cancel changes nothing', async () => {
    const w = mountIt()
    await w.findAll('.lod-row')[1]!.find('input').trigger('change')
    await w.find('[data-cancel]').trigger('click')

    expect(BackendAPI.SetTimelineItemsLodMask).not.toHaveBeenCalled()
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('a failed update stays open and says why', async () => {
    // The bridge rejects a { status: 'error' } reply (BL-18 FC-C1), so that is what a failure looks like.
    vi.mocked(BackendAPI.SetTimelineItemsLodMask).mockRejectedValue(new Error('locked'))
    const w = mountIt()
    await w.find('.lod-apply').trigger('click')
    await flushPromises()

    expect(w.find('.lod-error').text()).toBe('Update failed: locked')
    expect(w.emitted('done')).toBeUndefined()
    expect(w.emitted('close')).toBeUndefined()
    expect(logError).toHaveBeenCalledWith('ItemVisibilityModal: SetTimelineItemsLodMask failed', expect.any(Error))
  })
})
