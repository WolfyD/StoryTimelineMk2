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
import { computed, onBeforeUnmount, onMounted, ref, type Component } from 'vue'
import {
    PhArrowCounterClockwise, PhBookmarkSimple, PhBookOpenText, PhBooks, PhBroom, PhCalendar, PhCalendarBlank, PhCrosshair,
    PhEye, PhFlag, PhHourglass, PhImage, PhListBullets, PhListNumbers, PhMagnifyingGlass, PhMapPin, PhMapTrifold, PhNote, PhNotepad,
    PhPencilSimple, PhPlus, PhTag, PhTrash, PhUser, PhUsersThree,
} from '@phosphor-icons/vue'
import { BackendAPI, IS_BROWSER_HOST } from '@/bridge/api'
import { failureReporter } from '@/utils/failureReporter'
import { plural } from '@/utils/plural'
import { useTimelineStore } from '@/stores/timelineStore'
import { useAppTheme } from '@/utils/useAppTheme'
import { dayOfYearAt } from '@/utils/timelineLayout'
import { buildGeneratedItem, planGeneratedItems } from '@/utils/characterItems'
import { useMultiPick } from '@/composables/useMultiPick'
import { archiveBooks, archiveRows, archiveStories, looseEnds, whereabouts, type ArchiveSort, type TrashEntry } from '@/utils/archiveItems'
import WindowTitleBar from '@/components/WindowTitleBar.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import HoverTip from '@/components/HoverTip.vue'
import ArchiveStoriesTab from '@/components/ArchiveStoriesTab.vue'
import ArchiveBooksTab from '@/components/ArchiveBooksTab.vue'
import ArchiveMediaTab from '@/components/ArchiveMediaTab.vue'
import ArchiveCharactersTab from '@/components/ArchiveCharactersTab.vue'
import ArchivePlacesTab from '@/components/ArchivePlacesTab.vue'
import ArchiveTagsTab from '@/components/ArchiveTagsTab.vue'
import ArchiveNotesTab from '@/components/ArchiveNotesTab.vue'
import ArchiveMiscTab from '@/components/ArchiveMiscTab.vue'
import ArchiveBulkBar from '@/components/ArchiveBulkBar.vue'
import ArchiveMultiSwitch from '@/components/ArchiveMultiSwitch.vue'
import type {
    Book, CharacterItem, CharacterRelationship, LocationItem, MapEvent, MapItem, MediaItem, RelationshipType, Story, TimelineItem,
} from '@/types/models'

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
const CHIPS = [
    { id: 0, label: 'All' }, { id: 1, label: 'Events' }, { id: 2, label: 'Periods' }, { id: 3, label: 'Ages' },
    { id: 4, label: 'Pictures' }, { id: 5, label: 'Notes' }, { id: 6, label: 'Bookmarks' }, { id: 7, label: 'Characters' },
]
const SORTS: { id: ArchiveSort; label: string }[] = [
    { id: 'date', label: 'Date' }, { id: 'length', label: 'Length' }, { id: 'name', label: 'Name' },
    { id: 'importance', label: 'Importance' }, { id: 'added', label: 'Date added' },
]

const KIND_ICONS: Record<Exclude<TrashEntry['kind'], 'item'>, Component> = {
    story: PhBookOpenText, book: PhBooks, chapter: PhListNumbers, picture: PhImage, place: PhMapPin, map: PhMapTrifold,
    tag: PhTag, note: PhNotepad, character: PhUser,
}
const kindIcon = (e: TrashEntry) => e.kind === 'item' ? ICONS[e.typeId ?? 1] ?? PhCalendarBlank : KIND_ICONS[e.kind]
const KIND_NAMES: Record<TrashEntry['kind'], [string, string]> = {
    item: ['item', 'items'], story: ['story', 'stories'], book: ['book', 'books'], chapter: ['chapter', 'chapters'],
    picture: ['picture', 'pictures'], place: ['place', 'places'], map: ['map', 'maps'], tag: ['tag', 'tags'], note: ['note', 'notes'],
    character: ['character', 'characters'],
}

