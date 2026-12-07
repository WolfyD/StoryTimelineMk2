<script setup lang="ts">
/**
 * The settings dialog's Canvas tab: the layout preset (pick, create, reset) and the preset's canvas,
 * axis, tick labels, event boxes, periods and pictures. It edits the dialog's draft in place.
 */
import { PhPlus } from '@phosphor-icons/vue'
import type { SettingsDraft } from '@/composables/useSettingsDraft'
import SettingHint from './SettingHint.vue'
import SettingToggle from './SettingToggle.vue'
import SettingColorRow from './SettingColorRow.vue'
import FontPicker from './FontPicker.vue'

const props = defineProps<{ draft: SettingsDraft }>()
// ponytail: the draft is the dialog's for its life, so its refs are read once, here.
const {
    local, localLayout, presetName, layoutPresets, systemFonts, showNewPreset, newPresetName,
    isResetting, isBuiltinPreset, resetPreset, createPreset,
} = props.draft

/** Konva's `fontStyle` is a CSS font shorthand fragment, and it ignores anything it cannot parse. */
const FONT_STYLES = [
    { value: 'normal',      label: 'Normal' },
    { value: 'bold',        label: 'Bold' },
    { value: 'italic',      label: 'Italic' },
    { value: 'italic bold', label: 'Bold Italic' },
] as const
</script>

