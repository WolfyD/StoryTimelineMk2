import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useTimelineStore } from '@/stores/timelineStore'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: { SetMiscSetting: vi.fn(), request: vi.fn(), send: vi.fn() },
}))

// Mock phosphor icons to avoid SVG issues in happy-dom — Proxy stubs every icon.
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
    has(_target, prop) {
      return isIconKey(prop)
    },
  })
})

import TimelineActivityStrip from '@/components/TimelineActivityStrip.vue'

describe('TimelineActivityStrip', () => {
  let pinia: ReturnType<typeof createPinia>
  let store: ReturnType<typeof useTimelineStore>

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    store = useTimelineStore()
  })

  const mountIt = (props: { openTools?: Set<string> } = {}) =>
    mount(TimelineActivityStrip, {
      props: { openTools: new Set<string>(), ...props },
      global: { plugins: [pinia], stubs: { teleport: true } },
    })

  /** The sidebar top to bottom, the empty stretch as '—'. */
  const order = (w: VueWrapper) => w.findAll('.strip-btn, .strip-spacer').map(e => e.text() || '—')
  const pinBtn = (w: VueWrapper, id: string) => w.find(`.strip-btn--nav-${id}`)

  it('starts as Timeline, Filter, the four windows, the stretch, Help and Settings; unpin everything and only the ends stay', async () => {
    const w = mountIt()
    expect(w.find('.strip-btn--nav-timeline').attributes('aria-current')).toBe('page')
    expect(order(w)).toEqual(['Timeline', 'Filter', 'Characters', 'Relations', 'Map', 'Archive', '—', 'Help', 'Settings'])
    store.railPins = { top: [], bottom: [] }
    await w.vm.$nextTick()
    expect(order(w)).toEqual(['Timeline', 'Filter', '—', 'Help', 'Settings'])
  })

  it('filter asks for its panel, is lit while the panel is out, and counts the rules that hide something', async () => {
    const w = mountIt()
    const filter = () => w.find('.strip-btn--filter')
    await filter().trigger('click')
    expect(w.emitted('run')).toEqual([['filter']])
    expect(filter().classes()).not.toContain('strip-btn--tool-active')
    expect(filter().find('.strip-count').exists()).toBe(false)
    expect(filter().attributes('aria-label')).toBe('Filter')
    expect(filter().attributes('data-tip')).toBe('Filter (F)')

    store.filterRules = [{ State: 'positive' }, { State: 'neutral' }, { State: 'negative' }] as any
    await w.setProps({ openTools: new Set(['filter']) })
    expect(filter().classes()).toContain('strip-btn--tool-active')
    expect(filter().attributes('aria-pressed')).toBe('true')
    expect(filter().find('.strip-count').text()).toBe('2')
    expect(filter().attributes('aria-label')).toBe('Filter, 2 active')
  })

  it('the pins sit in their order, the top group under Filter and the bottom group above Help; an id it does not know is skipped', () => {
    store.railPins = { top: ['characters', 'bogus', 'map'], bottom: ['panels', 'tags'] }
    const w = mountIt()
    expect(order(w)).toEqual(['Timeline', 'Filter', 'Characters', 'Map', '—', 'Panels', 'Tags', 'Help', 'Settings'])
  })

  it('a pinned button asks for its command; settings for its own', async () => {
    store.railPins = { top: ['characters', 'archive'], bottom: ['hideYears'] }
    const w = mountIt()
    for (const id of ['characters', 'archive', 'hideYears']) await pinBtn(w, id).trigger('click')
    await w.find('.strip-btn--settings').trigger('click')
    expect(w.emitted('run')).toEqual([['characters'], ['archive'], ['hideYears'], ['settings']])
  })

  it('an open window is lit and its tip says a click closes it; a view that is on is lit with its key in the tip', () => {
    store.railPins = { top: ['map', 'characters', 'panels', 'tags'], bottom: [] }
    const w = mountIt({ openTools: new Set(['map', 'panels']) })
    expect(pinBtn(w, 'map').classes()).toContain('strip-btn--tool-active')
    expect(pinBtn(w, 'map').attributes('data-tip')).toBe('Map is open — click to close it')
    expect(pinBtn(w, 'characters').classes()).not.toContain('strip-btn--tool-active')
    expect(pinBtn(w, 'characters').attributes('data-tip')).toBe('Open characters in its own window')
    expect(pinBtn(w, 'panels').classes()).toContain('strip-btn--tool-active')
    expect(pinBtn(w, 'panels').attributes('aria-pressed')).toBe('true')
    expect(pinBtn(w, 'panels').attributes('data-tip')).toBe('Panels (Shift+P)')
    expect(pinBtn(w, 'tags').attributes('aria-pressed')).toBeUndefined()
    expect(pinBtn(w, 'tags').attributes('data-tip')).toBe('Tags (T)')
  })

  it('settings and help are lit while their dialogs are up', () => {
    const w = mountIt({ openTools: new Set(['settings', 'help']) })
    expect(w.find('.strip-btn--settings').classes()).toContain('strip-btn--tool-active')
    expect(w.find('.strip-btn--about').classes()).toContain('strip-btn--tool-active')
  })

  it('a read-only window drops the pins that edit, and settings; a character window keeps a pinned Export', async () => {
    store.readOnly = true
    store.railPins = { top: ['characters', 'archive', 'tags'], bottom: ['export', 'panels'] }
    const w = mountIt()
    expect(order(w)).toEqual(['Timeline', 'Filter', 'Characters', '—', 'Panels', 'Help'])

    store.characterFocus = { Name: 'Ada' } as any
    await w.vm.$nextTick()
    expect(order(w)).toEqual(['Timeline', 'Filter', 'Characters', '—', 'Export', 'Panels', 'Help'])
  })

  it('a right-click on the sidebar asks to arrange it', async () => {
    const w = mountIt()
    await w.find('.activity-strip').trigger('contextmenu')
    expect(w.emitted('run')).toEqual([['sidebar']])
  })

  it('Help opens a menu of help, shortcuts and about; a pick asks for it and closes the menu', async () => {
    const w = mountIt()
    const about = w.find('.strip-btn--about')
    expect(w.find('.help-flyout').exists()).toBe(false)

    await about.trigger('click')
    await flushPromises()
    expect(w.findAll('.help-flyout [data-cmd]').map(r => r.attributes('data-cmd'))).toEqual(['help', 'shortcuts', 'about'])
    expect(about.classes()).toContain('on')
    expect(about.attributes('aria-expanded')).toBe('true')

    await w.find('.help-flyout [data-cmd="shortcuts"]').trigger('click')
    expect(w.emitted('run')).toEqual([['shortcuts']])
    expect(w.find('.help-flyout').exists()).toBe(false)
  })
})
