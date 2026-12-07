<script setup lang="ts">
// The item editor's characters: who is linked, as what, present or only named, and a picker that can
// invent a character on the spot. The page owns the lists (it saves them, and its text fields attach
// the names they find); this section edits them in place.
import { ref, computed } from 'vue'
import { PhMagicWand } from '@phosphor-icons/vue'
import { BackendAPI, logError } from '@/bridge/api'
import { mediaUrl } from '@/utils/mediaUrl'
import { appearanceOf, blankCharacter } from '@/utils/characterItems'
import type { CharacterItem, ItemCharacterAppearance } from '@/types/models'

const appearances = defineModel<ItemCharacterAppearance[]>('appearances', { required: true })
/** The timeline's characters. One made here joins it, so the text fields can find them by name. */
const characters  = defineModel<CharacterItem[]>('characters', { required: true })
/** Characters taken off this item. The text matcher skips them, so a deleted link stays deleted. */
const dismissed   = defineModel<Set<string>>('dismissed', { required: true })
const expanded    = defineModel<boolean>('expanded', { required: true })
const props = defineProps<{
  itemId: string
  timelineId: number
  /** BL-16: what a newly attached character starts as, set per timeline in Timeline Settings. */
  mentionedOnly: boolean
}>()
const emit = defineEmits<{ error: [message: string] }>()

const showPicker = ref(false)
const filter     = ref('')
const pendingId  = ref('')
const pendingRole = ref('')
const creating   = ref(false)

const unlinked = computed(() => {
  const q = filter.value.toLowerCase()
  const linked = new Set(appearances.value.map(a => a.CharacterId))
  return characters.value
    .filter(c => !linked.has(c.Id))
    .filter(c => !q || c.Name.toLowerCase().includes(q))
})

function openPicker() {
  pendingId.value   = ''
  pendingRole.value = ''
  filter.value      = ''
  showPicker.value  = true
}

function confirmAdd() {
  if (!pendingId.value) return
  const char = characters.value.find(c => c.Id === pendingId.value)
  if (!char) return
  appearances.value.push(appearanceOf(char, pendingRole.value || null, props.mentionedOnly))
  dismissed.value.delete(char.Id)   // added by hand: the save clears the stored dismissal too
  showPicker.value = false
}

function remove(index: number) {
  const [removed] = appearances.value.splice(index, 1)
  if (!removed) return
  // Whether it was detected or added by hand, taking it off is an answer: remember it, or the
  // next blur puts it straight back.
  dismissed.value.add(removed.CharacterId)
  BackendAPI.DismissCharacterLink(props.itemId, removed.CharacterId).catch(err => {
    emit('error', `Could not remember that removal: ${err}`)
    void logError('EditItem: DismissCharacterLink error', err)
  })
}

/** Initials from a display name; characterItems' `initials` wants the whole character. */
function nameInitials(name: string) {
  return name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
}

/** The portrait of an already-linked character: the appearance row only carries name and color. */
function portraitOf(characterId: string) {
  return characters.value.find(c => c.Id === characterId)?.PortraitPath ?? null
}

/**
 * Invent a character without leaving the editor. What was typed into the filter becomes the name,
 * and the backend splits it into first and last — the same path the importer uses.
 */
async function createFromFilter() {
  const name = filter.value.trim()
  if (!name || creating.value) return
  creating.value = true
  try {
    const result = await BackendAPI.SaveCharacter({ ...blankCharacter(props.timelineId), Name: name })
    if (result?.status !== 'ok') throw new Error('The character was not saved.')
    characters.value.push(result.character)
    pendingId.value = result.character.Id
    filter.value    = ''
  } catch (err) {
    emit('error', `Could not create the character: ${err}`)
    void logError('EditItem: createCharacter error', err)
  } finally {
    creating.value = false
  }
}

/** Esc: closes the picker if it was open, and says whether it was. */
function closePicker() {
  const was = showPicker.value
  showPicker.value = false
  return was
}

defineExpose({ closePicker })
</script>

