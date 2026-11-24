import { describe, it, expect, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarYearView from '@/components/CalendarYearView.vue'

const MONTHS = [{ name: 'Frost', length: 30 }, { name: 'Thaw', length: 28 }]
const make = (props: Record<string, unknown> = {}) => mount(CalendarYearView, {
  props: { calendarName: 'Elder', months: MONTHS, weekLength: 3, dayLabels: ['One', 'Two', 'Three'], weekendDays: [2], ...props },
  attachTo: document.body,
})
const grids = (w: ReturnType<typeof make>) => w.findAllComponents({ name: 'CalendarMonthGrid' })

afterEach(() => { document.body.innerHTML = '' })

describe('CalendarYearView', () => {
  it('one grid per month, each given its own dots and the shared week', () => {
    const dots = { 1: { 4: [{ id: 'i', title: 'T', color: '#f00' }] } }
    const w = make({ itemDaysByMonth: dots })
    expect(document.querySelector('.year-title')!.textContent).toBe('Elder — Year View')
    expect(grids(w).map(g => [g.props('monthName'), g.props('monthIndex'), g.props('days')])).toEqual([['Frost', 0, 30], ['Thaw', 1, 28]])
    expect(grids(w)[0]!.props('dayLabels')).toEqual(['One', 'Two', 'Three'])
    expect(grids(w)[0]!.props('weekendDays')).toEqual([2])
    expect(grids(w)[0]!.props('itemDots')).toBeUndefined()
    expect(grids(w)[1]!.props('itemDots')).toEqual(dots[1])
  })

  it('day names that do not fit the week are replaced with numbered ones', () => {
    expect(grids(make({ dayLabels: ['One'] }))[0]!.props('dayLabels')).toEqual(['D1', 'D2', 'D3'])
  })

  it('a calendar with no months says so', () => {
    make({ months: [] })
    expect(document.querySelector('.no-months')!.textContent).toBe('No months defined for this calendar.')
  })

  it('the X, Esc and a click on the backdrop close it; a click inside does not', async () => {
    const w = make()
    const fire = (sel: string, type: string) => document.querySelector(sel)!.dispatchEvent(new MouseEvent(type, { bubbles: true }))
    fire('.year-panel', 'mousedown'); fire('.year-panel', 'click')
    expect(w.emitted('close')).toBeUndefined()
    ;(document.querySelector('.close-btn') as HTMLElement).click()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    fire('.year-backdrop', 'mousedown'); fire('.year-backdrop', 'click')
    expect(w.emitted('close')).toHaveLength(3)
  })
})
