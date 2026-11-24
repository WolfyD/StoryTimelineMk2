import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({ logError: vi.fn(async () => 'logged'), BackendAPI: {} }))

import CalendarPanel from '@/components/CalendarPanel.vue'
import { useTimelineStore } from '@/stores/timelineStore'
import type { Calendar, LayoutSettings, TimelineItem } from '@/types/models'

// 120 days: four months of 30, two seasons, a 6-day week whose year starts on its first day.
const YD = {
  length: 120, months: 4, year_start_dow: 0,
  month_definition: { 0: { name: 'Frost', length: 30 }, 1: { name: 'Thaw', length: 30 }, 2: { name: 'Bloom', length: 30 }, 3: { name: 'Fall', length: 30 } },
  seasons: 2, season_definition: { 0: { name: 'Cold', start: 0, end: 59 }, 1: { name: 'Warm', start: 60, end: 119 } },
  week_definition: { length: 6, days_have_names: true, days: ['Oneday', 'Twoday', 'Threeday', 'Fourday', 'Fiveday', 'Sixday'] },
  memorable_days: [
    { id: 'fx', name: 'Feast', color: '#f00', type: 'fixed', isRange: false, startMonth: 1, startDay: 5 },
    { id: 'rg', name: 'Fair', color: '#0f0', type: 'fixed', isRange: true, startMonth: 1, startDay: 0, endMonth: 1, endDay: 10 },
    { id: 'wk', name: 'Market', color: '#00f', type: 'weekly', weekDays: [5] },
  ],
}
// Rungs by step: a year, a season (1/2), a month (1/4), a week (6/120), a day.
const LOD = [1, 0.5, 0.25, 0.05, 1 / 120].map((stepFraction, index) => ({ index, formatKey: 'X', stepFraction }))
const LOD_AT = { year: 0, season: 1, month: 2, week: 3, day: 4 }

let store: ReturnType<typeof useTimelineStore>
function make(lod: keyof typeof LOD_AT, day: number, year = 10, yd: object = YD) {
  store.calendar = { YearDefinition: JSON.stringify(yd) } as Calendar
  store.lodProfile = LOD as never
  store.currentLodIndex = LOD_AT[lod]
  store.centerAbsoluteTime = year + day / 120
  return mount(CalendarPanel, { props: { layoutSettings: null } })
}
type W = ReturnType<typeof make>
const lit = (w: W, cls: string) => w.findAll(`.mg-day.${cls}`).map(d => Number(d.text()))
const item = (Id: string, TypeId: number, Year: number, EndYear = Year, extra: Partial<TimelineItem> = {}) =>
  ({ Id, Title: `T-${Id}`, TypeId, Year, EndYear, AbsoluteStart: Year + 0.1, Importance: 0, ...extra }) as unknown as TimelineItem

beforeEach(() => {
  setActivePinia(createPinia())
  store = useTimelineStore()
})

describe('CalendarPanel', () => {
  it('zoomed out to years there is no calendar to show', () => {
    expect(make('year', 0).find('.no-cal-lod').text()).toContain('No calendar at this LOD')
  })

  it('at season zoom the seasons are a track, the current one lit', () => {
    const w = make('season', 70)
    expect(w.findAll('.season-seg').map(s => [s.text(), s.classes().includes('active')])).toEqual([['Cold', false], ['Warm', true]])
  })

  it('at month zoom the month is a grid, headed with its name, the year and the day names', () => {
    const w = make('month', 35)
    expect(w.find('.month-name').text()).toBe('Thaw')
    expect(w.find('.month-year').text()).toBe('10')
    expect(w.findAll('.mg-hdr').map(h => h.text())).toEqual(['On', 'Tw', 'Th', 'Fo', 'Fi', 'Si'])
    expect(w.findAll('.mg-day')).toHaveLength(30)
    expect(lit(w, 'hl-day')).toEqual([])
  })

  it('the month starts on its weekday, which drifts by the days a year leaves over', () => {
    expect(make('month', 35).findAll('.mg-empty')).toHaveLength(0)
    expect(make('month', 35, 1).findAll('.mg-empty'), '120 % 6 = 0: every year starts the same').toHaveLength(0)
    expect(make('month', 35, 1, { ...YD, length: 121 }).findAll('.mg-empty')).toHaveLength(1)
  })

  it('at week zoom the week is lit, at day zoom the day', () => {
    expect(lit(make('week', 40), 'hl-week')).toEqual([7, 8, 9, 10, 11, 12])
    expect(lit(make('day', 40), 'hl-day')).toEqual([11])
  })

  it('names the age and period spanning the year', () => {
    store.items = [item('age', 3, 0, 50), item('per', 2, 9, 11), item('old', 2, 1, 2)]
    const w = make('month', 0)
    expect(w.find('.age-title').text()).toBe('T-age')
    expect(w.find('.period-title').text()).toBe('T-per')
  })

  it('lists the memorable days of today: fixed, in a range, and weekly', () => {
    expect(make('day', 35).findAll('.mem-day-row').map(r => r.text())).toEqual(['Feast', 'Fair', 'Market'])
    expect(make('day', 50).findAll('.mem-day-row')).toHaveLength(0)
  })

  it('lists the most important items of the year', () => {
    store.items = [item('top', 1, 10, 10, { Importance: 8 }), item('low', 1, 10, 10, { Importance: 3 }), item('other', 1, 11, 11, { Importance: 8 })]
    expect(make('month', 0).findAll('.sig-item-row').map(r => r.text())).toEqual(['T-top'])
  })

  it('a calendar without day names labels the week generically', () => {
    const w = make('month', 0, 10, { ...YD, week_definition: { length: 8 } })
    expect(w.findAll('.mg-hdr').map(h => h.text())).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su', 'D8'])
  })

  it('the colours come from the layout, or the defaults', () => {
    const w = mount(CalendarPanel, { props: { layoutSettings: { CalendarPanelBackgroundColor: '#123456' } as LayoutSettings } })
    expect(w.find('.cal-panel').attributes('style')).toContain('--cs-bg: #123456')
    expect(w.find('.cal-panel').attributes('style')).toContain('--cs-border: #d5cec4')
  })
})
