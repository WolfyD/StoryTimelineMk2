import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import RelativeRuleEditor from '@/components/RelativeRuleEditor.vue'
import { defaultRelativeRule, type RelativeRule } from '@/utils/relativeRule'

const SEASONS = [{ name: 'Spring', start: 0, end: 90 }, { name: 'Autumn', start: 180, end: 270 }]
const MONTHS = [{ name: 'Frost', length: 30 }, { name: 'Thaw', length: 30 }]

function make(rule: Partial<RelativeRule> = {}, extra: Record<string, unknown> = {}) {
  return mount(RelativeRuleEditor, {
    props: {
      modelValue: { ...defaultRelativeRule(), ...rule }, seasons: SEASONS, hasSeasons: true, months: MONTHS,
      hasWeekDef: true, weekLength: 7, otherMemDays: [{ id: 'd1', name: 'Founding Day' }], ...extra,
    },
  })
}
type W = ReturnType<typeof make>
const last = (w: W) => w.emitted('update:modelValue')!.at(-1)![0] as RelativeRule
const row = (w: W, label: string) => w.findAll('.rule-row').find(r => r.find('.rule-label').text() === label)!
const seg = (w: W, text: string) => w.findAll('.seg-btn').find(b => b.text() === text)!

describe('RelativeRuleEditor', () => {
  it('switching to an anchor starts on the first season, and back to a period keeps no anchor', async () => {
    const w = make()
    await seg(w, 'Anchor').trigger('click')
    expect(last(w)).toMatchObject({ baseType: 'anchor', anchorType: 'season-start', anchorIndex: 0, periodType: undefined })
    const a = make({ baseType: 'anchor', anchorType: 'season-end', anchorIndex: 1 })
    await seg(a, 'Period').trigger('click')
    expect(last(a)).toMatchObject({ baseType: 'period', periodType: 'month', anchorType: undefined, anchorIndex: undefined })
  })

  it('a calendar without seasons anchors on another day, and offers no season anchors', async () => {
    const w = make({}, { hasSeasons: false })
    await seg(w, 'Anchor').trigger('click')
    expect(last(w).anchorType).toBe('memorable-day')
    const a = make({ baseType: 'anchor', anchorType: 'memorable-day' }, { hasSeasons: false })
    expect(row(a, 'Anchor').findAll('option').map(o => o.attributes('value'))).toEqual(['memorable-day'])
  })

  it('another day is offered only when one exists', () => {
    const w = make({ baseType: 'anchor', anchorType: 'season-start' }, { otherMemDays: [] })
    const opt = row(w, 'Anchor').find('option[value="memorable-day"]')
    expect(opt.attributes('disabled')).toBeDefined()
    expect(opt.text()).toContain('(none defined)')
  })

  it('period: year drops the month; month offers every month or one', async () => {
    const w = make({ periodMonth: 1 })
    await seg(w, 'Year').trigger('click')
    expect(last(w)).toMatchObject({ periodType: 'year', periodMonth: undefined })
    const m = make()
    const select = row(m, 'Period').find('select')
    await select.setValue('1')
    expect(last(m).periodMonth).toBe(1)
    await select.setValue('')
    expect(last(m).periodMonth).toBeNull()
    expect(row(make({ periodType: 'year' }), 'Period').find('select').exists()).toBe(false)
  })

  it('a season anchor picks its season; a day anchor picks its day; a new anchor type starts over', async () => {
    const s = make({ baseType: 'anchor', anchorType: 'season-start', anchorIndex: 0 })
    await row(s, 'Season').find('select').setValue('1')
    expect(last(s).anchorIndex).toBe(1)
    await row(s, 'Anchor').find('select').setValue('memorable-day')
    expect(last(s)).toMatchObject({ anchorType: 'memorable-day', anchorIndex: 0, anchorId: undefined })
    const d = make({ baseType: 'anchor', anchorType: 'memorable-day' })
    await row(d, 'Day').find('select').setValue('d1')
    expect(last(d).anchorId).toBe('d1')
  })

  it('offset and duration are whole days, and a duration is at least one', async () => {
    const w = make()
    const offset = row(w, 'Offset').find('input')
    for (const [typed, want] of [['-3', -3], ['2.6', 3], ['', 0]] as const) {
      await offset.setValue(typed)
      expect(last(w).offsetDays, typed).toBe(want)
    }
    const span = row(w, 'Duration').find('input')
    for (const [typed, want] of [['4', 4], ['0', 1], ['-2', 1], ['2.4', 2], ['', 1]] as const) {
      await span.setValue(typed)
      expect(last(w).span, typed).toBe(want)
    }
  })

  it('the weekday search starts on the first day, first occurrence, and switches off cleanly', async () => {
    const w = make()
    const box = row(w, 'Weekday').find('input[type="checkbox"]')
    await box.setValue(true)
    expect(last(w)).toMatchObject({ weekdays: [0], ordinal: 1 })
    const on = make({ weekdays: [2], ordinal: 1 })
    await on.findAll('.day-chip')[4]!.trigger('click')
    expect(last(on).weekdays).toEqual([2, 4])
    await on.find('.rule-row--indent select').setValue('-1')
    expect(last(on).ordinal).toBe(-1)
    await row(on, 'Weekday').find('input[type="checkbox"]').setValue(false)
    expect(last(on)).toMatchObject({ weekdays: [], ordinal: undefined })
  })

  it('a calendar with no week cannot search by weekday', () => {
    const w = make({}, { hasWeekDef: false, weekLength: 0 })
    expect(row(w, 'Weekday').find('input').attributes('disabled')).toBeDefined()
  })

  it('previews the rule in words', () => {
    expect(make({ baseType: 'anchor', anchorType: 'memorable-day', anchorId: 'd1', offsetDays: 2 }).find('.preview-text').text())
      .toContain('Founding Day')
  })
})
