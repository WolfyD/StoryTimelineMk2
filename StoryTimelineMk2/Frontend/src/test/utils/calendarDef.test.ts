import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/bridge/api', () => ({ logError: vi.fn(async () => 'logged') }))

import { parseCalendarConfig, parseCalendarDef, readYearDefinition, seasonColor, seasonSegments } from '@/utils/calendarDef'
import { DEFAULT_CALENDAR_CONFIG } from '@/utils/timelineLayout'
import { logError } from '@/bridge/api'

const YD = JSON.stringify({
  length: 100, months: 3, month_definition: { 0: { name: 'Frost', length: 40 }, 1: { name: 'Thaw', short_name: 'Th', length: 30 }, 2: { length: 30 } },
  seasons: 2, season_definition: { 0: { name: 'Cold', start: 0, end: 49 }, 1: { start: 50, end: 99 } },
  week_definition: { length: 5 }, year_start_dow: 2, memorable_days: [{ id: 'm', name: 'Feast' }],
})

beforeEach(() => vi.clearAllMocks())

describe('parseCalendarConfig', () => {
  it('reads months as start days, names short names, and fills what is missing', () => {
    const c = parseCalendarConfig(YD)
    expect(c.months).toEqual([
      { name: 'Frost', shortName: 'Fro', startDay: 0 },
      { name: 'Thaw', shortName: 'Th', startDay: 40 },
      { name: 'Month 3', shortName: 'M3', startDay: 70 },
    ])
    expect(c.seasons.map(s => [s.name, s.start, s.end])).toEqual([['Cold', 0, 49], ['Season 2', 50, 99]])
    expect(c).toMatchObject({ yearLength: 100, weekLength: 5, yearStartDow: 2 })
    expect(c.memorableDays).toHaveLength(1)
  })

  it('no definition is the Gregorian default, quietly', () => {
    expect(parseCalendarConfig(null)).toBe(DEFAULT_CALENDAR_CONFIG)
    expect(parseCalendarConfig('')).toBe(DEFAULT_CALENDAR_CONFIG)
    expect(logError).not.toHaveBeenCalled()
  })

  it('an unreadable definition falls back, and is logged once however often it is read', () => {
    expect(parseCalendarConfig('{broken')).toBe(DEFAULT_CALENDAR_CONFIG)
    parseCalendarConfig('{broken')
    expect(logError).toHaveBeenCalledTimes(1)
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('calendar'), expect.any(Error))
  })
})

describe('parseCalendarDef', () => {
  it('gives the date input its names and the month lengths', () => {
    expect(parseCalendarDef(YD)).toEqual({ monthNames: ['Frost', 'Thaw', 'Month 3'], monthLengths: [40, 30, 30], seasonNames: ['Cold', 'Season 2'], weekCount: 20 })
  })

  it('an empty definition has no dropdowns rather than the Gregorian ones', () => {
    expect(parseCalendarDef('')).toEqual({ monthNames: [], monthLengths: [], seasonNames: [], weekCount: 53 })
  })
})


describe('season track', () => {
    it('colours go round again past eight', () => {
        expect(seasonColor(0)).toBe('#e8944a')
        expect(seasonColor(8)).toBe(seasonColor(0))
    })
    it('a season is as long as its days; one wrapping past the year end counts on from the start; never less than one', () => {
        const segs = seasonSegments([
            { name: 'Spring', start: 80, end: 171 },
            { name: '', start: 355, end: 79 },
            { name: 'Odd', start: 10, end: 10 - 365 },
        ], 365)
        expect(segs.map(s => s.length)).toEqual([92, 90, 1])
        expect(segs[1]!.name).toBe('Season 2')
        expect(segs.map(s => s.color)).toEqual([seasonColor(0), seasonColor(1), seasonColor(2)])
    })
})

/** The full reading the calendar editor and both calendar views share (Dup-12). */
describe('readYearDefinition', () => {
  it('fills what a section leaves out with the editor\'s defaults', () => {
    const r = readYearDefinition(YD)
    expect(r.yearLength).toBe(100)
    expect(r.months).toEqual({ haveShortName: false, list: [
      { name: 'Frost', shortName: '', length: 40, season: 0 },
      { name: 'Thaw', shortName: 'Th', length: 30, season: 0 },
      { name: 'Month 3', shortName: '', length: 30, season: 0 },
    ] })
    expect(r.week).toEqual({ length: 5, daysHaveNames: false, days: ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5'],
      daysHaveShortNames: false, daysShort: ['D1', 'D2', 'D3', 'D4', 'D5'], weekend: [] })
    expect(r.seasons!.list[1]).toEqual({ name: 'Season 2', shortName: '', start: 50, end: 99, significance: '' })
  })

  it('a bare definition: 365 days, twelve 30-day months once months are defined, no other section', () => {
    expect(readYearDefinition('{}')).toEqual({ yearLength: 365, months: null, week: null, seasons: null, memorableDays: null })
    const m = readYearDefinition('{"month_definition":{}}').months!
    expect([m.list.length, m.list[11]!.length]).toEqual([12, 30])
    expect(readYearDefinition('{"season_definition":{}}').seasons).toBeNull()   // no count, no seasons
  })

  it('keeps stored names and copies the arrays, so editing one never edits the parsed JSON', () => {
    const wd = { length: 2, days_have_names: true, days: ['Sun', 'Moon'], days_have_short_names: true, days_short: ['S', 'M'], weekend: [1] }
    const w = readYearDefinition(JSON.stringify({ week_definition: wd })).week!
    expect(w).toEqual({ length: 2, daysHaveNames: true, days: ['Sun', 'Moon'], daysHaveShortNames: true, daysShort: ['S', 'M'], weekend: [1] })
  })

  it('a memorable day is coerced to a full one and keeps any key it does not know', () => {
    const [d] = readYearDefinition(JSON.stringify({ memorable_days: [{ id: 7, name: 'Feast', startMonth: '2', extra: 'kept' }] })).memorableDays!
    expect(d).toMatchObject({ id: '7', name: 'Feast', color: '#aaa', type: 'fixed', startMonth: 2, startDay: 0, endMonth: 0, endDay: 0, isRange: false, weekDays: [], extra: 'kept' })
    expect(d!.rule).toBeUndefined()   // the editor fills it; the views say it cannot be read
    expect(readYearDefinition('{"memorable_days":{}}').memorableDays).toBeNull()
  })

  it('throws on text that is not JSON, unlike parseCalendarConfig', () => {
    expect(() => readYearDefinition('{broken')).toThrow()
  })
})
