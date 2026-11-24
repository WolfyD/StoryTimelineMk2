import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: {
    LoadTimelineData: vi.fn(), GetTimelineCharacters: vi.fn(), GetTimelineRelations: vi.fn(), GetMaps: vi.fn(),
    SaveCharacterFull: vi.fn(), SaveCharacterRelation: vi.fn(), SaveItem: vi.fn(), DeleteCharacter: vi.fn(), DeleteItem: vi.fn(),
    SetTimelineItemsLodMask: vi.fn(), TriggerTestAchievement: vi.fn(), ListAchievementKeys: vi.fn(),
    TriggerRandomAchievement: vi.fn(), TriggerRandomMilestone: vi.fn(), SaveCalendar: vi.fn(),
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

describe('devHelpers: where a run reads from', () => {
  it('off the timeline page the timeline comes from the query', async () => {
    useTimelineStore().currentProject = null as never
    history.replaceState(null, '', '/characters.html?timelineId=12')
    api.GetTimelineCharacters!.mockResolvedValue([])
    await stl.clearCharacters!()
    expect(api.GetTimelineCharacters).toHaveBeenCalledWith(12)
    history.replaceState(null, '', '/')
  })

  it('a cast spreads across the years the timeline already covers, or says it uses its own era', async () => {
    // Well clear of the generators' own era (900–1100), so a span that is not handed on shows.
    api.LoadTimelineData!.mockResolvedValue({ Items: [{ Year: 3000, EndYear: null }, { Year: 3100, EndYear: 3400 }] })
    await stl.createCharacters!(4)
    expect(logged('log')).toContain('spreading across years 3000 to 3400')
    const born = api.SaveCharacterFull!.mock.calls.map(([c]) => c.BirthYear as number)
    expect(Math.min(...born)).toBeGreaterThanOrEqual(3000)
    expect(logged('log')).toMatch(/✓ cast: 4 characters/)
    api.LoadTimelineData!.mockResolvedValue(null)
    await stl.createPlausibleGroup!(10)
    expect(logged('warn')).toContain('own era')
    expect(logged('log')).toMatch(/✓ group: \d+ characters/)
  })
})

describe('devHelpers: events and ties', () => {
  const person = (Id: string, BirthYear: number | null, DeathYear: number | null = null) => ({ Id, Name: Id, BirthYear, DeathYear })
  const rel = (x: string, y: string) => ({ Character1Id: x, Character2Id: y })

  it('createEvents needs a cast and a place first, and says which is missing', async () => {
    api.GetTimelineCharacters!.mockResolvedValue(null)
    await stl.createEvents!(5)
    expect(logged('error')).toContain('no characters')
    api.GetTimelineCharacters!.mockResolvedValue([person('a', 1000, 1060)])
    api.GetMaps!.mockResolvedValue([{ Locations: null }])
    await stl.createEvents!(5)
    expect(logged('error')).toContain('no places')
    expect(api.SaveItem).not.toHaveBeenCalled()
  })

  it('createEvents writes each event with who was there, and a refused one stops it', async () => {
    api.GetTimelineCharacters!.mockResolvedValue([person('a', 1000, 1060), person('b', 1010, 1070)])
    api.GetMaps!.mockResolvedValue([{ Locations: [{ Id: 'p1' }] }, { Locations: [{ Id: 'p2' }] }])
    await stl.createEvents!(5)
    expect(api.SaveItem).toHaveBeenCalledTimes(5)
    for (const [item, , cast] of api.SaveItem!.mock.calls) {
      expect(['p1', 'p2']).toContain(item.LocationId)
      expect(cast.length).toBeGreaterThan(0)
    }
    expect(logged('log')).toMatch(/✓ events: 5 across [12] of 2 places/)

    api.SaveItem!.mockReset().mockResolvedValueOnce({ status: 'error', message: 'full' })
    await expect(stl.createEvents!(5)).rejects.toThrow('SaveItem: full')
    expect(api.SaveItem).toHaveBeenCalledTimes(1)
  })

  it('connectCharacters ties two people not yet tied, and says when there are none', async () => {
    api.GetTimelineRelations!.mockResolvedValue({ Characters: [person('a', 1), person('b', 1), person('c', 1)], Relations: [rel('a', 'b')] })
    await stl.connectCharacters!()
    const [tie] = api.SaveCharacterRelation!.mock.calls[0]!
    expect([tie.Character1Id, tie.Character2Id].sort()).not.toEqual(['a', 'b'])
    expect(tie.TimelineId).toBe(7)
    expect(logged('log')).toMatch(/✓ \w is now the .+ of \w/)

    api.SaveCharacterRelation!.mockClear()
    api.GetTimelineRelations!.mockResolvedValue({ Characters: [person('a', 1), person('b', 1)], Relations: [rel('b', 'a')] })
    await stl.connectCharacters!()
    api.GetTimelineRelations!.mockResolvedValue({ Characters: [person('a', 1)], Relations: [] })
    await stl.connectCharacters!()
    expect(api.SaveCharacterRelation).not.toHaveBeenCalled()
    expect(logged('error')).toContain('found no unrelated pair')
    expect(logged('error')).toContain('fewer than two characters')
  })

  it('connectClusters joins the two biggest groups, and does nothing to one group', async () => {
    const cast = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => person(id, 1))
    // a–b–c, d–e, and f alone: the tie goes from the three to the two.
    api.GetTimelineRelations!.mockResolvedValue({ Characters: cast, Relations: [rel('a', 'b'), rel('b', 'c'), rel('d', 'e')] })
    await stl.connectClusters!()
    const [tie] = api.SaveCharacterRelation!.mock.calls[0]!
    expect(['a', 'b', 'c']).toContain(tie.Character1Id)
    expect(['d', 'e']).toContain(tie.Character2Id)
    expect(logged('log')).toContain('joined a group of 3 to one of 2')

    api.SaveCharacterRelation!.mockClear()
    api.GetTimelineRelations!.mockResolvedValue({ Characters: cast.slice(0, 2), Relations: [rel('a', 'b')] })
    await stl.connectClusters!()
    expect(api.SaveCharacterRelation).not.toHaveBeenCalled()
    expect(logged('error')).toContain('already one connected group')
  })
})

