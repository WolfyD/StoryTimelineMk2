import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import TimeTrack from '@/components/TimeTrack.vue'

// A track 100px wide from 0 to 100, so a pixel is a unit and the snap reach is 6.
beforeEach(() => {
  Element.prototype.setPointerCapture = vi.fn()
  Element.prototype.getBoundingClientRect = () => ({ left: 0, width: 100, top: 0, height: 20, right: 100, bottom: 20, x: 0, y: 0, toJSON() {} })
})

function make(props: Partial<{ at: number; from: number | null; ticks: number[] }> = {}) {
  return mount(TimeTrack, {
    props: { min: 0, max: 100, at: 50, from: null, ticks: [10, 50, 52], step: 1, label: (v: number) => `day ${v}`, ...props },
    attachTo: document.body,
  })
}
type W = ReturnType<typeof make>
const last = (w: W, ev: 'update:at' | 'update:from') => w.emitted(ev)?.at(-1)?.[0]
const press = (el: ReturnType<W['find']>, clientX: number, extra = {}) => el.trigger('pointerdown', { button: 0, clientX, pointerId: 1, ...extra })

describe('TimeTrack: what it shows', () => {
  it('one mark per busy slice, as one path', () => {
    const d = make().find('.marks path').attributes('d')!
    expect(d.match(/M[\d.]+/g)).toEqual(['M24.5', 'M120.5', 'M124.5'])
  })

  it('one date is one handle that says its date and its keys', () => {
    const w = make()
    const handles = w.findAll('[role="slider"]')
    expect(handles).toHaveLength(1)
    expect(handles[0]!.attributes()).toMatchObject({ 'aria-valuenow': '50', 'aria-valuetext': 'day 50', 'aria-label': 'The date the map is showing', style: 'left: 50%;' })
    expect(handles[0]!.attributes('data-tip')).toMatch(/^day 50\nHold Alt/)
    expect(w.find('.band').attributes('data-tip')).toBeUndefined()
  })

  it('a window is two handles and a band between them', () => {
    const w = make({ from: 20, at: 80 })
    expect(w.findAll('[role="slider"]').map(h => h.attributes('aria-label'))).toEqual(['Where the date range starts', 'Where the date range ends'])
    expect(w.find('.band').attributes('style')).toBe('left: 20%; right: calc(100% - 80%);')
    expect(w.find('.time-track').classes()).toContain('ranged')
  })

  it('a value off the ends is drawn at the end; an empty range draws at the start', () => {
    expect(make({ at: 500 }).find('[role="slider"]').attributes('style')).toBe('left: 100%;')
    expect(mount(TimeTrack, { props: { min: 5, max: 5, at: 5, from: null, ticks: [], step: 1, label: String } }).find('[role="slider"]').attributes('style')).toBe('left: 0%;')
  })
})

describe('TimeTrack: the hand', () => {
  it('a press on the bare track jumps there, landing on a moment close by', async () => {
    const w = make()
    await press(w.find('.time-track'), 47)
    expect(w.emitted('grab')).toHaveLength(1)
    expect(w.emitted('hold')).toEqual([[true]])
    expect(last(w, 'update:at')).toBe(50)
    await w.find('.time-track').trigger('pointerup')
    expect(w.emitted('hold')).toEqual([[true], [false]])
  })

  it('Alt lets it land anywhere', async () => {
    const w = make()
    await press(w.find('.time-track'), 47)
    await w.find('.time-track').trigger('pointermove', { clientX: 47, altKey: true })
    expect(last(w, 'update:at')).toBe(47)
  })

  it('a handle picked up stays put until it is moved', async () => {
    const w = make({ at: 30 })
    await press(w.find('[role="slider"]'), 30)
    expect(w.emitted('update:at')).toBeUndefined()
    await w.find('.time-track').trigger('pointermove', { clientX: 70 })
    expect(last(w, 'update:at')).toBe(70)
  })

  it('on a window the nearer handle comes, and the handles do not cross', async () => {
    const w = make({ from: 20, at: 80 })
    await press(w.find('.time-track'), 30)
    expect(last(w, 'update:from')).toBe(30)
    await w.find('.time-track').trigger('pointermove', { clientX: 95 })
    expect(last(w, 'update:from')).toBe(80)
    expect(w.emitted('update:at')).toBeUndefined()
  })

  it('the band slides the whole window, stopping at the end', async () => {
    const w = make({ from: 20, at: 80 })
    await press(w.find('.band'), 30)
    await w.find('.time-track').trigger('pointermove', { clientX: 60, altKey: true })
    expect([last(w, 'update:from'), last(w, 'update:at')]).toEqual([40, 100])
  })

  it('the band of a single date is not a handle', async () => {
    const w = make()
    await press(w.find('.band'), 30)
    expect(w.emitted('grab')).toBeUndefined()
  })

  it('a right-click does nothing; a move with no press does nothing', async () => {
    const w = make()
    await press(w.find('.time-track'), 30, { button: 2 })
    await w.find('.time-track').trigger('pointermove', { clientX: 30 })
    expect(w.emitted()).not.toHaveProperty('grab')
    expect(w.emitted()).not.toHaveProperty('update:at')
  })

  it('taken away mid-drag, it has still let go', async () => {
    const onHold = vi.fn()
    const w = mount(TimeTrack, { props: { min: 0, max: 100, at: 50, from: null, ticks: [], step: 1, label: String, onHold } })
    await press(w.find('.time-track'), 30)
    w.unmount()
    expect(onHold.mock.calls).toEqual([[true], [false]])
  })
})

describe('TimeTrack: the keys', () => {
  const key = async (w: W, k: string, which = 0) => w.findAll('[role="slider"]')[which]!.trigger('keydown', { key: k })

  it('arrows nudge a step, Page keys jump between moments, Home and End go to the ends', async () => {
    const w = make()
    for (const [k, want] of [['ArrowRight', 51], ['ArrowDown', 49], ['PageUp', 52], ['PageDown', 10], ['Home', 0], ['End', 100]] as const) {
      await key(w, k)
      expect(last(w, 'update:at'), k).toBe(want)
    }
  })

  it('past the last moment Page does nothing; other keys are left alone', async () => {
    const w = make({ at: 60 })
    await key(w, 'PageUp')
    await key(w, 'a')
    expect(w.emitted('update:at')).toBeUndefined()
    expect(w.emitted('grab')).toBeUndefined()
  })

  it('the near handle stops at the far one; nothing goes past the ends', async () => {
    const w = make({ from: 80, at: 80 })
    await key(w, 'ArrowRight', 0)
    expect(last(w, 'update:from')).toBe(80)
    await key(w, 'End', 1)
    expect(last(w, 'update:at')).toBe(100)
    const low = make({ at: 0 })
    await key(low, 'ArrowLeft')
    expect(last(low, 'update:at')).toBe(0)
  })
})
