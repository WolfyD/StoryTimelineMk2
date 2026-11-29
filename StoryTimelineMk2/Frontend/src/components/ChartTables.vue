<script setup lang="ts">
/**
 * The cast window's tables: a row per person or per place over what the map has open, sorted by any
 * column. A person's row picks them out, a place's opens its own chart.
 */
import { computed, ref } from 'vue'
import { PhCaretDown, PhCaretUp } from '@phosphor-icons/vue'
import { useChartPeople } from '@/composables/useChartPeople'
import type { CastCommand, CastState, ChartAsk, ChartId, ChartState, PersonRow, PlaceRow } from '@/utils/mapCast'
import { categoryColor } from '@/utils/relationsGraph'

const p = defineProps<{ chart: Extract<ChartState, { chart: 'tables' }>; state: CastState }>()
const emit = defineEmits<{ send: [command: CastCommand]; go: [tab: ChartId, ask: ChartAsk]; menu: [e: MouseEvent, id: string] }>()

const { spot, hover, fly, menuOf, toPlace } = useChartPeople({
    state: () => p.state,
    send: c => emit('send', c),
    go: (t, a) => emit('go', t, a),
    menu: (e, id) => emit('menu', e, id),
})

interface Col<T> {
    label: string
    /** What the column sorts by, and says unless `text` says it in words. */
    v: (row: T) => string | number
    text?: (row: T) => string
    title?: string
}
const PERSON_COLS: Col<PersonRow>[] = [
    { label: 'Name', v: r => r.name },
    { label: 'Journeys', v: r => r.trips },
    { label: 'Places', v: r => r.places },
    { label: 'On the road', v: r => r.road, text: r => r.roadText },
    { label: 'Distance', v: r => r.distance, text: r => r.distanceText, title: 'Maps in different units are added together to sort; the words keep them apart' },
    { label: 'First seen', v: r => r.first, text: r => r.firstText },
    { label: 'Last seen', v: r => r.last, text: r => r.lastText },
]
const PLACE_COLS: Col<PlaceRow>[] = [
    { label: 'Place', v: r => r.name },
    { label: 'People', v: r => r.people },
    { label: 'Visits', v: r => r.visits },
    { label: 'Time there', v: r => r.time, text: r => r.timeText, title: "Everyone's time there, added up" },
    { label: 'Most at once', v: r => r.most },
]

const tableOf = ref<'people' | 'places'>('people')
/** Each table's sort: names A to Z first, numbers biggest first. */
const sorts = ref({ people: { col: 1, dir: -1 }, places: { col: 1, dir: -1 } })
const sort = computed(() => sorts.value[tableOf.value])
function sortBy(col: number) {
    sorts.value[tableOf.value] = { col, dir: sort.value.col === col ? -sort.value.dir : col ? -1 : 1 }
}
const cellsOf = <T,>(row: T, cols: Col<T>[]) => cols.map(c => ({ v: c.v(row), text: c.text?.(row) ?? String(c.v(row)) }))
const table = computed(() => {
    const people = tableOf.value === 'people'
    const rows = people
        ? p.chart.people.map(r => ({ id: r.id, colour: r.colour, cells: cellsOf(r, PERSON_COLS) }))
        : p.chart.places.map(r => ({ id: r.id, colour: categoryColor(r.id), cells: cellsOf(r, PLACE_COLS) }))
    const { col, dir } = sort.value
    rows.sort((x, y) => {
        const a = x.cells[col]!.v
        const b = y.cells[col]!.v
        return (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b))) * dir
    })
    return { cols: people ? PERSON_COLS : PLACE_COLS, rows }
})
</script>

<template>
    <div class="chart-tools">
        <button class="chart-toggle" :class="{ on: tableOf === 'people' }" @click="tableOf = 'people'">
            People · {{ chart.people.length }}
        </button>
        <button class="chart-toggle" :class="{ on: tableOf === 'places' }" @click="tableOf = 'places'">
            Places · {{ chart.places.length }}
        </button>
    </div>
    <p v-if="!table.rows.length" class="side-note">
        {{ tableOf === 'people' ? 'Nobody shown turns up in this stretch of the story.' : 'Nobody shown was at a place on this map.' }}
    </p>
    <div v-else class="chart-scroll">
        <table class="chart-table">
            <thead>
                <tr>
                    <th
                        v-for="(col, i) in table.cols"
                        :key="col.label"
                        :class="{ on: sort.col === i }"
                        :data-tip="col.title ?? 'Sort by this'"
                        @click="sortBy(i)"
                    >
                        {{ col.label }}
                        <template v-if="sort.col === i">
                            <PhCaretUp v-if="sort.dir > 0" :size="9" />
                            <PhCaretDown v-else :size="9" />
                        </template>
                    </th>
                </tr>
            </thead>
            <tbody>
                <tr
                    v-for="r in table.rows"
                    :key="r.id"
                    :class="{ on: state.spotlight === r.id, hot: state.hover === r.id }"
                    :data-tip="tableOf === 'places'
                        ? 'Click for who was there, and when'
                        : 'Pick them out — double-click to go to them, right-click for more'"
                    @click="tableOf === 'places' ? toPlace(r.id) : $event.detail < 2 && spot(r.id)"
                    @dblclick="tableOf === 'people' && fly(r.id)"
                    @contextmenu="tableOf === 'people' && menuOf($event, r.id)"
                    @mouseenter="tableOf === 'people' && hover(r.id)"
                    @mouseleave="tableOf === 'people' && hover(null)"
                >
                    <td :data-tip="r.cells[0]!.text">
                        <span class="dot" :style="{ background: r.colour }" />{{ r.cells[0]!.text }}
                    </td>
                    <td v-for="(c, i) in r.cells.slice(1)" :key="i">{{ c.text }}</td>
                </tr>
            </tbody>
        </table>
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/mapShared';
@use '@/styles/chartShared';

.chart-table {
    border-collapse: collapse;
    font-size: 0.72rem;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;

    th, td { padding: 3px 8px 3px 0; text-align: right; }

    // The names stay put while the numbers scroll under them.
    th:first-child, td:first-child {
        position: sticky;
        left: 0;
        max-width: 110px;
        overflow: hidden;
        text-overflow: ellipsis;
        text-align: left;
        background: var(--app-surface, #0c1524);
    }

    th {
        position: sticky;
        top: 0;
        z-index: 1;
        background: var(--app-surface, #0c1524);
        color: var(--app-text-dim, #64748b);
        font-weight: 600;
        cursor: pointer;

        &:hover, &.on { color: var(--app-text, #e2e8f0); }
        &:first-child { z-index: 2; }
    }

    tbody tr {
        cursor: pointer;

        &:hover td, &.hot td { background: var(--app-surface-high, #1e293b); }
        &.on td { color: var(--app-accent-hover, #818cf8); }
    }

    .dot {
        display: inline-block;
        width: 8px;
        height: 8px;
        margin-right: 5px;
        border-radius: 50%;
    }
}
</style>
