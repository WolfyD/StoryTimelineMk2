import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useTimelineStore } from '@/stores/timelineStore'
import type { LayoutSettings, TimelineSettings } from '@/types/models'

// Mock BackendAPI before importing the component
vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    GetLayoutSettingsList: vi.fn().mockResolvedValue([{ Id: 'ls_default', Name: 'Default', IsBuiltin: true }]),
    GetSystemFonts: vi.fn().mockResolvedValue(['Arial', 'Times New Roman']),
    SaveSettings: vi.fn().mockResolvedValue({ status: 'ok' }),
    SaveLayoutSettings: vi.fn().mockResolvedValue({ status: 'ok', layoutSettings: null }),
    GetMiscSetting: vi.fn().mockResolvedValue({ status: 'ok', value: null }),
    SetMiscSetting: vi.fn().mockResolvedValue({ status: 'ok' }),
    SaveHiddenRange: vi.fn(),
    DeleteHiddenRange: vi.fn(),
    GetLayoutSettingsById: vi.fn(),
    CreateLayoutPreset: vi.fn(),
    ResetLayoutPreset: vi.fn(),
    request: vi.fn(),
    send: vi.fn(),
  },
}))

// Stub FontPicker to avoid system-font dependencies
vi.mock('@/components/FontPicker.vue', () => ({
  default: {
    name: 'FontPicker',
    template: '<select class="font-picker-stub"><option>Arial</option></select>',
    props: ['modelValue', 'fonts'],
    emits: ['update:modelValue'],
  },
}))

import TimelineSettingsModal from '@/components/TimelineSettingsModal.vue'
import { BackendAPI, logError } from '@/bridge/api'

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeSettings(overrides: Partial<TimelineSettings> = {}): TimelineSettings {
  return Object.assign({
    PixelsPerSubtick: 20,
    IsFullscreen: false,
    ShowGuides: true,
    WindowSizeX: 1280,
    WindowSizeY: 720,
    WindowPositionX: 0,
    WindowPositionY: 0,
    UseCustomScaling: false,
    CustomScale: 1.0,
    DisplayRadius: 10,
    CanvasSettings: {
      showYearMarkers: true,
      fontFamily: 'Arial',
      fontSize: 14,
      fontStyle: 'normal',
      textColor: '#000',
      textOffsetX: 0,
      textOffsetY: 0,
      letterSpacing: 0,
      defaultSplitterDistance: 300,
    },
    ...overrides,
    TimelineMinimised: false,
    HeaderMode: 0,
    PanSpeedMultiplier: 1,
    PanDeadzone: 0,
    KeyboardPanSpeed: 1,
    DefaultItemColor: '#888888',
  }, overrides)
}

