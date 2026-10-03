import { describe, it, expect, vi } from 'vitest'

// The catalogue carries icon components; the tests only read ids.
vi.mock('@phosphor-icons/vue', () => {
  const isIconKey = (p: string | symbol): p is string => typeof p === 'string' && p !== 'then' && p !== 'default' && p !== '__esModule'
  return new Proxy({}, { get: (_t, p) => (isIconKey(p) ? { name: p } : undefined), has: (_t, p) => isIconKey(p) })
})

import { TIMELINE_COMMANDS, commandShown } from '@/utils/timelineCommands'
import { DEFAULT_PINS, isPinned, movedPin, parseRailPins, placedPin, withPin } from '@/utils/railPins'

describe('timelineCommands', () => {
  it('a reference window loses what edits; a character window keeps Export for its one life', () => {
    const ids = (w: { readOnly: boolean; characterFocus: unknown }) => TIMELINE_COMMANDS.filter(c => commandShown(c, w)).map(c => c.id)
    expect(ids({ readOnly: false, characterFocus: null })).toEqual(TIMELINE_COMMANDS.map(c => c.id))
    expect(ids({ readOnly: true, characterFocus: null })).toEqual(['characters', 'relations', 'map', 'miniMode', 'panels'])
    expect(ids({ readOnly: true, characterFocus: { Id: 1 } })).toEqual(['characters', 'relations', 'map', 'export', 'miniMode', 'panels'])
  })
})

describe('railPins', () => {
  it('parses the saved pins, and reads anything never saved or unreadable as the default four windows', () => {
    expect(parseRailPins('{"top":["characters","map"],"bottom":["panels"]}')).toEqual({ top: ['characters', 'map'], bottom: ['panels'] })
    // The misc-setting default, a missing row, garbage, the wrong shape
    for (const raw of ['0', '', null, undefined, 'not json', '[]', '{"top":"characters"}'])
      expect(parseRailPins(raw), String(raw)).toEqual({ top: ['characters', 'relations', 'map', 'archive'], bottom: [] })
    expect(parseRailPins(null)).not.toBe(DEFAULT_PINS)   // a copy each time: the store's ref is written in place
    // Both lists saved and empty is the user's choice, not a missing row
    expect(parseRailPins('{"top":[],"bottom":[]}')).toEqual({ top: [], bottom: [] })
    // Anything that is not a string is dropped; an id this version does not know is kept for the sidebar to skip
    expect(parseRailPins('{"top":["gone","tags",7],"bottom":[null,"export"]}')).toEqual({ top: ['gone', 'tags'], bottom: ['export'] })
  })

  it('places a dragged pin where it was dropped: after the row when it came from above, in its place from below or from outside', () => {
    const pins = { top: ['a', 'b'], bottom: ['c'] }
    // the one list is a(0) b(1) gap(2) c(3); a drop on Help/Settings is index 4
    expect(placedPin(pins, 'a', 3)).toEqual({ top: ['b'], bottom: ['c', 'a'] })      // a onto c: after c
    expect(placedPin(pins, 'c', 0)).toEqual({ top: ['c', 'a', 'b'], bottom: [] })    // c onto a: before a
    expect(placedPin(pins, 'a', 2)).toEqual({ top: ['b'], bottom: ['a', 'c'] })      // a onto the stretch from above: first of the bottom
    expect(placedPin(pins, 'c', 2)).toEqual({ top: ['a', 'b', 'c'], bottom: [] })    // c onto the stretch from below: last of the top
    expect(placedPin(pins, 'a', 4)).toEqual({ top: ['b'], bottom: ['c', 'a'] })      // onto the foot
    expect(placedPin(pins, 'map', 1)).toEqual({ top: ['a', 'map', 'b'], bottom: ['c'] })   // not pinned yet: pinned there
    expect(placedPin(pins, 'map', 4)).toEqual({ top: ['a', 'b'], bottom: ['c', 'map'] })
    expect(placedPin(pins, 'b', 1)).toBe(pins)                                        // dropped on itself
  })

  it('pins at the end of the top group and unpins from either', () => {
    const pins = { top: ['tags'], bottom: ['panels'] }
    expect(withPin(pins, 'map', true)).toEqual({ top: ['tags', 'map'], bottom: ['panels'] })
    expect(withPin(pins, 'panels', false)).toEqual({ top: ['tags'], bottom: [] })
    expect(withPin(pins, 'tags', true)).toEqual(pins)   // already pinned: unchanged, not doubled
    expect(isPinned(pins, 'panels')).toBe(true)
    expect(isPinned(pins, 'map')).toBe(false)
  })

  it('moves a pin one step, across the empty middle and no further than the ends', () => {
    const pins = { top: ['a', 'b'], bottom: ['c'] }
    expect(movedPin(pins, 'b', -1)).toEqual({ top: ['b', 'a'], bottom: ['c'] })
    expect(movedPin(pins, 'b', 1)).toEqual({ top: ['a'], bottom: ['b', 'c'] })      // down past the last top pin: first of the bottom
    expect(movedPin(pins, 'c', -1)).toEqual({ top: ['a', 'b', 'c'], bottom: [] })   // up past the first bottom pin: last of the top
    expect(movedPin(pins, 'a', -1)).toBe(pins)
    expect(movedPin(pins, 'c', 1)).toBe(pins)
    expect(movedPin(pins, 'zzz', 1)).toBe(pins)
  })
})
