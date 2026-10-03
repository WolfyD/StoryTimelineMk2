<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import BaseModal from './BaseModal.vue'

/** `taken` is every timeline name there is, so a clash shows while typing instead of failing on save. */
const props = defineProps<{ originalTitle: string; taken: string[] }>()
const emit = defineEmits<{ close: []; confirm: [newTitle: string] }>()

// The first "(copy)" name nobody has: duplicating twice must not open on a clash.
let suggestion = `${props.originalTitle} (copy)`
for (let n = 2; props.taken.includes(suggestion); n++) suggestion = `${props.originalTitle} (copy ${n})`

const newTitle = ref(suggestion)
const input = ref<HTMLInputElement | null>(null)
const clash = computed(() => props.taken.includes(newTitle.value.trim()))

onMounted(() => {
    input.value?.focus()
    input.value?.select()
})

function confirm() {
    const title = newTitle.value.trim()
    if (title && !clash.value) emit('confirm', title)
}
</script>

<template>
    <BaseModal title="Duplicate timeline" width="min(440px, 92vw)" @close="emit('close')">
        <div class="modal-body">
            <label class="field">
                <span>Name of the copy</span>
                <input ref="input" v-model="newTitle" class="s-input" type="text" />
            </label>
            <p v-if="clash" class="error-msg" role="alert">A timeline with that name already exists.</p>
        </div>
        <template #footer>
            <button class="btn btn--ghost" type="button" data-cancel @click="emit('close')">Cancel</button>
            <button class="btn btn--primary" type="button" data-primary :disabled="!newTitle.trim() || clash" @click="confirm">
                Duplicate
            </button>
        </template>
    </BaseModal>
</template>

<style scoped lang="scss">
.modal-body { padding: 16px 24px 20px; display: flex; flex-direction: column; gap: 10px; }
.field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    > span { font-size: var(--fs-sm); color: var(--app-text-muted); }
}
.s-input {
    width: 100%;
    height: 32px;
    padding: 0 10px;
    font-size: var(--fs-md);
    &:focus { border-color: var(--app-accent); }
}
.error-msg { margin: 0; font-size: var(--fs-sm); color: var(--app-danger-hover); }
</style>
