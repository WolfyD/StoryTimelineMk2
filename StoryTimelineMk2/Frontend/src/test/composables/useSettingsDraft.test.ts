import { describe, it, expect, beforeEach, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { LayoutSettings, TimelineSettings } from '@/types/models'

vi.mock('@/bridge/api', () => ({
    logError: vi.fn(),
    BackendAPI: {
        GetLayoutSettingsList: vi.fn(), GetSystemFonts: vi.fn(), GetLayoutSettingsById: vi.fn(),
        SaveSettings: vi.fn(), SaveLayoutSettings: vi.fn(), GetMiscSetting: vi.fn(), SetMiscSetting: vi.fn(),
        CreateLayoutPreset: vi.fn(), ResetLayoutPreset: vi.fn(),
    },
}))

import { BackendAPI } from '@/bridge/api'
import { useTimelineStore } from '@/stores/timelineStore'
import { useSettingsDraft, type SettingsDraft } from '@/composables/useSettingsDraft'
import { useSettingsSearch } from '@/composables/useSettingsSearch'

/**
 * The settings dialog's draft and search on their own. The dialog's test (TimelineSettingsModal.test.ts)
 * drives both through every control; these pin what the shell relies on: when the draft counts as
 * changed, what Save hands back, and how the search marks the rendered rows.
 */

type Fn = ReturnType<typeof vi.fn>
const api = BackendAPI as unknown as Record<string, Fn>

beforeEach(() => {
    setActivePinia(createPinia())
    useTimelineStore().currentProject = { Id: 7 } as never
    vi.clearAllMocks()
    api.GetLayoutSettingsList!.mockResolvedValue([{ Id: 'ls_a', Name: 'A', IsBuiltin: true }, { Id: 'ls_b', Name: 'B' }])
    api.GetSystemFonts!.mockResolvedValue(['Arial'])
    api.GetMiscSetting!.mockResolvedValue({ status: 'ok', value: null })
    api.SetMiscSetting!.mockResolvedValue({ status: 'ok' })
    api.SaveSettings!.mockResolvedValue({ status: 'ok' })
    api.SaveLayoutSettings!.mockResolvedValue({ status: 'ok' })
})

async function host(props: { settings?: Partial<TimelineSettings>; layoutSettings?: Partial<LayoutSettings> } = {}) {
    let draft!: SettingsDraft
    mount(defineComponent({ setup() { draft = useSettingsDraft(props as never); return () => h('div') } }))
    await flushPromises()
    return draft
}

describe('useSettingsDraft', () => {
    it('reads the props, loads the lists, and is clean once they land', async () => {
        const d = await host({ settings: { PanDeadzone: 12 }, layoutSettings: { Id: 'ls_a', Name: 'A', TimelineAxisColor: '#abc' } })
        expect(d.local.PanDeadzone).toBe(12)
        expect(d.local.selectedLayoutId).toBe('ls_a')
        expect(d.localLayout.TimelineAxisColor).toBe('#aabbcc')
        expect(d.presetName).toBe('A')
        expect(d.layoutPresets.value).toHaveLength(2)
        expect(d.systemFonts.value).toEqual(['Arial'])
        expect(d.isBuiltinPreset.value).toBe(true)
        expect(d.isDirty()).toBe(false)
    })

    it('with no preset passed it says Loading… until the list arrives', async () => {
        expect((await host()).presetName).toBe('Loading…')
    })

    it('any field of the draft, or of the three preferences, makes it dirty', async () => {
        for (const edit of [
            (d: SettingsDraft) => { d.local.HeaderMode = 2 },
            (d: SettingsDraft) => { d.localLayout.TimelineTickWidth = 9 },
            (d: SettingsDraft) => { d.swatches.value = ['#000000'] },
            (d: SettingsDraft) => { d.defaultLodMask.value = 1 },
            (d: SettingsDraft) => { d.defaultMentionedOnly.value = true },
        ]) {
            const d = await host()
            edit(d)
            expect(d.isDirty()).toBe(true)
        }
    })

    it('a save that every store takes is true, and hands the timeline its settings but not the preset id', async () => {
        const store = useTimelineStore()
        store.settings = { PanDeadzone: 1 } as TimelineSettings
        const d = await host({ layoutSettings: { Id: 'ls_a' } })
        d.local.PanDeadzone = 44
        expect(await d.save()).toBe(true)
        expect(store.settings).toMatchObject({ PanDeadzone: 44, HeaderMode: 0 })
        expect(store.settings).not.toHaveProperty('selectedLayoutId')
        expect(api.SaveSettings!.mock.calls[0]![0]).toMatchObject({ timelineId: 7, layoutPresetId: 'ls_a', panDeadzone: 44 })
        expect(d.isSaving.value).toBe(false)
    })

    it('a refused or failed save is false and says so', async () => {
        const d = await host()
        api.SaveSettings!.mockResolvedValueOnce({ status: 'error' })
        expect(await d.save()).toBe(false)
        expect(d.saveError.value).toBe('Save failed. Please try again.')
        api.SaveLayoutSettings!.mockRejectedValueOnce(new Error('disk full'))
        expect(await d.save()).toBe(false)
        expect(d.saveError.value).toBe('Save failed: disk full')
    })

    it('Reset adopts the factory preset, short hex widened', async () => {
        api.ResetLayoutPreset!.mockResolvedValueOnce({ layoutSettings: { Id: 'ls_a', TimelineAxisColor: '#123' } })
        const d = await host({ layoutSettings: { Id: 'ls_a' } })
        await d.resetPreset()
        expect(api.ResetLayoutPreset).toHaveBeenCalledWith('ls_a')
        expect(d.localLayout.TimelineAxisColor).toBe('#112233')
        expect(d.isResetting.value).toBe(false)
    })

    it('Reset does nothing on a preset of the user\'s own', async () => {
        const d = await host({ layoutSettings: { Id: 'ls_b' } })
        await d.resetPreset()
        expect(api.ResetLayoutPreset).not.toHaveBeenCalled()
    })

    it('picking a preset adopts it; a failed fetch puts the pick back', async () => {
        api.GetLayoutSettingsById!.mockResolvedValueOnce({ Id: 'ls_b', TimelineTickWidth: 4 })
        const d = await host({ layoutSettings: { Id: 'ls_a' } })
        d.local.selectedLayoutId = 'ls_b'
        await flushPromises()
        expect(d.localLayout.TimelineTickWidth).toBe(4)

        api.GetLayoutSettingsById!.mockRejectedValueOnce(new Error('gone'))
        d.local.selectedLayoutId = 'ls_a'
        await flushPromises()
        expect(d.local.selectedLayoutId).toBe('ls_b')
        expect(d.saveError.value).toBe('Could not load that preset: gone')
        expect(api.GetLayoutSettingsById).toHaveBeenCalledTimes(2)
    })
})

describe('useSettingsSearch', () => {
    function setup() {
        const body = document.createElement('div')
        body.innerHTML = `
            <div class="section-title">Canvas</div><span class="s-label">Tick Color</span>
            <div class="section-title">Notes Panel</div><span class="s-label">Panel colour <i>hint</i></span>`
        const scrolled: Element[] = []
        body.querySelectorAll('*').forEach(el => { (el as HTMLElement).scrollIntoView = function () { scrolled.push(this) } })
        let s!: ReturnType<typeof useSettingsSearch>
        mount(defineComponent({ setup() { s = useSettingsSearch(ref(body)); return () => h('div') } }))
        const marked = () => [...body.querySelectorAll('.search-hl')].map(e => e.textContent)
        return { s, marked, scrolled }
    }

    it('marks titles and labels holding the query, hint text included, and scrolls to the first title', async () => {
        const { s, marked, scrolled } = setup()
        expect(s.showAll.value).toBe(false)
        s.searchQuery.value = ' PANEL '
        await nextTick()
        expect(s.showAll.value).toBe(true)
        expect(marked()).toEqual(['Notes Panel', 'Panel colour hint'])
        expect(scrolled.map(e => e.textContent)).toEqual(['Notes Panel'])
        s.searchQuery.value = 'hint'
        await nextTick()
        expect(marked()).toEqual(['Panel colour hint'])
    })

    it('a blank query clears the marks; no match scrolls nowhere', async () => {
        const { s, marked, scrolled } = setup()
        s.searchQuery.value = 'tick'
        await nextTick()
        s.searchQuery.value = '  '
        await nextTick()
        expect(marked()).toEqual([])
        expect(s.showAll.value).toBe(false)
        s.searchQuery.value = 'zzz'
        await nextTick()
        expect(scrolled).toHaveLength(1)
    })

    it('with no body yet it does nothing', async () => {
        let s!: ReturnType<typeof useSettingsSearch>
        mount(defineComponent({ setup() { s = useSettingsSearch(ref(null)); return () => h('div') } }))
        s.searchQuery.value = 'x'
        await nextTick()
        expect(s.showAll.value).toBe(true)
    })
})
