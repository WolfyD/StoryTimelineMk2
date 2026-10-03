import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn().mockResolvedValue(''),
  BackendAPI: {
    GetAppConfig: vi.fn(),
    SaveChromeTheme: vi.fn(),
    SaveAppThemes: vi.fn(),
    onHostMessage: () => () => {},
  },
}))

import AppThemeModal from '@/components/AppThemeModal.vue'
import { BackendAPI } from '@/bridge/api'
import { DARK_PRESET, APP_THEME_PRESETS } from '@/utils/useAppTheme'
import { toOklch } from '@/utils/colorTheme'

// D-49: the dialog keeps a list — seven built-ins and the themes you named — and Save tells them apart.
const sakura = APP_THEME_PRESETS.find(p => p.id === 'sakura')!.theme
const jade = APP_THEME_PRESETS.find(p => p.id === 'jade')!.theme
const appBg = () => document.documentElement.style.getPropertyValue('--app-bg')

type Config = Awaited<ReturnType<typeof BackendAPI.GetAppConfig>>
let w: VueWrapper

async function open(cfg: Partial<Config> = {}) {
  vi.mocked(BackendAPI.GetAppConfig).mockResolvedValue({
    chromeTheme: sakura,
    themeInitialized: true,
    activeThemeId: 'sakura',
    themes: [{ id: 't1', name: 'Mine', theme: { ...DARK_PRESET, appAccent: '#ff0000' } }],
    ...cfg,
  } as Config)
  w = mount(AppThemeModal, { attachTo: document.body })
  await flushPromises()
  return w
}

const cards = () => w.findAll('.theme-card')
const card = (name: string) => cards().find(c => c.find('.theme-name').text() === name)!
const footerSave = () => w.find('.atm-footer .atm-btn--save')
const nameRow = () => w.find('.name-row')
async function setAccent(hex: string) {
  const row = w.findAll('.color-row').find(r => r.find('label').text() === 'Accent')!
  await row.find('input.color-text').setValue(hex)
}
/** The maker waits behind its button (D-51); `tab` picks one of its three ways in. */
async function openMaker(tab?: string) {
  expect(w.find('.tm').exists(), 'the maker is closed until asked for').toBe(false)
  await w.find('.theme-make').trigger('click')
  if (tab) await w.findAll('.tm-tabs [role="tab"]').find(b => b.text() === tab)!.trigger('click')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(BackendAPI.SaveChromeTheme).mockResolvedValue({ status: 'ok' })
  vi.mocked(BackendAPI.SaveAppThemes).mockResolvedValue({ status: 'ok' })
})
afterEach(() => w?.unmount())

