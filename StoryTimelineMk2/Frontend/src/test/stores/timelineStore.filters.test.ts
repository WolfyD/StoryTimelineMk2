import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    request: vi.fn(),
    send: vi.fn(),
    SaveFilterRule: vi.fn(),
    DeleteFilterRule: vi.fn(),
    GetFilterPresets: vi.fn(),
    SaveFilterPreset: vi.fn(),
    DeleteFilterPreset: vi.fn(),
    SetMiscSetting: vi.fn(),
  },
}))

import { BackendAPI, logError } from '@/bridge/api'
import { useTimelineStore } from '@/stores/timelineStore'
import type { FilterRule, FilterPreset, TimelineProject } from '@/types/models'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>

function rule(id: string, sortOrder: number, overrides: Partial<FilterRule> = {}): FilterRule {
  return { Id: id, TimelineId: 5, Dimension: 'tag', ParamsJson: '{}', Label: id, State: 'neutral', SortOrder: sortOrder, ...overrides }
}

function storeWith(rules: FilterRule[]) {
  const store = useTimelineStore()
  store.currentProject = { Id: 5 } as TimelineProject
  store.filterRules = rules
  return store
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  for (const fn of Object.values(api)) fn.mockResolvedValue(undefined)
})

describe('filter rules', () => {
  it('a state change is shown and saved', async () => {
    const store = storeWith([rule('a', 0), rule('b', 1)])
    await store.setFilterRuleState('b', 'negative')
    expect(store.filterRules.map(r => r.State)).toEqual(['neutral', 'negative'])
    expect(api.SaveFilterRule).toHaveBeenCalledWith(expect.objectContaining({ Id: 'b', State: 'negative' }))
  })

  it('a state change for a rule that is gone saves nothing', async () => {
    const store = storeWith([rule('a', 0)])
    await store.setFilterRuleState('gone', 'positive')
    expect(api.SaveFilterRule).not.toHaveBeenCalled()
  })

  it('an edited rule stays in its place; a new one goes in by sort order', async () => {
    const store = storeWith([rule('a', 0), rule('c', 2)])
    await store.upsertFilterRule(rule('c', 2, { Label: 'renamed' }))
    await store.upsertFilterRule(rule('b', 1))
    expect(store.filterRules.map(r => r.Id)).toEqual(['a', 'b', 'c'])
    expect(store.filterRules[2]!.Label).toBe('renamed')
    expect(api.SaveFilterRule).toHaveBeenCalledTimes(2)
  })

  it('a deleted rule leaves the list and the database', async () => {
    const store = storeWith([rule('a', 0), rule('b', 1)])
    await store.deleteFilterRule('a')
    expect(store.filterRules.map(r => r.Id)).toEqual(['b'])
    expect(api.DeleteFilterRule).toHaveBeenCalledWith('a')
  })

  it('clearing sets every rule neutral and saves each one', async () => {
    const store = storeWith([rule('a', 0, { State: 'positive' }), rule('b', 1, { State: 'negative' })])
    await store.clearAllFilters()
    expect(store.filterRules.every(r => r.State === 'neutral')).toBe(true)
    expect(api.SaveFilterRule).toHaveBeenCalledTimes(2)
  })

  it('clearing passes a refused save on to the caller instead of looking cleared', async () => {
    const store = storeWith([rule('a', 0, { State: 'positive' })])
    api.SaveFilterRule!.mockRejectedValue(new Error('db locked'))
    await expect(store.clearAllFilters()).rejects.toThrow('db locked')
  })
})

describe('filter settings', () => {
  it('and-mode and the open panel are kept per timeline; hidden/dimmed for the whole app', async () => {
    const store = storeWith([])
    await store.setFilterAndMode(true)
    await store.setFilterPanelOpen(false)
    await store.setFilterDisplayMode('dimmed')
    expect(api.SetMiscSetting).toHaveBeenCalledWith('filter_and_mode', '1', 5)
    expect(api.SetMiscSetting).toHaveBeenCalledWith('filter_panel_open', '0', 5)
    expect(api.SetMiscSetting).toHaveBeenCalledWith('filter_display_mode', 'dimmed', 0)
    expect(store.filterAndMode).toBe(true)
    expect(store.filterDisplayMode).toBe('dimmed')
  })
})

