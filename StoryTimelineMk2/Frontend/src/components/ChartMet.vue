<script setup lang="ts">
/**
 * Who met whom: a square for every two people at an event together, darker the more often, the
 * best-connected first. A name picks them out; a square measures how far apart the two were.
 */
import { computed } from 'vue'
import { useChartPeople, WHO_TIP } from '@/composables/useChartPeople'
import type { CastCommand, CastState, ChartAsk, ChartId, ChartState } from '@/utils/mapCast'
import { plural } from '@/utils/plural'

const p = defineProps<{ chart: Extract<ChartState, { chart: 'met' }>; state: CastState }>()
const emit = defineEmits<{ send: [command: CastCommand]; go: [tab: ChartId, ask: ChartAsk]; menu: [e: MouseEvent, id: string] }>()
/** The line above the chart. */
const readout = defineModel<string>('readout', { default: '' })
/** Everyone, not just the best-connected; kept by the charts so it outlasts a tab away. */
const all = defineModel<boolean>('all', { default: false })

const { spot, point, fly, menuOf, dim, lit } = useChartPeople({
    state: () => p.state,
    send: c => emit('send', c),
    go: (t, a) => emit('go', t, a),
    menu: (e, id) => emit('menu', e, id),
    readout,
})

/** A cell, and the room for names down the side, in pixels. */
const MET_CELL = 10
const MET_NAME = 96
/** The best-connected until asked for everyone: as many as fit the window. */
const MET_SHOWN = 26
const view = computed(() => {
    const c = p.chart
    const n = all.value ? c.people.length : Math.min(MET_SHOWN, c.people.length)
    const pairs = c.pairs.filter(([, j]) => j < n)
    const most = pairs.reduce((m, [, , t]) => Math.max(m, t), 1)
    return {
        people: c.people.slice(0, n),
        size: n * MET_CELL,
        hidden: c.people.length - n,
        // Both halves: a row reads across as everyone that person met.
        // A click measures from the row's person to the column's.
        cells: pairs.flatMap(([i, j, t]) => {
            const o = 0.2 + (0.8 * t) / most
            const [a, b] = [c.people[i]!, c.people[j]!]
            const text = `${a.name} & ${b.name}: ${plural(t, 'event')} together — click for how far apart they were`
            return [
                { key: `${i}-${j}`, x: j, y: i, a: a.id, b: b.id, o, text },
                { key: `${j}-${i}`, x: i, y: j, a: b.id, b: a.id, o, text },
            ]
        }),
    }
})
const short = (name: string) => (name.length > 16 ? `${name.slice(0, 15)}…` : name)
</script>

<template>
    <div class="chart-scroll">
        <svg class="met" :width="MET_NAME + view.size" :height="view.size">
            <!-- Each name, and their own square on the diagonal, in their colour. -->
            <g
                v-for="(who, i) in view.people"
                :key="who.id"
                class="met-who"
                :class="{ dim: dim(who.id), lit: lit(who.id) }"
                @click="$event.detail < 2 && spot(who.id)"
                @dblclick="fly(who.id)"
                @contextmenu="menuOf($event, who.id)"
                @mouseenter="point(who, `${who.name}: ${plural(who.n, 'event')} with someone else shown${WHO_TIP}`)"
                @mouseleave="point(null)"
            >
                <text :x="MET_NAME - 5" :y="(i + 0.5) * MET_CELL">{{ short(who.name) }}</text>
                <rect :x="MET_NAME + i * MET_CELL" :y="i * MET_CELL" :width="MET_CELL" :height="MET_CELL" :fill="who.colour" />
            </g>
            <rect
                v-for="c in view.cells"
                :key="c.key"
                class="met-cell"
                :x="MET_NAME + c.x * MET_CELL + 0.5"
                :y="c.y * MET_CELL + 0.5"
                :width="MET_CELL - 1"
                :height="MET_CELL - 1"
                :fill-opacity="c.o"
                @click="emit('go', 'apart', { a: c.a, b: c.b })"
                @mouseenter="readout = c.text"
                @mouseleave="readout = ''"
            />
        </svg>
    </div>
    <button v-if="view.hidden" class="chart-more" @click="all = true">
        +{{ plural(view.hidden, 'more person', 'more people') }}
    </button>
</template>

<style scoped lang="scss">
@use '@/styles/chartShared';

.met {
    display: block;

    text {
        font-size: 9px;
        fill: var(--app-text-muted, #94a3b8);
        text-anchor: end;
        dominant-baseline: central;
    }

    .met-who { cursor: pointer; }
    .met-who:hover text, .lit text { fill: var(--app-accent-hover, #818cf8); font-weight: 600; }
    .dim { opacity: 0.4; }

    .met-cell {
        fill: #fbbf24;
        cursor: pointer;

        &:hover { fill-opacity: 1; stroke: var(--app-text, #e2e8f0); }
    }
}
</style>
