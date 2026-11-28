import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import type Konva from 'konva'
import { computed } from 'vue'

// Konva needs a real <canvas>; this records what was drawn instead.
type Node = { type: string; opts: Record<string, unknown>; handlers: Record<string, () => void>; children: Node[]; dash?: number[] }
vi.mock('konva', () => {
  const shape = (type: string) => function (this: Node, opts: Record<string, unknown> = {}) {
    Object.assign(this, { type, opts, handlers: {}, children: [] })
  }
  const proto = {
    on(this: Node, name: string, fn: () => void) { this.handlers[name] = fn },
    add(this: Node, ...n: Node[]) { this.children.push(...n) },
    dash(this: Node, d: number[]) { this.dash = d },
    stroke() {}, fill() {},
  }
  const classes = Object.fromEntries(['Rect', 'Line', 'Text', 'Circle', 'Group'].map(t => {
    const C = shape(t); Object.assign(C.prototype, proto); return [t, C]
  }))
  return { default: classes }
})
vi.mock('@/bridge/api', () => ({ logError: vi.fn(), BackendAPI: { SetMiscSetting: vi.fn(async () => null) } }))

import { useTimelineStore } from '@/stores/timelineStore'
import { useTimelineGrid } from '@/composables/useTimelineGrid'
import { initLayout } from '@/utils/layoutDefaults'
import type { HiddenRange, LayoutSettings, TimelineItem, TimelineNote } from '@/types/models'

function fakeLayer() {
  const layer = { nodes: [] as Node[], offset: 0, draws: 0,
    add: (...n: Node[]) => { layer.nodes.push(...n) },
    destroyChildren: () => { layer.nodes = [] },
    x: (v: number) => { layer.offset = v },
    batchDraw: () => { layer.draws++ },
  }
  return layer
}

