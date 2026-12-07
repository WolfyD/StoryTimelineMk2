import { describe, it, expect, afterEach } from 'vitest'
import { effectScope, nextTick, type EffectScope } from 'vue'
import { useYearDefinition } from '@/composables/useYearDefinition'
import { useLodProfile, yearAndWider, ADD_LOD_KEYS } from '@/composables/useLodProfile'
import { toFraction } from '@/utils/lodFractions'

/**
 * The calendar editor's LOD profile on its own, against a real year: Auto LOD, the step fractions that
 * follow the year until a level is edited by hand, the add form, sort and drag, and the tick distances.
 * The page test (CalendarApp.test.ts) drives the same through the table.
 */

const scopes: EffectScope[] = []
function setup() {
    const scope = effectScope()
    scopes.push(scope)
    return scope.run(() => {
        const year = useYearDefinition()
        return { year, lod: useLodProfile(year) }
    })!
}
afterEach(() => { scopes.splice(0).forEach(s => s.stop()) })

const keys = (lod: ReturnType<typeof setup>['lod']) => lod.lodLevels.value.map(l => l.formatKey)
const input = (value: string) => Object.assign(document.createElement('input'), { value })

describe('useLodProfile — Auto LOD', () => {
    it('builds a level for every unit the year has, with the default tick distances', async () => {
        const { year, lod } = setup()
        year.startFresh()
        year.hasSeasons.value = true
        for (let i = 0; i < 4; i++) year.addSeason()
        year.hasWeekDef.value = true
        await nextTick()
        lod.lodManuallyEdited.value = true
        lod.autoSetLod()
        expect(keys(lod)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'SEASONS', 'MONTHS', 'WEEKS', 'DAYS'])
        expect(lod.lodLevels.value.map(l => l.stepFraction)).toEqual([1000, 100, 10, 1, 1 / 4, 1 / 12, 7 / 360, 1 / 360])
        expect(lod.lodLevels.value.map(l => l.tickDistance)).toEqual([300, 200, 130, undefined, undefined, undefined, 50, 50])
        expect(lod.lodLevels.value.map(l => l.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
        expect(lod.lodManuallyEdited.value).toBe(false)
    })

    it('a bare year gets years and wider, and DAYS', () => {
        const { lod } = setup()
        lod.autoSetLod()
        expect(keys(lod)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'DAYS'])
    })

    it('yearAndWider hands out a fresh array each time', () => {
        const a = yearAndWider()
        a[0]!.stepFraction = 5
        expect(yearAndWider()[0]!.stepFraction).toBe(1000)
        expect(ADD_LOD_KEYS).not.toContain('YEARS')
    })
})

describe('useLodProfile — following the year', () => {
    it('adds and updates levels in step order as the year changes, and drops switched-off ones', async () => {
        const { year, lod } = setup()
        lod.lodLevels.value = [...yearAndWider(), { index: 4, formatKey: 'DAYS', stepFraction: 1 / 365 }]
        year.startFresh()
        await nextTick()
        expect(keys(lod)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'MONTHS', 'DAYS'])
        expect(lod.lodLevels.value.find(l => l.formatKey === 'DAYS')!.stepFraction).toBe(1 / 360)
        expect(lod.lodLevels.value.map(l => l.index)).toEqual([0, 1, 2, 3, 4, 5])

        year.hasWeekDef.value = true
        year.hasSeasons.value = true
        year.addSeason()
        year.addSeason()
        await nextTick()
        expect(keys(lod)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'SEASONS', 'MONTHS', 'WEEKS', 'DAYS'])

        year.addMonth()
        await nextTick()
        expect(lod.lodLevels.value.find(l => l.formatKey === 'MONTHS')!.stepFraction).toBe(1 / 13)

        year.hasWeekDef.value = false
        year.hasSeasons.value = false
        await nextTick()
        expect(keys(lod)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'MONTHS', 'DAYS'])
    })

    it('stops following once a level is edited by hand', async () => {
        const { year, lod } = setup()
        lod.lodLevels.value = yearAndWider()
        lod.lodManuallyEdited.value = true
        year.startFresh()
        await nextTick()
        expect(keys(lod)).not.toContain('MONTHS')
    })

    it('a level the saved profile lacks stays out, until its unit is switched off and on again', async () => {
        const { year, lod } = setup()
        year.parse(JSON.stringify({ length: 360, months: 12, month_definition: {}, seasons: 2, season_definition: {} }))
        lod.lodLevels.value = yearAndWider()
        lod.rememberAbsent()
        await nextTick()
        year.addMonth()
        await nextTick()
        expect(keys(lod)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS'])
        year.hasSeasons.value = false
        await nextTick()
        year.hasSeasons.value = true
        await nextTick()
        expect(keys(lod)).toContain('SEASONS')
        expect(keys(lod)).not.toContain('MONTHS')
    })
})

