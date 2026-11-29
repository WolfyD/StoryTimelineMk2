/**
 * A date range on the map, read as a summary: one lane per way between two pins as wide as the people
 * who used it, a soft disc at each pin for the time spent there (or the comings and goings), an amber
 * ring where enough of them met, a hover card for each, and the same range in words for the cast window.
 *
 * Who is followed and over which dates is the page's to say (`job`); this works it out, at most once a
 * frame and never while a hand is on the scrubber, and draws it into the stage's `summary` group.
 */
import { ref, shallowRef, computed, watch, onScopeDispose, type Ref } from 'vue'
import Konva from 'konva'
import { plural } from '@/utils/plural'
import { placeTip } from '@/utils/modal'
import {
    arc, fanRadius, sideways, strandOffsets, strandWeight,
    BOW_STEPS, DWELL_MAX, FAN_GAP, FAN_RADIUS, GATHER_MIN, STRAND_GAP,
} from '@/utils/mapPaths'
import { summarise, type Journey, type Lane, type RangeSummary } from '@/utils/mapSummary'
import type { CastTiming, RangeFacts } from '@/utils/mapCast'
import type { MapPlacesShow } from '@/utils/timelinePrefs'
import type { MapStageNodes } from '@/composables/useMapStage'
import type { MapItem } from '@/types/models'

/** What a summary is worked out from: the people followed and the window's two ends. */
export interface SummaryJob {
    journeys: Journey[]
    lo: number
    hi: number
}

/** How faint a summary is while the handles are away from the window it was worked out for. */
export const STALE_ALPHA = 0.35
/** The traffic tint's two ends: more set off from here, and more came here. */
const LEFT_RGB = [251, 146, 60]
const CAME_RGB = [56, 189, 248]
/** Screen-pixel width of a summary lane for one person; more people multiply it (`strandWeight`). */
const LANE_WIDTH = 3
/** How far a lane bows. The same way for both directions, so a two-way road opens into two lanes. */
const LANE_BOW = 0.16

