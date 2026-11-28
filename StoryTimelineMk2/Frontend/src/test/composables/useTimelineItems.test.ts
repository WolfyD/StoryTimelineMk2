import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { nextTick } from 'vue'

// Konva needs a real <canvas>; these record what was built, set and destroyed instead.
const konva = vi.hoisted(() => {
  type Attrs = Record<string, unknown>
  class Node {
    attrs: Attrs; children: Node[] = []; handlers: Record<string, (e?: unknown) => void> = {}
    parent: Node | null = null; destroyed = false
    constructor(opts: Attrs = {}) { this.attrs = { ...opts } }
    add(...n: Node[]) { for (const c of n) { c.parent = this; this.children.push(c) } return this }
    on(name: string, fn: (e?: unknown) => void) { this.handlers[name] = fn }
    destroy() {
      this.destroyed = true
      if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this)
    }
    destroyChildren() { for (const c of this.children) c.destroy() }
    hasChildren() { return this.children.length > 0 }
    batchDraw() {}
    getLayer() { return null }
  }
  for (const k of ['x', 'y', 'visible', 'opacity', 'listening', 'points', 'strokeWidth', 'radius', 'image']) {
    (Node.prototype as unknown as Record<string, unknown>)[k] = function (this: Node, v?: unknown) {
      if (v === undefined) return this.attrs[k]
      this.attrs[k] = v; return this
    }
  }
  const tweens: Attrs[] = []
  class Tween { constructor(public opts: Attrs) { tweens.push(opts) } play() {} destroy() {} }
  const fromURL: { url: string; cb: (img: Node) => void }[] = []
  class Image extends Node {
    static fromURL(url: string, cb: (img: Node) => void) { fromURL.push({ url, cb }) }
  }
  const Konva = {
    Node, Image, Tween,
    Layer: class extends Node {}, Group: class extends Node {}, Line: class extends Node {}, Circle: class extends Node {},
    Easings: { EaseOut: 'ease-out' },
  }
  return { Konva, Node, tweens, fromURL }
})
vi.mock('konva', () => ({ default: konva.Konva }))

type El = InstanceType<typeof konva.Node>
const nodes = vi.hoisted(() => ({ built: [] as { id: string; typeName: string; scale: number }[], placed: new Map<string, { x: number; y: number; endX: number }>(),
  minis: new Map<string, { kind: string; lane?: number; shown?: boolean; dot?: El; rect?: El; group?: El }>() }))
vi.mock('@/utils/timelineNodes', () => {
  const { Konva } = konva
  const portrait = (t: string) => t === 'Picture' || t === 'Character'
  return {
    KIN_SCALE: 0.6,
    isPortraitType: portrait,
    buildNode: vi.fn((id: string, typeName: string, _t: string, _c: string, stems: El, boxes: El, _ls: unknown, _st: boolean, _low: boolean, _hl: boolean, scale: number) => {
      nodes.built.push({ id, typeName, scale })
      const box = new Konva.Image({ id }), stem = new Konva.Line({ id }), label = new Konva.Line({ id })
      stems.add(stem); boxes.add(box, label)
      return { box, stem, label, fade: { not: 'a node' } }
    }),
    updateAbsolutePositions: vi.fn((els: { box: El }, _type: string, x: number, endX: number, y: number) => {
      nodes.placed.set(els.box.attrs.id as string, { x, y, endX })
    }),
    setNodeVisibility: vi.fn((els: { box: El }, v: boolean) => { els.box.attrs.visible = v }),
    buildMiniNode: vi.fn((id: string, typeName: string, _c: string, layer: El) => {
      let el
      if (typeName === 'Age' || typeName === 'Period') { const rect = new Konva.Line(); layer.add(rect); el = { kind: 'bar', rect } }
      else { const dot = new Konva.Circle(), group = new Konva.Group(); group.add(dot); layer.add(group); el = { kind: 'pin', group, dot } }
      nodes.minis.set(id, el)
      return el
    }),
    setMiniNodePosition: vi.fn((el: { lane?: number }, _t: string, _x: number, _e: number, lane: number) => { el.lane = lane }),
    setMiniNodeVisibility: vi.fn((el: { shown?: boolean }, v: boolean) => { el.shown = v }),
  }
})
vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: { GetItemForEdit: vi.fn(async () => ({ Pictures: [{ ThumbPath: 'C:/thumbs/p.png' }] })) },
}))