const tab = ref<'items' | 'stories' | 'books' | 'characters' | 'places' | 'media' | 'tags' | 'notes' | 'misc' | 'trash'>('items')
const type = ref(0)
const sort = ref<ArchiveSort>('date')
const query = ref('')
const trash = ref<TrashEntry[]>([])
const trashed = computed(() => new Set(trash.value.map(e => e.id)))

/**
 * The birth and death items of characters with *Show on timeline* off. The backend leaves them out of
 * every item read, so they are rebuilt from the character: a title and a date are all a row needs.
 * From `cast`, which every item save rereads, so a switch flipped in the character window shows here.
 */
const hiddenEvents = computed(() => liveCast.value
    .filter(c => !c.ShowOnTimeline && c.TimelineId === timelineId)
    .flatMap(c => [
        ...(c.BirthItemId && c.BirthYear !== null ? [buildGeneratedItem('Birth', c, c.BirthItemId)] : []),
        ...(c.DeathItemId && c.DeathYear !== null ? [buildGeneratedItem('Death', c, c.DeathItemId)] : []),
    ]))
const hiddenIds = computed(() => new Set(hiddenEvents.value.map(i => i.Id)))

/**
 * Everything not in the trash. An edit in another timeline's window reaches this store too, hence the
 * id test. A switch turned on arrives as ItemSaved before `cast` rereads, so the rebuilt copy wins until then.
 */
const pool = computed(() => [
    ...store.items.filter(i => i.TimelineId === timelineId && !hiddenIds.value.has(i.Id)),
    ...hiddenEvents.value,
].filter(i => !trashed.value.has(i.Id) && !binnedOwned.value.has(i.Id)))
const counts = computed(() => {
    const n: Record<number, number> = { 0: pool.value.length }
    for (const i of pool.value) n[i.TypeId] = (n[i.TypeId] ?? 0) + 1
    return n
})
const rows = computed(() => archiveRows(pool.value, type.value, query.value, sort.value))
const itemById = computed(() => new Map(pool.value.map(i => [i.Id, i])))

// ── Bulk edit ─────────────────────────────────────────────────────────────────

/** A hidden birth or death is rebuilt here, not read, and the markers are the timeline's own. */
const pickable = (i: TimelineItem) => i.TypeId < 8 && !hiddenIds.value.has(i.Id)
const { multi, picked, selection, allShown, pick, toggleAll, clear: clearPicked } = useMultiPick(() => rows.value.filter(pickable), i => i.Id)

function trashPicked() {
    for (const i of selection.value) toTrash(i)
}

// ── Stories and books ─────────────────────────────────────────────────────────

const stories = ref<Story[]>([])
const books = ref<Book[]>([])
const maps = ref<MapItem[]>([])
const media = ref<MediaItem[]>([])
const cast = ref<CharacterItem[]>([])
const relations = ref<CharacterRelationship[]>([])
const relationTypes = ref<RelationshipType[]>([])
const events = ref<MapEvent[]>([])
const tags = ref<{ Id: number; Name: string; UsageCount: number }[]>([])
const storiesTab = ref<InstanceType<typeof ArchiveStoriesTab> | null>(null)
const booksTab = ref<InstanceType<typeof ArchiveBooksTab> | null>(null)
const mediaTab = ref<InstanceType<typeof ArchiveMediaTab> | null>(null)
const charactersTab = ref<InstanceType<typeof ArchiveCharactersTab> | null>(null)
const placesTab = ref<InstanceType<typeof ArchivePlacesTab> | null>(null)
const notesTab = ref<InstanceType<typeof ArchiveNotesTab> | null>(null)

