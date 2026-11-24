import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useTimelineStore } from '@/stores/timelineStore'
import type { LayoutSettings, LodLevel, TimelineNote } from '@/types/models'

// Mock BackendAPI to prevent real bridge calls
vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    SaveNote: vi.fn().mockResolvedValue({ status: 'ok', noteId: 'new-id' }),
    DeleteNote: vi.fn().mockResolvedValue({ status: 'ok' }),
    request: vi.fn(),
    send: vi.fn(),
  },
}))

import TimelineNotesPanel from '@/components/TimelineNotesPanel.vue'
import { BackendAPI, logError } from '@/bridge/api'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeLayoutSettings(overrides: Partial<LayoutSettings> = {}): LayoutSettings {
  return Object.assign({
    Id: 'ls_test',
    Name: 'Test',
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
    NotesPanelBackgroundColor: '',
    NotesPanelCardBackgroundColor: '',
    NotesPanelTextColor: '',
    NotesPanelHeadingColor: '',
    NotesPanelAccentColor: '',
    NotesPanelFontSize: 13,
    DataPanelBackgroundColor: '#f5f0e8',
    DataPanelCardBackgroundColor: '#ffffffaa',
    DataPanelH1Color: '#2c1f0f',
    DataPanelH2Color: '#3a2b1a',
    DataPanelH3Color: '#2c1f0f',
    DataPanelH4Color: '#5c4a38',
    DataPanelFontFamily: 'Georgia, serif',
    DataPanelFontSize: 14,
    GalleryPanelBackgroundColor: '',
    GalleryPanelBorderColor: '',
    GalleryPanelTextColor: '',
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

function makeLodProfile(): LodLevel[] {
  return [
    { index: 0, formatKey: 'MILLENNIA', stepFraction: 1000 },
    { index: 1, formatKey: 'CENTURIES', stepFraction: 100 },
    { index: 2, formatKey: 'DECADES', stepFraction: 10 },
    { index: 3, formatKey: 'YEARS', stepFraction: 1 },
    { index: 4, formatKey: 'SEASONS', stepFraction: 0.25 },
    { index: 5, formatKey: 'MONTHS', stepFraction: 0.083 },
    { index: 6, formatKey: 'WEEKS', stepFraction: 0.019 },
    { index: 7, formatKey: 'DAYS', stepFraction: 0.00274 },
  ]
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('TimelineNotesPanel', () => {
  // Each test gets a fresh shared pinia so store mutations are visible to the component.
  let pinia: ReturnType<typeof createPinia>
  let store: ReturnType<typeof useTimelineStore>

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    store = useTimelineStore()
    vi.clearAllMocks()
  })

  function mountPanel(layoutSettings: LayoutSettings | null = makeLayoutSettings()) {
    return mount(TimelineNotesPanel, {
      props: { layoutSettings },
      // Pass the same pinia instance the store was obtained from
      global: { plugins: [pinia] },
    })
  }

  // ── Tab switching ─────────────────────────────────────────────────────────

  describe('Tab navigation', () => {
    it('Notes tab is active by default', () => {
      expect(store.notesDistanceTab).toBe('notes')

      const wrapper = mountPanel()
      const activeTabs = wrapper.findAll('.tab-btn.active')
      expect(activeTabs.length).toBe(1)
      expect(activeTabs[0].text()).toContain('Notes')
      wrapper.unmount()
    })

    it('clicking the Distance tab switches to distance view', async () => {
      const wrapper = mountPanel()
      const tabs = wrapper.findAll('.tab-btn')
      const distanceTab = tabs.find(t => t.text().includes('Distance'))
      expect(distanceTab).toBeDefined()
      await distanceTab!.trigger('click')
      await wrapper.vm.$nextTick()
      expect(wrapper.find('.dist-panel').exists()).toBe(true)
      wrapper.unmount()
    })

    it('shows notes content when notes tab is active', () => {
      const wrapper = mountPanel()
      expect(wrapper.find('.notes-input-row').exists()).toBe(true)
      wrapper.unmount()
    })
  })

  // ── formatPoint behaviour ─────────────────────────────────────────────────

  describe('formatPoint (via distance tab)', () => {
    it('shows em-dash placeholder (unset style) when distanceFrom is null', async () => {
      store.lodProfile = makeLodProfile()
      store.setDistanceFrom(null)
      store.setDistanceTo(null)
      store.setNotesDistanceTab('distance')

      const wrapper = mountPanel()
      await wrapper.vm.$nextTick()

      const unsetValues = wrapper.findAll('.dist-row-value.unset')
      expect(unsetValues.length).toBeGreaterThanOrEqual(1)
      wrapper.unmount()
    })

    it('shows formatted year string when distanceFrom is set', async () => {
      store.lodProfile = makeLodProfile()
      store.currentLodIndex = 3
      store.setDistanceFrom(1500)
      store.setDistanceTo(null)
      store.setNotesDistanceTab('distance')

      const wrapper = mountPanel()
      await wrapper.vm.$nextTick()

      const distRows = wrapper.findAll('.dist-row')
      expect(distRows.length).toBeGreaterThanOrEqual(1)
      const fromValue = distRows[0].find('.dist-row-value')
      expect(fromValue.text()).toContain('1500')
      wrapper.unmount()
    })
  })

  // ── Distance result visibility ─────────────────────────────────────────────

  describe('distance result', () => {
    it('does not show distance result when only From is set', async () => {
      store.lodProfile = makeLodProfile()
      store.setDistanceFrom(1000)
      store.setDistanceTo(null)
      store.setNotesDistanceTab('distance')

      const wrapper = mountPanel()
      await wrapper.vm.$nextTick()

      expect(wrapper.find('.dist-result').exists()).toBe(false)
      wrapper.unmount()
    })

    it('does not show distance result when only To is set', async () => {
      store.lodProfile = makeLodProfile()
      store.setDistanceFrom(null)
      store.setDistanceTo(2000)
      store.setNotesDistanceTab('distance')

      const wrapper = mountPanel()
      await wrapper.vm.$nextTick()

      expect(wrapper.find('.dist-result').exists()).toBe(false)
      wrapper.unmount()
    })

    it('shows distance result when both From and To are set', async () => {
      store.lodProfile = makeLodProfile()
      store.currentLodIndex = 3
      store.setDistanceFrom(1000)
      store.setDistanceTo(2000)
      store.setNotesDistanceTab('distance')

      const wrapper = mountPanel()
      await wrapper.vm.$nextTick()

      expect(wrapper.find('.dist-result').exists()).toBe(true)
      wrapper.unmount()
    })
  })

  // ── specificity checkbox ──────────────────────────────────────────────────

  describe('specificity checkbox', () => {
    it('is present when both From and To are set', async () => {
      store.lodProfile = makeLodProfile()
      store.currentLodIndex = 3
      store.setDistanceFrom(1000)
      store.setDistanceTo(2000)
      store.setNotesDistanceTab('distance')

      const wrapper = mountPanel()
      await wrapper.vm.$nextTick()

      const checkbox = wrapper.find('.dist-specificity input[type="checkbox"]')
      expect(checkbox.exists()).toBe(true)
      wrapper.unmount()
    })

    it('toggling specificity changes output text', async () => {
      store.lodProfile = makeLodProfile()
      store.currentLodIndex = 3
      // 1.5-year gap: approximate → "1 year", specific → "1 year, 6 months"
      store.setDistanceFrom(1000)
      store.setDistanceTo(1001.5)
      store.setNotesDistanceTab('distance')

      const wrapper = mountPanel()
      await wrapper.vm.$nextTick()

      const resultBefore = wrapper.find('.dist-result-value').text()
      expect(resultBefore).toBeTruthy()

      const checkbox = wrapper.find('.dist-specificity input[type="checkbox"]')
      await checkbox.setValue(true)
      await wrapper.vm.$nextTick()

      const resultAfter = wrapper.find('.dist-result-value').text()
      expect(resultAfter).toBeTruthy()
      // Specific breakdown produces a different string than approximate
      expect(resultAfter).not.toBe(resultBefore)
      wrapper.unmount()
    })
  })
})

// ── Notes, layouts and every distance format ─────────────────────────────────


describe('TimelineNotesPanel: notes', () => {
  let pinia: ReturnType<typeof createPinia>
  let store: ReturnType<typeof useTimelineStore>
  const save = () => BackendAPI.SaveNote as ReturnType<typeof vi.fn>
  const del = () => BackendAPI.DeleteNote as ReturnType<typeof vi.fn>
  const note = (Id: string, AbsoluteTime: number, NoteContents = Id): TimelineNote =>
    ({ Id, AbsoluteTime, NoteContents, NearestYear: Math.floor(AbsoluteTime), ConnectedItemId: '', TimelineId: 7, UpdatedAt: '' })
  const mountPanel = (ls: LayoutSettings | null = makeLayoutSettings()) =>
    mount(TimelineNotesPanel, { props: { layoutSettings: ls }, global: { plugins: [pinia] } })
  const contents = (w: ReturnType<typeof mountPanel>) => w.findAll('.note-content').map(n => n.text())

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    store = useTimelineStore()
    store.lodProfile = makeLodProfile()
    store.currentLodIndex = 3
    store.centerAbsoluteTime = 1000
    store.currentProject = { Id: 7 } as never
    store.notes = [note('early', 999), note('here', 1000), note('soon', 1000.25)]
    vi.clearAllMocks()
  })

  it('lists only the notes inside the data range, with the fraction after the year; without settings or a range, all of them', () => {
    const w = mountPanel()
    expect(contents(w)).toEqual(['here', 'soon'])
    // A note right on either edge of the range is in it.
    const half = makeLayoutSettings().TimelineDataRangeWidth / 2 / store.tickDistance * store.lodProfile.find(l => l.index === 3)!.stepFraction
    store.notes = [note('left', 1000 - half - 1e-6), note('from', 1000 - half), note('to', 1000 + half), note('right', 1000 + half + 1e-6)]
    expect(contents(mountPanel())).toEqual(['from', 'to'])
    store.notes = [note('early', 999), note('here', 1000), note('soon', 1000.25)]
    expect(w.findAll('.note-year').map(n => n.text())).toEqual(['1000', '1000 .25'])
    expect(contents(mountPanel(null))).toEqual(['early', 'here', 'soon'])
    expect(contents(mountPanel(makeLayoutSettings({ TimelineDataRangeWidth: 0 })))).toEqual(['early', 'here', 'soon'])
    store.notes = []
    expect(mountPanel().find('.notes-empty').text()).toBe('No notes in range')
  })

  it('Add Note saves the trimmed text at the centre of the screen and clears the box; blank adds nothing', async () => {
    const w = mountPanel()
    await w.find('.notes-add-btn').trigger('click')
    await w.find('.notes-textarea').setValue('   ')
    await w.find('.notes-add-btn').trigger('click')
    expect(save()).not.toHaveBeenCalled()

    store.centerAbsoluteTime = 1000.4
    await w.find('.notes-textarea').setValue('  The gate falls  ')
    await w.find('.notes-add-btn').trigger('click')
    await flushPromises()
    const [saved] = save().mock.calls[0]!
    expect(saved).toMatchObject({ NoteContents: 'The gate falls', TimelineId: 7, NearestYear: 1000, AbsoluteTime: 1000.4, ConnectedItemId: '' })
    expect(store.notes.map(n => n.Id)).toContain(saved.Id)
    expect((w.find('.notes-textarea').element as HTMLTextAreaElement).value).toBe('')

    await w.find('.notes-textarea').setValue('by keyboard')
    await w.find('.notes-textarea').trigger('keydown', { key: 'Enter', ctrlKey: true })
    expect(save().mock.calls[1]![0].NoteContents).toBe('by keyboard')
  })

  it('a note the backend will not save is taken back out and its text put back in the box', async () => {
    save().mockRejectedValueOnce(new Error('disk full'))
    const w = mountPanel()
    await w.find('.notes-textarea').setValue('lost?')
    await w.find('.notes-add-btn').trigger('click')
    await flushPromises()
    expect(store.notes.map(n => n.Id)).toEqual(['early', 'here', 'soon'])
    expect((w.find('.notes-textarea').element as HTMLTextAreaElement).value).toBe('lost?')
    expect(logError).toHaveBeenCalledWith('TimelineNotesPanel: Saving the note failed', expect.any(Error))
    expect(store.loadNotice).toEqual({ title: 'Saving the note failed', message: 'disk full' })
  })

  it('Edit opens the text in place; Save stores it trimmed, Cancel leaves it', async () => {
    const w = mountPanel()
    await w.findAll('.note-entry')[0]!.find('.note-action-btn').trigger('click')
    const box = w.find('.note-edit-textarea')
    expect((box.element as HTMLTextAreaElement).value).toBe('here')
    expect(w.findAll('.note-entry')[0]!.find('.note-actions').exists(), 'no actions while editing').toBe(false)
    await w.find('.note-cancel-btn').trigger('click')
    expect(w.find('.note-edit-textarea').exists()).toBe(false)
    expect(save()).not.toHaveBeenCalled()

    await w.findAll('.note-entry')[0]!.find('.note-action-btn').trigger('click')
    await w.find('.note-edit-textarea').setValue(' here, rewritten ')
    await w.find('.note-save-btn').trigger('click')
    await flushPromises()
    expect(save()).toHaveBeenCalledWith(expect.objectContaining({ Id: 'here', NoteContents: 'here, rewritten' }))
    expect(contents(w)).toEqual(['here, rewritten', 'soon'])
  })

  it('an edit the backend refuses stays open with the new text, and says so', async () => {
    save().mockRejectedValueOnce('locked')
    const w = mountPanel()
    await w.findAll('.note-entry')[1]!.find('.note-action-btn').trigger('click')
    await w.find('.note-edit-textarea').setValue('kept')
    await w.find('.note-save-btn').trigger('click')
    await flushPromises()
    expect((w.find('.note-edit-textarea').element as HTMLTextAreaElement).value).toBe('kept')
    expect(store.notes.find(n => n.Id === 'soon')!.NoteContents).toBe('soon')
    expect(store.loadNotice).toEqual({ title: 'Saving the note failed', message: 'locked' })
  })

  it('Trash deletes the note; one the backend will not delete stays, and says so', async () => {
    const w = mountPanel()
    await w.findAll('.note-entry')[0]!.find('.note-action-btn.danger').trigger('click')
    await flushPromises()
    expect(del()).toHaveBeenCalledWith('here')
    expect(contents(w)).toEqual(['soon'])

    del().mockRejectedValueOnce(new Error('busy'))
    await w.find('.note-action-btn.danger').trigger('click')
    await flushPromises()
    expect(contents(w)).toEqual(['soon'])
    expect(logError).toHaveBeenCalledWith('TimelineNotesPanel: Deleting the note failed', expect.any(Error))
    expect(store.loadNotice!.title).toBe('Deleting the note failed')
  })

  it('View shows the whole note over the page; the backdrop and Close shut it, a click inside does not', async () => {
    const w = mountPanel()
    const view = () => w.findAll('.note-entry')[1]!.findAll('.note-action-btn').find(b => b.text() === 'View')!
    await view().trigger('click')
    const modal = () => document.body.querySelector<HTMLElement>('.note-view-modal')
    expect(modal()!.querySelector('.note-view-year')!.textContent).toBe('1000 .25')
    expect(modal()!.querySelector('.note-view-content')!.textContent).toBe('soon')
    modal()!.click()
    await flushPromises()
    expect(modal()).not.toBeNull()
    document.body.querySelector<HTMLElement>('.note-view-backdrop')!.click()
    await flushPromises()
    expect(modal()).toBeNull()

    await view().trigger('click')
    document.body.querySelector<HTMLElement>('.note-view-close')!.click()
    await flushPromises()
    expect(modal()).toBeNull()
    w.unmount()
  })

  it('a reference timeline can view notes but not write, edit or trash them', () => {
    store.readOnly = true
    const w = mountPanel()
    expect(w.find('.notes-input-row').exists()).toBe(false)
    expect(w.findAll('.note-action-btn').map(b => b.text())).toEqual(['View', 'View'])
  })

  it('the settings colour the panel, with the app colours where they are blank', () => {
    const style = mountPanel(makeLayoutSettings({ NotesPanelAccentColor: '#123456', NotesPanelFontSize: 15 })).find('.notes-panel').attributes('style')
    expect(style).toContain('--np-accent: #123456')
    expect(style).toContain('--np-fs: 15px')
    expect(style).toContain('--np-bg: var(--app-bg)')
    expect(mountPanel(null).find('.notes-panel').attributes('style')).toContain('--np-fs: 13px')
  })
})

