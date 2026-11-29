<script setup lang="ts">
/**
 * The map's own settings, at the foot of the cast window: set here, they reach the open map at once and
 * are kept per timeline. It holds nothing; the map sends what they are and this sends back each change.
 */
import { PhSlidersHorizontal } from '@phosphor-icons/vue'
import type { CastCommand, CastPrefs, CastTiming } from '@/utils/mapCast'
import { ROADS_SHOWN } from '@/utils/timelinePrefs'

defineProps<{
    prefs: CastPrefs
    /** Debug builds only: what the last frame of a drag cost. */
    timing: CastTiming | null
}>()
const emit = defineEmits<{ send: [command: CastCommand] }>()

function setPref<K extends keyof CastPrefs>(key: K, value: CastPrefs[K]) {
    emit('send', { kind: 'prefs', prefs: { [key]: value } })
}

const valueOf = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value
const ms = (n: number) => n.toFixed(1)
</script>

<template>
    <details class="cast-settings">
        <summary><PhSlidersHorizontal :size="13" /> Map settings</summary>
        <label class="set-row" data-tip="How people get from one place to the next on the map">
            <span>Movement</span>
            <select :value="prefs.movement" @change="setPref('movement', valueOf($event) as CastPrefs['movement'])">
                <option value="glide">Glide</option>
                <option value="trail">Dashed trail</option>
                <option value="flow">Flowing trail</option>
                <option value="comet">Comet</option>
            </select>
        </label>
        <label v-if="prefs.movement !== 'glide'" class="set-row" data-tip="How far back the trail reaches, as a share of the whole story">
            <span>Trail length (%)</span>
            <input
                type="number"
                min="0"
                max="100"
                step="5"
                :value="prefs.trail"
                @change="setPref('trail', Number(valueOf($event)))"
            />
        </label>
        <label class="set-row" data-tip="How much of a journey across several maps is flown">
            <span>Flight</span>
            <select :value="prefs.flight" @change="setPref('flight', valueOf($event) as CastPrefs['flight'])">
                <option value="full">Every level</option>
                <option value="ends">Ends only</option>
                <option value="cut">Arrive</option>
            </select>
        </label>
        <label class="set-row" data-tip="Dissolve into the map behind a place while the view flies into it; off cuts instead">
            <span>Descent fade</span>
            <input type="checkbox" :checked="prefs.fade" @change="setPref('fade', ($event.target as HTMLInputElement).checked)" />
        </label>
        <label class="set-row" data-tip="In a date range, how many of the busiest roads are drawn in full; the rest are faint">
            <span>Roads shown</span>
            <select :value="prefs.roads" @change="setPref('roads', Number(valueOf($event)))">
                <option v-for="n in ROADS_SHOWN" :key="n" :value="n">{{ n ? `Busiest ${n}` : 'All' }}</option>
            </select>
        </label>
        <label class="set-row" data-tip="In a date range, what the soft disc at each place measures">
            <span>Places show</span>
            <select :value="prefs.places" @change="setPref('places', valueOf($event) as CastPrefs['places'])">
                <option value="time">Time spent</option>
                <option value="flow">Arrivals vs departures</option>
            </select>
        </label>
        <!-- What the last frame of a drag cost, to find what is slow. -->
        <p v-if="timing" class="side-note timing">
            frame {{ ms(timing.frame) }} ms · summary {{ ms(timing.sum) }} ms ·
            build {{ ms(timing.draw) }} ms · paint {{ ms(timing.paint) }} ms
        </p>
    </details>
</template>

<style scoped lang="scss">
@use '@/styles/mapShared';

.cast-settings {
    flex-shrink: 0;
    padding: 6px 10px 8px;
    border-top: 1px solid var(--app-border, #2d3a56);
    font-size: 0.76rem;

    // The same fold heading as "How to read this" under a chart.
    summary {
        display: flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;
        color: var(--app-text-dim, #64748b);
        font-size: 0.7rem;
        text-transform: uppercase;
        letter-spacing: 0.06em;

        &:hover { color: var(--app-text, #e2e8f0); }
    }

    &[open] summary { margin-bottom: 6px; }

    .timing { margin-top: 6px; font-style: normal; font-variant-numeric: tabular-nums; }
}

.set-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2px 0;

    span { flex: 1; color: var(--app-text-muted, #94a3b8); }

    select, input[type='number'] {
        width: 150px;
        padding: 2px 4px;
        border: 1px solid var(--app-border, #2d3a56);
        border-radius: var(--app-radius-sm, 4px);
        background: var(--app-bg, #0f172a);
        color: var(--app-text, #e2e8f0);
        font: inherit;
        font-size: 0.74rem;
    }

    input[type='checkbox'] { accent-color: var(--app-accent, #6366f1); margin: 0; }
}
</style>
