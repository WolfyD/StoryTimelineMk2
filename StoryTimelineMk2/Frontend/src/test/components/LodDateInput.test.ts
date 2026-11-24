import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import LodDateInput from '@/components/LodDateInput.vue'

const MONTHS = ['Frost', 'Thaw', 'Bloom']
const LENGTHS = [31, 28, 31]

function make(lodIndex: number, subtick = 0, extra: Record<string, unknown> = {}) {
  return mount(LodDateInput, {
    props: {
      lodIndex, lodProfile: [], monthNames: MONTHS, monthLengths: LENGTHS,
      seasonNames: ['Winter', 'Summer'], weekCount: 52, year: 100, subtick, label: 'Start', ...extra,
    },
  })
}
const labels = (w: ReturnType<typeof make>) => w.findAll('label').map(l => l.text())
const last = (w: ReturnType<typeof make>, event: string) => w.emitted(event)?.at(-1)?.[0]

describe('LodDateInput', () => {
  it('shows only the fields the zoom level needs', () => {
    expect(labels(make(3))).toEqual(['Year'])
    expect(labels(make(4))).toEqual(['Year', 'Season'])
    expect(labels(make(5))).toEqual(['Year', 'Month'])
    expect(labels(make(6))).toEqual(['Year', 'Week'])
    expect(labels(make(7))).toEqual(['Year', 'Month', 'Day'])
    expect(make(3).find('.lod-date-label').text()).toBe('Start')
  })

  it('steps the year by the zoom level', () => {
    expect([0, 1, 2, 3, 7].map(i => make(i).find('input').attributes('step'))).toEqual(['1000', '100', '10', '1', '1'])
  })

  it('a typed year is sent, and one that is not a number is year 0', async () => {
    const w = make(3)
    await w.find('input').setValue('-450')
    expect(last(w, 'update:year')).toBe(-450)
    await w.find('input').setValue('')
    expect(last(w, 'update:year')).toBe(0)
  })

  it('season and month pick their index', async () => {
    const s = make(4)
    await s.find('select').setValue('1')
    expect(last(s, 'update:subtick')).toBe(1)
    const m = make(5, 2)
    expect((m.find('select').element as HTMLSelectElement).value).toBe('2')
    await m.find('select').setValue('0')
    expect(last(m, 'update:subtick')).toBe(0)
  })

  it('a calendar with no month names offers the Gregorian ones', () => {
    const w = make(5, 0, { monthNames: [] })
    expect(w.findAll('option').map(o => o.text()).slice(0, 2)).toEqual(['January', 'February'])
  })

  it('at day level the day of the year is shown as a month and a day', () => {
    const w = make(7, 40)                     // 31 in Frost, so day 10 of Thaw
    expect((w.find('select').element as HTMLSelectElement).value).toBe('1')
    expect((w.findAll('input')[1]!.element as HTMLInputElement).value).toBe('10')
    expect(w.findAll('input')[1]!.attributes('max')).toBe('28')
  })

  it('a new month keeps the day, clamped to the month length', async () => {
    const keep = make(7, 40)                  // Thaw 10 → Bloom 10
    await keep.find('select').setValue('2')
    expect(last(keep, 'update:subtick')).toBe(31 + 28 + 9)
    const clamp = make(7, 30)                 // Frost 31 → Thaw 28
    await clamp.find('select').setValue('1')
    expect(last(clamp, 'update:subtick')).toBe(31 + 27)
  })

  it('a typed day lands in the shown month, and one past its end or below 1 is clamped', async () => {
    const w = make(7, 40)
    const day = w.findAll('input')[1]!
    await day.setValue('5')
    expect(last(w, 'update:subtick')).toBe(31 + 4)
    await day.setValue('40')
    expect(last(w, 'update:subtick'), 'not day 12 of the next month').toBe(31 + 27)
    await day.setValue('-3')
    expect(last(w, 'update:subtick')).toBe(31)
    await day.setValue('')
    expect(last(w, 'update:subtick')).toBe(31)
  })

  it('a day past the end of the year shows as the last month', () => {
    expect((make(7, 500).find('select').element as HTMLSelectElement).value).toBe('2')
  })

  it('weeks are shown from 1 and sent from 0, clamped to the year', async () => {
    const w = make(6, 4)
    const week = w.findAll('input')[1]!
    expect((week.element as HTMLInputElement).value).toBe('5')
    await week.setValue('3')
    expect(last(w, 'update:subtick')).toBe(2)
    await week.setValue('0')
    expect(last(w, 'update:subtick')).toBe(0)
    await week.setValue('99')
    expect(last(w, 'update:subtick'), 'a 52-week year').toBe(51)
    await week.setValue('')
    expect(last(w, 'update:subtick')).toBe(0)
  })
})
