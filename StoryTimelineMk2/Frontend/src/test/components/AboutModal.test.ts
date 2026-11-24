import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async (_w: string, e: unknown) => (e instanceof Error ? e.message : String(e))),
  BackendAPI: { CheckForUpdates: vi.fn(), OpenExternalUrl: vi.fn() },
}))

import AboutModal from '@/components/AboutModal.vue'
import { BackendAPI, logError } from '@/bridge/api'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
const make = () => mount(AboutModal)
type W = ReturnType<typeof make>
const btn = (w: W, text: string) => w.findAll('button').find(b => b.text().includes(text))!
const check = async (w: W) => { await btn(w, 'Check for updates').trigger('click'); await flushPromises() }

beforeEach(() => vi.clearAllMocks())

describe('AboutModal', () => {
  it('says the running version, and links the source and licence of that version', async () => {
    const w = make()
    expect(w.find('.about-version').text()).toBe(`v${__APP_VERSION__}`)
    await btn(w, `source for v${__APP_VERSION__}`).trigger('click')
    expect(api.OpenExternalUrl).toHaveBeenLastCalledWith(`https://github.com/WolfyD/StoryTimelineMk2/tree/v${__APP_VERSION__}`)
    await btn(w, 'Licenses').trigger('click')
    await btn(w, 'GNU Affero').trigger('click')
    expect(api.OpenExternalUrl).toHaveBeenLastCalledWith(`https://github.com/WolfyD/StoryTimelineMk2/blob/v${__APP_VERSION__}/LICENSE`)
  })

  it('the Licenses tab lists what ships, grouped', async () => {
    const w = make()
    await btn(w, 'Licenses').trigger('click')
    expect(w.findAll('.lic-group-title').map(t => t.text())).toEqual(['Interface', 'Application'])
    expect(w.findAll('.lic-name').map(n => n.text())).toContain('Konva')
  })

  it('checking shows it is busy, then that nothing is newer', async () => {
    let answer!: (v: unknown) => void
    api.CheckForUpdates!.mockReturnValue(new Promise(r => { answer = r }))
    const w = make()
    await btn(w, 'Check for updates').trigger('click')
    expect(btn(w, 'Checking…').attributes('disabled')).toBeDefined()
    answer({ status: 'ok', updateAvailable: false })
    await flushPromises()
    expect(w.find('.check-result.ok').text()).toBe("You're up to date.")
  })

  it('a newer version is named, and Download opens its page', async () => {
    api.CheckForUpdates!.mockResolvedValue({ status: 'ok', updateAvailable: true, version: '9.9.9', url: 'https://x/rel' })
    const w = make()
    await check(w)
    expect(w.find('.check-result.found').text()).toContain('Version 9.9.9 is available.')
    await btn(w, 'Download').trigger('click')
    expect(api.OpenExternalUrl).toHaveBeenCalledWith('https://x/rel')
  })

  it('a check that could not reach GitHub says so and is logged, not "up to date"', async () => {
    api.CheckForUpdates!.mockResolvedValue({ status: 'error', message: 'No such host is known.' })
    const w = make()
    await check(w)
    expect(w.find('.check-result.ok').exists()).toBe(false)
    expect(w.find('.check-result.failed').text()).toBe('Could not check for updates: No such host is known.')
    expect(logError).toHaveBeenCalledWith('AboutModal: Could not check for updates', expect.any(Error))
    api.CheckForUpdates!.mockRejectedValue(new Error('timed out'))
    await check(w)
    expect(w.find('.check-result.failed').text()).toBe('Could not check for updates: timed out')
  })
})
