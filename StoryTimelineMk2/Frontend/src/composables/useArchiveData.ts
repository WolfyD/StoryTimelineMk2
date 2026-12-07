/**
 * BL-88: what the Archive lists. The items come from the timeline store, so an edit shows at once;
 * stories, books, media, characters, places and tags are read here. Everything in the session trash is
 * left out of every list, and so is whatever a trashed character takes with them.
 */
import { computed, ref, type Ref } from 'vue'
import { BackendAPI } from '@/bridge/api'
import { useTimelineStore } from '@/stores/timelineStore'
import { buildGeneratedItem, planGeneratedItems } from '@/utils/characterItems'
import { archiveBooks, archiveStories, looseEnds, whereabouts } from '@/utils/archiveItems'
import type {
    Book, CharacterItem, CharacterRelationship, LocationItem, MapEvent, MapItem, MediaItem, RelationshipType, Story, TimelineItem,
} from '@/types/models'

const LOAD_FAILED = 'Could not load the Archive'

export function useArchiveData(o: {
    timelineId: number
    trashed: Ref<Set<string>>
    /** The banner: a reread that works takes down its own earlier failure, and only that. */
    error: Ref<string>
    failed: (what: string, ex: unknown) => void
}) {
    const store = useTimelineStore()
    const { timelineId, trashed } = o

    const stories = ref<Story[]>([])
    const books = ref<Book[]>([])
    const maps = ref<MapItem[]>([])
    const media = ref<MediaItem[]>([])
    const cast = ref<CharacterItem[]>([])
    const relations = ref<CharacterRelationship[]>([])
    const relationTypes = ref<RelationshipType[]>([])
    const events = ref<MapEvent[]>([])
    const tags = ref<{ Id: number; Name: string; UsageCount: number }[]>([])

    /**
     * ponytail: characters, relations and places are read here, and the windows that edit them do not
     * broadcast; an edit there shows after the next item save or a reopen. Add broadcasts if that bites.
     */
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
            if (o.error.value.startsWith(LOAD_FAILED)) o.error.value = ''
        } catch (ex) {
            o.failed(LOAD_FAILED, ex)
        }
    }

    /** A character in the trash is gone from every tab, and so are the ties they are an end of. */
    const liveCast = computed(() => cast.value.filter(c => !trashed.value.has(c.Id)))
    const liveRelations = computed(() => relations.value.filter(r => !trashed.value.has(r.Character1Id) && !trashed.value.has(r.Character2Id)))
    const castById = computed(() => new Map(liveCast.value.map(c => [c.Id, c])))
    /** The birth and death items a trashed character takes with them. */
    const binnedOwned = computed(() => new Set(cast.value
        .filter(c => trashed.value.has(c.Id))
        .flatMap(c => [c.BirthItemId, c.DeathItemId])
        .filter(Boolean)))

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
    const itemById = computed(() => new Map(pool.value.map(i => [i.Id, i])))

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
    /** Who was where, from the map's own reading: present only, not mentioned. An item in the trash was not there. */
    const seen = computed(() => whereabouts(events.value.filter(e => !trashed.value.has(e.ItemId))))
    const loose = computed(() =>
        looseEnds(pool.value, listedMedia.value, liveTags.value, listedStories.value, new Set(storyRefs.value.keys()), liveCast.value))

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
            o.failed(`Could not show ${local.Name} on the timeline`, ex)
        } finally {
            revealing.value = null
        }
    }

    return {
        cast, relationTypes, tags, loadArchive,
        hiddenIds, pool, itemById, storyRefs, castRefs, placeRefs, tagRefs, tagsHere,
        listedNotes, liveTags, binnedTags, liveStories, listedStories, listedBooks, listedMedia, listedMaps,
        placeById, liveCast, liveRelations, castById, seen, loose, revealing, showOnTimeline,
    }
}
