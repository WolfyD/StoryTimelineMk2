<script setup lang="ts">
/**
 * The timeline's settings dialog: a search, four tabs over one draft (useSettingsDraft), and Save. The tabs
 * edit the draft in place; this shell owns the dialogs they open and the guard on closing.
 */
import { ref } from 'vue'
import type { TimelineSettings, LayoutSettings } from '@/types/models'
import { useTimelineStore } from '@/stores/timelineStore'
import { useSettingsDraft } from '@/composables/useSettingsDraft'
import { useSettingsSearch } from '@/composables/useSettingsSearch'
import SwatchEditorModal from './SwatchEditorModal.vue'
import LodMaskModal from './LodMaskModal.vue'
import BaseModal from './BaseModal.vue'
import ConfirmModal from './ConfirmModal.vue'
import SettingsGeneralTab from './SettingsGeneralTab.vue'
import SettingsCanvasTab from './SettingsCanvasTab.vue'
import SettingsOverlaysTab from './SettingsOverlaysTab.vue'
import SettingsPanelsTab from './SettingsPanelsTab.vue'

const props = defineProps<{
    settings?: TimelineSettings
    layoutSettings?: LayoutSettings
}>()

const emit = defineEmits<{ close: [] }>()
const store = useTimelineStore()

const draft = useSettingsDraft(props)
const { swatches, defaultLodMask, isSaving, saveError } = draft

const TABS = [
    { id: 'general',  label: 'General' },
    { id: 'canvas',   label: 'Canvas' },
    { id: 'overlays', label: 'Overlays' },
    { id: 'panels',   label: 'Panels' },
] as const
const activeTab = ref<(typeof TABS)[number]['id']>('general')
const modalBodyRef = ref<HTMLElement | null>(null)
const { searchQuery, showAll } = useSettingsSearch(modalBodyRef)

const showSwatchEditor = ref(false)
const showLodPicker = ref(false)

// BL-86: Cancel, the X, Esc and the backdrop all have a panel's worth of deliberate changes to lose.
const showDiscard = ref(false)
function requestClose() {
    if (draft.isDirty()) showDiscard.value = true
    else emit('close')
}

async function save() {
    if (await draft.save()) emit('close')
}
</script>

<template>
    <BaseModal title="Settings" width="min(560px, 92vw)" max-height="82vh" @close="requestClose">
        <div class="search-bar">
            <input
                class="search-input"
                type="text"
                v-model="searchQuery"
                placeholder="Search settings…"
                autocomplete="off"
                spellcheck="false"
            />
        </div>

        <div class="tab-bar">
            <button v-for="t in TABS" :key="t.id" class="tab-btn" :class="{ active: activeTab === t.id }" @click="activeTab = t.id">{{ t.label }}</button>
        </div>

        <div class="modal-body" ref="modalBodyRef">
            <SettingsGeneralTab
                v-show="showAll || activeTab === 'general'" :draft="draft"
                @edit-swatches="showSwatchEditor = true" @pick-lod="showLodPicker = true"
            />
            <SettingsCanvasTab v-show="showAll || activeTab === 'canvas'" :draft="draft" />
            <SettingsOverlaysTab v-show="showAll || activeTab === 'overlays'" :draft="draft" />
            <SettingsPanelsTab v-show="showAll || activeTab === 'panels'" :draft="draft" />
            <p v-if="saveError" class="error-msg">{{ saveError }}</p>
        </div>

        <template #footer>
            <button class="btn btn-cancel" data-cancel @click="requestClose">Cancel</button>
            <button class="btn btn-save" data-primary :disabled="isSaving" @click="save">
                {{ isSaving ? 'Saving…' : 'Save Changes' }}
            </button>
        </template>
    </BaseModal>
    <ConfirmModal
        v-if="showDiscard"
        title="Discard changes?" message="These settings have unsaved changes."
        confirm-label="Discard" cancel-label="Keep editing" danger
        @confirm="emit('close')" @cancel="showDiscard = false"
    />
    <SwatchEditorModal v-if="showSwatchEditor" v-model="swatches" @close="showSwatchEditor = false" />
    <LodMaskModal
        v-if="showLodPicker" v-model="defaultLodMask" :lodProfile="store.lodProfile"
        title="New Items Visible At" hint="Newly created items start out visible at these zoom levels."
        @close="showLodPicker = false"
    />
</template>

<style scoped lang="scss">
.search-bar {
    padding: 8px 20px;
    background: var(--app-surface-raised, #141e33);
    border-bottom: 1px solid var(--app-border, #2d3a56);
    flex-shrink: 0;
}

.search-input {
    width: 100%;
    box-sizing: border-box;
    background: var(--app-surface, #0c1524);
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: 4px;
    color: var(--app-text, #e2e8f0);
    font-size: 13px;
    padding: 5px 10px;
    outline: none;
    transition: border-color 0.15s;

    &:focus { border-color: var(--app-accent, #3b6ec4); }
    &::placeholder { color: #4a5568; }
}

.modal-body {
    overflow-y: auto;
    padding: 12px 20px 20px;
    flex: 1;

    &::-webkit-scrollbar { width: 6px; }
    &::-webkit-scrollbar-track { background: transparent; }
    &::-webkit-scrollbar-thumb { background: var(--app-border, #2d3a56); border-radius: 3px; }
}

.error-msg {
    margin: 12px 0 0;
    font-size: 12px;
    color: #f87171;
}

.btn {
    font-size: 13px;
    font-weight: 500;
    padding: 6px 16px;
    border-radius: 5px;
    cursor: pointer;
    border: none;
    transition: background 0.15s, opacity 0.15s;

    &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
}

.btn-cancel {
    background: transparent;
    color: var(--app-text-muted, #94a3b8);
    border: 1px solid var(--app-border, #2d3a56);

    &:hover {
        background: #ffffff0e;
        color: var(--app-text, #e2e8f0);
    }
}

.btn-save {
    background: var(--app-save-accent, #446b40);
    color: #e8f5e5;

    &:hover:not(:disabled) {
        background: var(--app-save-accent-hover, #52804c);
    }
}

.tab-bar {
    display: flex;
    border-bottom: 1px solid var(--app-border, #2d3a56);
    flex-shrink: 0;
    background: var(--app-surface, #0c1524);
}

.tab-btn {
    flex: 1;
    padding: 9px 0;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    background: transparent;
    border: none;
    border-bottom: 2px solid transparent;
    color: var(--app-text-dim, #4a6080);
    cursor: pointer;
    transition: color 0.15s, border-color 0.15s;

    &:hover { color: var(--app-text-muted, #94a3b8); }

    &.active {
        color: var(--app-text, #e2e8f0);
        border-bottom-color: var(--app-accent, #3b6ec4);
    }
}
</style>
