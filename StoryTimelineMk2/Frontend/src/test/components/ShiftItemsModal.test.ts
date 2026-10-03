import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useTimelineStore } from '@/stores/timelineStore'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    ShiftTimelineItems: vi.fn(),
    request: vi.fn(),
    send: vi.fn(),
  },
}))

vi.mock('@phosphor-icons/vue', () => ({ PhX: { template: '<span />' } }))

import ShiftItemsModal from '@/components/ShiftItemsModal.vue'
import { BackendAPI, logError } from '@/bridge/api'

describe('ShiftItemsModal', () => {
  let pinia: ReturnType<typeof createPinia>

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    useTimelineStore().currentProject = { Id: 1, Title: 'Test Timeline' } as any
    vi.clearAllMocks()
  })

  const mountIt = () => mount(ShiftItemsModal, { global: { plugins: [pinia] } })

  it('Shift stays off until there is an offset', async () => {
    const w = mountIt()
    expect(w.find('.shift-apply').attributes('disabled')).toBeDefined()
    await w.find('input').setValue(-500)
    expect(w.find('.shift-apply').attributes('disabled')).toBeUndefined()
  })

  it('shifts every item, says how many moved, and closes', async () => {
    // The backend counts the two boundary markers; the message, like the status bar, does not.
    vi.mocked(BackendAPI.ShiftTimelineItems).mockResolvedValue({ status: 'ok', affected: 14 } as any)
    useTimelineStore().items = [...Array.from({ length: 12 }, () => ({ TypeId: 1 })), { TypeId: 8 }, { TypeId: 9 }] as any
    const w = mountIt()
    await w.find('input').setValue(5)
    await w.find('.shift-apply').trigger('click')
    await flushPromises()

    expect(BackendAPI.ShiftTimelineItems).toHaveBeenCalledWith(1, 5)
    expect(w.emitted('shifted')).toEqual([[5, 'Shifted 12 items by +5 years.']])
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('one item, one year: no stray plurals', async () => {
    vi.mocked(BackendAPI.ShiftTimelineItems).mockResolvedValue({ status: 'ok', affected: 1 } as any)
    useTimelineStore().items = [{ TypeId: 1 }] as any
    const w = mountIt()
    await w.find('input').setValue(-1)
    await w.find('.shift-apply').trigger('click')
    await flushPromises()

    expect(w.emitted('shifted')).toEqual([[-1, 'Shifted 1 item by -1 year.']])
  })

  it('a failed shift stays open and says why', async () => {
    vi.mocked(BackendAPI.ShiftTimelineItems).mockRejectedValue(new Error('locked'))
    const w = mountIt()
    await w.find('input').setValue(5)
    await w.find('.shift-apply').trigger('click')
    await flushPromises()

    expect(w.find('.error').text()).toBe('Shift failed: locked')
    expect(w.emitted('shifted')).toBeUndefined()
    expect(w.emitted('close')).toBeUndefined()
    expect(logError).toHaveBeenCalledWith('ShiftItemsModal: ShiftTimelineItems failed', expect.any(Error))
  })
})
