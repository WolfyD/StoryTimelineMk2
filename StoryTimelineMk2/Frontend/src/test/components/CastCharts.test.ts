import { describe, it, expect, afterEach } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import CastCharts from '@/components/CastCharts.vue'
import type { CastState, ChartState } from '@/utils/mapCast'

/**
 * The cast window's charts (BL-16). The map works each chart out (mapCharts.test.ts); this is what the
 * window draws from it and what it sends back: picks, the clock, zooms and the next chart to open.
 */

const STATE = {
  kind: 'state', timeOn: true, cast: [], sections: [], following: null, grouping: 'none', focus: null,
  facts: null, prefs: {}, clock: { at: 50, from: null, text: '' }, timing: null, spotlight: null,
  hover: null, detail: null,
} as unknown as CastState
const FRAME = { kind: 'chart' as const, lo: 0, hi: 100, ticks: [{ at: 0, text: '1 AD' }, { at: 100, text: '2 AD' }] }

const ANN = { id: 'ann', name: 'Ann', colour: '#f00' }
const BEN = { id: 'ben', name: 'Ben', colour: '#0f0' }

const strips = (): ChartState => ({
  ...FRAME, chart: 'strips', people: [
    { ...ANN, bars: [{ from: 0, to: 50, colour: '#f00', text: 'at Ashvale, 1 AD – 1 AD', place: 'ash' }] },
    { ...BEN, bars: [{ from: 25, to: 75, colour: '#0f0', text: 'on the road' }] },
  ],
})

let w: VueWrapper | undefined
afterEach(() => w?.unmount())

function make(chart: ChartState | null, state: Partial<CastState> = {}, zoomed = false) {
  w = mount(CastCharts, { props: { chart, state: { ...STATE, ...state }, zoomed }, attachTo: document.body })
  return w
}
const sent = () => (w!.emitted('send') ?? []).map(e => e[0])

/** The plot is 1000px wide from x = 0, so a clientX is a tenth of a share of the chart. */
function sizePlot(el: Element) {
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 100, right: 1000, bottom: 100, x: 0, y: 0, toJSON: () => ({}) })
}

