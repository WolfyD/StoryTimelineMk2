import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: { SaveFilterRule: vi.fn(), DeleteFilterRule: vi.fn(), request: vi.fn(), send: vi.fn() },
}))

import { BackendAPI, logError } from '@/bridge/api'
import { useTimelineStore } from '@/stores/timelineStore'
import TimelineFilterSetupModal from '@/components/TimelineFilterSetupModal.vue'
import type { FilterRule, TimelineItem, TimelineProject, LodLevel, CharacterItem } from '@/types/models'

const save = BackendAPI.SaveFilterRule as ReturnType<typeof vi.fn>

function rule(dimension: string, params: object | string, id = `r-${dimension}`): FilterRule {
  return { Id: id, TimelineId: 4, Dimension: dimension, ParamsJson: typeof params === 'string' ? params : JSON.stringify(params), Label: id, State: 'neutral', SortOrder: 0 }
}

function setup(rules: FilterRule[] = []) {
  const store = useTimelineStore()
  store.currentProject = { Id: 4 } as TimelineProject
  store.items = [{ TypeId: 1 }, { TypeId: 2 }, { TypeId: 2 }, { TypeId: 8 }] as TimelineItem[]
  store.allTimelineTags = [{ TagId: 1, TagName: 'war' }, { TagId: 2, TagName: 'love' }]
  store.allTimelineCharacters = [{ Id: 'c1', Name: 'Ann' }] as CharacterItem[]
  store.allTimelineStories = [{ StoryId: 's1', StoryTitle: 'Book One' }]
  store.allTimelineColors = ['#aa0000', '#00bb00']
  store.lodProfile = [{ index: 0, formatKey: 'MILLENNIA' }, { index: 3, formatKey: 'YEARS' }] as LodLevel[]
  store.filterRules = rules
  const w = mount(TimelineFilterSetupModal)
  return { store, w }
}

const block = (w: VueWrapper, title: string) => w.findAll('.add-block').find(b => b.find('.add-block-title').text().startsWith(title))!
const added = () => save.mock.calls.map(c => c[0] as FilterRule)
const lastAdded = () => added().at(-1)!

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  save.mockResolvedValue(undefined)
})
afterEach(() => vi.useRealTimers())

