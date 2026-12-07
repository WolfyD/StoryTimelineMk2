<script setup lang="ts">
/** One on/off row of the settings dialog: its label and hint in the first grid column, the switch in the second. */
import SettingHint from './SettingHint.vue'

defineProps<{ label: string; tip: string }>()
const model = defineModel<boolean>({ required: true })
</script>

<template>
    <span class="s-label">{{ label }} <SettingHint :tip="tip" /></span>
    <button class="toggle" :class="{ 'is-on': model }" type="button" @click="model = !model">
        <span class="toggle-thumb" />
    </button>
</template>

<style scoped lang="scss">
@use '@/styles/settingsForm';
</style>