describe('useLodProfile — editing by hand', () => {
    it('the add form opens blank, refuses blank and YEARS, and adds a trimmed key', () => {
        const { lod } = setup()
        lod.lodLevels.value = yearAndWider()
        lod.openAddLodForm()
        expect(lod.showAddLodForm.value).toBe(true)
        expect(lod.addLodKey.value).toBe('')
        for (const k of ['  ', 'YEARS']) {
            lod.addLodKey.value = k
            lod.confirmAddLod()
            expect(lod.lodLevels.value).toHaveLength(4)
            expect(lod.lodManuallyEdited.value).toBe(false)
        }
        lod.addLodKey.value = ' HOURS '
        lod.addLodStep.value = 0.0001
        lod.confirmAddLod()
        expect(lod.lodLevels.value[4]).toEqual({ index: 4, formatKey: 'HOURS', stepFraction: 0.0001 })
        expect(lod.showAddLodForm.value).toBe(false)
        expect(lod.lodManuallyEdited.value).toBe(true)
    })

    it('sorts broadest first and re-indexes', () => {
        const { lod } = setup()
        lod.lodLevels.value = [...yearAndWider()].reverse()
        lod.sortLodByStep()
        expect(keys(lod)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS'])
        expect(lod.lodLevels.value.map(l => l.index)).toEqual([0, 1, 2, 3])
        expect(lod.lodManuallyEdited.value).toBe(true)
    })

    it('a drag moves a level; a drop on itself changes nothing', () => {
        const { lod } = setup()
        lod.lodLevels.value = yearAndWider()
        const dataTransfer = { effectAllowed: '' }
        lod.onLodDragStart(0, { dataTransfer } as unknown as DragEvent)
        expect(dataTransfer.effectAllowed).toBe('move')
        lod.onLodDragOver(2)
        expect(lod.lodDragOver.value).toBe(2)
        lod.onLodDrop(2)
        expect(keys(lod)).toEqual(['CENTURIES', 'DECADES', 'MILLENNIA', 'YEARS'])
        expect(lod.lodLevels.value.map(l => l.index)).toEqual([0, 1, 2, 3])
        expect(lod.lodDragIndex.value).toBeNull()
        expect(lod.lodDragOver.value).toBeNull()
        expect(lod.lodManuallyEdited.value).toBe(true)

        lod.lodManuallyEdited.value = false
        lod.onLodDragStart(1, {} as DragEvent)
        lod.onLodDrop(1)
        expect(keys(lod)).toEqual(['CENTURIES', 'DECADES', 'MILLENNIA', 'YEARS'])
        expect(lod.lodManuallyEdited.value).toBe(false)
        lod.onLodDragStart(1, {} as DragEvent)
        lod.onLodDragOver(3)
        lod.onLodDragEnd()
        expect([lod.lodDragIndex.value, lod.lodDragOver.value]).toEqual([null, null])
    })

    it('removes a level, but never YEARS', () => {
        const { lod } = setup()
        lod.lodLevels.value = yearAndWider()
        lod.removeLodLevelManual(3)
        expect(keys(lod)).toContain('YEARS')
        expect(lod.lodManuallyEdited.value).toBe(false)
        lod.removeLodLevelManual(0)
        expect(keys(lod)).toEqual(['CENTURIES', 'DECADES', 'YEARS'])
        expect(lod.lodManuallyEdited.value).toBe(true)
    })

    it('takes a step fraction as N/D, refuses nonsense and negatives, and repaints the field', () => {
        const { lod } = setup()
        const level = { index: 0, formatKey: 'X', stepFraction: 1 }
        const el = input('1/4')
        lod.updateStepFraction(level, el)
        expect(level.stepFraction).toBe(0.25)
        expect(el.value).toBe(toFraction(0.25))
        for (const bad of ['abc', '-2']) {
            const e = input(bad)
            lod.updateStepFraction(level, e)
            expect(level.stepFraction).toBe(0.25)
            expect(e.value).toBe(toFraction(0.25))
        }
    })
})

describe('useLodProfile — tick distances and the saved profile', () => {
    it('a blank, zero or negative tick distance means inherit', () => {
        const { lod } = setup()
        const level: { index: number; formatKey: string; stepFraction: number; tickDistance?: number } = { index: 0, formatKey: 'X', stepFraction: 1 }
        lod.updateTickDistance(level, '120')
        expect(level.tickDistance).toBe(120)
        for (const s of ['', '  ', '0', '-3', 'abc']) {
            lod.updateTickDistance(level, '120')
            lod.updateTickDistance(level, s)
            expect('tickDistance' in level).toBe(false)
        }
    })

    it('Auto fills the defaults whatever the key\'s case and clears the rest, step fractions untouched', () => {
        const { lod } = setup()
        lod.lodLevels.value = [
            { index: 0, formatKey: 'millennia', stepFraction: 999 },
            { index: 1, formatKey: 'YEARS', stepFraction: 1, tickDistance: 80 },
            { index: 2, formatKey: 'DAYS', stepFraction: 0.01 },
        ]
        lod.autoSetTickDistances()
        expect(lod.lodLevels.value.map(l => l.tickDistance)).toEqual([300, undefined, 50])
        expect(lod.lodLevels.value.map(l => l.stepFraction)).toEqual([999, 1, 0.01])
    })

    it('saves each level indexed by where it stands', () => {
        const { lod } = setup()
        lod.lodLevels.value = [{ index: 7, formatKey: 'YEARS', stepFraction: 1 }, { index: 2, formatKey: 'DAYS', stepFraction: 0.5 }]
        expect(JSON.parse(lod.profileJson()).map((l: { index: number }) => l.index)).toEqual([0, 1])
    })
})
