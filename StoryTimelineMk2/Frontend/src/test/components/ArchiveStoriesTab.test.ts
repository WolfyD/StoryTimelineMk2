import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
    logError: vi.fn(),
    BackendAPI: { SaveStory: vi.fn(), request: vi.fn(), send: vi.fn() },
}))

import ArchiveStoriesTab from '@/components/ArchiveStoriesTab.vue'
import type { Book, Story, TimelineItem } from '@/types/models'
import { useTimelineStore } from '@/stores/timelineStore'

const BOOK: Book = {
    Id: 'b', Title: 'The Long Winter', Author: null,
    Chapters: [4, 6, 8].map(n => ({ Id: `c${n}`, BookId: 'b', Number: n, Title: null })),
}
const STORIES: Story[] = [
    { Id: 's1', Title: 'One', Description: null, BookIds: ['b'], ChapterIds: ['c4', 'c8'] },
    { Id: 's2', Title: 'Two', Description: null },
]

function mountTab() {
    return mount(ArchiveStoriesTab, {
        attachTo: document.body,
        props: { timelineId: 1, stories: STORIES, books: [BOOK], maps: [], trashed: new Set<string>(),refs: new Map(), when: () => '' },
    })
}

const rows = (w: ReturnType<typeof mountTab>) => w.findAll('.ap-row')
const title = (w: ReturnType<typeof mountTab>) => (w.find('.ap-field input').element as HTMLInputElement).value

describe('ArchiveStoriesTab', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('names the picked chapters on the book chip, and a toggle adds one', async () => {
        const w = mountTab()
        await rows(w)[0]!.trigger('click')
        expect(w.find('.ap-book .ap-chip').text()).toBe('The Long Winter · ch. 4, 8')
        await w.findAll('.ap-book .ap-pov')[1]!.trigger('click')
        expect(w.find('.ap-book .ap-chip').text()).toBe('The Long Winter · ch. 4, 6, 8')
        w.unmount()
    })

    it('asks before an edited story is swapped for another, and not before an untouched one', async () => {
        const w = mountTab()
        await rows(w)[0]!.trigger('click')
        await rows(w)[1]!.trigger('click')
        expect(title(w)).toBe('Two')                                  // untouched: no question

        await w.find('.ap-field input').setValue('Two, retold')
        await rows(w)[0]!.trigger('click')
        expect(document.body.textContent).toContain('Discard changes?')
        expect(title(w)).toBe('Two, retold')                          // still open until answered

        ;(document.body.querySelector('[data-cancel]') as HTMLElement).click()
        await flushPromises()
        expect(document.body.textContent).not.toContain('Discard changes?')
        expect((w.vm as unknown as { isDirty: () => boolean }).isDirty()).toBe(true)

        await rows(w)[0]!.trigger('click')
        ;(document.body.querySelector('[data-primary]') as HTMLElement).click()
        await flushPromises()
        expect(title(w)).toBe('One')
        w.unmount()
    })

    it('writes an exchange in the quote modal, shows it as one card and saves who said what', async () => {
        const { BackendAPI } = await import('@/bridge/api')
        vi.mocked(BackendAPI.SaveStory).mockResolvedValue({ status: 'ok', story: STORIES[1] })
        const w = mountTab()
        await rows(w)[1]!.trigger('click')
        await w.findAll('.ap-btn').find(b => b.text().includes('Add quote'))!.trigger('click')

        const fill = async (n: number, text: string, speaker: string) => {
            const textareas = document.body.querySelectorAll<HTMLTextAreaElement>('.sq-line textarea')
            const inputs = document.body.querySelectorAll<HTMLInputElement>('.sq-line input')
            textareas[n]!.value = text; textareas[n]!.dispatchEvent(new Event('input'))
            inputs[n]!.value = speaker; inputs[n]!.dispatchEvent(new Event('input'))
            await flushPromises()
        }
        await fill(0, 'Run.', 'Ada')
        ;[...document.body.querySelectorAll<HTMLElement>('.act')].find(b => b.textContent!.includes('Add a line'))!.click()
        await flushPromises()
        await fill(1, 'Where? ', ' the guard')
        ;(document.body.querySelector('[data-primary]') as HTMLElement).click()
        await flushPromises()

        expect(w.findAll('.ap-quote')).toHaveLength(1)
        expect(w.find('.ap-quote--exchange').text()).toBe('AdaRun.the guardWhere?')

        await w.find('.ap-bar .ap-btn--primary').trigger('click')
        await flushPromises()
        expect(JSON.parse(vi.mocked(BackendAPI.SaveStory).mock.calls[0]![0].Quotes!))
            .toEqual([[{ text: 'Run.', speaker: 'Ada' }, { text: 'Where?', speaker: 'the guard' }]])
        w.unmount()
    })
})

