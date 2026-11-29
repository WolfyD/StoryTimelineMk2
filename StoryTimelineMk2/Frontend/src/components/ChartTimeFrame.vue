<script setup lang="ts">
/**
 * The cast window's time charts, in the one frame they share: names down the left, the chart beside them,
 * dates along the bottom, one scroll for all three. It draws the storyline, the weave, busy places, one
 * place, the life strips and how far apart; useChartLines works out the lines.
 *
 * Over the whole story a click on the chart sets the map's clock; a range is drawn edge to edge, and a
 * click there would slide it out from under the pointer. A drag across zooms into the stretch it swept.
 */
import { computed, ref } from 'vue'
import { W, WEAVE_GAP, furthest, useChartLines } from '@/composables/useChartLines'
import { CLICK_TIP, PLACE_TIP, WHO_TIP, ZOOM_TIP, useChartPeople } from '@/composables/useChartPeople'
import type { CastCommand, CastState, ChartAsk, ChartId, ChartState } from '@/utils/mapCast'
import { COLUMNS, SLICES } from '@/utils/mapCharts'
import { formatDistance } from '@/utils/mapScale'
import { plural } from '@/utils/plural'

const props = defineProps<{ chart: ChartState; state: CastState }>()
const emit = defineEmits<{
    send: [command: CastCommand]
    go: [tab: ChartId, ask: ChartAsk]
    zoom: [stretch: { from: number; to: number }]
    menu: [e: MouseEvent, id: string]
}>()
/** The line above the chart. */
const readout = defineModel<string>('readout', { default: '' })
/** The sample of how far apart under the pointer, which the line above says. */
const apartAt = defineModel<number | null>('apartAt', { default: null })

type Of<K extends ChartId> = Extract<ChartState, { chart: K }>
/** The chart, while it is this one. */
const only = <K extends ChartId>(k: K) => computed(() => (props.chart.chart === k ? (props.chart as Of<K>) : null))
const story = only('story')
const strips = only('strips')
const heat = only('heat')
const crowd = only('crowd')
const apart = only('apart')
const weave = only('weave')

/** A person's or a place's row on the bar charts, in pixels. */
const ROW = 14

const { spot, hover, point, fly, menuOf, dim, lit, spotLast, toPlace } = useChartPeople({
    state: () => props.state,
    send: c => emit('send', c),
    go: (t, a) => emit('go', t, a),
    menu: (e, id) => emit('menu', e, id),
    readout,
})
const { across, storyLayout, weaveLines, lineSet } = useChartLines(() => props.chart)

// ── Time, left to right ────────────────────────────────────────────────────────

const whole = computed(() => props.state.clock.from === null)
/** What a click on the chart does, said where nothing in particular is under the pointer. */
const idle = computed(() => (whole.value ? CLICK_TIP : ZOOM_TIP))

const pct = (t: number) => `${across(t) * 100}%`
const wide = (b: { from: number; to: number }) => `${(across(b.to) - across(b.from)) * 100}%`

function clockClick(e: MouseEvent) {
    const c = props.chart
    if (!whole.value) return
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    emit('send', { kind: 'clock', at: c.lo + ((e.clientX - r.left) / Math.max(1, r.width)) * (c.hi - c.lo) })
}

/** The stretch being dragged across, as shares of the chart's width. */
const sweep = ref<{ x0: number; x1: number } | null>(null)
/** The press became a drag, so the click it ends in is not one. */
let swept = false

/** A drag across the chart zooms into the stretch it swept; a press that barely moves stays a click. */
function sweepStart(e: PointerEvent) {
    const c = props.chart
    if (e.button !== 0) return
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const x = (at: number) => Math.min(1, Math.max(0, (at - r.left) / Math.max(1, r.width)))
    swept = false
    const move = (m: PointerEvent) => {
        if (!swept && Math.abs(m.clientX - e.clientX) < 4) return
        swept = true
        sweep.value = { x0: x(e.clientX), x1: x(m.clientX) }
    }
    const end = (m: PointerEvent) => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        const s = sweep.value
        sweep.value = null
        if (m.type === 'pointercancel' || !s || Math.abs(s.x1 - s.x0) < 0.005) return
        const at = (k: number) => c.lo + k * (c.hi - c.lo)
        emit('zoom', { from: at(Math.min(s.x0, s.x1)), to: at(Math.max(s.x0, s.x1)) })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
}
function sweepClick(e: MouseEvent) {
    if (swept) e.stopPropagation()
}

