<script setup lang="ts">
/**
 * BL-88: the Archive — what a timeline holds, as lists, in a window that stays open beside it.
 * Phase 1 is the Items tab, phase 2 Stories and Books, phase 3 Media, phase 4 Characters and Places,
 * phase 5 Tags and Notes, phase 7 the MISC tab and the Items tab's bulk edit.
 *
 * A delete here is two steps. The row goes to the session trash, where it can be restored for as long
 * as the window is open, and the deletes happen when it closes, all confirmed in one dialog. The host
 * asks before closing (CloseRequested). The timeline closing under it drops the trash unasked: nothing
 * in it has been deleted yet, so nothing is lost.
 */
import { onBeforeUnmount, onMounted, ref, type Component } from 'vue'
import {
    PhArrowCounterClockwise, PhBookmarkSimple, PhBookOpenText, PhBooks, PhBroom, PhCalendar, PhCalendarBlank,
    PhFlag, PhHourglass, PhImage, PhListBullets, PhListNumbers, PhMapPin, PhMapTrifold, PhNote, PhNotepad,
    PhPlus, PhTag, PhTrash, PhUser, PhUsersThree,
} from '@phosphor-icons/vue'
import { BackendAPI } from '@/bridge/api'
import { failureReporter } from '@/utils/failureReporter'
import { useTimelineStore } from '@/stores/timelineStore'
import { useAppTheme } from '@/utils/useAppTheme'
import { dayOfYearAt } from '@/utils/timelineLayout'
import type { TrashEntry } from '@/utils/archiveItems'
import { useArchiveData } from '@/composables/useArchiveData'
import { useArchiveTrash } from '@/composables/useArchiveTrash'
import WindowTitleBar from '@/components/WindowTitleBar.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import HoverTip from '@/components/HoverTip.vue'
import ArchiveItemsTab from '@/components/ArchiveItemsTab.vue'
import ArchiveStoriesTab from '@/components/ArchiveStoriesTab.vue'
import ArchiveBooksTab from '@/components/ArchiveBooksTab.vue'
import ArchiveMediaTab from '@/components/ArchiveMediaTab.vue'
import ArchiveCharactersTab from '@/components/ArchiveCharactersTab.vue'
import ArchivePlacesTab from '@/components/ArchivePlacesTab.vue'
import ArchiveTagsTab from '@/components/ArchiveTagsTab.vue'
import ArchiveNotesTab from '@/components/ArchiveNotesTab.vue'
import ArchiveMiscTab from '@/components/ArchiveMiscTab.vue'
import type { TimelineItem } from '@/types/models'

useAppTheme()
const store = useTimelineStore()
const timelineId = parseInt(new URLSearchParams(location.search).get('timelineId') ?? '0', 10)

const loading = ref(true)
const error = ref('')

/** Shown in the banner, so logged without the alert. */
const failed = failureReporter(error, 'ArchiveApp')

/** By TypeId. The start and end markers have no chip of their own: they show under All. */
const ICONS: Record<number, Component> = {
    1: PhCalendarBlank, 2: PhCalendar, 3: PhHourglass, 4: PhImage, 5: PhNote, 6: PhBookmarkSimple, 7: PhUser, 8: PhFlag, 9: PhFlag,
}
const KIND_ICONS: Record<Exclude<TrashEntry['kind'], 'item'>, Component> = {
    story: PhBookOpenText, book: PhBooks, chapter: PhListNumbers, picture: PhImage, place: PhMapPin, map: PhMapTrifold,
    tag: PhTag, note: PhNotepad, character: PhUser,
}
const kindIcon = (e: TrashEntry) => e.kind === 'item' ? ICONS[e.typeId ?? 1] ?? PhCalendarBlank : KIND_ICONS[e.kind]
const tab = ref<'items' | 'stories' | 'books' | 'characters' | 'places' | 'media' | 'tags' | 'notes' | 'misc' | 'trash'>('items')
const storiesTab = ref<InstanceType<typeof ArchiveStoriesTab> | null>(null)
const booksTab = ref<InstanceType<typeof ArchiveBooksTab> | null>(null)
const mediaTab = ref<InstanceType<typeof ArchiveMediaTab> | null>(null)
const charactersTab = ref<InstanceType<typeof ArchiveCharactersTab> | null>(null)
const placesTab = ref<InstanceType<typeof ArchivePlacesTab> | null>(null)
const notesTab = ref<InstanceType<typeof ArchiveNotesTab> | null>(null)

