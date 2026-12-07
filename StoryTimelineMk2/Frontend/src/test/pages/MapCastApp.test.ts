import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'

/**
 * The map's cast window (BL-16): it owns nothing but a search and its folds, so every test is "the map
 * said this, the window showed that" or "the reader did this, the window asked the map for that". The
 * charts have their own tests (CastCharts.test.ts); here they are a stub that only proves the wiring.
 */

const h = vi.hoisted(() => ({ handlers: [] as ((m: any) => void)[] }))

vi.mock('@/bridge/api', () => ({
  BackendAPI: {
    MapCast: vi.fn().mockResolvedValue({ status: 'ok' }),
    GetMiscSetting: vi.fn().mockResolvedValue({ value: null }),
    SetMiscSetting: vi.fn().mockResolvedValue({ status: 'ok' }),
    onHostMessage: vi.fn((fn: (m: any) => void) => {
      h.handlers.push(fn)
      return () => { h.handlers.splice(h.handlers.indexOf(fn), 1) }
    }),
  },
  logError: vi.fn(),
}))
vi.mock('@/components/WindowTitleBar.vue', () => ({ default: { name: 'WindowTitleBar', template: '<div></div>', props: ['title', 'subtitle'] } }))
vi.mock('@/components/HoverTip.vue', () => ({ default: { name: 'HoverTip', template: '<i></i>' } }))
vi.mock('@/components/CastCharts.vue', () => ({
  default: { name: 'CastCharts', template: '<div class="charts-stub"></div>', props: ['chart', 'state', 'zoomed'], emits: ['send', 'ask', 'go', 'zoom', 'menu'] },
}))

import MapCastApp from '@/pages/MapCastApp.vue'
import { BackendAPI, logError } from '@/bridge/api'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>

const person = (id: string, name: string, over: Record<string, unknown> = {}) =>
  ({ id, name, colour: '#112233', next: true, prev: false, ...over })

/** A fresh one each time: the page keeps what it is handed. */
const castState = (over: Record<string, unknown> = {}) => ({
  kind: 'state',
  timeOn: true,
  cast: [person('ada', 'Ada'), person('bo', 'Bo'), person('cy', 'Cy')],
  sections: [{ key: 'all', label: '', ids: ['ada', 'bo', 'cy'], colour: null, own: false }],
  following: null,
  grouping: 'none',
  focus: null,
  facts: null,
  prefs: { movement: 'glide', trail: 20, flight: 'full', fade: true, roads: 0, places: 'time' },
  clock: { at: 100, from: null, text: 'Spring 1203' },
  timing: null,
  spotlight: null,
  hover: null,
  detail: null,
  ...over,
})

const families = () => ({
  grouping: 'family',
  sections: [
    { key: 'f:mill', label: 'Mill family', ids: ['ada', 'bo'], colour: '#336699', own: true },
    { key: 'f:alone', label: 'Alone', ids: ['cy'], colour: '#993333', own: false },
  ],
})

const detail = (over: Record<string, unknown> = {}) => ({
  id: 'ada', name: 'Ada', colour: '#112233',
  now: { text: 'At the Mill', why: 'The harvest' },
  stops: [
    { from: 50, to: 80, date: '1201', place: 'Mill', event: 'Born' },
    { from: 90, to: 120, date: '1203', place: 'Harbour', event: 'Sails' },
    { from: 150, to: 160, date: '1205', place: 'Keep', event: 'Crowned' },
  ],
  trips: 2, places: 3, road: '1 year', distance: '300 miles',
  company: [],
  ...over,
})

const mounted: VueWrapper[] = []

async function open(search = '?timelineId=7') {
  history.replaceState(null, '', search)
  const w = mount(MapCastApp, { attachTo: document.body })
  mounted.push(w)
  await flushPromises()
  return w
}

async function push(payload: unknown, action = 'MapCast') {
  h.handlers.forEach(fn => fn({ action, payload }))
  await flushPromises()
}

const sent = (kind?: string) => api.MapCast.mock.calls.map(c => c[0]).filter((c: any) => !kind || c.kind === kind)
const names = (w: VueWrapper) => w.findAll('.cast-row .who').map(b => b.text())
const rowOf = (w: VueWrapper, id: string) => w.find(`[data-who="${id}"]`)
const key = (k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, cancelable: true, ...init })
  window.dispatchEvent(e)
  return e
}
const button = (w: VueWrapper, text: string) => w.findAll('button').find(b => b.text().includes(text))!