// ── The weave's threads ────────────────────────────────────────────────────────

/** Along a thread, the line above says where its person was at that point. */
function pointThread(e: MouseEvent, p: { id: string; name: string }) {
    const c = weave.value
    const svg = (e.currentTarget as SVGElement).ownerSVGElement
    if (!c || !svg) return
    const r = svg.getBoundingClientRect()
    const k = Math.min(COLUMNS - 1, Math.max(0, Math.floor(((e.clientX - r.left) / Math.max(1, r.width)) * COLUMNS)))
    const pin = c.people.find(x => x.id === p.id)?.at[k]
    const where = pin === '~' ? ', off this map' : pin ? `, at ${weaveLines.value.places.get(pin) ?? 'a place'}` : ''
    readout.value = p.name + where + WHO_TIP
}

// ── Busy places, and one place ─────────────────────────────────────────────────

const heatCells = computed(() => {
    const c = heat.value
    if (!c) return []
    return c.cells.flatMap((row, r) => row.flatMap((n, k) => n
        ? [{
            key: `${r}-${k}`,
            r,
            k,
            o: 0.15 + (0.85 * n) / Math.max(1, c.max),
            text: `${c.rows[r]!.name}: ${plural(n, 'person', 'people')}, ${c.cuts[k]} – ${c.cuts[k + 1]}`,
        }]
        : []))
})

/** The strip of heads over one place's visitors, in pixels. */
const CROWD_H = 40
const crowdBars = computed(() => {
    const c = crowd.value
    if (!c) return []
    const most = Math.max(1, ...c.counts)
    return c.counts.flatMap((n, k) => n
        ? [{ k, h: (n / most) * (CROWD_H - 4), text: `${plural(n, 'person', 'people')}, ${c.cuts[k]} – ${c.cuts[k + 1]}` }]
        : [])
})

/** A lane of bars per person: the life strips, or one place's visitors under its strip of heads. */
const lanes = computed(() => {
    const c = strips.value ?? crowd.value
    const top = crowd.value ? CROWD_H : 0
    return c ? c.people.map((p, i) => ({ ...p, top: top + i * ROW })) : []
})

/** Place names down the side: the storyline's rows, as deep as their lanes, or the busy places'. */
const rowNames = computed(() => {
    const l = storyLayout.value
    if (story.value && l) return story.value.rows.map((r, i) => ({ ...r, top: l.rows[i]!.top, height: l.rows[i]!.height }))
    return heat.value?.rows.map((r, i) => ({ ...r, top: i * ROW, height: ROW })) ?? []
})

// ── How far apart ──────────────────────────────────────────────────────────────

const APART_H = 150
const apartMax = computed(() => furthest(apart.value?.points ?? []))
/** The line, broken wherever either of them is off this map. */
const apartPath = computed(() => {
    const c = apart.value
    if (!c) return ''
    const top = apartMax.value || 1
    const last = Math.max(1, c.points.length - 1)
    return c.points
        .map((v, k) => (v === null ? '' : `${c.points[k - 1] == null ? 'M' : 'L'}${((k / last) * W).toFixed(1)} ${(96 - (v / top) * 92).toFixed(1)}`))
        .join('')
})
function apartMove(e: MouseEvent) {
    const n = apart.value?.points.length ?? 0
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    apartAt.value = n > 1 ? Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width))) * (n - 1)) : null
}

/** The frame's height: the names and the chart beside them. */
const frameHeight = computed(() => {
    if (story.value) return storyLayout.value?.height ?? 0
    if (weave.value) return weaveLines.value.height
    if (heat.value) return heat.value.rows.length * ROW
    if (apart.value) return APART_H
    return (crowd.value ? CROWD_H : 0) + lanes.value.length * ROW
})
</script>