/** Which tabs have an open story, book, picture or note with unsaved changes. */
const unsaved = () => [
    storiesTab.value?.isDirty() && 'story', booksTab.value?.isDirty() && 'book', mediaTab.value?.isDirty() && 'picture',
    notesTab.value?.isDirty() && 'note',
].filter(Boolean) as string[]

// The lists leave out what is in the trash, and the trash asks the lists whose characters are shared:
// `shared` reads `data` only once something is trashed, long after both exist.
const {
    trash, trashed, restore: unTrash, closeAsk, emptying, discardAsk,
    requestClose, closeOrAskTrash, emptyTrashAndClose, trashSummary, trashHasShared,
} = useArchiveTrash({ timelineId, shared: id => !!data.cast.value.find(c => c.Id === id)?.Shared, unsaved, failed })
const data = useArchiveData({ timelineId, trashed, error, failed })
const {
    relationTypes, tags, loadArchive, hiddenIds, pool, itemById, storyRefs, castRefs, placeRefs, tagRefs, tagsHere,
    listedNotes, liveTags, binnedTags, liveStories, listedStories, listedBooks, listedMedia, listedMaps,
    placeById, liveCast, liveRelations, castById, seen, loose, revealing, showOnTimeline,
} = data

/** The Books tab stays out of the way until there is a book; this is its way in. */
function firstBook() {
    tab.value = 'books'
    booksTab.value?.newBook()
}

/** A story chip under a chapter in the Books tab. */
function openStory(id: string) {
    tab.value = 'stories'
    storiesTab.value?.open(id)
}

/** A person under a place, or a place under a person: each tab points into the other. */
function showCharacter(id: string) {
    tab.value = 'characters'
    charactersTab.value?.open(id)
}

function showPlace(id: string) {
    tab.value = 'places'
    placesTab.value?.open(id)
}

// ── Dates ─────────────────────────────────────────────────────────────────────

/** A year boundary reads as the year alone; anything inside one names its day. Same as the map's. */
function dateOf(at: number): string {
    const { year, day } = dayOfYearAt(at, store.calendarConfig)
    return day === 0 && Math.abs(at - year) < 1e-9 ? `${year}` : `${store.activeFormatRegistry.DAYS!(year, day)} ${year}`
}

const when = (i: Pick<TimelineItem, 'AbsoluteStart' | 'AbsoluteEnd'>) =>
    i.AbsoluteEnd > i.AbsoluteStart ? `${dateOf(i.AbsoluteStart)} – ${dateOf(i.AbsoluteEnd)}` : dateOf(i.AbsoluteStart)

// ── Row actions ───────────────────────────────────────────────────────────────

function jump(i: TimelineItem) {
    BackendAPI.FocusTimelineItem(i.Id, i.AbsoluteStart).catch(ex => failed('Could not reach the timeline window', ex))
}

/** A title click: jump to it — or, for a hidden one the timeline does not draw, open it. */
function open(i: TimelineItem) {
    if (hiddenIds.value.has(i.Id)) BackendAPI.OpenAddEditItemWindow(timelineId, i.Id)
    else jump(i)
}

function toTrash(i: TimelineItem) {
    trash.value.push({ kind: 'item', id: i.Id, title: i.Title || 'Untitled', sub: when(i), typeId: i.TypeId })
}

function restore(e: TrashEntry) {
    unTrash(e)
    if (!trash.value.length) tab.value = 'items'
}

/** Pending reread; a bulk edit sends one ItemSaved per item, and they become one read. */
let reload = 0

const stopListening = BackendAPI.onHostMessage(m => {
    if (m?.action === 'CloseRequested') requestClose()
    // A chapter's items, a story's other-timeline count and who was where come from the backend, and an
    // item save can change any of them.
    else if (['StoriesChanged', 'ItemSaved', 'ItemDeleted', 'TagsChanged'].includes(m?.action)) {
        clearTimeout(reload)
        reload = window.setTimeout(loadArchive, 150)
    }
})

