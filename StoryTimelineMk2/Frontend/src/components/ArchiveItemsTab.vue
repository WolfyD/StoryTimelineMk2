<script setup lang="ts">
/**
 * BL-88: the Archive's Items tab — this timeline's items as a list, by kind, searched and sorted, with
 * ticks for the bulk edit. The page owns the list and the trash; the tab owns how it is looked at,
 * and is kept alive with v-show so a tick or a search survives a look at another tab.
 */
import { computed, ref, watch, type Component } from 'vue'
import { PhCalendarBlank, PhCrosshair, PhEye, PhMagnifyingGlass, PhPencilSimple, PhTrash } from '@phosphor-icons/vue'
import { BackendAPI } from '@/bridge/api'
import { useMultiPick } from '@/composables/useMultiPick'
import { archiveRows, type ArchiveSort } from '@/utils/archiveItems'
import ArchiveBulkBar from '@/components/ArchiveBulkBar.vue'
import ArchiveMultiSwitch from '@/components/ArchiveMultiSwitch.vue'
import type { Story, TimelineItem } from '@/types/models'

const props = defineProps<{
    timelineId: number
    /** Every item not in the trash. */
    items: TimelineItem[]
    /** Births and deaths of characters off the timeline: listed, but not drawn there. */
    hidden: Set<string>
    loading: boolean
    icons: Record<number, Component>
    when: (i: TimelineItem) => string
    /** For the bulk bar. */
    tags: { Id: number; Name: string; UsageCount: number }[]
    binned: string[]
    stories: Story[]
    /** The row whose character is being switched on. */
    revealing: string | null
}>()
const emit = defineEmits<{ jump: [TimelineItem]; open: [TimelineItem]; reveal: [TimelineItem]; trash: [TimelineItem] }>()

const CHIPS = [
    { id: 0, label: 'All' }, { id: 1, label: 'Events' }, { id: 2, label: 'Periods' }, { id: 3, label: 'Ages' },
    { id: 4, label: 'Pictures' }, { id: 5, label: 'Notes' }, { id: 6, label: 'Bookmarks' }, { id: 7, label: 'Characters' },
]
const SORTS: { id: ArchiveSort; label: string }[] = [
    { id: 'date', label: 'Date' }, { id: 'length', label: 'Length' }, { id: 'name', label: 'Name' },
    { id: 'importance', label: 'Importance' }, { id: 'added', label: 'Date added' },
]

const type = ref(0)
const sort = ref<ArchiveSort>('date')
const query = ref('')

const counts = computed(() => {
    const n: Record<number, number> = { 0: props.items.length }
    for (const i of props.items) n[i.TypeId] = (n[i.TypeId] ?? 0) + 1
    return n
})
const rows = computed(() => archiveRows(props.items, type.value, query.value, sort.value))

/** A hidden birth or death is rebuilt here, not read, and the markers are the timeline's own. */
const pickable = (i: TimelineItem) => i.TypeId < 8 && !props.hidden.has(i.Id)
const { multi, picked, selection, allShown, pick, toggleAll, clear, drop } = useMultiPick(() => rows.value.filter(pickable), i => i.Id)

// Gone to the trash, from here or any tab, or with the character it belongs to: restored, it comes back unticked.
watch(() => props.items, items => {
    const ids = new Set(items.map(i => i.Id))
    for (const id of picked.value) if (!ids.has(id)) drop(id)
})

function trashPicked() {
    for (const i of selection.value) emit('trash', i)
}
</script>