describe('TimelineFilterSetupModal: adding rules', () => {
  it('offers only the item types the timeline has, and adds one as a neutral rule at the end', async () => {
    const { w, store } = setup([rule('tag', { tagId: 9 })])
    const types = block(w, 'Item Type')
    expect(types.findAll('option').map(o => o.text())).toEqual(['Event', 'Period'])
    await types.find('select').setValue('2')
    await types.find('.add-btn').trigger('click')
    expect(lastAdded()).toMatchObject({ Dimension: 'type', ParamsJson: '{"typeId":2}', Label: 'Type: Period', State: 'neutral', SortOrder: 1, TimelineId: 4 })
    expect(store.filterRules).toHaveLength(2)
  })

  it('a type already in the filters is not offered, and the select moves to one that is', async () => {
    const { w, store } = setup()
    store.filterRules = [rule('type', { typeId: 1 })]
    await flushPromises()
    const types = block(w, 'Item Type')
    expect(types.findAll('option').map(o => o.text())).toEqual(['Period'])
    await types.find('.add-btn').trigger('click')
    expect(lastAdded().ParamsJson).toBe('{"typeId":2}')
  })

  it('tag, character and story: pick a chip, then add it; Add waits for a pick', async () => {
    const { w } = setup()
    for (const [title, chip, want] of [
      ['Tag', 'love', { Dimension: 'tag', ParamsJson: '{"tagId":2}', Label: 'Tag: love' }],
      ['Character', 'Ann', { Dimension: 'character', ParamsJson: '{"characterId":"c1"}', Label: 'Character: Ann' }],
      ['Story', 'Book One', { Dimension: 'story', ParamsJson: '{"storyId":"s1"}', Label: 'Story: Book One' }],
    ] as const) {
      const b = block(w, title)
      expect(b.find('.add-btn').attributes('disabled'), title).toBeDefined()
      await b.findAll('.picker-chip').find(c => c.text() === chip)!.trigger('click')
      await b.find('.add-btn').trigger('click')
      expect(lastAdded()).toMatchObject(want)
    }
  })

  it('a tag already added leaves the list; when none are left it says so', async () => {
    const { w } = setup([rule('tag', { tagId: 1 }, 'a'), rule('character', { characterId: 'c1' }, 'b')])
    expect(block(w, 'Tag').findAll('.picker-chip').map(c => c.text())).toEqual(['love'])
    expect(block(w, 'Character').text()).toContain('All characters already added')
  })

  it('the story block is hidden on a timeline with no stories', async () => {
    const { w, store } = setup()
    store.allTimelineStories = []
    await flushPromises()
    expect(block(w, 'Story')).toBeUndefined()
  })

  it('a keyword is trimmed, and an empty one cannot be added', async () => {
    const { w } = setup()
    const kw = block(w, 'Keyword')
    expect(kw.find('.add-btn').attributes('disabled')).toBeDefined()
    await kw.find('input').setValue('  dragon ')
    await kw.find('input').trigger('keydown', { key: 'Enter' })
    expect(lastAdded()).toMatchObject({ Dimension: 'keyword', ParamsJson: '{"query":"dragon"}', Label: 'Keyword: "dragon"' })
    expect((kw.find('input').element as HTMLInputElement).value).toBe('')
  })

  it('a rule that is already there is pointed at instead of added twice, and the note goes after 2 s', async () => {
    vi.useFakeTimers()
    const { w } = setup([rule('keyword', { query: 'dragon' }, 'kw-1')])
    const kw = block(w, 'Keyword')
    await kw.find('input').setValue('dragon')
    await kw.find('.add-btn').trigger('click')
    expect(save).not.toHaveBeenCalled()
    expect(w.emitted('already-exists')).toEqual([['kw-1']])
    expect(w.find('.dup-msg').exists()).toBe(true)
    vi.advanceTimersByTime(2000)
    await flushPromises()
    expect(w.find('.dup-msg').exists()).toBe(false)
  })

  it('importance, colour and year duplicates are caught the same way', async () => {
    const { w } = setup([
      rule('importance', { op: '>', value: 5 }, 'i'),
      rule('color', { hex: '#000000', tolerance: 10 }, 'c'),
      rule('time_range', { op: '>', year: 0 }, 't'),
    ])
    await block(w, 'Importance').find('.add-btn').trigger('click')
    await block(w, 'Item color').find('.add-btn').trigger('click')
    await block(w, 'Time').find('.add-btn').trigger('click')
    expect(w.emitted('already-exists')).toEqual([['i'], ['c'], ['t']])
    expect(save).not.toHaveBeenCalled()
  })

  it('importance and a year range are added with their labels', async () => {
    const { w } = setup()
    const imp = block(w, 'Importance')
    await imp.find('select').setValue('<')
    await imp.find('input').setValue('3')
    await imp.find('.add-btn').trigger('click')
    expect(lastAdded()).toMatchObject({ ParamsJson: '{"op":"<","value":3}', Label: 'Importance < 3' })
    const time = block(w, 'Time')
    await time.find('select').setValue('between')
    const [from, to] = time.findAll('input')
    await from!.setValue('100')
    await to!.setValue('250')
    await time.find('.add-btn').trigger('click')
    expect(lastAdded()).toMatchObject({ ParamsJson: '{"op":"between","year":100,"year2":250}', Label: 'Year 100–250' })
  })

  it('a range typed back to front is turned round instead of matching nothing', async () => {
    const { w } = setup()
    const time = block(w, 'Time')
    await time.find('select').setValue('between')
    const [from, to] = time.findAll('input')
    await from!.setValue('900')
    await to!.setValue('-50')
    await time.find('.add-btn').trigger('click')
    expect(lastAdded()).toMatchObject({ ParamsJson: '{"op":"between","year":-50,"year2":900}', Label: 'Year -50–900' })
  })

  it('an emptied number field cannot be added: it used to save a rule matching everything', async () => {
    const { w } = setup()
    for (const title of ['Importance', 'Time', 'Item color']) {
      const b = block(w, title)
      await b.find('input[type="number"]').setValue('')
      expect(b.find('.add-btn').attributes('disabled'), title).toBeDefined()
      await b.find('.add-btn').trigger('click')
    }
    expect(save).not.toHaveBeenCalled()
  })

  it("flags and LOD levels already in the filters are neither offered nor added again; when none are left the block goes", async () => {
    const { w } = setup([rule('boolean', { field: 'has_picture' }, 'b1'), rule('lod_level', { lodIndex: 0 }, 'l1')])
    expect(block(w, 'Flag').findAll('option').map(o => o.text())).toEqual(['Has tags', 'Shown in notes'])
    await block(w, 'Flag').find('.add-btn').trigger('click')
    expect(lastAdded()).toMatchObject({ ParamsJson: '{"field":"has_tags"}', Label: 'Has tags' })
    await block(w, 'Visible at').find('.add-btn').trigger('click')
    expect(lastAdded()).toMatchObject({ ParamsJson: '{"lodIndex":3}', Label: 'Visible at: YEARS' })
    await flushPromises()
    expect(block(w, 'Visible at')).toBeUndefined()
  })

  it("a colour from the timeline's palette is picked and added with its tolerance", async () => {
    const { w } = setup()
    const col = block(w, 'Item color')
    await col.findAll('.palette-swatch')[1]!.trigger('click')
    expect(col.find('.color-hex').text()).toBe('#00bb00')
    await col.find('input[type="number"]').setValue('25')
    await col.find('.add-btn').trigger('click')
    expect(lastAdded()).toMatchObject({ ParamsJson: '{"hex":"#00bb00","tolerance":25}', Label: 'Color ±25' })
  })

  it('a rule whose settings cannot be read is logged, and hides nothing from the lists', () => {
    const { w } = setup([rule('tag', '{tagId', 'broken-7')])
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('broken-7'), expect.any(SyntaxError))
    expect(block(w, 'Tag').findAll('.picker-chip')).toHaveLength(2)
  })

  it('the close button closes', async () => {
    const { w } = setup()
    await w.find('.fsetup-close').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
  })
})
