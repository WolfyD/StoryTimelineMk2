<script setup lang="ts">
import { ref } from 'vue'
import { PhWarning, PhImages } from '@phosphor-icons/vue'
import BaseModal from './BaseModal.vue'
import type { TimelineImportPreview } from '@/types/models'

const props = defineProps<{ preview: TimelineImportPreview }>()
const emit  = defineEmits<{ close: []; confirm: [path: string] }>()

const isWorking = ref(false)
const replaces = props.preview.hasConflict && props.preview.includeIds

function confirm() {
    isWorking.value = true
    emit('confirm', props.preview.sourcePath)
}

function formatPath(p: string) {
    return p.length > 60 ? '…' + p.slice(-57) : p
}
</script>

<template>
    <BaseModal title="Import timeline" width="min(480px, 92vw)" @close="emit('close')">
        <div class="modal-body">
            <p class="source-path" :data-tip="preview.sourcePath">{{ formatPath(preview.sourcePath) }}</p>

            <div class="stat-row">
                <span class="stat-label">Timeline</span>
                <span class="stat-value">{{ preview.timelineTitle }}</span>
            </div>
            <div class="stat-row">
                <span class="stat-label">Items</span>
                <span class="stat-value">{{ preview.itemCount }}</span>
            </div>
            <div v-if="preview.hasMedia" class="stat-row">
                <span class="stat-label media-label"><PhImages :size="13" /> Pictures</span>
                <span class="stat-value">{{ preview.mediaCount }}</span>
            </div>
            <!-- The export dialog's two kinds of file, by the same names. -->
            <div class="stat-row">
                <span class="stat-label">Exported as</span>
                <span class="stat-value mode-badge">{{ preview.includeIds ? 'A backup' : 'A copy' }}</span>
            </div>

            <div v-if="replaces" class="conflict-block">
                <div class="conflict-header">
                    <PhWarning :size="15" />
                    It replaces a timeline you have
                </div>
                <p class="conflict-name">{{ preview.conflictingTimelineTitle }}</p>
                <p class="conflict-note">All items, characters, and settings of that timeline will be deleted and replaced with the ones in this file.</p>
            </div>

            <p v-else-if="!preview.includeIds" class="no-conflict">
                A copy always comes in as a new timeline, even if one with the same name is already here.
            </p>
        </div>
        <template #footer>
            <button class="btn btn--ghost" type="button" data-cancel :disabled="isWorking" @click="emit('close')">Cancel</button>
            <button
                class="btn"
                :class="replaces ? 'btn--danger' : 'btn--primary'"
                type="button"
                data-primary
                :disabled="isWorking"
                @click="confirm"
            >
                {{ isWorking ? 'Importing…' : replaces ? 'Replace & import' : 'Import' }}
            </button>
        </template>
    </BaseModal>
</template>

<style scoped lang="scss">
.modal-body {
    padding: 20px 24px; display: flex; flex-direction: column; gap: 10px;
}
.source-path {
    margin: 0; font-size: var(--fs-xs); font-family: monospace;
    color: var(--app-text-dim); word-break: break-all;
}
.stat-row {
    display: flex; justify-content: space-between; align-items: center;
    font-size: var(--fs-md); padding: 4px 0;
    border-bottom: 1px solid var(--app-border);
}
.stat-label {
    color: var(--app-text-muted);
    display: flex; align-items: center; gap: 5px;
}
.stat-value { color: var(--app-text); font-weight: 500; }

// Neutral either way: a backup only overwrites when there is something to overwrite, and then the block below says so.
.mode-badge {
    font-size: var(--fs-xs); font-weight: 600; padding: 2px 8px; border-radius: 999px;
    color: var(--app-accent-hover); background: color-mix(in srgb, var(--app-accent) 16%, transparent);
}

.conflict-block {
    background: color-mix(in srgb, var(--app-danger) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--app-danger) 40%, transparent);
    border-radius: var(--app-radius);
    padding: 12px 14px; display: flex; flex-direction: column; gap: 6px;
}
.conflict-header {
    display: flex; align-items: center; gap: 6px;
    color: var(--app-danger-hover); font-size: var(--fs-md); font-weight: 600;
}
.conflict-name { margin: 0; font-size: var(--fs-md); color: var(--app-text); font-style: italic; }
.conflict-note { margin: 0; font-size: var(--fs-sm); color: var(--app-text-muted); line-height: 1.5; }
.no-conflict { margin: 0; font-size: var(--fs-sm); color: var(--app-text-muted); line-height: 1.5; }
</style>