describe('TimelineNotesPanel: the panel fits its height', () => {
  let pinia: ReturnType<typeof createPinia>
  let resize: (h: number) => void

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    const store = useTimelineStore()
    store.lodProfile = makeLodProfile()
    store.currentLodIndex = 3
    store.centerAbsoluteTime = 1000
    store.notes = [{ Id: 'n', AbsoluteTime: 1000, NoteContents: 'n' } as TimelineNote]
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: (e: { contentRect: { height: number } }[]) => void) { resize = h => cb([{ contentRect: { height: h } }]) }
      observe() {}
      disconnect() {}
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('tall puts the year and Add beside the box; short drops them and says the shortcut', async () => {
    const w = mount(TimelineNotesPanel, { props: { layoutSettings: makeLayoutSettings() }, global: { plugins: [pinia] } })
    expect(w.find('.notes-input-meta').exists()).toBe(true)
    expect(w.find('.notes-tab').classes()).toContain('mode-tall')
    resize(200)
    await flushPromises()
    expect(w.find('.notes-input-meta').exists()).toBe(false)
    expect(w.find('.notes-tab').classes()).toContain('mode-short')
    expect(w.find('.notes-textarea').attributes('placeholder')).toMatch(/\+Enter to send$/)
    w.unmount()
  })

  it('tiny shows one button with the count, which opens the notes in a window; growing again closes it', async () => {
    const w = mount(TimelineNotesPanel, { props: { layoutSettings: makeLayoutSettings() }, global: { plugins: [pinia] }, attachTo: document.body })
    resize(100)
    await flushPromises()
    expect(w.find('.notes-open-btn').text()).toContain('Notes (1 in range)')
    expect(w.find('.notes-tab').isVisible()).toBe(false)

    await w.find('.notes-open-btn').trigger('click')
    await flushPromises()
    expect(document.querySelector('#notes-modal-body .note-content')!.textContent).toBe('n')

    resize(400)
    await flushPromises()
    expect(document.querySelector('#notes-modal-body')).toBeNull()
    expect(w.find('.notes-tab .note-content').text()).toBe('n')
    w.unmount()
  })
})

