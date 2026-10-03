// The timeline window's pinnable commands: one list that the ⋯ menu and the sidebar both read, so a
// command looks the same in either place and pinning it only moves it. Timeline, Filter, Help and
// Settings are not here: they are always on the sidebar. The page carries each `id` out (TimelineApp).
// Which ids are pinned, and where, is `utils/railPins.ts`.
import type { Component } from 'vue'
import {
    PhArchive, PhArrowsLeftRight, PhBookOpenText, PhBooks, PhCalendarDots, PhExport, PhEye, PhEyeSlash,
    PhGraph, PhListPlus, PhMapPin, PhRows, PhTag, PhUsersThree,
} from '@phosphor-icons/vue'

export interface TimelineCommand {
    id: string
    /** On the sidebar, under the icon: a word or two. */
    label: string
    /** In the ⋯ menu: the full name, with a dialog's ellipsis. */
    menuLabel: string
    icon: Component
    /** The project's other windows, this window's views, the commands that change every item. */
    group: 'windows' | 'views' | 'everyItem'
    /** Stays on or off (a window, a panel), so its control shows which. */
    toggle?: boolean
    /** Hidden in a reference or character window: it edits, or opens what edits. */
    edits?: boolean
}

export const TIMELINE_COMMANDS: readonly TimelineCommand[] = [
    // `id` is also the window's name as the host announces it (WindowOpened).
    { id: 'characters', label: 'Characters', menuLabel: 'Characters', icon: PhUsersThree, group: 'windows', toggle: true },
    { id: 'relations',  label: 'Relations',  menuLabel: 'Relations',  icon: PhGraph,      group: 'windows', toggle: true },
    { id: 'map',        label: 'Map',        menuLabel: 'Map',        icon: PhMapPin,     group: 'windows', toggle: true },
    { id: 'archive',    label: 'Archive',    menuLabel: 'Archive',    icon: PhArchive,    group: 'windows', toggle: true, edits: true },

    { id: 'tags',         label: 'Tags',      menuLabel: 'Tags…',               icon: PhTag,          group: 'views', edits: true },
    { id: 'massAdd',      label: 'Add many',  menuLabel: 'Add many items…',      icon: PhListPlus,     group: 'views', edits: true },
    { id: 'yearCalendar', label: 'Calendar',  menuLabel: 'Year calendar',        icon: PhCalendarDots, group: 'views', toggle: true, edits: true },
    { id: 'reference',    label: 'Reference', menuLabel: 'Reference timeline…',  icon: PhBooks,        group: 'views', toggle: true, edits: true },
    { id: 'export',       label: 'Export',    menuLabel: 'Export…',              icon: PhExport,       group: 'views' },
    { id: 'miniMode',     label: 'Reading',   menuLabel: 'Reading view',         icon: PhBookOpenText, group: 'views', toggle: true },
    { id: 'panels',       label: 'Panels',    menuLabel: 'Panels',               icon: PhRows,         group: 'views', toggle: true },

    { id: 'hideYears',      label: 'Hide years', menuLabel: 'Hide years…',              icon: PhEyeSlash,        group: 'everyItem', edits: true },
    { id: 'shiftItems',     label: 'Shift all',  menuLabel: 'Shift all items…',         icon: PhArrowsLeftRight, group: 'everyItem', edits: true },
    { id: 'itemVisibility', label: 'Visibility', menuLabel: 'Visibility of all items…', icon: PhEye,             group: 'everyItem', edits: true },
]

export const commandById = new Map(TIMELINE_COMMANDS.map(c => [c.id, c]))

/** Off in a reference or character window if it edits — except Export, which a character window keeps for that one life. */
export function commandShown(c: TimelineCommand, window: { readOnly: boolean; characterFocus: unknown }): boolean {
    if (c.id === 'export') return !window.readOnly || !!window.characterFocus
    return !(window.readOnly && c.edits)
}