beforeEach(() => {
  vi.clearAllMocks()
  api.MapCast.mockResolvedValue({ status: 'ok' })
  api.GetMiscSetting.mockResolvedValue({ value: null })
  api.SetMiscSetting.mockResolvedValue({ status: 'ok' })
  localStorage.clear()
})

afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount()
  vi.useRealTimers()
})

describe('MapCastApp — before and without the map', () => {
  it('asks the map to say what it has, and waits for it', async () => {
    const w = await open()
    expect(sent('hello')).toHaveLength(1)
    expect(w.text()).toContain('Waiting for the map')
    expect(w.find('.cast-settings').exists()).toBe(false)
  })

  it("says so when the map's clock is off, and keeps the settings", async () => {
    const w = await open()
    await push(castState({ timeOn: false }))
    expect(w.text()).toContain("The map's clock is off")
    expect(w.find('.cast-list').exists()).toBe(false)
    expect(w.find('.cast-settings').exists()).toBe(true)
  })

  it('takes no notice of other pushes, or of a chart for a tab that is not up', async () => {
    const w = await open()
    await push(castState(), 'SomethingElse')
    expect(w.text()).toContain('Waiting for the map')
    await push(castState())
    await push({ kind: 'chart', chart: 'story', lo: 0, hi: 1, ticks: [] })
    expect(w.find('.charts-stub').exists()).toBe(false)
  })

  it("shows a failure to reach the map, and lets it be dismissed", async () => {
    api.MapCast.mockRejectedValue(new Error('host gone'))
    const w = await open()
    expect(w.find('.cast-flash').text()).toContain('Could not reach the map: host gone')
    expect(logError).toHaveBeenCalledWith('MapCastApp: Could not reach the map', expect.any(Error))
    await w.find('.cast-flash button').trigger('click')
    expect(w.find('.cast-flash').exists()).toBe(false)
  })

  it('says when nobody has been anywhere yet', async () => {
    const w = await open()
    await push(castState({ cast: [], sections: [] }))
    expect(w.text()).toContain('Nobody in this timeline has been anywhere yet')
  })
})

describe('MapCastApp — the list', () => {
  it('lists the cast with the clock and how many are on the map', async () => {
    const w = await open()
    await push(castState({ following: ['ada', 'bo'] }))
    expect(w.find('.cast-clock').text()).toContain('Spring 1203')
    expect(names(w)).toEqual(['Ada', 'Bo', 'Cy'])
    expect(w.text()).toContain('2 of 3 on the map')
    expect((rowOf(w, 'cy').find('input').element as HTMLInputElement).checked).toBe(false)
  })

  it('unticking one of everyone leaves everyone else on the map', async () => {
    const w = await open()
    await push(castState())
    await rowOf(w, 'bo').find('input').trigger('change')
    expect(sent('follow').at(-1)).toEqual({ kind: 'follow', ids: ['ada', 'cy'] })
  })

  it('All and None ask for everyone and nobody', async () => {
    const w = await open()
    await push(castState())
    await button(w, 'All').trigger('click')
    await button(w, 'None').trigger('click')
    expect(sent('follow')).toEqual([{ kind: 'follow', ids: null }, { kind: 'follow', ids: [] }])
  })

  it('a click picks someone out, a second puts them back, a double-click flies to them once', async () => {
    const w = await open()
    await push(castState())
    await rowOf(w, 'ada').find('.who').trigger('click', { detail: 1 })
    expect(sent('spot').at(-1)).toEqual({ kind: 'spot', id: 'ada' })
    await push(castState({ spotlight: 'ada' }))
    expect(rowOf(w, 'ada').classes()).toContain('on')
    await rowOf(w, 'ada').find('.who').trigger('click', { detail: 1 })
    expect(sent('spot').at(-1)).toEqual({ kind: 'spot', id: null })
    // The second click of the double is not a third toggle.
    await rowOf(w, 'ada').find('.who').trigger('click', { detail: 2 })
    await rowOf(w, 'ada').find('.who').trigger('dblclick')
    expect(sent('spot')).toHaveLength(2)
    expect(sent('fly')).toEqual([{ kind: 'fly', id: 'ada' }])
  })

  it('pointing at a name swells their dot on the map, and leaving lets it go', async () => {
    const w = await open()
    await push(castState())
    await rowOf(w, 'bo').trigger('mouseenter')
    await rowOf(w, 'bo').trigger('mouseleave')
    expect(sent('hover')).toEqual([{ kind: 'hover', id: 'bo' }, { kind: 'hover', id: null }])
    await push(castState({ hover: 'bo' }))
    expect(rowOf(w, 'bo').classes()).toContain('hot')
  })

  it('the search narrows the list, says when it finds nobody, and clears', async () => {
    const w = await open()
    await push(castState())
    await w.find('.search-row input').setValue('  BO ')
    expect(names(w)).toEqual(['Bo'])
    await w.find('.search-row input').setValue('zed')
    expect(w.text()).toContain('Nobody by that name')
    await w.find('.search-row button').trigger('click')
    expect(names(w)).toEqual(['Ada', 'Bo', 'Cy'])
  })

  it('opened around one character, says so and can show everyone again', async () => {
    const w = await open()
    await push(castState({ focus: { id: 'ada', name: '' } }))
    expect(w.find('.cast-focus').text()).toContain('Around that character')
    await w.find('.cast-focus button').trigger('click')
    expect(sent('unfocus')).toHaveLength(1)
  })

  it('a click on a name the map has just spotlighted keeps it in view', async () => {
    const w = await open()
    await push(castState())
    await push(castState({ spotlight: 'cy' }))
    await nextTick()
    expect(rowOf(w, 'cy').classes()).toContain('on')
  })
})

