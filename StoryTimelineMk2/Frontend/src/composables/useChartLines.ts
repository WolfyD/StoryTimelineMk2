/**
 * The cast window's charts drawn as lines across time: the storyline's, a line per person along a row per
 * place, and the weave's, threads that run together while their people are together over a band per place.
 * Worked out in the charts' own SVG units, `W` wide, which stretch to the window. ChartTimeFrame draws them.
 */
import { computed } from 'vue'
import type { ChartState } from '@/utils/mapCast'
import { COLUMNS, weaveBands, weaveLayout, weaveNames } from '@/utils/mapCharts'
import { categoryColor } from '@/utils/relationsGraph'
import { layoutStory } from '@/utils/storyline'

/** A chart's own width in SVG units: stretched to the window, and its lines keep their width. */
export const W = 1000

/** One lane of a row, and the room round a row, in pixels. */
const STORY_GAP = 5
const STORY_PAD = 10

/** Between two threads at one place, in pixels: a thread's name is as tall. */
export const WEAVE_GAP = 10
/** From one place's last thread to the next place's first: room for two band edges and a place's name. */
const WEAVE_BETWEEN = 28
/** Above the top thread: its band's edge and name. */
const WEAVE_PAD = 18
/** How far a band reaches past its outermost threads. */
const BAND_PAD = 5
/** Columns a band needs before it is named on the chart; a shorter one is named by the line above. */
const BAND_NAMED = 3

/** The furthest two people ever got, or 0: the top of how far apart. */
export const furthest = (points: (number | null)[]) => points.reduce<number>((m, v) => (v !== null && v > m ? v : m), 0)

const f = (n: number) => n.toFixed(1)
/**
 * Through one height per column from column `k0`: level for most of each column, then an S-bend into
 * the next, so a move reads as a move. `back` goes right to left, for a band's lower edge.
 */
function wave(k0: number, vs: number[], back = false) {
    const cw = W / COLUMNS
    let d = back ? '' : `M${f(k0 * cw)} ${f(vs[0]!)}`
    const at = (i: number) => {
        const x = (k0 + i) * cw
        const v = vs[i]!
        const next = vs[i + 1]
        if (next === undefined) return back ? `L${f(x + cw)} ${f(v)}L${f(x)} ${f(v)}` : `L${f(x + cw)} ${f(v)}`
        const mid = f(x + cw * 0.8)
        return back
            ? `C${mid} ${f(next)} ${mid} ${f(v)} ${f(x + cw * 0.6)} ${f(v)}L${f(x)} ${f(v)}`
            : `L${f(x + cw * 0.6)} ${f(v)}C${mid} ${f(v)} ${mid} ${f(next)} ${f(x + cw)} ${f(next)}`
    }
    for (let i = 0; i < vs.length; i++) d += at(back ? vs.length - 1 - i : i)
    return d
}

export function useChartLines(chart: () => ChartState) {
    const story = computed(() => { const c = chart(); return c.chart === 'story' ? c : null })
    const weave = computed(() => { const c = chart(); return c.chart === 'weave' ? c : null })

    /** Where a moment is across the chart, as a share of it. */
    function across(t: number) {
        const c = chart()
        return c.hi > c.lo ? Math.min(1, Math.max(0, (t - c.lo) / (c.hi - c.lo))) : 0
    }

    const storyLayout = computed(() => story.value && layoutStory(story.value.rows, story.value.people, STORY_GAP, STORY_PAD))

    /** Each person as one path per run: along a row while they stay, straight down or up where they travel. */
    const storyLines = computed(() => {
        const s = story.value
        const l = storyLayout.value
        if (!s || !l) return []
        return s.people.map((p, pi) => ({
            id: p.id,
            name: p.name,
            colour: p.colour,
            d: p.runs.map((run, ri) => run
                .map((stay, si) => {
                    const y = l.ys[pi]![ri]![si]!.toFixed(1)
                    return `${si ? 'L' : 'M'}${(across(stay.from) * W).toFixed(1)} ${y}L${(across(stay.to) * W).toFixed(1)} ${y}`
                })
                .join('')).join(''),
        }))
    })

    const weaveLines = computed(() => {
        const c = weave.value
        if (!c) return { lines: [], names: [], bands: [], places: new Map<string, string>(), height: 0 }
        const at = c.people.map(p => p.at)
        const { ys, height } = weaveLayout(at, WEAVE_GAP, WEAVE_BETWEEN)
        const cw = W / COLUMNS
        const places = new Map(c.places.map(p => [p.id, p.name]))
        const lines = c.people.map((p, i) => {
            const y = ys[i]!.map(v => (v === null ? null : v + WEAVE_PAD))
            // A path per stretch in the story, split wherever they are out of it.
            const runs: { k0: number; vs: number[] }[] = []
            y.forEach((v, k) => {
                if (v === null) return
                if (y[k - 1] == null) runs.push({ k0: k, vs: [] })
                runs.at(-1)!.vs.push(v)
            })
            const first = Math.max(0, y.findIndex(v => v !== null))
            const d = runs.map(r => wave(r.k0, r.vs)).join('')
            return { id: p.id, name: p.name, colour: p.colour, d, first, start: y[first] ?? 0, lead: '' }
        })
        // Names down the left; one that is not level with the start of its thread gets a dotted lead to it.
        const tops = weaveNames(lines.map(l => ({ first: l.first, y: l.start })), WEAVE_GAP)
        const names = lines.map((l, i) => {
            const top = tops[i]!
            if (l.first || top !== l.start) l.lead = `M0 ${f(top)}L${f(l.first * cw)} ${f(l.start)}`
            return { id: l.id, name: l.name, colour: l.colour, top }
        })
        // Height alone says nothing, since a place moves up and down as people come and go: a band behind
        // each place's threads, and its name where it starts, say where they are.
        const bands = weaveBands(at, ys).map(b => {
            const top = b.tops.map(v => v + WEAVE_PAD - BAND_PAD)
            const bot = b.bots.map(v => v + WEAVE_PAD + BAND_PAD)
            return {
                key: `${b.place}@${b.k0}`,
                place: b.place,
                name: places.get(b.place) ?? '',
                colour: categoryColor(b.place),
                d: `${wave(b.k0, top)}${wave(b.k0, bot, true)}Z`,
                left: `${(b.k0 / COLUMNS) * 100}%`,
                width: `${(top.length / COLUMNS) * 100}%`,
                top: top[0]!,
                named: top.length >= BAND_NAMED,
            }
        })
        return { lines, names, bands, places, height: Math.max(height + 2 * WEAVE_PAD, ...tops.map(t => t + WEAVE_GAP / 2)) }
    })

    /** The storyline's lines or the weave's threads, whichever is up. */
    const lineSet = computed<{ id: string; name: string; colour: string; d: string; lead?: string }[]>(() =>
        story.value ? storyLines.value : weaveLines.value.lines)

    return { across, storyLayout, weaveLines, lineSet }
}
