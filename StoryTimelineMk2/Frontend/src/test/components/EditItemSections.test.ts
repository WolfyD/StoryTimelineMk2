// The item editor's four sections on their own: tags, place, characters, stories and books. The
// page test (EditItem.test.ts) drives them through the whole form; these pin each section's own
// contract — what it edits in place, what it emits, and what closePicker() answers for Esc.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { reactive } from 'vue'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    SearchTags: vi.fn(),
    OpenMapWindow: vi.fn(),
    DismissCharacterLink: vi.fn(),
    SaveCharacter: vi.fn(),
    SaveStory: vi.fn(),
    SaveBook: vi.fn(),
    SaveChapter: vi.fn(),
    SearchBooks: vi.fn(),
    GetBookChapters: vi.fn(),
  },
}))

import ItemTagsField from '@/components/ItemTagsField.vue'
import ItemPlaceSection from '@/components/ItemPlaceSection.vue'
import ItemCharactersSection from '@/components/ItemCharactersSection.vue'
import ItemReferencesSection from '@/components/ItemReferencesSection.vue'
import { BackendAPI, logError } from '@/bridge/api'
import { blankCharacter } from '@/utils/characterItems'
import type {
  Tag, MapItem, LocationItem, CharacterItem, ItemCharacterAppearance, ItemStoryRef, ItemChapterRef, Story,
} from '@/types/models'
import type { PlaceHit } from '@/utils/placeMatcher'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => { vi.clearAllMocks() })
afterEach(() => { vi.useRealTimers() })

// ── Tags ─────────────────────────────────────────────────────────────────────

describe('ItemTagsField', () => {
  function mountTags(tags: Tag[] = [], topTags: Tag[] = []) {
    const model = reactive(tags)
    const w = mount(ItemTagsField, { props: { modelValue: model, topTags } })
    return { w, model }
  }

  it('Enter adds the typed tag trimmed and lowercased, once', async () => {
    const { w, model } = mountTags([{ Id: 1, Name: 'war' }])
    const input = w.find('.tag-inline-input')
    await input.setValue('  Peace ')
    await input.trigger('keydown', { key: 'Enter' })
    await input.setValue('WAR')
    await input.trigger('keydown', { key: 'Enter' })
    expect(model.map(t => t.Name)).toEqual(['war', 'peace'])
  })

  it('offers the top tags not already on the item, and a click adds one', async () => {
    const { w, model } = mountTags([{ Id: 1, Name: 'war' }], [{ Id: 1, Name: 'war' }, { Id: 2, Name: 'love' }])
    const offered = w.findAll('.top-tags .chip-suggest')
    expect(offered.map(b => b.text())).toEqual(['+ love'])
    await offered[0]!.trigger('click')
    expect(model.map(t => t.Name)).toEqual(['war', 'love'])
    expect(w.find('.top-tags').exists()).toBe(false)
  })

  it('a failed search is reported and logged, not swallowed', async () => {
    vi.useFakeTimers()
    api.SearchTags!.mockRejectedValue(new Error('db gone'))
    const { w } = mountTags()
    await w.find('.tag-inline-input').setValue('w')
    await vi.advanceTimersByTimeAsync(250)
    expect(w.emitted('error')?.[0]?.[0]).toMatch(/Could not search the tags/)
    expect(logError).toHaveBeenCalled()
  })

  it('exposes its input for the page Tab path', () => {
    const { w } = mountTags()
    expect((w.vm as unknown as { input: HTMLInputElement }).input).toBe(w.find('.tag-inline-input').element)
  })
})

// ── Place ────────────────────────────────────────────────────────────────────

function place(id: string, mapId: string, name: string): LocationItem {
  return { Id: id, MapId: mapId, ChildMapId: null, Name: name, Description: null, X: 0.25, Y: 0.75, Color: null, FootprintW: null, MarkerStyle: null }
}
function map(id: string, name: string, locations: LocationItem[], picture: string | null = null): MapItem {
  return {
    Id: id, TimelineId: 1, Name: name, Description: null,
    PictureId: null, PicturePath: picture, PictureWidth: 300, PictureHeight: 200,
    NorthOffset: 0, CompassX: 1, CompassY: 0, CompassSize: 38,
    ScaleLength: 10, ScaleUnit: 'miles', ScaleFraction: 0.2,
    GridCols: 0, MarkerStyle: null,
    OverviewPath: null, DetailPath: null, ViewError: null,
    Locations: locations,
  }
}