describe('MapCastApp — groups', () => {
  it('asks the map for another grouping', async () => {
    const w = await open()
    await push(castState())
    await w.find('select.cast-pick').setValue('faction')
    expect(sent('group')).toEqual([{ kind: 'group', grouping: 'faction' }])
  })

  it('folds a group away and back, and Fold all / Open all work on every group', async () => {
    const w = await open()
    await push(castState(families()))
    expect(names(w)).toEqual(['Ada', 'Bo', 'Cy'])
    await w.find('.cast-group-head .twisty').trigger('click')
    expect(names(w)).toEqual(['Cy'])
    await button(w, 'Fold all').trigger('click')
    expect(names(w)).toEqual([])
    await button(w, 'Open all').trigger('click')
    expect(names(w)).toEqual(['Ada', 'Bo', 'Cy'])
  })

  it("a group's box shows it part-ticked, and ticks the rest of it on", async () => {
    const w = await open()
    await push(castState({ ...families(), following: ['ada', 'cy'] }))
    const box = w.find('.cast-group-head input[type="checkbox"]')
    expect((box.element as HTMLInputElement).indeterminate).toBe(true)
    await box.trigger('change')
    expect(sent('follow').at(-1)).toEqual({ kind: 'follow', ids: ['ada', 'cy', 'bo'] })
  })

  it("sets a group's colour, and gives a hand-set one back", async () => {
    const w = await open()
    await push(castState(families()))
    const picker = w.find('.cast-group-head input[type="color"]')
    expect((picker.element as HTMLInputElement).value).toBe('#336699')
    ;(picker.element as HTMLInputElement).value = '#ff0000'
    await picker.trigger('change')
    expect(sent('colour').at(-1)).toEqual({ kind: 'colour', group: 'Mill family', colour: '#ff0000' })
    // Only the hand-set one has a way back; Alone wears its name's own hue.
    const back = w.findAll('button[aria-label^="Give"]')
    expect(back.map(b => b.attributes('aria-label'))).toEqual(['Give Mill family back its own colour'])
    await back[0]!.trigger('click')
    expect(sent('colour').at(-1)).toEqual({ kind: 'colour', group: 'Mill family', colour: null })
  })
})