<template>
    <div class="chart-scroll chart-frame">
        <div class="chart-names" :style="{ height: `${frameHeight}px` }">
            <button
                v-for="n in rowNames"
                :key="n.id"
                class="chart-name place"
                :style="{ top: `${n.top}px`, height: `${n.height}px`, lineHeight: `${n.height}px` }"
                @click="toPlace(n.id)"
                @mouseenter="readout = n.name + PLACE_TIP"
                @mouseleave="readout = ''"
            >{{ n.name }}</button>
            <span v-if="crowd" class="chart-name faint" :style="{ top: 0, height: `${CROWD_H}px`, lineHeight: `${CROWD_H}px` }">
                How many
            </span>
            <button
                v-for="p in lanes"
                :key="p.id"
                class="chart-name who"
                :class="{ dim: dim(p.id), lit: lit(p.id) }"
                :style="{ top: `${p.top}px`, height: `${ROW}px`, lineHeight: `${ROW}px` }"
                @click="$event.detail < 2 && spot(p.id)"
                @dblclick="fly(p.id)"
                @contextmenu="menuOf($event, p.id)"
                @mouseenter="point(p)"
                @mouseleave="point(null)"
            >{{ p.name }}</button>
            <button
                v-for="p in weaveLines.names"
                :key="p.id"
                class="chart-name who weave-name"
                :class="{ dim: dim(p.id), lit: lit(p.id) }"
                :style="{ top: `${p.top - WEAVE_GAP / 2}px`, color: p.colour }"
                @click="$event.detail < 2 && spot(p.id)"
                @dblclick="fly(p.id)"
                @contextmenu="menuOf($event, p.id)"
                @mouseenter="point(p)"
                @mouseleave="point(null)"
            >{{ p.name }}</button>
            <template v-if="apart">
                <span class="chart-axis" :style="{ top: 0 }">{{ formatDistance(apartMax) }} {{ apart.unit }}</span>
                <span class="chart-axis" :style="{ bottom: 0 }">0</span>
            </template>
        </div>

        <!-- No tooltips here: the line above says what is under the pointer, and what a click does. -->
        <div
            class="chart-plot"
            :style="{ height: `${frameHeight}px` }"
            @pointerdown="sweepStart"
            @click.capture="sweepClick"
            @click="clockClick"
            @mousemove="apartMove"
            @mouseleave="apartAt = null"
        >
            <div
                v-for="(row, i) in storyLayout?.rows ?? []"
                :key="i"
                class="chart-row"
                :class="{ odd: i % 2 }"
                :style="{ top: `${row.top}px`, height: `${row.height}px` }"
            />
            <svg v-if="lineSet.length" class="chart-svg lines" :viewBox="`0 0 ${W} ${frameHeight}`" preserveAspectRatio="none">
                <!--
                    The weave's places, under the threads; not in a g, so pointing at one steps no
                    thread back. They are the chart's ground, as the storyline's rows are, so a click
                    on one is the chart's own click; the name is what opens the place.
                -->
                <path
                    v-for="b in weaveLines.bands"
                    :key="b.key"
                    class="band"
                    :d="b.d"
                    :style="{ fill: b.colour }"
                    @mouseenter="readout = `${b.name}. ${idle}`"
                    @mouseleave="readout = ''"
                />
                <!-- A wide see-through stroke under each line, so a two-pixel line can be clicked. -->
                <g
                    v-for="p in spotLast(lineSet)"
                    :key="p.id"
                    :class="{ dim: dim(p.id), lit: lit(p.id) }"
                    @click.stop="$event.detail < 2 && spot(p.id)"
                    @dblclick="fly(p.id)"
                    @contextmenu="menuOf($event, p.id)"
                    @mouseenter="point(p)"
                    @mousemove="weave && pointThread($event, p)"
                    @mouseleave="point(null)"
                >
                    <path class="hit" :d="p.d" />
                    <path v-if="p.lead" class="lead" :d="p.lead" :stroke="p.colour" />
                    <path :d="p.d" :stroke="p.colour" />
                </g>
            </svg>
            <!-- Out here, not in the SVG, which is stretched to the width and would stretch the letters. -->
            <template v-for="b in weaveLines.bands" :key="`n${b.key}`">
                <button
                    v-if="b.named"
                    class="band-name"
                    :style="{ left: b.left, maxWidth: b.width, top: `${b.top}px`, color: b.colour }"
                    @click="toPlace(b.place, $event)"
                    @mouseenter="readout = b.name + PLACE_TIP"
                    @mouseleave="readout = ''"
                >{{ b.name }}</button>
            </template>

            <svg v-if="heat" class="chart-svg heat" :viewBox="`0 0 ${SLICES} ${heat.rows.length}`" preserveAspectRatio="none">
                <rect
                    v-for="c in heatCells"
                    :key="c.key"
                    :x="c.k + 0.05"
                    :y="c.r + 0.1"
                    width="0.9"
                    height="0.8"
                    :fill-opacity="c.o"
                    @mouseenter="readout = c.text"
                    @mouseleave="readout = ''"
                />
            </svg>

            <svg
                v-if="crowd"
                class="crowd-counts"
                :viewBox="`0 0 ${SLICES} ${CROWD_H}`"
                preserveAspectRatio="none"
                :style="{ height: `${CROWD_H}px` }"
            >
                <rect
                    v-for="b in crowdBars"
                    :key="b.k"
                    :x="b.k + 0.1"
                    :y="CROWD_H - b.h"
                    width="0.8"
                    :height="b.h"
                    @mouseenter="readout = b.text"
                    @mouseleave="readout = ''"
                />
            </svg>
            <div
                v-for="p in lanes"
                :key="p.id"
                class="chart-lane"
                :class="{ dim: dim(p.id) }"
                :style="{ top: `${p.top}px` }"
                @mouseenter="hover(p.id)"
                @mouseleave="hover(null)"
            >
                <span
                    v-for="(b, k) in p.bars"
                    :key="k"
                    class="chart-bar"
                    :class="{ link: b.place }"
                    :style="{ left: pct(b.from), width: wide(b), background: b.colour }"
                    @click="b.place && toPlace(b.place, $event)"
                    @mouseenter="readout = `${p.name}: ${b.text}${b.place ? PLACE_TIP : ''}`"
                    @mouseleave="readout = ''"
                />
            </div>

            <template v-if="apart">
                <svg class="chart-svg lines" :viewBox="`0 0 ${W} 100`" preserveAspectRatio="none">
                    <path class="apart-line" :d="apartPath" />
                </svg>
                <div
                    v-if="apartAt !== null"
                    class="chart-cursor"
                    :style="{ left: `${(apartAt / Math.max(1, apart.points.length - 1)) * 100}%` }"
                />
            </template>

            <div
                v-if="whole && state.clock.at >= chart.lo && state.clock.at <= chart.hi"
                class="chart-now"
                :style="{ left: pct(state.clock.at) }"
            />
            <div
                v-if="sweep"
                class="chart-sweep"
                :style="{ left: `${Math.min(sweep.x0, sweep.x1) * 100}%`, width: `${Math.abs(sweep.x1 - sweep.x0) * 100}%` }"
            />
        </div>

        <!-- Each label is pulled back by as much of itself as it is along, so the ends stay inside. -->
        <div class="chart-ticks">
            <span
                v-for="t in chart.ticks"
                :key="t.at"
                :style="{ left: pct(t.at), transform: `translateX(-${across(t.at) * 100}%)` }"
            >{{ t.text }}</span>
        </div>
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/chartShared';

