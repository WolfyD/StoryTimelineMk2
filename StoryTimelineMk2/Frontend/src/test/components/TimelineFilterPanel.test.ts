import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: {
    SaveFilterRule: vi.fn(), DeleteFilterRule: vi.fn(), SetMiscSetting: vi.fn(),
    GetFilterPresets: vi.fn(), SaveFilterPreset: vi.fn(), DeleteFilterPreset: vi.fn(),
    request: vi.fn(), send: vi.fn(),
  },
}))

import { BackendAPI, logError } from '@/bridge/api'
import { useTimelineStore } from '@/stores/timelineStore'
import TimelineFilterPanel from '@/components/TimelineFilterPanel.vue'
import type { FilterRule, FilterState, FilterPreset, TimelineProject } from '@/types/models'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
const PRESET: FilterPreset = { Id: 'p1', Name: 'Battles', AndMode: 0, RulesJson: JSON.stringify([{ Dimension: 'tag', ParamsJson: '{}', Label: 'x', State: 'positive' }]) }

function rule(id: string, state: FilterState = 'neutral', overrides: Partial<FilterRule> = {}): FilterRule {
  return { Id: id, TimelineId: 4, Dimension: 'tag', ParamsJson: '{"tagId":1}', Label: `Tag ${id}`, State: state, SortOrder: 0, ...overrides }
}

async function setup(rules: FilterRule[] = [], props: Record<string, unknown> = {}, errorHandler = vi.fn()) {
  const store = useTimelineStore()
  store.currentProject = { Id: 4 } as TimelineProject
  store.filterRules = rules
  const w = mount(TimelineFilterPanel, { props, global: { config: { errorHandler } } })
  await flushPromises()
  return { store, w, errorHandler }
}
type W = Awaited<ReturnType<typeof setup>>['w']
const chip = (w: W, id: string) => w.findAll('.filter-chip').find(c => c.text().includes(`Tag ${id}`))!
const openPresets = (w: W) => w.find('[aria-label="Save current filter as preset"]').trigger('click')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  for (const fn of Object.values(api)) fn.mockResolvedValue(undefined)
  api.GetFilterPresets!.mockResolvedValue({ presets: [PRESET] })
})

describe('TimelineFilterPanel: chips', () => {
  it('with no rules it says how to add one, and the gear opens the setup', async () => {
    const { w } = await setup()
    expect(w.find('.fp-empty').text()).toContain('No filters defined')
    await w.find('[aria-label="Filter setup"]').trigger('click')
    expect(w.emitted('openSetup')).toHaveLength(1)
  })

  it('a click cycles a chip neutral → positive → negative → neutral, saving each step', async () => {
    const { w, store } = await setup([rule('a')])
    const states: string[] = []
    for (let i = 0; i < 3; i++) {
      await chip(w, 'a').find('.chip-body').trigger('click')
      states.push(store.filterRules[0]!.State)
    }
    expect(states).toEqual(['positive', 'negative', 'neutral'])
    expect(api.SaveFilterRule).toHaveBeenCalledTimes(3)
    expect(chip(w, 'a').classes()).not.toContain('chip--positive')
  })

  it("the X switches an active chip off, and a neutral chip has none", async () => {
    const { w, store } = await setup([rule('a', 'negative'), rule('b')])
    expect(chip(w, 'b').find('.chip-remove').exists()).toBe(false)
    expect(chip(w, 'a').classes()).toContain('chip--negative')
    await chip(w, 'a').find('.chip-remove').trigger('click')
    expect(store.filterRules.map(r => r.State)).toEqual(['neutral', 'neutral'])
    expect(api.DeleteFilterRule).not.toHaveBeenCalled()
  })

  it('while the setup is open the X deletes the rule, neutral ones too', async () => {
    const { w, store } = await setup([rule('a'), rule('b', 'positive')], { setupOpen: true })
    await chip(w, 'a').find('.chip-remove').trigger('click')
    expect(store.filterRules.map(r => r.Id)).toEqual(['b'])
    expect(api.DeleteFilterRule).toHaveBeenCalledWith('a')
  })

  it('the chip a duplicate points at flashes', async () => {
    const { w } = await setup([rule('a'), rule('b')], { flashedRuleId: 'b' })
    expect(chip(w, 'b').classes()).toContain('chip--flash')
    expect(chip(w, 'a').classes()).not.toContain('chip--flash')
  })

  it('a colour rule shows its colour; one whose settings cannot be read shows grey and is logged', async () => {
    const { w } = await setup([
      rule('a', 'neutral', { Dimension: 'color', ParamsJson: '{"hex":"#ff0000"}' }),
      rule('b', 'neutral', { Dimension: 'color', ParamsJson: '{hex' }),
    ])
    const swatch = (id: string) => (chip(w, id).find('.chip-color-swatch').element as HTMLElement).style.background
    expect(swatch('a')).toBe('#ff0000')
    expect(swatch('b')).toBe('#888888')
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('(b)'), expect.any(SyntaxError))
  })

  it('AND/OR shows only with two positive rules, and switches the mode', async () => {
    const { w, store } = await setup([rule('a', 'positive'), rule('b')])
    expect(w.find('.and-toggle').exists()).toBe(false)
    store.filterRules = [rule('a', 'positive'), rule('b', 'positive')]
    await flushPromises()
    expect(w.find('.and-toggle').text()).toBe('OR')
    await w.find('.and-toggle').trigger('click')
    expect(w.find('.and-toggle').text()).toBe('AND')
    expect(api.SetMiscSetting).toHaveBeenCalledWith('filter_and_mode', '1', 4)
  })

  it('Clear shows while any rule is on, and switches them all off', async () => {
    const { w, store } = await setup([rule('a')])
    expect(w.find('.fp-icon-btn--clear').exists()).toBe(false)
    store.filterRules = [rule('a', 'positive'), rule('b', 'negative')]
    await flushPromises()
    await w.find('.fp-icon-btn--clear').trigger('click')
    expect(store.filterRules.every(r => r.State === 'neutral')).toBe(true)
  })
})

