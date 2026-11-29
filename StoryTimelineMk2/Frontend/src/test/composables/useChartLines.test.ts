/**
 * The cast charts' lines (`useChartLines`): the storyline's paths and the weave's threads, names and
 * bands, in the charts' own SVG units. Where people sit is storyline.test.ts's and mapCharts.test.ts's;
 * this is what is drawn through it. ChartTimeFrame.test.ts proves the frame draws these.
 */
import { describe, it, expect, vi } from 'vitest'
import { furthest, useChartLines } from '@/composables/useChartLines'
import type { ChartState } from '@/utils/mapCast'

// A place's colour is a hashed hsl; a fixed one shows which place it was asked for.
vi.mock('@/utils/relationsGraph', () => ({ categoryColor: (id: string) => `c-${id}` }))

const FRAME = { kind: 'chart', lo: 0, hi: 100, ticks: [] }
const lines = (c: object) => useChartLines(() => ({ ...FRAME, ...c }) as unknown as ChartState)
const N = (n: number) => Array<null>(n).fill(null)
const ANN = { id: 'ann', name: 'Ann', colour: '#f00' }
const BEN = { id: 'ben', name: 'Ben', colour: '#0f0' }

describe('useChartLines — along time', () => {
    it('a moment is its share of the chart, the ends hold anything past them, and no span is the start', () => {
        const { across } = lines({ chart: 'strips', people: [] })
        expect([across(25), across(0), across(100), across(-10), across(150)]).toEqual([0.25, 0, 1, 0, 1])
        expect(lines({ chart: 'strips', people: [], lo: 50, hi: 150 }).across(75)).toBe(0.25)
        expect(lines({ chart: 'strips', people: [], lo: 5, hi: 5 }).across(5)).toBe(0)
        expect(lines({ chart: 'strips', people: [], lo: 9, hi: 5 }).across(7)).toBe(0)
    })

    it('the furthest two people got is the top of how far apart, and 0 if never both there', () => {
        expect(furthest([null, 3, 7, null, 5])).toBe(7)
        expect(furthest([null, null])).toBe(0)
        expect(furthest([])).toBe(0)
    })
})

describe('useChartLines — the storyline', () => {
    const story = (o: object = {}) => lines({
        chart: 'story', rows: [{ id: 'ash', name: 'Ashvale' }, { id: 'bel', name: 'Belmoor' }],
        people: [
            { ...ANN, runs: [[{ pin: 'ash', from: 0, to: 40 }, { pin: 'bel', from: 60, to: 100 }]] },
            { ...BEN, runs: [[{ pin: 'ash', from: 10, to: 20 }], [{ pin: 'bel', from: 70, to: 80 }]] },
        ],
        ...o,
    })

    it('a path per person: along each row while they stay, straight across where they travel', () => {
        const { lineSet, storyLayout } = story()
        expect(lineSet.value).toEqual([
            { ...ANN, d: 'M0.0 7.5L400.0 7.5L600.0 27.5L1000.0 27.5' },
            // Out of the story between two runs: each run starts afresh.
            { ...BEN, d: 'M100.0 12.5L200.0 12.5M700.0 32.5L800.0 32.5' },
        ])
        expect(storyLayout.value).toMatchObject({ rows: [{ top: 0, height: 20 }, { top: 20, height: 20 }], height: 40 })
    })

    it('a stay is drawn where it falls in the stretch shown', () => {
        expect(story({ hi: 200 }).lineSet.value[0]!.d).toBe('M0.0 7.5L200.0 7.5L300.0 27.5L500.0 27.5')
    })

    it('another chart has no storyline', () => {
        const { lineSet, storyLayout } = lines({ chart: 'strips', people: [] })
        expect(storyLayout.value).toBeNull()
        expect(lineSet.value).toEqual([])
    })
})

