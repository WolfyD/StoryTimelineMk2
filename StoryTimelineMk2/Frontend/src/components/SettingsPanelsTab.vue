<script setup lang="ts">
/** The settings dialog's Panels tab: the colours and fonts of the notes, gallery, calendar and data panels. It edits the dialog's draft in place. */
import type { SettingsDraft } from '@/composables/useSettingsDraft'
import SettingHint from './SettingHint.vue'
import SettingColorRow from './SettingColorRow.vue'
import FontPicker from './FontPicker.vue'

const props = defineProps<{ draft: SettingsDraft }>()
const { localLayout, systemFonts } = props.draft
</script>

<template>
    <div>
        <div class="section-title">Notes Panel</div>
        <div class="settings-grid">
            <SettingColorRow v-model="localLayout.NotesPanelBackgroundColor" label="Background Color" tip="Background color of the notes panel area" />
            <SettingColorRow v-model="localLayout.NotesPanelCardBackgroundColor" label="Card Background Color" tip="Background color of individual note cards" />
            <SettingColorRow v-model="localLayout.NotesPanelTextColor" label="Text Color" tip="Color of note body text" />
            <SettingColorRow v-model="localLayout.NotesPanelHeadingColor" label="Heading Color" tip="Color of headings and field labels within note cards" />
            <SettingColorRow v-model="localLayout.NotesPanelAccentColor" label="Accent Color" tip="Accent color used for highlights and active states in the notes panel" />

            <span class="s-label">Font Size (px) <SettingHint tip="Base font size for text in the notes panel in pixels" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.NotesPanelFontSize" :step="1" min="9" max="24" />
        </div>

        <div class="section-title">Gallery Panel</div>
        <div class="settings-grid">
            <SettingColorRow v-model="localLayout.GalleryPanelBackgroundColor" label="Background Color" tip="Background color of the image gallery panel" />
            <SettingColorRow v-model="localLayout.GalleryPanelBorderColor" label="Border Color" tip="Color of borders and dividers between gallery items" />
            <SettingColorRow v-model="localLayout.GalleryPanelTextColor" label="Text Color" tip="Color of image captions and labels in the gallery panel" />
        </div>

        <div class="section-title">Calendar Panel</div>
        <div class="settings-grid">
            <SettingColorRow v-model="localLayout.CalendarPanelBackgroundColor" label="Background Color" tip="Background color of the calendar panel" />
            <SettingColorRow v-model="localLayout.CalendarPanelBorderColor" label="Border Color" tip="Color of grid lines between days, weeks, and months in the calendar" />
            <SettingColorRow v-model="localLayout.CalendarPanelTextColor" label="Text Color" tip="Color of day numbers, weekday headers, and month labels" />
            <SettingColorRow v-model="localLayout.CalendarPanelWeekHighlightColor" alpha label="Week Highlight Color" tip="Background highlight for the row containing the current week; the slider is its opacity" />
            <SettingColorRow v-model="localLayout.CalendarPanelDayHighlightColor" alpha label="Day Highlight Color" tip="Background highlight for the current day cell; the slider is its opacity" />
        </div>

        <div class="section-title">Data Panel</div>
        <div class="settings-grid">
            <SettingColorRow v-model="localLayout.DataPanelBackgroundColor" label="Background Color" tip="Background color of the data / export panel" />
            <SettingColorRow v-model="localLayout.DataPanelCardBackgroundColor" alpha label="Card Background Color" tip="Background color of individual item cards in the data panel; the slider is its opacity" />
            <SettingColorRow v-model="localLayout.DataPanelH1Color" label="Age Title Color" tip="Color of the top-level age headings in the data panel" />
            <SettingColorRow v-model="localLayout.DataPanelH2Color" label="Period Title Color" tip="Color of period-level headings in the data panel" />
            <SettingColorRow v-model="localLayout.DataPanelH3Color" label="Item Title Color" tip="Color of item-level headings in the data panel" />
            <SettingColorRow v-model="localLayout.DataPanelH4Color" label="Description Color" tip="Color of description / body text in the data panel" />

            <span class="s-label">Font Family <SettingHint tip="Font used throughout the data panel" /></span>
            <FontPicker v-model="localLayout.DataPanelFontFamily" :fonts="systemFonts" />

            <span class="s-label">Font Size (px) <SettingHint tip="Base font size for the data panel in pixels" /></span>
            <input class="s-input s-input--narrow" type="number" v-model.number="localLayout.DataPanelFontSize" :step="1" min="9" max="24" />
        </div>
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/settingsForm';
</style>