function makeLayoutSettings(overrides: Partial<LayoutSettings> = {}): LayoutSettings {
  return Object.assign({
    Id: 'ls_default',
    Name: 'Default',
    TimelineEventBoxWidth: 130,
    TimelineEventBoxHeight: 30,
    TimelineEventBoxStemOffset: 10,
    TimelineEventBorderColor: '#000',
    TimelineEventBorderWidth: 1,
    TimelineEventBorderRadius: 3,
    TimelineEventPadding: '10',
    TimelineEventYMargin: 5,
    TimelineEventTextColor: '#000',
    TimelineEventBackgroundColor: '#fff',
    TimelineEventFontFamily: 'Arial',
    TimelineEventFontSize: 16,
    TimelineEventTextUseEllipsis: true,
    TimelineEventBoxShowColor: true,
    TimelineEventBoxShowColorOnBottom: false,
    TimelineEventHasHoverHighlight: true,
    TimelineEventHoverColor: '#33f',
    TimelineAgeHeight: 30,
    TimelineAgeCornerRounding: 0,
    TimelinePeriodHeight: 15,
    TimelinePeriodCornerRounding: 10,
    TimelinePeriodYMargin: 5,
    TimelinePeriodYOffset: 30,
    TimelineBoxTypesShowAsBox: true,
    TimelineBoxTypesBoxWidth: 100,
    TimelineBoxTypesShowImage: true,
    TimelinePictureCaptionFontSize: 12,
    TimelineCharacterCaptionFontSize: 12,
    TimelineCanvasBackgroundColor: '#f1e7d5',
    TimelineShowNowLine: true,
    TimelineShowNowLineText: true,
    TimelineNowLineColor: '#f00',
    TimelineNowLineStyle: 'dashed',
    TimelineNowLineWidth: 2,
    TimelineTickDistance: 100,
    TimelineTickWidth: 1,
    TimelineNonYearTicksSmaller: true,
    TimelineTickMarkerFontFamily: 'Arial',
    TimelineTickMarkerFontStyle: 'normal',
    TimelineTickMarkerTextColor: '#2a1a0e',
    TimelineTickMarkerFontSize: 14,
    TimelineTickMarkerTextAlwaysOnTop: false,
    TimelineTickMarkerTextAngled: false,
    TimelineShowHoverLine: true,
    TimelineHoverLineColor: '#f00',
    TimelineHoverLineStyle: 'solid',
    TimelineHoverLineWidth: 1,
    TimelineEdgeMarginWidth: 10,
    TimelineDataRangeWidth: 100,
    TimelineIsDataRangeVisible: true,
    TimelineDataRangeColor: '#ff72',
    TimelineAnimateOnJumpToYear: true,
    TimelineJumpToYearAnimationLength: 600,
    TimelineAnimateLodChange: true,
    TimelineLodChangeAnimationLength: 200,
    TimelineTickColor: '#c8b9a4',
    TimelineAxisColor: '#b5a692',
    NotesPanelBackgroundColor: '#f9f7fe',
    NotesPanelCardBackgroundColor: '#e8e4f5',
    NotesPanelTextColor: '#1e1640',
    NotesPanelHeadingColor: '#5b4d8a',
    NotesPanelAccentColor: '#6366f1',
    NotesPanelFontSize: 13,
    DataPanelBackgroundColor: '#f5f0e8',
    DataPanelCardBackgroundColor: '#ffffffaa',
    DataPanelH1Color: '#2c1f0f',
    DataPanelH2Color: '#3a2b1a',
    DataPanelH3Color: '#2c1f0f',
    DataPanelH4Color: '#5c4a38',
    DataPanelFontFamily: 'Georgia, serif',
    DataPanelFontSize: 14,
    GalleryPanelBackgroundColor: '#f5f0e8',
    GalleryPanelBorderColor: '#d5cec4',
    GalleryPanelTextColor: '#5c4a38',
    CalendarPanelBackgroundColor: '#f5f0e8',
    CalendarPanelBorderColor: '#d5cec4',
    CalendarPanelTextColor: '#5c4a38',
    CalendarPanelWeekHighlightColor: '#6366f118',
    CalendarPanelDayHighlightColor: '#6366f135',
    TimelineCalendarOverlayEnabled: false,
    TimelineCalendarOverlaySeasonColor: '#ffffff10',
    TimelineCalendarOverlayMonthColor: '#ffffff0c',
    TimelineCalendarOverlayWeekColor: '#ffffff08',
    TimelineCalendarOverlayDayColor: '#ffffff06',
    ...overrides,
    TimelineBreakFillColor: '#ffffff',
    TimelineBreakBorderColor: '#000000',
    MeasureLineColor: '#000000',
  }, overrides)
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('TimelineSettingsModal', () => {
  let pinia: ReturnType<typeof createPinia>
  let store: ReturnType<typeof useTimelineStore>

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    store = useTimelineStore()
    // Give the store a currentProject so BackendAPI calls can receive a valid Id
    store.currentProject = { Id: 1, Title: 'Test Timeline', Author: '', Description: '', StartYear: 0, Color: null, CalendarId: 'c1' } as any
    vi.clearAllMocks()
  })

  function mountModal(props: { settings?: TimelineSettings; layoutSettings?: LayoutSettings } = {}) {
    return mount(TimelineSettingsModal, {
      props: {
        settings: props.settings ?? makeSettings(),
        layoutSettings: props.layoutSettings ?? makeLayoutSettings(),
      },
      global: { plugins: [pinia] },
    })
  }

  // ── Rendering ─────────────────────────────────────────────────────────────

  it('renders the modal panel', () => {
    const wrapper = mountModal()
    expect(wrapper.find('.bm-panel').exists()).toBe(true)
    wrapper.unmount()
  })

  // PixelsPerSubtick lost its row in BL-83: the canvas derives the spacing from the LOD ladder, so
  // the control did nothing. The stored value still has to survive a trip through the modal, or
  // opening settings would quietly rewrite it.
  it('round-trips PixelsPerSubtick even though it has no control', async () => {
    ;(BackendAPI.SaveSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok' })
    ;(BackendAPI.SaveLayoutSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok' })

    const wrapper = mountModal({ settings: makeSettings({ PixelsPerSubtick: 42 }) })
    await flushPromises()

    await wrapper.find('.btn-save').trigger('click')
    await flushPromises()

    expect((BackendAPI.SaveSettings as ReturnType<typeof vi.fn>).mock.calls[0][0].pixelsPerSubtick).toBe(42)
    wrapper.unmount()
  })

  // Which presets are built in is the backend's call (it marks them in the list); the modal used to
  // keep its own two-id list, which would have hidden Reset for the four presets added in 1.2.0.
  it('offers Reset to defaults only for presets the backend marks built-in', async () => {
    ;(BackendAPI.GetLayoutSettingsList as ReturnType<typeof vi.fn>).mockResolvedValue([
      { Id: 'ls_jade', Name: 'Jade', IsBuiltin: true },
      { Id: 'ls_mine', Name: 'Mine', IsBuiltin: false },
    ])

    const builtin = mountModal({ layoutSettings: makeLayoutSettings({ Id: 'ls_jade' }) })
    await flushPromises()
    expect(builtin.find('.icon-btn--reset').exists()).toBe(true)
    builtin.unmount()

    const mine = mountModal({ layoutSettings: makeLayoutSettings({ Id: 'ls_mine' }) })
    await flushPromises()
    expect(mine.find('.icon-btn--reset').exists()).toBe(false)
    mine.unmount()
  })

  // Arrowing down the preset list fires one fetch per preset passed; the one that answers last used
  // to win, so the dialog could show (and save) a preset other than the one picked.
  it('switching presets quickly takes the one picked last, however the fetches finish', async () => {
    ;(BackendAPI.GetLayoutSettingsList as ReturnType<typeof vi.fn>).mockResolvedValue([
      { Id: 'ls_a', Name: 'A', IsBuiltin: false }, { Id: 'ls_b', Name: 'B', IsBuiltin: false }, { Id: 'ls_c', Name: 'C', IsBuiltin: false },
    ])
    let slow!: (v: unknown) => void
    ;(BackendAPI.GetLayoutSettingsById as ReturnType<typeof vi.fn>)
      .mockReturnValueOnce(new Promise(r => { slow = r }))
      .mockResolvedValueOnce(makeLayoutSettings({ Id: 'ls_c', MeasureLineColor: '#cccccc' }))
    ;(BackendAPI.SaveLayoutSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok' })
    const wrapper = mountModal({ layoutSettings: makeLayoutSettings({ Id: 'ls_a' }) })
    await flushPromises()
    const select = wrapper.findAll('select').find(s => s.findAll('option').some(o => o.text() === 'B'))!
    await select.setValue('ls_b')
    await select.setValue('ls_c')
    await flushPromises()
    slow(makeLayoutSettings({ Id: 'ls_b', MeasureLineColor: '#bbbbbb' }))
    await flushPromises()
    await wrapper.find('.btn-save').trigger('click')
    await flushPromises()
    expect((BackendAPI.SaveLayoutSettings as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({ Id: 'ls_c', MeasureLineColor: '#cccccc' })
    wrapper.unmount()
  })

  // NOTE: hidden-range management lives in its own dialog (toolbar ⋯ → Hide years); its tests are
  // in HiddenRangesModal.test.ts.

  // ── save ──────────────────────────────────────────────────────────────────

  it('calls both BackendAPI.SaveSettings and BackendAPI.SaveLayoutSettings on save', async () => {
    ;(BackendAPI.SaveSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok' })
    ;(BackendAPI.SaveLayoutSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', layoutSettings: makeLayoutSettings() })

    const wrapper = mountModal()
    await flushPromises()

    const saveBtn = wrapper.find('.btn-save')
    await saveBtn.trigger('click')
    await flushPromises()

    expect(BackendAPI.SaveSettings).toHaveBeenCalledOnce()
    expect(BackendAPI.SaveLayoutSettings).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('color swatches load per timeline, edit in their own modal, and save alongside the settings', async () => {
    ;(BackendAPI.GetMiscSetting as ReturnType<typeof vi.fn>).mockImplementation(async (key: string) =>
      ({ status: 'ok', value: key === 'color_swatches' ? JSON.stringify(['#111111', ...Array(11).fill('#222222')]) : null }))
    ;(BackendAPI.SaveLayoutSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok' })

    const wrapper = mountModal()
    await flushPromises()

    expect(BackendAPI.GetMiscSetting).toHaveBeenCalledWith('color_swatches', 1)
    const dots = wrapper.findAll('.swatch-preview .swatch-dot')
    expect(dots).toHaveLength(12)
    expect((dots[0]!.element as HTMLElement).style.background).toBe('#111111')
    expect(wrapper.find('.swatch-grid').exists()).toBe(false)

    await wrapper.find('.swatch-preview').trigger('click')
    const inputs = wrapper.findAll('.swatch-grid input[type="color"]')
    expect(inputs).toHaveLength(12)
    expect((inputs[0]!.element as HTMLInputElement).value).toBe('#111111')

    // Cancel discards the modal's draft
    await inputs[0]!.setValue('#abcdef')
    await wrapper.findAll('.bm-footer .btn-secondary').find(b => b.text() === 'Cancel')!.trigger('click')
    expect(wrapper.find('.swatch-grid').exists()).toBe(false)
    expect((wrapper.findAll('.swatch-preview .swatch-dot')[0]!.element as HTMLElement).style.background).toBe('#111111')

    await wrapper.find('.swatch-preview').trigger('click')
    await wrapper.findAll('.swatch-grid input[type="color"]')[0]!.setValue('#abcdef')
    await wrapper.findAll('.bm-footer .btn-primary').find(b => b.text() === 'Apply')!.trigger('click')
    expect(wrapper.find('.swatch-grid').exists()).toBe(false)
    expect((wrapper.findAll('.swatch-preview .swatch-dot')[0]!.element as HTMLElement).style.background).toBe('#abcdef')

    await wrapper.find('.btn-save').trigger('click')
    await flushPromises()

    const call = (BackendAPI.SetMiscSetting as ReturnType<typeof vi.fn>).mock.calls.find(c => c[0] === 'color_swatches')!
    expect(call[2]).toBe(1)
    const saved = JSON.parse(call[1])
    expect(saved[0]).toBe('#abcdef')
    expect(saved[1]).toBe('#222222')
    wrapper.unmount()
  })

  it('reset restores the default swatches', async () => {
    ;(BackendAPI.GetMiscSetting as ReturnType<typeof vi.fn>).mockImplementation(async (key: string) =>
      ({ status: 'ok', value: key === 'color_swatches' ? JSON.stringify(Array(12).fill('#222222')) : null }))
    const wrapper = mountModal()
    await flushPromises()

    await wrapper.find('.swatch-preview').trigger('click')
    await wrapper.find('.reset-btn').trigger('click')
    expect((wrapper.find('.swatch-grid input').element as HTMLInputElement).value).toBe('#ef4444')
    wrapper.unmount()
  })

  it('default LOD mask for new items loads per timeline, toggles per level, and saves', async () => {
    store.lodProfile = [
      { index: 0, formatKey: 'Millennia', stepFraction: 1000 },
      { index: 3, formatKey: 'Years', stepFraction: 1 },
      { index: 5, formatKey: 'Months', stepFraction: 1 / 12 },
    ]
    ;(BackendAPI.GetMiscSetting as ReturnType<typeof vi.fn>).mockImplementation(async (key: string) =>
      ({ status: 'ok', value: key === 'default_lod_mask' ? '8' : null }))   // only index 3
    ;(BackendAPI.SaveLayoutSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok' })

    const wrapper = mountModal()
    await flushPromises()

    expect(wrapper.find('.lod-summary').text()).toBe('Years')
    await wrapper.find('.lod-summary').trigger('click')
    const rows = wrapper.findAll('.lod-row')
    expect(rows.map(r => r.find('.lod-name').text())).toEqual(['Millennia', 'Years', 'Months'])
    expect(rows.map(r => (r.find('input').element as HTMLInputElement).checked)).toEqual([false, true, false])

    await rows[2]!.find('input').trigger('change')   // + index 5
    await wrapper.find('.lod-apply').trigger('click')
    expect(wrapper.find('.lod-row').exists()).toBe(false)
    expect(wrapper.find('.lod-summary').text()).toBe('Years, Months')

    await wrapper.find('.btn-save').trigger('click')
    await flushPromises()

    const call = (BackendAPI.SetMiscSetting as ReturnType<typeof vi.fn>).mock.calls.find(c => c[0] === 'default_lod_mask')!
    expect(call.slice(1)).toEqual([String(8 | 32), 1])
    wrapper.unmount()
  })

  it('calls store.setLayoutSettings when save succeeds and layoutSettings is returned', async () => {
    const returnedLs = makeLayoutSettings({ Id: 'ls_updated', Name: 'Updated' })
    ;(BackendAPI.SaveSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok' })
    ;(BackendAPI.SaveLayoutSettings as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: 'ok',
      layoutSettings: returnedLs,
    })

    const setLayoutSettingsSpy = vi.spyOn(store, 'setLayoutSettings')

    const wrapper = mountModal()
    await flushPromises()

    const saveBtn = wrapper.find('.btn-save')
    await saveBtn.trigger('click')
    await flushPromises()

    expect(setLayoutSettingsSpy).toHaveBeenCalledOnce()
    expect(setLayoutSettingsSpy).toHaveBeenCalledWith(returnedLs)
    wrapper.unmount()
  })

  it('header mode select is pre-filled from settings and sent on save', async () => {
    ;(BackendAPI.SaveSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok' })
    ;(BackendAPI.SaveLayoutSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok' })

    const wrapper = mountModal({ settings: makeSettings({ HeaderMode: 1 }) })
    await flushPromises()

    const select = wrapper.findAll('select').find(s => s.text().includes('Title only'))!
    expect((select.element as HTMLSelectElement).value).toBe('1')

    await select.setValue('2')
    await wrapper.find('.btn-save').trigger('click')
    await flushPromises()

    expect((BackendAPI.SaveSettings as ReturnType<typeof vi.fn>).mock.calls[0][0].headerMode).toBe(2)
    wrapper.unmount()
  })

  it('shows error message when save fails', async () => {
    ;(BackendAPI.SaveSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'error' })
    ;(BackendAPI.SaveLayoutSettings as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok' })

    const wrapper = mountModal()
    await flushPromises()

    const saveBtn = wrapper.find('.btn-save')
    await saveBtn.trigger('click')
    await flushPromises()

    expect(wrapper.find('.error-msg').exists()).toBe(true)
    expect(wrapper.find('.error-msg').text()).toContain('Save failed')
    wrapper.unmount()
  })

  // ── Escape key ────────────────────────────────────────────────────────────

  it('emits "close" when Escape key is pressed', async () => {
    const wrapper = mountModal()
    await flushPromises()

    await wrapper.vm.$nextTick()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('close')).toBeTruthy()
    wrapper.unmount()
  })

  it('emits "close" when the X button in the header is clicked', async () => {
    const wrapper = mountModal()
    await flushPromises()

    const closeBtn = wrapper.find('.bm-close')
    await closeBtn.trigger('click')

    expect(wrapper.emitted('close')).toBeTruthy()
    wrapper.unmount()
  })

  it('emits "close" when Cancel button in footer is clicked', async () => {
    const wrapper = mountModal()
    await flushPromises()

    const cancelBtn = wrapper.find('.btn-cancel')
    await cancelBtn.trigger('click')

    expect(wrapper.emitted('close')).toBeTruthy()
    wrapper.unmount()
  })

  // ── BL-86: the draft is only written on Save, so no close path may drop it silently ──

  const closers: [string, (w: any) => unknown][] = [
    ['Cancel', w => w.find('.btn-cancel').trigger('click')],
    ['the X',  w => w.find('.bm-close').trigger('click')],
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
  ]

  it.each(closers)('%s on an edited panel asks before throwing the changes away', async (_label, close) => {
    const wrapper = mountModal()
    await flushPromises()

    await wrapper.findAll('input[type="number"]')[0]!.setValue(99)
    await close(wrapper)
    await flushPromises()

    expect(wrapper.emitted('close')).toBeFalsy()
    expect(wrapper.text()).toContain('Discard changes?')

    await wrapper.findAll('button').find(b => b.text() === 'Discard')!.trigger('click')
    expect(wrapper.emitted('close')).toBeTruthy()
    wrapper.unmount()
  })

  it('Keep editing leaves the draft alone', async () => {
    const wrapper = mountModal()
    await flushPromises()

    const field = wrapper.findAll('input[type="number"]')[0]!
    await field.setValue(99)
    await wrapper.find('.btn-cancel').trigger('click')
    await wrapper.findAll('button').find(b => b.text() === 'Keep editing')!.trigger('click')

    expect(wrapper.emitted('close')).toBeFalsy()
    expect(wrapper.text()).not.toContain('Discard changes?')
    expect((field.element as HTMLInputElement).value).toBe('99')
    wrapper.unmount()
  })

  // A swatch edit is as much a draft as a number field, and the swatches load after mount — had the
  // snapshot been taken any earlier, the three tests above would ask on a panel nobody touched.
  it('counts a swatch edit as unsaved', async () => {
    const wrapper = mountModal()
    await flushPromises()

    await wrapper.find('.swatch-preview').trigger('click')
    await wrapper.findAll('.swatch-grid input[type="color"]')[0]!.setValue('#abcdef')
    await wrapper.findAll('.bm-footer .btn-primary').find(b => b.text() === 'Apply')!.trigger('click')

    await wrapper.find('.btn-cancel').trigger('click')
    expect(wrapper.text()).toContain('Discard changes?')
    wrapper.unmount()
  })
})

describe('TimelineSettingsModal — every control, every failure', () => {
  type Fn = ReturnType<typeof vi.fn>
  const api = BackendAPI as unknown as Record<string, Fn>
  let pinia: ReturnType<typeof createPinia>
  let store: ReturnType<typeof useTimelineStore>

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    store = useTimelineStore()
    store.currentProject = { Id: 1, Title: 'T', CalendarId: 'c1' } as any
    vi.clearAllMocks()
    api.GetLayoutSettingsList!.mockResolvedValue([{ Id: 'ls_default', Name: 'Default', IsBuiltin: true }])
    api.GetSystemFonts!.mockResolvedValue(['Arial'])
    api.GetMiscSetting!.mockResolvedValue({ status: 'ok', value: null })
    api.SetMiscSetting!.mockResolvedValue({ status: 'ok' })
    api.SaveSettings!.mockResolvedValue({ status: 'ok' })
    api.SaveLayoutSettings!.mockResolvedValue({ status: 'ok' })
    api.GetLayoutSettingsById!.mockResolvedValue(undefined)
    Element.prototype.scrollIntoView = vi.fn()
  })

  async function open(props: { settings?: TimelineSettings; layoutSettings?: LayoutSettings } = {
    settings: makeSettings(), layoutSettings: makeLayoutSettings(),
  }) {
    const w = mount(TimelineSettingsModal, { props, global: { plugins: [pinia] } })
    await flushPromises()
    return w
  }
  /** The control beside a label; `nth` picks among labels that repeat across sections. */
  function control(w: ReturnType<typeof mount>, label: string, nth = 0): HTMLElement {
    const l = w.findAll('.s-label').filter(x => x.text().startsWith(label))[nth]
    if (!l) throw new Error(`no label ${label} #${nth}`)
    return l.element.nextElementSibling as HTMLElement
  }
  async function put(el: Element, value: string) {
    const input = el as HTMLInputElement
    input.value = value
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'))
    await flushPromises()
  }
  async function saved(w: ReturnType<typeof mount>) {
    await w.find('.btn-save').trigger('click')
    await flushPromises()
    return { settings: api.SaveSettings!.mock.calls.at(-1)![0], layout: api.SaveLayoutSettings!.mock.calls.at(-1)![0] }
  }

  // ── Defaults ───────────────────────────────────────────────────────────────
  it('with nothing passed in, saves the documented defaults', async () => {
    const w = await open({})
    const { settings, layout } = await saved(w)
    expect(settings).toEqual({
      timelineId: 1, pixelsPerSubtick: 20, showGuides: true, displayRadius: 10, isFullscreen: false,
      useCustomScaling: false, customScale: 1, layoutPresetId: 'ls_default', panSpeedMultiplier: 5,
      panDeadzone: 100, keyboardPanSpeed: 400, defaultItemColor: '#000000', headerMode: 0,
    })
    expect(layout).toMatchObject({
      Id: 'ls_default', Name: 'Default', TimelineEventBoxWidth: 200, TimelineEventBorderColor: '#2d3a56',
      TimelineNowLineStyle: 'dashed', TimelineTickColor: '#c8b9a4', DataPanelFontFamily: 'Georgia, serif',
      TimelineBreakBorderColor: '#78a0dc88', MeasureLineColor: '#0077aa',
    })
    expect(control(w, 'Active Preset').querySelector('select')!.value).toBe('ls_default')
  })

  it('a measure colour saved empty comes back as the default one', async () => {
    const w = await open({ layoutSettings: { ...makeLayoutSettings(), MeasureLineColor: '' } })
    expect((await saved(w)).layout.MeasureLineColor).toBe('#0077aa')
  })

  it('names the preset in the dropdown until the list arrives', async () => {
    const only = (w: ReturnType<typeof mount>) =>
      [...control(w, 'Active Preset').querySelector('select')!.options].map(o => o.text.trim())
    api.GetLayoutSettingsList!.mockResolvedValueOnce([])
    expect(only(await open({ settings: makeSettings(), layoutSettings: makeLayoutSettings({ Name: 'Parchment' }) }))).toEqual(['Parchment'])
    api.GetLayoutSettingsList!.mockResolvedValueOnce(null)
    expect(only(await open({ settings: makeSettings(), layoutSettings: makeLayoutSettings({ Name: 'Parchment' }) }))).toEqual(['Parchment'])
    api.GetLayoutSettingsList!.mockResolvedValueOnce([])
    expect(only(await open({ settings: makeSettings() }))).toEqual(['Loading…'])
  })

  // ── Colours ────────────────────────────────────────────────────────────────
  it('short hex is widened for the colour inputs, and the alpha splits off onto its slider', async () => {
    const w = await open()
    // '#000' text colour, '#fff' event background, '#ff72' data range (alpha 0x22)
    expect(control(w, 'Text Color', 1).querySelector('input')!.value).toBe('#000000')
    expect(control(w, 'Background Color', 1).querySelector('.color-hex')!.textContent).toBe('#ffffff')
    const range = control(w, 'Band Color')
    expect(range.querySelector<HTMLInputElement>('input[type="color"]')!.value).toBe('#ffff77')
    expect(range.querySelector<HTMLInputElement>('input[type="range"]')!.value).toBe('34')
    // A six-digit colour is fully opaque.
    const border = control(w, 'Border Color', 1)               // the break border, '#000000'
    expect(border.querySelector<HTMLInputElement>('input[type="range"]')!.value).toBe('255')
    // Untouched, a short colour still saves in the long form the controls read.
    const { layout } = await saved(w)
    expect([layout.TimelineDataRangeColor, layout.TimelineEventTextColor]).toEqual(['#ffff7722', '#000000'])
  })

  it('a colour the controls cannot read falls back to the blue at 30%', async () => {
    const w = await open({ settings: makeSettings(), layoutSettings: makeLayoutSettings({
      TimelineDataRangeColor: '', TimelineEventBorderColor: '#12345', CalendarPanelWeekHighlightColor: '#abc',
    }) })
    for (const [label, nth] of [['Band Color', 0], ['Border Color', 0]] as const) {
      const row = control(w, label, nth)
      expect(row.querySelector<HTMLInputElement>('input[type="color"]')!.value, label).toBe('#3b6ec4')
      expect(row.querySelector<HTMLInputElement>('input[type="range"]')!.value, label).toBe('77')
    }
    const wk = control(w, 'Week Highlight Color')
    expect(wk.querySelector<HTMLInputElement>('input[type="color"]')!.value).toBe('#aabbcc')
    expect(wk.querySelector<HTMLInputElement>('input[type="range"]')!.value).toBe('255')
  })

  it('every split colour writes eight-digit hex back to its own field', async () => {
    const w = await open()
    const rows: [string, number, keyof LayoutSettings][] = [
      ['Border Color', 0, 'TimelineEventBorderColor'], ['Band Color', 0, 'TimelineDataRangeColor'],
      ['Season / Year Color', 0, 'TimelineCalendarOverlaySeasonColor'], ['Month Color', 0, 'TimelineCalendarOverlayMonthColor'],
      ['Week Color', 0, 'TimelineCalendarOverlayWeekColor'], ['Day Color', 0, 'TimelineCalendarOverlayDayColor'],
      ['Fill Color', 0, 'TimelineBreakFillColor'], ['Border Color', 1, 'TimelineBreakBorderColor'],
      ['Week Highlight Color', 0, 'CalendarPanelWeekHighlightColor'], ['Day Highlight Color', 0, 'CalendarPanelDayHighlightColor'],
      ['Card Background Color', 1, 'DataPanelCardBackgroundColor'],
    ]
    for (const [i, [label, nth]] of rows.entries()) {
      const row = control(w, label, nth)
      await put(row.querySelector('input[type="color"]')!, '#123456')
      await put(row.querySelector('input[type="range"]')!, String(i + 1))
      expect(row.querySelector('.color-hex')!.textContent, label).toBe(`#1234560${(i + 1).toString(16)}`)
    }
    const { layout } = await saved(w)
    rows.forEach(([label, , key], i) => expect(layout[key], label).toBe(`#1234560${(i + 1).toString(16)}`))
  })

  it('every plain colour lands on its own field', async () => {
    const w = await open()
    const rows: [string, number, keyof LayoutSettings][] = [
      ['Background Color', 0, 'TimelineCanvasBackgroundColor'], ['Axis Line Color', 0, 'TimelineAxisColor'],
      ['Tick Color', 0, 'TimelineTickColor'], ['Text Color', 0, 'TimelineTickMarkerTextColor'],
      ['Background Color', 1, 'TimelineEventBackgroundColor'], ['Text Color', 1, 'TimelineEventTextColor'],
      ['Hover Color', 0, 'TimelineEventHoverColor'], ['Line Color', 0, 'TimelineNowLineColor'],
      ['Line Color', 1, 'TimelineHoverLineColor'], ['Line Color', 2, 'MeasureLineColor'],
      ['Background Color', 2, 'NotesPanelBackgroundColor'], ['Card Background Color', 0, 'NotesPanelCardBackgroundColor'],
      ['Text Color', 2, 'NotesPanelTextColor'], ['Heading Color', 0, 'NotesPanelHeadingColor'],
      ['Accent Color', 0, 'NotesPanelAccentColor'], ['Background Color', 3, 'GalleryPanelBackgroundColor'],
      ['Border Color', 2, 'GalleryPanelBorderColor'], ['Text Color', 3, 'GalleryPanelTextColor'],
      ['Background Color', 4, 'CalendarPanelBackgroundColor'], ['Border Color', 3, 'CalendarPanelBorderColor'],
      ['Text Color', 4, 'CalendarPanelTextColor'], ['Background Color', 5, 'DataPanelBackgroundColor'],
      ['Age Title Color', 0, 'DataPanelH1Color'], ['Period Title Color', 0, 'DataPanelH2Color'],
      ['Item Title Color', 0, 'DataPanelH3Color'], ['Description Color', 0, 'DataPanelH4Color'],
    ]
    for (const [i, [label, nth]] of rows.entries()) {
      const row = control(w, label, nth)
      await put(row.querySelector('input[type="color"]')!, `#0000${(i + 16).toString(16)}`)
      expect(row.querySelector('.color-hex')!.textContent, label).toBe(`#0000${(i + 16).toString(16)}`)
    }
    await put(control(w, 'Default Item Color').querySelector('input')!, '#abcdef')
    const { settings, layout } = await saved(w)
    rows.forEach(([label, , key], i) => expect(layout[key], label).toBe(`#0000${(i + 16).toString(16)}`))
    expect(settings.defaultItemColor).toBe('#abcdef')
  })

  // ── Numbers, selects, fonts, toggles ───────────────────────────────────────
  it('every number lands on its own field, as a number', async () => {
    const w = await open()
    const rows: [string, number, keyof LayoutSettings][] = [
      ['Jump Duration', 0, 'TimelineJumpToYearAnimationLength'], ['LOD Duration', 0, 'TimelineLodChangeAnimationLength'],
      ['Edge Margin Width', 0, 'TimelineEdgeMarginWidth'], ['Tick Distance', 0, 'TimelineTickDistance'],
      ['Tick Width', 0, 'TimelineTickWidth'], ['Font Size (px)', 0, 'TimelineTickMarkerFontSize'],
      ['Box Width', 0, 'TimelineEventBoxWidth'], ['Box Height', 0, 'TimelineEventBoxHeight'],
      ['Y Margin', 0, 'TimelineEventYMargin'], ['Stem Offset', 0, 'TimelineEventBoxStemOffset'],
      ['Border Width', 0, 'TimelineEventBorderWidth'], ['Corner Rounding', 0, 'TimelineEventBorderRadius'],
      ['Font Size (px)', 1, 'TimelineEventFontSize'], ['Age Height', 0, 'TimelineAgeHeight'],
      ['Age Corner Rounding', 0, 'TimelineAgeCornerRounding'], ['Period Height', 0, 'TimelinePeriodHeight'],
      ['Period Corner Rounding', 0, 'TimelinePeriodCornerRounding'], ['Period Y Margin', 0, 'TimelinePeriodYMargin'],
      ['Period Y Offset', 0, 'TimelinePeriodYOffset'], ['Picture Caption Size', 0, 'TimelinePictureCaptionFontSize'],
      ['Portrait Caption Size', 0, 'TimelineCharacterCaptionFontSize'], ['Line Width (px)', 0, 'TimelineNowLineWidth'],
      ['Line Width (px)', 1, 'TimelineHoverLineWidth'], ['Band Width', 0, 'TimelineDataRangeWidth'],
      ['Font Size (px)', 2, 'NotesPanelFontSize'], ['Font Size (px)', 3, 'DataPanelFontSize'],
    ]
    for (const [i, [label, nth]] of rows.entries()) await put(control(w, label, nth), String(1000 + i))
    await put(control(w, 'Pan Speed'), '2.5')
    await put(control(w, 'Pan Deadzone'), '40')
    await put(control(w, 'Keyboard Pan Speed'), '900')
    const { settings, layout } = await saved(w)
    rows.forEach(([label, , key], i) => expect(layout[key], label).toBe(1000 + i))
    expect(settings).toMatchObject({ panSpeedMultiplier: 2.5, panDeadzone: 40, keyboardPanSpeed: 900 })
  })

  it('the style selects and the three font pickers write their own fields', async () => {
    const w = await open({ settings: makeSettings(), layoutSettings: makeLayoutSettings({ TimelineHoverLineStyle: 'longdash' }) })
    const hover = control(w, 'Line Style', 1) as HTMLSelectElement
    // A style the select never offered is kept as an option of its own, not silently redrawn.
    expect([...hover.options].map(o => o.value)).toEqual(['solid', 'dashed', 'dotted', 'longdash'])
    expect(hover.value).toBe('longdash')
    const now = control(w, 'Line Style', 0) as HTMLSelectElement
    expect([...now.options].map(o => o.value)).toEqual(['solid', 'dashed', 'dotted'])

    await put(control(w, 'Font Style'), 'italic bold')
    await put(control(w, 'Toolbar Title'), '2')
    await put(now, 'dotted')
    await put(hover, 'solid')
    expect([...hover.options].length).toBe(3)                 // the stray goes once it is replaced
    const pickers = w.findAllComponents({ name: 'FontPicker' })
    expect(pickers.length).toBe(3)
    expect(pickers.every(p => (p.props('fonts') as string[])[0] === 'Arial')).toBe(true)
    pickers[0]!.vm.$emit('update:modelValue', 'Tick Font')
    pickers[1]!.vm.$emit('update:modelValue', 'Box Font')
    pickers[2]!.vm.$emit('update:modelValue', 'Panel Font')
    const { settings, layout } = await saved(w)
    expect(settings.headerMode).toBe(2)
    expect(layout).toMatchObject({
      TimelineTickMarkerFontStyle: 'italic bold', TimelineNowLineStyle: 'dotted', TimelineHoverLineStyle: 'solid',
      TimelineTickMarkerFontFamily: 'Tick Font', TimelineEventFontFamily: 'Box Font', DataPanelFontFamily: 'Panel Font',
    })
  })

  it('every switch flips its own setting', async () => {
    const layoutKeys: [string, keyof LayoutSettings][] = [
      ['Animate Jump to Year', 'TimelineAnimateOnJumpToYear'], ['Animate LOD Change', 'TimelineAnimateLodChange'],
      ['Show Smaller Non-Year Ticks', 'TimelineNonYearTicksSmaller'], ['Draw Above Everything', 'TimelineTickMarkerTextAlwaysOnTop'],
      ['Angled Labels', 'TimelineTickMarkerTextAngled'], ['Truncate Long Titles', 'TimelineEventTextUseEllipsis'],
      ['Show Item Color', 'TimelineEventBoxShowColor'], ['Item Color on Bottom', 'TimelineEventBoxShowColorOnBottom'],
      ['Highlight on Hover', 'TimelineEventHasHoverHighlight'], ['Show Now Line', 'TimelineShowNowLine'],
      ['Show Label', 'TimelineShowNowLineText'], ['Show Hover Line', 'TimelineShowHoverLine'],
      ['Show Data Range', 'TimelineIsDataRangeVisible'], ['Show Calendar Bands', 'TimelineCalendarOverlayEnabled'],
    ]
    const ls = makeLayoutSettings()
    const w = await open({ settings: makeSettings(), layoutSettings: ls })
    expect(w.findAll('.toggle').length).toBe(layoutKeys.length + 2)
    for (const [label, key] of layoutKeys) {
      const t = control(w, label)
      expect(t.classList.contains('is-on'), label).toBe(!!ls[key])
      t.click()
    }
    control(w, 'Fullscreen').click()
    await flushPromises()
    for (const [label, key] of layoutKeys) expect(control(w, label).classList.contains('is-on'), label).toBe(!ls[key])
    const { settings, layout } = await saved(w)
    for (const [label, key] of layoutKeys) expect(layout[key], label).toBe(!ls[key])
    expect(settings.isFullscreen).toBe(true)
  })

  it('custom scaling shows its factor only while it is on', async () => {
    const w = await open()
    expect(w.text()).not.toContain('Scale Factor')
    control(w, 'Custom Scaling').click()
    await flushPromises()
    await put(control(w, 'Scale Factor'), '1.5')
    const { settings } = await saved(w)
    expect(settings).toMatchObject({ useCustomScaling: true, customScale: 1.5 })
  })

  it('filtered items and attached characters switch between their two choices', async () => {
    const spy = vi.spyOn(store, 'setFilterDisplayMode')
    const w = await open()
    const [hidden, dimmed] = control(w, 'Filtered Items').querySelectorAll('input')
    dimmed!.dispatchEvent(new Event('change'))
    hidden!.dispatchEvent(new Event('change'))
    expect(spy.mock.calls).toEqual([['dimmed'], ['hidden']])

    const [present, mentioned] = control(w, 'Attached Characters').querySelectorAll('input')
    expect(present!.checked).toBe(true)
    mentioned!.dispatchEvent(new Event('change'))
    await flushPromises()
    expect(mentioned!.checked).toBe(true)
    await saved(w)
    expect(api.SetMiscSetting).toHaveBeenCalledWith('appearance_default_mentioned_only', '1', 1)
    present!.dispatchEvent(new Event('change'))
    await saved(w)
    expect(api.SetMiscSetting).toHaveBeenLastCalledWith('appearance_default_mentioned_only', '0', 1)
  })

  // ── Tabs and search ────────────────────────────────────────────────────────
  it('shows one tab at a time; a search shows them all and marks every match', async () => {
    const w = await open()
    const tabs = () => w.findAll('.modal-body > div').map(d => (d.element as HTMLElement).style.display !== 'none')
    expect(tabs()).toEqual([true, false, false, false])
    for (const [i, name] of ['General', 'Canvas', 'Overlays', 'Panels'].entries()) {
      await w.findAll('.tab-btn').find(b => b.text() === name)!.trigger('click')
      expect(tabs().indexOf(true), name).toBe(i)
      expect(w.find('.tab-btn.active').text()).toBe(name)
    }

    await w.find('.search-input').setValue('  COLOR ')
    await flushPromises()
    expect(tabs()).toEqual([true, true, true, true])
    const marked = w.findAll('.search-hl')
    expect(marked.length).toBeGreaterThan(20)
    expect(marked.every(m => m.text().toLowerCase().includes('color'))).toBe(true)
    // No section title holds "color", so the first label is the one scrolled to.
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1)
    expect(((Element.prototype.scrollIntoView as Fn).mock.contexts[0] as HTMLElement).classList.contains('s-label')).toBe(true)

    await w.find('.search-input').setValue('panel')
    await flushPromises()
    const first = (Element.prototype.scrollIntoView as Fn).mock.contexts.at(-1) as HTMLElement
    expect(first.classList.contains('section-title')).toBe(true)
    expect(first.textContent).toBe('Notes Panel')            // a title goes ahead of every label
    // The hints are searched too: Band Width's says it sets what the side panels list.
    expect(control(w, 'Band Width').previousElementSibling!.classList.contains('search-hl')).toBe(true)

    await w.find('.search-input').setValue('   ')
    await flushPromises()
    expect(w.findAll('.search-hl').length).toBe(0)
    expect(tabs()).toEqual([false, false, false, true])     // back to the tab last picked
    await w.find('.search-input').setValue('zzz-nothing')
    await flushPromises()
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2)
  })

  // ── Presets ────────────────────────────────────────────────────────────────
  it('a new preset starts from the current one, joins the list and is picked', async () => {
    api.CreateLayoutPreset!.mockResolvedValueOnce({
      status: 'ok', preset: { Id: 'ls_new', Name: 'Mine' },
      layoutSettings: makeLayoutSettings({ Id: 'ls_new', TimelineEventBorderColor: '#11223380', TimelineAxisColor: '#abc' }),
    })
    const w = await open()
    await w.find('[aria-label="New preset"]').trigger('click')
    const name = w.find('input[placeholder="My preset…"]')
    await w.findAll('.icon-btn--ok')[0]!.trigger('click')
    expect(api.CreateLayoutPreset).not.toHaveBeenCalled()      // no name, nothing made

    await name.setValue('  Mine  ')
    await name.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(api.CreateLayoutPreset).toHaveBeenCalledWith('Mine', 'ls_default')
    const preset = control(w, 'Active Preset').querySelector('select')!
    expect(preset.value).toBe('ls_new')
    expect([...preset.options].map(o => o.text.trim())).toEqual(['Default', 'Mine'])
    expect(w.find('input[placeholder="My preset…"]').exists()).toBe(false)
    expect(control(w, 'Axis Line Color').querySelector('.color-hex')!.textContent).toBe('#aabbcc')
    // The split controls follow the new preset rather than writing the old one back.
    const border = control(w, 'Border Color', 0)
    expect(border.querySelector<HTMLInputElement>('input[type="range"]')!.value).toBe('128')
    expect(border.querySelector<HTMLInputElement>('input[type="color"]')!.value).toBe('#112233')

    await w.find('[aria-label="New preset"]').trigger('click')
    expect((w.find('input[placeholder="My preset…"]').element as HTMLInputElement).value).toBe('')
    await w.find('input[placeholder="My preset…"]').trigger('keydown', { key: 'Escape' })
    expect(w.find('input[placeholder="My preset…"]').exists()).toBe(false)
  })

  it('a preset that was not made says so and keeps the name', async () => {
    api.CreateLayoutPreset!.mockResolvedValueOnce({ status: 'error' })
    const w = await open()
    await w.find('[aria-label="New preset"]').trigger('click')
    await w.find('input[placeholder="My preset…"]').setValue('Mine')
    await w.find('.icon-btn--ok').trigger('click')
    await flushPromises()
    expect(w.find('.error-msg').text()).toBe('Could not create the preset.')
    expect((w.find('input[placeholder="My preset…"]').element as HTMLInputElement).value).toBe('Mine')

    api.CreateLayoutPreset!.mockRejectedValueOnce(new Error('name taken'))
    await w.find('.icon-btn--ok').trigger('click')
    await flushPromises()
    expect(w.find('.error-msg').text()).toBe('Could not create the preset: name taken')
    expect(logError).toHaveBeenCalledWith('TimelineSettingsModal: createPreset failed', expect.any(Error))

    api.CreateLayoutPreset!.mockResolvedValueOnce({ status: 'ok', preset: { Id: 'ls_m', Name: 'Mine' } })
    await w.find('.icon-btn--ok').trigger('click')
    await flushPromises()
    expect(w.find('.error-msg').exists(), 'a retry that works clears the message').toBe(false)
  })

  it('a preset that cannot be fetched says so and keeps the fields it had', async () => {
    api.GetLayoutSettingsList!.mockResolvedValue([{ Id: 'ls_default', Name: 'Default' }, { Id: 'ls_b', Name: 'B' }])
    api.GetLayoutSettingsById!.mockRejectedValueOnce(new Error('row gone'))
    const w = await open()
    await put(control(w, 'Active Preset').querySelector('select')!, 'ls_b')
    expect(w.find('.error-msg').text()).toBe('Could not load that preset: row gone')
    expect(logError).toHaveBeenCalledWith('TimelineSettingsModal: loading a preset failed', expect.any(Error))
    expect((control(w, 'Box Width') as HTMLInputElement).value).toBe('130')
    // The fields are still the old preset's, so the pick goes back: a save would write them over B.
    expect(control(w, 'Active Preset').querySelector('select')!.value).toBe('ls_default')
    expect(api.GetLayoutSettingsById).toHaveBeenCalledTimes(1)
    const { settings, layout } = await saved(w)
    expect([settings.layoutPresetId, layout.Id]).toEqual(['ls_default', 'ls_default'])
  })

  it('a preset list or font list that fails to load is said, and loses none of the other settings', async () => {
    api.GetLayoutSettingsList!.mockRejectedValueOnce(new Error('db busy'))
    api.GetMiscSetting!.mockImplementation(async (key: string) =>
      ({ status: 'ok', value: key === 'appearance_default_mentioned_only' ? '1' : null }))
    const w = await open()
    expect(w.find('.error-msg').text()).toBe('Could not load the preset list or the fonts: db busy')
    expect(logError).toHaveBeenCalledWith('TimelineSettingsModal: loading failed', expect.any(Error))
    // The other reads still landed, so a save does not write their defaults over them.
    const [, mentioned] = control(w, 'Attached Characters').querySelectorAll('input')
    expect(mentioned!.checked).toBe(true)
    // And an untouched panel still closes without asking.
    await w.find('.btn-cancel').trigger('click')
    expect(w.emitted('close')).toBeTruthy()

    api.GetSystemFonts!.mockRejectedValueOnce(new Error('no fonts'))
    const v = await open()
    expect(v.find('.error-msg').text()).toBe('Could not load the preset list or the fonts: no fonts')
  })

  it('Reset puts a built-in preset back and re-points every control', async () => {
    let done!: (v: unknown) => void
    api.ResetLayoutPreset!.mockReturnValueOnce(new Promise(r => { done = r }))
    const w = await open()
    await w.find('.icon-btn--reset').trigger('click')
    expect(api.ResetLayoutPreset).toHaveBeenCalledWith('ls_default')
    expect(w.find('.icon-btn--reset').text()).toBe('Resetting…')
    expect(w.find('.icon-btn--reset').attributes('disabled')).toBeDefined()
    done({ layoutSettings: makeLayoutSettings({ TimelineCanvasBackgroundColor: '#abc', TimelineDataRangeColor: '#11223340' }) })
    await flushPromises()
    expect(w.find('.icon-btn--reset').text()).toBe('Reset to defaults')
    expect(control(w, 'Background Color').querySelector('.color-hex')!.textContent).toBe('#aabbcc')
    expect(control(w, 'Band Color').querySelector<HTMLInputElement>('input[type="range"]')!.value).toBe('64')
  })

  it('a reset with nothing to adopt changes nothing; a failed one says so', async () => {
    const w = await open()
    for (const reply of [{ status: 'ok' }, null]) {
      api.ResetLayoutPreset!.mockResolvedValueOnce(reply)
      await w.find('.icon-btn--reset').trigger('click')
      await flushPromises()
      expect(control(w, 'Background Color').querySelector('.color-hex')!.textContent).toBe('#f1e7d5')
    }
    expect(store.loadNotice).toBeNull()

    api.ResetLayoutPreset!.mockRejectedValueOnce(new Error('locked'))
    await w.find('.icon-btn--reset').trigger('click')
    await flushPromises()
    expect(store.loadNotice).toEqual({ title: 'Reset failed', message: 'locked' })
    expect(logError).toHaveBeenCalledWith('TimelineSettingsModal: resetPreset failed', expect.any(Error))
    expect(w.find('.icon-btn--reset').attributes('disabled')).toBeUndefined()
  })

  // ── Save ───────────────────────────────────────────────────────────────────
  it('holds Save while it writes, then hands the values to the open timeline and closes', async () => {
    store.settings = makeSettings()
    let done!: (v: unknown) => void
    api.SaveSettings!.mockReturnValueOnce(new Promise(r => { done = r }))
    const w = await open()
    await put(control(w, 'Pan Deadzone'), '33')
    control(w, 'Custom Scaling').click()
    await flushPromises()
    await w.find('.btn-save').trigger('click')
    expect(w.find('.btn-save').text()).toBe('Saving…')
    expect(w.find('.btn-save').attributes('disabled')).toBeDefined()
    done({ status: 'ok' })
    await flushPromises()
    expect(store.settings).toMatchObject({ PanDeadzone: 33, UseCustomScaling: true, PixelsPerSubtick: 20, HeaderMode: 0 })
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('with no timeline settings in the store, a save still closes', async () => {
    store.settings = null as any
    const w = await open()
    await saved(w)
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('a save one store refused names every reply in the log', async () => {
    api.SetMiscSetting!.mockImplementation(async (key: string) => ({ status: key === 'default_lod_mask' ? 'error' : 'ok' }))
    const w = await open()
    await saved(w)
    expect(w.emitted('close')).toBeFalsy()
    expect(w.find('.error-msg').text()).toBe('Save failed. Please try again.')
    const [, err] = (logError as unknown as Fn).mock.calls.find(c => c[0] === 'TimelineSettingsModal: save failed')!
    expect((err as Error).message).toBe('replies: settings ok, layout ok, swatches ok, LOD mask error, mentioned-only ok')
  })

  it('a save that throws says why and frees the button', async () => {
    api.SaveLayoutSettings!.mockRejectedValueOnce(new Error('disk full'))
    const w = await open()
    await saved(w)
    expect(w.find('.error-msg').text()).toBe('Save failed: disk full')
    expect(w.find('.btn-save').attributes('disabled')).toBeUndefined()
    expect(w.emitted('close')).toBeFalsy()
    // A retry clears the old message first.
    api.SaveLayoutSettings!.mockResolvedValueOnce({ status: 'ok' })
    await saved(w)
    expect(w.find('.error-msg').exists()).toBe(false)
  })

  it('saves under the preset picked, whatever Id the fields came with', async () => {
    api.GetLayoutSettingsList!.mockResolvedValue([{ Id: 'ls_default', Name: 'Default' }, { Id: 'ls_b', Name: 'B' }])
    api.GetLayoutSettingsById!.mockResolvedValueOnce(makeLayoutSettings({ Id: 'stale' }))
    const w = await open()
    await put(control(w, 'Active Preset').querySelector('select')!, 'ls_b')
    const { settings, layout } = await saved(w)
    expect(layout.Id).toBe('ls_b')
    expect(settings.layoutPresetId).toBe('ls_b')
  })
})
