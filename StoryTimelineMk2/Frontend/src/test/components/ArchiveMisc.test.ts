import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const history = {
    timelineTitle: 'T', lastExportedAt: '2026-09-20 10:00:00', lastExportDay: '2026-09-20', emptyDays: 2,
    days: [
        { day: '2026-09-30', startedAt: '2026-09-30 09:00:00', open: true, added: 0, changed: 1, removed: 0 },
        { day: '2026-09-28', startedAt: '2026-09-28 09:00:00', open: false, added: 2, changed: 0, removed: 0 },
        { day: '2026-09-25', startedAt: '2026-09-25 09:00:00', open: false, added: 0, changed: 3, removed: 1 },
        { day: '2026-09-20', startedAt: '2026-09-19 09:00:00', open: false, added: 1, changed: 0, removed: 0 },
    ],
}

vi.mock('@/bridge/api', () => ({
    BackendAPI: {
        GetSessionHistory: vi.fn(() => Promise.resolve({ status: 'ok', history })),
        GetSessionChanges: vi.fn(() => Promise.resolve({ status: 'ok', summary: { entries: [{ id: 'a', op: 'insert', title: 'Siege' }] } })),
        MergeSessionDays: vi.fn(() => Promise.resolve({ status: 'ok', history })),
        PruneSessionDays: vi.fn(() => Promise.resolve({ status: 'ok' })),
        DeleteHiddenRange: vi.fn(() => Promise.resolve({ status: 'ok' })),
        BulkEditItems: vi.fn(() => Promise.resolve({ status: 'ok', affected: 2 })),
        GetMiscSetting: vi.fn(() => Promise.resolve(null)),
        request: vi.fn(), send: vi.fn(),
    },
    logError: vi.fn(() => Promise.resolve('')),
}))

import { BackendAPI } from '@/bridge/api'
import { useTimelineStore } from '@/stores/timelineStore'
import ArchiveSessions from '@/components/ArchiveSessions.vue'
import ArchiveMiscTab from '@/components/ArchiveMiscTab.vue'
import ArchiveBulkBar from '@/components/ArchiveBulkBar.vue'
import LodMaskModal from '@/components/LodMaskModal.vue'
import { DEFAULT_SWATCHES } from '@/utils/timelinePrefs'
import type { HiddenRange, TimelineItem } from '@/types/models'

const row = (w: Pick<ReturnType<typeof mount>, 'findAll'>, day: string) => w.findAll('.ar-row').find(r => r.attributes('data-day') === day)!

beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
})

describe('ArchiveSessions', () => {
    it('merges neighbouring finished days on one side of the export, and says why not otherwise', async () => {
        const w = mount(ArchiveSessions, { props: { timelineId: 3 }, attachTo: document.body })
        await flushPromises()
        expect(row(w, '2026-09-30').find('input').exists(), 'today has no tick').toBe(false)
        expect(w.find('.as-export').exists()).toBe(true)
        const merge = () => w.findAll('.ap-btn').find(b => b.text().startsWith('Merge'))!

        await row(w, '2026-09-28').find('input').trigger('change')
        expect(merge().attributes('disabled')).toBeDefined()
        await row(w, '2026-09-20').find('input').trigger('change')
        expect(w.find('.as-why').text()).toContain('next to each other')
        await row(w, '2026-09-25').find('input').trigger('change')
        expect(w.find('.as-why').text()).toContain('both sides of the last export')

        await row(w, '2026-09-20').find('input').trigger('change')
        expect(w.find('.as-why').exists()).toBe(false)
        await merge().trigger('click')
        await w.find('[data-primary]').trigger('click')
        expect(BackendAPI.MergeSessionDays).toHaveBeenCalledWith(3, ['2026-09-28', '2026-09-25'])

        await w.findAll('.ap-btn').find(b => b.text().includes('Prune 2 empty days'))!.trigger('click')
        expect(BackendAPI.PruneSessionDays).toHaveBeenCalledWith(3)
        w.unmount()
    })
})

