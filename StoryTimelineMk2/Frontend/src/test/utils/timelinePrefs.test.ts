import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: { GetMiscSetting: vi.fn(), SetMiscSetting: vi.fn() },
}))

import { BackendAPI, logError } from '@/bridge/api'
import {
  DEFAULT_SWATCHES, ALL_LODS_MASK, DEFAULT_TRAIL_PERCENT,
  loadSwatches, saveSwatches, loadDefaultLodMask, saveDefaultLodMask,
  loadDefaultMentionedOnly, saveDefaultMentionedOnly, loadMapDescentFade, saveMapDescentFade,
  loadMapFlight, loadMapMovementStyle, loadMapTrailLength, saveMapTrailLength,
  loadMapRoadsShown, loadMapPlacesShow, loadMapCastView, saveMapCastView,
  loadGroupColours, saveGroupColours, lodLevelLabel, lodMaskSummary,
} from '@/utils/timelinePrefs'
import type { LodLevel } from '@/types/models'

const get = BackendAPI.GetMiscSetting as ReturnType<typeof vi.fn>
const set = BackendAPI.SetMiscSetting as ReturnType<typeof vi.fn>
const stored = (value: string | null) => get.mockResolvedValue(value == null ? null : { value })

beforeEach(() => vi.clearAllMocks())

describe('a preference that cannot be read', () => {
  it('falls back to its default, and the failure goes to the log', async () => {
    get.mockRejectedValue(new Error('db locked'))
    expect(await loadSwatches(1)).toEqual(DEFAULT_SWATCHES)
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('color_swatches'), expect.any(Error))
  })

  it('is asked for under its own timeline', async () => {
    stored(null)
    await loadMapFlight(7)
    expect(get).toHaveBeenCalledWith('map_flight', 7)
  })
})

describe('colour swatches', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => `#0000${String(i).padStart(2, '0')}`)

  it('are the defaults until set, then what was saved', async () => {
    stored(null)
    expect(await loadSwatches(1)).toEqual(DEFAULT_SWATCHES)
    stored(JSON.stringify(twelve))
    expect(await loadSwatches(1)).toEqual(twelve)
    expect(logError).not.toHaveBeenCalled()
  })

  it.each([
    ['the wrong count', JSON.stringify(twelve.slice(1))],
    ['a colour that is not hex', JSON.stringify([...twelve.slice(1), 'red'])],
    ['text that is not JSON', '[#fff'],
  ])('with %s are logged and replaced by the defaults', async (_what, raw) => {
    stored(raw)
    expect(await loadSwatches(1)).toEqual(DEFAULT_SWATCHES)
    expect(logError).toHaveBeenCalledOnce()
  })

  it('save as JSON under the timeline', async () => {
    await saveSwatches(3, twelve)
    expect(set).toHaveBeenCalledWith('color_swatches', JSON.stringify(twelve), 3)
  })
})

describe('the default LOD mask', () => {
  it('is every level until set', async () => {
    stored(null)
    expect(await loadDefaultLodMask(1)).toBe(ALL_LODS_MASK)
  })

  it('reads back what was saved, zero included', async () => {
    await saveDefaultLodMask(1, 0)
    expect(set).toHaveBeenCalledWith('default_lod_mask', '0', 1)
    stored('0')
    expect(await loadDefaultLodMask(1)).toBe(0)
  })

  it.each(['-1', '2.5', 'all'])('ignores and logs %s', async (raw) => {
    stored(raw)
    expect(await loadDefaultLodMask(1)).toBe(ALL_LODS_MASK)
    expect(logError).toHaveBeenCalledOnce()
  })
})

describe('switches stored as 1/0', () => {
  it('mentioned-only is off unless a 1 was stored', async () => {
    for (const [raw, want] of [[null, false], ['0', false], ['1', true], ['yes', false]] as const) {
      stored(raw)
      expect(await loadDefaultMentionedOnly(1)).toBe(want)
    }
    await saveDefaultMentionedOnly(1, true)
    expect(set).toHaveBeenCalledWith('appearance_default_mentioned_only', '1', 1)
  })

  it('the descent fade is on unless a 0 was stored', async () => {
    for (const [raw, want] of [[null, true], ['1', true], ['0', false]] as const) {
      stored(raw)
      expect(await loadMapDescentFade(1)).toBe(want)
    }
    await saveMapDescentFade(1, false)
    expect(set).toHaveBeenCalledWith('map_descent_fade', '0', 1)
  })
})

