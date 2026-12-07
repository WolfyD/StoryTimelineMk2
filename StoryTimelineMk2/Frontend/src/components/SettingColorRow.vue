<script setup lang="ts">
/**
 * One colour row of the settings dialog: label and hint, a swatch, and the hex it holds. With `alpha` it
 * adds an opacity slider on the 0-255 channel and writes eight-digit hex, because the swatch alone has
 * nowhere to put the alpha. Both controls read off the value itself, so a preset swapped in under them
 * shows at once and a nudge never writes the old preset's colour back.
 */
import { computed } from 'vue'
import { parseHexAlpha, buildHexAlpha } from '@/utils/layoutDefaults'
import SettingHint from './SettingHint.vue'

defineProps<{ label: string; tip: string; alpha?: boolean }>()
const model = defineModel<string>({ required: true })
const split = computed(() => parseHexAlpha(model.value ?? ''))
const val = (e: Event) => (e.target as HTMLInputElement).value
</script>

<template>
    <span class="s-label">{{ label }} <SettingHint :tip="tip" /></span>
    <div class="color-row">
        <template v-if="alpha">
            <input class="s-color" type="color" :value="split.rgb" @input="model = buildHexAlpha(val($event), split.alpha)" />
            <input class="s-slider" type="range" :value="split.alpha" min="0" max="255" @input="model = buildHexAlpha(split.rgb, Number(val($event)))" />
        </template>
        <input v-else class="s-color" type="color" v-model="model" />
        <span class="color-hex">{{ model }}</span>
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/settingsForm';
</style>