// ── Every part of the editor ────────────────────────────────────────────────

describe('ArchiveStoriesTab: the editor', () => {
    const QStub = { name: 'StoryQuoteModal', props: ['quote', 'names'], emits: ['save', 'close'], template: '<div class="q-stub" />' }
    const LStub = { name: 'ArchiveItemLinks', props: ['items', 'timelineId', 'when'], emits: ['jump', 'trash'], template: '<div class="l-stub" />' }
    const S = (Id: string, more: Partial<Story> = {}): Story => ({ Id, Title: Id, Description: null, ...more })
    const item = (Id: string, AbsoluteStart: number, AbsoluteEnd: number) => ({ Id, AbsoluteStart, AbsoluteEnd }) as TimelineItem
    const LIST = () => [
        S('a', { Title: 'Ashes', Status: 'Drafting', Genre: 'Fantasy', Color: '#ff0000' }),
        S('b', { Title: '', Description: 'a quiet siege', Genre: ' Fantasy ' }),
        S('c', { Title: 'Coda', Genre: 'Horror' }),
    ]
    type Props = InstanceType<typeof ArchiveStoriesTab>['$props']
    const mountIt = (over: Partial<Props> = {}) => mount(ArchiveStoriesTab, {
        attachTo: document.body,
        props: {
            timelineId: 1, stories: LIST(), books: [BOOK], maps: [], trashed: new Set<string>(),
            refs: new Map([['a', [item('i1', 10, 12), item('i2', 5, 8)]]]),
            when: (i: Pick<TimelineItem, 'AbsoluteStart' | 'AbsoluteEnd'>) => `${i.AbsoluteStart}–${i.AbsoluteEnd}`,
            ...over,
        },
        global: { stubs: { StoryQuoteModal: QStub, ArchiveItemLinks: LStub } },
    })
    type W = ReturnType<typeof mountIt>
    const open = (w: W, n: number) => w.findAll('.ap-row')[n]!.trigger('click')
    const field = (w: W, label: string) => w.findAll('.ap-field').find(f => f.find('span').text() === label)!
    const saveBtn = (w: W) => w.find('.ap-bar .ap-btn--primary')
    const delBtn = (w: W) => w.find('.ap-bar .ap-btn--danger')
    let saveStory: ReturnType<typeof vi.fn>

    beforeEach(async () => {
        setActivePinia(createPinia())
        const { BackendAPI } = await import('@/bridge/api')
        saveStory = vi.mocked(BackendAPI.SaveStory)
        saveStory.mockReset()
    })

    it('lists every story with its status and how often this timeline cites it, and searches title, summary and genre', async () => {
        const w = mountIt()
        expect(w.findAll('.ap-row-name').map(r => r.text())).toEqual(['Ashes', 'Untitled', 'Coda'])
        expect(w.findAll('.ap-row-sub').map(r => r.text())).toEqual(['Drafting · 2 items', 'not cited here', 'not cited here'])
        expect(w.findAll('.ap-swatch').map(s => !!s.attributes('style'))).toEqual([true, false, false])

        const search = w.find('.ap-search input')
        await search.setValue('siege')
        expect(w.findAll('.ap-row-name').map(r => r.text())).toEqual(['Untitled'])
        await search.setValue('HORROR')
        expect(w.findAll('.ap-row-name').map(r => r.text())).toEqual(['Coda'])
        await search.setValue('  ash ')
        expect(w.findAll('.ap-row-name').map(r => r.text())).toEqual(['Ashes'])
        await search.setValue('zzz')
        expect(w.find('.ap-empty').text()).toBe('Nothing matches “zzz”.')
        w.unmount()
        const none = mountIt({ stories: [] })
        expect(none.find('.ap-empty').text()).toBe('No stories yet. Add the first one.')
        none.unmount()
    })

    it('opens blank; New starts an empty story that needs a title, and Discard drops it without the trash', async () => {
        const w = mountIt()
        expect(w.find('.ap-detail--blank').text()).toContain('Pick a story')
        await w.find('[aria-label="New story"]').trigger('click')
        expect(title(w)).toBe('')
        expect(saveBtn(w).attributes('disabled')).toBeDefined()
        expect(saveBtn(w).attributes('data-tip')).toBe('It needs a title first')
        expect(delBtn(w).text()).toBe('Discard')
        expect(w.find('.ap-fold').exists(), 'nothing cites a new story').toBe(false)
        await field(w, 'Title').find('input').setValue('   ')
        expect(saveBtn(w).attributes('disabled')).toBeDefined()
        await delBtn(w).trigger('click')
        expect(w.find('.ap-detail--blank').exists()).toBe(true)
        expect(w.emitted('trash')).toBeUndefined()
        w.unmount()
    })

    it('Save sends the story trimmed, with no reading order for an emptied box and no quotes for none', async () => {
        saveStory.mockResolvedValue({ status: 'ok', story: { Id: 'a' } })
        const w = mountIt()
        await open(w, 0)
        await field(w, 'Title').find('input').setValue('  Ashes II ')
        await field(w, 'Reading order').find('input').setValue('')
        await field(w, 'Status').find('select').setValue('Done')
        await field(w, 'Tense').find('select').setValue('Present')
        await field(w, 'Person').find('select').setValue('Third limited')
        await saveBtn(w).trigger('click')
        await flushPromises()
        const [sent, timelineId] = saveStory.mock.calls[0]!
        expect(timelineId).toBe(1)
        expect(sent).toMatchObject({ Id: 'a', Title: 'Ashes II', ReadingOrder: null, Quotes: null, Status: 'Done', Tense: 'Present', Person: 'Third limited' })
        expect((w.vm as unknown as { isDirty: () => boolean }).isDirty()).toBe(false)

        await field(w, 'Reading order').find('input').setValue('3')
        await saveBtn(w).trigger('click')
        expect(saveStory.mock.calls[1]![0].ReadingOrder).toBe(3)
        w.unmount()
    })

    it('a new story takes its id from the save and becomes deletable; typing during the save stays unsaved', async () => {
        let done!: (v: unknown) => void
        saveStory.mockReturnValueOnce(new Promise(r => { done = r }))
        const w = mountIt()
        await w.find('[aria-label="New story"]').trigger('click')
        await field(w, 'Title').find('input').setValue('Fresh')
        await saveBtn(w).trigger('click')
        expect(saveBtn(w).text()).toBe('Saving…')
        expect(saveBtn(w).attributes('disabled')).toBeDefined()
        expect(delBtn(w).attributes('disabled')).toBeDefined()
        await field(w, 'Title').find('input').setValue('Fresher')
        done({ status: 'ok', story: { Id: 'new1' } })
        await flushPromises()
        expect(saveBtn(w).text()).toBe('Save')
        expect(delBtn(w).text()).toBe('Delete')
        expect(w.find('.ap-fold').exists()).toBe(true)
        expect((w.vm as unknown as { isDirty: () => boolean }).isDirty(), 'the keystroke during the save').toBe(true)
        w.unmount()
    })

    it('a save the backend refuses or throws is passed up as an error and the story stays open', async () => {
        const w = mountIt()
        await open(w, 2)
        saveStory.mockResolvedValueOnce({ status: 'error' })
        await saveBtn(w).trigger('click')
        await flushPromises()
        saveStory.mockRejectedValueOnce(new Error('locked'))
        await saveBtn(w).trigger('click')
        await flushPromises()
        const errs = w.emitted('error')!
        expect(errs.map(e => e[0])).toEqual(['Could not save the story', 'Could not save the story'])
        expect((errs[0]![1] as Error).message).toBe('The story was not saved.')
        expect((errs[1]![1] as Error).message).toBe('locked')
        expect(title(w)).toBe('Coda')
        expect(saveBtn(w).text()).toBe('Save')
        w.unmount()
    })

    it('Delete sends a saved story to the trash under its saved title, Untitled when it had none', async () => {
        const w = mountIt()
        await open(w, 0)
        await field(w, 'Title').find('input').setValue('Renamed, unsaved')
        await delBtn(w).trigger('click')
        expect(w.find('.ap-detail--blank').exists()).toBe(true)
        await open(w, 1)
        await delBtn(w).trigger('click')
        expect(w.emitted('trash')).toEqual([
            [{ kind: 'story', id: 'a', title: 'Ashes', sub: 'Drafting · 2 items' }],
            [{ kind: 'story', id: 'b', title: 'Untitled', sub: 'not cited here' }],
        ])
        w.unmount()
    })

    it('a story gone from the list closes, unless it has unsaved changes; trashed, it closes anyway', async () => {
        const w = mountIt()
        await open(w, 1)
        await w.setProps({ stories: LIST().filter(s => s.Id !== 'b') })
        expect(w.find('.ap-detail--blank').exists()).toBe(true)

        await open(w, 1)                                   // Coda, now second
        await field(w, 'Title').find('input').setValue('Coda, edited')
        await w.setProps({ stories: LIST().filter(s => s.Id === 'a') })
        expect(title(w)).toBe('Coda, edited')
        await w.setProps({ stories: LIST().filter(s => s.Id === 'a'), trashed: new Set(['c']) })
        expect(w.find('.ap-detail--blank').exists()).toBe(true)
        w.unmount()
    })

    it('open() is the Books tab way in: it picks the story, asks first when the open one is edited, ignores an unknown id', async () => {
        const w = mountIt()
        const vm = w.vm as unknown as { open: (id: string) => void }
        vm.open('nope')
        await flushPromises()
        expect(w.find('.ap-detail--blank').exists()).toBe(true)
        vm.open('c')
        await flushPromises()
        expect(title(w)).toBe('Coda')
        expect(w.find('.ap-row--selected .ap-row-name').text()).toBe('Coda')

        await field(w, 'Title').find('input').setValue('Coda!')
        await open(w, 2)
        expect(document.body.textContent, 'the open story again: nothing to ask').not.toContain('Discard changes?')
        vm.open('a')
        await flushPromises()
        expect(document.body.textContent).toContain('Discard changes?')
        ;(document.body.querySelector('[data-cancel]') as HTMLElement).click()
        await flushPromises()
        await w.find('[aria-label="New story"]').trigger('click')
        expect(document.body.textContent, 'New asks too').toContain('Discard changes?')
        w.unmount()
    })

    it('says when other timelines cite it; spans the items that cite it here and lists them', async () => {
        const w = mountIt({ stories: [S('a', { Title: 'Ashes', OtherTimelineRefs: 3 }), S('c', { Title: 'Coda' })] })
        await open(w, 0)
        expect(w.find('.ap-note').text()).toContain('(3 items)')
        expect(field(w, 'Span').find('.ap-derived').text()).toBe('5–12')
        expect(w.find('.ap-fold summary').text()).toBe('Referenced in 2')
        const links = w.findComponent(LStub)
        expect(links.props('items').map((i: TimelineItem) => i.Id)).toEqual(['i1', 'i2'])
        links.vm.$emit('jump', links.props('items')[0])
        links.vm.$emit('trash', links.props('items')[1])
        expect(w.emitted('jump')![0]![0]).toMatchObject({ Id: 'i1' })
        expect(w.emitted('trashItem')![0]![0]).toMatchObject({ Id: 'i2' })

        await open(w, 1)
        expect(w.find('.ap-note').exists()).toBe(false)
        expect(field(w, 'Span').find('.ap-derived').text()).toBe('No item cites it yet')
        expect(w.find('.ap-fold').text()).toContain('No item in this timeline cites it yet')
        w.unmount()
    })

    it('previous and next offer the other stories but not each other, and name a neighbour only another timeline lists', async () => {
        const w = mountIt({ stories: [...LIST(), S('a2', { Title: 'Ashes', PreviousStoryId: 'far', NextStoryId: 'c' })] })
        await open(w, 3)
        const opts = (label: string) => field(w, label).findAll('option').map(o => o.text())
        expect(opts('Previous story')).toEqual(['—', 'A story from another timeline', 'Ashes', 'Untitled'])
        expect(opts('Next story')).toEqual(['—', 'Ashes', 'Untitled', 'Coda'])
        expect((field(w, 'Previous story').find('select').element as HTMLSelectElement).value).toBe('far')
        expect(w.findAll('#ap-genres option').map(o => o.attributes('value')), 'trimmed, once, sorted').toEqual(['Fantasy', 'Horror'])
        w.unmount()
    })

    it('characters: add from those not cast, mark a point of view, remove; a lost one reads Unknown', async () => {
        useTimelineStore().allTimelineCharacters = [{ Id: 'k1', Name: 'Mira' }, { Id: 'k2', Name: 'Bran' }] as never
        saveStory.mockResolvedValue({ status: 'ok', story: { Id: 'a' } })
        const w = mountIt({ stories: [S('a', { Characters: [{ CharacterId: 'k1', Pov: false }, { CharacterId: 'gone', Pov: true }] })] })
        await open(w, 0)
        const cast = () => field(w, 'Characters').findAll('.ap-chip').map(c => c.text().replace('POV', '').trim())
        expect(cast()).toEqual(['Mira', 'Unknown character'])
        const add = field(w, 'Characters').find('select')
        expect(add.findAll('option').map(o => o.text())).toEqual(['+ Add character', 'Bran'])
        await add.setValue('')
        expect(cast()).toHaveLength(2)
        await add.setValue('k2')
        expect(cast()).toEqual(['Mira', 'Unknown character', 'Bran'])
        expect(field(w, 'Characters').find('select').exists(), 'everyone is cast').toBe(false)

        const pov = field(w, 'Characters').findAll('.ap-pov')
        expect(pov[1]!.classes()).toContain('ap-pov--on')
        expect(pov[1]!.attributes('data-tip')).toBe('A point-of-view character')
        await pov[0]!.trigger('click')
        await field(w, 'Characters').findAll('.ap-chip-x')[1]!.trigger('click')
        expect(cast()).toEqual(['Mira', 'Bran'])
        await saveBtn(w).trigger('click')
        expect(saveStory.mock.calls[0]![0].Characters).toEqual([{ CharacterId: 'k1', Pov: true }, { CharacterId: 'k2', Pov: false }])
        w.unmount()
    })

    it('places: none pinned says so; chips name the place, the trash or an unknown; the picker groups by map', async () => {
        const w0 = mountIt()
        await open(w0, 0)
        expect(field(w0, 'Places').text()).toContain('Pin places on a map first.')
        w0.unmount()

        const maps = [
            { Id: 'm1', Name: 'North', Locations: [{ Id: 'l1', Name: 'Keep' }, { Id: 'l2', Name: 'Ford' }] },
            { Id: 'm2', Name: 'South', Locations: [{ Id: 'l3', Name: 'Keep' }] },
        ] as never
        const w = mountIt({ maps, trashed: new Set(['lx']), stories: [S('a', { LocationIds: ['l1', 'lx', 'ly'] })] })
        await open(w, 0)
        const chips = () => field(w, 'Places').findAll('.ap-chip')
        expect(chips().map(c => c.text())).toEqual(['Keep', 'A place in the trash', 'Unknown place'])
        expect(chips()[0]!.attributes('data-tip')).toBe('North')
        const add = field(w, 'Places').find('select')
        expect(add.findAll('optgroup').map(g => [g.attributes('label'), g.findAll('option').map(o => o.text())]))
            .toEqual([['North', ['Ford']], ['South', ['Keep']]])
        await add.setValue('l3')
        expect(chips()[3]!.attributes('data-tip')).toBe('South')
        expect((add.element as HTMLSelectElement).value, 'back to the placeholder').toBe('')
        await chips()[1]!.find('.ap-chip-x').trigger('click')
        expect(chips().map(c => c.text())).toEqual(['Keep', 'Unknown place', 'Keep'])
        w.unmount()
    })

    it('books: trashed chapters drop out, a lost book reads as in the trash, and one with no chapters has no row', async () => {
        const books = [BOOK, { Id: 'b2', Title: 'Second', Author: null, Chapters: [] }]
        const w = mountIt({ books, trashed: new Set(['c6']), stories: [S('a', { BookIds: ['b', 'gone'], ChapterIds: ['c4', 'c8'] }), S('z')] })
        await open(w, 0)
        const chips = () => field(w, 'Books').findAll('.ap-chip').map(c => c.text())
        expect(chips()).toEqual(['The Long Winter · ch. 4, 8', 'A book in the trash'])
        const ch = field(w, 'Books').findAll('.ap-book')[0]!.findAll('.ap-pov')
        expect(ch.map(c => [c.text(), c.attributes('aria-pressed')])).toEqual([['4', 'true'], ['8', 'true']])
        expect(ch[0]!.attributes('data-tip')).toBe('Chapter 4')
        await ch[0]!.trigger('click')
        expect(chips()[0]).toBe('The Long Winter · ch. 8')
        await ch[1]!.trigger('click')
        expect(chips()[0], 'none picked: the whole book').toBe('The Long Winter')

        await field(w, 'Books').find('select').setValue('b2')
        expect(chips()).toEqual(['The Long Winter', 'A book in the trash', 'Second'])
        expect(field(w, 'Books').findAll('.ap-book')[2]!.find('.ap-pov').exists()).toBe(false)
        expect(field(w, 'Books').find('select').exists()).toBe(false)
        await field(w, 'Books').findAll('.ap-chip-x')[1]!.trigger('click')
        expect(chips()).toEqual(['The Long Winter', 'Second'])
        w.unmount()

        const empty = mountIt({ books: [], stories: [S('z')] })
        await open(empty, 0)
        expect(field(empty, 'Books').text()).toContain('No books yet.')
        empty.unmount()
    })

    it('quotes: a card opens its quote, Enter too; a save replaces it, Add appends, Close changes nothing, × removes', async () => {
        useTimelineStore().allTimelineCharacters = [{ Id: 'k1', Name: 'Mira' }] as never
        saveStory.mockResolvedValue({ status: 'ok', story: { Id: 'a' } })
        const w = mountIt({ stories: [S('a', { Quotes: JSON.stringify([[{ text: 'Hi', speaker: 'Ada' }]]) })] })
        await open(w, 0)
        const modal = () => w.findComponent(QStub)
        await w.find('.ap-quote').trigger('click')
        expect(modal().props('quote')).toEqual([{ text: 'Hi', speaker: 'Ada' }])
        expect(modal().props('names'), 'the cast and the quotes own speakers').toEqual(['Ada', 'Mira'])
        modal().vm.$emit('save', [{ text: 'Hello', speaker: 'Ada' }])
        await flushPromises()
        expect(modal().exists()).toBe(false)
        expect(w.find('.ap-quote').text()).toBe('AdaHello')

        await w.findAll('.ap-btn').find(b => b.text().includes('Add quote'))!.trigger('click')
        expect(modal().props('quote')).toEqual([])
        modal().vm.$emit('close')
        await flushPromises()
        expect(w.findAll('.ap-quote')).toHaveLength(1)
        await w.find('.ap-quote').trigger('keydown', { key: 'Enter' })
        expect(modal().exists()).toBe(true)
        modal().vm.$emit('close')
        await flushPromises()

        await w.find('[aria-label="Remove the quote"]').trigger('click')
        expect(modal().exists(), 'the × does not open the card').toBe(false)
        expect(w.findAll('.ap-quote')).toHaveLength(0)
        await saveBtn(w).trigger('click')
        expect(saveStory.mock.calls[0]![0].Quotes).toBeNull()
        w.unmount()
    })

    it('colour: none shows a muted default with a hint; a pick sets it and No color clears it', async () => {
        const w = mountIt()
        await open(w, 2)
        const input = () => field(w, 'Color').find('input[type="color"]')
        expect((input().element as HTMLInputElement).value).toBe('#6366f1')
        expect(input().classes()).toContain('ap-colour--unset')
        expect(input().attributes('data-tip')).toBe('No color yet — pick one')
        expect(w.find('[aria-label="No color"]').exists()).toBe(false)
        ;(input().element as HTMLInputElement).value = '#00ff00'
        await input().trigger('input')
        expect(input().classes()).not.toContain('ap-colour--unset')
        await w.find('[aria-label="No color"]').trigger('click')
        expect(input().classes()).toContain('ap-colour--unset')
        w.unmount()
    })
})
