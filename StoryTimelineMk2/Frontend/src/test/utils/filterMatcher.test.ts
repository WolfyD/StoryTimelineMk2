import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@/bridge/api', () => ({ logError: vi.fn() }))

import { logError } from '@/bridge/api'
import { matchesRule, applyFilters, buildItemDataMap, type FilterItemData } from '@/utils/filterMatcher'
import type { FilterRule, FilterState, TimelineItem } from '@/types/models'

function item(overrides: Partial<TimelineItem> = {}): TimelineItem {
  return { Id: 'i1', TypeId: 1, Title: 'The Battle', Description: '', Content: '', AbsoluteStart: 10, AbsoluteEnd: 20, ...overrides } as TimelineItem
}

function data(overrides: Partial<FilterItemData> = {}, itemOverrides: Partial<TimelineItem> = {}): FilterItemData {
  return { item: item(itemOverrides), tagIds: [], characterIds: [], storyIds: [], hasPicture: false, ...overrides }
}

function rule(dimension: string, params: object | string, state: FilterState = 'positive', id = dimension): FilterRule {
  return { Id: id, TimelineId: 1, Dimension: dimension, ParamsJson: typeof params === 'string' ? params : JSON.stringify(params), Label: id, State: state, SortOrder: 0 }
}

beforeEach(() => vi.clearAllMocks())

describe('matchesRule, one dimension at a time', () => {
  it('type, tag, character and story match by id', () => {
    expect(matchesRule(rule('type', { typeId: 2 }), data({}, { TypeId: 2 }))).toBe(true)
    expect(matchesRule(rule('type', { typeId: 2 }), data())).toBe(false)
    expect(matchesRule(rule('tag', { tagId: 7 }), data({ tagIds: [3, 7] }))).toBe(true)
    expect(matchesRule(rule('tag', { tagId: 7 }), data({ tagIds: [3] }))).toBe(false)
    expect(matchesRule(rule('character', { characterId: 'c1' }), data({ characterIds: ['c1'] }))).toBe(true)
    expect(matchesRule(rule('story', { storyId: 's1' }), data({ storyIds: ['s2'] }))).toBe(false)
  })

  it('keyword looks in the title, description and content, ignoring case', () => {
    const k = (q: string) => rule('keyword', { query: q })
    expect(matchesRule(k('battle'), data())).toBe(true)
    expect(matchesRule(k('SWORD'), data({}, { Description: 'a sword' }))).toBe(true)
    expect(matchesRule(k('ring'), data({}, { Content: 'the Ring' }))).toBe(true)
    expect(matchesRule(k('dragon'), data())).toBe(false)
    expect(matchesRule(k(''), data()), 'an empty search matches nothing').toBe(false)
  })

  it('importance compares, and an item with none counts as 5', () => {
    const imp = (op: string, value: number) => rule('importance', { op, value })
    expect(matchesRule(imp('>', 4), data({}, { Importance: 8 }))).toBe(true)
    expect(matchesRule(imp('<', 4), data({}, { Importance: 8 }))).toBe(false)
    expect(matchesRule(imp('=', 5), data({}, { Importance: undefined }))).toBe(true)
    expect(matchesRule(imp('~', 5), data())).toBe(false)
  })

  it('time range: after, before, at and between, on an item spanning 10–20', () => {
    const t = (op: string, year: number, year2?: number) => rule('time_range', { op, year, year2 })
    expect(matchesRule(t('>', 15), data())).toBe(true)          // ends after 15
    expect(matchesRule(t('>', 20), data())).toBe(false)
    expect(matchesRule(t('<', 10), data())).toBe(false)         // starts before 10
    expect(matchesRule(t('<', 11), data())).toBe(true)
    expect(matchesRule(t('=', 20), data())).toBe(true)          // 20 is inside it
    expect(matchesRule(t('=', 21), data())).toBe(false)
    expect(matchesRule(t('between', 18, 30), data())).toBe(true) // overlaps
    expect(matchesRule(t('between', 21, 30), data())).toBe(false)
  })

  it('time range on a point item uses its start as its end', () => {
    expect(matchesRule(rule('time_range', { op: '=', year: 10 }), data({}, { AbsoluteEnd: undefined }))).toBe(true)
  })

  it('boolean: has a picture, has tags, shown in notes', () => {
    const b = (field: string) => rule('boolean', { field })
    expect(matchesRule(b('has_picture'), data({ hasPicture: true }))).toBe(true)
    expect(matchesRule(b('has_tags'), data({ tagIds: [] }))).toBe(false)
    expect(matchesRule(b('show_in_notes'), data({}, { ShowInNotes: true } as Partial<TimelineItem>))).toBe(true)
    expect(matchesRule(b('mystery'), data())).toBe(false)
  })

  it('LOD level reads the visibility mask, and no mask is every level', () => {
    const l = (lodIndex: number) => rule('lod_level', { lodIndex })
    expect(matchesRule(l(2), data({}, { LodVisibilityMask: 0b100 }))).toBe(true)
    expect(matchesRule(l(1), data({}, { LodVisibilityMask: 0b100 }))).toBe(false)
    expect(matchesRule(l(7), data({}, { LodVisibilityMask: undefined }))).toBe(true)
  })

  it('colour matches within the tolerance on every channel', () => {
    const c = (hex: string, tolerance?: number) => rule('color', { hex, tolerance })
    expect(matchesRule(c('#808080'), data({}, { Color: '#8a7680' }))).toBe(true)   // ±10 default
    expect(matchesRule(c('#808080'), data({}, { Color: '#8b8080' }))).toBe(false)
    expect(matchesRule(c('#808080', 20), data({}, { Color: '#8b8080' }))).toBe(true)
    expect(matchesRule(c('#808080'), data({}, { Color: '' })), 'an item with no colour').toBe(false)
    expect(matchesRule(c('#zzzzzz'), data({}, { Color: '#808080' }))).toBe(false)
  })

  it('an unknown dimension matches nothing', () => {
    expect(matchesRule(rule('weather', {}), data())).toBe(false)
  })

  it('a rule whose settings cannot be read matches nothing, and is logged once however often it is asked', () => {
    const broken = rule('tag', '{tagId', 'positive', 'broken-1')
    expect(matchesRule(broken, data({ tagIds: [1] }))).toBe(false)
    expect(matchesRule(broken, data({ tagIds: [1] }))).toBe(false)
    expect(logError).toHaveBeenCalledOnce()
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('broken-1'), expect.any(SyntaxError))
  })
})

