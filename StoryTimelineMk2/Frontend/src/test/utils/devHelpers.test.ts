import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: {
    LoadTimelineData: vi.fn(), GetTimelineCharacters: vi.fn(), GetTimelineRelations: vi.fn(), GetMaps: vi.fn(),
    SaveCharacterFull: vi.fn(), SaveCharacterRelation: vi.fn(), SaveItem: vi.fn(), DeleteCharacter: vi.fn(), DeleteItem: vi.fn(),
    SetTimelineItemsLodMask: vi.fn(), TriggerTestAchievement: vi.fn(), ListAchievementKeys: vi.fn(),
  },
}))

import { installDevHelpers } from '@/utils/devHelpers'
import { BackendAPI } from '@/bridge/api'
import { useTimelineStore } from '@/stores/timelineStore'
import { TEST_MARK } from '@/utils/devCast'
import type { TimelineProject } from '@/types/models'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
type Stl = Record<string, (...a: unknown[]) => Promise<unknown>>
let stl: Stl
const OK = { status: 'ok' }

beforeEach(() => {
  vi.clearAllMocks()
  for (const k of ['log', 'warn', 'error', 'table', 'group', 'groupEnd'] as const) vi.spyOn(console, k).mockImplementation(() => {})
  setActivePinia(createPinia())
  useTimelineStore().currentProject = { Id: 7 } as TimelineProject
  for (const k of ['SaveCharacterFull', 'SaveCharacterRelation', 'SaveItem', 'DeleteCharacter', 'DeleteItem']) api[k]!.mockResolvedValue(OK)
  api.LoadTimelineData!.mockResolvedValue({ Items: [] })
  installDevHelpers()
  stl = (window as unknown as { __stl: Stl }).__stl
})

const logged = (k: 'log' | 'warn' | 'error') => (console[k] as ReturnType<typeof vi.fn>).mock.calls.map(c => String(c[0])).join('\n')

describe('devHelpers: the writes say whether they landed', () => {
  it('a generated cast is written, characters before relations, and said', async () => {
    await stl.createFamily!(6)
    expect(api.SaveCharacterFull!.mock.calls.length).toBe(6)
    expect(api.SaveCharacterRelation).toHaveBeenCalled()
    expect(Math.max(...api.SaveCharacterFull!.mock.invocationCallOrder)).toBeLessThan(Math.min(...api.SaveCharacterRelation!.mock.invocationCallOrder))
    expect(logged('log')).toMatch(/✓ family: 6 characters/)
  })

  it('a refused save stops it, and no tick is printed', async () => {
    api.SaveCharacterFull!.mockResolvedValueOnce(OK).mockResolvedValueOnce({ status: 'error', message: 'locked' })
    await expect(stl.createFamily!(6)).rejects.toThrow('SaveCharacterFull: locked')
    expect(api.SaveCharacterFull).toHaveBeenCalledTimes(2)
    expect(api.SaveCharacterRelation).not.toHaveBeenCalled()
    expect(logged('log')).not.toContain('✓')
  })

  it('a refused delete stops the clear-out too', async () => {
    api.GetTimelineCharacters!.mockResolvedValue([{ Id: 'a', Notes: TEST_MARK }, { Id: 'b', Notes: TEST_MARK }])
    api.DeleteCharacter!.mockResolvedValue({ status: 'error', message: 'busy' })
    await expect(stl.clearTestCast!()).rejects.toThrow('DeleteCharacter: busy')
    expect(api.DeleteCharacter).toHaveBeenCalledTimes(1)
  })
})

describe('devHelpers: the destructive ones are guarded', () => {
  it('clearTestCast takes only what the generators made, the events first', async () => {
    api.GetTimelineCharacters!.mockResolvedValue([{ Id: 'gen', Notes: `x ${TEST_MARK}` }, { Id: 'real', Notes: 'mine' }, { Id: 'blank', Notes: null }])
    api.LoadTimelineData!.mockResolvedValue({ Items: [{ Id: 'ev', ItemNotes: TEST_MARK }, { Id: 'keep', ItemNotes: '' }] })
    await stl.clearTestCast!()
    expect(api.DeleteItem!.mock.calls).toEqual([['ev']])
    expect(api.DeleteCharacter!.mock.calls).toEqual([['gen']])
    expect(api.DeleteItem!.mock.invocationCallOrder[0]).toBeLessThan(api.DeleteCharacter!.mock.invocationCallOrder[0]!)
  })

  it('clearTestCast with nothing generated deletes nothing', async () => {
    api.GetTimelineCharacters!.mockResolvedValue([{ Id: 'real', Notes: '' }])
    await stl.clearTestCast!()
    expect(api.DeleteCharacter).not.toHaveBeenCalled()
    expect(logged('warn')).toContain('nothing generated')
  })

  it('clearCharacters runs only with the count passed back', async () => {
    api.GetTimelineCharacters!.mockResolvedValue([{ Id: 'a' }, { Id: 'b' }])
    await stl.clearCharacters!()
    await stl.clearCharacters!(3)
    expect(api.DeleteCharacter).not.toHaveBeenCalled()
    expect(logged('warn')).toContain('__stl.clearCharacters(2)')
    await stl.clearCharacters!(2)
    expect(api.DeleteCharacter!.mock.calls).toEqual([['a'], ['b']])
  })

  it('with no timeline open nothing runs', async () => {
    useTimelineStore().currentProject = null as never
    await stl.clearCharacters!(0)
    await stl.createCharacters!(5)
    expect(api.GetTimelineCharacters).not.toHaveBeenCalled()
    expect(api.SaveCharacterFull).not.toHaveBeenCalled()
    expect(logged('error')).toContain('no timeline is open')
  })
})

describe('devHelpers: setAllLodMask', () => {
  beforeEach(() => {
    useTimelineStore().lodProfile = [{ index: 2, formatKey: 'DECADES' }, { index: 3, formatKey: 'YEARS' }, { index: 5, formatKey: 'MONTHS' }] as never
    api.SetTimelineItemsLodMask!.mockResolvedValue({ status: 'ok', affected: 4 })
    vi.spyOn(useTimelineStore(), 'loadTimelineData').mockResolvedValue(undefined as never)
  })

  it('turns level names, or their starts, into the bit mask', async () => {
    await stl.setAllLodMask!(['year', 'MON'])
    expect(api.SetTimelineItemsLodMask).toHaveBeenLastCalledWith(7, (1 << 3) | (1 << 5))
    await stl.setAllLodMask!('all')
    expect(api.SetTimelineItemsLodMask).toHaveBeenLastCalledWith(7, (1 << 2) | (1 << 3) | (1 << 5))
  })

  it('an unknown level or a bare string writes nothing', async () => {
    await stl.setAllLodMask!(['eons'])
    await stl.setAllLodMask!('years')
    expect(api.SetTimelineItemsLodMask).not.toHaveBeenCalled()
    expect(logged('error')).toContain('unknown LOD level "eons"')
  })
})
