import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

/**
 * The Archive window itself (BL-88): the Items tab, the trash and the close that empties it, the
 * load and its failures, the pushes that reread it. Each tab has its own tests; here they are
 * stubs that only prove the page wires them, and answer the page's questions (isDirty, open).
 */

const h = vi.hoisted(() => {
  const dirty = new Set<string>()
  const calls: string[] = []
  const tab = (name: string) => ({
    default: {
      name,
      inheritAttrs: false,
      template: `<div class="stub-${name}"></div>`,
      methods: {
        isDirty: () => dirty.has(name),
        open: (id: string) => calls.push(`${name}.open ${id}`),
        newBook: () => calls.push(`${name}.newBook`),
      },
    },
  })
  return { dirty, calls, tab, handlers: [] as ((m: any) => void)[] }
})

vi.mock('@/bridge/api', () => ({
  BackendAPI: {
    GetArchiveStories: vi.fn(),
    GetArchiveBooks: vi.fn(),
    GetArchiveMedia: vi.fn(),
    GetTimelineRelations: vi.fn(),
    GetMapEvents: vi.fn(),
    GetMaps: vi.fn(),
    GetTagList: vi.fn(),
    FocusTimelineItem: vi.fn(),
    OpenAddEditItemWindow: vi.fn(),
    GetTimelineCharacters: vi.fn(),
    SaveCharacterFull: vi.fn(),
    WindowClose: vi.fn(),
    DeleteItem: vi.fn(),
    DeleteStory: vi.fn(),
    GetAppConfig: vi.fn().mockResolvedValue({ themeInitialized: true }),
    onHostMessage: vi.fn((fn: (m: any) => void) => {
      h.handlers.push(fn)
      return () => { h.handlers.splice(h.handlers.indexOf(fn), 1) }
    }),
  },
  IS_BROWSER_HOST: false,
  logError: vi.fn(),
}))

vi.mock('@/components/WindowTitleBar.vue', () => ({
  default: { name: 'WindowTitleBar', template: '<div class="title-bar-stub"></div>', props: ['title', 'subtitle', 'showMaximize', 'closeHandler'] },
}))
vi.mock('@/components/HoverTip.vue', () => ({ default: { name: 'HoverTip', template: '<i></i>' } }))
vi.mock('@/components/ArchiveMultiSwitch.vue', () => ({
  default: { name: 'ArchiveMultiSwitch', template: '<i class="multi-stub"></i>', props: ['modelValue', 'all', 'some', 'empty'], emits: ['update:modelValue', 'all'] },
}))
vi.mock('@/components/ArchiveBulkBar.vue', () => ({
  default: { name: 'ArchiveBulkBar', template: '<div class="bulk-stub"></div>', props: ['timelineId', 'items', 'tags', 'binned', 'stories'], emits: ['trash', 'clear'] },
}))
vi.mock('@/components/ArchiveStoriesTab.vue', () => h.tab('ArchiveStoriesTab'))
vi.mock('@/components/ArchiveBooksTab.vue', () => h.tab('ArchiveBooksTab'))
vi.mock('@/components/ArchiveMediaTab.vue', () => h.tab('ArchiveMediaTab'))
vi.mock('@/components/ArchiveCharactersTab.vue', () => h.tab('ArchiveCharactersTab'))
vi.mock('@/components/ArchivePlacesTab.vue', () => h.tab('ArchivePlacesTab'))
vi.mock('@/components/ArchiveTagsTab.vue', () => h.tab('ArchiveTagsTab'))
vi.mock('@/components/ArchiveNotesTab.vue', () => h.tab('ArchiveNotesTab'))
vi.mock('@/components/ArchiveMiscTab.vue', () => h.tab('ArchiveMiscTab'))

import ArchiveApp from '@/pages/ArchiveApp.vue'
import { BackendAPI, logError } from '@/bridge/api'
import { useTimelineStore } from '@/stores/timelineStore'
import { blankCharacter } from '@/utils/characterItems'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>

const item = (Id: string, Title: string, TypeId: number, at: number, over: Record<string, unknown> = {}) =>
  ({ Id, Title, TypeId, TimelineId: 1, AbsoluteStart: at, AbsoluteEnd: at, Description: '', Color: null, ...over })

const ITEMS = [
  item('e1', 'The flood', 1, 100),
  item('e2', 'The fire', 1, 200),
  item('p1', 'The long winter', 2, 150, { AbsoluteEnd: 160 }),
  item('x1', 'Someone else’s', 1, 120, { TimelineId: 2 }),
]

