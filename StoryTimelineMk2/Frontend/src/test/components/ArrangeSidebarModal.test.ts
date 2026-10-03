import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useTimelineStore } from '@/stores/timelineStore'
import { BackendAPI } from '@/bridge/api'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: { SetMiscSetting: vi.fn(), request: vi.fn(), send: vi.fn() },
}))

vi.mock('@phosphor-icons/vue', () => {
  const cache = new Map<string, object>()
  const isIconKey = (prop: string | symbol): prop is string =>
    typeof prop === 'string' && prop !== 'then' && prop !== 'default' && prop !== '__esModule'
  return new Proxy({}, {
    get(_target, prop) {
      if (!isIconKey(prop)) return undefined
      if (!cache.has(prop)) cache.set(prop, { template: '<span class="ph-icon-stub" />', name: prop })
      return cache.get(prop)
    },
    has(_target, prop) { return isIconKey(prop) },
  })
})

import ArrangeSidebarModal from '@/components/ArrangeSidebarModal.vue'

describe('ArrangeSidebarModal', () => {
  let pinia: ReturnType<typeof createPinia>
  let store: ReturnType<typeof useTimelineStore>

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    store = useTimelineStore()
    // 'bogus' is an id from some other version: never shown, and gone after the first change
    store.railPins = { top: ['characters', 'bogus', 'tags'], bottom: ['panels'] }
    vi.clearAllMocks()
  })

  const mountIt = () => mount(ArrangeSidebarModal, { global: { plugins: [pinia] } })
  const sidebar = (w: VueWrapper) => w.findAll('[aria-label="The sidebar"] .row').map(r => r.text())
  const pinRow = (w: VueWrapper, id: string) => w.find(`[data-pin="${id}"]`)
  const btn = (w: VueWrapper, id: string, label: string) => pinRow(w, id).find(`[aria-label="${label}"]`)

  it('shows the sidebar top to bottom, the fixed ends greyed, the empty stretch as a row', () => {
    const w = mountIt()
    expect(sidebar(w)).toEqual(['Timeline', 'Filter', 'Characters', 'Tags', 'the empty stretch', 'Panels', 'Help', 'Settings'])
    expect(w.findAll('.row--fixed').map(r => r.text())).toEqual(['Timeline', 'Filter', 'Help', 'Settings'])
    expect(w.findAll('[data-unpinned]').map(r => r.attributes('data-unpinned')))
      .toEqual(['relations', 'map', 'archive', 'massAdd', 'yearCalendar', 'reference', 'export', 'miniMode', 'hideYears', 'shiftItems', 'itemVisibility'])
  })

  it('the arrows move a pin a step at a time, across the stretch, and are off only at the two ends', async () => {
    const w = mountIt()
    expect(btn(w, 'characters', 'Move up').attributes('disabled')).toBeDefined()
    expect(btn(w, 'panels', 'Move down').attributes('disabled')).toBeDefined()
    expect(btn(w, 'tags', 'Move down').attributes('disabled')).toBeUndefined()
    expect(btn(w, 'panels', 'Move up').attributes('disabled')).toBeUndefined()

    await btn(w, 'tags', 'Move down').trigger('click')
    expect(store.railPins).toEqual({ top: ['characters'], bottom: ['tags', 'panels'] })
    expect(BackendAPI.SetMiscSetting).toHaveBeenLastCalledWith('rail_pins', '{"top":["characters"],"bottom":["tags","panels"]}', 0)
    await btn(w, 'panels', 'Move up').trigger('click')
    expect(store.railPins).toEqual({ top: ['characters'], bottom: ['panels', 'tags'] })
  })

  it('unpin takes a row off the sidebar and back to the ⋯-only list; Pin does the opposite, at the end of the top group', async () => {
    const w = mountIt()
    await btn(w, 'panels', 'Unpin').trigger('click')
    expect(store.railPins).toEqual({ top: ['characters', 'tags'], bottom: [] })
    expect(w.find('[data-unpinned="panels"]').exists()).toBe(true)

    await w.find('[data-unpinned="map"] button').trigger('click')
    expect(store.railPins).toEqual({ top: ['characters', 'tags', 'map'], bottom: [] })
    expect(sidebar(w)).toEqual(['Timeline', 'Filter', 'Characters', 'Tags', 'Map', 'the empty stretch', 'Help', 'Settings'])
  })

  // The runner's drag events carry no dataTransfer; the dialog keeps the dragged id itself, so these drive it the same way a mouse does.
  it('a row dragged onto another lands after it coming from above and in its place coming from below; the line says which', async () => {
    const w = mountIt()
    await pinRow(w, 'tags').trigger('dragstart')
    expect(pinRow(w, 'tags').classes()).toContain('row--dragging')
    await pinRow(w, 'panels').trigger('dragover')
    expect(pinRow(w, 'panels').classes()).toContain('drop--after')
    await pinRow(w, 'panels').trigger('drop')
    expect(store.railPins).toEqual({ top: ['characters'], bottom: ['panels', 'tags'] })
    expect(pinRow(w, 'tags').classes()).not.toContain('row--dragging')

    await pinRow(w, 'panels').trigger('dragstart')
    await pinRow(w, 'characters').trigger('dragover')
    expect(pinRow(w, 'characters').classes()).toContain('drop--before')
    await pinRow(w, 'characters').trigger('drop')
    expect(store.railPins).toEqual({ top: ['panels', 'characters'], bottom: ['tags'] })
  })

  it('a drop on the stretch changes groups; under Filter is the head of the sidebar and Settings its foot', async () => {
    const w = mountIt()
    const row = (text: string) => w.findAll('[aria-label="The sidebar"] .row').find(r => r.text() === text)!
    await pinRow(w, 'characters').trigger('dragstart')
    await row('the empty stretch').trigger('dragover')
    await row('the empty stretch').trigger('drop')
    expect(store.railPins).toEqual({ top: ['tags'], bottom: ['characters', 'panels'] })

    await pinRow(w, 'panels').trigger('dragstart')
    await row('Filter').trigger('dragover')
    expect(row('Filter').classes()).toContain('drop--after')
    await row('Filter').trigger('drop')
    expect(store.railPins).toEqual({ top: ['panels', 'tags'], bottom: ['characters'] })

    await pinRow(w, 'tags').trigger('dragstart')
    await row('Settings').trigger('dragover')
    expect(row('Settings').classes()).toContain('drop--before')
    await row('Settings').trigger('drop')
    expect(store.railPins).toEqual({ top: ['panels'], bottom: ['characters', 'tags'] })
  })

  it('a ⋯-only row dragged onto the sidebar is pinned where it lands; a pin dragged onto the ⋯-only list comes off', async () => {
    const w = mountIt()
    await w.find('[data-unpinned="map"]').trigger('dragstart')
    await pinRow(w, 'tags').trigger('dragover')
    expect(pinRow(w, 'tags').classes()).toContain('drop--before')
    await pinRow(w, 'tags').trigger('drop')
    expect(store.railPins).toEqual({ top: ['characters', 'map', 'tags'], bottom: ['panels'] })

    const off = () => w.find('[aria-label="Only in the ⋯ menu"]')
    await pinRow(w, 'panels').trigger('dragstart')
    await off().trigger('dragover')
    expect(off().classes()).toContain('rail--catch')
    await off().trigger('drop')
    expect(store.railPins).toEqual({ top: ['characters', 'map', 'tags'], bottom: [] })
    expect(off().classes()).not.toContain('rail--catch')
  })

  it('with everything pinned the ⋯-only list goes; Close closes', async () => {
    store.railPins = { top: ['characters', 'relations', 'map', 'archive', 'tags', 'massAdd', 'yearCalendar', 'reference', 'export', 'miniMode', 'panels', 'hideYears', 'shiftItems', 'itemVisibility'], bottom: [] }
    const w = mountIt()
    expect(w.find('[aria-label="Only in the ⋯ menu"]').exists()).toBe(false)
    await w.find('[data-cancel]').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
  })
})
