<script setup lang="ts">
import { ref } from 'vue'
import { PhEyeSlash, PhTrash } from '@phosphor-icons/vue'
import { BackendAPI, logError } from '@/bridge/api'
import { useTimelineStore } from '@/stores/timelineStore'
import BaseModal from './BaseModal.vue'

// The store's list, not a copy: the Archive can restore a range while this is open, and the
// HiddenRangesChanged push lands in the store.
const store = useTimelineStore()
const emit = defineEmits<{ close: [] }>()

const newStart = ref<number | null>(null)
const newEnd   = ref<number | null>(null)
const newLabel = ref('')
const error    = ref('')

async function addRange() {
    error.value = ''
    const s = newStart.value
    const e = newEnd.value
    // v-model.number hands back '' for a cleared field, so not just null.
    if (typeof s !== 'number' || typeof e !== 'number' || isNaN(s) || isNaN(e)) { error.value = 'Enter both years.'; return }
    if (e <= s) { error.value = 'End must be greater than start.'; return }
    try {
        const result = await BackendAPI.SaveHiddenRange(store.currentProject!.Id, s, e, newLabel.value.trim() || null)
        if (!result?.range) throw new Error('The range came back empty.')
        store.setHiddenRanges([...store.hiddenRanges, result.range].sort((a, b) => a.StartYear - b.StartYear))
        newStart.value = null
        newEnd.value   = null
        newLabel.value = ''
    } catch (ex) {
        void logError('HiddenRangesModal: SaveHiddenRange failed', ex)
        error.value = `Failed to save range: ${ex instanceof Error ? ex.message : String(ex)}`
    }
}

async function deleteRange(id: number) {
    error.value = ''
    try {
        await BackendAPI.DeleteHiddenRange(id)
        store.setHiddenRanges(store.hiddenRanges.filter(r => r.Id !== id))
    } catch (ex) {
        void logError('HiddenRangesModal: DeleteHiddenRange failed', ex)
        error.value = `Failed to remove range: ${ex instanceof Error ? ex.message : String(ex)}`
    }
}
</script>

<template>
    <BaseModal title="Hide years" width="min(460px, 92vw)" @close="emit('close')">
        <div class="hr-body">
            <p class="hint">
                Hidden years fold into a narrow striped break on the ruler, so a long empty stretch stops
                taking up the screen. Click <b>↔</b> on a break to open it for a moment.
            </p>

            <p v-if="!store.hiddenRanges.length" class="empty">All years visible — no hidden ranges.</p>
            <ul v-else class="ranges">
                <li v-for="r in store.hiddenRanges" :key="r.Id" class="range-row">
                    <span class="years">{{ r.StartYear }} – {{ r.EndYear }}</span>
                    <span class="label">{{ r.Label || '' }}</span>
                    <button
                        class="btn btn--ghost btn--icon btn--sm"
                        aria-label="Show these years again" data-tip="Show these years again"
                        @click="deleteRange(r.Id)"
                    ><PhTrash :size="14" /></button>
                </li>
            </ul>

            <!-- A form, so Enter in any of the three fields adds the range. -->
            <form class="add" @submit.prevent="addRange">
                <input v-model.number="newStart" type="number" placeholder="Start year" aria-label="Start year">
                <span class="sep">–</span>
                <input v-model.number="newEnd" type="number" placeholder="End year" aria-label="End year">
                <input v-model="newLabel" class="label-input" type="text" placeholder="Label (optional)" aria-label="Label">
                <button class="btn btn--sm range-add"><PhEyeSlash :size="14" /> Hide</button>
            </form>
            <p v-if="error" class="error" role="alert">{{ error }}</p>
        </div>
        <template #footer>
            <button class="btn btn--ghost" data-cancel @click="emit('close')">Close</button>
        </template>
    </BaseModal>
</template>

<style scoped lang="scss">
.hr-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px 20px;
    font-size: var(--fs-md);
}

.hint, .empty { margin: 0; color: var(--app-text-muted); line-height: 1.45; }
.hint b { font-weight: 600; color: var(--app-text); }

.ranges {
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-sm);
}

.range-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 4px 4px 10px;

    & + & { border-top: 1px solid var(--app-border); }
}

.years { font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
.label { flex: 1; min-width: 0; color: var(--app-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.add {
    display: flex;
    align-items: center;
    gap: 6px;

    input { width: 88px; height: 26px; }
    .label-input { flex: 1; min-width: 0; width: auto; }
}

.sep { color: var(--app-text-dim); }
.error { margin: 0; color: var(--app-danger-hover); }
</style>