/**
 * Arin's birth item is off the timeline: the backend leaves it out, the page rebuilds it. A fresh
 * one each time: a save writes its answer back onto the loaded character.
 */
const arin = () => ({ ...blankCharacter(1), Id: 'arin', Name: 'Arin', FirstName: 'Arin', ShowOnTimeline: false, BirthYear: 90, BirthItemId: 'arin-birth' })

let store: ReturnType<typeof useTimelineStore>
const mounted: VueWrapper[] = []

async function open(items = ITEMS) {
  history.replaceState(null, '', '?timelineId=1')
  store.loadTimelineData = vi.fn(async () => { store.items = items as any }) as any
  const w = mount(ArchiveApp, { attachTo: document.body })
  mounted.push(w)
  await flushPromises()
  return w
}

const titles = (w: VueWrapper) => w.findAll('.ar-row-title').map(b => b.text())
const row = (w: VueWrapper, title: string) => w.findAll('.ar-row').find(r => r.text().includes(title))!
const push = (action: string) => h.handlers.forEach(fn => fn({ action }))
const closeFromTitleBar = (w: VueWrapper) => (w.findComponent({ name: 'WindowTitleBar' }).props('closeHandler') as () => void)()

describe('ArchiveApp', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    store = useTimelineStore()
    vi.clearAllMocks()
    h.dirty.clear()
    h.calls.length = 0
    api.GetArchiveStories!.mockResolvedValue([])
    api.GetArchiveBooks!.mockResolvedValue([])
    api.GetArchiveMedia!.mockResolvedValue([])
    api.GetTimelineRelations!.mockResolvedValue({ Characters: [], Relations: [], Types: [] })
    api.GetMapEvents!.mockResolvedValue([])
    api.GetMaps!.mockResolvedValue([])
    api.GetTagList!.mockResolvedValue([])
    api.FocusTimelineItem!.mockResolvedValue({ status: 'ok' })
    api.DeleteItem!.mockResolvedValue({ status: 'ok' })
    api.DeleteStory!.mockResolvedValue({ status: 'ok' })
  })

  afterEach(() => {
    while (mounted.length) mounted.pop()!.unmount()
    vi.useRealTimers()
  })

  // ── The Items tab ──────────────────────────────────────────────────────────

  it('lists this timeline’s items by date, and the chips count them by kind', async () => {
    const w = await open()
    expect(titles(w)).toEqual(['The flood', 'The long winter', 'The fire'])
    const count = (label: string) => w.findAll('.ar-chip').find(c => c.text().startsWith(label))!.find('.ar-chip-count').text()
    expect(count('All')).toBe('3')
    expect(count('Events')).toBe('2')
    expect(count('Periods')).toBe('1')
    expect(count('Ages')).toBe('0')
    // A period reads as its span.
    expect(row(w, 'The long winter').find('.ar-row-date').text()).toBe('150 – 160')
    expect(w.find('.ar-error').exists()).toBe(false)
  })

  it('a chip narrows to its kind; the search says when nothing matches, an empty kind says so', async () => {
    const w = await open()
    await w.findAll('.ar-chip').find(c => c.text().startsWith('Periods'))!.trigger('click')
    expect(titles(w)).toEqual(['The long winter'])

    await w.findAll('.ar-chip').find(c => c.text().startsWith('Ages'))!.trigger('click')
    expect(w.find('.ar-empty').text()).toBe('Nothing of this kind yet.')

    await w.findAll('.ar-chip').find(c => c.text().startsWith('All'))!.trigger('click')
    await w.find('.ar-search input').setValue('zzz')
    expect(w.find('.ar-empty').text()).toBe('Nothing matches “zzz”.')
    await w.find('.ar-search input').setValue('fire')
    expect(titles(w)).toEqual(['The fire'])
  })

  it('a title or the crosshair jumps the timeline to it; the pencil opens the editor', async () => {
    const w = await open()
    await row(w, 'The fire').find('.ar-row-title').trigger('click')
    expect(api.FocusTimelineItem).toHaveBeenLastCalledWith('e2', 200)
    await row(w, 'The flood').find('[aria-label="Jump to it"]').trigger('click')
    expect(api.FocusTimelineItem).toHaveBeenLastCalledWith('e1', 100)
    await row(w, 'The flood').find('[aria-label="Edit"]').trigger('click')
    expect(api.OpenAddEditItemWindow).toHaveBeenCalledWith(1, 'e1')
  })

  it('a jump the timeline window does not answer says so in the banner', async () => {
    const w = await open()
    api.FocusTimelineItem!.mockRejectedValueOnce(new Error('no timeline window'))
    await row(w, 'The fire').find('.ar-row-title').trigger('click')
    await flushPromises()
    expect(w.find('.ar-error').text()).toBe('Could not reach the timeline window: no timeline window')
    expect(logError).toHaveBeenCalled()
  })

  // ── Hidden births and deaths ───────────────────────────────────────────────

  it('a character off the timeline still has their birth listed, marked hidden; its title opens the editor', async () => {
    api.GetTimelineRelations!.mockResolvedValue({ Characters: [arin()], Relations: [], Types: [] })
    const w = await open()
    const hidden = w.find('.ar-row--hidden')
    expect(hidden.find('.ar-pill').text()).toBe('hidden')
    expect(w.find('.ar-chip-count').text()).toBe('4')
    await hidden.find('.ar-row-title').trigger('click')
    expect(api.OpenAddEditItemWindow).toHaveBeenCalledWith(1, 'arin-birth')
    expect(api.FocusTimelineItem).not.toHaveBeenCalled()
  })

  it('Show on timeline saves the character with the switch on, from a fresh copy, then jumps', async () => {
    api.GetTimelineRelations!.mockResolvedValue({ Characters: [arin()], Relations: [], Types: [] })
    api.GetTimelineCharacters!.mockResolvedValue([{ ...arin(), Name: 'Arin the Elder' }])
    api.SaveCharacterFull!.mockImplementation(async (c: any) => ({ status: 'ok', character: c }))
    const w = await open()

    await w.find('.ar-row--hidden .ar-btn').trigger('click')
    await flushPromises()

    const [saved, , birth] = api.SaveCharacterFull!.mock.calls[0]!
    expect(saved).toMatchObject({ Id: 'arin', Name: 'Arin the Elder', ShowOnTimeline: true })
    expect(birth).toMatchObject({ Id: 'arin-birth', TypeId: 7 })
    expect(api.FocusTimelineItem).toHaveBeenCalledWith('arin-birth', expect.any(Number))
    // No longer one of the hidden: the timeline draws it now.
    expect(w.find('.ar-row--hidden').exists()).toBe(false)
  })

  it('Show on timeline for a character deleted elsewhere in the meantime says so and saves nothing', async () => {
    api.GetTimelineRelations!.mockResolvedValue({ Characters: [arin()], Relations: [], Types: [] })
    api.GetTimelineCharacters!.mockResolvedValue([])
    const w = await open()

    await w.find('.ar-row--hidden .ar-btn').trigger('click')
    await flushPromises()

    expect(w.find('.ar-error').text()).toBe('Could not show Arin on the timeline: Arin is no longer in this timeline.')
    expect(api.SaveCharacterFull).not.toHaveBeenCalled()
    // The button is live again for a retry.
    expect(w.find('.ar-row--hidden .ar-btn').attributes('disabled')).toBeUndefined()
  })

  // ── The trash ──────────────────────────────────────────────────────────────

  it('trashing takes the row off the list and into the Trash tab; restoring the last puts the tab away', async () => {
    const w = await open()
    expect(w.findAll('.ar-tab').some(t => t.text().startsWith('Trash'))).toBe(false)

    await row(w, 'The fire').find('[aria-label="Move to the trash"]').trigger('click')
    expect(titles(w)).toEqual(['The flood', 'The long winter'])
    const trashTab = w.findAll('.ar-tab').find(t => t.text().startsWith('Trash'))!
    expect(trashTab.text()).toBe('Trash 1')
    expect(api.DeleteItem).not.toHaveBeenCalled()

    await trashTab.trigger('click')
    expect(w.find('.ar-row-name').text()).toBe('The fire')
    await w.find('.ar-row .ar-btn').trigger('click')
    expect(w.findAll('.ar-tab').some(t => t.text().startsWith('Trash'))).toBe(false)
    expect(titles(w)).toEqual(['The flood', 'The long winter', 'The fire'])
  })

  it('ticking rows brings up the bulk bar, and its trash takes every ticked one', async () => {
    const w = await open()
    w.findComponent({ name: 'ArchiveMultiSwitch' }).vm.$emit('update:modelValue', true)
    await flushPromises()
    await row(w, 'The flood').find('input.ar-pick').trigger('click')
    await row(w, 'The fire').find('input.ar-pick').trigger('click')

    const bar = w.findComponent({ name: 'ArchiveBulkBar' })
    expect((bar.props('items') as { Id: string }[]).map(i => i.Id)).toEqual(['e1', 'e2'])
    bar.vm.$emit('trash')
    await flushPromises()

    expect(titles(w)).toEqual(['The long winter'])
    expect(w.findComponent({ name: 'ArchiveBulkBar' }).exists()).toBe(false)
  })

  // ── Closing ────────────────────────────────────────────────────────────────

  it('with nothing in the trash and nothing unsaved, the close just closes', async () => {
    const w = await open()
    closeFromTitleBar(w)
    expect(api.WindowClose).toHaveBeenCalledOnce()
  })

  it('the host’s close asks about the trash, naming it; Keep open keeps everything', async () => {
    const w = await open()
    await row(w, 'The fire').find('[aria-label="Move to the trash"]').trigger('click')
    push('CloseRequested')
    await flushPromises()

    const ask = w.find('.bm-panel')
    expect(ask.text()).toContain('Delete 1 item?')
    expect(ask.find('.ar-trash-list').text()).toContain('The fire')
    // Items are this timeline's own: no warning about the others.
    expect(ask.text()).not.toContain('belong to every timeline')

    await ask.find('[data-cancel]').trigger('click')
    expect(w.find('.bm-panel').exists()).toBe(false)
    expect(api.DeleteItem).not.toHaveBeenCalled()
    expect(api.WindowClose).not.toHaveBeenCalled()
  })

  it('Delete and close deletes what is in the trash, then closes', async () => {
    const w = await open()
    await row(w, 'The fire').find('[aria-label="Move to the trash"]').trigger('click')
    await row(w, 'The flood').find('[aria-label="Move to the trash"]').trigger('click')
    closeFromTitleBar(w)
    await flushPromises()
    expect(w.find('.bm-panel').text()).toContain('Delete 2 items?')

    await w.find('.bm-panel [data-primary]').trigger('click')
    await flushPromises()

    expect(api.DeleteItem!.mock.calls.map(c => c[0])).toEqual(['e2', 'e1'])
    expect(api.WindowClose).toHaveBeenCalledOnce()
  })

  it('a delete that fails stops there: the window stays open with the rest still in the trash', async () => {
    const w = await open()
    await row(w, 'The fire').find('[aria-label="Move to the trash"]').trigger('click')
    await row(w, 'The flood').find('[aria-label="Move to the trash"]').trigger('click')
    api.DeleteItem!.mockResolvedValueOnce({ status: 'ok' }).mockRejectedValueOnce(new Error('disk full'))
    closeFromTitleBar(w)
    await flushPromises()
    await w.find('.bm-panel [data-primary]').trigger('click')
    await flushPromises()

    expect(w.find('.ar-error').text()).toBe('The trash was not emptied — what is still in it was not deleted: disk full')
    expect(api.WindowClose).not.toHaveBeenCalled()
    // The first went; only the one that failed is left to delete.
    expect(w.findAll('.ar-tab').find(t => t.text().startsWith('Trash'))!.text()).toBe('Trash 1')
  })

  it('a shared kind in the trash warns that deleting it takes it out of every timeline', async () => {
    const w = await open()
    w.findComponent({ name: 'ArchiveStoriesTab' }).vm.$emit('trash', { kind: 'story', id: 's1', title: 'The saga', sub: '' })
    closeFromTitleBar(w)
    await flushPromises()

    const ask = w.find('.bm-panel')
    expect(ask.text()).toContain('Delete 1 story?')
    expect(ask.text()).toContain('belong to every timeline')
    await ask.find('[data-primary]').trigger('click')
    await flushPromises()
    expect(api.DeleteStory).toHaveBeenCalledWith('s1')
  })

  it('an open draft with unsaved changes is asked about first, then the trash', async () => {
    const w = await open()
    await row(w, 'The fire').find('[aria-label="Move to the trash"]').trigger('click')
    h.dirty.add('ArchiveStoriesTab')
    h.dirty.add('ArchiveNotesTab')
    closeFromTitleBar(w)
    await flushPromises()

    expect(w.find('.bm-panel').text()).toContain('Discard changes?')
    expect(w.find('.bm-panel').text()).toContain('The story and the note you have open have unsaved changes.')

    // Keep editing: nothing closes.
    await w.find('.bm-panel [data-cancel]').trigger('click')
    expect(w.find('.bm-panel').exists()).toBe(false)

    closeFromTitleBar(w)
    await flushPromises()
    await w.find('.bm-panel [data-primary]').trigger('click')
    await flushPromises()
    expect(w.find('.bm-panel').text()).toContain('Delete 1 item?')
    expect(api.WindowClose).not.toHaveBeenCalled()
  })

  // ── Loading ────────────────────────────────────────────────────────────────

  it('a failed load says so in the banner; the next push that rereads takes it down', async () => {
    vi.useFakeTimers()
    api.GetMaps!.mockRejectedValueOnce(new Error('database is locked'))
    const w = await open()
    expect(w.find('.ar-error').text()).toBe('Could not load the Archive: database is locked')
    expect(logError).toHaveBeenCalledWith('ArchiveApp: Could not load the Archive', expect.any(Error))

    push('ItemSaved')
    vi.advanceTimersByTime(200)
    await flushPromises()
    expect(w.find('.ar-error').exists()).toBe(false)
  })

  it('the timeline’s own load failure is shown beside the Archive’s, not over it', async () => {
    api.GetTagList!.mockRejectedValueOnce(new Error('no tags'))
    history.replaceState(null, '', '?timelineId=1')
    store.loadTimelineData = vi.fn(async () => {
      store.loadNotice = { title: 'The timeline could not be loaded', message: 'It may be damaged.' }
    }) as any
    const w = mount(ArchiveApp)
    mounted.push(w)
    await flushPromises()
    expect(w.find('.ar-error').text()).toBe('Could not load the Archive: no tags The timeline could not be loaded. It may be damaged.')
  })

  it('a burst of item pushes becomes one reread, and a push of another kind none', async () => {
    vi.useFakeTimers()
    await open()
    expect(api.GetArchiveStories).toHaveBeenCalledOnce()

    push('ItemSaved')
    push('ItemSaved')
    push('TagsChanged')
    push('StoriesChanged')
    push('NoteSaved')
    vi.advanceTimersByTime(200)
    await flushPromises()
    expect(api.GetArchiveStories).toHaveBeenCalledTimes(2)
  })

  it('closing the page stops listening, and a reread still pending never runs', async () => {
    vi.useFakeTimers()
    const w = await open()
    push('ItemSaved')
    w.unmount()
    mounted.length = 0
    vi.advanceTimersByTime(200)
    await flushPromises()
    expect(api.GetArchiveStories).toHaveBeenCalledOnce()
    // useAppTheme's subscription went with it too.
    expect(h.handlers).toHaveLength(0)
  })

  // ── Between the tabs ───────────────────────────────────────────────────────

  it('with no book yet, the Book tab’s + starts the first one', async () => {
    const w = await open()
    await w.find('.ar-tab--add').trigger('click')
    expect(h.calls).toEqual(['ArchiveBooksTab.newBook'])
    expect(w.findAll('.ar-tab--active').map(t => t.text())).toEqual(['Books'])
  })

  it('a tab pointing into another switches to it and opens the one asked for', async () => {
    const w = await open()
    w.findComponent({ name: 'ArchiveBooksTab' }).vm.$emit('open-story', 's1')
    await flushPromises()
    expect(w.findAll('.ar-tab--active').map(t => t.text())).toEqual(['Stories'])
    w.findComponent({ name: 'ArchivePlacesTab' }).vm.$emit('character', 'arin')
    await flushPromises()
    expect(w.findAll('.ar-tab--active').map(t => t.text())).toEqual(['Characters'])
    expect(h.calls).toEqual(['ArchiveStoriesTab.open s1', 'ArchiveCharactersTab.open arin'])
  })

  it('a character in the trash takes their birth item off the list with them', async () => {
    api.GetTimelineRelations!.mockResolvedValue({ Characters: [{ ...arin(), ShowOnTimeline: true }], Relations: [], Types: [] })
    const w = await open([...ITEMS, item('arin-birth', 'Birth of Arin', 7, 90)])
    expect(titles(w)).toContain('Birth of Arin')
    w.findComponent({ name: 'ArchiveCharactersTab' }).vm.$emit('trash', { kind: 'character', id: 'arin', title: 'Arin', sub: '' })
    await flushPromises()
    expect(titles(w)).not.toContain('Birth of Arin')
  })
})