/** Key → this timeline's items under it, earliest first. From the store, so an item edit shows at once. */
function refsBy(keys: (i: TimelineItem) => Iterable<string | null | undefined>) {
    const refs = new Map<string, TimelineItem[]>()
    for (const i of pool.value) {
        for (const k of new Set(keys(i))) {
            if (!k) continue
            if (!refs.has(k)) refs.set(k, [])
            refs.get(k)!.push(i)
        }
    }
    for (const list of refs.values()) list.sort((a, b) => a.AbsoluteStart - b.AbsoluteStart)
    return refs
}
const storyRefs = computed(() => refsBy(i => (store.itemStoryMap.get(i.Id) ?? []).map(r => r.StoryId)))
/** Mentions count here, unlike on the map: an appearance is any item naming them. */
const castRefs = computed(() => refsBy(i => (store.itemCharacterMap.get(i.Id) ?? []).map(l => l.CharacterId)))
const placeRefs = computed(() => refsBy(i => [i.LocationId]))
const tagRefs = computed(() => refsBy(i => (store.itemTagMap.get(i.Id) ?? []).map(t => String(t.TagId))))
/** Tag id → this timeline's items carrying it, trashed ones too: the rest of a tag's count is other timelines'. */
const tagsHere = computed(() => {
    const n = new Map<number, number>()
    for (const i of store.items) {
        if (i.TimelineId !== timelineId) continue
        for (const t of store.itemTagMap.get(i.Id) ?? []) n.set(t.TagId, (n.get(t.TagId) ?? 0) + 1)
    }
    return n
})
const listedNotes = computed(() => store.notes.filter(n => !trashed.value.has(n.Id)))
const liveTags = computed(() => tags.value.filter(t => !trashed.value.has(`tag:${t.Id}`)))
const binnedTags = computed(() => tags.value.filter(t => trashed.value.has(`tag:${t.Id}`)).map(t => t.Name))
const liveStories = computed(() => stories.value.filter(s => !trashed.value.has(s.Id)))

const listedStories = computed(() => archiveStories(liveStories.value, new Set(storyRefs.value.keys())))
const listedBooks = computed(() => archiveBooks(books.value.filter(b => !trashed.value.has(b.Id)), listedStories.value))
const listedMedia = computed(() => media.value.filter(p => !trashed.value.has(p.Id)))
const listedMaps = computed(() => maps.value
    .filter(m => !trashed.value.has(m.Id))
    .map(m => ({ ...m, Locations: m.Locations.filter(l => !trashed.value.has(l.Id)) })))
const placeById = computed(() => new Map<string, LocationItem>(listedMaps.value.flatMap(m => m.Locations.map(l => [l.Id, l]))))
/** A character in the trash is gone from every tab, and so are the ties they are an end of. */
const liveCast = computed(() => cast.value.filter(c => !trashed.value.has(c.Id)))
const liveRelations = computed(() => relations.value.filter(r => !trashed.value.has(r.Character1Id) && !trashed.value.has(r.Character2Id)))
/** The birth and death items a trashed character takes with them. */
const binnedOwned = computed(() => new Set(cast.value
    .filter(c => trashed.value.has(c.Id))
    .flatMap(c => [c.BirthItemId, c.DeathItemId])
    .filter(Boolean)))
const castById = computed(() => new Map(liveCast.value.map(c => [c.Id, c])))
/** Who was where, from the map's own reading: present only, not mentioned. An item in the trash was not there. */
const seen = computed(() => whereabouts(events.value.filter(e => !trashed.value.has(e.ItemId))))
const loose = computed(() =>
    looseEnds(pool.value, listedMedia.value, liveTags.value, listedStories.value, new Set(storyRefs.value.keys()), liveCast.value))

/**
 * ponytail: characters, relations and places are read here, and the windows that edit them do not
 * broadcast; an edit there shows after the next item save or a reopen. Add broadcasts if that bites.
 */
const LOAD_FAILED = 'Could not load the Archive'

async function loadArchive() {
    try {
        const [s, b, m, r, e, maps_, t] = await Promise.all([
            BackendAPI.GetArchiveStories(timelineId), BackendAPI.GetArchiveBooks(timelineId), BackendAPI.GetArchiveMedia(timelineId),
            BackendAPI.GetTimelineRelations(timelineId), BackendAPI.GetMapEvents(timelineId), BackendAPI.GetMaps(timelineId),
            BackendAPI.GetTagList(),
        ])
        tags.value = t
        stories.value = s
        books.value = b
        media.value = m
        cast.value = r.Characters
        relations.value = r.Relations
        relationTypes.value = r.Types
        events.value = e
        maps.value = maps_
        // A reread that works takes down its own earlier failure, and only that.
        if (error.value.startsWith(LOAD_FAILED)) error.value = ''
    } catch (ex) {
        failed(LOAD_FAILED, ex)
    }
}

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
    // Restored, it comes back unticked.
    picked.value.delete(i.Id)
}

