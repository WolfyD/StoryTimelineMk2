<script setup lang="ts">
/**
 * BL-16: the cast window's charts. The map works out the one whose tab is up (mapCharts.ts) and sends
 * only that; this draws it, and sends back what the reader does with it: someone picked out, the clock
 * moved, or a different place or pair of people to chart.
 *
 * The time charts share one frame: names down the left, the chart beside them, dates along the bottom,
 * one scroll for all three. Over the whole story a click on the chart sets the map's clock; a range is
 * drawn edge to edge, and a click there would slide it out from under the pointer. A drag across any of
 * them zooms all of them into that stretch.
 *
 * A place or a pair of people clicked here opens the chart that says more about it, on its own tab.
 * Someone double-clicked is gone to on the map, and right-clicked has the window's menu, as on People.
 * Whatever is pointed at is said on one line above the chart, at once, instead of in a tooltip.
 */
import { computed, ref, watch } from 'vue'
import { PhArrowsLeftRight } from '@phosphor-icons/vue'
import ChartMet from '@/components/ChartMet.vue'
import ChartSankey from '@/components/ChartSankey.vue'
import ChartTables from '@/components/ChartTables.vue'
import ChartTimeFrame from '@/components/ChartTimeFrame.vue'
import { furthest } from '@/composables/useChartLines'
import { CLICK_TIP, ZOOM_TIP } from '@/composables/useChartPeople'
import { isTimed, type CastCommand, type CastState, type ChartAsk, type ChartId, type ChartState } from '@/utils/mapCast'
import { formatDistance } from '@/utils/mapScale'
import { plural } from '@/utils/plural'

/** `zoomed`: the time charts are into a stretch of what the map has open, not all of it. */
const props = defineProps<{ chart: ChartState | null; state: CastState; zoomed: boolean }>()
const emit = defineEmits<{
    send: [command: CastCommand]
    ask: [ask: ChartAsk]
    /** Another chart, about what was clicked: its tab, opened if need be. */
    go: [tab: ChartId, ask: ChartAsk]
    /** A stretch dragged across, to zoom the time charts into. */
    zoom: [stretch: { from: number; to: number }]
    /** A right-click on someone: the window's own menu for them. */
    menu: [e: MouseEvent, id: string]
}>()

type Of<K extends ChartId> = Extract<ChartState, { chart: K }>
/** The chart, while it is this one. */
const only = <K extends ChartId>(k: K) => computed(() => (props.chart?.chart === k ? (props.chart as Of<K>) : null))
const tables = only('tables')
const met = only('met')
const crowd = only('crowd')
const apart = only('apart')
const sankey = only('sankey')

const valueOf = (e: Event) => (e.target as HTMLSelectElement).value

/** Why there is nothing to draw, or '' when there is. */
const empty = computed(() => {
    const c = props.chart
    if (!c) return ''
    if (props.state.following?.length === 0) return 'Nobody is on the map.'
    const nowhere = `Nobody shown was anywhere on this map${props.zoomed ? ' in this stretch' : ''}.`
    switch (c.chart) {
        case 'story':
        case 'heat':
            return c.rows.length ? '' : nowhere
        case 'strips':
            return c.people.length ? '' : 'Nobody shown turns up in this stretch of the story.'
        case 'weave':
            return c.people.length ? '' : nowhere
        case 'crowd':
            return c.place ? '' : nowhere
        case 'met':
            return c.pairs.length ? '' : 'Nobody shown was at an event with anyone else shown.'
        case 'sankey':
            return c.links.length ? '' : 'Nobody shown travelled between places on this map.'
        case 'apart':
            if (c.people.length < 2) return 'Show two people on the map to see how far apart they were.'
            if (!c.unit) return 'Distances cannot be measured on this map: its picture has not loaded yet, or its scale has no unit.'
            if (c.points.some(v => v !== null)) return ''
            return `They were never both on this map ${props.zoomed ? 'in this stretch' : 'at the same time'}.`
        default:
            // The tables say it for each of their two.
            return ''
    }
})
/** Nothing to draw for want of people on the map: one click puts everyone back. */
const fixable = computed(() =>
    !!props.state.following && (!props.state.following.length || (apart.value?.people.length ?? 2) < 2))

/** What is under the pointer, said at once above the chart, where a tooltip takes a second to come. */
const readout = ref('')
// What it was about is gone with the chart.
watch(() => props.chart?.chart, () => { readout.value = '' })

// ── Time, left to right ────────────────────────────────────────────────────────

const whole = computed(() => props.state.clock.from === null)
const timed = computed(() => !!props.chart && isTimed(props.chart.chart))
/** What the line above the chart says while the pointer is on nothing in particular. */
const idle = computed(() => (!timed.value ? 'Point at the chart to read it here.' : whole.value ? CLICK_TIP : ZOOM_TIP))

// ── How far apart ──────────────────────────────────────────────────────────────

