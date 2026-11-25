import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/bridge/api', () => ({ logError: vi.fn(async () => 'logged') }))

import { parseCalendarConfig, parseCalendarDef, seasonColor, seasonSegments } from '@/utils/calendarDef'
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