<template>
    <div class="ai-root">
        <div class="ar-tools">
            <div class="ar-chips">
                <button
                    v-for="chip in CHIPS"
                    :key="chip.id"
                    class="ar-chip"
                    :class="{ 'ar-chip--on': type === chip.id }"
                    @click="type = chip.id"
                >
                    <component :is="icons[chip.id]" v-if="chip.id" :size="15" />
                    {{ chip.label }}
                    <span class="ar-chip-count">{{ counts[chip.id] ?? 0 }}</span>
                </button>
            </div>
            <select v-model="sort" class="ar-sort" aria-label="Sort by" data-tip="Sort by">
                <option v-for="s in SORTS" :key="s.id" :value="s.id">{{ s.label }}</option>
            </select>
        </div>

        <div class="ar-tools">
            <label class="ar-search">
                <PhMagnifyingGlass :size="15" />
                <input v-model="query" type="text" placeholder="Search items…" />
            </label>
            <ArchiveMultiSwitch v-model="multi" :all="allShown" :some="selection.length > 0" :empty="!rows.some(pickable)" @all="toggleAll" />
        </div>

        <div v-if="loading" class="ar-empty">Loading…</div>
        <p v-else-if="!rows.length" class="ar-empty">{{ query ? `Nothing matches “${query}”.` : 'Nothing of this kind yet.' }}</p>

        <ul v-else class="ar-rows">
            <li
                v-for="i in rows"
                :key="i.Id"
                class="ar-row"
                :class="{ 'ar-row--hidden': hidden.has(i.Id), 'ar-row--coloured': i.Color, 'ar-row--picked': picked.has(i.Id) }"
                :style="i.Color ? { '--item-colour': i.Color } : undefined"
            >
                <div class="ar-row-head">
                    <template v-if="multi">
                        <input
                            v-if="pickable(i)"
                            type="checkbox"
                            class="ar-pick"
                            :checked="picked.has(i.Id)"
                            :aria-label="`Tick ${i.Title || 'Untitled'}`"
                            data-tip="Tick to edit with others; shift-click ticks a run"
                            @click="pick(i, $event)"
                        />
                        <span v-else class="ar-pick" />
                    </template>
                    <component :is="icons[i.TypeId] ?? PhCalendarBlank" :size="18" class="ar-row-icon" />
                    <button
                        class="ar-row-title"
                        :data-tip="hidden.has(i.Id) ? 'Open it — the timeline does not draw it' : 'Jump to it on the timeline'"
                        @click="emit('open', i)"
                    >{{ i.Title || 'Untitled' }}</button>
                    <span v-if="hidden.has(i.Id)" class="ar-pill" data-tip="Their character's Show on timeline is off">hidden</span>

                    <span class="ar-row-actions">
                        <button
                            v-if="hidden.has(i.Id)"
                            class="ar-btn ar-btn--small"
                            :disabled="revealing === i.Id"
                            data-tip="Turn their character's Show on timeline on, then jump to it"
                            @click="emit('reveal', i)"
                        ><PhEye :size="15" /> Show on timeline</button>
                        <button v-else class="ar-icon" aria-label="Jump to it" data-tip="Jump to it on the timeline" @click="emit('jump', i)"><PhCrosshair :size="18" /></button>
                        <button
                            v-if="i.TypeId < 8"
                            class="ar-icon"
                            aria-label="Edit"
                            data-tip="Edit"
                            @click="BackendAPI.OpenAddEditItemWindow(timelineId, i.Id)"
                        ><PhPencilSimple :size="18" /></button>
                        <button class="ar-icon ar-icon--danger" aria-label="Move to the trash" data-tip="Move to the trash" @click="emit('trash', i)"><PhTrash :size="18" /></button>
                    </span>
                </div>
                <div class="ar-row-date">{{ when(i) }}</div>
                <div v-if="i.Description" class="ar-row-desc">{{ i.Description }}</div>
            </li>
        </ul>

        <ArchiveBulkBar
            v-if="selection.length"
            :timeline-id="timelineId"
            :items="selection"
            :tags="tags"
            :binned="binned"
            :stories="stories"
            @trash="trashPicked"
            @clear="clear"
        />
    </div>
</template>

<style scoped>
/* A column the page's flex hands the height to, so the list scrolls inside it. */
.ai-root {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
}
</style>