onMounted(async () => {
    // It reports its own failure through loadNotice rather than throwing.
    await Promise.all([store.loadTimelineData(timelineId), loadArchive()])
    // Added to, not over, a failure loadArchive already put up.
    if (store.loadNotice) error.value = [error.value, `${store.loadNotice.title}. ${store.loadNotice.message}`].filter(Boolean).join(' ')
    loading.value = false
})

onBeforeUnmount(() => {
    stopListening()
    clearTimeout(reload)
})
</script>

<template>
    <div class="ar-root">
        <WindowTitleBar title="Archive" :subtitle="store.title" :show-maximize="true" :close-handler="requestClose" />

        <nav class="ar-tabs">
            <button class="ar-tab" :class="{ 'ar-tab--active': tab === 'items' }" @click="tab = 'items'"><PhListBullets :size="17" /> Timeline items</button>
            <button class="ar-tab" :class="{ 'ar-tab--active': tab === 'stories' }" @click="tab = 'stories'"><PhBookOpenText :size="17" /> Stories</button>
            <button
                v-if="listedBooks.length || tab === 'books'"
                class="ar-tab"
                :class="{ 'ar-tab--active': tab === 'books' }"
                @click="tab = 'books'"
            ><PhBooks :size="17" /> Books</button>
            <button v-else class="ar-tab ar-tab--add" data-tip="Add the first book" @click="firstBook"><PhPlus :size="15" /> Book</button>
            <button class="ar-tab" :class="{ 'ar-tab--active': tab === 'characters' }" @click="tab = 'characters'"><PhUsersThree :size="17" /> Characters</button>
            <button class="ar-tab" :class="{ 'ar-tab--active': tab === 'places' }" @click="tab = 'places'"><PhMapPin :size="17" /> Places</button>
            <button class="ar-tab" :class="{ 'ar-tab--active': tab === 'media' }" @click="tab = 'media'"><PhImage :size="17" /> Media</button>
            <button class="ar-tab" :class="{ 'ar-tab--active': tab === 'tags' }" @click="tab = 'tags'"><PhTag :size="17" /> Tags</button>
            <button class="ar-tab" :class="{ 'ar-tab--active': tab === 'notes' }" @click="tab = 'notes'"><PhNotepad :size="17" /> Notes</button>
            <!-- The housekeeping tabs, apart on the right: they are about the timeline, not in it. -->
            <span class="ar-tabs-gap" />
            <button
                v-if="trash.length"
                class="ar-tab"
                :class="{ 'ar-tab--active': tab === 'trash' }"
                data-tip="Deleted when the Archive closes — restore anything until then"
                @click="tab = 'trash'"
            ><PhTrash :size="17" /> Trash {{ trash.length }}</button>
            <span class="ar-tabs-sep" />
            <button
                class="ar-tab"
                :class="{ 'ar-tab--active': tab === 'misc' }"
                data-tip="Loose ends, hidden ranges and the work history"
                @click="tab = 'misc'"
            ><PhBroom :size="17" /> Misc</button>
        </nav>

        <p v-if="error" class="ar-error">{{ error }}</p>

        <ArchiveItemsTab
            v-show="tab === 'items'"
            :timeline-id="timelineId"
            :items="pool"
            :hidden="hiddenIds"
            :loading="loading"
            :icons="ICONS"
            :when="when"
            :tags="liveTags"
            :binned="binnedTags"
            :stories="liveStories"
            :revealing="revealing"
            @jump="jump"
            @open="open"
            @reveal="showOnTimeline"
            @trash="toTrash"
        />

        <!-- v-show, not v-if: a half-written story survives a look at another tab. -->
        <ArchiveStoriesTab
            v-show="tab === 'stories'"
            ref="storiesTab"
            :timeline-id="timelineId"
            :stories="listedStories"
            :books="listedBooks"
            :trashed="trashed"
            :maps="listedMaps"
            :refs="storyRefs"
            :when="when"
            @jump="jump"
            @trash-item="toTrash"
            @trash="trash.push($event)"
            @error="failed"
        />
        <ArchiveBooksTab
            v-show="tab === 'books'"
            ref="booksTab"
            :timeline-id="timelineId"
            :books="listedBooks"
            :stories="listedStories"
            :items="itemById"
            :trashed="trashed"
            :when="when"
            @jump="jump"
            @trash-item="toTrash"
            @trash="trash.push($event)"
            @error="failed"
            @open-story="openStory"
        />
        <ArchiveCharactersTab
            v-show="tab === 'characters'"
            ref="charactersTab"
            :timeline-id="timelineId"
            :cast="liveCast"
            :refs="castRefs"
            :relations="liveRelations"
            :types="relationTypes"
            :whereabouts="seen.byCharacter"
            :places="placeById"
            :date-of="dateOf"
            :icons="ICONS"
            @open="open"
            @place="showPlace"
            @trash="trash.push($event)"
            @saved="loadArchive"
            @error="failed"
        />
        <ArchivePlacesTab
            v-show="tab === 'places'"
            ref="placesTab"
            :timeline-id="timelineId"
            :maps="listedMaps"
            :refs="placeRefs"
            :whereabouts="seen.byPlace"
            :cast="castById"
            :icons="ICONS"
            @open="open"
            @character="showCharacter"
            @trash="trash.push($event)"
            @saved="loadArchive"
            @error="failed"
        />
        <ArchiveMediaTab
            v-show="tab === 'media'"
            ref="mediaTab"
            :timeline-id="timelineId"
            :media="listedMedia"
            :items="itemById"
            :icons="ICONS"
            :when="when"
            @open="open"
            @trash="trash.push($event)"
            @saved="loadArchive"
            @error="failed"
        />
        <ArchiveTagsTab
            v-show="tab === 'tags'"
            :timeline-id="timelineId"
            :tags="tags"
            :refs="tagRefs"
            :local="tagsHere"
            :trashed="trashed"
            :when="when"
            @jump="jump"
            @trash-item="toTrash"
            @trash="trash.push($event)"
            @error="failed"
        />
        <ArchiveNotesTab
            v-show="tab === 'notes'"
            ref="notesTab"
            :notes="listedNotes"
            :date-of="dateOf"
            @trash="trash.push($event)"
            @error="failed"
        />
        <ArchiveMiscTab
            v-if="tab === 'misc'"
            :timeline-id="timelineId"
            :loose="loose"
            :when="when"
            @jump="open"
            @trash-item="toTrash"
            @trash="trash.push($event)"
            @story="openStory"
            @character="showCharacter"
            @error="failed"
        />

        <ul v-if="tab === 'trash'" class="ar-rows">
            <li v-for="e in trash" :key="e.id" class="ar-row">
                <div class="ar-row-head">
                    <component :is="kindIcon(e)" :size="18" class="ar-row-icon" />
                    <span class="ar-row-name">{{ e.title }}</span>
                    <span class="ar-pill">{{ e.kind }}</span>
                    <span class="ar-row-actions">
                        <button class="ar-btn ar-btn--small" :disabled="emptying" @click="restore(e)"><PhArrowCounterClockwise :size="15" /> Restore</button>
                    </span>
                </div>
                <div v-if="e.sub" class="ar-row-date">{{ e.sub }}</div>
            </li>
        </ul>

        <ConfirmModal
            v-if="discardAsk"
            title="Discard changes?"
            :message="`The ${discardAsk.join(' and the ')} you have open ${discardAsk.length > 1 ? 'have' : 'has'} unsaved changes.`"
            confirm-label="Discard" cancel-label="Keep editing" danger
            @confirm="closeOrAskTrash" @cancel="discardAsk = null"
        />
        <ConfirmModal
            v-if="closeAsk"
            :title="`Delete ${trashSummary}?`"
            :message="trashHasShared
                ? 'They went to the trash while the Archive was open. Closing deletes them for good. Stories, books, pictures, tags and shared characters belong to every timeline — deleting one takes it out of all of them.'
                : 'They went to the trash while the Archive was open. Closing deletes them for good.'"
            confirm-label="Delete and close" cancel-label="Keep open" danger
            @confirm="emptyTrashAndClose" @cancel="closeAsk = false"
        >
            <ul class="ar-trash-list">
                <li v-for="e in trash" :key="e.id">
                    <component :is="kindIcon(e)" :size="15" />
                    {{ e.title }} <span>{{ e.sub }}</span>
                </li>
            </ul>
        </ConfirmModal>

        <HoverTip />
    </div>
</template>
<!-- Unscoped: the Archive's children share it. Only archive.html loads it. -->
<style lang="scss">
@use '@/styles/archive';
</style>
