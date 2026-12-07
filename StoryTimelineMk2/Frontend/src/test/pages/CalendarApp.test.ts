import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
    logError: vi.fn(),
    BackendAPI: {
        GetCalendarById: vi.fn().mockResolvedValue(null),
        SaveCalendar: vi.fn().mockResolvedValue({ status: 'ok' }),
        ExportCalendar: vi.fn().mockResolvedValue({ status: 'ok', path: 'x.json' }),
        GetAppConfig: vi.fn().mockResolvedValue({ themeInitialized: true }),
        WindowGetMaximized: vi.fn().mockResolvedValue({ isMaximized: false }),
        WindowGetTopMost: vi.fn().mockResolvedValue({ isTopmost: false }),
        WindowClose: vi.fn(),
        send: vi.fn(),
        request: vi.fn(),
        // useAppTheme subscribes on mount; without it every mount threw an unhandled error.
        onHostMessage: vi.fn(() => () => {}),
    },
}))

// CalendarApp uses window.location.search to detect new vs existing calendar.
// With no ?calendarId param it treats the form as a new calendar (no API call on mount).
Object.defineProperty(window, 'location', {
    value: { ...window.location, search: '' },
    writable: true,
    configurable: true,
})

import CalendarApp from '@/pages/CalendarApp.vue'
import MemorableDaysModal from '@/components/MemorableDaysModal.vue'
import WindowTitleBar from '@/components/WindowTitleBar.vue'
import { BackendAPI, logError } from '@/bridge/api'
import { defaultRelativeRule } from '@/utils/relativeRule'
import type { VueWrapper, DOMWrapper } from '@vue/test-utils'

function mountApp() {
    return mount(CalendarApp, {
        global: { plugins: [createPinia()] },
    })
}