describe('useTimelineGrid', () => {
  let store: ReturnType<typeof useTimelineStore>
  let layers: { grid: ReturnType<typeof fakeLayer>; boundary: ReturnType<typeof fakeLayer>; ui: ReturnType<typeof fakeLayer> }
  let ls: LayoutSettings
  let mini: boolean
  const viewport = { width: 1000, height: 400, centerTime: 2000, lodStepFraction: 1, tickDistance: 100 }
  const rangesChanged = vi.fn()

  const make = () => useTimelineGrid({
    viewport,
    layers: layers as unknown as { grid: Konva.Layer; boundary: Konva.Layer; ui: Konva.Layer },
    layoutSettings: () => ls,
    miniMode: () => mini,
    rangesChanged,
  })
  const texts = (name: string) => layers.grid.nodes.filter(n => n.opts.name === name).map(n => n.opts.text)
  const rects = (fill: string) => layers.grid.nodes.filter(n => n.type === 'Rect' && n.opts.fill === fill)
  const buttons = () => layers.grid.nodes.filter(n => n.type === 'Group')

  beforeEach(() => {
    setActivePinia(createPinia())
    store = useTimelineStore()
    store.lodProfile = [{ index: 0, formatKey: 'YEARS', stepFraction: 1 }, { index: 1, formatKey: 'MONTHS', stepFraction: 1 / 12 }]
    store.currentLodIndex = 0
    layers = { grid: fakeLayer(), boundary: fakeLayer(), ui: fakeLayer() }
    ls = initLayout(null)
    mini = false
    Object.assign(viewport, { width: 1000, height: 400, centerTime: 2000, lodStepFraction: 1, tickDistance: 100 })
    rangesChanged.mockClear()
  })

  describe('the ruler', () => {
    it('draws nothing before the settings load', () => {
      make().renderGrid(null)
      expect(layers.grid.nodes).toEqual([])
    })

    it('names each year tick across the view and the margin either side, the centre year under the now line', () => {
      make().renderGrid(ls)
      const years = texts('grid-label')
      expect(years).toContain('2000')
      expect(years).toContain('1991')   // 900 px left of centre: inside the 500 px margin
      expect(years).toContain('2009')
      const centre = layers.grid.nodes.find(n => n.opts.text === '2000')!
      expect(centre.opts.x).toBe(450)   // a 100 px box centred on x = 500
    })

    it('angled names start on their tick and lean 45°', () => {
      ls.TimelineTickMarkerTextAngled = true
      make().renderGrid(ls)
      const centre = layers.grid.nodes.find(n => n.opts.text === '2000')!
      expect([centre.opts.x, centre.opts.rotation]).toEqual([500, 45])
    })

    it('the second numbering mirrors each year above the axis only while it is switched on', () => {
      const grid = make()
      grid.renderGrid(ls)
      expect(texts('grid-label-era')).toEqual([])
      store.yearOffsetOn = true
      store.yearOffset = -1000
      grid.renderGrid(ls)
      expect(texts('grid-label-era')).toContain('1000')
    })

    it('a note gets a dot on the axis; one far off screen does not', () => {
      store.notes = [{ AbsoluteTime: 2001 }, { AbsoluteTime: 2100 }] as TimelineNote[]
      make().renderGrid(ls)
      const dots = layers.grid.nodes.filter(n => n.type === 'Circle')
      expect(dots.map(d => d.opts.x)).toEqual([600])
    })
  })

  describe('hidden ranges', () => {
    const range = { Id: 4, TimelineId: 1, StartYear: 2002, EndYear: 2050, Label: 'The long sleep' } as HiddenRange

    it('a folded range is a strip with its label and an open button; open, it is striped with a fold button', () => {
      store.hiddenRanges = [range]
      const grid = make()
      grid.renderGrid(ls)
      expect(layers.grid.nodes.some(n => n.opts.text === 'The long sleep')).toBe(true)
      expect(grid.getActiveRanges()).toEqual([range])
      expect(buttons()).toHaveLength(1)
      buttons()[0]!.handlers.click!()
      expect(grid.getActiveRanges()).toEqual([])
      expect(rangesChanged).toHaveBeenCalledTimes(1)
      const fold = buttons().find(b => b.children.some(c => c.opts.text === '⟨ collapse ⟩'))
      expect(fold).toBeTruthy()
      fold!.handlers.click!()
      expect(grid.getActiveRanges()).toEqual([range])
    })

    // The measure overlay is a template, so it only follows an opened range if this is reactive.
    // It was a plain Set: open a range and the dotted lines stayed where the folded one put them.
    it('opening a range is seen by anything computed from the active ranges', () => {
      store.hiddenRanges = [range]
      const grid = make()
      grid.renderGrid(ls)
      const folded = computed(() => grid.getActiveRanges().length)
      expect(folded.value).toBe(1)
      buttons()[0]!.handlers.click!()
      expect(folded.value).toBe(0)
    })

    it('an unnamed range is labelled by its years', () => {
      store.hiddenRanges = [{ ...range, Label: null }]
      make().renderGrid(ls)
      expect(layers.grid.nodes.some(n => n.opts.text === '2002 – 2050')).toBe(true)
    })
  })

  describe('flags', () => {
    it('draws the start and end flags with the ids the click handlers read, and tells the template where they are', () => {
      store.items = [{ Id: 's', TypeId: 8, AbsoluteStart: 1998 }, { Id: 'e', TypeId: 9, AbsoluteStart: 2003 }] as TimelineItem[]
      const grid = make()
      grid.renderGrid(ls)
      expect(layers.boundary.nodes.map(n => n.opts.id).filter(Boolean)).toEqual(['boundary-s', 'boundary-e'])
      expect([grid.boundaryStartPx.value, grid.boundaryEndPx.value]).toEqual([300, 800])
      store.items = []
      grid.renderGrid(ls)
      expect(layers.boundary.nodes).toEqual([])
      expect([grid.boundaryStartPx.value, grid.boundaryEndPx.value]).toEqual([null, null])
    })
  })

  describe('calendar bands', () => {
    it('paint seasons behind a years ruler when switched on, and nothing on the mini rail', () => {
      const grid = make()
      grid.renderGrid(ls)
      expect(rects(ls.TimelineCalendarOverlaySeasonColor)).toEqual([])
      ls.TimelineCalendarOverlayEnabled = true
      grid.renderGrid(ls)
      expect(rects(ls.TimelineCalendarOverlaySeasonColor).length).toBeGreaterThan(10)
      mini = true
      grid.renderGrid(ls)
      expect(rects(ls.TimelineCalendarOverlaySeasonColor)).toEqual([])
    })
  })

  describe('panning', () => {
    it('slides the drawn grid while it still covers the view and rebuilds it past 300 px', () => {
      const grid = make()
      grid.renderGrid(ls)
      grid.pan(120)
      grid.pan(120)
      expect([layers.grid.offset, layers.boundary.offset]).toEqual([240, 240])
      grid.pan(120)
      expect([layers.grid.offset, layers.boundary.offset]).toEqual([0, 0])
    })

    it('without performant panning every pan rebuilds', () => {
      store.performantPanning = false
      const grid = make()
      grid.pan(10)
      expect(layers.grid.offset).toBe(0)
      expect(texts('grid-label')).toContain('2000')
    })
  })

  describe('the fixed layer', () => {
    it('draws the now line in its style, its two labels, the data range and the axis, each as the settings say', () => {
      const grid = make()
      grid.renderUi(ls)
      expect(layers.ui.nodes.map(n => n.type)).toEqual(['Line', 'Text', 'Text', 'Rect', 'Line'])
      expect(layers.ui.nodes[0]!.dash).toEqual([5, 5])
      Object.assign(ls, { TimelineShowNowLine: false, TimelineShowNowLineText: false, TimelineIsDataRangeVisible: false })
      grid.renderUi(ls)
      expect(layers.ui.nodes.map(n => n.type)).toEqual(['Line'])   // the axis always stays
      grid.renderUi(null)
      expect(layers.ui.nodes).toEqual([])
    })
  })
})