describe('TimelineNotesPanel: the distance tab', () => {
  let pinia: ReturnType<typeof createPinia>
  let store: ReturnType<typeof useTimelineStore>
  // 100 days: four 25-day months, 5-day weeks, two seasons.
  const YD = JSON.stringify({
    length: 100, months: 4, month_definition: { 0: { length: 25 }, 1: { length: 25 }, 2: { length: 25 }, 3: { length: 25 } },
    week_definition: { length: 5 }, seasons: 2, season_definition: { 0: {}, 1: {} },
  })

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    store = useTimelineStore()
    store.calendar = { YearDefinition: YD } as never
    store.setNotesDistanceTab('distance')
    vi.clearAllMocks()
  })

  const measure = async (dist: number, key = 'YEARS', specific = false) => {
    store.lodProfile = [{ index: 0, formatKey: key, stepFraction: 1 }] as LodLevel[]
    store.currentLodIndex = 0
    store.setDistanceFrom(0)
    store.setDistanceTo(dist)
    const w = mount(TimelineNotesPanel, { props: { layoutSettings: makeLayoutSettings() }, global: { plugins: [pinia] } })
    if (specific) await w.find('.dist-specificity input').setValue(true)
    const text = w.find('.dist-result-value').text()
    w.unmount()
    return text
  }

  it('reads the gap at the level on screen', async () => {
    expect(await measure(2500, 'MILLENNIA')).toBe('2 millenniums')
    expect(await measure(1000, 'MILLENNIA')).toBe('1 millennium')
    expect(await measure(150, 'CENTURIES')).toBe('1 century')
    expect(await measure(200, 'CENTURIES')).toBe('2 centuries')
    expect(await measure(25, 'DECADES')).toBe('2 decades')
    expect(await measure(0.5, 'QUARTERS')).toBe('2 quarters')
    expect(await measure(0.5, 'SEASONS')).toBe('1 season')
    expect(await measure(0.5, 'MONTHS')).toBe('2 months')
    expect(await measure(0.5, 'WEEKS')).toBe('10 weeks')
    expect(await measure(1, 'WEEKS'), 'a 100-day year of 5-day weeks has 20 of them').toBe('20 weeks')
    expect(await measure(0.5, 'DAYS')).toBe('50 days')
    expect(await measure(1.5, 'years')).toBe('1 year')
    expect(await measure(3, 'ERAS'), 'an unknown level counts years').toBe('3 years')
    expect(await measure(0)).toBe('Same point')
  })

  it('the specific breakdown counts the calendar own months, then weeks, then days only without months', async () => {
    expect(await measure(1.5, 'YEARS', true)).toBe('1 year, 2 months')
    expect(await measure(0.37, 'YEARS', true)).toBe('1 month, 2 weeks')
    expect(await measure(0.08, 'YEARS', true)).toBe('1 week, 3 days')
    expect(await measure(0.01, 'YEARS', true)).toBe('1 day')
    expect(await measure(2, 'YEARS', true)).toBe('2 years')
    expect(await measure(0.001, 'YEARS', true)).toBe('< 1 day')
  })

  it('each point clears alone, the tab clears both, and the hint shows until both are set', async () => {
    store.lodProfile = makeLodProfile()
    store.currentLodIndex = 3
    store.setDistanceFrom(10)
    store.setDistanceTo(20)
    const w = mount(TimelineNotesPanel, { props: { layoutSettings: makeLayoutSettings() }, global: { plugins: [pinia] } })
    expect(w.findAll('.dist-point').map(p => p.text())).toEqual(['10', '20'])
    await w.findAll('.dist-clear-btn')[1]!.trigger('click')
    expect(store.distanceTo).toBeNull()
    expect(w.find('.dist-hint').exists()).toBe(true)
    await w.find('.dist-clear-btn').trigger('click')
    expect(store.distanceFrom).toBeNull()
    expect(w.find('.dist-tab-clear').exists(), 'nothing left to clear').toBe(false)

    store.setDistanceFrom(5)
    store.setDistanceTo(6)
    await flushPromises()
    await w.find('.dist-tab-clear').trigger('click')
    expect([store.distanceFrom, store.distanceTo]).toEqual([null, null])
    expect(store.notesDistanceTab, 'the click does not switch tabs').toBe('distance')

    // The clear sits on the Distance tab; from the Notes tab it clears without opening Distance.
    store.setNotesDistanceTab('notes')
    store.setDistanceFrom(5)
    await flushPromises()
    await w.find('.dist-tab-clear').trigger('click')
    expect(store.distanceFrom).toBeNull()
    expect(store.notesDistanceTab).toBe('notes')
    w.unmount()
  })

  it('Show in timeline follows and sets the store', async () => {
    store.setShowMeasureInTimeline(true)
    const w = mount(TimelineNotesPanel, { props: { layoutSettings: makeLayoutSettings() }, global: { plugins: [pinia] } })
    const box = w.find('.dist-show-toggle input')
    expect((box.element as HTMLInputElement).checked).toBe(true)
    await box.setValue(false)
    expect(store.showMeasureInTimeline).toBe(false)
    w.unmount()
  })
})
