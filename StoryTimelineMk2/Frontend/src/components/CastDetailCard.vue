<script setup lang="ts">
/**
 * The one picked out on the map, said in full: where they are, how far they went, who with most often,
 * and every stop, each of which sets the map's clock there. What the reader does here goes up as events
 * for the page to send on to the map. Its height is the page's, set on it from outside: the grip that
 * drags it sits between it and the list.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { PhMapPin, PhUsers, PhX } from '@phosphor-icons/vue'
import { plural } from '@/utils/plural'
import { reveal } from '@/utils/modal'
import type { CastDetail, CastState } from '@/utils/mapCast'

const p = defineProps<{
    detail: CastDetail
    clock: CastState['clock']
    /** The one under the pointer, in either window. */
    hover: string | null
}>()
const emit = defineEmits<{ spot: [id: string | null]; hover: [id: string | null]; clock: [at: number] }>()

/** A long list of company is the top dozen until asked for the rest. */
const COMPANY_SHOWN = 12
const allCompany = ref(false)
watch(() => p.detail.id, () => { allCompany.value = false })
const company = computed(() => (allCompany.value ? p.detail.company : p.detail.company.slice(0, COMPANY_SHOWN)))

/** The last stop they had reached by the map's clock: the one the stops list keeps in view. */
const nowStop = computed(() => p.detail.stops.reduce((last, s, i) => (s.from <= p.clock.at ? i : last), -1))
/** Stops outside the range are faint; with no range, the ones still to come are. */
function faint(s: { from: number; to: number }) {
    const c = p.clock
    return c.from !== null ? s.to < c.from || s.from > c.at : s.from > c.at
}
const stopsEl = ref<HTMLElement | null>(null)
watch([() => p.detail.id, nowStop], () =>
    void nextTick(() => reveal(stopsEl.value, stopsEl.value?.querySelector('.now'))), { immediate: true })
</script>

<template>
    <section class="side-block who-block">
        <header class="who-head">
            <span class="place-dot" :style="{ background: detail.colour }" />
            <span class="who-name">{{ detail.name }}</span>
            <button class="icon-btn" aria-label="Put them back among everyone" data-tip="Put them back among everyone" @click="emit('spot', null)">
                <PhX :size="12" />
            </button>
        </header>
        <p class="who-now">{{ detail.now.text }}</p>
        <p v-if="detail.now.why" class="side-note">{{ detail.now.why }}</p>
        <p class="range-line">
            <span class="who-label">{{ clock.from !== null ? 'In this range' : 'In all' }}:</span>
            {{ plural(detail.trips, 'journey') }}, {{ plural(detail.places, 'place') }}<template v-if="detail.trips">, {{ detail.road }} on the road</template>
            <template v-if="detail.distance">, {{ detail.distance }}</template>
        </p>
        <div v-if="detail.company.length" class="who-company">
            <span class="who-label"><PhUsers :size="12" /> Most often with</span>
            <button
                v-for="c in company"
                :key="c.id"
                class="chip"
                :class="{ hot: hover === c.id }"
                :data-tip="`${plural(c.n, 'event')} together — pick them out`"
                @click="emit('spot', c.id)"
                @mouseenter="emit('hover', c.id)"
                @mouseleave="emit('hover', null)"
            >
                <span class="place-dot" :style="{ background: c.colour }" /> {{ c.name }}
                <span class="pin-count">{{ c.n }}</span>
            </button>
            <button v-if="company.length < detail.company.length" class="chip" @click="allCompany = true">
                +{{ detail.company.length - company.length }} more
            </button>
        </div>
        <span class="who-label"><PhMapPin :size="12" /> {{ plural(detail.stops.length, 'stop') }}</span>
        <ol ref="stopsEl" class="who-stops">
            <li v-for="(s, i) in detail.stops" :key="i">
                <button
                    :class="{ now: i === nowStop, faint: faint(s) }"
                    :data-tip="`${s.event} — set the map's clock here`"
                    @click="emit('clock', s.from)"
                >
                    <span class="stop-date">{{ s.date }}</span>
                    <span class="stop-place">{{ s.place }}</span>
                    <span class="stop-event">{{ s.event }}</span>
                </button>
            </li>
        </ol>
    </section>
</template>

<style scoped lang="scss">
@use '@/styles/mapShared';
@use '@/styles/castShared';

.who-block {
    flex: 0 1 auto;
    max-height: 50%;
    // The stops list gives way first; past its floor, the whole panel scrolls.
    overflow-y: auto;
    padding: 7px 8px;
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: var(--app-radius-sm, 4px);
    gap: 5px;
}

.who-head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.85rem;
    font-weight: 600;

    .who-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}

.who-now { margin: 0; font-size: 0.8rem; }

.who-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.68rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--app-text-dim, #64748b);
}

.who-company {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px;

    .who-label { flex-basis: 100%; }
}

.who-stops {
    position: relative;
    flex: 1 1 auto;
    min-height: 48px;
    margin: 0;
    padding: 0;
    list-style: none;
    overflow-y: auto;

    button {
        display: flex;
        gap: 8px;
        width: 100%;
        padding: 2px 4px;
        border: none;
        border-radius: var(--app-radius-sm, 4px);
        background: none;
        color: var(--app-text, #e2e8f0);
        font: inherit;
        font-size: 0.74rem;
        text-align: left;
        white-space: nowrap;
        cursor: pointer;

        &:hover { background: var(--app-surface-high, #1e293b); }
        &.faint { opacity: 0.45; }
        &.now { box-shadow: inset 2px 0 #fbbf24; background: color-mix(in srgb, #fbbf24 10%, transparent); }
    }

    .stop-date { flex-shrink: 0; color: var(--app-text-muted, #94a3b8); font-variant-numeric: tabular-nums; }
    .stop-place { flex-shrink: 0; }
    .stop-event { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--app-text-dim, #64748b); }
}
</style>
