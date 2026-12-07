<script setup lang="ts">
// The item editor's tags: chips, a search-as-you-type box, and the timeline's most-used tags offered
// as click-to-add. The page owns the list (it saves and dirty-checks it); this field edits it in place.
import { ref, computed, onBeforeUnmount } from 'vue'
import { BackendAPI, logError } from '@/bridge/api'
import type { Tag } from '@/types/models'

const tags = defineModel<Tag[]>({ required: true })
const props = defineProps<{ topTags: Tag[] }>()
const emit = defineEmits<{ error: [message: string] }>()

const input = ref<HTMLInputElement | null>(null)
const text = ref('')
const suggestions = ref<Tag[]>([])
let debounce: ReturnType<typeof setTimeout>

/** The most-used tags of this timeline, minus the ones already on the item. */
const suggestedTags = computed(() => props.topTags.filter(t => !tags.value.some(x => x.Name === t.Name)))

function onInput(e: Event) {
  text.value = (e.target as HTMLInputElement).value
  clearTimeout(debounce)
  if (text.value.length < 1) { suggestions.value = []; return }
  debounce = setTimeout(async () => {
    const query = text.value
    try {
      const results = (await BackendAPI.SearchTags(query)) ?? []
      // A tag added while the search was out has emptied the box: the answer is for nothing now.
      if (text.value === query) suggestions.value = results
    } catch (err) {
      emit('error', `Could not search the tags: ${err}`)
      void logError('EditItem: SearchTags error', err)
    }
  }, 200)
}

function clearBox() {
  clearTimeout(debounce)
  text.value = ''
  suggestions.value = []
}

function addByName(name: string) {
  const trimmed = name.trim().toLowerCase()
  if (!trimmed) return
  if (tags.value.some(t => t.Name === trimmed)) return
  tags.value.push({ Id: 0, Name: trimmed })
  clearBox()
}

function addTag(tag: Tag) {
  if (tags.value.some(t => t.Name === tag.Name)) return
  tags.value.push(tag)
  clearBox()
}

function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Enter') return
  e.preventDefault()
  addByName(text.value)
}

function dismissSuggestions() {
  setTimeout(() => { suggestions.value = [] }, 150)
}

// A search still waiting would otherwise fire after the form has gone.
onBeforeUnmount(() => clearTimeout(debounce))

/** The box itself, for the page's Tab path. */
defineExpose({ input })
</script>

<template>
  <div class="field spaced-field">
    <label>Tags</label>
    <div class="tag-input-wrap">
      <div class="tag-chips">
        <span class="chip" v-for="(tag, i) in tags" :key="tag.Name">
          {{ tag.Name }}
          <button class="chip-remove" @click="tags.splice(i, 1)">×</button>
        </span>
        <input
          ref="input"
          type="text"
          class="tag-inline-input"
          v-model="text"
          placeholder="Add tag…"
          @input="onInput"
          @keydown="onKeydown"
          @blur="dismissSuggestions"
        />
      </div>
      <div class="suggestions" v-if="suggestions.length">
        <div
          class="suggestion-item"
          v-for="s in suggestions"
          :key="s.Id"
          @mousedown.prevent="addTag(s)"
        >{{ s.Name }}</div>
      </div>
    </div>
    <div class="top-tags" v-if="suggestedTags.length">
      <button type="button" class="chip chip-suggest" v-for="t in suggestedTags" :key="t.Id" @click="addTag(t)">+ {{ t.Name }}</button>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/editItem';

.spaced-field { margin-top: 16px; }

.tag-input-wrap { position: relative; }

.tag-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 5px 8px;
  border: 1px solid var(--app-border, #334155);
  border-radius: 4px;
  background: var(--app-bg, #0f172a);
  min-height: 34px;
  align-items: center;

  &:focus-within { outline: 2px solid var(--app-accent, #4a90d9); }
}

.top-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 6px;
}

.tag-inline-input {
  border: none !important;
  outline: none !important;
  background: transparent !important;
  padding: 2px 4px !important;
  width: 120px;
  font-size: 0.9rem;
  color: var(--app-text, #e2e8f0);
}
</style>