<template>
    <div>
        <div class="section-title">Layout Preset</div>
        <div class="settings-grid">
            <span class="s-label">Active Preset <SettingHint tip="Visual layout preset applied to this timeline — controls box sizes, colors, and canvas appearance" /></span>
            <div class="preset-row">
                <select class="s-input" v-model="local.selectedLayoutId">
                    <option v-if="layoutPresets.length === 0" :value="local.selectedLayoutId">{{ presetName }}</option>
                    <option v-for="p in layoutPresets" :key="p.Id" :value="p.Id">{{ p.Name }}</option>
                </select>
                <button class="icon-btn" type="button" aria-label="New preset" data-tip="New preset" @click="showNewPreset = !showNewPreset">
                    <PhPlus :size="14" />
                </button>
            </div>

            <template v-if="isBuiltinPreset">
                <span class="s-label">Reset Preset <SettingHint tip="Restore this built-in preset to its factory values, discarding any changes" /></span>
                <button
                    class="icon-btn icon-btn--reset"
                    type="button"
                    :disabled="isResetting"
                    @click="resetPreset"
                    data-tip="Reset this built-in preset to its default values"
                >
                    {{ isResetting ? 'Resetting…' : 'Reset to defaults' }}
                </button>
            </template>

            <template v-if="showNewPreset">
                <span class="s-label">New Preset Name <SettingHint tip="Name for the new preset, which starts as a copy of the currently active preset" /></span>
                <div class="preset-row">
                    <input class="s-input" type="text" v-model="newPresetName" placeholder="My preset…" data-enter-self @keydown.enter="createPreset" @keydown.escape="showNewPreset = false" />
                    <button class="icon-btn icon-btn--ok" type="button" @click="createPreset">Create</button>
                </div>
            </template>
        </div>

        <div class="section-title">Canvas</div>
        <div class="settings-grid">
            <SettingColorRow v-model="localLayout.TimelineCanvasBackgroundColor" label="Background Color" tip="Background fill color of the entire timeline canvas area" />

            <span class="s-label">Edge Margin Width (px) <SettingHint tip="Pixel padding at the left and right edges of the canvas before the timeline content starts" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineEdgeMarginWidth" :step="5" min="0" />
        </div>

        <div class="section-title">Axis &amp; Ticks</div>
        <div class="settings-grid">
            <SettingColorRow v-model="localLayout.TimelineAxisColor" label="Axis Line Color" tip="Color of the horizontal timeline axis line" />

            <span class="s-label">Tick Distance (px) <SettingHint tip="Pixel distance between major time axis ticks. Used at every zoom level except the ones your calendar's LOD profile gives a distance of their own" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineTickDistance" :step="5" min="10" />

            <span class="s-label">Tick Width (px) <SettingHint tip="Stroke width of tick marks on the timeline axis in pixels" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineTickWidth" :step="0.5" min="0.5" />

            <SettingColorRow v-model="localLayout.TimelineTickColor" label="Tick Color" tip="Color of the tick marks drawn on the timeline axis" />
            <SettingToggle v-model="localLayout.TimelineNonYearTicksSmaller" label="Show Smaller Non-Year Ticks" tip="Draw sub-year ticks (months, days) shorter than year-level ticks" />
        </div>

        <div class="section-title">Tick Labels</div>
        <div class="settings-grid">
            <span class="s-label">Font Family <SettingHint tip="Font used for date labels on the timeline axis" /></span>
            <FontPicker v-model="localLayout.TimelineTickMarkerFontFamily" :fonts="systemFonts" />

            <span class="s-label">Font Style <SettingHint tip="Weight and slant of the axis date labels" /></span>
            <select class="s-input" v-model="localLayout.TimelineTickMarkerFontStyle">
                <option v-for="o in FONT_STYLES" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>

            <span class="s-label">Font Size (px) <SettingHint tip="Font size of the date labels on the axis in pixels" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineTickMarkerFontSize" :step="1" min="6" max="48" />

            <SettingColorRow v-model="localLayout.TimelineTickMarkerTextColor" label="Text Color" tip="Color of the date labels on the timeline axis" />
            <SettingToggle v-model="localLayout.TimelineTickMarkerTextAlwaysOnTop" label="Draw Above Everything" tip="Draw axis date labels above all other canvas elements including event boxes" />
            <SettingToggle v-model="localLayout.TimelineTickMarkerTextAngled" label="Angled Labels" tip="Lean axis date labels 45° so long dates do not run into each other when ticks are close together" />
        </div>

        <div class="section-title">Event Boxes</div>
        <div class="settings-grid">
            <span class="s-label">Box Width (px) <SettingHint tip="Width in pixels of each event box on the canvas" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineEventBoxWidth" :step="10" min="50" />

            <span class="s-label">Box Height (px) <SettingHint tip="Height in pixels of each event box on the canvas" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineEventBoxHeight" :step="5" min="20" />

            <span class="s-label">Y Margin (px) <SettingHint tip="Vertical gap between event boxes when they stack on top of each other" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineEventYMargin" :step="1" min="0" />

            <span class="s-label">Stem Offset (px) <SettingHint tip="Vertical offset of the stem line connecting the box to the timeline axis" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineEventBoxStemOffset" :step="1" />

            <SettingColorRow v-model="localLayout.TimelineEventBackgroundColor" label="Background Color" tip="Fill color of event boxes" />
            <SettingColorRow v-model="localLayout.TimelineEventBorderColor" alpha label="Border Color" tip="Color of the event box outline; the slider is its opacity" />

            <span class="s-label">Border Width (px) <SettingHint tip="Thickness of the event box outline in pixels (0 = no border)" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineEventBorderWidth" :step="1" min="0" />

            <span class="s-label">Corner Rounding (px) <SettingHint tip="Corner radius of event boxes in pixels (0 = sharp corners)" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineEventBorderRadius" :step="1" min="0" />

            <span class="s-label">Font Family <SettingHint tip="Font used for text inside event boxes" /></span>
            <FontPicker v-model="localLayout.TimelineEventFontFamily" :fonts="systemFonts" />

            <span class="s-label">Font Size (px) <SettingHint tip="Font size for text inside event boxes in pixels" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineEventFontSize" :step="1" min="6" max="48" />

            <SettingColorRow v-model="localLayout.TimelineEventTextColor" label="Text Color" tip="Color of the title text inside event boxes" />
            <SettingToggle v-model="localLayout.TimelineEventTextUseEllipsis" label="Truncate Long Titles" tip="Cut long titles off with '…' instead of letting them overflow the box" />
            <SettingToggle v-model="localLayout.TimelineEventBoxShowColor" label="Show Item Color" tip="Display the item's assigned color as a stripe on the edge of the box" />
            <SettingToggle v-model="localLayout.TimelineEventBoxShowColorOnBottom" label="Item Color on Bottom" tip="Show the item color stripe on the bottom edge instead of the left edge" />
            <SettingToggle v-model="localLayout.TimelineEventHasHoverHighlight" label="Highlight on Hover" tip="Change the box border color when the mouse hovers over it" />
            <SettingColorRow v-model="localLayout.TimelineEventHoverColor" label="Hover Color" tip="Border color applied to event boxes on mouse hover (requires Highlight on Hover)" />
        </div>

        <div class="section-title">Periods &amp; Ages</div>
        <div class="settings-grid">
            <span class="s-label">Age Height (px) <SettingHint tip="Height in pixels of age bars spanning the canvas" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineAgeHeight" :step="5" min="10" />

            <span class="s-label">Age Corner Rounding (px) <SettingHint tip="Corner radius of age bars in pixels (0 = sharp corners)" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineAgeCornerRounding" :step="1" min="0" />

            <span class="s-label">Period Height (px) <SettingHint tip="Height in pixels of period bars on the canvas" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelinePeriodHeight" :step="2" min="4" />

            <span class="s-label">Period Corner Rounding (px) <SettingHint tip="Corner radius of period bars in pixels (0 = sharp corners)" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelinePeriodCornerRounding" :step="1" min="0" />

            <span class="s-label">Period Y Margin (px) <SettingHint tip="Vertical spacing above and below period bars" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelinePeriodYMargin" :step="1" />

            <span class="s-label">Period Y Offset (px) <SettingHint tip="Vertical shift applied to all period bars (positive = down)" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelinePeriodYOffset" :step="1" />
        </div>

        <div class="section-title">Pictures &amp; Portraits</div>
        <div class="settings-grid">
            <span class="s-label">Picture Caption Size (px) <SettingHint tip="Font size of the caption strip across the bottom of a picture, in pixels" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelinePictureCaptionFontSize" :step="1" min="4" max="48" />

            <span class="s-label">Portrait Caption Size (px) <SettingHint tip="Font size of the caption under a character portrait, in pixels. Generated titles like 'The birth of …' need a smaller one than event text" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineCharacterCaptionFontSize" :step="1" min="4" max="48" />
        </div>
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/settingsForm';

.preset-row {
    display: flex;
    gap: 6px;
    align-items: center;

    .s-input { flex: 1; }
}

.icon-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    background: var(--app-surface-high, #1e2b44);
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: 4px;
    color: var(--app-text-muted, #94a3b8);
    cursor: pointer;
    transition: background 0.15s, color 0.15s;

    &:hover {
        background: var(--app-surface-high, #1e2b44);
        color: var(--app-text, #e2e8f0);
    }

    &.icon-btn--ok {
        width: auto;
        padding: 0 10px;
        font-size: 12px;
        color: #86efac;
        border-color: var(--app-save-accent, #446b40);

        &:hover {
            background: var(--app-save-accent, #446b40);
            color: #e8f5e5;
        }
    }

    &.icon-btn--reset {
        width: auto;
        padding: 0 10px;
        font-size: 12px;
        color: #fbbf24;
        border-color: #78450a;

        &:hover:not(:disabled) {
            background: #78450a;
            color: #fef3c7;
        }

        &:disabled {
            opacity: 0.5;
            cursor: not-allowed;
        }
    }
}
</style>
