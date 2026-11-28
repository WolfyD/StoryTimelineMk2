import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useTimelineStore } from '@/stores/timelineStore'
import { useTimelineNavigation } from '@/composables/useTimelineNavigation'
import type { HiddenRange } from '@/types/models'
import type Konva from 'konva'

type Handler = (e: { evt: Record<string, unknown> }) => void

/** Enough of a Konva stage for the gestures: named handlers and a container at x = 0. */
function fakeStage() {
  const handlers: Record<string, Handler[]> = {}
  return {
    on: (name: string, fn: Handler) => { (handlers[name] ??= []).push(fn) },
    container: () => ({ getBoundingClientRect: () => ({ left: 0 }) }),
    fire: (name: string, evt: Record<string, unknown>) => handlers[name]?.forEach(fn => fn({ evt: { preventDefault: () => {}, ...evt } })),
  }
}

describe('useTimelineNavigation', () => {
  let store: ReturnType<typeof useTimelineStore>
  let frames: Map<number, FrameRequestCallback>
  let clock: number
  let alive: boolean
  let ranges: HiddenRange[]
  const viewport = { width: 1000, centerTime: 2000, lodStepFraction: 1, tickDistance: 100 }
  const redraw = vi.fn()
  const panned = vi.fn()

  /** Runs the frames queued so far at time `at`. */
  const runFrames = (at: number) => {
    clock = at
    const now = [...frames]
    frames.clear()
    for (const [, cb] of now) cb(at)
  }

  const make = (bounds: [number, number] = [-Infinity, Infinity]) => useTimelineNavigation({
    viewport,
    activeRanges: () => ranges,
    clamp: t => Math.max(bounds[0], Math.min(bounds[1], t)),
    alive: () => alive,
    redraw,
    panned,
  })

  beforeEach(() => {
    setActivePinia(createPinia())
    store = useTimelineStore()
    Object.assign(viewport, { width: 1000, centerTime: 2000, lodStepFraction: 1, tickDistance: 100 })
    alive = true
    ranges = []
    clock = 0
    frames = new Map()
    let id = 0
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++id, cb); return id })
    vi.stubGlobal('cancelAnimationFrame', (n: number) => frames.delete(n))
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    redraw.mockClear()
    panned.mockClear()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  describe('jumps', () => {
    it('a jump lands inside the flags, draws, and tells the store the centre and the year it is in', () => {
      const nav = make([0, 3000])
      nav.jumpToYear(5000)
      expect(viewport.centerTime).toBe(3000)
      expect(redraw).toHaveBeenCalledTimes(1)
      expect([store.centerAbsoluteTime, store.currentNowYear]).toEqual([3000, 3000])
    })

    it('a jump to the middle of a year before zero reports that year, not the one after it', () => {
      make().jumpToYear(-40.5)
      expect(store.currentNowYear).toBe(-41)
    })

    it('before the stage exists, or after it is gone, a jump moves the view without drawing', () => {
      alive = false
      make().jumpToYear(1500)
      expect(redraw).not.toHaveBeenCalled()
      expect(store.currentNowYear).toBe(1500)
    })

    it('an animated jump eases there over the frames and lands exactly on the target', () => {
      make().animateJumpToYear(3000, 600)
      runFrames(300)
      expect(viewport.centerTime).toBeGreaterThan(2500)   // ease-out: well past half way at half time
      expect(viewport.centerTime).toBeLessThan(3000)
      runFrames(600)
      expect(viewport.centerTime).toBe(3000)
      expect(frames.size).toBe(0)
      expect(store.centerAbsoluteTime).toBe(3000)
    })

    it('an animated jump past the end flag leaves the store on the flag, not on the year asked for', () => {
      // Regression: the last frame set the now year to the unclamped target.
      make([0, 2500]).animateJumpToYear(9000, 600)
      runFrames(600)
      expect(viewport.centerTime).toBe(2500)
      expect(store.currentNowYear).toBe(2500)
    })

    it('a zero-length animation lands on its first frame rather than dividing by nothing', () => {
      make().animateJumpToYear(2100, 0)
      runFrames(0)
      expect(viewport.centerTime).toBe(2100)
    })

    it('a second animated jump replaces the first; a frame that arrives after unmount draws nothing', () => {
      const nav = make()
      nav.animateJumpToYear(3000)
      nav.animateJumpToYear(1000)
      expect(frames.size).toBe(1)
      alive = false
      runFrames(100)
      expect(redraw).not.toHaveBeenCalled()
      expect(frames.size).toBe(0)
    })

    it('low resource mode jumps at once, with no frames', () => {
      store.lowResourceMode = true
      make().animateJumpToYear(2500)
      expect(frames.size).toBe(0)
      expect(viewport.centerTime).toBe(2500)
    })
  })

  describe('steps and pans', () => {
    it('a tick step goes to the next tick and over a hidden range', () => {
      ranges = [{ Id: 1, StartYear: 2000.5, EndYear: 2010 } as HiddenRange]
      const nav = make()
      nav.stepTick(false)
      expect(viewport.centerTime).toBe(1999)
      nav.stepTick(true)
      expect(viewport.centerTime).toBe(2000)   // the range's edge is not inside it
      nav.stepTick(true)
      expect(viewport.centerTime).toBe(2011)   // 2001 is: on to the first tick past 2010
      viewport.lodStepFraction = 0.25
      nav.stepTick(false)
      expect(viewport.centerTime).toBe(2010.75)
    })

    it('a pan moves the centre against the drag by ticks of the rung, clamps, and lets the canvas draw', () => {
      const nav = make([0, 2001])
      nav.applyPan(-50)                       // dragged left half a tick: the view moves forward
      expect(viewport.centerTime).toBe(2000.5)
      nav.applyPan(-500)
      expect(viewport.centerTime).toBe(2001)
      expect(panned.mock.calls).toEqual([[-50], [-500]])
    })

    it('a pan tells the store its centre at most ten times a second, but the year every time it changes', () => {
      const nav = make()
      clock = 1000
      nav.applyPan(-100)
      expect(store.centerAbsoluteTime).toBe(2001)
      clock = 1050
      nav.applyPan(-100)
      expect(store.centerAbsoluteTime).toBe(2001)
      expect(store.currentNowYear).toBe(2002)
      clock = 1200
      nav.applyPan(-100)
      expect(store.centerAbsoluteTime).toBe(2003)
    })
  })

  describe('pointer gestures', () => {
    const move = (clientX: number) => window.dispatchEvent(new MouseEvent('mousemove', { clientX }))
    const up = (button: number) => window.dispatchEvent(new MouseEvent('mouseup', { button }))

    it('a left drag pans once it passes five pixels, and the click that ends it is swallowed once', () => {
      const nav = make()
      const stage = fakeStage()
      nav.attachPointer(stage as unknown as Konva.Stage)
      stage.fire('mousedown', { button: 0, clientX: 100 })
      move(103)
      expect(panned).not.toHaveBeenCalled()
      expect(nav.isPanning()).toBe(true)
      move(110)
      expect(panned).toHaveBeenLastCalledWith(7)   // from the last still position, not from the press
      up(0)
      expect(nav.isPanning()).toBe(false)
      expect([nav.takeDrag(), nav.takeDrag()]).toEqual([true, false])
      nav.stop()
    })

    it('a press without a drag leaves the click alone', () => {
      const nav = make()
      const stage = fakeStage()
      nav.attachPointer(stage as unknown as Konva.Stage)
      stage.fire('mousedown', { button: 0, clientX: 100 })
      up(0)
      expect(nav.takeDrag()).toBe(false)
      nav.stop()
    })

    it('the middle button pans every frame by how far from centre the pointer is, and stops on release', () => {
      store.layoutSettings = {} as never
      const nav = make()
      const stage = fakeStage()
      nav.attachPointer(stage as unknown as Konva.Stage)
      stage.fire('mousedown', { button: 1, clientX: 520 })   // inside the 100 px dead zone
      runFrames(16)
      expect(panned).not.toHaveBeenCalled()
      expect(document.body.style.cursor).toBe('ew-resize')
      move(1000)                                               // the far right edge
      runFrames(32)
      expect(panned.mock.calls[0][0]).toBeCloseTo(-175)
      expect(document.body.style.cursor).toContain('e-resize')
      up(1)
      expect(frames.size).toBe(0)
      expect(document.body.style.cursor).toBe('default')
      nav.stop()
    })

    it('the wheel steps ticks; Shift steps years; Ctrl or ⌘ is the host zoom and does nothing here', () => {
      viewport.lodStepFraction = 0.25
      const nav = make()
      const stage = fakeStage()
      nav.attachPointer(stage as unknown as Konva.Stage)
      stage.fire('wheel', { deltaY: -1 })
      expect(viewport.centerTime).toBe(2000.25)
      stage.fire('wheel', { deltaY: -1, shiftKey: true })
      expect(viewport.centerTime).toBe(2001)
      stage.fire('wheel', { deltaY: 1, ctrlKey: true })
      stage.fire('wheel', { deltaY: 1, metaKey: true })
      expect(viewport.centerTime).toBe(2001)
      stage.fire('wheel', { deltaX: -1 })
      expect(viewport.centerTime).toBe(2000.75)
      nav.stop()
    })

    it('after stop the window no longer drives the view and no frame is left running', () => {
      const nav = make()
      const stage = fakeStage()
      nav.attachPointer(stage as unknown as Konva.Stage)
      nav.animateJumpToYear(3000)
      stage.fire('mousedown', { button: 0, clientX: 100 })
      nav.stop()
      move(200)
      expect(panned).not.toHaveBeenCalled()
      expect(frames.size).toBe(0)
    })
  })
})
