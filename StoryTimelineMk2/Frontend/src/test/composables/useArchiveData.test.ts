import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { effectScope, ref, type EffectScope } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

/**
 * What the Archive lists, on its own: the read, what the trash leaves out of each list, the hidden
 * births and deaths, the per-key item lists, and *Show on timeline*. The page test covers the wiring.
 */

vi.mock('@/bridge/api', () => ({
    BackendAPI: {
        GetArchiveStories: vi.fn(), GetArchiveBooks: vi.fn(), GetArchiveMedia: vi.fn(), GetTimelineRelations: vi.fn(),
        GetMapEvents: vi.fn(), GetMaps: vi.fn(), GetTagList: vi.fn(),
        GetTimelineCharacters: vi.fn(), SaveCharacterFull: vi.fn(), FocusTimelineItem: vi.fn(),
    },
    logError: vi.fn(),
}))

import { BackendAPI } from '@/bridge/api'
import { useArchiveData } from '@/composables/useArchiveData'
import { useTimelineStore } from '@/stores/timelineStore'
import { blankCharacter } from '@/utils/characterItems'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
const scopes: EffectScope[] = []

const item = (Id: string, at: number, over: Record<string, unknown> = {}) =>
    ({ Id, Title: Id, TypeId: 1, TimelineId: 1, AbsoluteStart: at, AbsoluteEnd: at, ...over })
const person = (Id: string, over: Record<string, unknown> = {}) =>
    ({ ...blankCharacter(1), Id, Name: Id, FirstName: Id, ...over })

function setup(error = '') {
    const trashed = ref(new Set<string>())
    const err = ref(error)
    const failed = vi.fn()
    const scope = effectScope()
    scopes.push(scope)
    const d = scope.run(() => useArchiveData({ timelineId: 1, trashed, error: err, failed }))!
    return { d, trashed, error: err, failed }
}

let store: ReturnType<typeof useTimelineStore>

beforeEach(() => {
    setActivePinia(createPinia())
    store = useTimelineStore()
    for (const fn of Object.values(api)) fn.mockReset()
    api.GetArchiveStories!.mockResolvedValue([{ Id: 's1', Title: 'Saga' }, { Id: 's2', Title: 'Other' }])
    api.GetArchiveBooks!.mockResolvedValue([{ Id: 'b1', Title: 'Book' }])
    api.GetArchiveMedia!.mockResolvedValue([{ Id: 'm1' }, { Id: 'm2' }])
    api.GetTimelineRelations!.mockResolvedValue({
        Characters: [person('ann'), person('bo')],
        Relations: [{ Id: 'r', Character1Id: 'ann', Character2Id: 'bo' }],
        Types: [{ Id: 't' }],
    })
    api.GetMapEvents!.mockResolvedValue([
        { ItemId: 'e1', LocationId: 'town', Cast: [{ CharacterId: 'ann' }] },
        { ItemId: 'e2', LocationId: 'fort', Cast: [{ CharacterId: 'ann' }] },
    ])
    api.GetMaps!.mockResolvedValue([
        { Id: 'map1', Locations: [{ Id: 'town' }, { Id: 'fort' }] },
        { Id: 'map2', Locations: [{ Id: 'cave' }] },
    ])
    api.GetTagList!.mockResolvedValue([{ Id: 3, Name: 'war', UsageCount: 5 }, { Id: 4, Name: 'love', UsageCount: 1 }])
})
afterEach(() => {
    for (const s of scopes.splice(0)) s.stop()
})