describe('ItemPlaceSection', () => {
  const maps = [map('world', 'The world', [place('l-inn', 'world', 'The Bent Nail'), place('l-sea', 'world', 'The Long Sea')], 'maps/w.png')]
  const hit = (id: string, name: string) => ({ id, trail: ['The world', name] }) as unknown as PlaceHit

  function mountPlace(locationId: string | null, mentioned: PlaceHit[] = []) {
    return mount(ItemPlaceSection, { props: { locationId, expanded: true, maps, timelineId: 7, mentioned } })
  }

  it('nowhere chosen: picking a pin in the picker sets the place and closes it', async () => {
    const w = mountPlace(null)
    expect(w.text()).toContain('Nowhere in particular.')
    await w.find('.btn-secondary').trigger('click')
    const pins = w.findAll('.picker-item:not(.is-map)')
    expect(pins.map(p => p.text())).toEqual(['The Bent Nail', 'The Long Sea'])
    await w.findAll('.picker-item.is-map')[0]!.trigger('click')   // a map row picks nothing
    expect(w.emitted('update:locationId')).toBeUndefined()
    await pins[1]!.trigger('click')
    expect(w.emitted('update:locationId')?.[0]).toEqual(['l-sea'])
    expect(w.find('.picker-overlay').exists()).toBe(false)
  })

  it('a chosen place shows its trail and a crop centred on the pin', () => {
    const w = mountPlace('l-inn')
    expect(w.find('.place-step.here').text()).toBe('The Bent Nail')
    const crop = w.find('.place-crop').attributes('style')
    expect(crop).toContain('25% 75%')
    expect(crop).toContain('400% auto')
  })

  it('offers what the text names, minus the place already chosen, once each', async () => {
    const w = mountPlace('l-inn', [hit('l-inn', 'The Bent Nail'), hit('l-sea', 'The Long Sea'), hit('l-sea', 'The Long Sea')])
    const offered = w.findAll('.place-suggest .chip-suggest')
    expect(offered.map(b => b.text())).toEqual(['+ The world › The Long Sea'])
    await offered[0]!.trigger('click')
    expect(w.emitted('update:locationId')?.[0]).toEqual(['l-sea'])
  })

  it('Show on map opens the map window on the pin; a failure is reported', async () => {
    api.OpenMapWindow!.mockRejectedValue(new Error('no window'))
    const w = mountPlace('l-inn')
    await w.find('.place-actions .btn').trigger('click')
    await flushPromises()
    expect(api.OpenMapWindow).toHaveBeenCalledWith(7, 'world', 'l-inn')
    expect(w.emitted('error')?.[0]?.[0]).toMatch(/Could not open the map/)
  })

  it('closePicker says whether the picker was open', async () => {
    const w = mountPlace(null)
    const vm = w.vm as unknown as { closePicker(): boolean }
    expect(vm.closePicker()).toBe(false)
    await w.find('.btn-secondary').trigger('click')
    expect(vm.closePicker()).toBe(true)
    await flushPromises()
    expect(w.find('.picker-overlay').exists()).toBe(false)
  })
})

// ── Characters ───────────────────────────────────────────────────────────────