function restore(e: TrashEntry) {
    trash.value = trash.value.filter(t => t.id !== e.id)
    if (!trash.value.length) tab.value = 'items'
}

/** The row whose character is being switched on, so its button cannot be pressed twice. */
const revealing = ref<string | null>(null)

/** Turns the owning character's *Show on timeline* on — the same save the character window makes — then jumps. */
async function showOnTimeline(i: TimelineItem) {
    const local = cast.value.find(c => c.BirthItemId === i.Id || c.DeathItemId === i.Id)
    if (!local) return
    revealing.value = i.Id
    try {
        // A fresh copy: the one loaded with this window may be older than an edit made since.
        const c = (await BackendAPI.GetTimelineCharacters(timelineId))?.find(x => x.Id === local.Id)
        if (!c) throw new Error(`${local.Name} is no longer in this timeline.`)
        c.ShowOnTimeline = true
        const dropped = planGeneratedItems(c)
        const result = await BackendAPI.SaveCharacterFull(
            c, dropped,
            c.BirthItemId ? buildGeneratedItem('Birth', c, c.BirthItemId) : null,
            c.DeathItemId ? buildGeneratedItem('Death', c, c.DeathItemId) : null,
        )
        if (result?.status !== 'ok') throw new Error('The character was not saved.')
        // The items arrive by the ItemSaved broadcast; this takes the row out of the hidden ones.
        Object.assign(local, result.character)
        await BackendAPI.FocusTimelineItem(i.Id, i.AbsoluteStart)
    } catch (ex) {
        failed(`Could not show ${local.Name} on the timeline`, ex)
    } finally {
        revealing.value = null
    }
}

// ── Closing ───────────────────────────────────────────────────────────────────

const closeAsk = ref(false)
const emptying = ref(false)
/** Set on the way out, so the browser's leave guard lets a confirmed close through. */
let closing = false

function close() {
    closing = true
    BackendAPI.WindowClose()
}

/** Which tabs have an open story, book, picture or note with unsaved changes. */
const unsaved = () => [
    storiesTab.value?.isDirty() && 'story', booksTab.value?.isDirty() && 'book', mediaTab.value?.isDirty() && 'picture',
    notesTab.value?.isDirty() && 'note',
].filter(Boolean) as string[]
/** Set while the close asks about unsaved drafts; the trash is asked about after. */
const discardAsk = ref<string[] | null>(null)

function requestClose() {
    if (emptying.value) return
    const open = unsaved()
    if (open.length) discardAsk.value = open
    else closeOrAskTrash()
}

function closeOrAskTrash() {
    discardAsk.value = null
    if (trash.value.length) closeAsk.value = true
    else close()
}

/** "2 items, 1 story" — for the close dialog's title. */
const trashSummary = computed(() => (Object.keys(KIND_NAMES) as TrashEntry['kind'][])
    .map(k => [k, trash.value.filter(e => e.kind === k).length] as const)
    .filter(([, n]) => n)
    .map(([k, n]) => plural(n, ...KIND_NAMES[k]))
    .join(', '))
const trashHasShared = computed(() => trash.value.some(e =>
    e.kind === 'character' ? cast.value.find(c => c.Id === e.id)?.Shared : !['item', 'place', 'map', 'note'].includes(e.kind)))

const DELETE: Record<TrashEntry['kind'], (id: string) => Promise<unknown>> = {
    item: id => BackendAPI.DeleteItem(id),
    story: id => BackendAPI.DeleteStory(id),
    book: id => BackendAPI.DeleteBook(id),
    // Already gone if its book went first; the delete is a no-op then.
    chapter: id => BackendAPI.DeleteChapter(id),
    picture: id => BackendAPI.DeletePicture(id, timelineId),
    // Its items keep their dates and lose the place; a map it opened into stays, with no pin into it.
    place: id => BackendAPI.DeleteLocation(id),
    // Its own pins go with it, their items losing the place like above; the maps behind them stay, as tops.
    map: id => BackendAPI.DeleteMap(id),
    // Off every item in every timeline; the items stay.
    tag: id => BackendAPI.DeleteTag(Number(id.slice('tag:'.length))),
    note: id => BackendAPI.DeleteNote(id),
    // With their portrait, their birth and death items and every relation they are an end of.
    character: id => BackendAPI.DeleteCharacter(id),
}

