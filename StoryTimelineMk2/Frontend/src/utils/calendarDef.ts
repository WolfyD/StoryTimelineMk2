/**
 * A calendar's `year_definition` JSON, parsed once.
 *
 * This read existed twice — here for the month and season names a date input shows, and again inside
 * the timeline store for the `CalendarFormatConfig` the canvas labels dates from. Two parses of one
 * string is one parse too many, and BL-79 needs the editor to know the real month and season
 * boundaries to store a date correctly, which is exactly what the store's copy already worked out.
 * So the store's version lives here now and `parseCalendarDef` is derived from it.
 */
import { DEFAULT_CALENDAR_CONFIG, type CalendarFormatConfig } from '@/utils/timelineLayout'
import { logError } from '@/bridge/api'
import type { MemDayMarker } from '@/types/models'
import type { RelativeRule } from '@/utils/relativeRule'
import type { MemorableDay } from '@/components/MemorableDaysModal.vue'

// ponytail: one log per broken text, not per read -- every computed that parses it would repeat it.
const reported = new Set<string>()

export interface CalendarDef {
	monthNames: string[]
	monthLengths: number[]
	seasonNames: string[]
	weekCount: number
}

/**
 * Everything date formatting and date entry need from a calendar. Falls back to the Gregorian
 * default, so a broken definition still renders a form and still labels a tick.
 */
export function parseCalendarConfig(yearDefinition: string | null | undefined): CalendarFormatConfig {
	if (!yearDefinition) return DEFAULT_CALENDAR_CONFIG
	try {
		const yd = JSON.parse(yearDefinition)
		const yearLength: number = yd.length ?? 365

		const months: CalendarFormatConfig['months'] = []
		if (yd.month_definition && yd.months) {
			let cumulative = 0
			for (let i = 0; i < (yd.months as number); i++) {
				const m = yd.month_definition[String(i)]
				months.push({
					name: m?.name ?? `Month ${i + 1}`,
					shortName: m?.short_name ?? (m?.name ? String(m.name).slice(0, 3) : `M${i + 1}`),
					startDay: cumulative,
				})
				cumulative += m?.length ?? 30
			}
		}

		const seasons: CalendarFormatConfig['seasons'] = []
		if (yd.season_definition && yd.seasons) {
			for (let i = 0; i < (yd.seasons as number); i++) {
				const s = yd.season_definition[String(i)]
				seasons.push({
					name: s?.name ?? `Season ${i + 1}`,
					start: s?.start ?? 0,
					end: s?.end ?? 0,
					significance: s?.significance,
				})
			}
		}

		const memorableDays: MemDayMarker[] = Array.isArray(yd.memorable_days)
			? (yd.memorable_days as MemDayMarker[])
			: []

		return {
			yearLength,
			weekLength: yd.week_definition?.length ?? 7,
			yearStartDow: yd.year_start_dow ?? 0,
			months,
			seasons,
			memorableDays,
		}
	} catch (e) {
		if (!reported.has(yearDefinition)) {
			reported.add(yearDefinition)
			void logError('calendarDef: the calendar definition could not be read; the default calendar is used', e)
		}
		return DEFAULT_CALENDAR_CONFIG
	}
}

/**
 * The names and lengths `LodDateInput` fills its dropdowns from. Month lengths are the gaps between
 * start days — the same numbers the definition listed, and no second chance to disagree with them.
 */
export function parseCalendarDef(yearDefinition: string): CalendarDef {
	const cfg = parseCalendarConfig(yearDefinition)
	// An empty definition means no dropdowns rather than the Gregorian ones: a calendar with no
	// months is a real answer here, where for formatting it never is.
	const months = yearDefinition ? cfg.months : []
	return {
		monthNames: months.map(m => m.name),
		monthLengths: months.map((m, i) => (months[i + 1]?.startDay ?? cfg.yearLength) - m.startDay),
		seasonNames: yearDefinition ? cfg.seasons.map(s => s.name) : [],
		weekCount: cfg.weekLength > 0 ? Math.ceil(cfg.yearLength / cfg.weekLength) : 52,
	}
}

export interface MonthEntry { name: string; shortName: string; length: number; season: number }
export interface SeasonEntry { name: string; shortName: string; start: number; end: number; significance: string }