describe('filter presets', () => {
  const saved: FilterPreset = {
    Id: 'p1', Name: 'Battles', AndMode: 1,
    RulesJson: JSON.stringify([rule('x', 9, { TimelineId: 0, State: 'positive' }), rule('y', 4, { TimelineId: 0 })]),
  }

  it('load from the backend, and an empty answer is an empty list', async () => {
    const store = storeWith([])
    api.GetFilterPresets!.mockResolvedValue({ presets: [saved] })
    await store.loadFilterPresets()
    expect(store.filterPresets).toEqual([saved])
    api.GetFilterPresets!.mockResolvedValue(null)
    await store.loadFilterPresets()
    expect(store.filterPresets).toEqual([])
  })

  it('saving one keeps the rules without their timeline, and the and-mode', async () => {
    const store = storeWith([rule('a', 0, { State: 'positive' })])
    store.filterAndMode = true
    await store.saveFilterPreset('Mine')
    const preset = api.SaveFilterPreset!.mock.calls[0]![0] as FilterPreset
    expect(preset).toMatchObject({ Name: 'Mine', AndMode: 1 })
    expect(JSON.parse(preset.RulesJson)).toEqual([rule('a', 0, { State: 'positive', TimelineId: 0 })])
    expect(store.filterPresets).toContainEqual(preset)
  })

  it('applying one gives its rules fresh ids on this timeline, in order, and its and-mode', async () => {
    const store = storeWith([rule('old', 0)])
    store.filterPresets = [saved]
    await store.loadFilterPreset('p1')
    expect(store.filterRules.map(r => [r.Label, r.TimelineId, r.SortOrder, r.State]))
      .toEqual([['x', 5, 0, 'positive'], ['y', 5, 1, 'neutral']])
    expect(store.filterRules.map(r => r.Id)).not.toContain('x')
    expect(store.filterAndMode).toBe(true)
    expect(api.SetMiscSetting).toHaveBeenCalledWith('filter_and_mode', '1', 5)
  })

  it('applying one writes the new rules before it drops the old ones', async () => {
    const store = storeWith([rule('old', 0)])
    store.filterPresets = [saved]
    const order: string[] = []
    api.SaveFilterRule!.mockImplementation(async (r: FilterRule) => { order.push(`save ${r.Label}`) })
    api.DeleteFilterRule!.mockImplementation(async (id: string) => { order.push(`delete ${id}`) })
    await store.loadFilterPreset('p1')
    expect(order).toEqual(['save x', 'save y', 'delete old'])
  })

  it('a failed write leaves the old rules on screen and in the database', async () => {
    const store = storeWith([rule('old', 0)])
    store.filterPresets = [saved]
    api.SaveFilterRule!.mockRejectedValue(new Error('disk full'))
    await expect(store.loadFilterPreset('p1')).rejects.toThrow('disk full')
    expect(store.filterRules.map(r => r.Id)).toEqual(['old'])
    expect(api.DeleteFilterRule).not.toHaveBeenCalled()
  })

  it('one whose rules cannot be read is logged and said so, and changes nothing', async () => {
    const store = storeWith([rule('old', 0)])
    store.filterPresets = [{ ...saved, RulesJson: '[{' }]
    await store.loadFilterPreset('p1')
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('p1'), expect.any(SyntaxError))
    expect(store.loadNotice).toMatchObject({ title: 'Filter preset not applied' })
    expect(store.filterRules.map(r => r.Id)).toEqual(['old'])
    expect(api.SaveFilterRule).not.toHaveBeenCalled()
  })

  it('applying one that is gone does nothing', async () => {
    const store = storeWith([rule('old', 0)])
    await store.loadFilterPreset('nope')
    expect(api.SaveFilterRule).not.toHaveBeenCalled()
    expect(store.filterRules.map(r => r.Id)).toEqual(['old'])
  })

  it('a deleted preset leaves the list and the database', async () => {
    const store = storeWith([])
    store.filterPresets = [saved]
    await store.deleteFilterPreset('p1')
    expect(store.filterPresets).toEqual([])
    expect(api.DeleteFilterPreset).toHaveBeenCalledWith('p1')
  })
})