describe('useChartLines — the weave', () => {
    const weave = (people: object[], places = [{ id: 'ash', name: 'Ashvale' }]) => lines({ chart: 'weave', places, people }).weaveLines.value

    it('a thread level through each column, bending into the next, as one path while they are in the story', () => {
        const [ann, ben] = weave([
            { ...ANN, at: [...Array(30).fill('ash'), 'bel', 'bel'] },
            { ...BEN, at: [null, null, ...Array(28).fill('ash'), null, '~'] },
        ]).lines
        expect(ann!.d).toMatch(/^M0\.0 18\.0L18\.8 18\.0C25\.0 18\.0 25\.0 18\.0 31\.3 18\.0L50\.0 18\.0C/)
        expect(ann!.d).toMatch(/C962\.5 18\.0 962\.5 18\.0 968\.8 18\.0L1000\.0 18\.0$/)
        expect(ann!.d.match(/M/g)).toHaveLength(1)
        // Out of the story for a column: two paths, the second off this map on their own.
        expect(ben!.d).toMatch(/^M62\.5 28\.0L81\.3 28\.0C/)
        expect(ben!.d).toMatch(/L937\.5 28\.0M968\.8 46\.0L1000\.0 46\.0$/)
        expect([ann!.first, ann!.start, ben!.first, ben!.start]).toEqual([0, 18, 2, 28])
    })

    it('a thread that moves bends from one height to the next', () => {
        const [, ben] = weave([{ ...ANN, at: ['ash', 'ash', ...N(30)] }, { ...BEN, at: ['ash', 'bel', ...N(30)] }]).lines
        expect(ben!.d).toMatch(/^M0\.0 28\.0L18\.8 28\.0C25\.0 28\.0 25\.0 (\d+\.\d) 31\.3 \1L62\.5 \1$/)
        expect(ben!.d).not.toContain('C25.0 28.0 25.0 28.0')
    })

    it('names down the left, pushed apart where they would touch, and a dotted lead to a thread that starts late', () => {
        const w = weave([
            { id: 'a', name: 'A', colour: '#f00', at: ['ash', ...N(31)] },
            { id: 'b', name: 'B', colour: '#0f0', at: [null, 'ash', ...N(30)] },
            { id: 'c', name: 'C', colour: '#00f', at: [null, null, 'ash', ...N(29)] },
        ], [])
        expect(w.names).toEqual([
            { id: 'a', name: 'A', colour: '#f00', top: 18 },
            { id: 'b', name: 'B', colour: '#0f0', top: 28 },
            { id: 'c', name: 'C', colour: '#00f', top: 38 },
        ])
        expect(w.lines.map(l => [l.d, l.lead])).toEqual([
            ['M0.0 18.0L31.3 18.0', ''],
            ['M31.3 18.0L62.5 18.0', 'M0 28.0L31.3 18.0'],
            ['M62.5 18.0L93.8 18.0', 'M0 38.0L62.5 18.0'],
        ])
        // The names reach lower than the threads do: as tall as the lowest name.
        expect(w.height).toBe(43)
    })

    it('someone never in the story has no thread and no lead, and starts at the first column', () => {
        const [, ben] = weave([{ ...ANN, at: ['ash', ...N(31)] }, { ...BEN, at: N(32) }]).lines
        expect(ben).toMatchObject({ d: '', first: 0, start: 0, lead: '' })
    })

    it('as tall as its threads and the room above and below them', () => {
        expect(weave([{ ...ANN, at: ['ash', ...N(31)] }], []).height).toBe(36)
        expect(weave([{ ...ANN, at: ['ash', 'ash', ...N(30)] }, { ...BEN, at: ['ash', ...N(31)] }]).height).toBe(46)
    })

    it('a band behind each place\'s threads, in its colour, named where it is long enough', () => {
        const w = weave([
            { ...ANN, at: [...Array(29).fill('ash'), 'cor', 'bel', 'bel'] },
            { ...BEN, at: ['ash', 'ash', 'ash', ...N(29)] },
        ])
        expect(w.bands.map(({ d: _, ...b }) => b)).toEqual([
            { key: 'ash@0', place: 'ash', name: 'Ashvale', colour: 'c-ash', left: '0%', width: '90.625%', top: 13, named: true },
            { key: 'cor@29', place: 'cor', name: '', colour: 'c-cor', left: '90.625%', width: '3.125%', top: 13, named: false },
            { key: 'bel@30', place: 'bel', name: '', colour: 'c-bel', left: '93.75%', width: '6.25%', top: 13, named: false },
        ])
        expect(w.places).toEqual(new Map([['ash', 'Ashvale']]))
    })

    it('three columns are enough to be named', () => {
        expect(weave([{ ...ANN, at: ['ash', 'ash', 'ash', ...N(29)] }]).bands[0]!.named).toBe(true)
    })

    it('a band runs along its top edge and back along its bottom one, bending where it changes', () => {
        const [one] = weave([{ ...ANN, at: ['ash', ...N(31)] }]).bands
        expect(one!.d).toBe('M0.0 13.0L31.3 13.0L31.3 23.0L0.0 23.0Z')
        const [two] = weave([{ ...ANN, at: ['ash', 'ash', ...N(30)] }, { ...BEN, at: ['ash', ...N(31)] }]).bands
        expect(two!.d).toBe('M0.0 13.0L18.8 13.0C25.0 13.0 25.0 13.0 31.3 13.0L62.5 13.0L62.5 23.0L31.3 23.0C25.0 23.0 25.0 33.0 18.8 33.0L0.0 33.0Z')
    })

    it('another chart has no weave', () => {
        expect(lines({ chart: 'strips', people: [] }).weaveLines.value).toEqual({ lines: [], names: [], bands: [], places: new Map(), height: 0 })
        expect(lines({ chart: 'weave', places: [], people: [{ ...ANN, at: ['ash'] }] }).lineSet.value).toHaveLength(1)
    })
})