describe('ArchiveMiscTab', () => {
    it('restores a hidden range and drops it from the list', async () => {
        const store = useTimelineStore()
        store.setHiddenRanges([{ Id: 7, TimelineId: 3, StartYear: 10, EndYear: 20, Label: 'The gap' } as HiddenRange])
        const none = { pictures: [], tags: [], stories: [], unborn: [], undescribed: [], duplicates: [] }
        const w = mount(ArchiveMiscTab, { props: { timelineId: 3, loose: none, when: () => '' }, attachTo: document.body })
        expect(w.text()).toContain('No loose ends.')

        await w.findAll('[role="tab"]').find(c => c.text().startsWith('Hidden ranges'))!.trigger('click')
        expect(w.find('.ar-row').text()).toContain('The gap')
        await w.find('.ar-row .ar-btn').trigger('click')
        await flushPromises()
        expect(BackendAPI.DeleteHiddenRange).toHaveBeenCalledWith(7)
        expect(w.find('.ar-row').exists()).toBe(false)
        w.unmount()
    })

    const ev = (Id: string, Title: string) => ({ Id, Title, TypeId: 1, Color: null }) as unknown as TimelineItem
    const loose = {
        pictures: [{ Id: 'p1', Title: '', FileName: 'map.png' }],
        tags: [{ Id: 4, Name: 'famine' }],
        stories: [{ Id: 's1', Title: '' }],
        unborn: [{ Id: 'c1', Name: 'Ard' }],
        undescribed: [ev('u1', 'Siege')],
        duplicates: [[ev('d1', ' Battle '), ev('d2', 'battle')]],
    }
    const mountMisc = (l: object = loose) =>
        mount(ArchiveMiscTab, { props: { timelineId: 3, loose: l as never, when: () => 'Y1' }, attachTo: document.body })
    const section = (w: ReturnType<typeof mountMisc>, label: string) => w.findAll('.ar-section button').find(b => b.text().startsWith(label))!

    it('loose ends open folded, one section per kind with its count, and only the kinds there are', async () => {
        const w = mountMisc({ ...loose, stories: [], unborn: [] })
        expect(w.findAll('.ar-section button').map(b => b.text())).toEqual([
            'Pictures nothing shows 1', 'Tags on nothing 1', 'Items with no description 1', 'Titles used more than once 1'])
        expect(w.find('.am-list').exists()).toBe(false)
        await section(w, 'Tags').trigger('click')
        expect(section(w, 'Tags').attributes('aria-expanded')).toBe('true')
        expect(w.find('.am-list').text()).toBe('famine')
        await section(w, 'Tags').trigger('click')
        expect(w.find('.am-list').exists()).toBe(false)
        w.unmount()
    })

    it('each section\'s rows send their trash, open and jump on, named as the trash shows them', async () => {
        const w = mountMisc()
        for (const label of ['Pictures', 'Tags', 'Stories', 'Characters', 'Items with', 'Titles']) await section(w, label).trigger('click')
        const lists = w.findAll('.am-list')
        await lists[0]!.find('.am-icon--danger').trigger('click')
        await lists[1]!.find('.am-icon--danger').trigger('click')
        await lists[2]!.find('.am-link').trigger('click')
        await lists[2]!.find('.am-icon--danger').trigger('click')
        await lists[3]!.find('.am-link').trigger('click')
        expect(w.emitted('trash')).toEqual([
            [{ kind: 'picture', id: 'p1', title: 'map.png', sub: 'unused' }],
            [{ kind: 'tag', id: 'tag:4', title: 'famine', sub: 'on 0 items' }],
            [{ kind: 'story', id: 's1', title: 'Untitled', sub: 'cited nowhere' }],
        ])
        expect(w.emitted('story')).toEqual([['s1']])
        expect(w.emitted('character')).toEqual([['c1']])

        expect(w.find('.am-group').text(), 'the duplicate title, trimmed').toBe('“Battle”')
        const links = w.findAll('.al-list')
        await links[0]!.find('.al-title').trigger('click')
        await links[1]!.findAll('.al-icon--danger')[1]!.trigger('click')
        expect(w.emitted('jump')).toEqual([[loose.undescribed[0]]])
        expect(w.emitted('trash-item')).toEqual([[loose.duplicates[0]![1]]])
        w.unmount()
    })

    it('with nothing hidden it says how to hide years; a restore that fails keeps the row and says so', async () => {
        const w = mountMisc()
        const tab = (label: string) => w.findAll('[role="tab"]').find(c => c.text().startsWith(label))!
        await tab('Hidden ranges').trigger('click')
        expect(tab('Hidden ranges').attributes('aria-selected')).toBe('true')
        expect(w.find('.ar-empty').text()).toContain('Hide years')

        useTimelineStore().setHiddenRanges([{ Id: 7, TimelineId: 3, StartYear: 10, EndYear: 20, Label: '' } as HiddenRange])
        await flushPromises()
        expect(tab('Hidden ranges').text()).toContain('1')
        expect(w.find('.ar-row-date').exists(), 'no label, no label line').toBe(false)
        const err = new Error('locked')
        vi.mocked(BackendAPI.DeleteHiddenRange).mockRejectedValueOnce(err)
        await w.find('.ar-row .ar-btn').trigger('click')
        await flushPromises()
        expect(w.emitted('error')).toEqual([['Could not restore the range', err]])
        expect(w.find('.ar-row').text()).toContain('10 – 20')
        w.unmount()
    })

    it('the Sessions part passes its errors up', async () => {
        const w = mountMisc()
        await w.findAll('[role="tab"]').find(c => c.text().startsWith('Sessions'))!.trigger('click')
        await flushPromises()
        const err = new Error('x')
        w.findComponent(ArchiveSessions).vm.$emit('error', 'Could not merge', err)
        expect(w.emitted('error')).toEqual([['Could not merge', err]])
        w.unmount()
    })
})