describe('useArchiveData', () => {
    it('reads everything it lists in one go', async () => {
        const { d } = setup()
        await d.loadArchive()
        expect(api.GetArchiveStories).toHaveBeenCalledWith(1)
        expect(d.liveCast.value.map(c => c.Id)).toEqual(['ann', 'bo'])
        expect(d.relationTypes.value).toEqual([{ Id: 't' }])
        expect(d.tags.value.map(t => t.Name)).toEqual(['war', 'love'])
        expect(d.listedMedia.value).toHaveLength(2)
        expect([...d.placeById.value.keys()]).toEqual(['town', 'fort', 'cave'])
    })

    it('a failed read is reported; one that works takes down only its own earlier failure', async () => {
        const boom = new Error('locked')
        api.GetMaps!.mockRejectedValueOnce(boom)
        const { d, failed, error } = setup('Could not load the Archive: locked')
        await d.loadArchive()
        expect(failed).toHaveBeenCalledWith('Could not load the Archive', boom)
        expect(error.value).toBe('Could not load the Archive: locked')
        await d.loadArchive()
        expect(error.value).toBe('')

        const other = setup('Could not reach the timeline window: gone')
        await other.d.loadArchive()
        expect(other.error.value).toBe('Could not reach the timeline window: gone')
    })

    it('lists this timeline’s items, without the trashed ones', async () => {
        store.items = [item('a', 2), item('b', 1), item('x', 1, { TimelineId: 2 })] as never
        const { d, trashed } = setup()
        await d.loadArchive()
        expect(d.pool.value.map(i => i.Id)).toEqual(['a', 'b'])
        trashed.value = new Set(['a'])
        expect(d.pool.value.map(i => i.Id)).toEqual(['b'])
        expect([...d.itemById.value.keys()]).toEqual(['b'])
    })

    it('rebuilds the births and deaths of characters off the timeline, and marks them hidden', async () => {
        api.GetTimelineRelations!.mockResolvedValue({
            Characters: [
                person('ann', { ShowOnTimeline: false, BirthYear: 10, BirthItemId: 'ann-b', DeathYear: 70, DeathItemId: 'ann-d' }),
                person('cy', { ShowOnTimeline: false, BirthYear: null, BirthItemId: 'cy-b' }),
                person('elsewhere', { TimelineId: 2, ShowOnTimeline: false, BirthYear: 5, BirthItemId: 'el-b' }),
            ],
            Relations: [], Types: [],
        })
        // The store's own copy of a hidden one (a switch turned on, cast not yet reread) gives way to the rebuilt one.
        store.items = [item('ann-b', 99, { Title: 'stale' })] as never
        const { d } = setup()
        await d.loadArchive()
        expect([...d.hiddenIds.value]).toEqual(['ann-b', 'ann-d'])
        expect(d.pool.value.map(i => i.Id)).toEqual(['ann-b', 'ann-d'])
        expect(d.pool.value[0]!.Title).not.toBe('stale')
    })

    it('a trashed character takes their items, their ties and their place in every list with them', async () => {
        api.GetTimelineRelations!.mockResolvedValue({
            Characters: [person('ann', { BirthItemId: 'ann-b', DeathItemId: 'ann-d' }), person('bo')],
            Relations: [{ Id: 'r', Character1Id: 'ann', Character2Id: 'bo' }, { Id: 'r2', Character1Id: 'bo', Character2Id: 'bo' }],
            Types: [],
        })
        store.items = [item('ann-b', 1), item('ann-d', 2), item('e', 3)] as never
        const { d, trashed } = setup()
        await d.loadArchive()
        trashed.value = new Set(['ann'])
        expect(d.pool.value.map(i => i.Id)).toEqual(['e'])
        expect(d.liveCast.value.map(c => c.Id)).toEqual(['bo'])
        expect([...d.castById.value.keys()]).toEqual(['bo'])
        expect(d.liveRelations.value.map(r => r.Id)).toEqual(['r2'])
        // Still known to the trash, which asks whether they were shared.
        expect(d.cast.value.map(c => c.Id)).toEqual(['ann', 'bo'])
    })

    it('every listed kind leaves out what is in the trash', async () => {
        store.notes = [{ Id: 'n1' }, { Id: 'n2' }] as never
        const { d, trashed } = setup()
        await d.loadArchive()
        trashed.value = new Set(['s2', 'b1', 'm1', 'map2', 'fort', 'tag:3', 'n1'])
        expect(d.liveStories.value.map(s => s.Id)).toEqual(['s1'])
        expect(d.listedBooks.value).toEqual([])
        expect(d.listedMedia.value.map(m => m.Id)).toEqual(['m2'])
        expect(d.listedMaps.value.map(m => [m.Id, m.Locations.map(l => l.Id)])).toEqual([['map1', ['town']]])
        expect([...d.placeById.value.keys()]).toEqual(['town'])
        expect(d.liveTags.value.map(t => t.Name)).toEqual(['love'])
        expect(d.binnedTags.value).toEqual(['war'])
        expect(d.listedNotes.value.map(n => n.Id)).toEqual(['n2'])
    })

    it('files the items under each story, character, place and tag, earliest first', async () => {
        store.items = [item('late', 9, { LocationId: 'town' }), item('early', 1, { LocationId: 'town' }), item('none', 5)] as never
        store.itemStoryMap = new Map([['late', [{ StoryId: 's1' }]], ['early', [{ StoryId: 's1' }, { StoryId: 's1' }]]]) as never
        store.itemCharacterMap = new Map([['late', [{ CharacterId: 'ann' }]]]) as never
        store.itemTagMap = new Map([['early', [{ TagId: 3 }]]]) as never
        const { d } = setup()
        await d.loadArchive()
        // A key listed twice on one item files it once.
        expect(d.storyRefs.value.get('s1')!.map(i => i.Id)).toEqual(['early', 'late'])
        expect(d.castRefs.value.get('ann')!.map(i => i.Id)).toEqual(['late'])
        expect(d.placeRefs.value.get('town')!.map(i => i.Id)).toEqual(['early', 'late'])
        expect([...d.placeRefs.value.keys()]).toEqual(['town'])
        expect(d.tagRefs.value.get('3')!.map(i => i.Id)).toEqual(['early'])
    })

    it('counts a tag’s items in this timeline, trashed ones too', async () => {
        store.items = [item('a', 1), item('b', 2), item('x', 3, { TimelineId: 2 })] as never
        store.itemTagMap = new Map([['a', [{ TagId: 3 }]], ['b', [{ TagId: 3 }, { TagId: 4 }]], ['x', [{ TagId: 3 }]]]) as never
        const { d, trashed } = setup()
        trashed.value = new Set(['a'])
        expect([...d.tagsHere.value]).toEqual([[3, 2], [4, 1]])
    })

    it('who was where leaves out what happened in a trashed item', async () => {
        const { d, trashed } = setup()
        await d.loadArchive()
        expect([...d.seen.value.byCharacter.get('ann')!.keys()]).toEqual(['town', 'fort'])
        trashed.value = new Set(['e2'])
        expect([...d.seen.value.byCharacter.get('ann')!.keys()]).toEqual(['town'])
        expect(d.seen.value.byPlace.has('fort')).toBe(false)
    })

    it('the loose ends are read from the lists as the trash leaves them, and a cited story is not one', async () => {
        api.GetArchiveMedia!.mockResolvedValue([{ Id: 'm1' }, { Id: 'm2', Uses: [{}] }])
        api.GetTagList!.mockResolvedValue([{ Id: 3, Name: 'war', UsageCount: 0 }])
        store.items = [item('a', 1, { Description: '' })] as never
        store.itemStoryMap = new Map([['a', [{ StoryId: 's1' }]]]) as never
        const { d, trashed } = setup()
        await d.loadArchive()
        expect(d.loose.value.pictures.map(p => p.Id)).toEqual(['m1'])
        expect(d.loose.value.tags.map(t => t.Name)).toEqual(['war'])
        expect(d.loose.value.stories.map(s => s.Id)).toEqual(['s2'])
        expect(d.loose.value.undescribed.map(i => i.Id)).toEqual(['a'])
        expect(d.loose.value.unborn.map(c => c.Id)).toEqual(['ann', 'bo'])
        trashed.value = new Set(['m1', 'tag:3', 'a', 'bo'])
        expect(d.loose.value.pictures).toEqual([])
        expect(d.loose.value.tags).toEqual([])
        expect(d.loose.value.undescribed).toEqual([])
        expect(d.loose.value.unborn.map(c => c.Id)).toEqual(['ann'])
        // With its one item gone, s1 is cited nowhere here.
        expect(d.loose.value.stories.map(s => s.Id)).toEqual(['s1', 's2'])
    })

    describe('showOnTimeline', () => {
        const hidden = () => person('ann', { ShowOnTimeline: false, BirthYear: 10, BirthItemId: 'ann-b' })

        it('saves a fresh copy with the switch on, takes the row out of the hidden ones, then jumps', async () => {
            api.GetTimelineRelations!.mockResolvedValue({ Characters: [hidden()], Relations: [], Types: [] })
            api.GetTimelineCharacters!.mockResolvedValue([{ ...hidden(), Name: 'Ann renamed' }])
            api.SaveCharacterFull!.mockImplementation(async c => ({ status: 'ok', character: c }))
            api.FocusTimelineItem!.mockResolvedValue({ status: 'ok' })
            const { d, failed } = setup()
            await d.loadArchive()
            const row = d.pool.value[0]!

            const going = d.showOnTimeline(row)
            expect(d.revealing.value).toBe('ann-b')
            await going
            const [saved, , birth] = api.SaveCharacterFull!.mock.calls[0]!
            expect(saved).toMatchObject({ Id: 'ann', Name: 'Ann renamed', ShowOnTimeline: true })
            expect(birth).toMatchObject({ Id: 'ann-b' })
            expect(api.FocusTimelineItem).toHaveBeenCalledWith('ann-b', row.AbsoluteStart)
            expect(d.hiddenIds.value.size).toBe(0)
            expect(d.revealing.value).toBeNull()
            expect(failed).not.toHaveBeenCalled()
        })

        it('a character gone in the meantime, or a save refused, says so and goes no further', async () => {
            api.GetTimelineRelations!.mockResolvedValue({ Characters: [hidden()], Relations: [], Types: [] })
            const { d, failed } = setup()
            await d.loadArchive()
            const row = d.pool.value[0]!

            api.GetTimelineCharacters!.mockResolvedValue([])
            await d.showOnTimeline(row)
            expect(failed).toHaveBeenLastCalledWith('Could not show ann on the timeline', expect.objectContaining({ message: 'ann is no longer in this timeline.' }))
            expect(api.SaveCharacterFull).not.toHaveBeenCalled()

            api.GetTimelineCharacters!.mockResolvedValue([hidden()])
            api.SaveCharacterFull!.mockResolvedValue({ status: 'error' })
            await d.showOnTimeline(row)
            await flushPromises()
            expect(failed).toHaveBeenLastCalledWith('Could not show ann on the timeline', expect.objectContaining({ message: 'The character was not saved.' }))
            expect(api.FocusTimelineItem).not.toHaveBeenCalled()
            expect(d.hiddenIds.value.has('ann-b')).toBe(true)
            expect(d.revealing.value).toBeNull()
        })

        it('an item no character owns does nothing', async () => {
            const { d } = setup()
            await d.loadArchive()
            await d.showOnTimeline(item('e', 1) as never)
            expect(api.GetTimelineCharacters).not.toHaveBeenCalled()
            expect(d.revealing.value).toBeNull()
        })
    })
})