/** The sample under the pointer, on the frame. */
const apartAt = ref<number | null>(null)
const apartMax = computed(() => furthest(apart.value?.points ?? []))
/** What the pointer is over, or else how far apart they ever got. */
const apartText = computed(() => {
    const c = apart.value
    if (!c) return ''
    const k = apartAt.value ?? c.points.indexOf(apartMax.value)
    const v = c.points[k]
    if (v == null) return `${c.when[k] ?? ''}: not both on this map`
    const d = `${formatDistance(v)} ${c.unit}`
    return apartAt.value === null ? `Furthest apart: ${d}, ${c.when[k]}` : `${c.when[k]}: ${d} apart`
})
/** Who the first was ever at an event with, where that is news: never the second, or nobody at all. */
const apartMet = computed(() => {
    const c = apart.value
    if (!c?.a || !c.b || c.met === 'each other') return ''
    const name = (id: string) => c.people.find(p => p.id === id)?.name ?? ''
    return c.met === 'nobody' ? `${name(c.a)} never met anyone else on the map.` : `${name(c.a)} and ${name(c.b)} never met.`
})
function askApart(side: 'a' | 'b', e: Event) {
    const c = apart.value
    if (!c) return
    const v = valueOf(e)
    emit('ask', side === 'a' ? { a: v, b: c.b ?? undefined } : { a: c.a ?? undefined, b: v })
}

// Everyone met and every road, once asked for: kept here, so they outlast a tab away.
const metAll = ref(false)
const sankeyAll = ref(false)
</script>

<template>
    <div class="charts">
        <p v-if="!chart" class="side-note">Working it out…</p>
        <template v-else>
            <!-- What the chart is about, where it can be about something else. -->
            <div v-if="crowd && crowd.places.length" class="chart-tools">
                <select :value="crowd.place ?? ''" class="chart-pick" aria-label="The place charted" data-tip="The place charted" @change="emit('ask', { place: valueOf($event) })">
                    <option v-for="p in crowd.places" :key="p.id" :value="p.id">{{ p.name }} · {{ plural(p.n, 'person', 'people') }}</option>
                </select>
            </div>
            <template v-if="apart && apart.people.length > 1 && apart.unit">
                <div class="chart-tools">
                    <select :value="apart.a ?? ''" class="chart-pick" aria-label="Measured from" data-tip="Measured from" @change="askApart('a', $event)">
                        <option v-for="p in apart.people" :key="p.id" :value="p.id">{{ p.name }}</option>
                    </select>
                    <PhArrowsLeftRight :size="12" />
                    <select :value="apart.b ?? ''" class="chart-pick" aria-label="Measured to" data-tip="Measured to" @change="askApart('b', $event)">
                        <option v-for="p in apart.people" :key="p.id" :value="p.id" :disabled="p.id === apart.a">{{ p.name }}</option>
                    </select>
                </div>
                <p v-if="apartMet" class="chart-read">{{ apartMet }}</p>
            </template>

            <template v-if="empty">
                <p class="side-note">{{ empty }}</p>
                <button v-if="fixable" class="chart-more" @click="emit('send', { kind: 'follow', ids: null })">Show everyone</button>
            </template>

            <template v-else>
                <!-- One line, always there, so what it says never moves the chart under the pointer. -->
                <p v-if="!tables" class="chart-read live" :class="{ faint: !apart && !readout }">
                    {{ apart ? apartText : readout || idle }}
                </p>

                <ChartTimeFrame
                    v-if="timed"
                    v-model:readout="readout"
                    v-model:apart-at="apartAt"
                    :chart="chart"
                    :state="state"
                    @send="c => emit('send', c)"
                    @go="(t, a) => emit('go', t, a)"
                    @zoom="s => emit('zoom', s)"
                    @menu="(e, id) => emit('menu', e, id)"
                />

                <ChartTables
                    v-else-if="tables"
                    :chart="tables"
                    :state="state"
                    @send="c => emit('send', c)"
                    @go="(t, a) => emit('go', t, a)"
                    @menu="(e, id) => emit('menu', e, id)"
                />

                <ChartMet
                    v-else-if="met"
                    v-model:readout="readout"
                    v-model:all="metAll"
                    :chart="met"
                    :state="state"
                    @send="c => emit('send', c)"
                    @go="(t, a) => emit('go', t, a)"
                    @menu="(e, id) => emit('menu', e, id)"
                />

                <ChartSankey
                    v-else-if="sankey"
                    v-model:readout="readout"
                    v-model:all="sankeyAll"
                    :chart="sankey"
                    @go="(t, a) => emit('go', t, a)"
                />
            </template>
        </template>
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/mapShared';
@use '@/styles/chartShared';

.charts {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 7px;
}

.chart-pick {
    flex: 1;
    min-width: 0;
    padding: 2px 4px;
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: var(--app-radius-sm, 4px);
    background: var(--app-bg, #0f172a);
    color: var(--app-text, #e2e8f0);
    font: inherit;
    font-size: 0.72rem;
}

.chart-read {
    margin: 0;
    font-size: 0.74rem;
    color: var(--app-text-muted, #94a3b8);
    font-variant-numeric: tabular-nums;

    // The readout: one line whatever it says, so the chart under it stays put.
    &.live { flex-shrink: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    &.faint { font-style: italic; color: var(--app-text-dim, #64748b); }
}
</style>
