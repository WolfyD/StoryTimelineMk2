import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useTimelineStore } from '@/stores/timelineStore'
import { BackendAPI } from '@/bridge/api'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    SetMiscSetting: vi.fn(),
    request: vi.fn(),
    send: vi.fn(),
  },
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

import TimelineToolbar from '@/components/TimelineToolbar.vue'

// The project's windows, this window's views, the commands that change every item, then the sidebar itself.
const ALL_ROWS = [
  'characters', 'relations', 'map', 'archive',
  'tags', 'massAdd', 'yearCalendar', 'reference', 'export', 'miniMode', 'panels',
  'hideYears', 'shiftItems', 'itemVisibility',
  'sidebar',
]
const TOGGLES = ['characters', 'relations', 'map', 'archive', 'yearCalendar', 'reference', 'miniMode', 'panels']

describe('TimelineToolbar', () => {
  let pinia: ReturnType<typeof createPinia>
  let store: ReturnType<typeof useTimelineStore>
  let w: VueWrapper | undefined

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    store = useTimelineStore()
    store.title = 'The Long Road'
    store.author = 'A. Writer'
    vi.clearAllMocks()
  })

  afterEach(() => {
    w?.unmount()
    w = undefined
  })

  // Live = in the document with a real Teleport, for focus: the teleport stub re-renders the menu
  // after it opens, and the row that had focus goes with it.
  const mountIt = (props: { openTools?: Set<string> } = {}, live = false) =>
    (w = mount(TimelineToolbar, {
      props: { openTools: new Set<string>(), ...props },
      global: { plugins: [pinia], stubs: { teleport: !live } },
      attachTo: live ? document.body : undefined,
    }))

  const rows = (w: VueWrapper) => w.findAll('.tb-menu [data-cmd]')
  const ids = (w: VueWrapper) => rows(w).map(r => r.attributes('data-cmd'))
  const row = (w: VueWrapper, id: string) => w.find(`.tb-menu [data-cmd="${id}"]`)
  const pinOf = (w: VueWrapper, id: string) => w.findAll('.tb-menu .tb-row').find(r => r.find(`[data-cmd="${id}"]`).exists())!.find('.tb-pin')

  async function openMore(w: VueWrapper) {
    await w.find('.tb-more').trigger('click')
    await flushPromises()
  }

  // ── Title ──────────────────────────────────────────────────────────────────

  it('shows the title with the author under it by default, on the full-height bar', () => {
    const w = mountIt()
    expect(w.find('.tb').classes()).toContain('tb--full')
    expect(w.find('h1').text()).toBe('The Long Road')
    expect(w.find('h2').text()).toBe('A. Writer')
    expect(w.find('.tb-mode').exists()).toBe(false)
  })

  it('HeaderMode 1 is the slim bar with the title alone, 2 the slim bar with neither', async () => {
    store.settings = { HeaderMode: 1 } as any
    const w = mountIt()
    expect(w.find('.tb').classes()).toContain('tb--compact')
    expect(w.find('h1').exists()).toBe(true)
    expect(w.find('h2').exists()).toBe(false)

    store.settings = { HeaderMode: 2 } as any
    await w.vm.$nextTick()
    expect(w.find('.tb').classes()).toContain('tb--hidden')
    expect(w.find('h1').exists()).toBe(false)
    expect(w.find('h2').exists()).toBe(false)
    expect(w.find('.tb-more').exists()).toBe(true)   // the bar stays for ⋯
  })

  it('a read-only window says so, or whose timeline it is', async () => {
    store.readOnly = true
    const w = mountIt()
    expect(w.find('.tb-mode').text()).toBe('Read only')

    store.characterFocus = { Name: 'Ada' } as any
    await w.vm.$nextTick()
    expect(w.find('.tb-mode').text()).toBe('Ada')
  })

  // ── Buttons ────────────────────────────────────────────────────────────────

  it('the bar holds ⋯ and nothing else by default: Search and New item are on the status bar', () => {
    const w = mountIt()
    expect(w.findAll('.tb button').map(b => b.classes().find(c => c.startsWith('tb-')))).toEqual(['tb-more'])
  })

  it('in reading view the bar grows the way back out, and only then', async () => {
    const plain = mountIt()
    expect(plain.find('.tb-btn--reading').exists()).toBe(false)
    plain.unmount()
    const reading = mountIt({ openTools: new Set(['miniMode']) })
    await reading.find('.tb-btn--reading').trigger('click')
    expect(reading.emitted('run')).toEqual([['miniMode']])
  })

  // ── ⋯ menu ─────────────────────────────────────────────────────────────────

  it('⋯ holds every pinnable command in its groups, and the sidebar last', async () => {
    const w = mountIt()
    expect(w.find('.tb-menu').exists()).toBe(false)
    await openMore(w)

    expect(ids(w)).toEqual(ALL_ROWS)
    expect(w.findAll('.tb-menu .popmenu-sep')).toHaveLength(3)
    expect(w.find('.tb-more').attributes('aria-expanded')).toBe('true')
    expect(row(w, 'tags').attributes('role')).toBe('menuitem')
    expect(row(w, 'tags').attributes('aria-checked')).toBeUndefined()
    expect(row(w, 'tags').find('.kbd').text()).toBe('T')
    expect(row(w, 'panels').find('.kbd').text()).toBe('Shift+P')
    expect(row(w, 'sidebar').text()).toBe('Arrange sidebar…')
  })

  it('the toggles in ⋯ say whether they are on', async () => {
    const w = mountIt({ openTools: new Set(TOGGLES) })
    await openMore(w)
    for (const id of TOGGLES) {
      expect(row(w, id).attributes('role'), id).toBe('menuitemcheckbox')
      expect(row(w, id).attributes('aria-checked'), id).toBe('true')
    }
  })

  it('…and say so when they are off', async () => {
    const w = mountIt()
    await openMore(w)
    for (const id of TOGGLES) {
      expect(row(w, id).attributes('role'), id).toBe('menuitemcheckbox')
      expect(row(w, id).attributes('aria-checked'), id).toBe('false')
    }
  })

  it('a pick asks for the command and closes the menu', async () => {
    const w = mountIt()
    await openMore(w)
    await row(w, 'shiftItems').trigger('click')

    expect(w.emitted('run')).toEqual([['shiftItems']])
    expect(w.find('.tb-menu').exists()).toBe(false)
  })

  it('a reference window keeps the windows and the views that only read; a character window can export too', async () => {
    store.readOnly = true
    const w = mountIt()
    await openMore(w)
    expect(ids(w)).toEqual(['characters', 'relations', 'map', 'miniMode', 'panels', 'sidebar'])
    expect(w.findAll('.tb-menu .popmenu-sep')).toHaveLength(2)

    store.characterFocus = { Name: 'Ada' } as any
    await w.vm.$nextTick()
    expect(ids(w)).toEqual(['characters', 'relations', 'map', 'export', 'miniMode', 'panels', 'sidebar'])
  })

  it('the page can open ⋯ itself (its keyboard shortcut)', async () => {
    const w = mountIt()
    await (w.vm as unknown as { openMenu: () => Promise<void> }).openMenu()
    await flushPromises()
    expect(ids(w)).toEqual(ALL_ROWS)
  })

  // ── Pins ───────────────────────────────────────────────────────────────────

  it('every command row has a pin; the sidebar row has none', async () => {
    const w = mountIt()
    await openMore(w)
    expect(w.findAll('.tb-menu .tb-pin')).toHaveLength(ALL_ROWS.length - 1)
    expect(pinOf(w, 'tags').attributes('aria-pressed')).toBe('false')
    expect(pinOf(w, 'tags').attributes('data-tip')).toBe('Pin to the sidebar')
  })

  it('a pin puts the command on the sidebar, saved app-wide, and leaves the menu open for the next one', async () => {
    store.railPins = { top: [], bottom: [] }   // from a bare sidebar; the defaults have Map on it already
    const w = mountIt()
    await openMore(w)
    await pinOf(w, 'map').trigger('click')
    await pinOf(w, 'tags').trigger('click')

    expect(store.railPins).toEqual({ top: ['map', 'tags'], bottom: [] })
    expect(BackendAPI.SetMiscSetting).toHaveBeenLastCalledWith('rail_pins', '{"top":["map","tags"],"bottom":[]}', 0)
    expect(w.find('.tb-menu').exists()).toBe(true)
    expect(w.emitted('run')).toBeUndefined()
    expect(pinOf(w, 'map').classes()).toContain('on')
    expect(pinOf(w, 'map').attributes('aria-pressed')).toBe('true')
    expect(pinOf(w, 'map').attributes('data-tip')).toBe('Unpin from the sidebar')

    await pinOf(w, 'map').trigger('click')
    expect(store.railPins).toEqual({ top: ['tags'], bottom: [] })
  })

  it('a pinned command shows pinned wherever it sits on the sidebar', async () => {
    store.railPins = { top: [], bottom: ['panels'] }
    const w = mountIt()
    await openMore(w)
    expect(pinOf(w, 'panels').classes()).toContain('on')
    expect(pinOf(w, 'characters').classes()).not.toContain('on')
  })

  // The menu's keyboard and its outside press come from useMenu; the toolbar is its first user.
  describe('⋯ in the document', () => {
    const menu = () => document.querySelector<HTMLElement>('.tb-menu')
    const focused = () => document.activeElement?.getAttribute('data-cmd')
    const key = (key: string) => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      return w!.vm.$nextTick()
    }

    it('the keyboard walks the rows (never the pins), wraps, and Esc hands focus back to ⋯', async () => {
      const w = mountIt({}, true)
      await openMore(w)
      expect(focused()).toBe('characters')

      await key('ArrowDown')
      expect(focused()).toBe('relations')
      await key('ArrowUp')
      await key('ArrowUp')
      expect(focused()).toBe('sidebar')
      await key('Home')
      expect(focused()).toBe('characters')
      await key('End')
      expect(focused()).toBe('sidebar')

      await key('Escape')
      expect(menu()).toBeNull()
      expect(document.activeElement).toBe(w.find('.tb-more').element)
    })

    it('an arrow in the menu does not reach the window (it would pan the timeline); other keys close it and do', async () => {
      const w = mountIt({}, true)
      await openMore(w)
      const onWindow = vi.fn()
      window.addEventListener('keydown', onWindow)
      try {
        await key('ArrowDown')
        expect(onWindow).not.toHaveBeenCalled()

        await key('n')
        expect(onWindow).toHaveBeenCalledTimes(1)
        expect(menu()).toBeNull()
      } finally {
        window.removeEventListener('keydown', onWindow)
      }
      expect(w.emitted('run')).toBeUndefined()
    })

    it('a press outside closes the menu; a click on ⋯ toggles it', async () => {
      const w = mountIt({}, true)
      await openMore(w)
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await w.vm.$nextTick()
      expect(menu()).toBeNull()

      await openMore(w)
      expect(menu()).not.toBeNull()
      await openMore(w)
      expect(menu()).toBeNull()
    })
  })
})