describe('MapCastApp — the search and folds are kept per timeline', () => {
  it('restores them from the timeline it was opened for', async () => {
    api.GetMiscSetting.mockResolvedValue({ value: JSON.stringify({ query: 'bo', closed: ['f:alone'] }) })
    const w = await open('?timelineId=7')
    expect(api.GetMiscSetting).toHaveBeenCalledWith(expect.any(String), 7)
    await push(castState(families()))
    expect((w.find('.search-row input').element as HTMLInputElement).value).toBe('bo')
    expect(names(w)).toEqual(['Bo'])
    // Restoring is not a change: nothing is written back.
    expect(api.SetMiscSetting).not.toHaveBeenCalled()
  })

  it('what the reader typed before the stored view arrived wins, and is kept', async () => {
    vi.useFakeTimers()
    let answer!: (v: unknown) => void
    api.GetMiscSetting.mockReturnValue(new Promise(r => { answer = r }))
    const w = await open()
    await push(castState())
    await w.find('.search-row input').setValue('ada')
    answer({ value: JSON.stringify({ query: 'bo', closed: [] }) })
    await flushPromises()
    expect((w.find('.search-row input').element as HTMLInputElement).value).toBe('ada')
    vi.advanceTimersByTime(500)
    expect(JSON.parse(api.SetMiscSetting.mock.calls[0]![1])).toEqual({ query: 'ada', closed: [] })
  })

  it('opening the window, or undoing a change within the half second, writes nothing', async () => {
    // Restoring set the folds, which read as a change: every opening wrote back what it had just read.
    vi.useFakeTimers()
    api.GetMiscSetting.mockResolvedValue({ value: JSON.stringify({ query: 'bo', closed: ['f:alone'] }) })
    const w = await open()
    await push(castState(families()))
    vi.advanceTimersByTime(1000)
    await w.find('.search-row input').setValue('bob')
    await w.find('.search-row input').setValue('bo')
    vi.advanceTimersByTime(1000)
    expect(api.SetMiscSetting).not.toHaveBeenCalled()
  })

  it('saves half a second after the last change, once', async () => {
    vi.useFakeTimers()
    const w = await open()
    await push(castState(families()))
    await w.find('.search-row input').setValue('a')
    await w.find('.search-row input').setValue('ad')
    await w.find('.cast-group-head .twisty').trigger('click')
    vi.advanceTimersByTime(499)
    expect(api.SetMiscSetting).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(api.SetMiscSetting).toHaveBeenCalledTimes(1)
    const [, value, id] = api.SetMiscSetting.mock.calls[0]!
    expect(id).toBe(7)
    expect(JSON.parse(value)).toEqual({ query: 'ad', closed: ['f:mill'] })
  })

  it('a save that fails says so', async () => {
    vi.useFakeTimers()
    api.SetMiscSetting.mockRejectedValue(new Error('disk full'))
    const w = await open()
    await push(castState())
    await w.find('.search-row input').setValue('a')
    vi.advanceTimersByTime(500)
    await flushPromises()
    expect(w.find('.cast-flash').text()).toContain('Could not remember the search and folds: disk full')
  })

  it('a stored view it cannot read starts empty', async () => {
    api.GetMiscSetting.mockResolvedValue({ value: '{not json' })
    const w = await open()
    await push(castState())
    expect((w.find('.search-row input').element as HTMLInputElement).value).toBe('')
    expect(names(w)).toEqual(['Ada', 'Bo', 'Cy'])
  })
})

describe("MapCastApp — the map's clock keys", () => {
  it('steps the story from here', async () => {
    await open()
    await push(castState())
    const e = key('ArrowRight')
    expect(e.defaultPrevented).toBe(true)
    expect(sent('key')).toEqual([{ kind: 'key', key: 'ArrowRight' }])
  })

  it('leaves the keys be during a range, with the clock off, with a modifier or in the search', async () => {
    const w = await open()
    await push(castState({ clock: { at: 100, from: 50, text: '1201–1203' } }))
    expect(key(' ').defaultPrevented).toBe(false)
    await push(castState({ timeOn: false }))
    key('ArrowLeft')
    await push(castState())
    key('ArrowLeft', { ctrlKey: true })
    w.find('.search-row input').element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect(sent('key')).toEqual([])
  })

  it('a space on a button tabbed to presses it; after a click it plays instead', async () => {
    const w = await open()
    await push(castState())
    const all = button(w, 'All').element as HTMLButtonElement
    all.focus()
    // Tabbed to, the space is the button's own (it used to be taken from it here, unlike on the map).
    const tabbed = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    all.dispatchEvent(tabbed)
    expect([tabbed.defaultPrevented, document.activeElement === all, sent('key')]).toEqual([false, true, []])
    // happy-dom cannot tell a click's focus from a tab's, so the click is said outright.
    vi.spyOn(all, 'matches').mockImplementation((sel: string) => sel !== ':focus-visible' && Element.prototype.matches.call(all, sel))
    all.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
    expect(document.activeElement).not.toBe(all)
    expect(sent('key')).toEqual([{ kind: 'key', key: ' ' }])
  })

  it('stops listening once closed', async () => {
    const w = await open()
    await push(castState())
    mounted.pop()
    w.unmount()
    key('ArrowRight')
    expect(sent('key')).toEqual([])
    expect(h.handlers).toHaveLength(0)
  })
})

