import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h } from 'vue'

// The bridge's push seam, as TimelineApp.test does it: tests fire pushes by calling the listeners.
const hostListeners = vi.hoisted(() => [] as ((m: { action: string; payload?: any }) => void)[])
vi.mock('@/bridge/api', () => ({
  BackendAPI: {
    GetAppConfig: vi.fn(),
    SaveChromeTheme: vi.fn().mockResolvedValue({ status: 'ok' }),
    SaveAppThemes: vi.fn().mockResolvedValue({ status: 'ok' }),
    onHostMessage: (l: (m: { action: string; payload?: any }) => void) => {
      hostListeners.push(l)
      return () => { hostListeners.splice(hostListeners.indexOf(l), 1) }
    },
  },
}))

import { BackendAPI } from '@/bridge/api'
import { useAppTheme, applyAppTheme, DARK_PRESET, LIGHT_PRESET, PARCHMENT_PRESET, APP_THEME_PRESETS } from '@/utils/useAppTheme'
import { wcagFailures } from './wcag'

const Page = defineComponent({ setup() { useAppTheme(); return () => h('div') } })
const appBg = () => document.documentElement.style.getPropertyValue('--app-bg')

describe('useAppTheme', () => {
  it('recolours the page when a theme is saved in any window, and lets go on unmount', async () => {
    ;(BackendAPI.GetAppConfig as ReturnType<typeof vi.fn>).mockResolvedValue({ themeInitialized: true, chromeTheme: DARK_PRESET })
    const wrapper = mount(Page)
    await flushPromises()
    expect(appBg()).toBe(DARK_PRESET.appBg)

    for (const l of hostListeners.slice()) l({ action: 'ChromeThemeChanged', payload: LIGHT_PRESET })
    expect(appBg()).toBe(LIGHT_PRESET.appBg)

    for (const l of hostListeners.slice()) l({ action: 'ItemSaved', payload: { ItemId: 'x' } })
    expect(appBg(), 'other pushes leave the theme alone').toBe(LIGHT_PRESET.appBg)

    wrapper.unmount()
    expect(hostListeners).toHaveLength(0)
  })
})

describe('APP_THEME_PRESETS', () => {
  // Dark and Light are kept as they are (rule 10); their two shortfalls are noted in D-48.
  const added = APP_THEME_PRESETS.filter(p => p.id !== 'dark' && p.id !== 'light')

  it.each(added.map(p => [p.name, p.theme] as const))('%s: text reads at 4.5 : 1 on every surface it can land on', (_name, t) => {
    expect(wcagFailures(t)).toEqual([])
  })

  it('the two defaults come first, and only the four film themes name a layout preset', () => {
    expect(APP_THEME_PRESETS.slice(0, 2).map(p => p.id)).toEqual(['dark', 'light'])
    expect(APP_THEME_PRESETS.filter(p => p.theme.layoutPresetId).map(p => p.theme.layoutPresetId))
      .toEqual(['ls_parchment', 'ls_jade', 'ls_sakura', 'ls_lagoon'])
  })

  // D-52: fonts are optional. Set, they go inline on :root; absent, the inline value is removed so the
  // stylesheet's stack applies, and --tb-font falls back to --font-ui there.
  it('Parchment puts Georgia on the title bar only; a theme without fonts leaves the stylesheet in charge', () => {
    const v = (name: string) => document.documentElement.style.getPropertyValue(name)
    applyAppTheme(PARCHMENT_PRESET)
    expect(v('--tb-font')).toContain('Georgia')
    expect(v('--font-ui'), 'the 12px UI stays in the sans').toBe('')

    applyAppTheme({ ...DARK_PRESET, appFont: 'Verdana, Geneva, sans-serif' })
    expect(v('--font-ui')).toBe('Verdana, Geneva, sans-serif')
    expect(v('--tb-font'), 'Dark names no title bar font, so Parchment’s goes').toBe('')

    applyAppTheme(DARK_PRESET)
    expect(v('--font-ui')).toBe('')
  })
})