describe('applyFilters', () => {
  const a = item({ Id: 'a', TypeId: 1 })
  const b = item({ Id: 'b', TypeId: 2 })
  const c = item({ Id: 'c', TypeId: 3 })
  const map = buildItemDataMap(
    [a, b, c],
    new Map([['a', [{ ItemId: 'a', TagId: 1 }]], ['b', [{ ItemId: 'b', TagId: 1 }]]]) as never,
    new Map(), new Map(), new Set(['a']),
  )
  const ids = (r: { visible: TimelineItem[]; dimmed: TimelineItem[] }) => ({ visible: r.visible.map(i => i.Id), dimmed: r.dimmed.map(i => i.Id) })

  it('with no rule switched on, everything is shown', () => {
    expect(ids(applyFilters([a, b, c], [rule('type', { typeId: 1 }, 'neutral')], false, map))).toEqual({ visible: ['a', 'b', 'c'], dimmed: [] })
  })

  it('a positive rule shows what matches and dims the rest', () => {
    expect(ids(applyFilters([a, b, c], [rule('type', { typeId: 2 })], false, map))).toEqual({ visible: ['b'], dimmed: ['a', 'c'] })
  })

  it('a negative rule dims what matches, and beats a positive one', () => {
    const rules = [rule('tag', { tagId: 1 }, 'positive', 't'), rule('boolean', { field: 'has_picture' }, 'negative', 'p')]
    expect(ids(applyFilters([a, b, c], rules, false, map))).toEqual({ visible: ['b'], dimmed: ['a', 'c'] })
    expect(ids(applyFilters([a, b, c], [rules[1]!], false, map))).toEqual({ visible: ['b', 'c'], dimmed: ['a'] })
  })

  it('OR shows what matches any positive rule; AND only what matches all', () => {
    const rules = [rule('tag', { tagId: 1 }, 'positive', 't'), rule('type', { typeId: 2 }, 'positive', 'ty')]
    expect(ids(applyFilters([a, b, c], rules, false, map)).visible).toEqual(['a', 'b'])
    expect(ids(applyFilters([a, b, c], rules, true, map)).visible).toEqual(['b'])
  })

  it('an item with no filter data is never hidden', () => {
    const stray = item({ Id: 'stray', TypeId: 9 })
    expect(ids(applyFilters([stray], [rule('type', { typeId: 1 })], false, map)).visible).toEqual(['stray'])
  })
})

describe('buildItemDataMap', () => {
  it('gathers each item\'s tags, characters, stories and whether it has a picture', () => {
    const map = buildItemDataMap(
      [item({ Id: 'a' }), item({ Id: 'b' })],
      new Map([['a', [{ TagId: 4 }, { TagId: 5 }]]]) as never,
      new Map([['a', [{ CharacterId: 'c1' }]]]) as never,
      new Map([['b', [{ StoryId: 's1' }]]]) as never,
      new Set(['b']),
    )
    expect(map.get('a')).toMatchObject({ tagIds: [4, 5], characterIds: ['c1'], storyIds: [], hasPicture: false })
    expect(map.get('b')).toMatchObject({ tagIds: [], characterIds: [], storyIds: ['s1'], hasPicture: true })
  })
})
