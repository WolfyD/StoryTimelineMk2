/**
 * The calendar editor's year: months, weeks, seasons and memorable days, read from and written to the
 * YearDefinition JSON. The months and the year length keep each other in step.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { seasonSegments as seasonSegmentsOf } from '@/utils/calendarDef'
import { defaultRelativeRule, type RelativeRule } from '@/utils/relativeRule'
import type { MemorableDay } from '@/components/MemorableDaysModal.vue'

export interface MonthEntry { name: string; shortName: string; length: number; season: number }
export interface SeasonEntry { name: string; shortName: string; start: number; end: number; significance: string }

export function useYearDefinition() {
    let isScalingMonths = false  // prevents months→year feedback loop during year-driven updates
    const yearLength = ref(365)

    // Months
    const monthsHaveShortName = ref(true)
    const months = ref<MonthEntry[]>([])

    // Months → Year: keep yearLength in sync with the sum of month lengths
    watch(months, () => {
        if (isScalingMonths) return
        // Number(...) || 0: a month length cleared mid-edit is '' — plain `+` would
        // switch to string concatenation ("03030…") and corrupt yearLength.
        yearLength.value = months.value.reduce((s, m) => s + (Number(m.length) || 0), 0)
    }, { deep: true })

    // Year → Months: scale all months proportionally when the user edits yearLength directly
    function onYearLengthInput(input: HTMLInputElement) {
        scaleYear(Number(input.value))
        // A refused entry (blank, 0) leaves yearLength as it was, so Vue would not repaint the field.
        input.value = String(yearLength.value)
    }
    function scaleYear(newVal: number) {
        if (!(newVal >= 1)) return
        const oldTotal = months.value.reduce((s, m) => s + (Number(m.length) || 0), 0)   // '' as in the watcher above
        if (months.value.length === 0 || oldTotal === 0) {
            yearLength.value = newVal
            return
        }
        isScalingMonths = true
        const ratio = newVal / oldTotal
        let distributed = 0
        months.value.forEach((m, i) => {
            if (i < months.value.length - 1) {
                const scaled = Math.max(1, Math.round(m.length * ratio))
                m.length = scaled
                distributed += scaled
            } else {
                m.length = Math.max(1, newVal - distributed)
            }
        })
        yearLength.value = months.value.reduce((s, m) => s + m.length, 0)
        nextTick(() => { isScalingMonths = false })
    }

    // Weeks
    const hasWeekDef = ref(false)
    const weekLength = ref(7)
    const daysHaveNames = ref(false)
    const dayNames = ref<string[]>([])
    const daysHaveShortNames = ref(false)
    const dayShortNames = ref<string[]>([])
    const weekendDays = ref<number[]>([])

    // Seasons
    const hasSeasons = ref(false)
    const seasonsHaveShortName = ref(false)
    const seasons = ref<SeasonEntry[]>([])
    const seasonSegments = computed(() => hasSeasons.value ? seasonSegmentsOf(seasons.value, yearLength.value) : [])

    /** Spreads the seasons evenly over the year, the first starting on `firstDay` (1 = the year's first). */
    function applySeasonDOY(firstDay: number) {
        const n = seasons.value.length
        if (n === 0) return
        const startIdx = Math.max(0, firstDay - 1) // convert to 0-indexed
        const base = Math.floor(yearLength.value / n)
        const extra = yearLength.value % n
        let cur = startIdx
        seasons.value.forEach((s, i) => {
            const len = base + (i < extra ? 1 : 0)
            s.start = cur % yearLength.value
            s.end = (cur + len - 1) % yearLength.value
            cur += len
        })
    }

    // Memorable days
    const hasMemorableDays = ref(false)
    const memorableDays = ref<MemorableDay[]>([])

    /** Adds a blank day and returns its id, so the modal can select it. */
    function addMemorableDay(): string {
        const id = crypto.randomUUID()
        memorableDays.value.push({
            id,
            name: 'New Day',
            color: '#e8944a',
            type: 'fixed',
            startMonth: 0,
            startDay: 1,
            endMonth: 0,
            endDay: 1,
            isRange: false,
            weekDays: [],
            rule: defaultRelativeRule(),
        })
        return id
    }
    function removeMemorableDay(i: number) { memorableDays.value.splice(i, 1) }
    function removeMemorableDayById(id: string) {
        const i = memorableDays.value.findIndex(d => d.id === id)
        if (i >= 0) removeMemorableDay(i)
    }

    const dayLabelsForPicker = computed((): string[] | undefined => {
        if (!hasWeekDef.value || weekLength.value === 0) return undefined
        if (daysHaveShortNames.value && dayShortNames.value.length >= weekLength.value)
            return dayShortNames.value.slice(0, weekLength.value)
        if (daysHaveNames.value && dayNames.value.length >= weekLength.value)
            return dayNames.value.slice(0, weekLength.value)
        return undefined
    })

    // ---- Sync day arrays when week length changes ----
    watch(weekLength, (newLen) => {
        // v-model.number yields '' while the user clears the field to retype —
        // splice('') === splice(0) would wipe every custom day name. Ignore
        // transient invalid values; the arrays sync once a real number lands.
        if (!Number.isInteger(newLen) || newLen < 1) return
        while (dayNames.value.length < newLen) {
            const i = dayNames.value.length
            dayNames.value.push(`Day ${i + 1}`)
            dayShortNames.value.push(`D${i + 1}`)
        }
        dayNames.value.splice(newLen)
        dayShortNames.value.splice(newLen)
        weekendDays.value = weekendDays.value.filter(d => d < newLen)
    }, { immediate: true })   // a new calendar's names start as Day n too, not as holes that save as null

    /** A new calendar: twelve thirty-day months. */
    function startFresh() {
        months.value = Array.from({ length: 12 }, (_, i) => ({ name: `Month ${i + 1}`, shortName: `M${i + 1}`, length: 30, season: 0 }))
    }

    /** Reads a stored YearDefinition. Throws if it is not JSON; what was read before the throw stays. */
    function parse(json: string) {
        if (!json) return
        isScalingMonths = true
        try {
            const yd = JSON.parse(json)
            yearLength.value = yd.length ?? 365

            if (yd.month_definition) {
                monthsHaveShortName.value = yd.month_definition.months_have_short_name ?? false
                const count = yd.months ?? 12
                months.value = []
                for (let i = 0; i < count; i++) {
                    const m = yd.month_definition[String(i)]
                    months.value.push({ name: m?.name ?? `Month ${i + 1}`, shortName: m?.short_name ?? '', length: m?.length ?? 30, season: m?.season ?? 0 })
                }
            }

            if (yd.week_definition) {
                hasWeekDef.value = true
                weekLength.value = yd.week_definition.length ?? 7
                daysHaveNames.value = yd.week_definition.days_have_names ?? false
                dayNames.value = yd.week_definition.days ? [...yd.week_definition.days] : Array.from({ length: weekLength.value }, (_, i) => `Day ${i + 1}`)
                daysHaveShortNames.value = yd.week_definition.days_have_short_names ?? false
                dayShortNames.value = yd.week_definition.days_short ? [...yd.week_definition.days_short] : Array.from({ length: weekLength.value }, (_, i) => `D${i + 1}`)
                weekendDays.value = yd.week_definition.weekend ? [...yd.week_definition.weekend] : []
            }

            if (yd.season_definition && yd.seasons) {
                hasSeasons.value = true
                seasonsHaveShortName.value = yd.season_definition.seasons_have_short_name ?? false
                seasons.value = []
                for (let i = 0; i < (yd.seasons as number); i++) {
                    const s = yd.season_definition[String(i)]
                    seasons.value.push({ name: s?.name ?? `Season ${i + 1}`, shortName: s?.short_name ?? '', start: s?.start ?? 0, end: s?.end ?? 89, significance: s?.significance ?? '' })
                }
            }

            if (yd.memorable_days && Array.isArray(yd.memorable_days)) {
                hasMemorableDays.value = true
                memorableDays.value = (yd.memorable_days as Record<string, unknown>[]).map(d => ({
                    ...d,
                    type: (d.type as 'fixed' | 'weekly' | 'relative') ?? 'fixed',
                    weekDays: (d.weekDays as number[]) ?? [],
                    rule: (d.rule as RelativeRule) ?? defaultRelativeRule(),
                })) as MemorableDay[]
            }
        } finally {
            nextTick(() => { isScalingMonths = false })
        }
    }

    function build(): string {
        const yd: Record<string, unknown> = { length: yearLength.value, months: months.value.length }

        const md: Record<string, unknown> = { months_have_short_name: monthsHaveShortName.value }
        months.value.forEach((m, i) => {
            const entry: Record<string, unknown> = { name: m.name, length: m.length }
            if (monthsHaveShortName.value) entry.short_name = m.shortName
            if (hasSeasons.value) entry.season = m.season
            md[String(i)] = entry
        })
        yd.month_definition = md

        if (hasWeekDef.value) {
            const wd: Record<string, unknown> = { length: weekLength.value, days_have_names: daysHaveNames.value }
            if (daysHaveNames.value) wd.days = dayNames.value.slice(0, weekLength.value)
            wd.days_have_short_names = daysHaveShortNames.value
            if (daysHaveShortNames.value) wd.days_short = dayShortNames.value.slice(0, weekLength.value)
            wd.weekend = weekendDays.value
            yd.week_definition = wd
        }

        if (hasSeasons.value && seasons.value.length > 0) {
            yd.seasons = seasons.value.length
            const sd: Record<string, unknown> = { seasons_have_short_name: seasonsHaveShortName.value }
            seasons.value.forEach((s, i) => {
                const entry: Record<string, unknown> = { name: s.name, start: s.start, end: s.end }
                if (seasonsHaveShortName.value && s.shortName) entry.short_name = s.shortName
                if (s.significance) entry.significance = s.significance
                sd[String(i)] = entry
            })
            yd.season_definition = sd
        }

        if (hasMemorableDays.value && memorableDays.value.length > 0) {
            yd.memorable_days = memorableDays.value
        }

        return JSON.stringify(yd)
    }

    function addMonth() { months.value.push({ name: `Month ${months.value.length + 1}`, shortName: '', length: 30, season: 0 }) }
    function removeMonth(i: number) { months.value.splice(i, 1) }
    function addSeason() { seasons.value.push({ name: `Season ${seasons.value.length + 1}`, shortName: '', start: 0, end: 89, significance: '' }) }
    function removeSeason(i: number) { seasons.value.splice(i, 1) }
    function isWeekend(d: number) { return weekendDays.value.includes(d) }
    function toggleWeekend(d: number) {
        const idx = weekendDays.value.indexOf(d)
        if (idx >= 0) weekendDays.value.splice(idx, 1)
        else weekendDays.value.push(d)
    }

    return {
        yearLength, monthsHaveShortName, months, onYearLengthInput,
        hasWeekDef, weekLength, daysHaveNames, dayNames, daysHaveShortNames, dayShortNames, weekendDays,
        hasSeasons, seasonsHaveShortName, seasons, seasonSegments, applySeasonDOY,
        hasMemorableDays, memorableDays, addMemorableDay, removeMemorableDay, removeMemorableDayById, dayLabelsForPicker,
        startFresh, parse, build,
        addMonth, removeMonth, addSeason, removeSeason, isWeekend, toggleWeekend,
    }
}

export type YearDefinition = ReturnType<typeof useYearDefinition>