describe('MapCastApp — the right-click menu', () => {
  async function menuFor(id: string, over: Record<string, unknown> = {}) {
    const w = await open()
    await push(castState(over))
    await rowOf(w, id).trigger('contextmenu', { clientX: 40, clientY: 60 })
    return w
  }

  it("opens on a name and asks the map for their sheet", async () => {
    const w = await menuFor('bo')
    expect(w.find('.map-menu .menu-title').text()).toContain('Bo')
    await button(w, 'Open their character sheet').trigger('click')
    expect(sent('who')).toEqual([{ kind: 'who', what: 'sheet', id: 'bo' }])
    expect(w.find('.map-menu').exists()).toBe(false)
  })

  it('hides someone shown, and shows someone hidden', async () => {
    let w = await menuFor('bo')
    await button(w, 'Hide from the map').trigger('click')
    expect(sent('follow').at(-1)).toEqual({ kind: 'follow', ids: ['ada', 'cy'] })
    w = await menuFor('cy', { following: ['ada'] })
    await button(w, 'Show on the map').trigger('click')
    expect(sent('follow').at(-1)).toEqual({ kind: 'follow', ids: ['ada', 'cy'] })
  })

  it('offers everyone again only while some are hidden', async () => {
    let w = await menuFor('bo')
    expect(w.find('.map-menu').text()).not.toContain('Show everyone again')
    w = await menuFor('bo', { following: ['bo'] })
    await button(w, 'Show everyone again').trigger('click')
    expect(sent('follow').at(-1)).toEqual({ kind: 'follow', ids: null })
    expect(w.find('.map-menu').exists()).toBe(false)
  })

  it('greys out an appearance they do not have', async () => {
    const w = await menuFor('ada')
    expect(button(w, 'previous appearance').attributes('disabled')).toBeDefined()
    await button(w, 'next appearance').trigger('click')
    expect(sent('who')).toEqual([{ kind: 'who', what: 'next', id: 'ada' }])
  })

  it('Escape or a click away closes it, and Escape is not a clock key then', async () => {
    let w = await menuFor('ada')
    expect(key('Escape').defaultPrevented).toBe(true)
    await nextTick()
    expect(w.find('.map-menu').exists()).toBe(false)
    mounted.pop()!.unmount()
    w = await menuFor('ada')
    key('ArrowRight')
    expect(sent('key')).toEqual([])
    await w.find('.map-menu-backdrop').trigger('click')
    expect(w.find('.map-menu').exists()).toBe(false)
  })

  it('closes on its own if the person is gone from the map', async () => {
    const w = await menuFor('cy')
    await push(castState({ cast: [person('ada', 'Ada')], sections: [{ key: 'all', label: '', ids: ['ada'], colour: null, own: false }] }))
    expect(w.find('.map-menu').exists()).toBe(false)
  })
})

