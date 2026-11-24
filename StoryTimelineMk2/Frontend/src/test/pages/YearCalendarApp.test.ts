import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

// The bridge's push seam: components subscribe through BackendAPI, not the pipe, so a
// browser tab works too. Tests fire pushes by calling the captured listeners.
const hostListeners = vi.hoisted(() => [] as ((message: { action: string; payload?: any }) => void)[])
const onHostMessage = vi.hoisted(() => (listener: (message: { action: string; payload?: any }) => void) => {
  hostListeners.push(listener)
  return () => { hostListeners.splice(hostListeners.indexOf(listener), 1) }
})

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    GetCalendarById:    vi.fn().mockResolvedValue(null),
    onHostMessage,
    GetItemsForYear:    vi.fn().mockResolvedValue({ status: 'ok', items: [] }),
    GetTimelineCharacters: vi.fn().mockResolvedValue([]),
    WindowGetMaximized: vi.fn().mockResolvedValue({ isMaximized: false }),
    WindowGetTopMost:   vi.fn().mockResolvedValue({ isTopmost: false }),
    WindowSetTopMost:   vi.fn(),
    WindowMinimize:     vi.fn(),
    WindowMaximizeRestore: vi.fn(),
    WindowClose:        vi.fn(),
    WindowStartDrag:    vi.fn(),
  },
}))

// Stub WindowTitleBar — it has its own async setup we don't want here
vi.mock('@/components/WindowTitleBar.vue', () => ({
  default: {
    name: 'WindowTitleBar',
    template: '<div class="title-bar-stub"></div>',
    props: ['title', 'subtitle', 'showMaximize'],
  },
}))

// Stub CalendarMonthGrid — we test it separately
vi.mock('@/components/CalendarMonthGrid.vue', () => ({
  default: {
    name: 'CalendarMonthGrid',
    template: '<div class="month-grid-stub"></div>',
    props: ['monthName', 'monthIndex', 'days', 'weekLength', 'dayLabels', 'weekendDays', 'memorableDays', 'itemDots', 'lifeMarks'],
  },
}))

// useAppTheme is a no-op in tests
vi.mock('@/utils/useAppTheme', () => ({ useAppTheme: vi.fn() }))

import YearCalendarApp from '@/pages/YearCalendarApp.vue'
import { BackendAPI, logError } from '@/bridge/api'

// Gregorian-like calendar with 2 months for testing item mapping
const FAKE_CAL = {
  Id: 'cal_test',
  Name: 'Test Calendar',
  YearDefinition: JSON.stringify({
    length: 365,
    months: 2,
    month_definition: {
      '0': { name: 'January', length: 31 },
      '1': { name: 'February', length: 28 },
    },
    week_definition: {
      length: 7,
      days_have_names: true,
      days: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
      weekend: [5, 6],
    },
  }),
}

function setUrlParams(params: Record<string, string>) {
  const search = new URLSearchParams(params).toString()
  Object.defineProperty(window, 'location', {
    value: { ...window.location, search: search ? `?${search}` : '' },
    writable: true,
    configurable: true,
  })
}