describe('CalendarApp — new calendar', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        vi.clearAllMocks()
    })

    // ── Basic rendering ────────────────────────────────────────────────────────

    it('renders the calendar editor for a new calendar', async () => {
        const wrapper = mountApp()
        await flushPromises()
        expect(wrapper.find('.cal-root').exists()).toBe(true)
        wrapper.unmount()
    })

    it('renders the LOD Profile section', async () => {
        const wrapper = mountApp()
        await flushPromises()
        expect(wrapper.text()).toContain('LOD Profile')
        wrapper.unmount()
    })

    it('renders the Seasons section', async () => {
        const wrapper = mountApp()
        await flushPromises()
        expect(wrapper.text()).toContain('Seasons')
        wrapper.unmount()
    })

    it('renders the Memorable Days section', async () => {
        const wrapper = mountApp()
        await flushPromises()
        expect(wrapper.text()).toContain('Memorable Days')
        wrapper.unmount()
    })

    // ── Auto LOD ───────────────────────────────────────────────────────────────

    it('Auto LOD button exists in LOD section', async () => {
        const wrapper = mountApp()
        await flushPromises()
        // "Auto LOD" button text
        const buttons = wrapper.findAll('button')
        const autoLodBtn = buttons.find(b => b.text().includes('Auto LOD'))
        expect(autoLodBtn).toBeDefined()
        wrapper.unmount()
    })

    it('autoSetLod produces MILLENNIA, CENTURIES, DECADES, YEARS levels', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.autoSetLod()
        const keys = vm.lodLevels.map((l: any) => l.formatKey)
        expect(keys).toContain('MILLENNIA')
        expect(keys).toContain('CENTURIES')
        expect(keys).toContain('DECADES')
        expect(keys).toContain('YEARS')
        wrapper.unmount()
    })

    it('autoSetLod adds MONTHS level when months are defined', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        // Default new calendar has 12 months
        expect(vm.months.length).toBeGreaterThan(0)
        vm.autoSetLod()
        const keys = vm.lodLevels.map((l: any) => l.formatKey)
        expect(keys).toContain('MONTHS')
        wrapper.unmount()
    })

    it('autoSetLod sets MONTHS stepFraction = 1/numMonths', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.autoSetLod()
        const monthsLod = vm.lodLevels.find((l: any) => l.formatKey === 'MONTHS')
        expect(monthsLod).toBeDefined()
        expect(monthsLod.stepFraction).toBeCloseTo(1 / vm.months.length)
        wrapper.unmount()
    })

    it('autoSetLod resets lodManuallyEdited to false', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.lodManuallyEdited = true
        vm.autoSetLod()
        expect(vm.lodManuallyEdited).toBe(false)
        wrapper.unmount()
    })

    // ── LOD auto-sync (BL-48) ──────────────────────────────────────────────────

    it('auto-sync inserts an added level in step order, not at the end', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        // New calendar: MONTHS was auto-added after YEARS by the mount-time sync
        expect(vm.lodLevels.map((l: any) => l.formatKey)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'MONTHS'])
        vm.hasSeasons = true
        vm.seasons = [{ name: 'A', shortName: '', start: 0, end: 0, significance: '' }, { name: 'B', shortName: '', start: 0, end: 0, significance: '' }]
        await flushPromises()
        const keys = vm.lodLevels.map((l: any) => l.formatKey)
        expect(keys).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'SEASONS', 'MONTHS'])
        expect(vm.lodLevels.map((l: any) => l.index)).toEqual([0, 1, 2, 3, 4, 5])
        wrapper.unmount()
    })

    it('a level removed from a saved profile stays removed when the calendar is reopened', async () => {
        const { BackendAPI } = await import('@/bridge/api')
        ;(BackendAPI.GetCalendarById as any).mockResolvedValueOnce({
            Id: 'cal-7', Name: 'Curated', LodProfileId: 'lod-3',
            LodProfile: { Name: 'P', Profile: JSON.stringify([
                { index: 0, formatKey: 'YEARS', stepFraction: 1 },
                { index: 1, formatKey: 'WEEKS', stepFraction: 7 / 360 },
            ]) },
            YearDefinition: JSON.stringify({
                length: 360, months: 12,
                month_definition: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i), { name: `M${i + 1}`, length: 30 }])),
                week_definition: { length: 7 },
            }),
        })
        window.location.search = '?calendarId=cal-7'
        try {
            const wrapper = mountApp()
            await flushPromises()
            const vm = wrapper.vm as any
            expect(vm.months.length).toBe(12)
            expect(vm.lodLevels.map((l: any) => l.formatKey)).toEqual(['YEARS', 'WEEKS'])
            // Editing the year definition still syncs existing rows but does not resurrect MONTHS
            vm.weekLength = 6
            await flushPromises()
            expect(vm.lodLevels.map((l: any) => l.formatKey)).toEqual(['YEARS', 'WEEKS'])
            expect(vm.lodLevels[1].stepFraction).toBeCloseTo(6 / 360)
            wrapper.unmount()
        } finally {
            window.location.search = ''
        }
    })

    // ── LOD validation ─────────────────────────────────────────────────────────

    it('save() sets error when LOD has no levels', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.lodLevels = []
        await vm.save()
        expect(vm.saveError).toContain('LOD Profile must have at least one level')
        wrapper.unmount()
    })

    it('save() sets error when YEARS level is missing', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.lodLevels = [{ index: 0, formatKey: 'MONTHS', stepFraction: 1 / 12 }]
        await vm.save()
        expect(vm.saveError).toContain('YEARS')
        wrapper.unmount()
    })

    // ── Export ─────────────────────────────────────────────────────────────────

    it('Export sends the on-screen calendar in the SaveCalendar shape and surfaces backend errors', async () => {
        const { BackendAPI, logError } = await import('@/bridge/api')
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.calName = '  Elven  '

        await wrapper.find('.btn-export').trigger('click')
        await flushPromises()
        const payload = (BackendAPI.ExportCalendar as any).mock.calls[0][0].calendar
        expect(payload.Name).toBe('Elven')
        expect(payload.Id).toBe(vm.calId)
        expect(JSON.parse(payload.LodProfile.Profile).some((l: any) => l.formatKey === 'YEARS')).toBe(true)
        expect(typeof JSON.parse(payload.YearDefinition)).toBe('object')
        expect(vm.saveError).toBe('')

        // The bridge rejects on a backend error now (BL-18 FC-C1), so that is what a failure looks like.
        ;(BackendAPI.ExportCalendar as any).mockRejectedValueOnce(new Error('disk full'))
        await wrapper.find('.btn-export').trigger('click')
        await flushPromises()
        expect(vm.saveError).toBe('Export failed: disk full')
        expect(logError).toHaveBeenCalledWith('CalendarApp: export failed', expect.any(Error))

        vm.lodLevels = []
        await wrapper.find('.btn-export').trigger('click')
        expect(BackendAPI.ExportCalendar).toHaveBeenCalledTimes(2)
        expect(vm.saveError).toContain('at least one level')
        wrapper.unmount()
    })

    // ── Season DOY calculation ─────────────────────────────────────────────────

    it('applySeasonDOY distributes seasons evenly from the given start day', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any

        // Set up 4 seasons on a 200-day year
        vm.yearLength = 200
        vm.hasSeasons = true
        vm.seasons = [
            { name: 'Spring', shortName: '', start: 0, end: 0, significance: '' },
            { name: 'Summer', shortName: '', start: 0, end: 0, significance: '' },
            { name: 'Autumn', shortName: '', start: 0, end: 0, significance: '' },
            { name: 'Winter', shortName: '', start: 0, end: 0, significance: '' },
        ]
        // Start of first season: display day 1 = index 0
        vm.seasonStartInput = 1
        vm.applySeasonDOY()

        // Each season should be 50 days
        expect(vm.seasons[0].start).toBe(0)
        expect(vm.seasons[0].end).toBe(49)
        expect(vm.seasons[1].start).toBe(50)
        expect(vm.seasons[1].end).toBe(99)
        expect(vm.seasons[2].start).toBe(100)
        expect(vm.seasons[2].end).toBe(149)
        expect(vm.seasons[3].start).toBe(150)
        expect(vm.seasons[3].end).toBe(199)
        wrapper.unmount()
    })

    it('applySeasonDOY respects a non-zero start day and wraps last season', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any

        vm.yearLength = 200
        vm.hasSeasons = true
        vm.seasons = [
            { name: 'A', shortName: '', start: 0, end: 0, significance: '' },
            { name: 'B', shortName: '', start: 0, end: 0, significance: '' },
            { name: 'C', shortName: '', start: 0, end: 0, significance: '' },
            { name: 'D', shortName: '', start: 0, end: 0, significance: '' },
        ]
        vm.seasonStartInput = 21 // 1-indexed, so index 20
        vm.applySeasonDOY()

        expect(vm.seasons[0].start).toBe(20)
        expect(vm.seasons[1].start).toBe(70)
        expect(vm.seasons[2].start).toBe(120)
        expect(vm.seasons[3].start).toBe(170)
        // Season D ends just before Season A restarts: (170+50-1) % 200 = 219 % 200 = 19
        expect(vm.seasons[3].end).toBe(19)
        wrapper.unmount()
    })

    // ── Memorable Days ─────────────────────────────────────────────────────────

    it('addMemorableDay adds an entry to memorableDays', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        expect(vm.memorableDays.length).toBe(0)
        vm.addMemorableDay()
        expect(vm.memorableDays.length).toBe(1)
        wrapper.unmount()
    })

    it('addMemorableDay defaults type to fixed and weekDays to empty', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.addMemorableDay()
        expect(vm.memorableDays[0].type).toBe('fixed')
        expect(vm.memorableDays[0].weekDays).toEqual([])
        wrapper.unmount()
    })

    it('removeMemorableDay removes the correct entry', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.addMemorableDay()
        vm.addMemorableDay()
        const secondId = vm.memorableDays[1].id
        vm.removeMemorableDay(0)
        expect(vm.memorableDays.length).toBe(1)
        expect(vm.memorableDays[0].id).toBe(secondId)
        wrapper.unmount()
    })

    it('collapsed Memorable Days header shows the entry count', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.hasMemorableDays = true
        vm.addMemorableDay()
        vm.addMemorableDay()
        await flushPromises()
        expect(wrapper.find('.section-count').exists()).toBe(false)
        const memdays = wrapper.findAll('.section-title-group').find(g => g.text().includes('Memorable Days'))!
        await memdays.trigger('click')
        expect(wrapper.find('.section-count').text()).toBe('2')
        wrapper.unmount()
    })

    it('section lists days as chips; clicking one opens the modal on that day, and the modal adds/removes live', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.hasMemorableDays = true
        vm.addMemorableDay()
        vm.addMemorableDay()
        vm.memorableDays[0].name = 'Harvest'
        vm.memorableDays[1].name = 'Yule'
        await flushPromises()

        expect(wrapper.findAll('.mem-day-chip').map(c => c.text())).toEqual(['Harvest', 'Yule'])
        expect(wrapper.find('.md-list').exists()).toBe(false)

        await wrapper.findAll('.mem-day-chip')[1]!.trigger('click')
        expect(wrapper.find('.md-row.selected .md-row-name').text()).toBe('Yule')
        expect((wrapper.find('.md-name').element as HTMLInputElement).value).toBe('Yule')

        await wrapper.find('.md-name').setValue('Midwinter')            // live: no Update button
        expect(vm.memorableDays[1].name).toBe('Midwinter')

        await wrapper.find('.md-add').trigger('click')
        expect(vm.memorableDays.length).toBe(3)
        expect(wrapper.find('.md-row.selected .md-row-name').text()).toBe('New Day')

        await wrapper.find('.md-delete').trigger('click')
        expect(vm.memorableDays.length).toBe(2)

        await wrapper.find('.md-close').trigger('click')
        expect(wrapper.find('.md-list').exists()).toBe(false)
        expect(wrapper.findAll('.mem-day-chip').map(c => c.text())).toEqual(['Harvest', 'Midwinter'])
        wrapper.unmount()
    })

    it('memorable day is included in YearDefinition JSON when present', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.hasMemorableDays = true
        vm.addMemorableDay()
        vm.memorableDays[0].name = 'New Year'
        const yd = JSON.parse(vm.buildYearDefinition())
        expect(yd.memorable_days).toBeDefined()
        expect(yd.memorable_days[0].name).toBe('New Year')
        wrapper.unmount()
    })

    // ── Season track ───────────────────────────────────────────────────────────

    it('seasonSegments is empty when hasSeasons is false', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.hasSeasons = false
        expect(vm.seasonSegments.length).toBe(0)
        wrapper.unmount()
    })

    it('seasonSegments has one segment per season with correct length', async () => {
        const wrapper = mountApp()
        await flushPromises()
        const vm = wrapper.vm as any
        vm.hasSeasons = true
        vm.yearLength = 120
        vm.seasons = [
            { name: 'Spring', shortName: '', start: 0, end: 39, significance: '' },
            { name: 'Summer', shortName: '', start: 40, end: 79, significance: '' },
            { name: 'Autumn', shortName: '', start: 80, end: 119, significance: '' },
        ]
        const segs = vm.seasonSegments
        expect(segs.length).toBe(3)
        expect(segs[0].length).toBe(40) // 39 - 0 + 1
        expect(segs[1].length).toBe(40)
        expect(segs[2].length).toBe(40)
        wrapper.unmount()
    })
})

