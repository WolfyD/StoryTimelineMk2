import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { effectScope, type EffectScope } from 'vue'
import { flushPromises } from '@vue/test-utils'

/**
 * The Archive's session trash and its close on their own. The page test (ArchiveApp.test.ts) drives the
 * same through the dialogs; here each kind's delete, the summary and the browser's leave guard.
 */

const h = vi.hoisted(() => ({ browser: false }))
vi.mock('@/bridge/api', () => ({
    BackendAPI: {
        WindowClose: vi.fn(), DeleteItem: vi.fn(), DeleteStory: vi.fn(), DeleteBook: vi.fn(), DeleteChapter: vi.fn(),
        DeletePicture: vi.fn(), DeleteLocation: vi.fn(), DeleteMap: vi.fn(), DeleteTag: vi.fn(), DeleteNote: vi.fn(),
        DeleteCharacter: vi.fn(),
    },
    get IS_BROWSER_HOST() { return h.browser },
}))

import { BackendAPI } from '@/bridge/api'
import { useArchiveTrash } from '@/composables/useArchiveTrash'
import type { TrashEntry } from '@/utils/archiveItems'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
const scopes: EffectScope[] = []

function setup(o: { unsaved?: string[]; shared?: string[] } = {}) {
    const failed = vi.fn()
    const scope = effectScope()
    scopes.push(scope)
    const t = scope.run(() => useArchiveTrash({
        timelineId: 4,
        shared: id => (o.shared ?? []).includes(id),
        unsaved: () => o.unsaved ?? [],
        failed,
    }))!
    return { ...t, failed, scope }
}

const entry = (kind: TrashEntry['kind'], id: string): TrashEntry => ({ kind, id, title: id, sub: '' })

beforeEach(() => {
    h.browser = false
    for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue({ status: 'ok' })
})
afterEach(() => {
    for (const s of scopes.splice(0)) s.stop()
})