describe('YearCalendarApp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(BackendAPI.GetCalendarById as ReturnType<typeof vi.fn>).mockResolvedValue(null)
    ;(BackendAPI.GetItemsForYear as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', items: [] })
    ;(BackendAPI.GetTimelineCharacters as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(BackendAPI.WindowGetTopMost as ReturnType<typeof vi.fn>).mockResolvedValue({ isTopmost: false })
    ;(BackendAPI.WindowGetMaximized as ReturnType<typeof vi.fn>).mockResolvedValue({ isMaximized: false })
    setUrlParams({ timelineId: '5' })
  })

  function mountApp() {
    return mount(YearCalendarApp, {
      global: { stubs: { teleport: true } },
    })
  }

  // ── Initial load ──────────────────────────────────────────────────────────

  it('calls GetCalendarById when calendarId is in the URL', async () => {
    setUrlParams({ timelineId: '5', calendarId: 'cal_test' })
    ;(BackendAPI.GetCalendarById as ReturnType<typeof vi.fn>).mockResolvedValue(FAKE_CAL)

    const wrapper = mountApp()
    await flushPromises()

    expect(BackendAPI.GetCalendarById).toHaveBeenCalledWith('cal_test')

    wrapper.unmount()
  })

  it('opens on the year the timeline was showing, before any year is pushed', async () => {
    setUrlParams({ timelineId: '5', year: '-40' })

    const wrapper = mountApp()
    await flushPromises()

    expect(BackendAPI.GetItemsForYear).toHaveBeenCalledWith(5, -40)
    expect(wrapper.find('.yc-year-label').text()).toBe('Year -40')

    wrapper.unmount()
  })

  it('does not call GetCalendarById when calendarId is absent', async () => {
    setUrlParams({ timelineId: '5' })

    const wrapper = mountApp()
    await flushPromises()

    expect(BackendAPI.GetCalendarById).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  it('calls GetItemsForYear with the current year on mount', async () => {
    const wrapper = mountApp()
    await flushPromises()

    expect(BackendAPI.GetItemsForYear).toHaveBeenCalledWith(5, expect.any(Number))

    wrapper.unmount()
  })

  it('says so when the calendar definition is corrupt, rather than drawing defaults', async () => {
    setUrlParams({ timelineId: '5', calendarId: 'cal_test' })
    ;(BackendAPI.GetCalendarById as ReturnType<typeof vi.fn>).mockResolvedValue({ ...FAKE_CAL, YearDefinition: '{ not json' })

    const wrapper = mountApp()
    await flushPromises()

    expect(logError).toHaveBeenCalledWith('YearCalendarApp: GetCalendarById failed', expect.any(SyntaxError))
    expect((wrapper.vm as any).error).toMatch(/^Failed to load calendar: /)

    wrapper.unmount()
  })

  it('shows loading state initially and hides it after load', async () => {
    const wrapper = mountApp()

    // Immediately after mount loading indicator should be present
    expect(wrapper.find('.yc-loading').exists()).toBe(true)

    await flushPromises()

    expect(wrapper.find('.yc-loading').exists()).toBe(false)

    wrapper.unmount()
  })

  // ── loadYear ──────────────────────────────────────────────────────────────

  it('loadYear populates items from API response', async () => {
    const fakeItems = [
      { Id: 'i1', Title: 'The Shire Founded', AbsoluteStart: 1400.02, Color: '#f00', TypeId: 1 },
    ]
    ;(BackendAPI.GetItemsForYear as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', items: fakeItems })

    const wrapper = mountApp()
    await flushPromises()

    const vm = wrapper.vm as any
    expect(vm.items).toHaveLength(1)
    expect(vm.items[0].Id).toBe('i1')

    wrapper.unmount()
  })

  it('loadYear skips API call when timelineId is 0', async () => {
    setUrlParams({ timelineId: '0' })
    vi.clearAllMocks()
    ;(BackendAPI.GetItemsForYear as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', items: [] })

    const wrapper = mountApp()
    await flushPromises()

    expect(BackendAPI.GetItemsForYear).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  // ── itemDaysByMonth computed ──────────────────────────────────────────────

  it('itemDaysByMonth returns empty object when showItems is false', async () => {
    const fakeItems = [
      { Id: 'i1', Title: 'War Begins', AbsoluteStart: 1400.02, Color: '#f00', TypeId: 1 },
    ]
    ;(BackendAPI.GetItemsForYear as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', items: fakeItems })

    const wrapper = mountApp()
    await flushPromises()

    const vm = wrapper.vm as any
    vm.showItems = false
    await wrapper.vm.$nextTick()

    expect(vm.itemDaysByMonth).toEqual({})

    wrapper.unmount()
  })

  it('itemDaysByMonth maps items into month buckets when showItems is true', async () => {
    // Load calendar so months are populated (otherwise itemDaysByMonth has no month data)
    setUrlParams({ timelineId: '5', calendarId: 'cal_test' })
    ;(BackendAPI.GetCalendarById as ReturnType<typeof vi.fn>).mockResolvedValue(FAKE_CAL)

    // AbsoluteStart fractional part 0.02 → day 7 of 365-day year → January
    const fakeItems = [
      { Id: 'i1', Title: 'First Event', AbsoluteStart: 1400.02, Color: '#6366f1', TypeId: 1 },
    ]
    ;(BackendAPI.GetItemsForYear as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', items: fakeItems })

    const wrapper = mountApp()
    await flushPromises()

    const vm = wrapper.vm as any
    vm.showItems = true
    await wrapper.vm.$nextTick()

    // Should have at least one month with entries
    const byMonth = vm.itemDaysByMonth as Record<number, Record<number, unknown[]>>
    const monthKeys = Object.keys(byMonth)
    expect(monthKeys.length).toBeGreaterThan(0)

    // Total dots across all months = 1
    const totalDots = Object.values(byMonth).flatMap(days => Object.values(days)).flat()
    expect(totalDots).toHaveLength(1)

    wrapper.unmount()
  })

  // ── Birthdays and death anniversaries (BL-88) ─────────────────────────────

  it('reads the cast once and says so in the toolbar when it cannot', async () => {
    ;(BackendAPI.GetTimelineCharacters as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('db locked'))

    const wrapper = mountApp()
    await flushPromises()

    expect(BackendAPI.GetTimelineCharacters).toHaveBeenCalledWith(5)
    expect(wrapper.find('.yc-warning').text()).toContain('db locked')
    expect(logError).toHaveBeenCalledWith('YearCalendarApp: GetTimelineCharacters failed', expect.any(Error))

    wrapper.unmount()
  })

  it('the Birthdays toggle takes the cakes off the calendar', async () => {
    setUrlParams({ timelineId: '5', calendarId: 'cal_test' })
    // The profile comes as the JSON string the backend stores; only a birth picked to the day has a birthday.
    ;(BackendAPI.GetCalendarById as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...FAKE_CAL, LodProfile: { Profile: JSON.stringify([{ index: 9, formatKey: 'days', stepFraction: 1 / 365 }]) },
    })
    ;(BackendAPI.GetTimelineCharacters as ReturnType<typeof vi.fn>).mockResolvedValue([
      { Id: 'c1', Name: 'Mira', Color: '#f00', AbsoluteStart: 2000 + 40 / 365, AbsoluteEnd: null, BirthGranularity: 9, DeathGranularity: 9 },
    ])

    const wrapper = mountApp()
    await flushPromises()

    const vm = wrapper.vm as any
    vm.currentYear = 2030
    await wrapper.vm.$nextTick()
    expect(vm.lifeMarksByMonth[1][10][0].title).toBe('Mira turns 30')

    vm.showBirthdays = false
    await wrapper.vm.$nextTick()
    expect(vm.lifeMarksByMonth).toEqual({})

    wrapper.unmount()
  })

  // ── SetCalendarYear push ──────────────────────────────────────────────────

  it('onBridgeMessage with SetCalendarYear calls GetItemsForYear with the new year', async () => {
    const wrapper = mountApp()
    await flushPromises()

    const handlers = hostListeners.slice()

    vi.clearAllMocks()
    ;(BackendAPI.GetItemsForYear as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', items: [] })

    for (const handler of handlers) handler({ action: 'SetCalendarYear', payload: { year: 1500 } })

    await flushPromises()

    expect(BackendAPI.GetItemsForYear).toHaveBeenCalledWith(5, 1500)

    wrapper.unmount()
  })

  it('onBridgeMessage ignores non-SetCalendarYear actions', async () => {
    const wrapper = mountApp()
    await flushPromises()

    const handlers = hostListeners.slice()

    vi.clearAllMocks()

    for (const handler of handlers) handler({ action: 'SomethingElse', payload: { year: 9999 } })

    await flushPromises()

    expect(BackendAPI.GetItemsForYear).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  // ── Listener cleanup ──────────────────────────────────────────────────────

  it('removes the message listener on unmount', async () => {
    const wrapper = mountApp()
    await flushPromises()

    const before = hostListeners.length
    wrapper.unmount()

    expect(hostListeners.length).toBe(before - 1)
  })
})
