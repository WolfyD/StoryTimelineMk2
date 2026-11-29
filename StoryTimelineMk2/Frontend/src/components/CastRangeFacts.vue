<script setup lang="ts">
/**
 * A range on the map, said in words: the map shows the shape, this says the numbers. Folded away or
 * not is kept per machine, like the rest of the cast window's layout.
 */
import { ref, watch } from 'vue'
import { PhCaretRight, PhPath } from '@phosphor-icons/vue'
import { plural } from '@/utils/plural'
import type { RangeFacts } from '@/utils/mapCast'

defineProps<{ facts: RangeFacts }>()

const RANGE_KEY = 'mapCastRangeFolded'
const folded = ref(localStorage.getItem(RANGE_KEY) === '1')
watch(folded, f => localStorage.setItem(RANGE_KEY, f ? '1' : '0'))
</script>

<template>
    <section class="side-block range-block">
        <button class="side-head fold-head" :aria-expanded="!folded" @click="folded = !folded">
            <PhCaretRight :size="11" class="fold-caret" :class="{ open: !folded }" />
            <PhPath :size="14" /> In this range
        </button>
        <template v-if="!folded">
            <p v-if="!facts.trips" class="side-note">Nobody shown moved between places here.</p>
            <template v-else>
                <p class="range-line">
                    {{ plural(facts.moved, 'person', 'people') }} travelled,
                    {{ plural(facts.trips, 'journey') }}
                    along {{ plural(facts.roads, 'road') }}
                </p>
                <p v-if="facts.busiest" class="range-line">
                    Busiest: {{ facts.busiest.text }}
                    <span class="pin-count">{{ facts.busiest.people }}</span>
                </p>
                <p v-if="facts.faint" class="side-note">
                    +{{ plural(facts.faint, 'minor road') }} drawn faint
                </p>
                <p v-if="facts.parties.length" class="range-line" data-tip="People who made every journey of the range together">
                    Together: {{ facts.parties.join(' · ') }}
                </p>
            </template>
            <p v-if="facts.stay" class="range-line">
                Longest stay: {{ facts.stay.text }}, {{ facts.stay.long }}
            </p>
            <p v-for="m in facts.meetings" :key="m.text" class="range-line">
                Met at {{ m.text }} <span class="pin-count">{{ m.n }}</span>
            </p>
        </template>
    </section>
</template>

<style scoped lang="scss">
@use '@/styles/mapShared';
@use '@/styles/castShared';

.range-block { flex: 0 0 auto; }

.fold-head {
    padding: 0;
    border: none;
    background: none;
    font-family: inherit;
    cursor: pointer;

    &:hover { color: var(--app-text, #e2e8f0); }

    .fold-caret { transition: transform 0.14s; }
    .fold-caret.open { transform: rotate(90deg); }
}
</style>