<template>
  <div class="section collapsible-section">
    <div class="collapsible-header" @click="expanded = !expanded">
      <h3 class="section-title">Characters</h3>
      <span class="collapse-toggle">{{ expanded ? '▲' : '▼' }}</span>
    </div>
    <div v-if="expanded" class="collapsible-body">
      <div class="char-list">
        <div class="char-ref" v-for="(app, i) in appearances" :key="app.CharacterId">
          <div
            class="char-avatar"
            :style="{ backgroundColor: app.CharacterColor || '#7c8cbe' }"
          >
            <img v-if="portraitOf(app.CharacterId)" :src="mediaUrl(portraitOf(app.CharacterId)!)" :alt="app.CharacterName" />
            <template v-else>{{ nameInitials(app.CharacterName) }}</template>
          </div>
          <div class="char-info">
            <span class="char-name">
              {{ app.CharacterName }}
              <span v-if="app.AutoDetected" class="char-auto" data-tip="Found in this item's text"><PhMagicWand :size="12" /></span>
            </span>
            <input
              class="char-role-input"
              type="text"
              :value="app.Role ?? ''"
              placeholder="Role / connection…"
              @input="app.Role = ($event.target as HTMLInputElement).value || null"
            />
          </div>
          <!-- Present or only named (BL-16): only the present are drawn moving across the map. -->
          <button
            type="button"
            class="char-presence"
            :class="{ 'is-mentioned': app.MentionedOnly }"
            :data-tip="app.MentionedOnly
              ? 'Named here, but not present — click to say they were there'
              : 'There when this happened — click to say they were only named'"
            @click="app.MentionedOnly = !app.MentionedOnly"
          >{{ app.MentionedOnly ? 'Mentioned' : 'Present' }}</button>
          <button class="btn-icon" @click="remove(i)">×</button>
        </div>
      </div>
      <button class="btn btn-secondary btn-sm" @click="openPicker">+ Add character</button>

      <div class="picker-overlay" v-if="showPicker">
        <div class="picker-panel">
          <div class="picker-header">
            <span>Select character</span>
            <button class="btn-icon" @click="showPicker = false">×</button>
          </div>
          <input
            type="text"
            class="picker-search"
            v-model="filter"
            placeholder="Filter…"
          />
          <div class="picker-list">
            <div
              class="picker-item"
              v-for="c in unlinked"
              :key="c.Id"
              :class="{ selected: pendingId === c.Id }"
              @click="pendingId = c.Id"
            >
              <div
                class="char-avatar sm"
                :style="{ backgroundColor: c.Color || '#7c8cbe' }"
              >
                <img v-if="c.PortraitPath" :src="mediaUrl(c.PortraitPath)" :alt="c.Name" />
                <template v-else>{{ nameInitials(c.Name) }}</template>
              </div>
              {{ c.Name }}
            </div>
            <p v-if="!unlinked.length" class="picker-empty">
              {{ filter.trim() ? 'No one by that name yet.' : 'No characters found.' }}
            </p>
          </div>
          <div class="picker-role">
            <input type="text" v-model="pendingRole" placeholder="Role / connection (optional)" />
          </div>
          <div class="picker-footer">
            <button
              v-if="filter.trim()"
              class="btn btn-secondary btn-sm picker-new"
              :disabled="creating"
              @click="createFromFilter"
            >+ New &ldquo;{{ filter.trim() }}&rdquo;</button>
            <button class="btn btn-secondary btn-sm" @click="showPicker = false">Cancel</button>
            <button class="btn btn-primary btn-sm" :disabled="!pendingId" @click="confirmAdd">Add</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/editItem';

.char-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 10px;
}

.char-ref {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  background: var(--app-surface, #162032);
  border: 1px solid var(--app-border, #334155);
  border-radius: 5px;
}

.char-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-weight: 700;
  font-size: 0.85rem;
  flex-shrink: 0;

  &.sm { width: 28px; height: 28px; font-size: 0.75rem; }

  img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
}

.char-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  flex: 1;
}

.char-name { font-weight: 600; font-size: 0.9rem; }

// Present / Mentioned switch on a character row: the active colours of .seg-btn, one button wide.
.char-presence {
  flex-shrink: 0;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: #2c5f8a;
  color: #e8f0ff;
  font-size: 0.72rem;
  font-weight: 600;
  cursor: pointer;
  user-select: none;

  &:hover { filter: brightness(1.15); }

  &.is-mentioned {
    background: var(--app-surface, #0c1524);
    border-color: var(--app-border, #2d3a56);
    color: var(--app-text-muted, #94a3b8);
    font-weight: 500;
  }
}

.char-role-input {
  border: 1px solid var(--app-border, #334155);
  border-radius: 4px;
  padding: 3px 6px;
  font-size: 0.82rem;
  background: var(--app-bg, #0f172a);
  color: var(--app-text, #e2e8f0);
  width: 100%;
  &:focus { outline: 2px solid var(--app-accent, #4a90d9); }
}

.picker-role {
  padding: 10px 14px;
  border-top: 1px solid var(--app-border, #334155);

  input {
    width: 100%;
    padding: 6px 10px;
    border: 1px solid var(--app-border, #334155);
    border-radius: 4px;
    font-size: 0.9rem;
    background: var(--app-bg, #0f172a);
    color: var(--app-text, #e2e8f0);
    &:focus { outline: 2px solid var(--app-accent, #4a90d9); }
    &::placeholder { color: var(--app-text-dim, #64748b); }
  }
}
</style>
