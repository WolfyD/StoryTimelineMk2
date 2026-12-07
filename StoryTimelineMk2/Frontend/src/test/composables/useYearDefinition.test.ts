import { describe, it, expect, afterEach } from 'vitest'
import { effectScope, nextTick, type EffectScope } from 'vue'
import { useYearDefinition } from '@/composables/useYearDefinition'

/**
 * The calendar editor's year on its own: months and year length in step, the week's day arrays, the
 * season spread, memorable days, and the YearDefinition JSON both ways. The page test (CalendarApp.test.ts)
 * drives the same through the form.
 */

const scopes: EffectScope[] = []
function setup() {
    const scope = effectScope()
    scopes.push(scope)
    return scope.run(() => useYearDefinition())!
}
afterEach(() => { scopes.splice(0).forEach(s => s.stop()) })

const input = (value: string) => Object.assign(document.createElement('input'), { value })

describe('useYearDefinition — months and year length', () => {
    it('the year length follows the months, a cleared month counting as nothing', async () => {
        const y = setup()
        y.startFresh()
        await nextTick()
        expect(y.yearLength.value).toBe(360)
        y.months.value[0]!.length = '' as unknown as number
        await nextTick()
        expect(y.yearLength.value).toBe(330)
    })

    it('typing a year length scales the months, the last taking what is left', async () => {
        const y = setup()
        y.startFresh()
        await nextTick()
        y.onYearLengthInput(input('365'))
        await nextTick()
        expect(y.months.value.slice(0, 11).every(m => m.length === 30)).toBe(true)
        expect(y.months.value[11]!.length).toBe(35)
        expect(y.yearLength.value).toBe(365)
    })

    it('a refused year length leaves it alone and puts it back in the field', async () => {
        const y = setup()
        y.startFresh()
        await nextTick()
        for (const v of ['0', '', '-5']) {
            const el = input(v)
            y.onYearLengthInput(el)
            expect(y.yearLength.value).toBe(360)
            expect(el.value).toBe('360')
        }
    })

    it('with no months the year length is simply set', () => {
        const y = setup()
        y.onYearLengthInput(input('400'))
        expect(y.yearLength.value).toBe(400)
    })

    it('adds and removes months', async () => {
        const y = setup()
        y.addMonth()
        y.addMonth()
        expect(y.months.value.map(m => m.name)).toEqual(['Month 1', 'Month 2'])
        y.removeMonth(0)
        expect(y.months.value.map(m => m.name)).toEqual(['Month 2'])
        await nextTick()
        expect(y.yearLength.value).toBe(30)
    })
})

describe('useYearDefinition — weeks', () => {
    it('starts with seven named days and keeps the arrays as long as the week', async () => {
        const y = setup()
        expect(y.dayNames.value).toEqual(['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5', 'Day 6', 'Day 7'])
        expect(y.dayShortNames.value[6]).toBe('D7')
        y.weekendDays.value = [1, 6]
        y.weekLength.value = 5
        await nextTick()
        expect(y.dayNames.value).toHaveLength(5)
        expect(y.dayShortNames.value).toHaveLength(5)
        expect(y.weekendDays.value).toEqual([1])
        y.weekLength.value = 6
        await nextTick()
        expect(y.dayNames.value[5]).toBe('Day 6')
    })

    it('a week length cleared mid-edit keeps the day names', async () => {
        const y = setup()
        y.dayNames.value[0] = 'Moonday'
        y.weekLength.value = '' as unknown as number
        await nextTick()
        expect(y.dayNames.value).toHaveLength(7)
        expect(y.dayNames.value[0]).toBe('Moonday')
    })

    it('toggles weekend days', () => {
        const y = setup()
        y.toggleWeekend(5)
        expect(y.isWeekend(5)).toBe(true)
        y.toggleWeekend(5)
        expect(y.isWeekend(5)).toBe(false)
    })

    it('labels the picker with short names first, then names, and not at all without a week', () => {
        const y = setup()
        expect(y.dayLabelsForPicker.value).toBeUndefined()
        y.hasWeekDef.value = true
        expect(y.dayLabelsForPicker.value).toBeUndefined()
        y.daysHaveNames.value = true
        expect(y.dayLabelsForPicker.value?.[0]).toBe('Day 1')
        y.daysHaveShortNames.value = true
        expect(y.dayLabelsForPicker.value?.[0]).toBe('D1')
        y.dayShortNames.value = ['A']
        expect(y.dayLabelsForPicker.value?.[0]).toBe('Day 1')
    })
})

describe('useYearDefinition — seasons', () => {
    it('spreads the seasons evenly, the spare days going to the first', () => {
        const y = setup()
        y.yearLength.value = 365
        for (let i = 0; i < 4; i++) y.addSeason()
        y.applySeasonDOY(1)
        expect(y.seasons.value.map(s => [s.start, s.end])).toEqual([[0, 91], [92, 182], [183, 273], [274, 364]])
    })

    it('wraps round the year when the first season starts late', () => {
        const y = setup()
        y.yearLength.value = 365
        y.addSeason()
        y.addSeason()
        y.applySeasonDOY(300)
        expect(y.seasons.value.map(s => [s.start, s.end])).toEqual([[299, 116], [117, 298]])
    })

    it('does nothing with no seasons, and shows no track while they are off', () => {
        const y = setup()
        y.applySeasonDOY(1)
        y.addSeason()
        expect(y.seasonSegments.value).toEqual([])
        y.hasSeasons.value = true
        expect(y.seasonSegments.value.length).toBeGreaterThan(0)
        y.removeSeason(0)
        expect(y.seasons.value).toEqual([])
    })
})

