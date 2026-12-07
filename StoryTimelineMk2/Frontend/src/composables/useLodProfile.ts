/**
 * The calendar editor's LOD profile: the zoom levels, their step fractions and tick distances. Until
 * the user edits a level by hand, the step fractions follow the year's structure.
 */
import { ref, watch } from 'vue'
import { toFraction, parseFraction } from '@/utils/lodFractions'
import type { LodLevel } from '@/types/models'
import type { YearDefinition } from '@/composables/useYearDefinition'

export const KNOWN_FORMAT_KEYS = ['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'SEASONS', 'MONTHS', 'WEEKS', 'DAYS']
export const ADD_LOD_KEYS = KNOWN_FORMAT_KEYS.filter(k => k !== 'YEARS')

/**
 * BL-80 defaults, in pixels against the stock tick distance of 100. The coarse rungs carry the most
 * history per tick and want the room — a millennium of stripes at 100px is a smear — while a week or
 * a day wants less, so a season of days fits on one screen. The middle of the ladder is deliberately
 * absent: YEARS, SEASONS and MONTHS are what the stock distance was chosen for.
 */
const DEFAULT_TICK_DISTANCE: Record<string, number> = {
    MILLENNIA: 300, CENTURIES: 200, DECADES: 130, WEEKS: 50, DAYS: 50,
}

/** The four levels every calendar has, years and wider; a fresh array each time, since the editor changes it. */
export const yearAndWider = (): LodLevel[] => [
    { index: 0, formatKey: 'MILLENNIA', stepFraction: 1000 },
    { index: 1, formatKey: 'CENTURIES', stepFraction: 100 },
    { index: 2, formatKey: 'DECADES',   stepFraction: 10 },
    { index: 3, formatKey: 'YEARS',     stepFraction: 1 },
]

export function useLodProfile(year: Pick<YearDefinition, 'months' | 'hasSeasons' | 'seasons' | 'hasWeekDef' | 'weekLength' | 'yearLength'>) {
    const { months, hasSeasons, seasons, hasWeekDef, weekLength, yearLength } = year

    const lodProfileName = ref('LOD Profile')
    const lodLevels = ref<LodLevel[]>([])
    const useFractions = ref(false)
    const lodManuallyEdited = ref(false)
    // Levels the saved profile deliberately lacks: the auto-sync updates rows, it must not re-add these.
    const lodAbsentKeys = new Set<string>()

    // ---- Add-level form ----
    const showAddLodForm = ref(false)
    const addLodKey = ref('YEARS')
    const addLodStep = ref(1)

    function openAddLodForm() { showAddLodForm.value = true; addLodKey.value = ''; addLodStep.value = 1 }
    function confirmAddLod() {
        const key = addLodKey.value.trim()
        if (!key || key === 'YEARS') return
        lodManuallyEdited.value = true
        lodLevels.value.push({ index: lodLevels.value.length, formatKey: key, stepFraction: addLodStep.value })
        showAddLodForm.value = false
    }

    function sortLodByStep() {
        const items = [...lodLevels.value].sort((a, b) => b.stepFraction - a.stepFraction)
        items.forEach((l, i) => l.index = i)
        lodLevels.value = items
        lodManuallyEdited.value = true
    }

    // ---- Drag to reorder ----
    const lodDragIndex = ref<number | null>(null)
    const lodDragOver  = ref<number | null>(null)

    function onLodDragStart(i: number, e: DragEvent) {
        lodDragIndex.value = i
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
    }
    function onLodDragOver(i: number) { lodDragOver.value = i }
    function onLodDrop(i: number) {
        const from = lodDragIndex.value
        if (from === null || from === i) { lodDragIndex.value = null; lodDragOver.value = null; return }
        const items = [...lodLevels.value]
        const [moved] = items.splice(from, 1)
        if (!moved) return
        items.splice(i, 0, moved)
        items.forEach((l, idx) => l.index = idx)
        lodLevels.value = items
        lodManuallyEdited.value = true
        lodDragIndex.value = null
        lodDragOver.value = null
    }
    function onLodDragEnd() { lodDragIndex.value = null; lodDragOver.value = null }

    function removeLodLevelManual(i: number) {
        if (lodLevels.value[i]?.formatKey === 'YEARS') return
        lodManuallyEdited.value = true
        lodLevels.value.splice(i, 1)
    }

    function autoSetLod() {
        const levels = yearAndWider()
        if (hasSeasons.value && seasons.value.length > 0)
            levels.push({ index: levels.length, formatKey: 'SEASONS', stepFraction: 1 / seasons.value.length })
        if (months.value.length > 0)
            levels.push({ index: levels.length, formatKey: 'MONTHS', stepFraction: 1 / months.value.length })
        if (hasWeekDef.value && yearLength.value > 0)
            levels.push({ index: levels.length, formatKey: 'WEEKS', stepFraction: weekLength.value / yearLength.value })
        if (yearLength.value > 0)
            levels.push({ index: levels.length, formatKey: 'DAYS', stepFraction: 1 / yearLength.value })
        for (const l of levels) {
            const d = DEFAULT_TICK_DISTANCE[l.formatKey]
            if (d) l.tickDistance = d
        }
        lodLevels.value = levels
        lodManuallyEdited.value = false
    }

    function syncLodStepFractions() {
        // Remove SEASONS row if seasons disabled (and forget it was absent, so re-enabling adds it back)
        if (!hasSeasons.value) {
            lodLevels.value = lodLevels.value.filter(l => l.formatKey !== 'SEASONS')
            lodAbsentKeys.delete('SEASONS')
        }
        // Remove WEEKS row if weeks disabled
        if (!hasWeekDef.value) {
            lodLevels.value = lodLevels.value.filter(l => l.formatKey !== 'WEEKS')
            lodAbsentKeys.delete('WEEKS')
        }
        // Update an existing row; add a missing one at its place in step order (never re-add a removed one)
        const upsert = (formatKey: string, stepFraction: number) => {
            const row = lodLevels.value.find(l => l.formatKey === formatKey)
            if (row) { row.stepFraction = stepFraction; return }
            if (lodAbsentKeys.has(formatKey)) return
            const at = lodLevels.value.findIndex(l => l.stepFraction < stepFraction)
            lodLevels.value.splice(at < 0 ? lodLevels.value.length : at, 0, { index: 0, formatKey, stepFraction })
        }
        if (hasSeasons.value && seasons.value.length > 0) upsert('SEASONS', 1 / seasons.value.length)
        if (months.value.length > 0) upsert('MONTHS', 1 / months.value.length)
        if (hasWeekDef.value && yearLength.value > 0) upsert('WEEKS', weekLength.value / yearLength.value)
        // Update DAYS
        if (yearLength.value > 0) {
            const row = lodLevels.value.find(l => l.formatKey === 'DAYS')
            if (row) row.stepFraction = 1 / yearLength.value
        }
        // Re-index
        lodLevels.value.forEach((l, i) => l.index = i)
    }

    // ---- Auto-sync step fractions when not manually edited ----
    watch([months, hasSeasons, seasons, hasWeekDef, weekLength, yearLength], () => {
        if (lodManuallyEdited.value) return
        syncLodStepFractions()
    }, { deep: true })

    /** After a load: a level the sync would add but the saved profile lacks was removed on purpose — keep it out. */
    function rememberAbsent() {
        const wanted = { SEASONS: hasSeasons.value, MONTHS: months.value.length > 0, WEEKS: hasWeekDef.value }
        for (const [k, on] of Object.entries(wanted))
            if (on && !lodLevels.value.some(l => l.formatKey === k)) lodAbsentKeys.add(k)
    }

    function updateStepFraction(lod: LodLevel, input: HTMLInputElement) {
        const v = parseFraction(input.value)
        if (!isNaN(v) && v >= 0) lod.stepFraction = v
        input.value = toFraction(lod.stepFraction)   // a refused entry would otherwise stay on screen
    }

    /** Blank means inherit, so an emptied field drops the override rather than storing a zero divisor. */
    function updateTickDistance(lod: LodLevel, str: string) {
        const v = parseFloat(str)
        if (str.trim() === '' || isNaN(v) || v <= 0) delete lod.tickDistance
        else lod.tickDistance = v
    }

    /** The defaults above, without resetting the step fractions the way Auto LOD does. */
    function autoSetTickDistances() {
        for (const l of lodLevels.value) {
            const d = DEFAULT_TICK_DISTANCE[(l.formatKey ?? '').toUpperCase()]
            if (d) l.tickDistance = d
            else delete l.tickDistance
        }
    }

    /** The profile as SaveCalendar stores it, each level indexed by where it stands. */
    const profileJson = () => JSON.stringify(lodLevels.value.map((l, i) => ({ ...l, index: i })))

    return {
        lodProfileName, lodLevels, useFractions, lodManuallyEdited,
        showAddLodForm, addLodKey, addLodStep, openAddLodForm, confirmAddLod, sortLodByStep,
        lodDragIndex, lodDragOver, onLodDragStart, onLodDragOver, onLodDrop, onLodDragEnd,
        removeLodLevelManual, autoSetLod, rememberAbsent,
        updateStepFraction, updateTickDistance, autoSetTickDistances, profileJson,
    }
}

export type LodProfile = ReturnType<typeof useLodProfile>
