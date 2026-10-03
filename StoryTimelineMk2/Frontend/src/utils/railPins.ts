// What the user put on the sidebar, in order: `top` sits under Filter, `bottom` sits above Help.
// Saved app-wide as JSON in the `rail_pins` misc setting. Plain lists of ids, nothing else: the
// store loads this, and the store must not pull in the command catalogue's icon components.
// An id the catalogue does not know (another version's) is skipped where the pins are shown and
// dropped the first time the Arrange dialog writes them.

export interface RailPins { top: string[]; bottom: string[] }

/** What the sidebar holds until the user changes it: the project's four windows, under Filter. */
export const DEFAULT_PINS: Readonly<RailPins> = { top: ['characters', 'relations', 'map', 'archive'], bottom: [] }
const defaults = (): RailPins => ({ top: [...DEFAULT_PINS.top], bottom: [...DEFAULT_PINS.bottom] })

/** The saved JSON, or the default set when nothing was ever saved or it is unreadable. */
export function parseRailPins(raw: string | null | undefined): RailPins {
    // '0' is what the misc-setting table answers for a row that was never written.
    if (!raw || raw === '0') return defaults()
    let parsed: unknown
    try { parsed = JSON.parse(raw) } catch { return defaults() }
    const list = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null
    const p = parsed as { top?: unknown; bottom?: unknown } | null
    const top = list(p?.top), bottom = list(p?.bottom)
    // A saved shape with both lists is the user's, even when both are empty: they unpinned everything.
    return top && bottom ? { top, bottom } : defaults()
}

export const isPinned = (pins: RailPins, id: string) => pins.top.includes(id) || pins.bottom.includes(id)

/** The pins with `id` added at the end of the top group, or taken off wherever it was. */
export function withPin(pins: RailPins, id: string, on: boolean): RailPins {
    const top = pins.top.filter(x => x !== id)
    const bottom = pins.bottom.filter(x => x !== id)
    return on ? { top: [...top, id], bottom } : { top, bottom }
}

/**
 * `id` one step up (-1) or down (+1) the sidebar. The empty middle counts as a step, so going down
 * past the last top pin lands first in the bottom group, and the pins never change places in a jump.
 */
export function movedPin(pins: RailPins, id: string, dir: -1 | 1): RailPins {
    const all: (string | null)[] = [...pins.top, null, ...pins.bottom]
    const i = all.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= all.length) return pins
    ;[all[i], all[j]] = [all[j]!, all[i]!]
    return split(all)
}

/**
 * `id` dropped at `index` of the sidebar's one list (top pins, the empty middle, bottom pins), as
 * counted before it was picked up — so dropping on the row below it lands after that row. An id
 * that was not pinned is pinned there.
 */
export function placedPin(pins: RailPins, id: string, index: number): RailPins {
    const all: (string | null)[] = [...pins.top, null, ...pins.bottom]
    const from = all.indexOf(id)
    if (from === index) return pins
    if (from >= 0) all.splice(from, 1)
    // The same index in the shorter list: that is one past the row it was dropped on when it came from
    // above, and the row's own place when it came from below or from the ⋯-only list.
    all.splice(index, 0, id)
    return split(all)
}

const split = (all: (string | null)[]): RailPins => {
    const gap = all.indexOf(null)
    return { top: all.slice(0, gap) as string[], bottom: all.slice(gap + 1) as string[] }
}
