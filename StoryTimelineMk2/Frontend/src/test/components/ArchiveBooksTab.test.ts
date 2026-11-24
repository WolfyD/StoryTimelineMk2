import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: { SaveBook: vi.fn(), SaveChapter: vi.fn() },
}))

import ArchiveBooksTab from '@/components/ArchiveBooksTab.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import { BackendAPI } from '@/bridge/api'
import type { Book, Chapter, Story, TimelineItem } from '@/types/models'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
const ch = (Id: string, Number: number, Title: string | null, ItemIds: string[] = []) => ({ Id, BookId: 'b1', Number, Title, ItemIds }) as Chapter
const DUNE = { Id: 'b1', Title: 'Dune', Author: 'Frank', Description: 'Sand', Chapters: [ch('c1', 1, 'Arrival', ['i2', 'i1', 'gone']), ch('c2', 2, 'Desert')] } as Book
const EMMA = { Id: 'b2', Title: 'Emma', Author: null, Description: null, Chapters: [] } as unknown as Book
const item = (Id: string, AbsoluteStart: number) => ({ Id, Title: Id, AbsoluteStart, AbsoluteEnd: AbsoluteStart }) as TimelineItem
const ITEMS = new Map([['i1', item('i1', 1)], ['i2', item('i2', 5)]])
const STORY = { Id: 's1', Title: 'Spice', Color: '#f00', ChapterIds: ['c2'] } as unknown as Story

function make(books = [DUNE, EMMA], trashed = new Set<string>()) {
  return mount(ArchiveBooksTab, {
    props: { timelineId: 4, books, stories: [STORY], items: ITEMS, trashed, when: () => 'then' },
    global: { stubs: { ArchiveItemLinks: true } },
  })
}
type W = ReturnType<typeof make>
const rows = (w: W) => w.findAll('.ap-row')
const titleBox = (w: W) => w.find('.ap-grid input')
const btn = (w: W, text: string) => w.findAll('button').find(b => b.text().trim() === text)!
const chapterRows = (w: W) => w.findAll('.ap-chapter').map(c => [(c.find('.ap-chapter-no').element as HTMLInputElement).value, (c.findAll('input')[1]!.element as HTMLInputElement).value])
const save = async (w: W) => { await btn(w, 'Save').trigger('click'); await flushPromises() }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  api.SaveBook!.mockImplementation(async (b: Book) => ({ status: 'ok', book: { ...b, Id: b.Id || 'newbook' } }))
  let n = 0
  api.SaveChapter!.mockImplementation(async (c: Chapter) => ({ status: 'ok', chapter: { ...c, Id: c.Id || `newch${++n}` } }))
})

describe('ArchiveBooksTab: the list', () => {
  it('lists each book with its author and chapter count, the trashed chapters not counted', () => {
    const w = make([DUNE, EMMA], new Set(['c2']))
    expect(rows(w).map(r => [r.find('.ap-row-name').text(), r.find('.ap-row-sub').text()])).toEqual([['Dune', 'Frank · 1 chapter'], ['Emma', '0 chapters']])
    expect(w.find('.ap-detail--blank').exists()).toBe(true)
  })

  it('search reads the title, author and description; no books and no match each say so', async () => {
    const w = make()
    await w.find('.ap-search input').setValue('SAND')
    expect(rows(w).map(r => r.find('.ap-row-name').text())).toEqual(['Dune'])
    await w.find('.ap-search input').setValue('zzz')
    expect(w.find('.ap-empty').text()).toBe('Nothing matches “zzz”.')
    expect(make([]).find('.ap-empty').text()).toBe('No books yet. Add the first one.')
  })
})

