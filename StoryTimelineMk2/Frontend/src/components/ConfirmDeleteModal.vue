<script setup lang="ts">
import { PhWarning } from '@phosphor-icons/vue'
import BaseModal from './BaseModal.vue'

withDefaults(defineProps<{ title: string; heading?: string; sub?: string }>(), {
    heading: 'Delete timeline',
    sub: 'All items, characters, and notes inside it will be permanently removed.',
})
const emit = defineEmits<{ close: []; confirm: [] }>()
</script>

<template>
    <BaseModal :title="heading" width="min(440px, 92vw)" @close="emit('close')">
        <div class="modal-body">
            <PhWarning :size="32" class="warning-icon" />
            <p>Delete <strong>{{ title }}</strong>?</p>
            <p class="sub">{{ sub }}</p>
        </div>
        <template #footer>
            <button class="btn btn--ghost" type="button" data-cancel @click="emit('close')">Cancel</button>
            <button class="btn btn--danger" type="button" data-primary @click="emit('confirm')">Delete</button>
        </template>
    </BaseModal>
</template>

<style scoped lang="scss">
.modal-body {
    padding: 24px 24px 20px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    text-align: center;
    font-size: var(--fs-md);
    p { margin: 0; }
    .sub { font-size: var(--fs-sm); color: var(--app-text-muted); line-height: 1.5; }
}
.warning-icon { color: var(--app-danger-hover); }
</style>
