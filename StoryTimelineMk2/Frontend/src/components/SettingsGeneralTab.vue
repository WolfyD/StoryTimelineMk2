<script setup lang="ts">
/**
 * The settings dialog's General tab: navigation, what new items start with, filtering, animation and the
 * window. It edits the dialog's draft in place; the swatches and the LOD mask open their own dialogs,
 * which the shell owns.
 */
import { useTimelineStore } from '@/stores/timelineStore'
import { MOD } from '@/utils/shortcuts'
import type { SettingsDraft } from '@/composables/useSettingsDraft'
import SettingHint from './SettingHint.vue'
import SettingToggle from './SettingToggle.vue'
import SettingColorRow from './SettingColorRow.vue'

const props = defineProps<{ draft: SettingsDraft }>()
defineEmits<{ 'edit-swatches': []; 'pick-lod': [] }>()
const store = useTimelineStore()
// ponytail: the draft is the dialog's for its life, so its refs are read once, here.
const { local, localLayout, swatches, lodSummary, defaultMentionedOnly } = props.draft
</script>

<template>
    <div>
        <div class="section-title">Navigation</div>
        <div class="settings-grid">
            <span class="s-label">Pan Speed (×) <SettingHint tip="Middle-mouse pan speed multiplier. Default 5 = normal feel; lower = slower, higher = faster" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="local.PanSpeedMultiplier" :step="0.1" min="0.01" max="100" />

            <span class="s-label">Pan Deadzone (px) <SettingHint tip="Width of the neutral zone at screen center where middle-mouse does not pan; cursor shows ↔ but no movement occurs" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="local.PanDeadzone" :step="1" min="0" max="500" />

            <span class="s-label">Keyboard Pan Speed (px/s) <SettingHint tip="How fast ← / → pan the timeline while held; Shift triples it" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="local.KeyboardPanSpeed" :step="50" min="50" max="5000" />
        </div>

        <div class="section-title">New Items</div>
        <div class="settings-grid">
            <SettingColorRow v-model="local.DefaultItemColor" label="Default Item Color" tip="Color pre-filled for every new item on this timeline" />

            <span class="s-label">Color Swatches <SettingHint tip="The quick-pick colors offered in the edit item window" /></span>
            <button class="swatch-preview" type="button" aria-label="Edit swatches" data-tip="Edit swatches" @click="$emit('edit-swatches')">
                <span v-for="(c, i) in swatches" :key="i" class="swatch-dot" :style="{ background: c }" />
            </button>

            <span class="s-label">Visible At <SettingHint tip="LOD levels a newly created item is visible at; changeable per item in the edit window" /></span>
            <button class="lod-summary" type="button" data-tip="Choose levels" @click="$emit('pick-lod')">{{ lodSummary }}</button>

            <span class="s-label">Attached Characters <SettingHint tip="Whether a character added to an item starts as present at it or only mentioned in it; changeable per character in the edit window. Only characters who were present are drawn moving across the map" /></span>
            <div class="radio-group">
                <label class="radio-opt">
                    <input type="radio" :checked="!defaultMentionedOnly" @change="defaultMentionedOnly = false" />
                    Present
                </label>
                <label class="radio-opt">
                    <input type="radio" :checked="defaultMentionedOnly" @change="defaultMentionedOnly = true" />
                    Mentioned
                </label>
            </div>
        </div>

        <div class="section-title">Filtering</div>
        <div class="settings-grid">
            <!-- Not part of the draft: it applies at once, as the toolbar's own switch does. -->
            <span class="s-label">Filtered Items <SettingHint tip="How items excluded by active filters are displayed — hidden removes them; dimmed fades them out" /></span>
            <div class="radio-group">
                <label class="radio-opt">
                    <input type="radio" :checked="store.filterDisplayMode === 'hidden'" @change="store.setFilterDisplayMode('hidden')" />
                    Hidden
                </label>
                <label class="radio-opt">
                    <input type="radio" :checked="store.filterDisplayMode === 'dimmed'" @change="store.setFilterDisplayMode('dimmed')" />
                    Dimmed
                </label>
            </div>
        </div>

        <div class="section-title">Animation</div>
        <div class="settings-grid">
            <SettingToggle v-model="localLayout.TimelineAnimateOnJumpToYear" label="Animate Jump to Year" tip="Smoothly scroll the canvas when jumping to a specific year instead of cutting instantly" />

            <span class="s-label">Jump Duration (ms) <SettingHint tip="Duration of the jump-to-year scroll animation in milliseconds (0 = instant)" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineJumpToYearAnimationLength" :step="50" min="0" />

            <SettingToggle v-model="localLayout.TimelineAnimateLodChange" label="Animate LOD Change" tip="Fade the canvas when the level of detail (zoom scale) changes" />

            <span class="s-label">LOD Duration (ms) <SettingHint tip="Duration of the level-of-detail change animation in milliseconds (0 = instant)" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineLodChangeAnimationLength" :step="50" min="0" />
        </div>

        <div class="section-title">Window</div>
        <div class="settings-grid">
            <SettingToggle v-model="local.IsFullscreen" label="Fullscreen" tip="Run the timeline window in borderless fullscreen mode" />

            <span class="s-label">Toolbar Title <SettingHint tip="The bar across the top: the title large with the author under it, the title alone on a slim bar, or neither — the title stays in the window's title bar and ⋯ stays on the bar" /></span>
            <select class="s-input" v-model.number="local.HeaderMode">
                <option :value="0">Title and author</option>
                <option :value="1">Title only</option>
                <option :value="2">Hidden</option>
            </select>

            <SettingToggle v-model="local.UseCustomScaling" label="Custom Scaling" :tip="`Zoom this window — the same zoom ${MOD}+mouse wheel drives, remembered per timeline. F10 toggles it.`" />

            <template v-if="local.UseCustomScaling">
                <span class="s-label">Scale Factor (×) <SettingHint tip="Zoom factor applied to this window (1.0 = 100%, 2.0 = 200%)" /></span>
                <input class="s-input s-input--narrow" type="number" v-model.number="local.CustomScale" :step="0.1" min="0.5" max="4" />
            </template>
        </div>
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/settingsForm';

// Both open a dialog; styled as a soft chip rather than a button so they read as values
.swatch-preview,
.lod-summary {
    justify-self: start;
    padding: 6px 10px;
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: 6px;
    background: color-mix(in srgb, var(--app-accent, #4a90d9) 10%, var(--app-surface, #0c1524));
    cursor: pointer;
    transition: border-color 0.12s, background 0.12s;

    &:hover {
        border-color: var(--app-accent, #4a90d9);
        background: color-mix(in srgb, var(--app-accent, #4a90d9) 18%, var(--app-surface, #0c1524));
    }
}

.swatch-preview {
    display: flex;
    gap: 5px;
}

.swatch-dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
}

.lod-summary {
    font-size: 0.8rem;
    color: var(--app-text, #e2e8f0);
    text-align: left;
}

.radio-group {
    display: flex;
    gap: 14px;
    align-items: center;
    padding: 2px 0;
}

.radio-opt {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 13px;
    color: var(--app-text-muted, #94a3b8);
    cursor: pointer;

    input[type="radio"] {
        accent-color: #6aaa6a;
        cursor: pointer;
    }
}
</style>