describe('AppThemeModal', () => {
  it('lists the built-ins and yours, and ticks the one in use', async () => {
    await open()
    expect(cards().map(c => c.find('.theme-name').text())).toEqual([
      ...APP_THEME_PRESETS.map(p => p.name), 'Mine',
    ])
    expect(card('Sakura').find('.theme-active').exists()).toBe(true)
    expect(card('Mine').find('.theme-active').exists()).toBe(false)
  })

  it('using an untouched built-in records it as the one in use, no name asked', async () => {
    await open()
    expect(footerSave().text(), 'nothing to do until something changes').toBe('In use')
    expect(footerSave().attributes('disabled')).toBeDefined()
    await card('Jade').trigger('click')
    expect(appBg(), 'the pick previews live').toBe(jade.appBg)
    expect(footerSave().text(), 'the footer says what it does').toBe('Use Jade')
    expect(footerSave().attributes('disabled')).toBeUndefined()

    await footerSave().trigger('click')
    await flushPromises()
    expect(nameRow().exists()).toBe(false)
    expect(BackendAPI.SaveAppThemes).toHaveBeenCalledWith([expect.objectContaining({ id: 't1' })], 'jade')
    expect(BackendAPI.SaveChromeTheme).toHaveBeenCalledWith(expect.objectContaining({ appBg: jade.appBg }))
    expect(card('Jade').find('.theme-active').exists()).toBe(true)
  })

  it('a changed built-in is saved under a name of its own, so Sakura stays Sakura', async () => {
    await open()
    await setAccent('#ff0000')
    expect(footerSave().text()).toBe('Save as…')

    await footerSave().trigger('click')
    expect(nameRow().exists()).toBe(true)
    expect((nameRow().find('input').element as HTMLInputElement).value).toBe('My Sakura')
    expect(BackendAPI.SaveChromeTheme).not.toHaveBeenCalled()

    await nameRow().find('input').setValue('Sunset')
    await nameRow().find('.atm-btn--save').trigger('click')
    await flushPromises()

    const [list, active] = vi.mocked(BackendAPI.SaveAppThemes).mock.calls[0]!
    expect(list.map(t => t.name)).toEqual(['Mine', 'Sunset'])
    expect(list[1]!.theme.appAccent).toBe('#ff0000')
    expect(active).toBe(list[1]!.id)
    expect(BackendAPI.SaveChromeTheme).toHaveBeenCalledWith(expect.objectContaining({ appAccent: '#ff0000' }))
    expect(card('Sunset').find('.theme-active').exists()).toBe(true)
    expect(card('Sakura').find('.theme-active').exists()).toBe(false)
  })

  it('one of yours is updated in place', async () => {
    await open()
    await card('Mine').trigger('click')
    expect(footerSave().text()).toBe('Use Mine')
    await setAccent('#00ff00')
    expect(footerSave().text()).toBe('Save changes')
    await footerSave().trigger('click')
    await flushPromises()

    expect(nameRow().exists()).toBe(false)
    const [list, active] = vi.mocked(BackendAPI.SaveAppThemes).mock.calls[0]!
    expect(list).toHaveLength(1)
    expect(list[0]!.theme.appAccent).toBe('#00ff00')
    expect(active).toBe('t1')
  })

  it('delete asks first, then drops the theme and its tick but not the colours on screen', async () => {
    await open({ activeThemeId: 't1', chromeTheme: { ...DARK_PRESET, appAccent: '#ff0000' } })
    await card('Mine').find('[data-tip="Delete"]').trigger('click')
    expect(w.find('.confirm-msg').text()).toContain('Mine')
    expect(BackendAPI.SaveAppThemes).not.toHaveBeenCalled()

    await w.find('[data-primary]').trigger('click')
    await flushPromises()
    expect(BackendAPI.SaveAppThemes).toHaveBeenCalledWith([], null)
    expect(cards()).toHaveLength(APP_THEME_PRESETS.length)
    expect(w.findAll('.theme-active')).toHaveLength(0)
    expect(appBg()).toBe(DARK_PRESET.appBg)
  })

  it('rename writes the list on the spot', async () => {
    await open()
    await card('Mine').find('[data-tip="Rename"]').trigger('click')
    expect((nameRow().find('input').element as HTMLInputElement).value).toBe('Mine')
    await nameRow().find('input').setValue('Ours')
    await nameRow().find('input').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(BackendAPI.SaveAppThemes).toHaveBeenCalledWith([expect.objectContaining({ id: 't1', name: 'Ours' })], 'sakura')
    expect(BackendAPI.SaveChromeTheme).not.toHaveBeenCalled()
  })

  it('Cancel puts the saved theme back after a live preview', async () => {
    await open()
    await card('Jade').trigger('click')
    expect(appBg()).toBe(jade.appBg)
    await w.find('.atm-footer .atm-btn--cancel').trigger('click')
    expect(appBg()).toBe(sakura.appBg)
    expect(w.emitted('close')).toHaveLength(1)
  })

  // D-50: the maker. A roll or a build is no card's, so Save asks for a name; Keep takes the word.
  it('a feeling rolls a theme on the side you are on; Keep saves it under the word', async () => {
    await open()
    expect(document.documentElement.classList.contains('theme-fade'), 'changes fade while the dialog is open').toBe(true)
    await openMaker()
    await w.find('.tm-chip').trigger('click')
    const bg = appBg()
    expect(bg).not.toBe(sakura.appBg)
    expect(toOklch(bg).l, 'Sakura is light, so the roll stays light').toBeGreaterThan(0.9)
    expect(footerSave().text()).toBe('Save as…')
    expect(w.findAll('.theme-card.is-selected')).toHaveLength(0)

    await w.find('.tm-btn--keep').trigger('click')
    await flushPromises()
    const [list, active] = vi.mocked(BackendAPI.SaveAppThemes).mock.calls[0]!
    expect(list.map(t => t.name)).toEqual(['Mine', 'Calm'])
    expect(list[1]!.theme.appBg).toBe(bg)
    expect(active).toBe(list[1]!.id)
    expect(BackendAPI.SaveChromeTheme).toHaveBeenCalledWith(expect.objectContaining({ appBg: bg }))
    expect(card('Calm').find('.theme-active').exists()).toBe(true)

    w.unmount()
    w = undefined as unknown as VueWrapper
    expect(document.documentElement.classList.contains('theme-fade')).toBe(false)
  })

  it('five keys build a theme around them, and a half-typed key is refused', async () => {
    await open()
    await openMaker('Five colours')
    const keyInputs = w.findAll('.tm-key input.tm-text')
    await keyInputs[2]!.setValue('#c2410c')
    await w.findAll('.tm-btn').at(-1)!.trigger('click')
    expect(document.documentElement.style.getPropertyValue('--app-accent')).toBe('#c2410c')
    expect(appBg(), 'the page key was still Sakura’s').toBe(sakura.appBg)
    expect(footerSave().text()).toBe('Save as…')

    await keyInputs[0]!.setValue('#ff')
    expect(w.findAll('.tm-btn').at(-1)!.attributes('disabled')).toBeDefined()
  })

  // D-52: two font boxes. A font applies live and is saved with the theme; an emptied box is no font
  // at all (not ""), and a card that names none clears what you typed.
  it('a title bar font applies live and saves; an empty box or a card without one means the default', async () => {
    await open()
    const tbFont = () => document.documentElement.style.getPropertyValue('--tb-font')
    const box = w.findAll('.size-row').find(r => r.find('label').text() === 'Title bar')!.find('input')
    expect(box.attributes('list'), 'a datalist: suggestions and free text in one native box').toBe('atm-fonts')
    expect(tbFont(), 'Sakura names no font').toBe('')

    await box.setValue('Georgia, serif')
    expect(tbFont()).toBe('Georgia, serif')
    expect(footerSave().text()).toBe('Save as…')
    await footerSave().trigger('click')
    await nameRow().find('.atm-btn--save').trigger('click')
    await flushPromises()
    expect(BackendAPI.SaveChromeTheme).toHaveBeenCalledWith(expect.objectContaining({ tbFont: 'Georgia, serif' }))

    await box.setValue('   ')
    expect(tbFont(), 'blank is absent, so the stylesheet decides').toBe('')
    await footerSave().trigger('click')
    await flushPromises()
    expect(vi.mocked(BackendAPI.SaveChromeTheme).mock.calls.at(-1)![0]).not.toHaveProperty('tbFont', '')

    await box.setValue('Georgia, serif')
    await card('Jade').trigger('click')
    expect(tbFont(), 'Jade has no title bar font').toBe('')
    await card('Parchment').trigger('click')
    expect(tbFont()).toContain('Georgia')
  })
})