// Names down the left, the chart beside them, the dates along the bottom — one scroll for all three.
.chart-frame {
    display: grid;
    grid-template-columns: 96px 1fr;
    align-content: start;
}

.chart-names { position: relative; }

.chart-name {
    position: absolute;
    left: 0;
    right: 6px;
    display: block;
    padding: 0;
    border: none;
    background: none;
    overflow: hidden;
    font: inherit;
    font-size: 0.72rem;
    white-space: nowrap;
    text-overflow: ellipsis;
    text-align: left;
    color: var(--app-text-muted, #94a3b8);

    &.faint { font-style: italic; color: var(--app-text-dim, #64748b); }

    &.who, &.place {
        cursor: pointer;

        &:hover, &.lit { color: var(--app-accent-hover, #818cf8); }
        &.dim { opacity: 0.4; }
    }
}

.chart-axis {
    position: absolute;
    right: 6px;
    font-size: 0.66rem;
    white-space: nowrap;
    color: var(--app-text-dim, #64748b);
}

.chart-plot {
    position: relative;
    cursor: crosshair;
}

.chart-row {
    position: absolute;
    left: 0;
    right: 0;
    pointer-events: none;

    &.odd { background: color-mix(in srgb, var(--app-text, #e2e8f0) 4%, transparent); }
}

.chart-now, .chart-cursor {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: #fbbf24;
    pointer-events: none;
}

.chart-cursor { background: var(--app-text-dim, #64748b); }

.chart-sweep {
    position: absolute;
    top: 0;
    bottom: 0;
    border-inline: 1px solid var(--app-accent, #6366f1);
    background: color-mix(in srgb, var(--app-accent, #6366f1) 20%, transparent);
    pointer-events: none;
}

.chart-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
}

// A line per person. Pointing at one, or picking them out, steps everyone else back.
.lines {
    g { cursor: pointer; }

    path {
        fill: none;
        stroke-width: 2;
        stroke-linecap: round;
        stroke-linejoin: round;
        vector-effect: non-scaling-stroke;
        transition: opacity 0.1s;
    }

    .hit { stroke: transparent; stroke-width: 9; }
    // A place in the weave: faint enough that the threads stay the thing read.
    .band { stroke: none; fill-opacity: 0.13; transition: fill-opacity 0.1s; }
    .band:hover { fill-opacity: 0.22; }
    .lead { stroke-width: 1; stroke-dasharray: 2 3; }
    .apart-line { stroke: var(--app-accent, #6366f1); }

    &:has(g:hover) g:not(:hover) path, .dim path { opacity: 0.2; }
    g:hover path:not(.hit, .lead), .lit path:not(.hit, .lead) { opacity: 1; stroke-width: 3; }
}

// A band's place, just over where the band starts, and never wider than the band runs.
.band-name {
    position: absolute;
    transform: translateY(-100%);
    padding: 0 0 0 2px;
    border: none;
    background: none;
    overflow: hidden;
    font: inherit;
    font-size: 0.6rem;
    line-height: 1.25;
    white-space: nowrap;
    text-overflow: ellipsis;
    cursor: pointer;
    text-shadow: 0 0 3px var(--app-bg, #0f172a), 0 0 3px var(--app-bg, #0f172a);

    &:hover { text-decoration: underline; }
}

// A thread's name, in its colour, as tall as the gap between two threads.
.weave-name {
    height: 10px;
    font-size: 0.62rem;
    line-height: 10px;
    text-align: right;

    &.lit { font-weight: 600; }
}

.heat rect, .crowd-counts rect { fill: #fbbf24; }

.crowd-counts {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
}

.chart-lane {
    position: absolute;
    left: 0;
    right: 0;
    height: 14px;

    &.dim { opacity: 0.3; }
}

.chart-bar {
    position: absolute;
    top: 2px;
    bottom: 2px;
    min-width: 2px;
    border-radius: 2px;

    &.link { cursor: pointer; }
    &.link:hover { filter: brightness(1.35); }
}

.chart-ticks {
    grid-column: 2;
    position: sticky;
    bottom: 0;
    height: 16px;
    background: var(--app-surface, #0c1524);

    span {
        position: absolute;
        top: 2px;
        font-size: 0.66rem;
        white-space: nowrap;
        color: var(--app-text-dim, #64748b);
    }
}
</style>
