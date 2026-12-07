/**
 * BL-88: the Archive's session trash and the close that empties it. A delete in the Archive is two
 * steps: the row goes to the trash, where it can be restored while the window is open, and the deletes
 * happen when it closes, all confirmed in one dialog. Drafts with unsaved changes are asked about first.
 */
import { computed, onScopeDispose, ref } from 'vue'
import { BackendAPI, IS_BROWSER_HOST } from '@/bridge/api'
import { plural } from '@/utils/plural'
import type { TrashEntry } from '@/utils/archiveItems'

/** In the close dialog's order. A kind is its own name, too: the Trash tab's pill shows it. */
const KINDS: TrashEntry['kind'][] = ['item', 'story', 'book', 'chapter', 'picture', 'place', 'map', 'tag', 'note', 'character']

export function useArchiveTrash(o: {
    timelineId: number
    /** Whether a character belongs to every timeline. */
    shared: (characterId: string) => boolean
    /** Which open drafts have unsaved changes, by kind: "story", "note". */
    unsaved: () => string[]
    failed: (what: string, ex: unknown) => void
}) {
    const trash = ref<TrashEntry[]>([])
    const trashed = computed(() => new Set(trash.value.map(e => e.id)))

    const restore = (e: TrashEntry) => { trash.value = trash.value.filter(t => t.id !== e.id) }

    const closeAsk = ref(false)
    const emptying = ref(false)
    /** Set while the close asks about unsaved drafts; the trash is asked about after. */
    const discardAsk = ref<string[] | null>(null)
    /** Set on the way out, so the browser's leave guard lets a confirmed close through. */
    let closing = false

    function close() {
        closing = true
        BackendAPI.WindowClose()
    }

    function requestClose() {
        if (emptying.value) return
        const drafts = o.unsaved()
        if (drafts.length) discardAsk.value = drafts
        else closeOrAskTrash()
    }

    function closeOrAskTrash() {
        discardAsk.value = null
        if (trash.value.length) closeAsk.value = true
        else close()
    }

    /** "2 items, 1 story" — for the close dialog's title. */
    const trashSummary = computed(() => KINDS
        .map(k => [k, trash.value.filter(e => e.kind === k).length] as const)
        .filter(([, n]) => n)
        .map(([k, n]) => plural(n, k, k === 'story' ? 'stories' : undefined))
        .join(', '))
    const trashHasShared = computed(() => trash.value.some(e =>
        e.kind === 'character' ? o.shared(e.id) : !['item', 'place', 'map', 'note'].includes(e.kind)))

    const DELETE: Record<TrashEntry['kind'], (id: string) => Promise<unknown>> = {
        item: id => BackendAPI.DeleteItem(id),
        story: id => BackendAPI.DeleteStory(id),
        book: id => BackendAPI.DeleteBook(id),
        // Already gone if its book went first; the delete is a no-op then.
        chapter: id => BackendAPI.DeleteChapter(id),
        picture: id => BackendAPI.DeletePicture(id, o.timelineId),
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
            o.failed('The trash was not emptied — what is still in it was not deleted', ex)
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
        if ((trash.value.length || o.unsaved().length) && !closing) e.preventDefault()
    }
    if (IS_BROWSER_HOST) {
        window.addEventListener('beforeunload', onBeforeUnload)
        onScopeDispose(() => window.removeEventListener('beforeunload', onBeforeUnload))
    }

    return {
        trash, trashed, restore, closeAsk, emptying, discardAsk,
        requestClose, closeOrAskTrash, emptyTrashAndClose, trashSummary, trashHasShared,
    }
}
