import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('@/bridge/api', () => ({ logError: vi.fn(), BackendAPI: {} }))

import TimelineOverlays, { type CursorState, type TooltipState } from '@/components/TimelineOverlays.vue'
import { useTimelineStore } from '@/stores/timelineStore'
import { initLayout } from '@/utils/layoutDefaults'
import { getXFromTime } from '@/utils/timelineLayout'
import type { HiddenRange, LayoutSettings } from '@/types/models'

const viewport = { width: 1000, height: 400, centerTime: 2000, lodStepFraction: 1, tickDistance: 100 }
const hidden: CursorState = { visible: false, x: 0, lineY0: 0, lineY1: 0, labelRight: true, labelY: 0, labelText: '', fracText: '' }
const noTip: TooltipState = { visible: false, text: '', x: 0, y: 0 }

describe('TimelineOverlays', () => {
  let store: ReturnType<typeof useTimelineStore>
  let ls: LayoutSettings

  beforeEach(() => {
    setActivePinia(createPinia())
    store = useTimelineStore()
    ls = initLayout(null)
  })

  const make = (over: Partial<{ layoutSettings: LayoutSettings | null; ranges: HiddenRange[]; boundaryStartPx: number | null; boundaryEndPx: number | null; cursor: CursorState; tooltip: TooltipState }> = {}) =>
    mount(TimelineOverlays, {
      props: { layoutSettings: ls, viewport, ranges: [], boundaryStartPx: null, boundaryEndPx: null, cursor: hidden, tooltip: noTip, ...over },
    })

  describe('the blur past the flags', () => {
    it('covers up to the start flag and from the end flag on', () => {
      const blurs = make({ boundaryStartPx: 120, boundaryEndPx: 800 }).findAll('.boundary-blur')
      expect(blurs.map(b => b.attributes('style'))).toEqual(['width: 120px;', 'left: 800px; right: 0px;'])
    })

    it('none without flags, or with the start flag at or past the left edge', () => {
      expect(make().findAll('.boundary-blur')).toHaveLength(0)
      expect(make({ boundaryStartPx: 0 }).findAll('.boundary-blur')).toHaveLength(0)
    })
  })

  describe('the hover line', () => {
    const at = { ...hidden, visible: true, x: 300, lineY0: 0, lineY1: 200, labelY: 8, labelText: '2000', fracText: ' ½' }

    it('runs down the half the pointer is in, in the settings style, with its date beside it', () => {
      Object.assign(ls, { TimelineHoverLineWidth: 2, TimelineHoverLineStyle: 'dashed', TimelineHoverLineColor: 'red' })
      const w = make({ cursor: at })
      const style = w.get('.cursor-line').attributes('style')
      expect(style).toContain('left: 300px')
      expect(style).toContain('height: 200px')
      expect(style).toContain('border-left-width: 2px; border-left-style: dashed; border-left-color: red')
      expect(w.get('.cursor-label').text()).toBe('2000 ½')
      expect(w.get('.cursor-frac').text()).toBe('½')
      expect(w.get('.cursor-label').attributes('style')).toContain('translateX(8px)')
    })

    it('the date flips to the left near the right edge', () => {
      const w = make({ cursor: { ...at, labelRight: false } })
      expect(w.get('.cursor-label').attributes('style')).toContain('translateX(calc(-100% - 8px))')
    })

    it('is gone when hidden or switched off in the settings', () => {
      expect(make().find('.cursor-line').exists()).toBe(false)
      ls.TimelineShowHoverLine = false
      expect(make({ cursor: at }).find('.cursor-line').exists()).toBe(false)
    })
  })

  it('the tooltip shows its text where it was put', () => {
    const w = make({ tooltip: { visible: true, text: 'The Long Age', x: 40, y: 12 } })
    expect(w.get('.canvas-tooltip').text()).toBe('The Long Age')
    expect(w.get('.canvas-tooltip').attributes('style')).toBe('left: 40px; top: 12px;')
    expect(make().find('.canvas-tooltip').exists()).toBe(false)
  })

  describe('the distance bracket', () => {
    const lines = (w: ReturnType<typeof make>) => w.findAll('line').map(l => [l.attributes('x1'), l.attributes('x2')])

    it('a line up from each point, joined along the top, in the settings colour', () => {
      store.showMeasureInTimeline = true
      store.setDistanceFrom(1999); store.setDistanceTo(2002)
      ls.MeasureLineColor = '#abcdef'
      const w = make()
      expect(lines(w)).toEqual([['400', '400'], ['700', '700'], ['400', '700']])
      expect(w.get('line').attributes('stroke')).toBe('#abcdef')
    })

    it('one point is one line; switched off, or before the settings load, none', () => {
      store.showMeasureInTimeline = true
      store.setDistanceFrom(1999)
      expect(lines(make())).toEqual([['400', '400']])
      expect(make({ layoutSettings: null }).find('svg').exists()).toBe(false)
      store.showMeasureInTimeline = false
      expect(make().find('svg').exists()).toBe(false)
    })

    // It used every hidden range, opened or not: open one between the centre and a point and the
    // line stayed where the folded range put it, away from the item it was measured from.
    it('is placed with the folded ranges it is given, so an opened range moves it with the items', () => {
      store.showMeasureInTimeline = true
      store.hiddenRanges = [{ Id: 1, TimelineId: 1, StartYear: 2002, EndYear: 2050, Label: null } as HiddenRange]
      store.setDistanceFrom(2060)
      const opened = make({ ranges: [] })
      const folded = make({ ranges: store.hiddenRanges })
      const x = (r: HiddenRange[]) => String(getXFromTime(2060, 2000, 1, 1000, 100, r))
      expect(lines(opened)[0]![0]).toBe(x([]))
      expect(lines(folded)[0]![0]).toBe(x(store.hiddenRanges))
      expect(x([])).not.toBe(x(store.hiddenRanges))
    })
  })
})
