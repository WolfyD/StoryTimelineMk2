import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: { GetCalendarById: vi.fn() },
}))

import CalendarViewModal from '@/components/CalendarViewModal.vue'
import { BackendAPI, logError } from '@/bridge/api'

const getCalendar = BackendAPI.GetCalendarById as ReturnType<typeof vi.fn>

const GOOD = {
  Id: 'c1',
  Name: 'Shire Reckoning',
  YearDefinition: JSON.stringify({
    length: 60,
    months: 2,
    month_definition: { '0': { name: 'Afteryule', length: 30 }, '1': { name: 'Solmath', length: 30 } },
  }),
}

function mountModal() {
  return mount(CalendarViewModal, {
    props: { calendarId: 'c1' },
    global: { stubs: { teleport: true, CalendarYearView: true } },
  })
}

describe('CalendarViewModal', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows the calendar it loaded', async () => {
    getCalendar.mockResolvedValue(GOOD)
    const wrapper = mountModal()
    await flushPromises()

    expect(wrapper.find('.modal-title').text()).toBe('Shire Reckoning')
    expect(wrapper.text()).toContain('Solmath')
    expect(wrapper.find('.state-msg.error').exists()).toBe(false)
  })

  it('says a missing calendar is missing', async () => {
    getCalendar.mockResolvedValue(null)
    const wrapper = mountModal()
    await flushPromises()

    expect(wrapper.find('.state-msg.error').text()).toBe('Calendar not found.')
  })

  it('logs and shows a corrupt definition rather than showing defaults', async () => {
    getCalendar.mockResolvedValue({ ...GOOD, YearDefinition: '{ not json' })
    const wrapper = mountModal()
    await flushPromises()

    expect(logError).toHaveBeenCalledWith('CalendarViewModal: load failed', expect.any(SyntaxError))
    expect(wrapper.find('.state-msg.error').text()).toMatch(/^Failed to load calendar: /)
  })

  it('logs and says so when a memorable day\'s rule cannot be read', async () => {
    const yd = JSON.parse(GOOD.YearDefinition)
    yd.memorable_days = [{ id: 'm1', name: 'Lithe', color: '#fff', type: 'relative' }]   // no rule
    getCalendar.mockResolvedValue({ ...GOOD, YearDefinition: JSON.stringify(yd) })
    const wrapper = mountModal()
    await flushPromises()

    expect(wrapper.text()).toContain('Lithe')
    expect(wrapper.text()).toContain('(rule could not be read)')
    expect(logError).toHaveBeenCalledWith('CalendarViewModal: rule could not be read', expect.any(TypeError))
  })

  it('logs and shows a failed request with its reason', async () => {
    getCalendar.mockRejectedValue(new Error('db locked'))
    const wrapper = mountModal()
    await flushPromises()

    expect(logError).toHaveBeenCalledWith('CalendarViewModal: load failed', expect.any(Error))
    expect(wrapper.find('.state-msg.error').text()).toBe('Failed to load calendar: db locked')
  })
})
