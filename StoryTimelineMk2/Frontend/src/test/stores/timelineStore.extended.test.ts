import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import { useTimelineStore } from '@/stores/timelineStore'
import type { HiddenRange, LayoutSettings, LodLevel } from '@/types/models'

// Silence console calls made inside the store
vi.spyOn(console, 'log').mockImplementation(() => {})
vi.spyOn(console, 'error').mockImplementation(() => {})

// Mock BackendAPI so loadTimelines() can be exercised without a real bridge
vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    request: vi.fn(),
    send: vi.fn(),
    LoadTimelineData: vi.fn(),
    GetFilterRules: vi.fn(),
    GetMiscSetting: vi.fn(),
    SetMiscSetting: vi.fn(),
    GetCharacterRelations: vi.fn(),
  },
}))

import { BackendAPI } from '@/bridge/api'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeHiddenRange(overrides: Partial<HiddenRange> = {}): HiddenRange {
  return {
    Id: 1,
    TimelineId: 1,
    StartYear: 100,
    EndYear: 200,
    Label: null,
    ...overrides,
  }
}

function makeLayoutSettings(overrides: Partial<LayoutSettings> = {}): LayoutSettings {
  return Object.assign({
    Id: 'ls_ext_test',
    Name: 'Extended Test',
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

describe('timelineStore (extended)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  // ── setHiddenRanges ──────────────────────────────────────────────────────

  describe('syncStories', () => {
    it('renames linked stories and drops the links to a deleted one', () => {
      const store = useTimelineStore()
      store.itemStoryMap = new Map([['i1', [
        { ItemId: 'i1', StoryId: 's1', StoryTitle: 'Old' },
        { ItemId: 'i1', StoryId: 'gone', StoryTitle: 'Gone' },
      ]]])
      store.allTimelineStories = [{ StoryId: 's1', StoryTitle: 'Old' }, { StoryId: 'gone', StoryTitle: 'Gone' }]
      store.syncStories([{ Id: 's1', Title: 'New' }])
      expect(store.itemStoryMap.get('i1')).toEqual([{ ItemId: 'i1', StoryId: 's1', StoryTitle: 'New' }])
      expect(store.allTimelineStories).toEqual([{ StoryId: 's1', StoryTitle: 'New' }])
    })
  })

  describe('syncTag / syncNote', () => {
    const link = (ItemId: string, TagId: number, TagName: string) => ({ ItemId, TagId, TagName })

    it('renames, merges without doubling, and deletes', () => {
      const store = useTimelineStore()
      store.itemTagMap = new Map([
        ['a', [link('a', 1, 'dragon'), link('a', 2, 'dragons')]],
        ['b', [link('b', 1, 'dragon')]],
      ])
      store.allTimelineTags = [{ TagId: 1, TagName: 'dragon' }, { TagId: 2, TagName: 'dragons' }]

      store.syncTag(2, { TagId: 2, TagName: 'wyrms' })   // rename
      expect(store.allTimelineTags.map(t => t.TagName)).toEqual(['dragon', 'wyrms'])

      store.syncTag(1, { TagId: 2, TagName: 'wyrms' })   // merge: a had both, keeps one
      expect(store.itemTagMap.get('a')).toEqual([link('a', 2, 'wyrms')])
      expect(store.itemTagMap.get('b')).toEqual([link('b', 2, 'wyrms')])
      expect(store.allTimelineTags).toEqual([{ TagId: 2, TagName: 'wyrms' }])

      store.syncTag(2, null)   // delete
      expect(store.itemTagMap.get('a')).toEqual([])
      expect(store.allTimelineTags).toEqual([])
    })

    it("adds or updates this timeline's notes, and ignores another timeline's", () => {
      const store = useTimelineStore()
      store.currentProject = { Id: 7 } as never
      const note = { Id: 'n', NoteContents: 'x', ConnectedItemId: '', TimelineId: 7, NearestYear: 1, AbsoluteTime: 1, UpdatedAt: '' }
      store.syncNote(note)
      store.syncNote({ ...note, NoteContents: 'y' })
      store.syncNote({ ...note, Id: 'other', TimelineId: 8 })
      expect(store.notes).toEqual([{ ...note, NoteContents: 'y' }])
    })
  })

  describe('setHiddenRanges', () => {
    it('sets hiddenRanges to the provided array', () => {
      const store = useTimelineStore()
      const ranges = [makeHiddenRange({ Id: 1 }), makeHiddenRange({ Id: 2, StartYear: 500, EndYear: 600 })]
      store.setHiddenRanges(ranges)
      expect(store.hiddenRanges).toHaveLength(2)
      expect(store.hiddenRanges[0].Id).toBe(1)
      expect(store.hiddenRanges[1].Id).toBe(2)
    })

    it('replaces any previous hidden ranges entirely', () => {
      const store = useTimelineStore()
      store.setHiddenRanges([makeHiddenRange({ Id: 1 })])
      store.setHiddenRanges([makeHiddenRange({ Id: 99, StartYear: 9000, EndYear: 9100 })])
      expect(store.hiddenRanges).toHaveLength(1)
      expect(store.hiddenRanges[0].Id).toBe(99)
    })

    it('accepts an empty array, clearing all ranges', () => {
      const store = useTimelineStore()
      store.setHiddenRanges([makeHiddenRange()])
      store.setHiddenRanges([])
      expect(store.hiddenRanges).toEqual([])
    })

    it('stores range Label when provided', () => {
      const store = useTimelineStore()
      store.setHiddenRanges([makeHiddenRange({ Label: 'Dark Age' })])
      expect(store.hiddenRanges[0].Label).toBe('Dark Age')
    })
  })

  // ── setLayoutSettings ────────────────────────────────────────────────────

  describe('setLayoutSettings', () => {
    it('updates store.layoutSettings to the provided value', () => {
      const store = useTimelineStore()
      const ls = makeLayoutSettings({ Id: 'ls_custom', Name: 'Custom' })
      store.setLayoutSettings(ls)
      expect(store.layoutSettings?.Id).toBe('ls_custom')
      expect(store.layoutSettings?.Name).toBe('Custom')
    })

    it('overwrites a previously set layoutSettings', () => {
      const store = useTimelineStore()
      store.setLayoutSettings(makeLayoutSettings({ Id: 'ls_first' }))
      store.setLayoutSettings(makeLayoutSettings({ Id: 'ls_second' }))
      expect(store.layoutSettings?.Id).toBe('ls_second')
    })

    it('copies all fields correctly', () => {
      const store = useTimelineStore()
      const ls = makeLayoutSettings({ TimelineTickDistance: 250 })
      store.setLayoutSettings(ls)
      expect(store.layoutSettings?.TimelineTickDistance).toBe(250)
    })
  })

  // ── setDistanceFrom ──────────────────────────────────────────────────────

  describe('setDistanceFrom', () => {
    it('sets distanceFrom to a positive number', () => {
      const store = useTimelineStore()
      store.setDistanceFrom(1234.5)
      expect(store.distanceFrom).toBe(1234.5)
    })

    it('sets distanceFrom to a negative number', () => {
      const store = useTimelineStore()
      store.setDistanceFrom(-500)
      expect(store.distanceFrom).toBe(-500)
    })

    it('sets distanceFrom to zero', () => {
      const store = useTimelineStore()
      store.setDistanceFrom(0)
      expect(store.distanceFrom).toBe(0)
    })

    it('sets distanceFrom to null', () => {
      const store = useTimelineStore()
      store.setDistanceFrom(1000)
      store.setDistanceFrom(null)
      expect(store.distanceFrom).toBeNull()
    })
  })

  // ── setDistanceTo ────────────────────────────────────────────────────────

  describe('setDistanceTo', () => {
    it('sets distanceTo to a positive number', () => {
      const store = useTimelineStore()
      store.setDistanceTo(9999)
      expect(store.distanceTo).toBe(9999)
    })

    it('sets distanceTo to null', () => {
      const store = useTimelineStore()
      store.setDistanceTo(2000)
      store.setDistanceTo(null)
      expect(store.distanceTo).toBeNull()
    })

    it('updating distanceTo does not affect distanceFrom', () => {
      const store = useTimelineStore()
      store.setDistanceFrom(1000)
      store.setDistanceTo(2000)
      expect(store.distanceFrom).toBe(1000)
    })
  })

  // ── setNotesDistanceTab ──────────────────────────────────────────────────

  describe('setNotesDistanceTab', () => {
    it('switches to "distance"', () => {
      const store = useTimelineStore()
      store.setNotesDistanceTab('distance')
      expect(store.notesDistanceTab).toBe('distance')
    })

    it('switches back to "notes" after being on "distance"', () => {
      const store = useTimelineStore()
      store.setNotesDistanceTab('distance')
      store.setNotesDistanceTab('notes')
      expect(store.notesDistanceTab).toBe('notes')
    })

    it('starts on "notes" by default', () => {
      const store = useTimelineStore()
      expect(store.notesDistanceTab).toBe('notes')
    })
  })

  // ── loadTimelines ────────────────────────────────────────────────────────

  describe('loadTimelines', () => {
    it('sets projects to the array from response.data', async () => {
      const store = useTimelineStore()
      const mockProjects = [
        { Id: 1, Title: 'Alpha', Author: '', Description: '', StartYear: 0, Color: null, CalendarId: 'c1' },
        { Id: 2, Title: 'Beta',  Author: '', Description: '', StartYear: 0, Color: null, CalendarId: 'c1' },
      ]
      ;(BackendAPI.request as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ data: mockProjects })

      await store.loadTimelines()

      // projects must be the ARRAY, not the container object
      expect(Array.isArray(store.projects)).toBe(true)
      expect(store.projects).toHaveLength(2)
      expect(store.projects[0].Id).toBe(1)
      expect(store.projects[1].Id).toBe(2)
    })

    it('sets projects to [] when response.data is undefined (null-safe)', async () => {
      const store = useTimelineStore()
      ;(BackendAPI.request as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null)

      await store.loadTimelines()

      expect(store.projects).toEqual([])
    })

    it('does NOT set projects to the entire response container object', async () => {
      const store = useTimelineStore()
      const container = { data: [{ Id: 5, Title: 'Test' }] }
      ;(BackendAPI.request as ReturnType<typeof vi.fn>).mockResolvedValueOnce(container)

      await store.loadTimelines()

      // If the store incorrectly assigned the container, projects would have a .data property
      expect((store.projects as unknown as { data?: unknown }).data).toBeUndefined()
    })

    it('keeps the item counts, and null when the backend sent none', async () => {
      const store = useTimelineStore()
      ;(BackendAPI.request as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ data: [], itemCounts: { 3: 12 } })
      await store.loadTimelines()
      expect(store.projectItemCounts).toEqual({ 3: 12 })

      ;(BackendAPI.request as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ data: [] })
      await store.loadTimelines()
      expect(store.projectItemCounts).toBeNull()
    })
  })

  // ── lodZoomIn ────────────────────────────────────────────────────────────

  describe('lodZoomIn (extended)', () => {
    it('increments currentLodIndex by 1', () => {
      const store = useTimelineStore()
      store.lodProfile = makeLodProfile()
      store.currentLodIndex = 3
      store.lodZoomIn()
      expect(store.currentLodIndex).toBe(4)
    })

    it('updates currentLodTitle to the new lod formatKey', () => {
      const store = useTimelineStore()
      store.lodProfile = makeLodProfile()
      store.currentLodIndex = 3 // YEARS
      store.lodZoomIn()
      expect(store.currentLodTitle).toBe('SEASONS')
    })

    it('does not exceed lodProfile.length - 1', () => {
      const store = useTimelineStore()
      store.lodProfile = makeLodProfile()
      store.currentLodIndex = 7 // already at max
      store.lodZoomIn()
      expect(store.currentLodIndex).toBe(7)
    })

    it('does nothing when lodProfile is empty', () => {
      const store = useTimelineStore()
      store.lodProfile = []
      const prevIndex = store.currentLodIndex
      store.lodZoomIn()
      expect(store.currentLodIndex).toBe(prevIndex)
    })
  })

  // ── lodZoomOut ───────────────────────────────────────────────────────────

  describe('lodZoomOut (extended)', () => {
    it('decrements currentLodIndex by 1', () => {
      const store = useTimelineStore()
      store.lodProfile = makeLodProfile()
      store.currentLodIndex = 3
      store.lodZoomOut()
      expect(store.currentLodIndex).toBe(2)
    })

    it('updates currentLodTitle to the new lod formatKey', () => {
      const store = useTimelineStore()
      store.lodProfile = makeLodProfile()
      store.currentLodIndex = 3 // YEARS → after zoom out → DECADES
      store.lodZoomOut()
      expect(store.currentLodTitle).toBe('DECADES')
    })

    it('does not go below 0', () => {
      const store = useTimelineStore()
      store.lodProfile = makeLodProfile()
      store.currentLodIndex = 0
      store.lodZoomOut()
      expect(store.currentLodIndex).toBe(0)
    })

    it('steps by rung order, not array order; from a rung not in the profile only zooming in moves, to the first', () => {
      const store = useTimelineStore()
      store.lodProfile = makeLodProfile().reverse()
      store.currentLodIndex = 2
      store.lodZoomOut()
      expect(store.currentLodIndex).toBe(1)
      store.currentLodIndex = 99
      store.lodZoomOut()
      expect(store.currentLodIndex).toBe(99)
      store.lodZoomIn()
      expect(store.currentLodIndex).toBe(0)
    })
  })

  // ── pastItems computed ───────────────────────────────────────────────────

  describe('pastItems computed', () => {
    it('returns items with Year strictly less than currentNowYear', () => {
      const store = useTimelineStore()
      store.setNowYear(1500)
      store.addItem({ Id: 'past', Year: 1499 } as any)
      store.addItem({ Id: 'present', Year: 1500 } as any)
      store.addItem({ Id: 'future', Year: 1501 } as any)
      const ids = store.pastItems.map(i => i.Id)
      expect(ids).toContain('past')
      expect(ids).not.toContain('present')
      expect(ids).not.toContain('future')
    })

    it('returns empty array when currentNowYear is less than all items', () => {
      const store = useTimelineStore()
      store.setNowYear(-1000)
      store.addItem({ Id: 'a', Year: 0 } as any)
      store.addItem({ Id: 'b', Year: 500 } as any)
      expect(store.pastItems).toHaveLength(0)
    })

    it('returns all items when currentNowYear exceeds all item Years', () => {
      const store = useTimelineStore()
      store.setNowYear(9999)
      store.addItem({ Id: 'a', Year: 0 } as any)
      store.addItem({ Id: 'b', Year: 1000 } as any)
      expect(store.pastItems).toHaveLength(2)
    })

    it('is reactive — updates when currentNowYear changes', () => {
      const store = useTimelineStore()
      store.addItem({ Id: 'a', Year: 500 } as any)
      store.setNowYear(0)
      expect(store.pastItems).toHaveLength(0)
      store.setNowYear(1000)
      expect(store.pastItems).toHaveLength(1)
    })
  })

  // ── futureItems computed ─────────────────────────────────────────────────

  describe('futureItems computed', () => {
    it('returns items with Year >= currentNowYear (inclusive at boundary)', () => {
      const store = useTimelineStore()
      store.setNowYear(1500)
      store.addItem({ Id: 'past', Year: 1499 } as any)
      store.addItem({ Id: 'now', Year: 1500 } as any)
      store.addItem({ Id: 'future', Year: 2000 } as any)
      const ids = store.futureItems.map(i => i.Id)
      expect(ids).toContain('now')
      expect(ids).toContain('future')
      expect(ids).not.toContain('past')
    })

    it('returns all items when currentNowYear is 0 and all items have Year >= 0', () => {
      const store = useTimelineStore()
      store.setNowYear(0)
      store.addItem({ Id: 'a', Year: 0 } as any)
      store.addItem({ Id: 'b', Year: 100 } as any)
      expect(store.futureItems).toHaveLength(2)
    })

    it('returns empty array when all items precede currentNowYear', () => {
      const store = useTimelineStore()
      store.setNowYear(9999)
      store.addItem({ Id: 'a', Year: 1000 } as any)
      expect(store.futureItems).toHaveLength(0)
    })

    it('is reactive — updates when currentNowYear changes', () => {
      const store = useTimelineStore()
      store.addItem({ Id: 'a', Year: 500 } as any)
      store.setNowYear(1000)
      expect(store.futureItems).toHaveLength(0)
      store.setNowYear(0)
      expect(store.futureItems).toHaveLength(1)
    })
  })

  // ── reference underlay (BL-66 step 2) ──────────────────────────────────────

  describe('loadReference / clearReference', () => {
    it('keeps the project and items (minus boundaries) with a zero shift, and does not touch the active state', async () => {
      const store = useTimelineStore()
      store.title = 'Active'
      ;(BackendAPI.LoadTimelineData as any).mockResolvedValueOnce({
        Project: { Id: 9, Title: 'Ref' },
        Items: [{ Id: 'a', TypeId: 2 }, { Id: 's', TypeId: 8 }, { Id: 'e', TypeId: 9 }],
      })
      await store.loadReference(9)
      expect(store.reference).toEqual({ project: { Id: 9, Title: 'Ref' }, items: [{ Id: 'a', TypeId: 2 }], shift: 0 })
      expect(store.title).toBe('Active')
      expect(store.items).toHaveLength(0)

      store.clearReference()
      expect(store.reference).toBeNull()
    })

    it('throws on an error reply so the caller can show it', async () => {
      const store = useTimelineStore()
      ;(BackendAPI.LoadTimelineData as any).mockResolvedValueOnce({ status: 'error', message: 'nope' })
      await expect(store.loadReference(9)).rejects.toThrow('nope')
      expect(store.reference).toBeNull()
    })
  })

  // ── where a timeline opens ──────────────────────────────────────────────────

  describe('the view a timeline opens on', () => {
    const lods = [
      { index: 2, formatKey: 'DECADES', stepFraction: 10 },
      { index: 3, formatKey: 'YEARS', stepFraction: 1 },
      { index: 4, formatKey: 'SEASONS', stepFraction: 0.25 },
    ]
    const at = (Id: string, TypeId: number, AbsoluteStart: number) => ({ Id, TypeId, AbsoluteStart })
    // An age and a period before anything happens, the boundaries, and three events.
    const story = [at('s', 8, 1000), at('age', 3, 1312), at('war', 2, 1320), at('a', 1, 1400), at('b', 1, 1450), at('c', 1, 1500), at('e', 9, 2000)]

    // Fake for every test here: a moved view arms a one-second save timer, and a real one would fire
    // in whichever test happens to be running a second later.
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    function serve(items: object[], lastView: string | null, extra: object = {}) {
      ;(BackendAPI.LoadTimelineData as any).mockResolvedValue({
        Project: { Id: 25, Title: 'T', Calendar: { LodProfile: { Profile: JSON.stringify(lods) } } },
        Items: items,
        ...extra,
      })
      ;(BackendAPI.GetMiscSetting as any).mockImplementation(async (key: string) => ({ value: key === 'last_view' ? lastView : null }))
    }

    it('opens where the timeline was left', async () => {
      const store = useTimelineStore()
      serve(story, '1455.5,4')
      await store.loadTimelineData(25)
      expect(store.centerAbsoluteTime).toBe(1455.5)
      expect(store.currentLodIndex).toBe(4)
      expect(store.currentLodTitle).toBe('SEASONS')
    })

    // A 1000 px canvas at the default 100 px a tick: five years either side at year level, fifty at decade level.

    it('opens a timeline never left before on its middle event, not on the age before it, zoomed out until its events are on screen', async () => {
      const store = useTimelineStore()
      store.setViewportWidth(1000)
      serve(story, null)
      await store.loadTimelineData(25)
      expect(store.centerAbsoluteTime).toBe(1450)
      expect(store.currentLodTitle).toBe('DECADES')
    })

    it('stays at year level when the events are close together, and never goes closer', async () => {
      const store = useTimelineStore()
      store.setViewportWidth(1000)
      serve([at('s', 8, 1000), at('a', 1, 1449), at('b', 1, 1450), at('c', 1, 1451), at('e', 9, 2000)], null)
      await store.loadTimelineData(25)
      expect(store.centerAbsoluteTime).toBe(1450)
      expect(store.currentLodTitle).toBe('YEARS')
    })

    it('takes the ages and periods when there are no events, as wide as it goes when they do not fit', async () => {
      const store = useTimelineStore()
      store.setViewportWidth(1000)
      serve([at('age', 3, 1312), at('x', 3, 1600), at('war', 2, 1320)], null)
      await store.loadTimelineData(25)
      expect(store.centerAbsoluteTime).toBe(1320)
      expect(store.currentLodTitle).toBe('DECADES')
    })

    it('drops a saved view past the furthest year, zoom included, and takes the first look', async () => {
      const store = useTimelineStore()
      store.setViewportWidth(1000)
      serve(story, '9999932800100000,3')   // the view a window froze on: 16 digits, at year level
      await store.loadTimelineData(25)
      expect(store.centerAbsoluteTime).toBe(1450)
      expect(store.currentLodTitle).toBe('DECADES')
    })

    it('keeps the zoom and the place on a reload', async () => {
      const store = useTimelineStore()
      serve(story, '1455.5,4')
      await store.loadTimelineData(25)
      store.currentLodIndex = 2
      store.centerAbsoluteTime = 1490
      await store.loadTimelineData(25)
      expect(store.currentLodIndex).toBe(2)
      expect(store.centerAbsoluteTime).toBe(1490)
    })

    it('saves the place a second after you stop moving', async () => {
      const store = useTimelineStore()
      serve(story, '1455.5,4')
      await store.loadTimelineData(25)
      store.centerAbsoluteTime = 1490
      await nextTick()
      vi.advanceTimersByTime(999)
      expect(BackendAPI.SetMiscSetting).not.toHaveBeenCalledWith('last_view', expect.anything(), 25)
      vi.advanceTimersByTime(1)
      expect(BackendAPI.SetMiscSetting).toHaveBeenCalledWith('last_view', '1490,4', 25)
    })

    it('opens a character window on their own events, and never saves its place', async () => {
      const store = useTimelineStore()
      store.characterFocusId = 'c1'
      serve(story, '1455.5,4', {
        Characters: [{ Id: 'c1', Name: 'Ada' }],
        ItemCharacters: [{ ItemId: 'a', CharacterId: 'c1' }],
      })
      ;(BackendAPI.GetCharacterRelations as any).mockResolvedValue({ Relations: [] })
      await store.loadTimelineData(25)
      expect(store.centerAbsoluteTime).toBe(1400)
      expect(store.currentLodIndex).toBe(3)
      store.centerAbsoluteTime = 1490
      await nextTick()
      vi.advanceTimersByTime(2000)
      expect(BackendAPI.SetMiscSetting).not.toHaveBeenCalledWith('last_view', expect.anything(), expect.anything())
    })
  })
})
