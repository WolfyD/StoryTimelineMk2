import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: { GetMiscSetting: vi.fn(), SetMiscSetting: vi.fn(async () => {}) },
}))

import { BackendAPI, logError } from '@/bridge/api'
import { loadShortcutOverrides, setShortcutKey, resetShortcutKeys } from '@/utils/shortcutOverrides'
import { SHORTCUTS, keysOf, remapKey, setShortcutOverrides, shortcutOverrides } from '@/utils/shortcuts'

const addItem = SHORTCUTS.find(s => s.context === 'timeline' && s.id === 'addItem')!
const stored = (value: string | null) => vi.mocked(BackendAPI.GetMiscSetting).mockResolvedValueOnce({ value } as never)

describe('shortcutOverrides', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setShortcutOverrides({})
  })

  it('loads the saved remaps app-wide, and a remap replaces the default chord', async () => {
    stored(JSON.stringify({ [remapKey(addItem)]: 'Ctrl+I' }))
    await loadShortcutOverrides()
    expect(BackendAPI.GetMiscSetting).toHaveBeenCalledWith('shortcut_overrides', 0)
    expect(keysOf(addItem)).toEqual(['Ctrl+I'])
  })

  it('nothing saved, or a saved null, means no remaps and no error', async () => {
    stored(null)
    await loadShortcutOverrides()
    vi.mocked(BackendAPI.GetMiscSetting).mockResolvedValueOnce(null as never)
    await loadShortcutOverrides()
    stored('null')
    await loadShortcutOverrides()
    // A bare string would spread into one remap per letter.
    stored('"Ctrl+I"')
    await loadShortcutOverrides()
    expect(shortcutOverrides.value).toEqual({})
    expect(logError).not.toHaveBeenCalled()
  })

  it('an unreadable saved value, or a failed read, is logged and the defaults stay', async () => {
    stored('{not json')
    await loadShortcutOverrides()
    vi.mocked(BackendAPI.GetMiscSetting).mockRejectedValueOnce(new Error('bridge down'))
    await loadShortcutOverrides()
    expect(shortcutOverrides.value).toEqual({})
    expect(logError).toHaveBeenCalledTimes(2)
    expect(logError).toHaveBeenLastCalledWith('shortcuts: saved remaps could not be read', expect.objectContaining({ message: 'bridge down' }))
  })

  it('setting a key saves the whole table; null puts it back to the default', async () => {
    const other = SHORTCUTS.find(s => s !== addItem)!
    setShortcutOverrides({ [remapKey(other)]: 'Alt+O' })
    await setShortcutKey(addItem, 'Ctrl+I')
    expect(BackendAPI.SetMiscSetting).toHaveBeenLastCalledWith('shortcut_overrides',
      JSON.stringify({ [remapKey(other)]: 'Alt+O', [remapKey(addItem)]: 'Ctrl+I' }), 0)
    expect(keysOf(addItem)).toEqual(['Ctrl+I'])

    await setShortcutKey(addItem, null)
    expect(BackendAPI.SetMiscSetting).toHaveBeenLastCalledWith('shortcut_overrides', JSON.stringify({ [remapKey(other)]: 'Alt+O' }), 0)
    expect(keysOf(addItem)).not.toEqual(['Ctrl+I'])
  })

  it('reset clears every remap and saves the empty table', async () => {
    setShortcutOverrides({ [remapKey(addItem)]: 'Ctrl+I' })
    await resetShortcutKeys()
    expect(shortcutOverrides.value).toEqual({})
    expect(BackendAPI.SetMiscSetting).toHaveBeenCalledWith('shortcut_overrides', '{}', 0)
  })
})
