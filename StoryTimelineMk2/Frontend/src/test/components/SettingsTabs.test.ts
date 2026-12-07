import { describe, it, expect, beforeEach, vi } from 'vitest'
import { defineComponent, h, type Component } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
    logError: vi.fn(),
    BackendAPI: {
        GetLayoutSettingsList: vi.fn().mockResolvedValue([{ Id: 'ls_default', Name: 'Default', IsBuiltin: true }]),
        GetSystemFonts: vi.fn().mockResolvedValue(['Arial']),
        GetMiscSetting: vi.fn().mockResolvedValue({ status: 'ok', value: null }),
        GetLayoutSettingsById: vi.fn(), ResetLayoutPreset: vi.fn(), CreateLayoutPreset: vi.fn(),
        SetMiscSetting: vi.fn().mockResolvedValue({ status: 'ok' }),
    },
}))
vi.mock('@/components/FontPicker.vue', () => ({
    default: { name: 'FontPicker', template: '<select class="font-picker-stub" />', props: ['modelValue', 'fonts'] },
}))

import { useTimelineStore } from '@/stores/timelineStore'
import { useSettingsDraft, type SettingsDraft } from '@/composables/useSettingsDraft'
import SettingToggle from '@/components/SettingToggle.vue'
import SettingColorRow from '@/components/SettingColorRow.vue'
import SettingsGeneralTab from '@/components/SettingsGeneralTab.vue'
import SettingsCanvasTab from '@/components/SettingsCanvasTab.vue'
import SettingsOverlaysTab from '@/components/SettingsOverlaysTab.vue'
import SettingsPanelsTab from '@/components/SettingsPanelsTab.vue'

/**
 * The settings dialog's rows and tabs on their own. The dialog's test (TimelineSettingsModal.test.ts)
 * drives every control through the whole dialog; these pin each piece's own contract.
 */

beforeEach(() => {
    setActivePinia(createPinia())
    useTimelineStore().currentProject = { Id: 1 } as never
})

function row(c: Component, props: Record<string, unknown>) {
    const w = mount(c, { props: { label: 'Thing', tip: 'What it does', ...props, 'onUpdate:modelValue': (v: unknown) => w.setProps({ modelValue: v }) } })
    return w
}

describe('SettingToggle', () => {
    it('a label with its hint, and a switch that flips the value', async () => {
        const w = row(SettingToggle, { modelValue: false })
        expect(w.find('.s-label').text()).toBe('Thing ?What it does')   // the hint's "?" with its tip
        expect(w.find('.toggle').classes()).not.toContain('is-on')
        await w.find('.toggle').trigger('click')
        expect(w.emitted('update:modelValue')![0]).toEqual([true])
        expect(w.find('.toggle').classes()).toContain('is-on')
    })
})

describe('SettingColorRow', () => {
    it('plain: one swatch, and the hex beside it', async () => {
        const w = row(SettingColorRow, { modelValue: '#112233' })
        expect(w.findAll('input')).toHaveLength(1)
        expect(w.find('.color-hex').text()).toBe('#112233')
        await w.find('input[type="color"]').setValue('#445566')
        expect(w.emitted('update:modelValue')![0]).toEqual(['#445566'])
    })

    it('alpha: the swatch and the slider split the hex and write eight digits back', async () => {
        const w = row(SettingColorRow, { modelValue: '#11223380', alpha: true })
        const color = w.find('input[type="color"]')
        const slider = w.find('input[type="range"]')
        expect((color.element as HTMLInputElement).value).toBe('#112233')
        expect((slider.element as HTMLInputElement).value).toBe('128')
        await color.setValue('#aabbcc')
        expect(w.emitted('update:modelValue')!.at(-1)).toEqual(['#aabbcc80'])
        await slider.setValue('16')
        expect(w.emitted('update:modelValue')!.at(-1)).toEqual(['#aabbcc10'])
    })

    it('alpha: a value swapped in from outside moves both controls, and the next nudge keeps it', async () => {
        const w = row(SettingColorRow, { modelValue: '#11223380', alpha: true })
        await w.setProps({ modelValue: '#ffeedd20' })
        expect((w.find('input[type="color"]').element as HTMLInputElement).value).toBe('#ffeedd')
        expect((w.find('input[type="range"]').element as HTMLInputElement).value).toBe('32')
        await w.find('input[type="range"]').setValue('33')
        expect(w.emitted('update:modelValue')!.at(-1)).toEqual(['#ffeedd21'])
    })

    it('alpha: a hex it cannot read shows the blue at 30%, and a six-digit one full opacity', async () => {
        const w = row(SettingColorRow, { modelValue: 'nope', alpha: true })
        expect((w.find('input[type="color"]').element as HTMLInputElement).value).toBe('#3b6ec4')
        expect((w.find('input[type="range"]').element as HTMLInputElement).value).toBe('77')
        await w.setProps({ modelValue: '#000000' })
        expect((w.find('input[type="range"]').element as HTMLInputElement).value).toBe('255')
        expect(w.emitted('update:modelValue')).toBeUndefined()   // reading never writes
    })
})