describe('useArchiveTrash', () => {
    it('knows what is in it by id, and a restore takes out just that one', () => {
        const t = setup()
        t.trash.value.push(entry('item', 'a'), entry('story', 'b'))
        expect([...t.trashed.value]).toEqual(['a', 'b'])
        t.restore(entry('item', 'a'))
        expect(t.trash.value.map(e => e.id)).toEqual(['b'])
    })

    it('sums itself up by kind, in a fixed order, each counted', () => {
        const t = setup()
        t.trash.value.push(entry('story', 's1'), entry('item', 'i1'), entry('story', 's2'), entry('character', 'c'), entry('item', 'i2'))
        expect(t.trashSummary.value).toBe('2 items, 2 stories, 1 character')
        t.trash.value = [entry('story', 's1')]
        expect(t.trashSummary.value).toBe('1 story')
    })

    it('warns about kinds every timeline shares, and about a character only when they are shared', () => {
        const t = setup({ shared: ['everyone'] })
        for (const k of ['item', 'place', 'map', 'note'] as const) t.trash.value.push(entry(k, k))
        t.trash.value.push(entry('character', 'mine'))
        expect(t.trashHasShared.value).toBe(false)
        t.trash.value.push(entry('character', 'everyone'))
        expect(t.trashHasShared.value).toBe(true)
        for (const k of ['story', 'book', 'chapter', 'picture', 'tag'] as const) {
            t.trash.value = [entry(k, k)]
            expect(t.trashHasShared.value, k).toBe(true)
        }
    })

    it('a close with nothing to ask about just closes', () => {
        const t = setup()
        t.requestClose()
        expect(api.WindowClose).toHaveBeenCalledOnce()
        expect(t.closeAsk.value).toBe(false)
    })

    it('a close asks about unsaved drafts first, then the trash', () => {
        const t = setup({ unsaved: ['story', 'note'] })
        t.trash.value.push(entry('item', 'a'))
        t.requestClose()
        expect(t.discardAsk.value).toEqual(['story', 'note'])
        expect(t.closeAsk.value).toBe(false)
        t.closeOrAskTrash()
        expect(t.discardAsk.value).toBeNull()
        expect(t.closeAsk.value).toBe(true)
        expect(api.WindowClose).not.toHaveBeenCalled()
    })

    it('a close while the trash is being emptied is ignored', async () => {
        const t = setup()
        t.trash.value.push(entry('item', 'a'))
        let finish!: () => void
        api.DeleteItem!.mockReturnValueOnce(new Promise<void>(r => { finish = r }))
        const emptying = t.emptyTrashAndClose()
        t.requestClose()
        expect(t.closeAsk.value).toBe(false)
        finish()
        await emptying
        expect(api.WindowClose).toHaveBeenCalledOnce()
    })

    it('emptying deletes each kind its own way, then closes', async () => {
        const t = setup()
        t.trash.value.push(
            entry('item', 'i'), entry('story', 's'), entry('book', 'b'), entry('chapter', 'ch'), entry('picture', 'p'),
            entry('place', 'pl'), entry('map', 'm'), entry('tag', 'tag:12'), entry('note', 'n'), entry('character', 'c'),
        )
        await t.emptyTrashAndClose()
        expect(api.DeleteItem).toHaveBeenCalledWith('i')
        expect(api.DeleteStory).toHaveBeenCalledWith('s')
        expect(api.DeleteBook).toHaveBeenCalledWith('b')
        expect(api.DeleteChapter).toHaveBeenCalledWith('ch')
        expect(api.DeletePicture).toHaveBeenCalledWith('p', 4)
        expect(api.DeleteLocation).toHaveBeenCalledWith('pl')
        expect(api.DeleteMap).toHaveBeenCalledWith('m')
        expect(api.DeleteTag).toHaveBeenCalledWith(12)
        expect(api.DeleteNote).toHaveBeenCalledWith('n')
        expect(api.DeleteCharacter).toHaveBeenCalledWith('c')
        expect(t.trash.value).toEqual([])
        expect(t.emptying.value).toBe(false)
        expect(api.WindowClose).toHaveBeenCalledOnce()
    })

    it('a delete that fails stops there, says so, and leaves exactly what is still to delete', async () => {
        const t = setup()
        t.trash.value.push(entry('item', 'a'), entry('item', 'b'), entry('item', 'c'))
        const boom = new Error('disk full')
        api.DeleteItem!.mockResolvedValueOnce({ status: 'ok' }).mockRejectedValueOnce(boom)
        await t.emptyTrashAndClose()
        expect(t.failed).toHaveBeenCalledWith('The trash was not emptied — what is still in it was not deleted', boom)
        expect(t.trash.value.map(e => e.id)).toEqual(['b', 'c'])
        expect(t.emptying.value).toBe(false)
        expect(api.WindowClose).not.toHaveBeenCalled()
    })

    it('something trashed while it empties is asked about, not deleted unasked', async () => {
        const t = setup()
        t.trash.value.push(entry('item', 'a'))
        api.DeleteItem!.mockImplementationOnce(async () => { t.trash.value.push(entry('item', 'late')) })
        await t.emptyTrashAndClose()
        expect(api.DeleteItem).toHaveBeenCalledOnce()
        expect(t.trash.value.map(e => e.id)).toEqual(['late'])
        expect(t.closeAsk.value).toBe(true)
        expect(api.WindowClose).not.toHaveBeenCalled()
    })

    it('in the browser, leaving with a full trash is held back until the close is confirmed', async () => {
        h.browser = true
        const t = setup()
        const leave = () => {
            const e = new Event('beforeunload', { cancelable: true })
            window.dispatchEvent(e)
            return e.defaultPrevented
        }
        expect(leave()).toBe(false)
        t.trash.value.push(entry('item', 'a'))
        expect(leave()).toBe(true)
        await t.emptyTrashAndClose()
        await flushPromises()
        t.trash.value.push(entry('item', 'b'))
        expect(leave()).toBe(false)   // closing: let it go

        // Gone with the page.
        const u = setup({ unsaved: ['note'] })
        expect(leave()).toBe(true)
        u.scope.stop()
        expect(leave()).toBe(false)
    })

    it('in the host there is no leave guard: the host asks before closing', () => {
        const t = setup({ unsaved: ['note'] })
        t.trash.value.push(entry('item', 'a'))
        const e = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(e)
        expect(e.defaultPrevented).toBe(false)
    })
})