describe('map choices from a fixed list', () => {
  it('flight keeps full and cut, anything else is ends', async () => {
    for (const [raw, want] of [['full', 'full'], ['cut', 'cut'], ['ends', 'ends'], [null, 'ends'], ['fly', 'ends']] as const) {
      stored(raw)
      expect(await loadMapFlight(1)).toBe(want)
    }
  })

  it('movement keeps the four styles, anything else glides', async () => {
    for (const s of ['glide', 'trail', 'flow', 'comet']) {
      stored(s)
      expect(await loadMapMovementStyle(1)).toBe(s)
    }
    stored('teleport')
    expect(await loadMapMovementStyle(1)).toBe('glide')
  })

  it('roads shown keeps the offered counts, anything else is every road', async () => {
    for (const [raw, want] of [['25', 25], ['50', 50], ['7', 0], [null, 0], ['x', 0]] as const) {
      stored(raw)
      expect(await loadMapRoadsShown(1)).toBe(want)
    }
  })

  it('places show time unless flow was stored', async () => {
    stored('flow')
    expect(await loadMapPlacesShow(1)).toBe('flow')
    stored('size')
    expect(await loadMapPlacesShow(1)).toBe('time')
  })
})

describe('the trail length', () => {
  it('is the default until set, then what was saved', async () => {
    stored(null)
    expect(await loadMapTrailLength(1)).toBe(DEFAULT_TRAIL_PERCENT)
    stored('0')
    expect(await loadMapTrailLength(1)).toBe(0)
  })

  it('logs and ignores a stored value outside 0–100', async () => {
    stored('500')
    expect(await loadMapTrailLength(1)).toBe(DEFAULT_TRAIL_PERCENT)
    expect(logError).toHaveBeenCalledOnce()
  })

  it.each([[500, '100'], [-3, '0'], [33.6, '34'], [Number.NaN, String(DEFAULT_TRAIL_PERCENT)]])(
    'is clamped on the way in: %s is saved as %s', async (typed, saved) => {
      await saveMapTrailLength(1, typed)
      expect(set).toHaveBeenCalledWith('map_trail_length', saved, 1)
    })
})

describe("the cast window's view", () => {
  it('round-trips its search and its folded groups', async () => {
    const view = { query: 'frodo', closed: ['Shire', 'Mordor'] }
    await saveMapCastView(2, view)
    expect(set).toHaveBeenCalledWith('map_cast_view', JSON.stringify(view), 2)
    stored(set.mock.calls[0]![1])
    expect(await loadMapCastView(2)).toEqual(view)
  })

  it('is empty until set', async () => {
    stored(null)
    expect(await loadMapCastView(2)).toEqual({ query: '', closed: [] })
    expect(logError).not.toHaveBeenCalled()
  })

  it.each([
    ['no search', JSON.stringify({ closed: [] })],
    ['a folded group that is not a name', JSON.stringify({ query: '', closed: [1] })],
    ['text that is not JSON', '{query'],
  ])('with %s is logged and starts empty', async (_what, raw) => {
    stored(raw)
    expect(await loadMapCastView(2)).toEqual({ query: '', closed: [] })
    expect(logError).toHaveBeenCalledOnce()
  })
})

describe('group colours', () => {
  it('round-trip by group name', async () => {
    const colours = { Hobbits: '#88aa44', Orcs: '#663322' }
    await saveGroupColours(1, colours)
    stored(set.mock.calls[0]![1])
    expect(await loadGroupColours(1)).toEqual(colours)
  })

  it.each([
    ['a list', JSON.stringify(['#ffffff'])],
    ['a colour that is not hex', JSON.stringify({ Elves: 'gold' })],
    ['text that is not JSON', '{'],
  ])('stored as %s are logged and dropped', async (_what, raw) => {
    stored(raw)
    expect(await loadGroupColours(1)).toEqual({})
    expect(logError).toHaveBeenCalledOnce()
  })
})

describe('LOD labels', () => {
  const lod = (index: number, formatKey: string) => ({ index, formatKey }) as LodLevel
  const profile = [lod(0, 'MILLENNIA'), lod(1, 'CENTURIES'), lod(2, 'YEARS')]

  it('names a level from its format key', () => {
    expect(lodLevelLabel(lod(0, 'MILLENNIA'))).toBe('Millennia')
  })

  it('summarises a mask', () => {
    expect(lodMaskSummary(0b111, profile)).toBe('All levels')
    expect(lodMaskSummary(0, profile)).toBe('No levels')
    expect(lodMaskSummary(0b101, profile)).toBe('Millennia, Years')
    expect(lodMaskSummary(ALL_LODS_MASK, [])).toBe('No calendar')
  })
})