async function tab(c: Component) {
    let draft!: SettingsDraft
    const w = mount(defineComponent({
        setup() { draft = useSettingsDraft({}); return () => h(c, { draft }) },
    }))
    await flushPromises()
    const titles = () => w.findAll('.section-title').map(t => t.text())
    return { w, draft, titles }
}

describe('the settings tabs', () => {
    it('each renders its own sections in one root', async () => {
        const want: [Component, string[]][] = [
            [SettingsGeneralTab, ['Navigation', 'New Items', 'Filtering', 'Animation', 'Window']],
            [SettingsCanvasTab, ['Layout Preset', 'Canvas', 'Axis & Ticks', 'Tick Labels', 'Event Boxes', 'Periods & Ages', 'Pictures & Portraits']],
            [SettingsOverlaysTab, ['Now Line', 'Hover Line', 'Data Range', 'Calendar Bands', 'Time Breaks', 'Measurement']],
            [SettingsPanelsTab, ['Notes Panel', 'Gallery Panel', 'Calendar Panel', 'Data Panel']],
        ]
        for (const [c, sections] of want) {
            const { w, titles } = await tab(c)
            expect(titles()).toEqual(sections)
            expect(w.element.tagName).toBe('DIV')
        }
    })

    it('General: the swatches and the level picker are asked for, the filter mode goes straight to the store', async () => {
        const { w } = await tab(SettingsGeneralTab)
        const t = w.findComponent(SettingsGeneralTab)
        await w.find('.swatch-preview').trigger('click')
        await w.find('.lod-summary').trigger('click')
        expect(Object.keys(t.emitted())).toEqual(expect.arrayContaining(['edit-swatches', 'pick-lod']))
        const store = useTimelineStore()
        const spy = vi.spyOn(store, 'setFilterDisplayMode')
        const radios = w.findAll('.radio-group')[1]!.findAll('input')
        await radios[1]!.trigger('change')
        expect(spy).toHaveBeenCalledWith('dimmed')
    })

    it('General: the scale factor appears only with custom scaling on', async () => {
        const { w, draft } = await tab(SettingsGeneralTab)
        expect(w.text()).not.toContain('Scale Factor')
        draft.local.UseCustomScaling = true
        await flushPromises()
        expect(w.text()).toContain('Scale Factor')
    })

    it('Canvas: the + opens the name field and Esc shuts it; Reset shows for a built-in only', async () => {
        const { w, draft } = await tab(SettingsCanvasTab)
        expect(w.find('.icon-btn--reset').exists()).toBe(true)
        await w.find('[aria-label="New preset"]').trigger('click')
        expect(draft.showNewPreset.value).toBe(true)
        await w.find('input[placeholder="My preset…"]').trigger('keydown', { key: 'Escape' })
        expect(w.find('input[placeholder="My preset…"]').exists()).toBe(false)
        draft.layoutPresets.value = [{ Id: 'ls_default', Name: 'Default' }]
        await flushPromises()
        expect(w.find('.icon-btn--reset').exists()).toBe(false)
    })

    it('Overlays: a hover style the select never offered stays as its own option', async () => {
        const { w, draft } = await tab(SettingsOverlaysTab)
        const hover = () => w.findAll('select')[1]!.findAll('option').map(o => o.attributes('value'))
        expect(hover()).toEqual(['solid', 'dashed', 'dotted'])
        draft.localLayout.TimelineHoverLineStyle = 'longdash'
        await flushPromises()
        expect(hover()).toEqual(['solid', 'dashed', 'dotted', 'longdash'])
    })

    it('Panels: the colour rows edit the draft; two of them carry an opacity slider', async () => {
        const { w, draft } = await tab(SettingsPanelsTab)
        expect(w.findAll('.s-slider')).toHaveLength(3)
        await w.find('input[type="color"]').setValue('#010203')
        expect(draft.localLayout.NotesPanelBackgroundColor).toBe('#010203')
    })
})