describe('ArchiveBulkBar', () => {
    const items = [
        { Id: 'a', TypeId: 1, Importance: 4, LodVisibilityMask: 3, Color: null },
        { Id: 'b', TypeId: 2, Importance: 4, LodVisibilityMask: 1, Color: '#fff' },
    ] as TimelineItem[]
    const mountBar = (binned: string[] = []) => mount(ArchiveBulkBar, {
        props: { timelineId: 3, items, tags: [{ Id: 5, Name: 'war' }, { Id: 6, Name: 'siege' }], binned, stories: [] },
        attachTo: document.body,
    })
    const button = (w: ReturnType<typeof mountBar>, text: string) => w.findAll('button').find(b => b.text().includes(text))!

    it('adds a tag to all, and removes one only when it exists', async () => {
        const w = mountBar()
        await button(w, 'Tags').trigger('click')
        await w.find('input[list]').setValue('Famine')
        expect(button(w, 'Remove from all').attributes('disabled'), 'no such tag').toBeDefined()
        await button(w, 'Add to all').trigger('click')
        await flushPromises()
        expect(BackendAPI.BulkEditItems).toHaveBeenCalledWith({ ids: ['a', 'b'], addTag: 'Famine' })
        expect(w.find('input[list]').exists(), 'closed on success').toBe(false)

        await button(w, 'Tags').trigger('click')
        await w.find('input[list]').setValue(' WAR ')
        await button(w, 'Remove from all').trigger('click')
        expect(BackendAPI.BulkEditItems).toHaveBeenLastCalledWith({ ids: ['a', 'b'], removeTagId: 5 })
        w.unmount()
    })

    it('will not add a tag that is in the trash, but still removes it', async () => {
        const w = mountBar(['siege'])
        await button(w, 'Tags').trigger('click')
        await w.find('input[list]').setValue('Siege ')
        expect(w.find('.ab-hint--warn').text()).toContain('in the trash')
        expect(button(w, 'Add to all').attributes('disabled')).toBeDefined()
        expect(button(w, 'Remove from all').attributes('disabled')).toBeUndefined()
        w.unmount()
    })

    it('starts importance at what the items share, and keeps the dialog open on a failure', async () => {
        vi.mocked(BackendAPI.BulkEditItems).mockRejectedValueOnce(new Error('locked'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const w = mountBar()
        await button(w, 'Importance').trigger('click')
        expect((w.find('input[type="range"]').element as HTMLInputElement).value).toBe('4')
        await button(w, 'Apply to 2 items').trigger('click')
        await flushPromises()
        expect(BackendAPI.BulkEditItems).toHaveBeenCalledWith({ ids: ['a', 'b'], importance: 4 })
        expect(w.find('.ab-error').text()).toContain('locked')
        w.unmount()
    })

    it('says how many are ticked, and passes Trash and the X on', async () => {
        const w = mountBar()
        expect(w.find('.ab-count').text()).toBe('2 selected')
        await button(w, 'Trash').trigger('click')
        await w.find('.ab-clear').trigger('click')
        expect(w.emitted('trash')).toHaveLength(1)
        expect(w.emitted('clear')).toHaveLength(1)
        w.unmount()
    })

    it('LOD starts at the mask the items share, or every level when they differ, and applies the pick', async () => {
        const w = mountBar()
        await button(w, 'LOD').trigger('click')
        const lod = w.findComponent(LodMaskModal)
        expect(lod.props('modelValue'), 'the two differ (3 and 1)').toBe(0xFF)
        expect(lod.props('hint')).toBe('Replaces the setting of the 2 ticked items.')
        expect(lod.props('applyLabel')).toBe('Apply to 2 items')
        lod.vm.$emit('apply', 5)
        await flushPromises()
        expect(BackendAPI.BulkEditItems).toHaveBeenCalledWith({ ids: ['a', 'b'], lodMask: 5 })
        expect(w.findComponent(LodMaskModal).exists()).toBe(false)
        w.unmount()

        const one = mount(ArchiveBulkBar, { props: { timelineId: 3, items: [items[0]!], tags: [], binned: [], stories: [] }, attachTo: document.body })
        await button(one as never, 'LOD').trigger('click')
        expect(one.findComponent(LodMaskModal).props('modelValue')).toBe(3)
        expect(one.findComponent(LodMaskModal).props('applyLabel')).toBe('Apply to 1 item')
        one.unmount()
    })

    it('Colour offers the timeline\'s swatches, applies a pick, or takes the colour off', async () => {
        const mine = DEFAULT_SWATCHES.map((_, i) => `#0000${String(i).padStart(2, '0')}`)
        vi.mocked(BackendAPI.GetMiscSetting).mockResolvedValueOnce({ value: JSON.stringify(mine) } as never)
        const w = mountBar()
        await button(w, 'Colour').trigger('click')
        await flushPromises()
        expect(BackendAPI.GetMiscSetting).toHaveBeenCalledWith(expect.any(String), 3)
        const swatches = w.findAll('.ab-swatch')
        expect(swatches.map(s => s.attributes('aria-label'))).toEqual(mine)
        expect(w.find('.ab-swatch--on').exists(), 'colours differ: the default, which is no swatch here').toBe(false)
        expect(w.find('.ab-hint').exists(), 'no birth or death items').toBe(false)
        await swatches[2]!.trigger('click')
        expect(swatches[2]!.classes()).toContain('ab-swatch--on')
        await button(w, 'Apply to 2 items').trigger('click')
        await flushPromises()
        expect(BackendAPI.BulkEditItems).toHaveBeenLastCalledWith({ ids: ['a', 'b'], color: mine[2] })

        await button(w, 'Colour').trigger('click')
        await flushPromises()
        await button(w, 'No colour').trigger('click')
        expect(BackendAPI.BulkEditItems).toHaveBeenLastCalledWith({ ids: ['a', 'b'], color: '' })
        w.unmount()
    })

    it('Colour says a birth or death item keeps its character\'s colour', async () => {
        const w = mount(ArchiveBulkBar, {
            props: { timelineId: 3, items: [{ ...items[0]!, TypeId: 7 }], tags: [], binned: [], stories: [] }, attachTo: document.body,
        })
        await button(w as never, 'Colour').trigger('click')
        await flushPromises()
        expect(w.find('.ab-hint').text()).toContain("keep their character's colour")
        w.unmount()
    })

    it('Story lists the stories by title, and both buttons wait for a pick', async () => {
        const w = mount(ArchiveBulkBar, {
            props: { timelineId: 3, items, tags: [], binned: [], stories: [{ Id: 'z', Title: 'Zeal' }, { Id: 'u', Title: '' }, { Id: 'a', Title: 'Ash' }] as never },
            attachTo: document.body,
        })
        await button(w as never, 'Story').trigger('click')
        expect(w.findAll('option:not([disabled])').map(o => o.text())).toEqual(['Untitled', 'Ash', 'Zeal'])
        expect(button(w as never, 'Add to all').attributes('disabled')).toBeDefined()
        expect(button(w as never, 'Remove from all').attributes('disabled')).toBeDefined()
        await w.find('select').setValue('z')
        await button(w as never, 'Remove from all').trigger('click')
        expect(BackendAPI.BulkEditItems).toHaveBeenLastCalledWith({ ids: ['a', 'b'], removeStoryId: 'z' })
        await flushPromises()
        await button(w as never, 'Story').trigger('click')
        expect((w.find('select').element as HTMLSelectElement).value, 'each opening starts unpicked').toBe('')
        await w.find('select').setValue('a')
        await button(w as never, 'Add to all').trigger('click')
        expect(BackendAPI.BulkEditItems).toHaveBeenLastCalledWith({ ids: ['a', 'b'], addStoryId: 'a' })
        w.unmount()
    })

    it('cannot be closed while a change is on its way, so its failure has somewhere to show', async () => {
        let land!: () => void
        vi.mocked(BackendAPI.BulkEditItems).mockImplementationOnce(() => new Promise(r => { land = () => r({ status: 'ok' } as never) }))
        const w = mountBar()
        await button(w, 'Importance').trigger('click')
        await button(w, 'Apply to 2 items').trigger('click')
        expect(button(w, 'Cancel').attributes('disabled')).toBeDefined()
        await w.find('.bm-close').trigger('click')
        expect(w.find('input[type="range"]').exists(), 'still open').toBe(true)
        land()
        await flushPromises()
        expect(w.find('input[type="range"]').exists()).toBe(false)

        await button(w, 'Importance').trigger('click')
        await button(w, 'Cancel').trigger('click')
        expect(w.find('input[type="range"]').exists()).toBe(false)
        w.unmount()
    })
})