describe('CastCharts', () => {
  it('says it is working while no chart has come', () => {
    expect(make(null).find('.side-note').text()).toBe('Working it out…')
  })

  describe('says why there is nothing to draw', () => {
    it('nobody followed, and one click puts everyone back', async () => {
      make(strips(), { following: [] })
      expect(w!.find('.side-note').text()).toBe('Nobody is on the map.')
      await w!.find('.chart-more').trigger('click')
      expect(sent()).toEqual([{ kind: 'follow', ids: null }])
    })

    it('each chart in its own words, and a zoom says "in this stretch"', () => {
      const note = (c: ChartState, zoomed = false) => make(c, {}, zoomed).find('.side-note').text()
      expect(note({ ...FRAME, chart: 'story', rows: [], people: [] })).toBe('Nobody shown was anywhere on this map.')
      expect(note({ ...FRAME, chart: 'heat', rows: [], cells: [], max: 0, cuts: [] }, true)).toBe('Nobody shown was anywhere on this map in this stretch.')
      expect(note({ ...FRAME, chart: 'strips', people: [] })).toBe('Nobody shown turns up in this stretch of the story.')
      expect(note({ ...FRAME, chart: 'met', people: [], pairs: [] })).toBe('Nobody shown was at an event with anyone else shown.')
      expect(note({ ...FRAME, chart: 'sankey', places: [], links: [] })).toBe('Nobody shown travelled between places on this map.')
      expect(note({ ...FRAME, chart: 'crowd', places: [], place: null, counts: [], cuts: [], people: [] })).toBe('Nobody shown was anywhere on this map.')
    })

    it('how far apart: fewer than two, no unit, never both there', async () => {
      const apart = (o: object): ChartState => ({ ...FRAME, chart: 'apart', people: [ANN, BEN], a: 'ann', b: 'ben', unit: 'mi', points: [null, null], when: ['1 AD', '2 AD'], met: 'each other', ...o })
      make(apart({ people: [ANN] }), { following: ['ann'] })
      expect(w!.find('.side-note').text()).toBe('Show two people on the map to see how far apart they were.')
      await w!.find('.chart-more').trigger('click')
      expect(sent()).toEqual([{ kind: 'follow', ids: null }])
      expect(make(apart({ unit: '' })).find('.side-note').text()).toContain('cannot be measured')
      expect(make(apart({})).find('.side-note').text()).toBe('They were never both on this map at the same time.')
      expect(make(apart({}), {}, true).find('.side-note').text()).toBe('They were never both on this map in this stretch.')
    })
  })

  describe('the time charts', () => {
    it('a lane per person, a bar per stay, and the dates along the bottom', () => {
      make(strips())
      expect(w!.findAll('.chart-name.who').map(b => b.text())).toEqual(['Ann', 'Ben'])
      const bars = w!.findAll('.chart-bar')
      expect(bars[0]!.attributes('style')).toContain('left: 0%; width: 50%')
      expect(bars[1]!.attributes('style')).toContain('left: 25%; width: 50%')
      expect(w!.findAll('.chart-ticks span').map(s => s.text())).toEqual(['1 AD', '2 AD'])
      // The clock's line, over the whole story.
      expect(w!.find('.chart-now').attributes('style')).toContain('left: 50%')
    })

    it('a name picks them out, again lets them go, a double-click flies and a right-click asks for the menu', async () => {
      make(strips())
      const ann = w!.findAll('.chart-name.who')[0]!
      await ann.trigger('click', { detail: 1 })
      await w!.setProps({ state: { ...STATE, spotlight: 'ann' } })
      await ann.trigger('click', { detail: 1 })
      await ann.trigger('dblclick')
      await ann.trigger('contextmenu')
      expect(sent()).toEqual([{ kind: 'spot', id: 'ann' }, { kind: 'spot', id: null }, { kind: 'fly', id: 'ann' }])
      expect(w!.emitted('menu')![0]![1]).toBe('ann')
      // Ben steps back while Ann is picked out.
      expect(w!.findAll('.chart-name.who')[1]!.classes()).toContain('dim')
    })

    it('pointing says who, at once, and swells their dot on the map; leaving goes back to what a click does', async () => {
      make(strips())
      const read = () => w!.find('.chart-read').text()
      expect(read()).toBe("Click to set the map's clock to that moment. Drag across to zoom in")
      await w!.findAll('.chart-name.who')[0]!.trigger('mouseenter')
      expect(read()).toContain('Ann — click to pick them out')
      expect(sent()).toContainEqual({ kind: 'hover', id: 'ann' })
      await w!.findAll('.chart-name.who')[0]!.trigger('mouseleave')
      expect(sent()).toContainEqual({ kind: 'hover', id: null })
      expect(read()).toContain("Click to set the map's clock")
      // Over a range the clock is the range's own: only the zoom is offered.
      await w!.setProps({ state: { ...STATE, clock: { at: 50, from: 10, text: '' } } })
      expect(read()).toBe('Drag across to zoom in')
    })

    it('a stay at a place opens that place\'s chart and keeps the clock; one on the road is the chart\'s own click', async () => {
      make(strips())
      sizePlot(w!.find('.chart-plot').element)
      await w!.findAll('.chart-bar')[0]!.trigger('click', { clientX: 100 })
      expect(w!.emitted('go')).toEqual([['crowd', { place: 'ash' }]])
      expect(sent()).toEqual([])
      await w!.findAll('.chart-bar')[1]!.trigger('click', { clientX: 400 })
      expect(w!.emitted('go')).toHaveLength(1)
      expect(sent()).toEqual([{ kind: 'clock', at: 40 }])
    })

    it('a click sets the clock over the whole story, and not inside a range', async () => {
      make(strips())
      const plot = w!.find('.chart-plot')
      sizePlot(plot.element)
      await plot.trigger('click', { clientX: 250 })
      expect(sent()).toEqual([{ kind: 'clock', at: 25 }])
      await w!.setProps({ state: { ...STATE, clock: { at: 50, from: 10, text: '' } } })
      await plot.trigger('click', { clientX: 700 })
      expect(sent()).toHaveLength(1)
    })

    it('a drag across zooms into what it swept and is not a click; a press that barely moves stays one', async () => {
      make(strips())
      const plot = w!.find('.chart-plot')
      sizePlot(plot.element)
      await plot.trigger('pointerdown', { button: 0, clientX: 600 })
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 200 }))
      await w!.vm.$nextTick()
      expect(w!.find('.chart-sweep').attributes('style')).toContain('left: 20%; width: 40%')
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 200 }))
      await plot.trigger('click', { clientX: 200 })
      expect(w!.emitted('zoom')).toEqual([[{ from: 20, to: 60 }]])
      expect(sent()).toEqual([])
      expect(w!.find('.chart-sweep').exists()).toBe(false)

      await plot.trigger('pointerdown', { button: 0, clientX: 300 })
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 302 }))
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 302 }))
      await plot.trigger('click', { clientX: 302 })
      expect(w!.emitted('zoom')).toHaveLength(1)
      expect(sent()).toEqual([{ kind: 'clock', at: 30.2 }])
    })

    it('a cancelled drag zooms nowhere', async () => {
      make(strips())
      const plot = w!.find('.chart-plot')
      sizePlot(plot.element)
      await plot.trigger('pointerdown', { button: 0, clientX: 100 })
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 500 }))
      window.dispatchEvent(new MouseEvent('pointercancel', { clientX: 500 }))
      expect(w!.emitted('zoom')).toBeUndefined()
    })

    it('the storyline draws a line per person and names its places, which open their charts', async () => {
      make({
        ...FRAME, chart: 'story', rows: [{ id: 'ash', name: 'Ashvale' }, { id: 'bel', name: 'Belmoor' }],
        people: [{ ...ANN, runs: [[{ pin: 'ash', from: 0, to: 40 }, { pin: 'bel', from: 60, to: 100 }]] }],
      })
      expect(w!.findAll('.chart-name.place').map(b => b.text())).toEqual(['Ashvale', 'Belmoor'])
      const d = w!.findAll('.chart-svg.lines g path').at(-1)!.attributes('d')!
      expect(d).toMatch(/^M0\.0 [\d.]+L400\.0 [\d.]+L600\.0 [\d.]+L1000\.0 [\d.]+$/)
      await w!.findAll('.chart-name.place')[1]!.trigger('click')
      expect(w!.emitted('go')).toEqual([['crowd', { place: 'bel' }]])
    })

    it('the readout is cleared when the chart changes', async () => {
      make(strips())
      await w!.findAll('.chart-bar')[0]!.trigger('mouseenter')
      expect(w!.find('.chart-read').text()).toContain('Ann: at Ashvale')
      await w!.setProps({ chart: { ...FRAME, chart: 'heat', rows: [{ id: 'ash', name: 'Ashvale' }], cells: [[2]], max: 2, cuts: ['1 AD', '2 AD'] } })
      expect(w!.find('.chart-read').text()).toContain("Click to set the map's clock")
    })

    it('busy places: a cell per slice with anyone there, saying how many', async () => {
      make({ ...FRAME, chart: 'heat', rows: [{ id: 'ash', name: 'Ashvale' }], cells: [[0, 1, 3]], max: 3, cuts: ['1', '2', '3', '4'] })
      const cells = w!.findAll('.chart-svg.heat rect')
      expect(cells).toHaveLength(2)
      await cells[1]!.trigger('mouseenter')
      expect(w!.find('.chart-read').text()).toBe('Ashvale: 3 people, 3 – 4')
    })

    it('one place: its picker asks for another, heads over the visitors', async () => {
      make({
        ...FRAME, chart: 'crowd', places: [{ id: 'ash', name: 'Ashvale', n: 2 }, { id: 'bel', name: 'Belmoor', n: 1 }],
        place: 'ash', counts: [1, 0, 2], cuts: ['1', '2', '3', '4'], people: [{ ...ANN, bars: [] }],
      })
      expect(w!.findAll('.chart-pick option').map(o => o.text())).toEqual(['Ashvale · 2 people', 'Belmoor · 1 person'])
      expect(w!.findAll('.crowd-counts rect')).toHaveLength(2)
      await w!.find('.chart-pick').setValue('bel')
      expect(w!.emitted('ask')).toEqual([[{ place: 'bel' }]])
    })

    it('the weave runs a thread per person, says where they were along it, and names its long bands', async () => {
      make({
        ...FRAME, chart: 'weave', places: [{ id: 'ash', name: 'Ashvale' }],
        people: [{ ...ANN, at: Array(24).fill('ash') }, { ...BEN, at: Array(24).fill('~') }],
      })
      expect(w!.findAll('.weave-name').map(b => b.text())).toEqual(['Ann', 'Ben'])
      const band = w!.find('.band-name')
      expect(band.text()).toBe('Ashvale')
      await band.trigger('click')
      expect(w!.emitted('go')).toEqual([['crowd', { place: 'ash' }]])

      const thread = w!.findAll('.chart-svg.lines g')[0]!
      const svg = (thread.element as SVGGElement).ownerSVGElement!
      svg.getBoundingClientRect = () => ({ left: 0, width: 1000 }) as DOMRect
      await thread.trigger('mousemove', { clientX: 10 })
      expect(w!.find('.chart-read').text()).toContain('Ann, at Ashvale')
      await w!.findAll('.chart-svg.lines g')[1]!.trigger('mousemove', { clientX: 10 })
      expect(w!.find('.chart-read').text()).toContain('Ben, off this map')
    })
  })

  describe('how far apart', () => {
    const apart = (o: object = {}): ChartState => ({
      ...FRAME, chart: 'apart', people: [ANN, BEN], a: 'ann', b: 'ben', unit: 'mi',
      points: [10, null, 40, 20], when: ['1', '2', '3', '4'], met: 'each other', ...o,
    })

    it('says how far apart they ever got, and what the pointer is over', async () => {
      make(apart())
      expect(w!.find('.chart-read').text()).toBe('Furthest apart: 40 mi, 3')
      const plot = w!.find('.chart-plot')
      sizePlot(plot.element)
      await plot.trigger('mousemove', { clientX: 0 })
      expect(w!.find('.chart-read').text()).toBe('1: 10 mi apart')
      await plot.trigger('mousemove', { clientX: 333 })
      expect(w!.find('.chart-read').text()).toBe('2: not both on this map')
      await plot.trigger('mouseleave')
      expect(w!.find('.chart-read').text()).toBe('Furthest apart: 40 mi, 3')
      // The line breaks where either is off the map.
      expect(w!.find('.apart-line').attributes('d')).toMatch(/^M0\.0 [\d.]+M666\.7 4\.0L1000\.0 [\d.]+$/)
    })

    it('either end can be changed; the other is kept', async () => {
      make(apart())
      const [from, to] = w!.findAll('.chart-pick')
      await to!.setValue('ann')
      await from!.setValue('ben')
      expect(w!.emitted('ask')).toEqual([[{ a: 'ann', b: 'ann' }], [{ a: 'ben', b: 'ben' }]])
      // Nobody is measured from themselves.
      expect(to!.findAll('option')[0]!.attributes('disabled')).toBeDefined()
    })

    it('says when they never met, or the first met nobody', () => {
      expect(make(apart({ met: 'others' })).findAll('.chart-read')[0]!.text()).toBe('Ann and Ben never met.')
      expect(make(apart({ met: 'nobody' })).findAll('.chart-read')[0]!.text()).toBe('Ann never met anyone else on the map.')
      expect(make(apart()).findAll('.chart-read')).toHaveLength(1)
    })
  })

  describe('the tables', () => {
    const row = (id: string, name: string, trips: number) => ({
      id, name, colour: '#000', trips, places: 1, road: 0, roadText: '—', distance: 0, distanceText: '—',
      first: 0, firstText: '1 AD', last: 0, lastText: '2 AD',
    })
    const tables = (): ChartState => ({
      ...FRAME, chart: 'tables', people: [row('ann', 'Ann', 1), row('ben', 'Ben', 5), row('cy', 'Cy', 3)],
      places: [{ id: 'ash', name: 'Ashvale', people: 2, visits: 4, time: 9, timeText: '9 days', most: 2 }],
    })
    const names = () => w!.findAll('tbody tr').map(r => r.find('td').text())

    it('people most-travelled first; a header sorts by it, again the other way; names start A to Z', async () => {
      make(tables())
      expect(names()).toEqual(['Ben', 'Cy', 'Ann'])
      const th = w!.findAll('th')
      await th[1]!.trigger('click')
      expect(names()).toEqual(['Ann', 'Cy', 'Ben'])
      await th[0]!.trigger('click')
      expect(names()).toEqual(['Ann', 'Ben', 'Cy'])
      expect(th[0]!.classes()).toContain('on')
    })

    it('a person row picks them out and flies; a place row opens its chart', async () => {
      make(tables())
      const ben = w!.findAll('tbody tr')[0]!
      await ben.trigger('click', { detail: 1 })
      await ben.trigger('dblclick')
      expect(sent()).toEqual([{ kind: 'spot', id: 'ben' }, { kind: 'fly', id: 'ben' }])

      await w!.findAll('.chart-toggle')[1]!.trigger('click')
      expect(names()).toEqual(['Ashvale'])
      expect(w!.findAll('tbody td').map(t => t.text())).toEqual(['Ashvale', '2', '4', '9 days', '2'])
      await w!.find('tbody tr').trigger('click')
      expect(w!.emitted('go')).toEqual([['crowd', { place: 'ash' }]])
    })

    it('an empty table says so', async () => {
      make({ ...FRAME, chart: 'tables', people: [], places: [] })
      expect(w!.find('.side-note').text()).toBe('Nobody shown turns up in this stretch of the story.')
      await w!.findAll('.chart-toggle')[1]!.trigger('click')
      expect(w!.find('.side-note').text()).toBe('Nobody shown was at a place on this map.')
    })
  })

  describe('who met whom', () => {
    it('a cell each way per pair; a click measures the two apart', async () => {
      make({ ...FRAME, chart: 'met', people: [{ ...ANN, n: 2 }, { ...BEN, n: 2 }], pairs: [[0, 1, 2]] })
      const cells = w!.findAll('.met-cell')
      expect(cells).toHaveLength(2)
      await cells[0]!.trigger('mouseenter')
      expect(w!.find('.chart-read').text()).toContain('Ann & Ben: 2 events together')
      await cells[1]!.trigger('click')
      expect(w!.emitted('go')).toEqual([['apart', { a: 'ben', b: 'ann' }]])
    })

    it('shows the best-connected that fit, and the rest on asking', async () => {
      const people = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, name: `Person ${i}`, colour: '#000', n: 1 }))
      make({ ...FRAME, chart: 'met', people, pairs: [[0, 29, 1]] })
      expect(w!.findAll('.met-who')).toHaveLength(26)
      expect(w!.findAll('.met-cell')).toHaveLength(0)
      await w!.find('.chart-more').trigger('click')
      expect(w!.findAll('.met-who')).toHaveLength(30)
      expect(w!.findAll('.met-cell')).toHaveLength(2)
      expect(w!.find('.chart-more').exists()).toBe(false)
    })

    it('everyone met and every road, once asked for, are still there after a tab away', async () => {
      const people = Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, name: `Person ${i}`, colour: '#000', n: 1 }))
      const links = Array.from({ length: 32 }, (_, i) => ({ from: `a${i}`, to: `b${i}`, trips: 1, people: 1 }))
      const metChart: ChartState = { ...FRAME, chart: 'met', people, pairs: [[0, 1, 1]] }
      const sankeyChart: ChartState = { ...FRAME, chart: 'sankey', places: [], links }
      make(metChart)
      await w!.find('.chart-more').trigger('click')
      await w!.setProps({ chart: sankeyChart })
      expect(w!.findAll('.sankey-bands path')).toHaveLength(30)
      await w!.find('.chart-more').trigger('click')
      await w!.setProps({ chart: strips() })
      await w!.setProps({ chart: metChart })
      expect(w!.findAll('.met-who')).toHaveLength(30)
      await w!.setProps({ chart: sankeyChart })
      expect(w!.findAll('.sankey-bands path')).toHaveLength(32)
    })

    it('pointing at a name says it on the line above', async () => {
      make({ ...FRAME, chart: 'met', people: [{ ...ANN, n: 2 }, { ...BEN, n: 2 }], pairs: [[0, 1, 2]] })
      await w!.find('.met-who').trigger('mouseenter')
      expect(w!.find('.chart-read').text()).toMatch(/^Ann: 2 events with someone else shown/)
      expect(sent()).toEqual([{ kind: 'hover', id: 'ann' }])
    })
  })

  describe('flows', () => {
    it('a band per road, its places on either side opening their charts', async () => {
      make({
        ...FRAME, chart: 'sankey', places: [{ id: 'ash', name: 'Ashvale' }, { id: 'bel', name: 'Belmoor' }],
        links: [{ from: 'ash', to: 'bel', trips: 3, people: 2 }],
      })
      expect(w!.findAll('.sankey-side')[0]!.text()).toBe('Ashvale')
      expect(w!.findAll('.sankey-side')[1]!.text()).toBe('Belmoor')
      await w!.find('.sankey-bands path').trigger('mouseenter')
      expect(w!.find('.chart-read').text()).toBe('Ashvale → Belmoor: 3 journeys by 2 people')
      await w!.findAll('.sankey-node')[1]!.trigger('click')
      expect(w!.emitted('go')).toEqual([['crowd', { place: 'bel' }]])
    })

    it('the busiest roads first, and the quieter ones on asking', async () => {
      const links = Array.from({ length: 32 }, (_, i) => ({ from: `a${i}`, to: `b${i}`, trips: 1, people: 1 }))
      make({ ...FRAME, chart: 'sankey', places: [], links })
      expect(w!.findAll('.sankey-bands path')).toHaveLength(30)
      expect(w!.find('.chart-more').text()).toBe('+2 quieter roads')
      await w!.find('.chart-more').trigger('click')
      expect(w!.findAll('.sankey-bands path')).toHaveLength(32)
    })
  })
})