describe('MapCastApp — the one picked out', () => {
  it('says where they are, how far they went, and puts them back', async () => {
    const w = await open()
    await push(castState({ detail: detail(), spotlight: 'ada' }))
    const card = w.find('.who-block')
    expect(card.text()).toContain('At the Mill')
    expect(card.text()).toContain('The harvest')
    expect(card.text()).toContain('In all: 2 journeys, 3 places, 1 year on the road, 300 miles')
    expect(card.text()).toContain('3 stops')
    await card.find('.who-head button').trigger('click')
    expect(sent('spot').at(-1)).toEqual({ kind: 'spot', id: null })
  })

  it('marks the stop they had reached and the ones still to come, and a stop sets the clock', async () => {
    const w = await open()
    await push(castState({ detail: detail() }))
    const stops = w.findAll('.who-stops button')
    expect(stops.map(s => s.classes().includes('now'))).toEqual([false, true, false])
    expect(stops.map(s => s.classes().includes('faint'))).toEqual([false, false, true])
    await stops[2]!.trigger('click')
    expect(sent('clock')).toEqual([{ kind: 'clock', at: 150 }])
  })

  it('in a range, fades the stops outside it', async () => {
    const w = await open()
    await push(castState({ detail: detail(), clock: { at: 100, from: 85, text: 'r' } }))
    expect(w.findAll('.who-stops button').map(s => s.classes().includes('faint'))).toEqual([true, false, true])
    expect(w.find('.who-block').text()).toContain('In this range:')
  })

  it('shows a dozen of their company until asked for the rest, and again for the next person', async () => {
    const company = Array.from({ length: 15 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, colour: '#000000', n: 15 - i }))
    const w = await open()
    await push(castState({ detail: detail({ company }) }))
    expect(w.findAll('.who-company .chip')).toHaveLength(13)
    await button(w, '+3 more').trigger('click')
    expect(w.findAll('.who-company .chip')).toHaveLength(15)
    await push(castState({ detail: detail({ id: 'bo', company }) }))
    expect(w.findAll('.who-company .chip')).toHaveLength(13)
    await w.findAll('.who-company .chip')[0]!.trigger('click')
    expect(sent('spot').at(-1)).toEqual({ kind: 'spot', id: 'c0' })
  })

  it('dragging the grip sizes the card, kept between 80px and room for the list, and saved on release', async () => {
    const w = await open()
    await push(castState({ detail: detail() }))
    const card = w.find('.who-block').element as HTMLElement
    Object.defineProperty(card, 'offsetHeight', { value: 400 })
    card.getBoundingClientRect = () => ({ top: 100 }) as DOMRect
    const grip = w.find('.card-grip').element as HTMLElement
    grip.setPointerCapture = vi.fn()
    const at = (y: number) => grip.dispatchEvent(new MouseEvent('pointermove', { clientY: y }))
    await w.find('.card-grip').trigger('pointerdown', { pointerId: 3 })
    expect(grip.setPointerCapture).toHaveBeenCalledWith(3)
    at(250)
    await flushPromises()
    expect(w.find('.who-block').attributes('style')).toContain('height: 150px')
    at(120)
    await flushPromises()
    expect(w.find('.who-block').attributes('style')).toContain('height: 80px')
    at(900)
    grip.dispatchEvent(new Event('pointerup'))
    await flushPromises()
    expect(w.find('.who-block').attributes('style')).toContain('height: 300px')
    expect(localStorage.getItem('mapCastCardHeight')).toBe('300')
    at(250)
    await flushPromises()
    expect(w.find('.who-block').attributes('style')).toContain('height: 300px')   // let go is let go
  })

  it('a double-click on the grip gives the card its default height back', async () => {
    localStorage.setItem('mapCastCardHeight', '240')
    const w = await open()
    await push(castState({ detail: detail() }))
    expect(w.find('.who-block').attributes('style')).toContain('height: 240px')
    await w.find('.card-grip').trigger('dblclick')
    expect(w.find('.who-block').attributes('style')).toBeUndefined()
    expect(localStorage.getItem('mapCastCardHeight')).toBeNull()
  })
})