describe('ArchiveBooksTab: a book open', () => {
  it('opens a copy with its chapters, the stories told in each, and the items citing it in time order', async () => {
    const w = make()
    await rows(w)[0]!.trigger('click')
    expect((titleBox(w).element as HTMLInputElement).value).toBe('Dune')
    expect(rows(w)[0]!.classes()).toContain('ap-row--selected')
    expect(chapterRows(w)).toEqual([['1', 'Arrival'], ['2', 'Desert']])
    expect(w.findAll('.ap-chapter')[1]!.find('.ap-chip').text()).toBe('Spice')
    await w.findAll('.ap-chapter')[1]!.find('.ap-chip').trigger('click')
    expect(w.emitted('openStory')).toEqual([['s1']])
    const links = w.findAllComponents({ name: 'ArchiveItemLinks' })
    expect(links).toHaveLength(1)
    expect((links[0]!.props('items') as TimelineItem[]).map(i => i.Id), 'what is gone or trashed drops out').toEqual(['i1', 'i2'])
    expect(w.findAll('.ap-chapter')[1]!.find('.ap-derived').text()).toContain('No item in this timeline cites it')
    await titleBox(w).setValue('Changed')
    expect(DUNE.Title, 'the list is not edited in place').toBe('Dune')
  })

  it('Save needs a title', async () => {
    const w = make()
    await btn(w, '').trigger('click')
    expect(btn(w, 'Save').attributes('disabled')).toBeDefined()
    expect(btn(w, 'Save').attributes('data-tip')).toBe('It needs a title first')
    expect(btn(w, 'Discard').exists()).toBe(true)
  })

  it('a new book saves, then each new chapter on its id, numbered on from the last', async () => {
    const w = make()
    await btn(w, '').trigger('click')
    await titleBox(w).setValue('  New  ')
    await btn(w, 'Add chapter').trigger('click')
    await btn(w, 'Add chapter').trigger('click')
    expect(chapterRows(w)).toEqual([['1', ''], ['2', '']])
    await save(w)
    expect(api.SaveBook).toHaveBeenCalledWith({ Id: '', Title: 'New', Author: null, Description: null })
    expect(api.SaveChapter!.mock.calls.map(c => c[0])).toEqual([
      { Id: '', BookId: 'newbook', Number: 1, Title: null }, { Id: '', BookId: 'newbook', Number: 2, Title: null },
    ])
    expect((w.vm as unknown as { isDirty: () => boolean }).isDirty(), 'saved is clean').toBe(false)
    expect(btn(w, 'Delete').exists()).toBe(true)
  })

  it('a second save sends only the chapters that changed; an emptied number is 0', async () => {
    const w = make()
    await rows(w)[0]!.trigger('click')
    await w.findAll('.ap-chapter')[1]!.findAll('input')[1]!.setValue(' Dunes ')
    await w.findAll('.ap-chapter')[0]!.find('.ap-chapter-no').setValue('')
    await save(w)
    expect(api.SaveChapter!.mock.calls.map(c => c[0])).toEqual([
      { Id: 'c1', BookId: 'b1', Number: 0, Title: 'Arrival' }, { Id: 'c2', BookId: 'b1', Number: 2, Title: 'Dunes' },
    ])
    api.SaveChapter!.mockClear()
    await save(w)
    expect(api.SaveChapter).not.toHaveBeenCalled()
  })

  it('a chapter refused part-way is said; the next save sends only what did not land', async () => {
    const w = make()
    await btn(w, '').trigger('click')
    await titleBox(w).setValue('New')
    await btn(w, 'Add chapter').trigger('click')
    await btn(w, 'Add chapter').trigger('click')
    api.SaveChapter!.mockResolvedValueOnce({ status: 'ok', chapter: { Id: 'x1' } }).mockResolvedValueOnce({ status: 'error' })
    await save(w)
    expect(w.emitted('error')).toEqual([['Could not save the book', new Error('Chapter 2 was not saved.')]])
    expect((w.vm as unknown as { isDirty: () => boolean }).isDirty()).toBe(true)
    expect(btn(w, 'Save').attributes('disabled'), 'it can be tried again').toBeUndefined()
    api.SaveChapter!.mockClear()
    await save(w)
    expect(api.SaveChapter!.mock.calls.map(c => c[0].Number)).toEqual([2])
  })

  it('the book refused is said, and no chapter is sent', async () => {
    api.SaveBook!.mockResolvedValue({ status: 'error' })
    const w = make()
    await rows(w)[0]!.trigger('click')
    await titleBox(w).setValue('X')
    await save(w)
    expect(w.emitted('error')![0]![1]).toEqual(new Error('The book was not saved.'))
    expect(api.SaveChapter).not.toHaveBeenCalled()
  })

  it('an unsaved chapter is dropped; a saved one goes to the trash under its saved name', async () => {
    const w = make()
    await rows(w)[0]!.trigger('click')
    await btn(w, 'Add chapter').trigger('click')
    expect(w.findAll('[aria-label="Discard"]')).toHaveLength(1)
    await w.find('[aria-label="Discard"]').trigger('click')
    expect(chapterRows(w)).toHaveLength(2)
    await w.findAll('.ap-chapter')[0]!.findAll('input')[1]!.setValue('Renamed')
    await w.find('[aria-label="Move to the trash"]').trigger('click')
    expect(w.emitted('trash')).toEqual([[{ kind: 'chapter', id: 'c1', title: '1. Arrival', sub: 'Dune' }]])
  })

  it('Delete hands the book to the trash and closes it; a new one just closes', async () => {
    const w = make()
    await rows(w)[0]!.trigger('click')
    await btn(w, 'Delete').trigger('click')
    expect(w.emitted('trash')).toEqual([[{ kind: 'book', id: 'b1', title: 'Dune', sub: 'Frank · 2 chapters' }]])
    expect(w.find('.ap-detail--blank').exists()).toBe(true)
    await btn(w, '').trigger('click')
    await btn(w, 'Discard').trigger('click')
    expect(w.emitted('trash')).toHaveLength(1)
    expect(w.find('.ap-detail--blank').exists()).toBe(true)
  })
})