describe('ItemCharactersSection', () => {
  const ch = (Id: string, Name: string): CharacterItem => ({ ...blankCharacter(1), Id, Name })

  function mountChars(appearances: ItemCharacterAppearance[] = [], mentionedOnly = false) {
    const model = {
      appearances: reactive(appearances),
      characters: reactive([ch('c-ann', 'Ann Lee'), ch('c-bo', 'Bo')]),
      dismissed: reactive(new Set<string>(['c-bo'])),
    }
    const w = mount(ItemCharactersSection, {
      props: { ...model, expanded: true, itemId: 'item-1', timelineId: 3, mentionedOnly },
    })
    return { w, ...model }
  }

  it('Add links the picked character with its role, as the timeline default says, and forgets its dismissal', async () => {
    const { w, appearances, dismissed } = mountChars([], true)
    await w.find('.collapsible-body > .btn').trigger('click')
    const rows = w.findAll('.picker-item')
    expect(rows.map(r => r.text())).toEqual(['AL Ann Lee', 'B Bo'])
    await rows[1]!.trigger('click')
    await w.find('.picker-role input').setValue('rival')
    await w.find('.picker-footer .btn-primary').trigger('click')
    expect(appearances).toEqual([{ CharacterId: 'c-bo', CharacterName: 'Bo', CharacterColor: '#6366f1', Role: 'rival', MentionedOnly: true }])
    expect(dismissed.has('c-bo')).toBe(false)
    expect(w.find('.picker-overlay').exists()).toBe(false)
  })

  it('removing a character remembers the dismissal; a failed save of it is reported', async () => {
    api.DismissCharacterLink!.mockRejectedValue(new Error('locked'))
    const { w, appearances, dismissed } = mountChars([{ CharacterId: 'c-ann', CharacterName: 'Ann Lee', CharacterColor: null, Role: null, MentionedOnly: false }])
    await w.find('.char-ref .btn-icon').trigger('click')
    await flushPromises()
    expect(appearances).toEqual([])
    expect(dismissed.has('c-ann')).toBe(true)
    expect(api.DismissCharacterLink).toHaveBeenCalledWith('item-1', 'c-ann')
    expect(w.emitted('error')?.[0]?.[0]).toMatch(/Could not remember that removal/)
  })

  it('the presence switch flips Present and Mentioned', async () => {
    const { w, appearances } = mountChars([{ CharacterId: 'c-ann', CharacterName: 'Ann Lee', CharacterColor: null, Role: null, MentionedOnly: false }])
    const button = w.find('.char-presence')
    expect(button.text()).toBe('Present')
    await button.trigger('click')
    expect(appearances[0]!.MentionedOnly).toBe(true)
    expect(button.text()).toBe('Mentioned')
  })

  it('New "name" makes a character on this timeline and picks it; a refusal is reported', async () => {
    api.SaveCharacter!.mockResolvedValueOnce({ status: 'ok', character: ch('c-new', 'Cy') })
    const { w, characters } = mountChars()
    await w.find('.collapsible-body > .btn').trigger('click')
    await w.find('.picker-search').setValue('Cy')
    await w.find('.picker-new').trigger('click')
    await flushPromises()
    expect(api.SaveCharacter!.mock.calls[0]![0]).toMatchObject({ Name: 'Cy', TimelineId: 3 })
    expect(characters.map(c => c.Id)).toContain('c-new')
    expect(w.find('.picker-item.selected').text()).toContain('Cy')

    api.SaveCharacter!.mockResolvedValueOnce({ status: 'error' })
    await w.find('.picker-search').setValue('Dee')
    await w.find('.picker-new').trigger('click')
    await flushPromises()
    expect(w.emitted('error')?.[0]?.[0]).toMatch(/Could not create the character/)
  })

  it('closePicker says whether the picker was open', async () => {
    const { w } = mountChars()
    const vm = w.vm as unknown as { closePicker(): boolean }
    expect(vm.closePicker()).toBe(false)
    await w.find('.collapsible-body > .btn').trigger('click')
    expect(vm.closePicker()).toBe(true)
  })
})

// ── Stories and books ────────────────────────────────────────────────────────