describe('MapCastApp — the range in words', () => {
  const facts = (over: Record<string, unknown> = {}) => ({
    moved: 1, trips: 3, roads: 2, busiest: { text: 'the Mill', people: 4 }, stay: { text: 'Ada at the Keep', long: '2 years' },
    meetings: [{ text: 'the Harbour', n: 2 }], faint: 1, parties: ['Ada + 2'], ...over,
  })

  it('says who travelled, where was busiest and who met', async () => {
    const w = await open()
    await push(castState({ facts: facts() }))
    const t = w.find('.range-block').text()
    expect(t).toContain('1 person travelled, 3 journeys along 2 roads')
    expect(t).toContain('Busiest: the Mill')
    expect(t).toContain('+1 minor road drawn faint')
    expect(t).toContain('Together: Ada + 2')
    expect(t).toContain('Longest stay: Ada at the Keep, 2 years')
    expect(t).toContain('Met at the Harbour')
  })

  it('says when nobody moved', async () => {
    const w = await open()
    await push(castState({ facts: facts({ trips: 0 }) }))
    expect(w.find('.range-block').text()).toContain('Nobody shown moved between places here')
  })

  it('stays folded on this machine once folded', async () => {
    let w = await open()
    await push(castState({ facts: facts() }))
    await w.find('.range-block .fold-head').trigger('click')
    expect(w.find('.range-block').text()).not.toContain('travelled')
    expect(localStorage.getItem('mapCastRangeFolded')).toBe('1')
    w = await open()
    await push(castState({ facts: facts() }))
    expect(w.find('.range-block .fold-head').attributes('aria-expanded')).toBe('false')
  })
})

