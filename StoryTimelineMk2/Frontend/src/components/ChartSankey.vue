<script setup lang="ts">
/**
 * The roads travelled: where journeys set off from on the left, where they arrived on the right, a band
 * between for each road as thick as its journeys, the busiest first. A place opens its own chart.
 */
import { computed } from 'vue'
import { PLACE_TIP } from '@/composables/useChartPeople'
import type { ChartAsk, ChartId, ChartState } from '@/utils/mapCast'
import { sankeyLayout, type SankeyNode } from '@/utils/mapCharts'
import { plural } from '@/utils/plural'
import { categoryColor } from '@/utils/relationsGraph'

const p = defineProps<{ chart: Extract<ChartState, { chart: 'sankey' }> }>()
const emit = defineEmits<{ go: [tab: ChartId, ask: ChartAsk] }>()
/** The line above the chart. */
const readout = defineModel<string>('readout', { default: '' })
/** Every road, not just the busiest; kept by the charts so it outlasts a tab away. */
const all = defineModel<boolean>('all', { default: false })

/** The bands' own width in SVG units, stretched to the window. */
const W = 1000
const SANKEY_SHOWN = 30
const view = computed(() => {
    const c = p.chart
    const links = all.value ? c.links : c.links.slice(0, SANKEY_SHOWN)
    // The busiest place 160px tall, none too thin for its name, 5px between two.
    const l = sankeyLayout(links, 160, 14, 5)
    const names = new Map(c.places.map(pl => [pl.id, pl.name]))
    const node = (n: SankeyNode) => ({ ...n, name: names.get(n.id) ?? '', colour: categoryColor(n.id) })
    return {
        left: l.left.map(node),
        right: l.right.map(node),
        height: l.height,
        hidden: c.links.length - links.length,
        bands: l.bands.map(b => {
            const y0 = b.y0.toFixed(1)
            const y1 = b.y1.toFixed(1)
            return {
                key: `${b.from}>${b.to}`,
                d: `M0 ${y0}C${W / 2} ${y0} ${W / 2} ${y1} ${W} ${y1}`,
                w: Math.max(1, b.w),
                colour: categoryColor(b.from),
                text: `${names.get(b.from)} → ${names.get(b.to)}: ${plural(b.trips, 'journey')} by ${plural(b.people, 'person', 'people')}`,
            }
        }),
    }
})
</script>

<template>
    <div class="sankey-head"><span>Set off from</span><span>Arrived at</span></div>
    <div class="chart-scroll sankey">
        <div class="sankey-side" :style="{ height: `${view.height}px` }">
            <button
                v-for="n in view.left"
                :key="n.id"
                class="sankey-node"
                :style="{ top: `${n.y}px`, height: `${n.h}px`, lineHeight: `${n.h}px`, borderColor: n.colour }"
                @click="emit('go', 'crowd', { place: n.id })"
                @mouseenter="readout = n.name + PLACE_TIP"
                @mouseleave="readout = ''"
            >{{ n.name }}</button>
        </div>
        <svg
            class="sankey-bands"
            :viewBox="`0 0 ${W} ${view.height}`"
            preserveAspectRatio="none"
            :style="{ height: `${view.height}px` }"
        >
            <path
                v-for="b in view.bands"
                :key="b.key"
                :d="b.d"
                :stroke="b.colour"
                :stroke-width="b.w"
                @mouseenter="readout = b.text"
                @mouseleave="readout = ''"
            />
        </svg>
        <div class="sankey-side right" :style="{ height: `${view.height}px` }">
            <button
                v-for="n in view.right"
                :key="n.id"
                class="sankey-node"
                :style="{ top: `${n.y}px`, height: `${n.h}px`, lineHeight: `${n.h}px`, borderColor: n.colour }"
                @click="emit('go', 'crowd', { place: n.id })"
                @mouseenter="readout = n.name + PLACE_TIP"
                @mouseleave="readout = ''"
            >{{ n.name }}</button>
        </div>
    </div>
    <button v-if="view.hidden" class="chart-more" @click="all = true">
        +{{ plural(view.hidden, 'quieter road') }}
    </button>
</template>

<style scoped lang="scss">
@use '@/styles/chartShared';

.sankey-head {
    display: flex;
    justify-content: space-between;
    font-size: 0.66rem;
    color: var(--app-text-dim, #64748b);
}

.sankey {
    display: grid;
    grid-template-columns: 96px 1fr 96px;
    align-content: start;
}

.sankey-side { position: relative; }

// A place's name, with its bar where the bands meet it.
.sankey-node {
    position: absolute;
    left: 0;
    right: 0;
    padding: 0 5px 0 0;
    border: none;
    border-right: 4px solid;
    background: none;
    overflow: hidden;
    font: inherit;
    font-size: 0.7rem;
    white-space: nowrap;
    text-overflow: ellipsis;
    text-align: right;
    color: var(--app-text-muted, #94a3b8);
    cursor: pointer;

    &:hover { color: var(--app-accent-hover, #818cf8); }
    .right & { padding: 0 0 0 5px; border-right: none; border-left: 4px solid; text-align: left; }
}

.sankey-bands {
    display: block;
    width: 100%;

    path {
        fill: none;
        stroke-opacity: 0.45;
        vector-effect: non-scaling-stroke;
        transition: stroke-opacity 0.1s;

        &:hover { stroke-opacity: 0.85; }
    }
}
</style>