describe('ItemReferencesSection', () => {
  function mountRefs(storyRefs: ItemStoryRef[] = [], stories: Story[] = [{ Id: 's1', Title: 'Dawn', Description: null }]) {
    const model = {
      storyRefs: reactive(storyRefs),
      chapterRefs: reactive<ItemChapterRef[]>([]),
      stories: reactive(stories),
    }
    const w = mount(ItemReferencesSection, { props: { ...model, expanded: true } })
    return { w, ...model }
  }
  const openStories = (w: ReturnType<typeof mountRefs>['w']) => w.find('.subsection > .btn').trigger('click')

  it('ticking a story links it, unticking unlinks it', async () => {
    const { w, storyRefs } = mountRefs()
    await openStories(w)
    const box = w.find('.story-option input')
    await box.trigger('change')
    expect(storyRefs).toEqual([{ StoryId: 's1', StoryTitle: 'Dawn' }])
    await box.trigger('change')
    expect(storyRefs).toEqual([])
  })

  it('a new title in the filter makes the story and links it; an existing title offers nothing', async () => {
    api.SaveStory!.mockResolvedValue({ status: 'ok', story: { Id: 's2', Title: 'Dusk', Description: null } })
    const { w, storyRefs, stories } = mountRefs()
    await openStories(w)
    await w.find('.story-filter').setValue('dawn')
    expect(w.find('.picker-new').exists()).toBe(false)
    await w.find('.story-filter').setValue('Dusk')
    await w.find('.story-filter').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(stories.map(s => s.Id)).toEqual(['s1', 's2'])
    expect(storyRefs).toEqual([{ StoryId: 's2', StoryTitle: 'Dusk' }])
  })

  it('search a book, pick it, pick a chapter, add it — once', async () => {
    vi.useFakeTimers()
    api.SearchBooks!.mockResolvedValue([{ Id: 'b1', Title: 'Book One', Author: null }])
    api.GetBookChapters!.mockResolvedValue([{ Id: 'ch2', BookId: 'b1', Number: 2, Title: 'Rain' }])
    const { w, chapterRefs } = mountRefs()
    await w.find('.book-search-row input').setValue('Book')
    await vi.advanceTimersByTimeAsync(300)
    await w.find('.suggestion-item').trigger('mousedown')
    await flushPromises()
    await w.find('.book-search-row select').setValue('ch2')
    await w.find('.book-search-row .field:last-child .btn').trigger('click')
    expect(chapterRefs).toEqual([{ ChapterId: 'ch2', ChapterNumber: 2, ChapterTitle: 'Rain', BookId: 'b1', BookTitle: 'Book One' }])
  })

  it('a book with chapters 1 and 4 offers chapter 5 as the next one', async () => {
    vi.useFakeTimers()
    api.SearchBooks!.mockResolvedValue([{ Id: 'b1', Title: 'Book One', Author: null }])
    api.GetBookChapters!.mockResolvedValue([
      { Id: 'c1', BookId: 'b1', Number: 1, Title: null }, { Id: 'c4', BookId: 'b1', Number: 4, Title: null },
    ])
    api.SaveChapter!.mockResolvedValue({ status: 'ok', chapter: { Id: 'c5', BookId: 'b1', Number: 5, Title: null } })
    const { w } = mountRefs()
    await w.find('.book-search-row input').setValue('Book')
    await vi.advanceTimersByTimeAsync(300)
    await w.find('.suggestion-item').trigger('mousedown')
    await flushPromises()
    const make = w.findAll('.book-search-row .btn').find(b => b.text().startsWith('+ New chapter'))!
    expect(make.text()).toBe('+ New chapter 5')
    await make.trigger('click')
    await flushPromises()
    expect(api.SaveChapter).toHaveBeenCalledWith({ Id: '', BookId: 'b1', Number: 5, Title: null })
    expect((w.find('.book-search-row select').element as HTMLSelectElement).value).toBe('c5')
  })

  it('a failed book search is reported', async () => {
    vi.useFakeTimers()
    api.SearchBooks!.mockRejectedValue(new Error('db gone'))
    const { w } = mountRefs()
    await w.find('.book-search-row input').setValue('B')
    await vi.advanceTimersByTimeAsync(300)
    expect(w.emitted('error')?.[0]?.[0]).toMatch(/Could not search the books/)
  })

  it('closePicker says whether the story list was open', async () => {
    const { w } = mountRefs()
    const vm = w.vm as unknown as { closePicker(): boolean }
    expect(vm.closePicker()).toBe(false)
    await openStories(w)
    expect(vm.closePicker()).toBe(true)
  })
})