export function useRangeSummary(o: {
    ms: MapStageNodes
    cost: CastTiming
    zoom: Ref<number>
    current: Ref<MapItem | null>
    /** What the summary is worked out from, or null outside a range. */
    job: () => SummaryJob | null
    /** Every place as the id of the pin that stands for it here. */
    pinOf: () => (locId: string) => string | null
    /** A hand on the scrubber: the summary waits for it to lift, and the last one stays up, faded. */
    holding: Ref<boolean>
    /** How many of a range's roads are drawn in full; 0 is all. The rest are faint. */
    roadsShown: Ref<number>
    /** What the soft disc at each place measures: time spent there, or comings and goings. */
    placesShow: Ref<MapPlacesShow>
    nameOf: (characterId: string) => string
    /** How bright something drawn for these people is, with someone picked out or not. */
    lightFor: (ids: readonly string[]) => number
    dateOf: (at: number) => string
    howLong: (years: number) => string
    scalePins: () => void
}) {
    const { ms, cost, roadsShown, placesShow, nameOf, lightFor, howLong } = o

    /**
     * What a summary is worked out from. The summary itself is not a computed: a drag of the handles would
     * work it out on every pointer move, and it is the slow part.
     */
    const summaryJob = computed(o.job)

    /**
     * Everything the followed cast did inside the window, in pins on this map. Null outside a range.
     * See `summarise`: one lane per way between two pins, as wide as the people who used it.
     */
    const rangeSummary = shallowRef<RangeSummary | null>(null)

    let summaryFrame = 0
    /** Whether the summary on the map is for a window the handles have since left. */
    let summaryStale = false

    /** At most once a frame, and not at all while the handles are held — the dots follow the hand alone. */
    function queueSummary() {
        cancelAnimationFrame(summaryFrame)
        if (o.holding.value && summaryJob.value) {
            summaryStale = true
            ms.summary?.opacity(STALE_ALPHA)
            ms.layer?.batchDraw()
            return
        }
        summaryFrame = requestAnimationFrame(() => {
            summaryFrame = 0
            const t0 = performance.now()
            const next = summaryJob.value
            summaryStale = false
            rangeSummary.value = next && summarise(next.journeys, next.lo, next.hi, o.pinOf(), GATHER_MIN)
            cost.sum = performance.now() - t0
        })
    }

    watch(summaryJob, queueSummary)
    watch(o.holding, held => { if (!held && summaryStale) queueSummary() })

    /** A hover card over the map: a road, a stay or a meeting, said in words. */
    const tip = ref<{ x: number; y: number; lines: string[] } | null>(null)
    const tipEl = ref<HTMLElement | null>(null)

    // Placed once drawn, since how far it has to stand off depends on how big it came out.
    watch(tip, t => { if (t) placeTip(tipEl.value, t.x, t.y) }, { flush: 'post' })

    const nameOfPin = (id: string) => o.current.value?.Locations.find(l => l.Id === id)?.Name || 'a place'

    /** What a lane's hover card says: which way, how often, who, and when. */
    function laneLines(lane: Lane): string[] {
        const people = lane.byWho.size
        const who = [...lane.byWho].sort((x, y) => y[1] - x[1])
        const names = who.slice(0, 8).map(([id, n]) => (n > 1 ? `${nameOf(id)} ×${n}` : nameOf(id)))
        if (who.length > 8) names.push(`and ${who.length - 8} more`)
        const dates = lane.when.slice(0, 4).map(o.dateOf).join(' · ') + (lane.when.length > 4 ? ` +${lane.when.length - 4}` : '')
        return [
            `${nameOfPin(lane.from)} → ${nameOfPin(lane.to)}`,
            `${plural(lane.trips, 'journey')} by ${plural(people, 'person', 'people')}`,
            names.join(', '),
            dates,
        ]
    }

    /** Hover wiring for one summary node: the card follows the pointer, and goes when it leaves. */
    function tipOn(node: Konva.Node, lines: () => string[]) {
        node.on('mouseenter mousemove', e => { tip.value = { x: e.evt.clientX, y: e.evt.clientY, lines: lines() } })
        node.on('mouseleave', () => { tip.value = null })
    }

    /**
     * The range on the map: a lane per way between two pins with chevrons saying which way and a ×N where
     * the same people went more than once; a soft disc at each pin as big as the time spent there; and an
     * amber ring where enough of them met.
     *
     * ponytail: rebuilt from nothing on every change, where the moment view pools its nodes. A range has a
     * road per pair of places rather than a node per step, so it is a few dozen nodes; pool them if a drag
     * of the handles ever stutters.
     */
    function paintSummary() {
        if (!ms.summary) return
        const t0 = performance.now()
        ms.summary.destroyChildren()
        ms.summary.opacity(summaryStale ? STALE_ALPHA : 1)
        tip.value = null
        const sum = rangeSummary.value
        const map = o.current.value
        if (!sum || !map) { ms.layer?.batchDraw(); return }

        const pinAt = (id: string) => {
            const loc = map.Locations.find(l => l.Id === id)
            return loc ? { x: loc.X * ms.baseW, y: loc.Y * ms.baseH } : null
        }
        const z = ms.stage?.scaleX() || 1

        // Stays first, under the roads: a disc is where the roads come from, not something on top of them.
        // Or, asked for, the traffic: as big as the comings and goings, orange where more left than came and
        // sky blue where more came than left — where people gather to, and where they are sent out from.
        const flow = placesShow.value === 'flow'
        const discs = flow
            ? [...new Set([...sum.arrivals.keys(), ...sum.departures.keys()])]
                .map(pin => [pin, (sum.arrivals.get(pin) ?? 0) + (sum.departures.get(pin) ?? 0)] as const)
            : [...sum.stays]
        const largest = Math.max(0, ...discs.map(d => d[1]))
        for (const [pin, amount] of discs) {
            const at = pinAt(pin)
            const r = largest > 0 ? DWELL_MAX * 1.6 * Math.sqrt(amount / largest) : 0
            if (!at || r < 3) continue
            const came = sum.arrivals.get(pin) ?? 0
            const left = sum.departures.get(pin) ?? 0
            const k = came / Math.max(1, came + left)
            const tint = flow ? LEFT_RGB.map((c, i) => Math.round(c + (CAME_RGB[i]! - c) * k)).join(', ') : '226, 232, 240'
            const disc = new Konva.Group({ name: 'cast-mark', ...at })
            disc.add(new Konva.Circle({
                radius: r + 8, fill: `rgba(${tint}, ${flow ? 0.22 : 0.13})`,
                stroke: `rgba(${tint}, ${flow ? 0.7 : 0.45})`, strokeWidth: 1,
            }))
            tipOn(disc, () => flow
                ? [nameOfPin(pin), `${plural(came, 'arrival')}, ${plural(left, 'departure')}`]
                : [nameOfPin(pin), `${howLong(amount)} spent here, everyone together`])
            ms.summary.add(disc)
        }

        // Past "Roads shown", a road is one faint hairline: still there to hover, not there to read.
        const full = roadsShown.value || sum.lanes.length
        /** Each party's label goes on the longest road of theirs on screen, where there is room for it. */
        const partyAt = new Map<string, { at: { x: number; y: number }; len: number; colour: string }>()
        // Quietest first, so the busiest roads are drawn over them.
        for (let li = sum.lanes.length - 1; li >= 0; li--) {
            const lane = sum.lanes[li]!
            const a = pinAt(lane.from)
            const b = pinAt(lane.to)
            if (!a || !b) continue
            if (li >= full) {
                const line = new Konva.Line({
                    points: arc(a, b, LANE_BOW, BOW_STEPS).flatMap(p => [p.x, p.y]),
                    stroke: lane.strands[0]!.colour, strokeWidth: 1, strokeScaleEnabled: false,
                    lineCap: 'round', lineJoin: 'round', opacity: 0.25 * lightFor([...lane.byWho.keys()]),
                    hitStrokeWidth: 8,
                })
                tipOn(line, () => laneLines(lane))
                ms.summary.add(line)
                continue
            }
            const widths = lane.strands.map(s => LANE_WIDTH * strandWeight(s.ids.length))
            const offsets = strandOffsets(widths, STRAND_GAP)
            lane.strands.forEach((strand, i) => {
                const [sa, sb] = sideways(a, b, offsets[i]! / z)
                const line = new Konva.Line({
                    points: arc(sa, sb, LANE_BOW, BOW_STEPS).flatMap(p => [p.x, p.y]),
                    stroke: strand.colour, strokeWidth: widths[i]!, strokeScaleEnabled: false,
                    lineCap: 'round', lineJoin: 'round', opacity: 0.8 * lightFor(strand.ids),
                    hitStrokeWidth: Math.max(12, widths[i]! + 6),
                })
                tipOn(line, () => laneLines(lane))
                ms.summary!.add(line)
            })

            // Chevrons on the middle line, pointing the way the lane runs: one per stretch of about a
            // hundred and forty pixels on screen, and never none.
            const mid = arc(a, b, LANE_BOW, 40)
            const across = widths.reduce((s, w) => s + w, 0)
            const size = (3 + across / 2) / z
            const screenLen = Math.hypot(b.x - a.x, b.y - a.y) * z
            const count = Math.max(1, Math.floor(screenLen / 140))
            for (let k = 1; k <= count; k++) {
                const i = Math.round((k / (count + 1)) * 40)
                const p = mid[i]!, q = mid[Math.min(40, i + 1)]!, prev = mid[Math.max(0, i - 1)]!
                const len = Math.hypot(q.x - prev.x, q.y - prev.y) || 1
                const tx = (q.x - prev.x) / len, ty = (q.y - prev.y) / len
                ms.summary.add(new Konva.Line({
                    points: [
                        p.x - tx * size - ty * size, p.y - ty * size + tx * size,
                        p.x, p.y,
                        p.x - tx * size + ty * size, p.y - ty * size - tx * size,
                    ],
                    stroke: '#0f172a', strokeWidth: 1.5, strokeScaleEnabled: false,
                    lineCap: 'round', lineJoin: 'round', opacity: 0.85, listening: false,
                }))
            }

            // The same people over and over is a count, not a thicker line.
            if (lane.trips > lane.byWho.size) {
                const tag = new Konva.Group({ name: 'cast-mark', ...mid[20]!, listening: false })
                tag.add(new Konva.Text({
                    text: `×${lane.trips}`, fontSize: 11, fontStyle: 'bold', fill: '#f8fafc', x: 5, y: -14,
                    stroke: '#0f172a', strokeWidth: 3, fillAfterStrokeEnabled: true,
                }))
                ms.summary.add(tag)
            }

            for (const s of lane.strands) {
                if (!s.party || (partyAt.get(s.party)?.len ?? -1) >= screenLen) continue
                partyAt.set(s.party, { at: mid[20]!, len: screenLen, colour: s.colour })
            }
        }

        // "Mira + 6": a band that went everywhere together, named on the road where it is easiest to read.
        // Stacked where two share a road, rather than printed over each other.
        const stacked = new Map<string, number>()
        for (const p of sum.parties) {
            const where = partyAt.get(p.id)
            if (!where) continue
            const key = `${Math.round(where.at.x)},${Math.round(where.at.y)}`
            const nth = stacked.get(key) ?? 0
            stacked.set(key, nth + 1)
            const tag = new Konva.Group({ name: 'cast-mark', ...where.at, listening: false, opacity: lightFor(p.ids) })
            tag.add(new Konva.Text({
                text: `${nameOf(p.id)} + ${p.ids.length - 1}`, fontSize: 11, fontStyle: 'bold',
                fill: where.colour, x: 5, y: 4 + nth * 13,
                stroke: '#0f172a', strokeWidth: 3, fillAfterStrokeEnabled: true,
            }))
            ms.summary.add(tag)
        }

        for (const [pin, count] of sum.meetings) {
            const at = pinAt(pin)
            if (!at) continue
            const r = fanRadius(count, FAN_GAP, FAN_RADIUS) + 11
            const mark = new Konva.Group({ name: 'cast-mark', ...at })
            mark.add(new Konva.Circle({
                radius: r, fill: 'rgba(251, 191, 36, 0.08)', stroke: '#fbbf24', strokeWidth: 1.5, dash: [3, 4],
            }))
            mark.add(new Konva.Text({
                text: String(count), fontSize: 11, fontStyle: 'bold', fill: '#fbbf24',
                stroke: '#0f172a', strokeWidth: 3, fillAfterStrokeEnabled: true,
                x: r * 0.7 + 1, y: -r * 0.7 - 11,
            }))
            tipOn(mark, () => [nameOfPin(pin), `${count} of them here together at once`])
            ms.summary.add(mark)
        }

        o.scalePins()
        ms.layer?.batchDraw()
        cost.draw = performance.now() - t0
    }

    watch([rangeSummary, roadsShown, placesShow], () => paintSummary())
    // Strand spacing and chevron size are screen pixels on map-unit lines.
    watch(o.zoom, () => { if (rangeSummary.value) paintSummary() })

    /** The range in words, for the cast window: how much moved, the busiest road, the longest stay. */
    const rangeFacts = computed<RangeFacts | null>(() => {
        const sum = rangeSummary.value
        if (!sum) return null
        const trips = sum.lanes.reduce((s, l) => s + l.trips, 0)
        // `summarise` already ranks them busiest first.
        const busiest = sum.lanes[0]
        const stay = [...sum.stays].sort((x, y) => y[1] - x[1])[0]
        const meetings = [...sum.meetings].sort((x, y) => y[1] - x[1])
        return {
            moved: sum.travellers,
            trips,
            roads: sum.lanes.length,
            busiest: busiest && {
                text: `${nameOfPin(busiest.from)} → ${nameOfPin(busiest.to)}`,
                people: busiest.byWho.size,
            },
            stay: stay && { text: nameOfPin(stay[0]), long: howLong(stay[1]) },
            meetings: meetings.slice(0, 3).map(([pin, n]) => ({ text: nameOfPin(pin), n })),
            faint: roadsShown.value ? Math.max(0, sum.lanes.length - roadsShown.value) : 0,
            parties: [...sum.parties]
                .sort((x, y) => y.ids.length - x.ids.length)
                .slice(0, 3)
                .map(p => `${nameOf(p.id)} + ${p.ids.length - 1}`),
        }
    })

    onScopeDispose(() => cancelAnimationFrame(summaryFrame))

    return { rangeSummary, rangeFacts, tip, tipEl, paintSummary }
}
