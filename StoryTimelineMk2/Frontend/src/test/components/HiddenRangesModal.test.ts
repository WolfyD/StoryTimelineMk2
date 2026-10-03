import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useTimelineStore } from '@/stores/timelineStore'
import type { HiddenRange } from '@/types/models'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    SaveHiddenRange: vi.fn(),
    DeleteHiddenRange: vi.fn(),
    request: vi.fn(),
    send: vi.fn(),
  },
}))

// Mock phosphor icons to avoid SVG issues in happy-dom — Proxy stubs every icon.
vi.mock('@phosphor-icons/vue', () => {
  const cache = new Map<string, object>()
  const isIconKey = (prop: string | symbol): prop is string =>
    typeof prop === 'string' && prop !== 'then' && prop !== 'default' && prop !== '__esModule'
  return new Proxy({}, {
    get(_target, prop) {
      if (!isIconKey(prop)) return undefined
      if (!cache.has(prop)) cache.set(prop, { template: '<span class="ph-icon-stub" />', name: prop })
      return cache.get(prop)
    },
    has(_target, prop) {
      return isIconKey(prop)
    },
  })
})

import HiddenRangesModal from '@/components/HiddenRangesModal.vue'
import { BackendAPI, logError } from '@/bridge/api'

const range = (o: Partial<HiddenRange> = {}): HiddenRange =>
  ({ Id: 1, TimelineId: 1, StartYear: 100, EndYear: 200, Label: null, ...o })

describe('HiddenRangesModal', () => {
  let pinia: ReturnType<typeof createPinia>
  let store: ReturnType<typeof useTimelineStore>

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    store = useTimelineStore()
    store.currentProject = { Id: 1, Title: 'Test Timeline' } as any
    vi.clearAllMocks()
  })

  const mountIt = () => mount(HiddenRangesModal, { global: { plugins: [pinia] } })
  const years = (w: VueWrapper) => w.findAll('form.add input[type="number"]')

  async function fill(w: VueWrapper, start: number, end: number) {
    await years(w)[0]!.setValue(start)
    await years(w)[1]!.setValue(end)
    await w.find('form.add').trigger('submit')
    await flushPromises()
  }

  it("lists the store's ranges, and says so when there are none", async () => {
    const w = mountIt()
    expect(w.find('.empty').exists()).toBe(true)

    store.hiddenRanges = [range({ StartYear: 500, EndYear: 600, Label: 'The long sleep' })]
    await w.vm.$nextTick()
    const rows = w.findAll('.range-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.find('.years').text()).toBe('500 – 600')
    expect(rows[0]!.find('.label').text()).toBe('The long sleep')
  })

  it('asks for both years before saving anything', async () => {
    const w = mountIt()
    await w.find('form.add').trigger('submit')
    expect(w.find('.error').text()).toBe('Enter both years.')
    expect(BackendAPI.SaveHiddenRange).not.toHaveBeenCalled()
  })

  it('wants the end after the start', async () => {
    const w = mountIt()
    await fill(w, 500, 300)
    expect(w.find('.error').text()).toBe('End must be greater than start.')
    expect(BackendAPI.SaveHiddenRange).not.toHaveBeenCalled()
  })

  it('saves a range into the store in year order, then clears the form', async () => {
    store.hiddenRanges = [range({ Id: 1, StartYear: 3000, EndYear: 4000 })]
    vi.mocked(BackendAPI.SaveHiddenRange).mockResolvedValue({ status: 'ok', range: range({ Id: 42, StartYear: 1000, EndYear: 2000, Label: 'Gap' }) } as any)

    const w = mountIt()
    await w.find('.label-input').setValue('  Gap ')
    await fill(w, 1000, 2000)

    expect(BackendAPI.SaveHiddenRange).toHaveBeenCalledWith(1, 1000, 2000, 'Gap')
    expect(store.hiddenRanges.map(r => r.Id)).toEqual([42, 1])
    expect((years(w)[0]!.element as HTMLInputElement).value).toBe('')
    expect(w.find('.error').exists()).toBe(false)
  })

  it('a failed save says why', async () => {
    vi.mocked(BackendAPI.SaveHiddenRange).mockRejectedValue(new Error('locked'))
    const w = mountIt()
    await fill(w, 1000, 2000)

    expect(w.find('.error').text()).toBe('Failed to save range: locked')
    expect(store.hiddenRanges).toHaveLength(0)
    expect(logError).toHaveBeenCalledWith('HiddenRangesModal: SaveHiddenRange failed', expect.any(Error))
  })

  it('shows a range again by its id', async () => {
    store.hiddenRanges = [range({ Id: 99 }), range({ Id: 7, StartYear: 900, EndYear: 950 })]
    vi.mocked(BackendAPI.DeleteHiddenRange).mockResolvedValue({ status: 'ok' } as any)

    const w = mountIt()
    await w.findAll('.range-row')[0]!.find('button').trigger('click')
    await flushPromises()

    expect(BackendAPI.DeleteHiddenRange).toHaveBeenCalledWith(99)
    expect(store.hiddenRanges.map(r => r.Id)).toEqual([7])
  })

  it('follows the store, so a range restored in the Archive leaves the open dialog', async () => {
    store.hiddenRanges = [range({ Id: 1 }), range({ Id: 2, StartYear: 900, EndYear: 950 })]
    const w = mountIt()
    expect(w.findAll('.range-row')).toHaveLength(2)

    store.setHiddenRanges([range({ Id: 2, StartYear: 900, EndYear: 950 })])   // the HiddenRangesChanged push
    await w.vm.$nextTick()
    expect(w.findAll('.range-row')).toHaveLength(1)
  })

  it('a failed remove says so instead of doing nothing', async () => {
    store.hiddenRanges = [range({ Id: 99 })]
    vi.mocked(BackendAPI.DeleteHiddenRange).mockRejectedValue(new Error('disk full'))

    const w = mountIt()
    await w.find('.range-row button').trigger('click')
    await flushPromises()

    expect(w.find('.error').text()).toBe('Failed to remove range: disk full')
    expect(w.findAll('.range-row')).toHaveLength(1)
    expect(logError).toHaveBeenCalledWith('HiddenRangesModal: DeleteHiddenRange failed', expect.any(Error))
  })

  it('Close closes', async () => {
    const w = mountIt()
    await w.find('[data-cancel]').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
  })
})