describe('ArchiveBooksTab: unsaved changes', () => {
  it('leaving a changed book asks first; Keep editing stays, Discard goes', async () => {
    const w = make()
    await rows(w)[0]!.trigger('click')
    await rows(w)[0]!.trigger('click')
    expect(w.findComponent(ConfirmModal).exists(), 'the same book again is not leaving').toBe(false)
    await titleBox(w).setValue('Changed')
    await rows(w)[1]!.trigger('click')
    expect(w.findComponent(ConfirmModal).props('title')).toBe('Discard changes?')
    w.findComponent(ConfirmModal).vm.$emit('cancel')
    await flushPromises()
    expect((titleBox(w).element as HTMLInputElement).value).toBe('Changed')
    await rows(w)[1]!.trigger('click')
    w.findComponent(ConfirmModal).vm.$emit('confirm')
    await flushPromises()
    expect((titleBox(w).element as HTMLInputElement).value).toBe('Emma')
  })

  it('an unchanged book is left without asking, also through the exposed New book', async () => {
    const w = make()
    await rows(w)[0]!.trigger('click')
    ;(w.vm as unknown as { newBook: () => void }).newBook()
    await flushPromises()
    expect(w.findComponent(ConfirmModal).exists()).toBe(false)
    expect((titleBox(w).element as HTMLInputElement).value).toBe('')
  })

  it('a book gone from the list closes, unless it has unsaved changes', async () => {
    const w = make()
    await rows(w)[0]!.trigger('click')
    await w.setProps({ books: [EMMA] })
    expect(w.find('.ap-detail--blank').exists()).toBe(true)
    await rows(w)[0]!.trigger('click')
    await titleBox(w).setValue('Kept')
    await w.setProps({ books: [] })
    expect((titleBox(w).element as HTMLInputElement).value).toBe('Kept')
    await w.setProps({ books: [], trashed: new Set(['b2']) })
    expect(w.find('.ap-detail--blank').exists(), 'trashed, it closes anyway').toBe(true)
  })
})