describe('TimelineFilterPanel: presets', () => {
  it('are loaded when the panel opens, and listed', async () => {
    const { w } = await setup()
    expect(api.GetFilterPresets).toHaveBeenCalledOnce()
    await openPresets(w)
    expect(w.find('.preset-name').text()).toContain('Battles')
  })

  it('with none saved it says so', async () => {
    api.GetFilterPresets!.mockResolvedValue({ presets: [] })
    const { w } = await setup()
    await openPresets(w)
    expect(w.find('.preset-empty').exists()).toBe(true)
  })

  it('Save waits for a name, then saves under it and closes', async () => {
    const { w } = await setup([rule('a', 'positive')])
    await openPresets(w)
    expect(w.find('.preset-save-btn').attributes('disabled')).toBeDefined()
    await w.find('.preset-name-input').setValue('  Mine ')
    await w.find('.preset-name-input').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(api.SaveFilterPreset).toHaveBeenCalledWith(expect.objectContaining({ Name: 'Mine' }))
    expect(w.find('.preset-dropdown').exists()).toBe(false)
  })

  it('a save that fails is reported, and Save works again', async () => {
    const { w, errorHandler } = await setup([rule('a')])
    api.SaveFilterPreset!.mockRejectedValue(new Error('disk full'))
    await openPresets(w)
    await w.find('.preset-name-input').setValue('Mine')
    await w.find('.preset-save-btn').trigger('click')
    await flushPromises()
    expect(errorHandler).toHaveBeenCalledWith(expect.objectContaining({ message: 'disk full' }), expect.anything(), expect.anything())
    expect(w.find('.preset-save-btn').attributes('disabled'), 'not stuck on saving').toBeUndefined()
  })

  it('Escape closes the dropdown', async () => {
    const { w } = await setup()
    await openPresets(w)
    await w.find('.preset-name-input').trigger('keydown', { key: 'Escape' })
    expect(w.find('.preset-dropdown').exists()).toBe(false)
  })

  it('a click on a preset applies it and closes; the bin deletes it', async () => {
    const { w, store } = await setup([rule('old')])
    await openPresets(w)
    await w.find('.preset-del-btn').trigger('click')
    expect(api.DeleteFilterPreset).toHaveBeenCalledWith('p1')
    store.filterPresets = [PRESET]
    await flushPromises()
    await w.find('.preset-name').trigger('click')
    await flushPromises()
    expect(store.filterRules.map(r => r.Label)).toEqual(['x'])
    expect(w.find('.preset-dropdown').exists()).toBe(false)
  })
})
