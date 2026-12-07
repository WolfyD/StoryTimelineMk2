<script setup lang="ts">
/**
 * The settings dialog's Overlays tab: what is drawn over the canvas — the now and hover lines, the data
 * range band, the calendar bands, time breaks and the measure bracket. It edits the dialog's draft in place.
 */
import { computed } from 'vue'
import type { SettingsDraft } from '@/composables/useSettingsDraft'
import SettingHint from './SettingHint.vue'
import SettingToggle from './SettingToggle.vue'
import SettingColorRow from './SettingColorRow.vue'

const props = defineProps<{ draft: SettingsDraft }>()
const { localLayout } = props.draft

/** The three dashes the canvas can draw: Konva `dash()` for the now line, CSS for the hover line. */
const LINE_STYLES = [
    { value: 'solid',  label: 'Solid' },
    { value: 'dashed', label: 'Dashed' },
    { value: 'dotted', label: 'Dotted' },
] as const

// The hover line's style used to be a free-text box, so a preset can hold something the select does
// not offer. Kept as an extra option rather than silently rewritten to a line it never drew.
const strayStyle = computed(() =>
    LINE_STYLES.some(o => o.value === localLayout.TimelineHoverLineStyle) ? '' : localLayout.TimelineHoverLineStyle
)
</script>

<template>
    <div>
        <div class="section-title">Now Line</div>
        <div class="settings-grid">
            <SettingToggle v-model="localLayout.TimelineShowNowLine" label="Show Now Line" tip="Show a vertical marker line at the current 'now' year set for this timeline" />
            <SettingToggle v-model="localLayout.TimelineShowNowLineText" label="Show Label" tip="Draw the word “Now” beside the line, at the top and bottom of the canvas" />
            <SettingColorRow v-model="localLayout.TimelineNowLineColor" label="Line Color" tip="Color of the now line and its label" />

            <span class="s-label">Line Style <SettingHint tip="Whether the now line is drawn solid, dashed or dotted" /></span>
            <select class="s-input" v-model="localLayout.TimelineNowLineStyle">
                <option v-for="o in LINE_STYLES" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>

            <span class="s-label">Line Width (px) <SettingHint tip="Stroke width of the now line in pixels" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineNowLineWidth" :step="1" min="1" />
        </div>

        <div class="section-title">Hover Line</div>
        <div class="settings-grid">
            <SettingToggle v-model="localLayout.TimelineShowHoverLine" label="Show Hover Line" tip="Show a vertical line that follows the mouse cursor across the canvas" />
            <SettingColorRow v-model="localLayout.TimelineHoverLineColor" label="Line Color" tip="Color of the cursor hover line" />

            <span class="s-label">Line Style <SettingHint tip="Whether the hover line is drawn solid, dashed or dotted" /></span>
            <select class="s-input" v-model="localLayout.TimelineHoverLineStyle">
                <option v-for="o in LINE_STYLES" :key="o.value" :value="o.value">{{ o.label }}</option>
                <option v-if="strayStyle" :value="strayStyle">{{ strayStyle }}</option>
            </select>

            <span class="s-label">Line Width (px) <SettingHint tip="Stroke width of the hover line in pixels" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineHoverLineWidth" :step="1" min="1" />
        </div>

        <div class="section-title">Data Range</div>
        <div class="settings-grid">
            <SettingToggle v-model="localLayout.TimelineIsDataRangeVisible" label="Show Data Range" tip="Show the band down the middle of the canvas that marks the stretch of time the side panels are reading" />

            <span class="s-label">Band Width (px) <SettingHint tip="Width of the band in pixels. It also sets how much of the timeline the side panels list — the notes, gallery and data panels all show the items inside this band" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.TimelineDataRangeWidth" :step="10" min="20" />

            <SettingColorRow v-model="localLayout.TimelineDataRangeColor" alpha label="Band Color" tip="Fill color of the data range band; the slider is its opacity" />
        </div>

        <div class="section-title">Calendar Bands</div>
        <div class="settings-grid">
            <SettingToggle v-model="localLayout.TimelineCalendarOverlayEnabled" label="Show Calendar Bands" tip="Draw alternating semi-transparent calendar bands over the timeline canvas to show time divisions" />
            <SettingColorRow v-model="localLayout.TimelineCalendarOverlaySeasonColor" alpha label="Season / Year Color" tip="Color of alternating season or year bands; the slider is its opacity, and a low one keeps the effect subtle" />
            <SettingColorRow v-model="localLayout.TimelineCalendarOverlayMonthColor" alpha label="Month Color" tip="Color of alternating month bands; the slider is its opacity" />
            <SettingColorRow v-model="localLayout.TimelineCalendarOverlayWeekColor" alpha label="Week Color" tip="Color of alternating week bands; the slider is its opacity" />
            <SettingColorRow v-model="localLayout.TimelineCalendarOverlayDayColor" alpha label="Day Color" tip="Color of alternating day bands, only visible at high zoom; the slider is its opacity" />
        </div>

        <div class="section-title">Time Breaks</div>
        <div class="settings-grid">
            <SettingColorRow v-model="localLayout.TimelineBreakFillColor" alpha label="Fill Color" tip="Background fill of collapsed time-break strips; the slider is its opacity" />
            <SettingColorRow v-model="localLayout.TimelineBreakBorderColor" alpha label="Border Color" tip="Color of the left and right border lines of a collapsed time-break strip; the slider is its opacity" />
        </div>

        <div class="section-title">Measurement</div>
        <div class="settings-grid">
            <SettingColorRow v-model="localLayout.MeasureLineColor" label="Line Color" tip="Color of the dotted bracket shown when measurement points are set" />
        </div>
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/settingsForm';
</style>
