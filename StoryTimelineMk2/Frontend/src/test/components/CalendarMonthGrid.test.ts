import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import CalendarMonthGrid from '@/components/CalendarMonthGrid.vue'
import type { ItemDot } from '@/components/CalendarMonthGrid.vue'

// Minimal default props for a 5-day week, 10-day month
const BASE_PROPS = {
  monthName: 'Firstmonth',
  monthIndex: 0,
  days: 10,
  weekLength: 5,
  dayLabels: ['Mo', 'Tu', 'We', 'Th', 'Fr'],
  weekendDays: [],
  memorableDays: [],
}

function mountGrid(propsOverrides = {}) {
  return mount(CalendarMonthGrid, { props: { ...BASE_PROPS, ...propsOverrides } })
}

describe('CalendarMonthGrid', () => {
  // ── Basic rendering ──────────────────────────────────────────────────────

  it('renders the month name', () => {
    const wrapper = mountGrid()
    expect(wrapper.find('.month-name').text()).toBe('Firstmonth')
  })

  it('renders day header labels', () => {
    const wrapper = mountGrid()
    const headers = wrapper.findAll('th')
    expect(headers).toHaveLength(5)
    expect(headers[0].text()).toBe('Mo')
    expect(headers[4].text()).toBe('Fr')
  })

  it('renders all day numbers 1–N', () => {
    const wrapper = mountGrid({ days: 7 })
    const dayNums = wrapper.findAll('.day-num')
    const nums = dayNums.map(n => parseInt(n.text()))
    expect(nums).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  // ── Weekend class ────────────────────────────────────────────────────────

  it('applies weekend class to specified column headers', () => {
    const wrapper = mountGrid({ weekendDays: [3, 4] })
    const headers = wrapper.findAll('th')
    expect(headers[3].classes()).toContain('weekend')
    expect(headers[4].classes()).toContain('weekend')
    expect(headers[0].classes()).not.toContain('weekend')
  })

  // ── Item dots ────────────────────────────────────────────────────────────

  it('adds has-items class to cells with item dots', () => {
    const itemDots: Record<number, ItemDot[]> = {
      3: [{ color: '#f00', title: 'Battle of Helm' }],
    }
    const wrapper = mountGrid({ itemDots })
    const cells = wrapper.findAll('td')
    // Day 3 is the third cell (index 2)
    const day3 = cells.find(c => c.find('.day-num').exists() && parseInt(c.find('.day-num').text()) === 3)
    expect(day3).toBeDefined()
    expect(day3!.classes()).toContain('has-items')
  })

  it('does not add has-items class to cells without item dots', () => {
    const wrapper = mountGrid({ itemDots: {} })
    wrapper.findAll('td').forEach(cell => {
      expect(cell.classes()).not.toContain('has-items')
    })
  })

  it('renders individual dot spans when there are 1–3 item dots', () => {
    const itemDots: Record<number, ItemDot[]> = {
      1: [
        { color: '#f00', title: 'First event' },
        { color: '#0f0', title: 'Second event' },
      ],
    }
    const wrapper = mountGrid({ itemDots })
    const dots = wrapper.findAll('.item-dot')
    expect(dots).toHaveLength(2)
    expect(dots[0].attributes('style')).toContain('#f00')
    expect(dots[1].attributes('style')).toContain('#0f0')
  })

  it('renders a count badge instead of dots when there are more than 3 item dots', () => {
    const itemDots: Record<number, ItemDot[]> = {
      2: [
        { color: '#111', title: 'A' },
        { color: '#222', title: 'B' },
        { color: '#333', title: 'C' },
        { color: '#444', title: 'D' },
      ],
    }
    const wrapper = mountGrid({ itemDots })
    expect(wrapper.findAll('.item-dot')).toHaveLength(0)
    const badge = wrapper.find('.item-count-badge')
    expect(badge.exists()).toBe(true)
    expect(badge.text()).toBe('4')
  })

  it('renders no item-dot-row when itemDots is undefined', () => {
    const wrapper = mountGrid({ itemDots: undefined })
    expect(wrapper.find('.item-dot-row').exists()).toBe(false)
    expect(wrapper.find('.item-dot').exists()).toBe(false)
  })

  // ── Birthdays and death anniversaries (BL-88) ────────────────────────────

  it('draws a cake and a cross in the character colours, then a count past three', () => {
    const birth = { kind: 'birth' as const, color: '#f00', title: 'Mira turns 30' }
    const death = { kind: 'death' as const, color: '#0f0', title: 'Aldric died 25 years ago' }
    const wrapper = mountGrid({ lifeMarks: { 2: [birth, death], 5: [birth, birth, birth, death] } })

    expect(wrapper.findAll('.life-icon--birth')).toHaveLength(1)
    expect(wrapper.findAll('.life-icon--death')).toHaveLength(1)
    expect(wrapper.find('.life-icon--death').attributes('style')).toContain('color')
    expect(wrapper.find('.life-count-badge').text()).toBe('4')
  })

  // ── Day card ─────────────────────────────────────────────────────────────

  it('shows the hovered day in one card over the page, and takes it away after', async () => {
    const death = { kind: 'death' as const, color: '#0f0', title: 'Aldric died 25 years ago' }
    const wrapper = mountGrid({ itemDots: { 2: [{ color: '#f00', title: 'Battle of Helm' }] }, lifeMarks: { 2: [death] } })
    const day2 = wrapper.findAll('.cell-wrap')[1]!

    await wrapper.findAll('.cell-wrap')[0]!.trigger('mousemove')   // nothing on day 1: no card
    expect(document.body.querySelector('.cell-tooltip')).toBeNull()

    await day2.trigger('mousemove', { clientX: 5, clientY: 5 })
    // In the body, not the cell, so no scrolling box or window edge can cut it off.
    const card = document.body.querySelector<HTMLElement>('.cell-tooltip')!
    expect(card.textContent).toContain('Battle of Helm')
    expect(card.textContent).toContain('Aldric died 25 years ago')
    expect(wrapper.find('.cell-tooltip').exists()).toBe(false)

    await day2.trigger('mouseleave')
    expect(document.body.querySelector('.cell-tooltip')).toBeNull()
    wrapper.unmount()
  })

  // ── Layout ───────────────────────────────────────────────────────────────

  it('fills the last row with empty cells, and shortens labels to one letter past ten days a week', () => {
    const w = mountGrid({ days: 7 })
    expect(w.findAll('tr')).toHaveLength(3)
    expect(w.findAll('td.empty')).toHaveLength(3)
    const long = mountGrid({ weekLength: 11, dayLabels: Array.from({ length: 11 }, (_, i) => `Day${i}`) })
    expect(long.findAll('th').map(t => t.text())).toEqual(Array(11).fill('D'))
    expect(mountGrid({ dayLabels: ['Moonday', 'Tu', 'We', 'Th', 'Fr'] }).find('th').text()).toBe('Mo')
  })

  // ── Memorable days ───────────────────────────────────────────────────────

  const md = (id: string, more: object) => ({
    id, name: id, color: '', type: 'fixed', startMonth: 0, startDay: 1, endMonth: 0, endDay: 1, isRange: false, weekDays: [], ...more,
  })
  const marked = (w: ReturnType<typeof mountGrid>) =>
    w.findAll('.cell-wrap').filter(c => c.find('.mem-dot').exists()).map(c => Number(c.find('.day-num').text()))

  it('a fixed day marks its day in its month only', () => {
    const memorableDays = [md('Feast', { startMonth: 1, startDay: 4 })]
    expect(marked(mountGrid({ memorableDays, monthIndex: 1 }))).toEqual([4])
    expect(marked(mountGrid({ memorableDays, monthIndex: 0 }))).toEqual([])
    expect(mountGrid({ memorableDays, monthIndex: 1 }).find('.mem-dot').attributes('style'), 'no colour: grey').toContain('#aaa')
  })

  it('a range marks every day in it, across months and across the new year', () => {
    const across = [md('Long', { isRange: true, startMonth: 0, startDay: 8, endMonth: 1, endDay: 2 })]
    expect(marked(mountGrid({ memorableDays: across, monthIndex: 0 }))).toEqual([8, 9, 10])
    expect(marked(mountGrid({ memorableDays: across, monthIndex: 1 }))).toEqual([1, 2])
    const wraps = [md('Winter', { isRange: true, startMonth: 3, startDay: 9, endMonth: 0, endDay: 2 })]
    expect(marked(mountGrid({ memorableDays: wraps, monthIndex: 0 })), 'the end, after the new year').toEqual([1, 2])
    expect(marked(mountGrid({ memorableDays: wraps, monthIndex: 3 })), 'the start, before it').toEqual([9, 10])
    expect(marked(mountGrid({ memorableDays: wraps, monthIndex: 2 }))).toEqual([])
  })

  it('a weekly day marks its column in every week; a relative one is not placed without a year', () => {
    // ponytail: by grid column, and every month starts in column 0 (see the audit, 2026-11-24).
    expect(marked(mountGrid({ memorableDays: [md('Rest', { type: 'weekly', weekDays: [1] })] }))).toEqual([2, 7])
    expect(marked(mountGrid({ memorableDays: [md('Moon', { type: 'relative' })] }))).toEqual([])
    // A day switched from weekly to relative keeps its old weekdays; they no longer place it.
    expect(marked(mountGrid({ memorableDays: [md('Was weekly', { type: 'relative', weekDays: [1] })] }))).toEqual([])
  })

  it('the card lists memorable days after the rest, with a line between, or alone without one', async () => {
    const memorableDays = [md('Feast', { startDay: 2, color: '#123456' })]
    const w = mountGrid({ memorableDays, itemDots: { 2: [{ color: '', title: 'Siege' }] } })
    await w.findAll('.cell-wrap')[1]!.trigger('mousemove')
    let card = document.body.querySelector<HTMLElement>('.cell-tooltip')!
    expect([...card.querySelectorAll('.tooltip-name')].map(n => n.textContent)).toEqual(['Siege', 'Feast'])
    expect(card.querySelector('.tooltip-sep')).not.toBeNull()
    w.unmount()

    const alone = mountGrid({ memorableDays })
    await alone.findAll('.cell-wrap')[1]!.trigger('mousemove')
    card = document.body.querySelector<HTMLElement>('.cell-tooltip')!
    expect(card.textContent).toContain('Feast')
    expect(card.querySelector('.tooltip-sep')).toBeNull()
    await alone.findAll('.cell-wrap')[0]!.trigger('mousemove')
    expect(document.body.querySelector('.cell-tooltip'), 'moved onto an empty day').toBeNull()
    alone.unmount()
  })
})