async function emptyTrashAndClose() {
    closeAsk.value = false
    emptying.value = true
    try {
        // One at a time, each off the list as it goes: a failure leaves exactly what is still to delete.
        // Only what the dialog listed, and taken off by identity: the tabs can still trash during the wait.
        // A copy, not the list itself: a push during the first delete would land in it.
        for (const e of trash.value.slice()) {
            await DELETE[e.kind](e.id)
            trash.value = trash.value.filter(t => t !== e)
        }
    } catch (ex) {
        failed('The trash was not emptied — what is still in it was not deleted', ex)
        return
    } finally {
        emptying.value = false
    }
    // Something trashed during the wait was never asked about.
    if (trash.value.length) closeAsk.value = true
    else close()
}

/** Browser only: a tab closed from its own X would drop the trash and the drafts without the dialogs. */
function onBeforeUnload(e: BeforeUnloadEvent) {
    if ((trash.value.length || unsaved().length) && !closing) e.preventDefault()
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
    if (IS_BROWSER_HOST) window.addEventListener('beforeunload', onBeforeUnload)
    // It reports its own failure through loadNotice rather than throwing.
    await Promise.all([store.loadTimelineData(timelineId), loadArchive()])
    // Added to, not over, a failure loadArchive already put up.
    if (store.loadNotice) error.value = [error.value, `${store.loadNotice.title}. ${store.loadNotice.message}`].filter(Boolean).join(' ')
    loading.value = false
})

onBeforeUnmount(() => {
    stopListening()
    clearTimeout(reload)
    window.removeEventListener('beforeunload', onBeforeUnload)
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

        <template v-if="tab === 'items'">
            <div class="ar-tools">
                <div class="ar-chips">
                    <button
                        v-for="chip in CHIPS"
                        :key="chip.id"
                        class="ar-chip"
                        :class="{ 'ar-chip--on': type === chip.id }"
                        @click="type = chip.id"
                    >
                        <component :is="ICONS[chip.id]" v-if="chip.id" :size="15" />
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
                    :class="{ 'ar-row--hidden': hiddenIds.has(i.Id), 'ar-row--coloured': i.Color, 'ar-row--picked': picked.has(i.Id) }"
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
                        <component :is="ICONS[i.TypeId] ?? PhCalendarBlank" :size="18" class="ar-row-icon" />
                        <button
                            class="ar-row-title"
                            :data-tip="hiddenIds.has(i.Id) ? 'Open it — the timeline does not draw it' : 'Jump to it on the timeline'"
                            @click="open(i)"
                        >{{ i.Title || 'Untitled' }}</button>
                        <span v-if="hiddenIds.has(i.Id)" class="ar-pill" data-tip="Their character's Show on timeline is off">hidden</span>

                        <span class="ar-row-actions">
                            <button
                                v-if="hiddenIds.has(i.Id)"
                                class="ar-btn ar-btn--small"
                                :disabled="revealing === i.Id"
                                data-tip="Turn their character's Show on timeline on, then jump to it"
                                @click="showOnTimeline(i)"
                            ><PhEye :size="15" /> Show on timeline</button>
                            <button v-else class="ar-icon" aria-label="Jump to it" data-tip="Jump to it on the timeline" @click="jump(i)"><PhCrosshair :size="18" /></button>
                            <button
                                v-if="i.TypeId < 8"
                                class="ar-icon"
                                aria-label="Edit"
                                data-tip="Edit"
                                @click="BackendAPI.OpenAddEditItemWindow(timelineId, i.Id)"
                            ><PhPencilSimple :size="18" /></button>
                            <button class="ar-icon ar-icon--danger" aria-label="Move to the trash" data-tip="Move to the trash" @click="toTrash(i)"><PhTrash :size="18" /></button>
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
                :tags="liveTags"
                :binned="binnedTags"
                :stories="liveStories"
                @trash="trashPicked"
                @clear="clearPicked"
            />
        </template>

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
                    <span class="ar-pill">{{ KIND_NAMES[e.kind][0] }}</span>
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
