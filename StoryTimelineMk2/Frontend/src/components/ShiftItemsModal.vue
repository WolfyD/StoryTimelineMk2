<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { BackendAPI, logError } from '@/bridge/api'
import { useTimelineStore, withoutMarkers } from '@/stores/timelineStore'
import { plural } from '@/utils/plural'
import BaseModal from './BaseModal.vue'

const store = useTimelineStore()
const emit = defineEmits<{ close: []; shifted: [delta: number, message: string] }>()

const delta = ref<number | null>(null)
const busy  = ref(false)
const error = ref('')
const input = ref<HTMLInputElement | null>(null)

onMounted(() => input.value?.focus())

async function shift() {
    error.value = ''
    const d = delta.value
    if (typeof d !== 'number' || isNaN(d) || d === 0) { error.value = 'Enter a non-zero year offset.'; return }
    busy.value = true
    try {
        await BackendAPI.ShiftTimelineItems(store.currentProject!.Id, d)
        // The status bar's count, not the backend's: that one has the boundary markers in it.
        const n = withoutMarkers(store.items).length
        emit('shifted', d, `Shifted ${plural(n, 'item')} by ${d > 0 ? '+' : '-'}${plural(Math.abs(d), 'year')}.`)
        emit('close')
    } catch (ex) {
        void logError('ShiftItemsModal: ShiftTimelineItems failed', ex)
        error.value = `Shift failed: ${ex instanceof Error ? ex.message : String(ex)}`
    } finally {
        busy.value = false
    }
}
</script>

<template>
    <BaseModal title="Shift all items" width="min(400px, 92vw)" @close="emit('close')">
        <div class="sh-body">
            <p class="hint">Move every item in this timeline by N years. Use a negative number to shift backwards.</p>
            <label class="field">
                <span>Years</span>
                <input ref="input" v-model.number="delta" type="number" placeholder="Years (e.g. −500)">
            </label>
            <p v-if="error" class="error" role="alert">{{ error }}</p>
        </div>
        <template #footer>
            <button class="btn btn--ghost" data-cancel :disabled="busy" @click="emit('close')">Cancel</button>
            <button class="btn btn--primary shift-apply" data-primary :disabled="busy || !delta" @click="shift">
                {{ busy ? '…' : 'Shift' }}
            </button>
        </template>
    </BaseModal>
</template>

<style scoped lang="scss">
.sh-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px 20px;
    font-size: var(--fs-md);
}

.hint { margin: 0; color: var(--app-text-muted); line-height: 1.45; }

.field {
    display: flex;
    align-items: center;
    gap: 10px;

    input { flex: 1; height: 28px; }
}

.error { margin: 0; color: var(--app-danger-hover); }
</style>