describe('devHelpers: the small ones', () => {
  it('help prints the table, and installing says so', () => {
    stl.help!()
    expect(console.table).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ call: '__stl.clearTestCast()' })]))
    expect(logged('log')).toContain('__stl loaded')
  })

  it('randomCalendar saves a whole calendar and returns its id; a refusal is said and returns nothing', async () => {
    api.SaveCalendar!.mockResolvedValue({ status: 'ok' })
    const id = await stl.randomCalendar!()
    const cal = api.SaveCalendar!.mock.calls[0]![0]
    expect(cal.Id).toBe(id)
    expect(cal.LodProfile.Id).toBe(cal.LodProfileId)
    const yd = JSON.parse(cal.YearDefinition)
    const months = Object.values(yd.month_definition) as { length: number; season: number }[]
    expect(months).toHaveLength(yd.months)
    expect(months.reduce((a, m) => a + m.length, 0)).toBe(yd.length)
    expect(Math.max(...months.map(m => m.season))).toBeLessThan(yd.seasons)
    // The month and season counts are random; the last months must still land in the last season.
    for (let n = 0; n < 40; n++) {
      await stl.randomCalendar!()
      const y = JSON.parse(api.SaveCalendar!.mock.calls.at(-1)![0].YearDefinition)
      expect(Math.max(...(Object.values(y.month_definition) as { season: number }[]).map(m => m.season))).toBe(y.seasons - 1)
    }
    expect(yd.week_definition.days).toHaveLength(yd.week_definition.length)
    expect(JSON.parse(cal.LodProfile.Profile).map((l: { formatKey: string }) => l.formatKey)).toEqual(
      ['MILLENNIA', 'CENTURIES', 'DECADES', 'YEARS', 'SEASONS', 'MONTHS', 'WEEKS', 'DAYS'])
    expect(logged('log')).toContain(`Created "${cal.Name}"`)

    api.SaveCalendar!.mockResolvedValue({ status: 'error', message: 'taken' })
    expect(await stl.randomCalendar!()).toBeUndefined()
    expect(console.error).toHaveBeenCalledWith('[__stl] randomCalendar failed:', 'taken')
  })

  it('achievement warns when nothing answers; the random ones pass straight through', async () => {
    api.TriggerTestAchievement!.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(null)
    await stl.achievement!('first_item')
    expect(logged('warn')).toBe('')
    await stl.achievement!('nope')
    expect(logged('warn')).toContain('key may not exist')
    await stl.randomAchievement!()
    await stl.randomMilestone!()
    expect(api.TriggerRandomAchievement).toHaveBeenCalledOnce()
    expect(api.TriggerRandomMilestone).toHaveBeenCalledOnce()
  })

  it('listKeys prints the keys, or warns when nothing answers', async () => {
    api.ListAchievementKeys!.mockResolvedValueOnce([{ key: 'a' }]).mockResolvedValueOnce(null)
    await stl.listKeys!()
    expect(console.table).toHaveBeenCalledWith([{ key: 'a' }])
    await stl.listKeys!()
    expect(logged('warn')).toContain('No response')
  })

  it('lodLevels lists the open timeline levels, and says when none is open', () => {
    stl.lodLevels!()
    expect(logged('error')).toContain('no timeline is open')
    useTimelineStore().lodProfile = [{ index: 3, formatKey: 'YEARS' }] as never
    stl.lodLevels!()
    expect(console.table).toHaveBeenCalledWith([{ level: 'years', index: 3 }])
  })

  it('setAllLodMask that the backend refuses does not reload or tick', async () => {
    const store = useTimelineStore()
    store.lodProfile = [{ index: 3, formatKey: 'YEARS' }] as never
    const reload = vi.spyOn(store, 'loadTimelineData').mockResolvedValue(undefined as never)
    api.SetTimelineItemsLodMask!.mockResolvedValue({ status: 'error' })
    await stl.setAllLodMask!('all')
    expect(reload).not.toHaveBeenCalled()
    expect(logged('error')).toContain('setAllLodMask failed')
    expect(logged('log')).not.toContain('✓')
  })
})