/** A year definition as the calendar editor and the calendar views read it. A section the JSON lacks is null. */
export interface YearDefinitionRead {
	yearLength: number
	months: { haveShortName: boolean; list: MonthEntry[] } | null
	week: { length: number; daysHaveNames: boolean; days: string[]; daysHaveShortNames: boolean; daysShort: string[]; weekend: number[] } | null
	seasons: { haveShortName: boolean; list: SeasonEntry[] } | null
	memorableDays: MemorableDay[] | null
}

/**
 * The whole of a stored year definition, for the editor that writes it and the views that show all
 * of it. Throws on text that is not JSON: each of those says so, where `parseCalendarConfig` -- the
 * canvas's reading, with its own fallbacks for labelling -- quietly draws the default calendar.
 * The defaults are the editor's, so opening a calendar and saving it changes nothing.
 */
export function readYearDefinition(json: string): YearDefinitionRead {
	const yd = JSON.parse(json)
	const md = yd.month_definition
	const wd = yd.week_definition
	const sd = yd.season_definition
	const weekLength: number = wd?.length ?? 7
	return {
		yearLength: yd.length ?? 365,
		months: md ? {
			haveShortName: md.months_have_short_name ?? false,
			list: Array.from({ length: yd.months ?? 12 }, (_, i) => {
				const m = md[String(i)]
				return { name: m?.name ?? `Month ${i + 1}`, shortName: m?.short_name ?? '', length: m?.length ?? 30, season: m?.season ?? 0 }
			}),
		} : null,
		week: wd ? {
			length: weekLength,
			daysHaveNames: wd.days_have_names ?? false,
			days: wd.days ? [...wd.days] : Array.from({ length: weekLength }, (_, i) => `Day ${i + 1}`),
			daysHaveShortNames: wd.days_have_short_names ?? false,
			daysShort: wd.days_short ? [...wd.days_short] : Array.from({ length: weekLength }, (_, i) => `D${i + 1}`),
			weekend: wd.weekend ? [...wd.weekend] : [],
		} : null,
		seasons: sd && yd.seasons ? {
			haveShortName: sd.seasons_have_short_name ?? false,
			list: Array.from({ length: yd.seasons as number }, (_, i) => {
				const s = sd[String(i)]
				return { name: s?.name ?? `Season ${i + 1}`, shortName: s?.short_name ?? '', start: s?.start ?? 0, end: s?.end ?? 89, significance: s?.significance ?? '' }
			}),
		} : null,
		// The spread keeps whatever else a day carries, so the editor writes it back as it found it.
		memorableDays: Array.isArray(yd.memorable_days)
			? (yd.memorable_days as Record<string, unknown>[]).map(d => ({
				...d,
				id: String(d.id ?? ''),
				name: String(d.name ?? ''),
				color: String(d.color ?? '#aaa'),
				type: (d.type as MemorableDay['type']) ?? 'fixed',
				startMonth: Number(d.startMonth ?? 0),
				startDay: Number(d.startDay ?? 0),
				endMonth: Number(d.endMonth ?? 0),
				endDay: Number(d.endDay ?? 0),
				isRange: Boolean(d.isRange ?? false),
				weekDays: Array.isArray(d.weekDays) ? (d.weekDays as number[]) : [],
				// As stored, even absent: the views say a rule cannot be read, the editor gives it a default one.
				rule: d.rule as RelativeRule,
			}))
			: null,
	}
}

/** The colours the calendar views give seasons, in order, and round again past eight. */
const SEASON_PALETTE = ['#e8944a', '#5ba55b', '#5b8ec4', '#b36eb3', '#d4a843', '#5baaaa', '#c0636b', '#6baec0']
export const seasonColor = (i: number): string => SEASON_PALETTE[i % SEASON_PALETTE.length]!

/** Each season as a share of the year: its days, wrapping past the year's end, and at least one. */
export function seasonSegments(seasons: { name: string; start: number; end: number }[], yearLength: number) {
    return seasons.map((s, i) => {
        let len = s.end - s.start + 1
        if (len <= 0) len += yearLength
        return { name: s.name || `Season ${i + 1}`, length: Math.max(len, 1), color: seasonColor(i) }
    })
}
