<script setup lang="ts">
/**
 * What a right-click on a character offers, the same on the map and in the cast window beside it.
 * Only the entries: each page keeps the positioned `.map-menu` box around it, and what a pick does.
 */
import { PhPath, PhSkipBack, PhSkipForward, PhUser, PhUserFocus, PhUserMinus, PhUserPlus, PhUsersThree } from '@phosphor-icons/vue'
import type { WhoAction } from '@/utils/mapCast'

defineProps<{
    name: string
    colour: string
    /** On the map now: the entry hides them, else it shows them. */
    followed: boolean
    /** Only some are shown, so "Show everyone again" is offered. */
    following: boolean
    canPrev: boolean
    canNext: boolean
}>()

const emit = defineEmits<{ pick: [what: WhoAction | 'toggle' | 'everyone'] }>()
</script>

<template>
    <p class="menu-title">
        <span class="place-dot" :style="{ background: colour }" /> {{ name }}
    </p>
    <button @click="emit('pick', 'sheet')"><PhUser :size="14" /> Open their character sheet</button>
    <hr />
    <button @click="emit('pick', 'only')"><PhUserFocus :size="14" /> Show only {{ name }}</button>
    <button @click="emit('pick', 'toggle')">
        <template v-if="followed"><PhUserMinus :size="14" /> Hide from the map</template>
        <template v-else><PhUserPlus :size="14" /> Show on the map</template>
    </button>
    <button v-if="following" @click="emit('pick', 'everyone')"><PhUsersThree :size="14" /> Show everyone again</button>
    <button @click="emit('pick', 'journey')"><PhPath :size="14" /> Show only their whole journey</button>
    <hr />
    <button :disabled="!canPrev" @click="emit('pick', 'prev')"><PhSkipBack :size="14" /> Their previous appearance</button>
    <button :disabled="!canNext" @click="emit('pick', 'next')"><PhSkipForward :size="14" /> Their next appearance</button>
</template>

<style scoped lang="scss">
// The entries sit in the page's .map-menu box, so its rules are needed under this component's scope too.
@use '@/styles/mapShared';
</style>