describe('MapCastApp — chart tabs', () => {
  const chartOf = (w: VueWrapper) => w.findComponent({ name: 'CastCharts' })

  it('starts with the Storyline tab, and its tab asks the map for it', async () => {
    const w = await open()
    await push(castState())
    await w.find('[role="tab"][aria-label="Storyline"]').trigger('click')
    expect(sent('tab').at(-1)).toEqual({ kind: 'tab', tab: 'story', ask: {} })
    expect(w.find('.chart-block').text()).toContain('The whole story')
    await push({ kind: 'chart', chart: 'story', lo: 0, hi: 1, ticks: [], rows: [], people: [] })
    expect(chartOf(w).props('chart')).toMatchObject({ chart: 'story' })
    await w.find('[role="tab"]').trigger('click')
    expect(sent('tab').at(-1)).toEqual({ kind: 'tab', tab: 'people', ask: undefined })
  })

  it('the picker adds and takes away tabs, kept on this machine; taking the open one goes back to People', async () => {
    let w = await open()
    await push(castState())
    await button(w, 'Charts').trigger('click')
    const tick = (label: string) => w.findAll('.map-menu label').find(l => l.text().includes(label))!.find('input')
    await tick('Tables').trigger('change')
    expect(w.find('[role="tab"][aria-label="Tables"]').exists()).toBe(true)
    expect(JSON.parse(localStorage.getItem('mapCastCharts')!)).toEqual(['story', 'tables'])
    await w.find('.map-menu-backdrop').trigger('click')
    await w.find('[role="tab"][aria-label="Tables"]').trigger('click')
    await button(w, 'Charts').trigger('click')
    await tick('Tables').trigger('change')
    expect(w.find('[role="tab"][aria-selected="true"]').text()).toContain('People')
    w = await open()
    await push(castState())
    expect(w.findAll('[role="tab"]').map(t => t.attributes('aria-label') ?? 'People')).toEqual(['People', 'Storyline'])
  })

  it('a stored tab list it cannot read says so and keeps the Storyline', async () => {
    localStorage.setItem('mapCastCharts', '{oops')
    const w = await open()
    await push(castState())
    expect(w.find('.cast-flash').text()).toContain('Could not read which charts had a tab')
    expect(w.find('[role="tab"][aria-label="Storyline"]').exists()).toBe(true)
  })

  it('a chart that asks about a place or two people passes it on, and keeps it for that chart', async () => {
    localStorage.setItem('mapCastCharts', '["crowd","tables"]')
    const w = await open()
    await push(castState())
    await w.find('[role="tab"][aria-label="At one place"]').trigger('click')
    chartOf(w).vm.$emit('ask', { place: 'mill' })
    expect(sent('tab').at(-1)).toEqual({ kind: 'tab', tab: 'crowd', ask: { place: 'mill' } })
    await w.find('[role="tab"][aria-label="Tables"]').trigger('click')
    await w.find('[role="tab"][aria-label="At one place"]').trigger('click')
    expect(sent('tab').at(-1)).toEqual({ kind: 'tab', tab: 'crowd', ask: { place: 'mill' } })
  })

  it('a click through to another chart opens its tab on what was clicked', async () => {
    const w = await open()
    await push(castState())
    await w.find('[role="tab"][aria-label="Storyline"]').trigger('click')
    chartOf(w).vm.$emit('go', 'apart', { a: 'ada', b: 'bo' })
    await nextTick()
    expect(w.find('[role="tab"][aria-label="How far apart"]').attributes('aria-selected')).toBe('true')
    expect(sent('tab').at(-1)).toEqual({ kind: 'tab', tab: 'apart', ask: { a: 'ada', b: 'bo' } })
  })

  it("passes the chart's own commands and menu through", async () => {
    const w = await open()
    await push(castState())
    await w.find('[role="tab"][aria-label="Storyline"]').trigger('click')
    chartOf(w).vm.$emit('send', { kind: 'clock', at: 42 })
    chartOf(w).vm.$emit('menu', new MouseEvent('contextmenu', { clientX: 5, clientY: 5 }), 'bo')
    await nextTick()
    expect(sent('clock')).toEqual([{ kind: 'clock', at: 42 }])
    expect(w.find('.map-menu .menu-title').text()).toContain('Bo')
  })

  it('zooms in step by step, and Zoom out or Escape goes back one', async () => {
    const w = await open()
    await push(castState())
    await w.find('[role="tab"][aria-label="Storyline"]').trigger('click')
    chartOf(w).vm.$emit('zoom', { from: 10, to: 90 })
    await nextTick()
    chartOf(w).vm.$emit('zoom', { from: 20, to: 30 })
    await nextTick()
    expect(sent('tab').at(-1)).toEqual({ kind: 'tab', tab: 'story', ask: { from: 20, to: 30 } })
    expect(chartOf(w).props('zoomed')).toBe(true)
    await w.find('.zoom-out').trigger('click')
    expect(sent('tab').at(-1)).toEqual({ kind: 'tab', tab: 'story', ask: { from: 10, to: 90 } })
    expect(key('Escape').defaultPrevented).toBe(true)
    await nextTick()
    expect(sent('tab').at(-1)).toEqual({ kind: 'tab', tab: 'story', ask: {} })
    expect(w.find('.zoom-out').exists()).toBe(false)
    expect(key('Escape').defaultPrevented).toBe(false)
  })

  it('a new range on the map undoes the zoom', async () => {
    const w = await open()
    await push(castState())
    await w.find('[role="tab"][aria-label="Storyline"]').trigger('click')
    chartOf(w).vm.$emit('zoom', { from: 10, to: 90 })
    await nextTick()
    await push(castState({ clock: { at: 100, from: 40, text: 'r' } }))
    expect(sent('tab').at(-1)).toEqual({ kind: 'tab', tab: 'story', ask: {} })
    expect(w.find('.chart-block').text()).toContain('This range')
  })

  it('"How to read this" stays open for every chart once opened', async () => {
    const w = await open()
    await push(castState())
    await w.find('[role="tab"][aria-label="Storyline"]').trigger('click')
    const help = w.find('details.chart-help')
    ;(help.element as HTMLDetailsElement).open = true
    await help.trigger('toggle')
    expect(localStorage.getItem('mapCastHelpOpen')).toBe('1')
    expect(help.text()).toContain('Drag across the chart to zoom in')
  })
})

describe("MapCastApp — the map's settings", () => {
  it('asks the map to change each one', async () => {
    const w = await open()
    await push(castState())
    const s = w.find('.cast-settings')
    expect(s.text()).not.toContain('Trail length')
    await s.findAll('select')[0]!.setValue('comet')
    await s.find('input[type="checkbox"]').setValue(false)
    await s.findAll('select')[2]!.setValue('25')
    expect(sent('prefs')).toEqual([
      { kind: 'prefs', prefs: { movement: 'comet' } },
      { kind: 'prefs', prefs: { fade: false } },
      { kind: 'prefs', prefs: { roads: 25 } },
    ])
  })

  it('shows the trail length for a trail, and the timings in a Debug build', async () => {
    const w = await open()
    await push(castState({ prefs: { ...castState().prefs, movement: 'trail' }, timing: { frame: 1.23, sum: 2, draw: 3, paint: 4 } }))
    const trail = w.find('.cast-settings input[type="number"]')
    await trail.setValue('35')
    expect(sent('prefs')).toEqual([{ kind: 'prefs', prefs: { trail: 35 } }])
    expect(w.find('.timing').text()).toContain('frame 1.2 ms')
  })
})