describe('useYearDefinition — memorable days', () => {
    it('adds a day and returns its id; removes by id, and an unknown id is a no-op', () => {
        const y = setup()
        const a = y.addMemorableDay()
        const b = y.addMemorableDay()
        expect(y.memorableDays.value.map(d => d.id)).toEqual([a, b])
        expect(y.memorableDays.value[0]).toMatchObject({ name: 'New Day', type: 'fixed', isRange: false })
        y.removeMemorableDayById('nope')
        expect(y.memorableDays.value).toHaveLength(2)
        y.removeMemorableDayById(a)
        expect(y.memorableDays.value.map(d => d.id)).toEqual([b])
        y.removeMemorableDay(0)
        expect(y.memorableDays.value).toEqual([])
    })
})

describe('useYearDefinition — the JSON', () => {
    const stored = JSON.stringify({
        length: 365, months: 2,
        month_definition: { months_have_short_name: true, 0: { name: 'Frost', short_name: 'Fr', length: 200, season: 1 }, 1: { name: 'Thaw', length: 160 } },
        week_definition: { length: 5, days_have_names: true, days: ['A', 'B', 'C', 'D', 'E'], days_have_short_names: false, weekend: [4] },
        seasons: 2, season_definition: { seasons_have_short_name: false, 0: { name: 'Cold', start: 0, end: 199 }, 1: { name: 'Warm', start: 200, end: 364, significance: 'hottest' } },
        memorable_days: [{ id: 'm1', name: 'Fest', color: '#fff', startMonth: 0, startDay: 3, endMonth: 0, endDay: 3, isRange: false }],
    })

    it('reads every part, and the stored year length wins over the months for the load', async () => {
        const y = setup()
        y.parse(stored)
        await nextTick()
        expect(y.yearLength.value).toBe(365)   // the months sum to 360
        expect(y.months.value).toEqual([
            { name: 'Frost', shortName: 'Fr', length: 200, season: 1 },
            { name: 'Thaw', shortName: '', length: 160, season: 0 },
        ])
        expect(y.hasWeekDef.value).toBe(true)
        expect(y.weekLength.value).toBe(5)
        expect(y.dayNames.value).toEqual(['A', 'B', 'C', 'D', 'E'])
        expect(y.dayShortNames.value).toEqual(['D1', 'D2', 'D3', 'D4', 'D5'])
        expect(y.weekendDays.value).toEqual([4])
        expect(y.hasSeasons.value).toBe(true)
        expect(y.seasons.value[1]).toEqual({ name: 'Warm', shortName: '', start: 200, end: 364, significance: 'hottest' })
        expect(y.hasMemorableDays.value).toBe(true)
        expect(y.memorableDays.value[0]).toMatchObject({ id: 'm1', type: 'fixed', weekDays: [] })
        expect(y.memorableDays.value[0]!.rule).toBeDefined()
        // ...but an edit after the load follows the months again.
        y.months.value[1]!.length = 100
        await nextTick()
        expect(y.yearLength.value).toBe(300)
    })

    it('writes back what it read', async () => {
        const y = setup()
        y.parse(stored)
        await nextTick()
        const out = JSON.parse(y.build())
        const want = JSON.parse(stored)
        expect(out.month_definition).toEqual({ ...want.month_definition, 1: { name: 'Thaw', short_name: '', length: 160, season: 0 } })
        expect(out.week_definition).toEqual({ ...want.week_definition })
        expect(out.season_definition).toEqual(want.season_definition)
        expect(out.memorable_days[0]).toMatchObject({ id: 'm1', name: 'Fest' })
    })

    it('leaves out what is switched off', () => {
        const y = setup()
        y.startFresh()
        y.monthsHaveShortName.value = false
        y.addSeason()
        y.addMemorableDay()
        const out = JSON.parse(y.build())
        expect(out.months).toBe(12)
        expect(out.month_definition[0]).toEqual({ name: 'Month 1', length: 30 })
        expect(out.week_definition).toBeUndefined()
        expect(out.seasons).toBeUndefined()
        expect(out.season_definition).toBeUndefined()
        expect(out.memorable_days).toBeUndefined()
    })

    it('a week without names stores only its length and weekend', () => {
        const y = setup()
        y.hasWeekDef.value = true
        y.toggleWeekend(6)
        expect(JSON.parse(y.build()).week_definition).toEqual({ length: 7, days_have_names: false, days_have_short_names: false, weekend: [6] })
    })

    it('an empty string reads as nothing; text that is not JSON throws', () => {
        const y = setup()
        y.parse('')
        expect(y.months.value).toEqual([])
        expect(() => y.parse('{nope')).toThrow()
    })
})
