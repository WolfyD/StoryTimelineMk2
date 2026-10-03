<script setup lang="ts">
// Every item's "visible at zoom levels" at once. A dialog of its own, so the toggles are never one
// stray click away from rewriting every item.
import { computed, ref } from 'vue'
import { BackendAPI, logError } from '@/bridge/api'
import { useTimelineStore, withoutMarkers } from '@/stores/timelineStore'
import { ALL_LODS_MASK } from '@/utils/timelinePrefs'
import { plural } from '@/utils/plural'
import LodMaskModal from './LodMaskModal.vue'

const store = useTimelineStore()
const emit = defineEmits<{ close: []; done: [message: string] }>()

const mask  = ref(ALL_LODS_MASK)
const busy  = ref(false)
const error = ref('')
// The status bar's count, not the backend's: that one has the boundary markers in it.
const all = computed(() => plural(withoutMarkers(store.items).length, 'item'))

async function apply(m: number) {
    error.value = ''
    busy.value  = true
    try {
        await BackendAPI.SetTimelineItemsLodMask(store.currentProject!.Id, m)
        await store.loadTimelineData(store.currentProject!.Id)
        emit('done', `Updated ${all.value}.`)
        emit('close')
    } catch (ex) {
        void logError('ItemVisibilityModal: SetTimelineItemsLodMask failed', ex)
        error.value = `Update failed: ${ex instanceof Error ? ex.message : String(ex)}`
    } finally {
        busy.value = false
    }
}
</script>

<template>
    <LodMaskModal
        v-model="mask"
        :lod-profile="store.lodProfile"
        title="Visibility of all items"
        :hint="`The zoom levels every item shows at. This replaces each item's own setting, for all ${all} in this timeline.`"
        :apply-label="`Apply to ${all}`"
        danger :close-on-apply="false" :busy="busy" :error="error"
        @apply="apply" @close="emit('close')"
    />
</template>