import { useTimelineStore } from '@/stores/timelineStore'
import { useTimelineItems, getAbsoluteEnd, getTitle, getTypeId } from '@/composables/useTimelineItems'
import { BackendAPI } from '@/bridge/api'
import { initLayout } from '@/utils/layoutDefaults'
import type { CharacterItem, HiddenRange, LayoutSettings, TimelineItem } from '@/types/models'

const item = (Id: string, Year: number, TypeId = 1, extra: Partial<TimelineItem> = {}) =>
  ({ Id, Year, AbsoluteStart: Year, TypeId, Title: Id, Color: '#123456', ...extra }) as TimelineItem

describe('useTimelineItems', () => {
  let store: ReturnType<typeof useTimelineStore>
  let ls: LayoutSettings
  let items: TimelineItem[]
  let mini: boolean
  let ranges: HiddenRange[]
  let dimmed: TimelineItem[]
  // x = 500 + (t - 2000) * 100, drawn within 400 px either side: years 1991–2009.
  const viewport = { width: 1000, height: 400, centerTime: 2000, lodStepFraction: 1, tickDistance: 100 }
  const deps = {
    syncLayers: vi.fn(), miniHover: vi.fn(), open: vi.fn(),
    tooltip: { show: vi.fn(), hide: vi.fn() },
  }
  const stage = {
    container: () => ({ getBoundingClientRect: () => ({ left: 10, top: 20 }) }),
    getPointerPosition: () => ({ x: 5, y: 6 }),
  }

  const make = () => useTimelineItems({
    viewport, stage: () => stage as never, timelineId: () => 7, items: () => items,
    miniMode: () => mini, activeRanges: () => ranges, ...deps,
  })
  const boxes = (t: ReturnType<typeof make>) => (t.layers.item.children[1] as unknown as El).children.filter(n => n instanceof konva.Konva.Image)
  const box = (t: ReturnType<typeof make>, id: string) => boxes(t).find(b => b.attrs.id === id)
  const bookmark = (t: ReturnType<typeof make>, id: string) =>
    (t.layers.item.children as unknown as El[]).find(g => g.children[0]?.attrs.id === `bookmark-${id}`)

  beforeEach(() => {
    setActivePinia(createPinia())
    store = useTimelineStore()
    store.currentLodIndex = 0
    ls = initLayout(null)
    items = []; mini = false; ranges = []; dimmed = []
    Object.defineProperty(store, 'dimmableItems', { get: () => dimmed, configurable: true })
    Object.assign(viewport, { width: 1000, height: 400, centerTime: 2000, lodStepFraction: 1, tickDistance: 100 })
    nodes.built.length = 0; nodes.placed.clear(); nodes.minis.clear()
    konva.tweens.length = 0; konva.fromURL.length = 0
    vi.clearAllMocks()
  })

  describe('the accessors', () => {
    it('fill the defaults a row left empty', () => {
      const bare = { Id: 'a', Year: 5 } as TimelineItem
      expect([getAbsoluteEnd(bare), getTitle(bare), getTypeId(bare)]).toEqual([5, 'Untitled', 1])
    })
  })

  describe('which items are drawn', () => {
    it('builds the items on screen and the margin, skips the rest, and counts what it drew', () => {
      items = [item('on', 2000), item('margin', 2008), item('off', 2050), item('left', 1900)]
      const t = make()
      t.renderWithDimming(ls)
      expect(nodes.built.map(b => b.id).sort()).toEqual(['margin', 'on'])
      expect(nodes.placed.get('on')!.x).toBe(500)
      expect(store.visibleItems).toBe(2)
    })

    it('draws nothing before the settings load', () => {
      items = [item('a', 2000)]
      make().renderWithDimming(null)
      expect(nodes.built).toEqual([])
    })

    it("skips an item the LOD mask hides at this zoom", () => {
      items = [item('a', 2000, 1, { LodVisibilityMask: 0b10 }), item('b', 2000)]
      make().renderWithDimming(ls)
      expect(nodes.built.map(b => b.id)).toEqual(['b'])
    })

    it('hides an item wholly inside a hidden range, and an already-built one goes invisible', () => {
      items = [item('a', 2000)]
      const t = make()
      t.renderWithDimming(ls)
      ranges = [{ StartYear: 1999, EndYear: 2001 } as HiddenRange]
      t.renderWithDimming(ls)
      expect(box(t, 'a')!.attrs.visible).toBe(false)
      expect(store.visibleItems).toBe(0)
    })

    it('never draws the start and end flags, and hides what lies outside them', () => {
      items = [item('start', 1995, 8), item('end', 2005, 9), item('in', 2000), item('before', 1993)]
      store.items = items
      make().renderWithDimming(ls)
      expect(nodes.built.map(b => b.id)).toEqual(['in'])
    })

    it('a node no longer on screen goes invisible', () => {
      items = [item('a', 2000)]
      const t = make()
      t.renderWithDimming(ls)
      viewport.centerTime = 3000
      t.renderWithDimming(ls)
      expect(box(t, 'a')!.attrs.visible).toBe(false)
    })

    it('falls back to the store list when the parent passes none', () => {
      store.items = [item('s', 2000)]
      useTimelineItems({ viewport, stage: () => null, timelineId: () => 7, items: () => null, miniMode: () => false, activeRanges: () => [], ...deps })
        .renderWithDimming(ls)
      expect(nodes.built.map(b => b.id)).toEqual(['s'])
    })
  })

  describe('the full-size nodes', () => {
    it('a dimmed item is drawn at a quarter and stops taking clicks', () => {
      items = [item('a', 2000)]
      dimmed = [item('d', 2001)]
      const t = make()
      t.renderWithDimming(ls)
      expect([box(t, 'd')!.attrs.opacity, box(t, 'd')!.attrs.listening]).toEqual([0.25, false])
      expect([box(t, 'a')!.attrs.opacity, box(t, 'a')!.attrs.listening]).toEqual([1, true])
    })

    it('an edited item (a new object for the same id) is rebuilt, its old node destroyed', () => {
      items = [item('a', 2000)]
      const t = make()
      t.renderWithDimming(ls)
      const old = box(t, 'a')!
      t.renderWithDimming(ls)
      expect(nodes.built).toHaveLength(1)   // the same object: kept
      items = [item('a', 2000, 1, { Title: 'renamed' })]
      t.renderWithDimming(ls)
      expect(nodes.built).toHaveLength(2)
      expect(old.destroyed).toBe(true)
    })

    it('places an item on its persisted side: above the axis for 1, below for 2', () => {
      items = [item('up', 2000, 1, { Placement: 1 }), item('down', 2003, 1, { Placement: 2 })]
      make().renderWithDimming(ls)
      expect(nodes.placed.get('up')!.y).toBeLessThan(200)
      expect(nodes.placed.get('down')!.y).toBeGreaterThan(200)
    })

    it('an age sits in the centre band and runs to its end', () => {
      items = [item('age', 1998, 3, { AbsoluteEnd: 2002 })]
      make().renderWithDimming(ls)
      expect(nodes.placed.get('age')).toEqual({ x: 300, endX: 700, y: 200 - ls.TimelineAgeHeight / 2 })
    })

    it('a relative of the character in focus draws small', () => {
      items = [item('kin', 2000)]
      store.focusKinItemIds = new Set(['kin'])
      const t = make()
      t.renderWithDimming(ls)
      expect(nodes.built[0].scale).toBe(0.6)
      expect(box(t, 'kin')!.attrs.opacity).toBe(0.8)
    })

    it('an age or period names itself in a tooltip on hover', () => {
      items = [item('age', 1998, 3, { AbsoluteEnd: 2002, Title: 'The Long Age' })]
      const t = make()
      t.renderWithDimming(ls)
      box(t, 'age')!.handlers.mouseenter()
      expect(deps.tooltip.show).toHaveBeenCalledWith('The Long Age', 5, 6)
      box(t, 'age')!.handlers.mouseleave()
      expect(deps.tooltip.hide).toHaveBeenCalled()
    })
  })

  describe('bookmarks', () => {
    it('draw a dashed full-height line named bookmark-<id>, dimmed with the rest', () => {
      items = [item('bm', 2000, 6)]
      dimmed = []
      const t = make()
      t.renderWithDimming(ls)
      const g = bookmark(t, 'bm')!
      expect(g.children[0].attrs.dash).toEqual([10, 6])
      expect(g.children[0].attrs.points).toEqual([0, 0, 0, 400])
      expect([g.attrs.x, g.attrs.visible]).toEqual([500, true])
      expect(nodes.built).toEqual([])   // not a box
    })

    it('go invisible off screen and in the mini rail', () => {
      items = [item('bm', 2000, 6)]
      const t = make()
      t.renderWithDimming(ls)
      mini = true
      t.renderWithDimming(ls)
      expect(bookmark(t, 'bm')!.attrs.visible).toBe(false)
    })
  })


  describe('the mini rail', () => {
    beforeEach(() => { mini = true })

    it('stacks pins that share a start, and keeps their lanes across renders', () => {
      items = [item('a', 2000), item('b', 2000), item('c', 2001)]
      const t = make()
      t.renderWithDimming(ls)
      const lanes = () => ['a', 'b', 'c'].map(id => nodes.minis.get(id)!.lane)
      expect(lanes()).toEqual([0, 1, 0])
      items = [items[1], items[2]]   // a goes; b keeps its lane rather than dropping into a's
      t.renderWithDimming(ls)
      expect(nodes.minis.get('b')!.lane).toBe(1)
      expect(nodes.minis.get('a')!.shown).toBe(false)
      expect(nodes.built).toEqual([])   // no full-size nodes in the rail
    })

    it('stacks overlapping periods, lets touching ones share a row, and keeps every age on row 0', () => {
      items = [
        item('p1', 1995, 2, { AbsoluteEnd: 2000 }), item('p2', 1998, 2, { AbsoluteEnd: 2003 }),
        item('p3', 2000, 2, { AbsoluteEnd: 2004 }),
        item('g1', 1995, 3, { AbsoluteEnd: 2005 }), item('g2', 1996, 3, { AbsoluteEnd: 2005 }),
      ]
      make().renderWithDimming(ls)
      expect(['p1', 'p2', 'p3', 'g1', 'g2'].map(id => nodes.minis.get(id)!.lane)).toEqual([0, 1, 0, 0, 0])
    })

    it('a click views the item, a Shift+click edits it, and hover reports where to show the card', () => {
      items = [item('a', 2000)]
      make().renderWithDimming(ls)
      const dot = nodes.minis.get('a')!.dot!
      dot.handlers.click({ evt: { shiftKey: false } })
      dot.handlers.click({ evt: { shiftKey: true } })
      expect(deps.open.mock.calls).toEqual([['a', false], ['a', true]])
      dot.handlers.mouseenter()
      expect(deps.miniHover).toHaveBeenCalledWith({ item: items[0], x: 15, y: 26 })
      dot.handlers.mouseleave()
      expect(deps.miniHover).toHaveBeenLastCalledWith(null)
    })

    it('resetMini destroys the rail so the next render builds it again', () => {
      items = [item('a', 2000)]
      const t = make()
      t.renderWithDimming(ls)
      const first = nodes.minis.get('a')!
      t.resetMini()
      expect(first.group!.destroyed).toBe(true)
      t.renderWithDimming(ls)
      expect(nodes.minis.get('a')).not.toBe(first)
    })
  })

  describe('the BL-15 lifeline', () => {
    const life = (t: ReturnType<typeof make>) => t.layers.lifeline.children[0]
    const focus = (c: Partial<CharacterItem>) => { store.characterFocus = { Color: '#ff0000', ...c } as CharacterItem }

    it('waves from birth to death in the character colour, solid when both are dated', () => {
      focus({ BirthYear: 1998, DeathYear: 2002, AbsoluteStart: 1998, AbsoluteEnd: 2002 })
      const t = make()
      t.renderWithDimming(ls)
      const pts = life(t).attrs.points as number[]
      expect([pts[0], pts[pts.length - 2]]).toEqual([300, 700])
      expect([life(t).attrs.stroke, life(t).attrs.dash]).toEqual(['#ff0000', []])
    })

    it('an unknown death runs off the right edge dashed', () => {
      focus({ BirthYear: 1998, DeathYear: null, AbsoluteStart: 1998 })
      const t = make()
      t.renderWithDimming(ls)
      const pts = life(t).attrs.points as number[]
      expect(pts[pts.length - 2]).toBe(1007)
      expect(life(t).attrs.dash).toEqual([10, 6])
    })

    it('is not drawn without a character in focus, in the mini rail, or wholly off screen', () => {
      const t = make()
      t.renderWithDimming(ls)
      expect(t.layers.lifeline.children).toEqual([])
      focus({ BirthYear: 1900, DeathYear: 1950, AbsoluteStart: 1900, AbsoluteEnd: 1950 })
      t.renderWithDimming(ls)
      expect(t.layers.lifeline.children).toEqual([])
      focus({ BirthYear: 1998, DeathYear: 2002 })
      mini = true
      t.renderWithDimming(ls)
      expect(t.layers.lifeline.children).toEqual([])
    })

    it('an age in an appearances window thins to a backdrop', () => {
      focus({ BirthYear: 1998, DeathYear: 2002 })
      items = [item('age', 1998, 3, { AbsoluteEnd: 2002 })]
      const t = make()
      t.renderWithDimming(ls)
      expect(box(t, 'age')!.attrs.opacity).toBe(0.55)
    })
  })

  describe('the BL-66 reference underlay', () => {
    it('ghosts the other timeline under ref:<id>, shifted, with a tooltip that names it', () => {
      ref([item('r', 1995), item('bm', 2000, 6)], 5)
      const t = make()
      t.renderWithDimming(ls)
      expect(nodes.built.map(b => b.id)).toEqual(['ref:r'])
      expect(nodes.placed.get('ref:r')!.x).toBe(500)
      const ghost = (t.layers.reference.children[1] as unknown as El).children[0]
      ghost.handlers.mouseenter()
      expect(deps.tooltip.show).toHaveBeenCalledWith('r — Other (reference · Alt+click to view)', 5, 6)
    })

    it('slits only the stretch where a ghost age hides behind a real one', () => {
      items = [item('age', 1998, 3, { AbsoluteEnd: 2002 })]
      ref([item('ghost', 1999, 3, { AbsoluteEnd: 2005 }), item('clear', 2003, 3, { AbsoluteEnd: 2006 })])
      const t = make()
      t.renderWithDimming(ls)
      const slits = (t.layers.refStripe.children[0] as unknown as El).children
      expect(slits).toHaveLength(1)
      expect([slits[0].attrs.x, slits[0].attrs.clipWidth]).toEqual([400, 300])
    })

    it('a new reference rebuilds the ghosts; none, or the mini rail, draws none', () => {
      ref([item('r', 2000)])
      const t = make()
      t.renderWithDimming(ls)
      ref([item('r', 2000)])
      t.renderWithDimming(ls)
      expect(nodes.built.map(b => b.id)).toEqual(['ref:r', 'ref:r'])
      store.reference = null
      t.renderWithDimming(ls)
      expect((t.layers.reference.children[1] as unknown as El).children).toEqual([])
      ref([item('r2', 2000)])
      mini = true
      t.renderWithDimming(ls)
      expect(nodes.built.map(b => b.id)).not.toContain('ref:r2')
    })
  })

  describe('the caches', () => {
    it('evictNode destroys every node built for an item, and the next render builds it again', () => {
      items = [item('a', 2000)]
      const t = make()
      t.renderWithDimming(ls)
      const old = box(t, 'a')!
      t.evictNode('a')
      expect(old.destroyed).toBe(true)
      expect(boxes(t)).toEqual([])
      t.renderWithDimming(ls)
      expect(nodes.built).toHaveLength(2)
    })

    it('resetNodes clears the items, bookmarks and ghosts for new layout settings', () => {
      items = [item('a', 2000), item('bm', 2001, 6)]
      ref([item('r', 2000)])
      const t = make()
      t.renderWithDimming(ls)
      t.resetNodes()
      expect(boxes(t)).toEqual([])
      expect(bookmark(t, 'bm')).toBeUndefined()
      expect((t.layers.reference.children[1] as unknown as El).children).toEqual([])
      t.renderWithDimming(ls)
      expect(nodes.built.map(b => b.id).sort()).toEqual(['a', 'a', 'ref:r', 'ref:r'])
    })

    it('dispose drops the caches, so nothing is reused afterwards', () => {
      items = [item('a', 2000)]
      const t = make()
      t.renderWithDimming(ls)
      t.dispose()
      t.renderWithDimming(ls)
      expect(nodes.built).toHaveLength(2)
    })
  })

  describe('the pulse from the data panel', () => {
    it('glows a full-size box with a wide blur', async () => {
      items = [item('a', 2000)]
      make().renderWithDimming(ls)
      store.pulseItemId = 'a'
      await nextTick()
      expect(konva.tweens[0].shadowBlur).toBe(32)
    })

    it('a mini pin glows narrower, and an unknown id does nothing', async () => {
      mini = true
      items = [item('a', 2000)]
      make().renderWithDimming(ls)
      store.pulseItemId = 'nope'
      await nextTick()
      expect(konva.tweens).toEqual([])
      store.pulseItemId = 'a'
      await nextTick()
      expect(konva.tweens[0].shadowBlur).toBe(12)
    })
  })

  describe('picture thumbnails', () => {
    it('a picture asks the bridge for its thumbnail once and paints it onto the box', async () => {
      items = [item('p', 2000, 4)]
      const t = make()
      t.renderWithDimming(ls)
      t.renderWithDimming(ls)
      expect(BackendAPI.GetItemForEdit).toHaveBeenCalledTimes(1)
      expect(BackendAPI.GetItemForEdit).toHaveBeenCalledWith(7, 'p', 4)
      await vi.waitFor(() => expect(konva.fromURL).toHaveLength(1))
      const html = { src: 'thumb' }
      const loaded = new konva.Konva.Image({ image: html })
      konva.fromURL[0].cb(loaded)
      expect(box(t, 'p')!.attrs.image).toBe(html)
      expect(loaded.destroyed).toBe(true)
    })

    it('an edit while the thumbnail is still loading asks once, and the rebuilt box gets the picture', async () => {
      items = [item('p', 2000, 4)]
      const t = make()
      t.renderWithDimming(ls)
      items = [item('p', 2000, 4, { Title: 'renamed' })]
      t.renderWithDimming(ls)
      expect(BackendAPI.GetItemForEdit).toHaveBeenCalledTimes(1)
      await vi.waitFor(() => expect(konva.fromURL).toHaveLength(1))
      const html = { src: 'thumb' }
      konva.fromURL[0].cb(new konva.Konva.Image({ image: html }))
      expect(box(t, 'p')!.attrs.image).toBe(html)
    })

    it('a picture with no thumbnail stays blank', async () => {
      vi.mocked(BackendAPI.GetItemForEdit).mockResolvedValueOnce({ Pictures: [] } as never)
      items = [item('p', 2000, 4)]
      make().renderWithDimming(ls)
      await Promise.resolve(); await Promise.resolve()
      expect(konva.fromURL).toEqual([])
    })
  })

  function ref(refItems: TimelineItem[], shift = 0) {
    store.reference = { project: { Title: 'Other' }, items: refItems, shift } as never
  }
})