// ── Every section, by its controls ─────────────────────────────────────────────────────────────

describe('CalendarApp — every section, every failure', () => {
    const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
    const mounted: VueWrapper[] = []
    let close: ReturnType<typeof vi.spyOn>

    const YD = {
        length: 90, months: 3,
        month_definition: {
            months_have_short_name: true,
            0: { name: 'Thaw', short_name: 'Th', length: 30, season: 0 },
            1: { name: 'Bloom', short_name: 'Bl', length: 30, season: 0 },
            2: { name: 'Frost', short_name: 'Fr', length: 30, season: 1 },
        },
        week_definition: {
            length: 5, days_have_names: true, days: ['Ane', 'Bel', 'Cor', 'Dan', 'Eru'],
            days_have_short_names: true, days_short: ['A', 'B', 'C', 'D', 'E'], weekend: [4],
        },
        seasons: 2,
        season_definition: {
            seasons_have_short_name: true,
            0: { name: 'Warm', short_name: 'W', start: 0, end: 59, significance: 'hottest' },
            1: { name: 'Cold', start: 60, end: 89 },
        },
        memorable_days: [{ id: 'md1', name: 'Feast', color: '#ffffff', startMonth: 1, startDay: 3, endMonth: 1, endDay: 3, isRange: false }],
    }
    const LOD = [
        { index: 0, formatKey: 'CENTURIES', stepFraction: 100 },
        { index: 1, formatKey: 'YEARS', stepFraction: 1, tickDistance: 120 },
        { index: 2, formatKey: 'SEASONS', stepFraction: 1 / 2 },
        { index: 3, formatKey: 'MONTHS', stepFraction: 1 / 3 },
        { index: 4, formatKey: 'WEEKS', stepFraction: 5 / 90 },
        { index: 5, formatKey: 'DAYS', stepFraction: 1 / 90 },
    ]
    const stored = (over: object = {}) => ({
        Id: 'cal-12345678-abcd', Name: 'Elven', ShortName: 'El', AlternateName: 'Old Count',
        NameBefore0: 'BK', NameAfter0: 'AK', LodProfileId: 'lod-9',
        LodProfile: { Name: 'Elven LOD', Profile: JSON.stringify(LOD) },
        YearDefinition: JSON.stringify(YD),
        ...over,
    })

    async function open(cal?: object | Error | 'pending') {
        window.location.search = cal ? '?calendarId=' + ((cal as { Id?: string }).Id ?? 'cal-x') : ''
        if (cal === 'pending') api.GetCalendarById!.mockReturnValueOnce(new Promise(() => {}))
        else if (cal instanceof Error) api.GetCalendarById!.mockRejectedValueOnce(cal)
        else if (cal) api.GetCalendarById!.mockResolvedValueOnce(cal)
        const w = mount(CalendarApp, { global: { plugins: [createPinia()], stubs: { HelpModal: true, ShortcutsModal: true } } })
        mounted.push(w)
        await flushPromises()
        return w
    }
    const section = (w: VueWrapper, title: string) =>
        w.findAll('.section').find(s => s.find('.section-title').exists() && s.find('.section-title').text() === title)!
    const button = (scope: VueWrapper | DOMWrapper<Element>, text: string) => scope.findAll('button').find(b => b.text() === text)!
    const toggle = (scope: DOMWrapper<Element>, text: string) =>
        scope.findAll('.toggle-label').find(l => l.text().trim() === text)!.find('input')
    const keys = (w: VueWrapper) => section(w, 'LOD Profile').findAll('tbody tr').map(r => (r.find('input').element as HTMLInputElement).value)
    const steps = (w: VueWrapper) => (w.vm as any).lodLevels.map((l: any) => l.stepFraction)
    const monthLengths = (w: VueWrapper) => (w.vm as any).months.map((m: any) => m.length)
    const yearInput = (w: VueWrapper) => section(w, 'Months').find('.inline-row input[type="number"]')
    async function setYear(w: VueWrapper, v: string) {
        const el = yearInput(w)
        ;(el.element as HTMLInputElement).value = v
        await el.trigger('change')
        await flushPromises()
    }
    async function saved(w: VueWrapper) {
        await button(w, 'Save').trigger('click')
        await flushPromises()
        const p = api.SaveCalendar!.mock.calls.at(-1)![0]
        return { ...p, yd: JSON.parse(p.YearDefinition), lod: JSON.parse(p.LodProfile.Profile) }
    }

    beforeEach(() => {
        setActivePinia(createPinia())
        vi.clearAllMocks()
        api.SaveCalendar!.mockResolvedValue({ status: 'ok' })
        close = vi.spyOn(window, 'close').mockImplementation(() => {})
    })
    afterEach(() => {
        mounted.splice(0).forEach(w => w.unmount())
        window.location.search = ''
        close.mockRestore()
    })

    // ── Opening ──

    it('a new calendar: twelve months of thirty, the four broad levels plus months, nothing else on', async () => {
        const w = await open()
        expect(api.GetCalendarById).not.toHaveBeenCalled()
        expect(w.find('.id-label').text()).toBe('New Calendar')
        expect((w.find('.name-input').element as HTMLInputElement).value).toBe('New Calendar')
        expect(monthLengths(w)).toEqual(Array(12).fill(30))
        expect((yearInput(w).element as HTMLInputElement).value).toBe('360')
        expect(section(w, 'Months').find('.year-hint').text()).toContain('edit to scale months')
        expect(keys(w)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'MONTHS'])
        expect(section(w, 'Week Structure').find('.empty-note').text()).toBe('Enable to define a week structure.')
        expect(section(w, 'Seasons').find('.empty-note').text()).toBe('Enable to define seasons.')
        expect(section(w, 'Memorable Days').find('.empty-note').text()).toBe('Enable to define memorable days.')
        expect(w.findComponent(WindowTitleBar).props('title')).toBe('New Calendar')
        await w.find('.name-input').setValue('')
        expect(w.findComponent(WindowTitleBar).props('title')).toBe('Calendar Editor')
    })

    it('says Loading until the calendar is back', async () => {
        const w = await open('pending')
        expect(w.find('.loading-screen').text()).toBe('Loading…')
        expect(w.find('.cal-root').exists()).toBe(false)
    })

    it('a stored calendar fills every field', async () => {
        const w = await open(stored())
        expect(api.GetCalendarById).toHaveBeenCalledWith('cal-12345678-abcd')
        expect(w.find('.id-label').text()).toBe('cal-1234')
        const value = (sel: string) => (w.find(sel).element as HTMLInputElement).value
        expect([value('.name-input'), value('[placeholder="Greg."]'), value('[placeholder="Western Calendar"]'),
            value('[placeholder="BCE"]'), value('[placeholder="CE"]')]).toEqual(['Elven', 'El', 'Old Count', 'BK', 'AK'])
        expect((section(w, 'LOD Profile').find('.field input').element as HTMLInputElement).value).toBe('Elven LOD')
        expect(keys(w)).toEqual(['CENTURIES', 'YEARS', 'SEASONS', 'MONTHS', 'WEEKS', 'DAYS'])
        const months = section(w, 'Months').findAll('tbody tr').map(r => r.findAll('input').map(i => (i.element as HTMLInputElement).value))
        expect(months).toEqual([['Thaw', 'Th', '30', '0'], ['Bloom', 'Bl', '30', '0'], ['Frost', 'Fr', '30', '1']])
        const days = section(w, 'Week Structure').findAll('tbody tr').map(r => r.findAll('input').map(i =>
            (i.element as HTMLInputElement).type === 'checkbox' ? (i.element as HTMLInputElement).checked : (i.element as HTMLInputElement).value))
        expect(days).toEqual([['Ane', 'A', false], ['Bel', 'B', false], ['Cor', 'C', false], ['Dan', 'D', false], ['Eru', 'E', true]])
        const seasons = section(w, 'Seasons').findAll('tbody tr').map(r => r.findAll('input').map(i => (i.element as HTMLInputElement).value))
        expect(seasons).toEqual([['Warm', 'W', '0', '59', 'hottest'], ['Cold', '', '60', '89', '']])
        expect(w.findAll('.mem-day-chip').map(c => c.text())).toEqual(['Feast'])
    })

    it('saves a stored calendar back exactly as it came, old memorable days given the newer fields', async () => {
        const w = await open(stored())
        const p = await saved(w)
        expect(p.yd).toEqual({ ...YD, memorable_days: [{ ...YD.memorable_days[0], type: 'fixed', weekDays: [], rule: defaultRelativeRule() }] })
        expect(p.lod).toEqual(LOD)
        expect(p).toMatchObject({ Id: 'cal-12345678-abcd', Name: 'Elven', ShortName: 'El', AlternateName: 'Old Count',
            NameBefore0: 'BK', NameAfter0: 'AK', LodProfileId: 'lod-9', LodProfile: { Id: 'lod-9', Name: 'Elven LOD' } })
        expect(close).toHaveBeenCalled()
    })

    it('missing pieces of a stored calendar fall back to their defaults', async () => {
        const w = await open(stored({
            ShortName: null, AlternateName: null, NameBefore0: null, NameAfter0: null,
            LodProfile: { Profile: LOD },                              // an object, and no name
            YearDefinition: JSON.stringify({ month_definition: {}, week_definition: {}, seasons: 2, season_definition: {} }),
        }))
        const vm = w.vm as any
        expect([vm.shortName, vm.alternateName, vm.nameBefore0, vm.nameAfter0, vm.lodProfileName]).toEqual(['', '', '', '', 'LOD Profile'])
        expect(keys(w)).toEqual(['CENTURIES', 'YEARS', 'SEASONS', 'MONTHS', 'WEEKS', 'DAYS'])
        expect(vm.yearLength).toBe(365)
        expect(vm.months[11]).toEqual({ name: 'Month 12', shortName: '', length: 30, season: 0 })
        expect([vm.weekLength, vm.dayNames[6], vm.dayShortNames[6], vm.weekendDays]).toEqual([7, 'Day 7', 'D7', []])
        expect(vm.seasons[1]).toEqual({ name: 'Season 2', shortName: '', start: 0, end: 89, significance: '' })
        expect(vm.hasMemorableDays).toBe(false)
    })

    it('a stored calendar without a profile has no levels, and Save says so instead of writing it', async () => {
        const w = await open(stored({ LodProfile: null }))
        expect(keys(w)).toEqual([])
        await button(w, 'Save').trigger('click')
        expect(w.find('.save-error').text()).toBe('LOD Profile must have at least one level.')
        expect(api.SaveCalendar).not.toHaveBeenCalled()
    })

    it('a calendar that cannot be fetched is said, logged, and the window closes rather than show blanks', async () => {
        const err = new Error('row gone')
        const w = await open(err)
        expect(logError).toHaveBeenCalledWith('CalendarApp: loading the calendar failed', err)
        expect(w.find('.cal-root').exists()).toBe(false)
        expect(w.find('.confirm-msg').text()).toContain('could not be opened: row gone')
        await w.find('[data-primary]').trigger('click')
        expect(api.WindowClose).toHaveBeenCalled()
    })

    it('unreadable zoom levels or year definition: said, logged, and the form stays open on acknowledge', async () => {
        for (const [over, text, log] of [
            [{ LodProfile: { Name: 'P', Profile: '{bad' } }, 'zoom levels could not be read', 'CalendarApp: Failed to parse the LOD profile'],
            [{ YearDefinition: '{bad' }, 'year definition could not be read', 'CalendarApp: Failed to parse YearDefinition'],
        ] as const) {
            const w = await open(stored(over))
            expect(logError).toHaveBeenCalledWith(log, expect.any(SyntaxError))
            expect(w.find('.confirm-msg').text()).toContain(text)
            await w.find('[data-primary]').trigger('click')
            expect(w.find('.confirm-msg').exists()).toBe(false)
            expect(w.find('.cal-root').exists()).toBe(true)
        }
        expect(api.WindowClose).not.toHaveBeenCalled()
    })

    // ── Header ──

    it('Save sends every field of a new calendar, trimmed name, and closes on ok', async () => {
        const w = await open()
        await w.find('.name-input').setValue('  Dwarven  ')
        await w.find('[placeholder="Greg."]').setValue('Dw')
        await w.find('[placeholder="Western Calendar"]').setValue('Stone Count')
        await w.find('[placeholder="BCE"]').setValue('BF')
        await w.find('[placeholder="CE"]').setValue('AF')
        await section(w, 'LOD Profile').find('.field input').setValue('Deep')
        const p = await saved(w)
        expect(p).toMatchObject({ Name: 'Dwarven', ShortName: 'Dw', AlternateName: 'Stone Count', NameBefore0: 'BF', NameAfter0: 'AF',
            LodProfile: { Name: 'Deep' } })
        expect(p.Id).toMatch(/^[0-9a-f-]{36}$/)
        expect(p.LodProfile.Id).toBe(p.LodProfileId)
        expect(p.lod.map((l: any) => l.index)).toEqual([0, 1, 2, 3, 4])
        expect(p.yd).toEqual({
            length: 360, months: 12,
            month_definition: { months_have_short_name: true,
                ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i), { name: `Month ${i + 1}`, short_name: `M${i + 1}`, length: 30 }])) },
        })
        expect(close).toHaveBeenCalled()
    })

    it('a nameless calendar is refused before the backend is asked', async () => {
        const w = await open()
        await w.find('.name-input').setValue('   ')
        await button(w, 'Save').trigger('click')
        expect(w.find('.save-error').text()).toBe('Name is required')
        expect(api.SaveCalendar).not.toHaveBeenCalled()
    })

    it('says Saving and holds the button; a refusal, a bare refusal and a throw are said, the throw logged', async () => {
        const w = await open()
        let resolve!: (v: unknown) => void
        api.SaveCalendar!.mockReturnValueOnce(new Promise(r => { resolve = r }))
        await button(w, 'Save').trigger('click')
        const btn = w.find('.btn-primary')
        expect([btn.text(), btn.attributes('disabled')]).toEqual(['Saving…', ''])
        resolve({ status: 'error', message: 'Name taken' })
        await flushPromises()
        expect([w.find('.btn-primary').text(), w.find('.save-error').text()]).toEqual(['Save', 'Name taken'])

        api.SaveCalendar!.mockResolvedValueOnce(null)
        await button(w, 'Save').trigger('click')
        await flushPromises()
        expect(w.find('.save-error').text()).toBe('Save failed')

        const err = new Error('disk full')
        api.SaveCalendar!.mockRejectedValueOnce(err)
        await button(w, 'Save').trigger('click')
        await flushPromises()
        expect(w.find('.save-error').text()).toBe('Save failed: disk full')
        expect(logError).toHaveBeenCalledWith('CalendarApp: save failed', err)
        expect(close).not.toHaveBeenCalled()

        api.SaveCalendar!.mockReturnValueOnce(new Promise(() => {}))
        await button(w, 'Save').trigger('click')
        expect(w.find('.save-error').exists(), 'a retry clears the old message').toBe(false)
    })

    it('Cancel closes the window without saving', async () => {
        const w = await open()
        await button(w, 'Cancel').trigger('click')
        expect(api.WindowClose).toHaveBeenCalled()
        expect(api.SaveCalendar).not.toHaveBeenCalled()
    })

    it('F1 opens the handbook and F2 the shortcut list', async () => {
        const w = await open()
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true, cancelable: true }))
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }))
        await flushPromises()
        expect(w.find('help-modal-stub').exists()).toBe(true)
        expect(w.find('shortcuts-modal-stub').attributes('context')).toBe('calendar')
    })

    it('each i opens its own help, a second click closes it; a header click folds its section', async () => {
        const w = await open()
        const info = section(w, 'Calendar Info')
        await info.find('.info-btn').trigger('click')
        expect(info.find('.help-bubble').text()).toContain('Short Name appears in compact displays')
        await section(w, 'LOD Profile').find('.section-header-row .info-btn').trigger('click')
        expect(info.find('.help-bubble').exists()).toBe(false)
        expect(section(w, 'LOD Profile').find('.help-bubble').text()).toContain('Level of Detail')
        await section(w, 'LOD Profile').find('.sub-section .info-btn').trigger('click')
        expect(section(w, 'LOD Profile').find('.sub-section .help-bubble').text()).toContain('How far apart two ticks')
        await section(w, 'LOD Profile').find('.sub-section .info-btn').trigger('click')
        expect(w.find('.help-bubble').exists()).toBe(false)
        for (const [title, text] of [['Months', 'Define every month'], ['Week Structure', 'Define how weeks work'], ['Seasons', 'Define the seasons']]) {
            await section(w, title!).find('.info-btn').trigger('click')
            expect(section(w, title!).find('.help-bubble').text()).toContain(text)
        }

        const body = () => section(w, 'Months').find('.section-header-row + div')
        expect(body().attributes('style') ?? '').not.toContain('display: none')
        await section(w, 'Months').find('.section-title-group').trigger('click')
        expect(body().attributes('style')).toContain('display: none')
        expect(section(w, 'Months').find('.collapse-chevron').classes()).not.toContain('expanded')
        await section(w, 'Months').find('.section-title-group').trigger('click')
        expect(body().attributes('style') ?? '').not.toContain('display: none')
    })

    // ── Months and the year ──

    it('the year is the sum of the months; a cleared month counts as nothing until it is filled', async () => {
        const w = await open()
        const days = (i: number) => section(w, 'Months').findAll('tbody tr')[i]!.find('input[type="number"]')
        await days(0).setValue(40)
        expect((w.vm as any).yearLength).toBe(370)
        await days(0).setValue('')
        expect((w.vm as any).yearLength).toBe(330)
        expect((yearInput(w).element as HTMLInputElement).value).toBe('330')
    })

    it('add and remove months; Short names shows its column and is saved only when on', async () => {
        const w = await open()
        const months = section(w, 'Months')
        await button(months, '+ Add Month').trigger('click')
        expect((w.vm as any).months.at(-1)).toEqual({ name: 'Month 13', shortName: '', length: 30, season: 0 })
        expect((w.vm as any).yearLength).toBe(390)
        await months.findAll('tbody tr')[0]!.find('.btn-icon').trigger('click')
        expect((w.vm as any).months[0].name).toBe('Month 2')
        expect(months.findAll('thead th').map(t => t.text())).toEqual(['#', 'Name', 'Short', 'Days', ''])
        await toggle(months, 'Short names').setValue(false)
        expect(months.findAll('thead th').map(t => t.text())).toEqual(['#', 'Name', 'Days', ''])
        const p = await saved(w)
        expect(p.yd.month_definition.months_have_short_name).toBe(false)
        expect(p.yd.month_definition['0']).toEqual({ name: 'Month 2', length: 30 })
    })

    it('editing the year scales every month, the last taking what is left over', async () => {
        const w = await open()
        await setYear(w, '725')
        expect(monthLengths(w)).toEqual([...Array(11).fill(60), 65])
        expect((yearInput(w).element as HTMLInputElement).value).toBe('725')
    })

    it('a refused year (blank, 0, junk) changes nothing and the field shows the year that was kept', async () => {
        const w = await open()
        for (const v of ['', '0', '-4', 'abc']) {
            await setYear(w, v)
            expect(monthLengths(w)).toEqual(Array(12).fill(30))
            expect((yearInput(w).element as HTMLInputElement).value, v).toBe('360')
        }
    })

    it('a year shorter than one day a month stops at a day each, and the field says so', async () => {
        const w = await open()
        await setYear(w, '5')
        expect(monthLengths(w)).toEqual(Array(12).fill(1))
        expect((yearInput(w).element as HTMLInputElement).value).toBe('12')
    })

    it('scaling with a cleared month still scales the others by the real total', async () => {
        const w = await open()
        await section(w, 'Months').findAll('tbody tr')[0]!.find('input[type="number"]').setValue('')
        await setYear(w, '660')
        expect(monthLengths(w).slice(1, 11)).toEqual(Array(10).fill(60))
    })

    it('with no months the year is typed directly, and the hint goes', async () => {
        const w = await open()
        for (let i = 0; i < 12; i++) await section(w, 'Months').find('tbody tr .btn-icon').trigger('click')
        expect((w.vm as any).yearLength).toBe(0)
        expect(section(w, 'Months').find('.year-hint').exists()).toBe(false)
        await setYear(w, '400')
        expect((w.vm as any).yearLength).toBe(400)
    })

    // ── LOD ──

    it('the levels follow the calendar until edited by hand', async () => {
        const w = await open()
        await toggle(section(w, 'Week Structure'), 'Disabled').setValue(true)
        expect(keys(w)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'MONTHS', 'WEEKS'])
        expect(steps(w).at(-1)).toBeCloseTo(7 / 360)
        await section(w, 'Week Structure').find('.inline-row input[type="number"]').setValue(6)
        expect(steps(w).at(-1)).toBeCloseTo(6 / 360)
        await toggle(section(w, 'Week Structure'), 'Enabled').setValue(false)
        expect(keys(w)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'MONTHS'])

        await button(section(w, 'LOD Profile'), 'Auto LOD').trigger('click')
        expect(keys(w).at(-1)).toBe('DAYS')
        await section(w, 'Months').find('tbody tr .btn-icon').trigger('click')
        expect(steps(w).slice(-2)).toEqual([1 / 11, 1 / 330])

        await section(w, 'LOD Profile').find('tbody tr input').setValue('MILLENNIA')     // a hand edit
        await section(w, 'Months').find('tbody tr .btn-icon').trigger('click')
        expect(steps(w).slice(-2)).toEqual([1 / 11, 1 / 330])
    })

    it('turning seasons off takes their level away; on again brings it back', async () => {
        const w = await open()
        const seasons = section(w, 'Seasons')
        await toggle(seasons, 'Disabled').setValue(true)
        await button(seasons, '+ Add Season').trigger('click')
        await button(seasons, '+ Add Season').trigger('click')
        expect(keys(w)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'SEASONS', 'MONTHS'])
        await toggle(seasons, 'Enabled').setValue(false)
        expect(keys(w)).not.toContain('SEASONS')
        await toggle(seasons, 'Disabled').setValue(true)
        expect(keys(w)).toContain('SEASONS')
    })

    it('Auto LOD builds every level the calendar has, with the standard tick spread', async () => {
        const w = await open()
        await toggle(section(w, 'Seasons'), 'Disabled').setValue(true)
        await button(section(w, 'Seasons'), '+ Add Season').trigger('click')
        await button(section(w, 'Seasons'), '+ Add Season').trigger('click')
        await toggle(section(w, 'Week Structure'), 'Disabled').setValue(true)
        await section(w, 'LOD Profile').find('tbody tr input').setValue('X')
        await button(section(w, 'LOD Profile'), 'Auto LOD').trigger('click')
        expect((w.vm as any).lodLevels).toEqual([
            { index: 0, formatKey: 'MILLENNIA', stepFraction: 1000, tickDistance: 300 },
            { index: 1, formatKey: 'CENTURIES', stepFraction: 100, tickDistance: 200 },
            { index: 2, formatKey: 'DECADES', stepFraction: 10, tickDistance: 130 },
            { index: 3, formatKey: 'YEARS', stepFraction: 1 },
            { index: 4, formatKey: 'SEASONS', stepFraction: 1 / 2 },
            { index: 5, formatKey: 'MONTHS', stepFraction: 1 / 12 },
            { index: 6, formatKey: 'WEEKS', stepFraction: 7 / 360, tickDistance: 50 },
            { index: 7, formatKey: 'DAYS', stepFraction: 1 / 360, tickDistance: 50 },
        ])
        expect((w.vm as any).lodManuallyEdited).toBe(false)
    })

    it('YEARS has a lock instead of ×; any other level can go, and the rest renumber', async () => {
        const w = await open()
        const rows = () => section(w, 'LOD Profile').findAll('tbody tr')
        expect(rows()[3]!.find('.btn-icon').exists()).toBe(false)
        expect(rows()[3]!.find('.years-lock').exists()).toBe(true)
        await rows()[0]!.find('.btn-icon').trigger('click')
        expect(keys(w)).toEqual(['CENTURIES', 'DECADES', 'YEARS', 'MONTHS'])
        expect(rows().map(r => r.find('.num-cell').text())).toEqual(['0', '1', '2', '3'])
        expect((w.vm as any).lodManuallyEdited).toBe(true)
    })

    it('a level dragged onto another moves there; onto itself, nothing; Sort puts them back', async () => {
        const w = await open()
        const rows = () => section(w, 'LOD Profile').findAll('tbody tr')
        const dataTransfer = { effectAllowed: '' }
        await rows()[4]!.trigger('dragstart', { dataTransfer })
        expect(dataTransfer.effectAllowed).toBe('move')
        expect(rows()[4]!.classes()).toContain('lod-dragging')
        await rows()[0]!.trigger('dragover')
        expect(rows()[0]!.classes()).toContain('lod-drag-over')
        await rows()[0]!.trigger('drop')
        expect(keys(w)).toEqual(['MONTHS', 'MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS'])
        expect((w.vm as any).lodLevels.map((l: any) => l.index)).toEqual([0, 1, 2, 3, 4])
        expect(w.find('.lod-dragging, .lod-drag-over').exists()).toBe(false)

        await rows()[2]!.trigger('dragstart', { dataTransfer })
        await rows()[2]!.trigger('drop')
        expect(keys(w)[2]).toBe('CENTURIES')
        await rows()[1]!.trigger('dragstart', { dataTransfer })
        await rows()[3]!.trigger('dragover')
        await rows()[1]!.trigger('dragend')
        expect(w.find('.lod-dragging, .lod-drag-over').exists()).toBe(false)

        await button(section(w, 'LOD Profile'), 'Sort').trigger('click')
        expect(keys(w)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'MONTHS'])
        expect((w.vm as any).lodLevels.map((l: any) => l.index)).toEqual([0, 1, 2, 3, 4])
    })

    it('+ Add Level: blank and YEARS are refused, a key is added trimmed with its step; Cancel adds nothing', async () => {
        const w = await open()
        const lod = section(w, 'LOD Profile')
        await button(lod, '+ Add Level').trigger('click')
        const form = lod.find('.add-lod-row')
        expect((form.find('input[list="add-lod-keys"]').element as HTMLInputElement).value).toBe('')
        expect(form.findAll('datalist option').map(o => o.attributes('value'))).not.toContain('YEARS')
        expect(button(form, 'Add').attributes('disabled')).toBeDefined()
        await form.find('input[list="add-lod-keys"]').setValue('YEARS')
        expect(button(form, 'Add').attributes('disabled')).toBeDefined()
        expect(lod.find('.add-lod-warn').text()).toContain('cannot be duplicated')
        await button(form, 'Cancel').trigger('click')
        expect(lod.find('.add-lod-row').exists()).toBe(false)
        expect(keys(w)).toHaveLength(5)

        await button(lod, '+ Add Level').trigger('click')
        await lod.find('.add-lod-row input[list="add-lod-keys"]').setValue(' WEEKS ')
        await lod.find('.add-lod-row input[type="number"]').setValue(0.02)
        await button(lod.find('.add-lod-row'), 'Add').trigger('click')
        expect((w.vm as any).lodLevels.at(-1)).toEqual({ index: 5, formatKey: 'WEEKS', stepFraction: 0.02 })
        expect(lod.find('.add-lod-row').exists()).toBe(false)
        expect((w.vm as any).lodManuallyEdited).toBe(true)
    })

    it('½ shows the steps as fractions and reads N/D; nonsense, a zero divisor and negatives are ignored', async () => {
        const w = await open()
        const lod = section(w, 'LOD Profile')
        await lod.findAll('.step-input')[0]!.setValue(-0.5)
        await lod.findAll('.step-input')[1]!.setValue(Math.PI)
        await lod.findAll('.step-input')[2]!.setValue(0)
        await lod.find('.frac-btn').trigger('click')
        expect([lod.find('.frac-btn').text(), lod.find('.frac-btn').attributes('data-tip')]).toEqual(['1.0', 'Switch to decimal'])
        const fracs = () => lod.findAll('.frac-input').map(i => (i.element as HTMLInputElement).value)
        expect(fracs()).toEqual(['-1/2', '103993/33102', '0', '1', '1/12'])
        const month = () => lod.findAll('.frac-input')[4]!
        for (const [typed, step] of [['1/10', 0.1], ['3/0', 0.1], ['abc', 0.1], ['x/2', 0.1], ['-1', 0.1], [' 0.25 ', 0.25]] as const) {
            ;(month().element as HTMLInputElement).value = typed
            await month().trigger('change')
            expect((w.vm as any).lodLevels[4].stepFraction, typed).toBe(step)
            expect(fracs()[4], 'the field shows the step that was kept').toBe(step === 0.1 ? '1/10' : '1/4')
        }
        await lod.find('.frac-btn').trigger('click')
        expect([lod.find('.frac-btn').text(), lod.find('.frac-btn').attributes('data-tip')]).toEqual(['½', 'Switch to fraction (N/D)'])
    })

    it('tick distance: a number sets it, blank, 0 or negative inherit; Auto fills the spread whatever the case', async () => {
        const w = await open()
        const rows = () => section(w, 'LOD Profile').findAll('.tickdist-row')
        expect(rows().map(r => r.find('.tickdist-key').text())).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'MONTHS'])
        await section(w, 'LOD Profile').findAll('tbody tr input[type="text"]')[4]!.setValue('')
        expect(rows()[4]!.find('.tickdist-key').text()).toBe('Level 4')
        await section(w, 'LOD Profile').findAll('tbody tr input[type="text"]')[4]!.setValue('days')
        const input = (i: number) => rows()[i]!.find('.tickdist-input')
        await input(3).setValue('250')
        expect((w.vm as any).lodLevels[3].tickDistance).toBe(250)
        for (const v of ['', '0', '-5']) {
            await input(3).setValue('250')
            await input(3).setValue(v)
            expect('tickDistance' in (w.vm as any).lodLevels[3], v).toBe(false)
        }
        await input(3).setValue('250')
        await button(section(w, 'LOD Profile').find('.sub-section'), 'Auto').trigger('click')
        expect((w.vm as any).lodLevels.map((l: any) => l.tickDistance)).toEqual([300, 200, 130, undefined, 50])
        expect(rows().map(r => (r.find('.tickdist-input').element as HTMLInputElement).value)).toEqual(['300', '200', '130', '', '50'])
    })

    // ── Weeks ──

    it('weeks: on with seven numbered days, the weekend ticked on and off, and saved', async () => {
        const w = await open()
        const weeks = section(w, 'Week Structure')
        await toggle(weeks, 'Disabled').setValue(true)
        expect(toggle(weeks, 'Enabled').exists()).toBe(true)
        const boxes = () => weeks.findAll('.weekend-row input')
        expect(weeks.findAll('.weekend-row .toggle-label').map(l => l.text())).toEqual(['1', '2', '3', '4', '5', '6', '7'])
        await boxes()[5]!.setValue(true)
        await boxes()[6]!.setValue(true)
        await boxes()[5]!.setValue(false)
        expect((w.vm as any).weekendDays).toEqual([6])
        const p = await saved(w)
        expect(p.yd.week_definition).toEqual({ length: 7, days_have_names: false, days_have_short_names: false, weekend: [6] })
    })

    it('day names start as Day n, follow the week length, and survive a cleared length field', async () => {
        const w = await open()
        const weeks = section(w, 'Week Structure')
        await toggle(weeks, 'Disabled').setValue(true)
        await toggle(weeks, 'Day names').setValue(true)
        expect(toggle(weeks, 'Short names').exists()).toBe(true)
        const names = () => weeks.findAll('tbody tr').map(r => (r.findAll('input')[0]!.element as HTMLInputElement).value)
        expect(names()).toEqual(['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5', 'Day 6', 'Day 7'])
        await weeks.findAll('tbody tr')[2]!.find('input').setValue('Market')
        await weeks.findAll('tbody tr')[6]!.find('input[type="checkbox"]').setValue(true)
        await weeks.findAll('tbody tr')[1]!.find('input[type="checkbox"]').setValue(true)
        const length = weeks.find('.inline-row input[type="number"]')
        await length.setValue(9)
        expect(names().slice(7)).toEqual(['Day 8', 'Day 9'])
        await length.setValue('')
        expect((w.vm as any).dayNames).toHaveLength(9)
        await length.setValue(3)
        expect(names()).toEqual(['Day 1', 'Day 2', 'Market'])
        expect((w.vm as any).weekendDays).toEqual([1])

        await toggle(weeks, 'Short names').setValue(true)
        expect(weeks.findAll('thead th').map(t => t.text())).toEqual(['#', 'Name', 'Short', 'Weekend'])
        await weeks.findAll('tbody tr')[0]!.findAll('input')[1]!.setValue('Fi')
        const p = await saved(w)
        expect(p.yd.week_definition).toEqual({ length: 3, days_have_names: true, days: ['Day 1', 'Day 2', 'Market'],
            days_have_short_names: true, days_short: ['Fi', 'D2', 'D3'], weekend: [1] })
    })

    // ── Seasons ──

    it('seasons: added, drawn on the track in proportion, wrapping the year end, named or numbered', async () => {
        const w = await open()
        const seasons = section(w, 'Seasons')
        await toggle(seasons, 'Disabled').setValue(true)
        expect(button(seasons, 'Auto DOY').attributes('disabled')).toBeDefined()
        expect(seasons.find('.season-track').exists()).toBe(false)
        for (let i = 0; i < 3; i++) await button(seasons, '+ Add Season').trigger('click')
        expect((w.vm as any).seasons[2]).toEqual({ name: 'Season 3', shortName: '', start: 0, end: 89, significance: '' })
        const row = (i: number) => seasons.findAll('tbody tr')[i]!.findAll('input')
        await row(1)[0]!.setValue('')
        await row(2)[1]!.setValue(300)
        await row(2)[2]!.setValue(9)
        const segs = seasons.findAll('.season-seg')
        expect(segs.map(s => s.attributes('data-tip'))).toEqual(['Season 1 · 90 days', 'Season 2 · 90 days', 'Season 3 · 70 days'])
        expect(segs.map(s => s.attributes('style'))).toEqual(['#e8944a; flex-grow: 90', '#5ba55b; flex-grow: 90', '#5b8ec4; flex-grow: 70']
            .map(s => expect.stringContaining(`background: ${s}`)))
        await seasons.findAll('tbody tr')[0]!.find('.btn-icon').trigger('click')
        expect((w.vm as any).seasons.map((s: any) => s.name)).toEqual(['', 'Season 3'])

        expect(section(w, 'Months').findAll('thead th').map(t => t.text())).toContain('Season')
        await section(w, 'Months').findAll('tbody tr')[0]!.findAll('input[type="number"]')[1]!.setValue(1)
        await toggle(seasons, 'Short names').setValue(true)
        expect(seasons.findAll('thead th').map(t => t.text())).toContain('Short')
        await row(0)[1]!.setValue('Wet')
        await row(0)[4]!.setValue('rainiest')
        const p = await saved(w)
        expect(p.yd.seasons).toBe(2)
        expect(p.yd.season_definition).toEqual({ seasons_have_short_name: true,
            0: { name: '', short_name: 'Wet', start: 0, end: 89, significance: 'rainiest' }, 1: { name: 'Season 3', start: 300, end: 9 } })
        expect(p.yd.month_definition['0'].season).toBe(1)
    })

    it('seasons switched off are not saved, nor are their month links; switched on with none, neither', async () => {
        const w = await open()
        await toggle(section(w, 'Seasons'), 'Disabled').setValue(true)
        let p = await saved(w)
        expect('seasons' in p.yd || 'season_definition' in p.yd).toBe(false)
        expect(p.yd.month_definition['0'].season).toBe(0)
        await button(section(w, 'Seasons'), '+ Add Season').trigger('click')
        await toggle(section(w, 'Seasons'), 'Enabled').setValue(false)
        p = await saved(w)
        expect('seasons' in p.yd || 'season_definition' in p.yd).toBe(false)
        expect('season' in p.yd.month_definition['0']).toBe(false)
    })

    it('Auto DOY divides the year from the first day given, the odd days to the first seasons; Cancel and the backdrop leave it', async () => {
        const w = await open()
        const seasons = section(w, 'Seasons')
        await toggle(seasons, 'Disabled').setValue(true)
        for (let i = 0; i < 3; i++) await button(seasons, '+ Add Season').trigger('click')
        await seasons.findAll('tbody tr')[0]!.findAll('input')[1]!.setValue(10)
        await setYear(w, '362')

        await button(seasons, 'Auto DOY').trigger('click')
        expect(w.find('.doy-desc').text()).toContain('Divides the 362-day year evenly across 3 seasons.')
        expect(w.find('.doy-row label').text()).toBe('First day of Season 1')
        expect((w.find('.doy-row input').element as HTMLInputElement).value).toBe('11')
        await button(w.find('.doy-actions'), 'Cancel').trigger('click')
        expect(w.find('.doy-panel').exists()).toBe(false)

        await button(seasons, 'Auto DOY').trigger('click')
        await w.find('.doy-backdrop').trigger('mousedown')
        await w.find('.doy-backdrop').trigger('click')
        expect(w.find('.doy-panel').exists()).toBe(false)
        expect((w.vm as any).seasons[0].start).toBe(10)

        await button(seasons, 'Auto DOY').trigger('click')
        await w.find('.doy-row input').setValue(1)
        await button(w.find('.doy-actions'), 'Apply').trigger('click')
        expect((w.vm as any).seasons.map((s: any) => [s.start, s.end])).toEqual([[0, 120], [121, 241], [242, 361]])
        expect(w.find('.doy-panel').exists()).toBe(false)

        await button(seasons, 'Auto DOY').trigger('click')
        await w.find('.doy-row input').setValue(0)                // below day 1 counts as day 1
        await button(w.find('.doy-actions'), 'Apply').trigger('click')
        expect((w.vm as any).seasons[0].start).toBe(0)
    })

    it('Auto DOY is off while the year has no days', async () => {
        const w = await open()
        const seasons = section(w, 'Seasons')
        await toggle(seasons, 'Disabled').setValue(true)
        await button(seasons, '+ Add Season').trigger('click')
        for (let i = 0; i < 12; i++) await section(w, 'Months').find('tbody tr .btn-icon').trigger('click')
        expect(button(seasons, 'Auto DOY').attributes('disabled')).toBeDefined()
        await setYear(w, '100')
        expect(button(seasons, 'Auto DOY').attributes('disabled')).toBeUndefined()
    })

    // ── Memorable days ──

    it('memorable days: on and empty, Manage opens the modal, unnamed chips, and nothing saved when off or empty', async () => {
        const w = await open()
        const md = section(w, 'Memorable Days')
        await toggle(md, 'Disabled').setValue(true)
        expect(md.find('.empty-note').text()).toBe('No memorable days yet.')
        expect('memorable_days' in (await saved(w)).yd).toBe(false)
        await md.find('.mem-days-manage').trigger('click')
        const modal = w.findComponent(MemorableDaysModal)
        expect(modal.props('selectedId')).toBeNull()
        modal.vm.$emit('add')
        await flushPromises()
        ;(w.vm as any).memorableDays[0].name = ''
        await flushPromises()
        expect(md.find('.mem-day-chip').text()).toBe('Unnamed')
        modal.vm.$emit('remove', 'not-there')
        expect((w.vm as any).memorableDays).toHaveLength(1)
        await toggle(md, 'Enabled').setValue(false)
        expect('memorable_days' in (await saved(w)).yd).toBe(false)
    })

    it('the modal gets the calendar it picks days in, and the day labels it can use', async () => {
        const w = await open()
        await toggle(section(w, 'Memorable Days'), 'Disabled').setValue(true)
        await section(w, 'Memorable Days').find('.mem-days-manage').trigger('click')
        const labels = () => w.findComponent(MemorableDaysModal).props('dayLabels')
        expect(w.findComponent(MemorableDaysModal).props()).toMatchObject({ hasWeekDef: false, hasSeasons: false, weekLength: 7, weekendDays: [] })
        expect(w.findComponent(MemorableDaysModal).props('months')).toHaveLength(12)
        expect(labels()).toBeUndefined()
        const weeks = section(w, 'Week Structure')
        await toggle(weeks, 'Disabled').setValue(true)
        expect(labels(), 'weeks without names').toBeUndefined()
        await toggle(weeks, 'Day names').setValue(true)
        expect(labels()).toEqual(['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5', 'Day 6', 'Day 7'])
        await toggle(weeks, 'Short names').setValue(true)
        expect(labels()).toEqual(['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'])
        const length = weeks.find('.inline-row input[type="number"]')
        await length.setValue(0)
        expect(labels(), 'a week of no days').toBeUndefined()
        await length.setValue(7)
        ;(w.vm as any).dayShortNames = ['a']
        await flushPromises()
        expect(labels(), 'too few short names: the full names').toHaveLength(7)
        ;(w.vm as any).dayNames = ['a']
        await flushPromises()
        expect(labels()).toBeUndefined()
    })

    // ── Found by mutation: each of these let a broken line through ──

    it('a level dropped onto itself is no hand edit: the levels still follow the months', async () => {
        const w = await open()
        const rows = () => section(w, 'LOD Profile').findAll('tbody tr')
        await rows()[2]!.trigger('dragstart', { dataTransfer: {} })
        await rows()[2]!.trigger('drop')
        expect((w.vm as any).lodManuallyEdited).toBe(false)
        await button(section(w, 'Months'), '+ Add Month').trigger('click')
        expect(steps(w).at(-1)).toBe(1 / 13)
    })

    it('Auto LOD leaves out seasons and weeks that are switched off, though their rows are still filled', async () => {
        const w = await open(stored())
        await toggle(section(w, 'Seasons'), 'Enabled').setValue(false)
        await toggle(section(w, 'Week Structure'), 'Enabled').setValue(false)
        await button(section(w, 'LOD Profile'), 'Auto LOD').trigger('click')
        expect(keys(w)).toEqual(['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'MONTHS', 'DAYS'])
    })

    it('a seasons level removed from a saved profile comes back once seasons are switched off and on', async () => {
        const w = await open(stored({ LodProfile: { Name: 'P', Profile: JSON.stringify(LOD.filter(l => l.formatKey !== 'SEASONS')) } }))
        await button(section(w, 'Months'), '+ Add Month').trigger('click')
        expect(keys(w)).not.toContain('SEASONS')
        await toggle(section(w, 'Seasons'), 'Enabled').setValue(false)
        await toggle(section(w, 'Seasons'), 'Disabled').setValue(true)
        expect(keys(w)).toContain('SEASONS')
    })

    it('a stored calendar with no months gets a months level when its first month is added', async () => {
        const w = await open(stored({
            LodProfile: { Name: 'P', Profile: JSON.stringify([{ index: 0, formatKey: 'YEARS', stepFraction: 1 }]) },
            YearDefinition: JSON.stringify({ length: 100 }),
        }))
        await button(section(w, 'Months'), '+ Add Month').trigger('click')
        expect(keys(w)).toEqual(['YEARS', 'MONTHS'])
    })

    it('½ shows a step a hair off a whole number as that whole number, not N/1', async () => {
        const w = await open()
        const lod = section(w, 'LOD Profile')
        await lod.findAll('.step-input')[0]!.setValue(2.0000000001)
        await lod.find('.frac-btn').trigger('click')
        expect((lod.findAll('.frac-input')[0]!.element as HTMLInputElement).value).toBe('2')
    })

    it('season short names switched off are not saved, though the boxes still hold them', async () => {
        const w = await open(stored())
        await toggle(section(w, 'Seasons'), 'Short names').setValue(false)
        const p = await saved(w)
        expect(p.yd.season_definition).toEqual({ seasons_have_short_name: false,
            0: { name: 'Warm', start: 0, end: 59, significance: 'hottest' }, 1: { name: 'Cold', start: 60, end: 89 } })
    })

    it('a level removed from a stored profile is saved with the rest numbered from 0 again', async () => {
        const w = await open(stored())
        await section(w, 'LOD Profile').find('tbody tr .btn-icon').trigger('click')
        expect((await saved(w)).lod.map((l: any) => l.index)).toEqual([0, 1, 2, 3, 4])
    })
})
