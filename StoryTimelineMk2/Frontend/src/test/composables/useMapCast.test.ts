/**
 * The map's cast, as a list: who is on it, who is followed, how the cast window cuts it up and colours
 * it, the one picked out and the one pointed at, and the picked-out person's story in words. Nothing
 * here draws, so the real pure helpers run and only the save of a group colour is faked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'
import { useMapCast, type CastWeb } from '@/composables/useMapCast'
import { saveGroupColours } from '@/utils/timelinePrefs'
import { categoryColor } from '@/utils/relationsGraph'
import { blankCharacter } from '@/utils/characterItems'
import { blankRelation } from '@/utils/characterRelations'
import type { LocationItem, MapEvent, MapEventCast, MapItem, RelationshipType } from '@/types/models'

vi.mock('@/utils/timelinePrefs', async orig => ({
    ...(await orig<typeof import('@/utils/timelinePrefs')>()),
    saveGroupColours: vi.fn(() => Promise.resolve()),
}))

const place = (Id: string, Name: string, X: number): LocationItem =>
    ({ Id, MapId: 'world', ChildMapId: null, Name, Description: null, X, Y: 0.5, Color: null, FootprintW: null, MarkerStyle: null }) as LocationItem

/** 1000 px wide, and the bar's fifth of it is 10 miles: a mile is 20 px, so the inn to the fort is 40. */
const world = (over: Partial<MapItem> = {}): MapItem => ({
    Id: 'world', TimelineId: 1, Name: 'The world', Description: null,
    PictureId: null, PicturePath: null, PictureWidth: 1000, PictureHeight: 800,
    NorthOffset: 0, CompassX: 1, CompassY: 0, CompassSize: 38,
    ScaleLength: 10, ScaleUnit: 'miles', ScaleFraction: 0.2,
    GridCols: 0, MarkerStyle: null,
    OverviewPath: null, DetailPath: null, ViewError: null,
    Locations: [place('inn', 'The Inn', 0.1), place('fort', 'Fort', 0.9), place('well', '', 0.5)],
    ...over,
})

const ANA: MapEventCast = { CharacterId: 'ana', Name: 'Ana', Color: '#ff0000' }
const BO: MapEventCast = { CharacterId: 'bo', Name: 'Bo', Color: null }
const CY: MapEventCast = { CharacterId: 'cy', Name: 'Cy', Color: '#00ff00' }

function ev(ItemId: string, Title: string, LocationId: string, from: number, to: number, Cast: MapEventCast[]): MapEvent {
    return {
        ItemId, Title, TypeId: 1, Color: null, Year: Math.floor(from), EndYear: to > from ? Math.floor(to) : 0,
        AbsoluteStart: from, AbsoluteEnd: to > from ? to : 0, LocationId, MapId: 'world', Cast,
    }
}

/**
 * Ana: the inn 10–12, the fort 20–21 and again at 25. Bo: the inn with her, then the well at 30.
 * Cy: the fort with her, twice. Listed out of order, as the backend may send them.
 */
const EVENTS = [
    ev('e3', 'Wedding', 'well', 30, 30, [BO]),
    ev('e4', 'Truce', 'fort', 25, 25, [ANA, CY]),
    ev('e1', 'Feast', 'inn', 10, 12, [ANA, BO]),
    ev('e2', 'Siege', 'fort', 20, 21, [{ ...ANA, Color: null }, CY]),
]

const FAMILY: RelationshipType = {
    Id: 'parent', Name: 'Parent / child', Type: 'family', AToB: 'parent of', BToA: 'child of',
    AToBF: null, AToBM: null, BToAF: null, BToAM: null, OneWay: 0,
}
const person = (Id: string, FirstName: string, LastName: string, Faction = '') =>
    ({ ...blankCharacter(1), Id, FirstName, LastName, Name: `${FirstName} ${LastName}`, Faction })
/** Ana and Bo are Vances; Ana and Cy ride for the Reds. */
const WEB: CastWeb = {
    Characters: [person('ana', 'Ana', 'Vance', 'Reds'), person('bo', 'Bo', 'Vance'), person('cy', 'Cy', 'Ward', 'Reds')],
    Relations: [{ ...blankRelation('ana', 1, 'parent'), Character1Id: 'ana', Character2Id: 'bo' }],
    Types: [FAMILY],
}

let scope: EffectScope
let t: ReturnType<typeof setup>

function setup(over: { focus?: string | null; maps?: MapItem[] } = {}) {
    const events = ref(EVENTS)
    const focusId = ref<string | null>(over.focus ?? null)
    const maps = ref(over.maps ?? [world()])
    const web = ref<CastWeb | null>(null)
    const now = ref(15)
    const rangeOn = ref(false)
    const window0 = ref(15)
    const ensureWeb = vi.fn(async () => { web.value = WEB })
    const failed = vi.fn()
    scope = effectScope()
    const c = scope.run(() => useMapCast({
        timelineId: 7, events, focusId, maps, web, ensureWeb, now, rangeOn, window0, failed,
        dateOf: at => `Y${at}`,
        howLong: years => `${years}y`,
    }))!
    return { ...c, events, focusId, maps, web, now, rangeOn, window0, ensureWeb, failed }
}

const names = (list: { Name: string }[]) => list.map(w => w.Name)
const sections = () => t.castSections.value.map(s => [s.label, names(s.members)])

beforeEach(() => {
    vi.mocked(saveGroupColours).mockClear()
    t = setup()
})
afterEach(() => scope.stop())

describe('who is on the list', () => {
    it('is everyone placed anywhere, once each, in name order, keeping a colour any event gave them', () => {
        expect(names(t.cast.value)).toEqual(['Ana', 'Bo', 'Cy'])
        expect(t.cast.value[0]!.Color).toBe('#ff0000')
    })

    it('opened from one character, is only the people they were somewhere with', () => {
        scope.stop()
        t = setup({ focus: 'cy' })
        expect(names(t.cast.value)).toEqual(['Ana', 'Cy'])
        expect(t.focusName.value).toBe('Cy')
    })

    it('names no focus without one, and follows the focus when the host points the window at another', () => {
        expect(t.focusName.value).toBe('')
        t.focusId.value = 'bo'
        expect(t.focusName.value).toBe('Bo')
        expect(names(t.cast.value)).toEqual(['Ana', 'Bo'])
    })

    it('follows everyone until someone thins it', () => {
        expect(t.following.value).toBeNull()
        expect(names(t.followed.value)).toEqual(['Ana', 'Bo', 'Cy'])
        expect(['ana', 'bo', 'cy'].every(t.isFollowed)).toBe(true)
    })

    it('takes the first tick on an untouched list as unticking that one, and leaves the rest in', () => {
        t.toggleFollow('bo')
        expect([...t.following.value!].sort()).toEqual(['ana', 'cy'])
        expect(names(t.followed.value)).toEqual(['Ana', 'Cy'])
        expect(t.isFollowed('bo')).toBe(false)
        t.toggleFollow('bo')
        expect(names(t.followed.value)).toEqual(['Ana', 'Bo', 'Cy'])
    })

    it('reads an empty set as nobody, not everyone', () => {
        t.following.value = new Set()
        expect(t.followed.value).toEqual([])
        expect(t.isFollowed('ana')).toBe(false)
    })

    it('knows where each of them was, earliest first', () => {
        expect(t.stopsByCharacter.value.get('ana')).toEqual([
            { from: 10, to: 12, locationId: 'inn', title: 'Feast' },
            { from: 20, to: 21, locationId: 'fort', title: 'Siege' },
            { from: 25, to: 25, locationId: 'fort', title: 'Truce' },
        ])
        expect(t.stopsByCharacter.value.get('bo')!.map(s => s.locationId)).toEqual(['inn', 'well'])
    })
})

describe('cutting the list up', () => {
    it('is one unlabelled section while flat, and none with nobody to list', () => {
        expect(sections()).toEqual([['', ['Ana', 'Bo', 'Cy']]])
        t.events.value = []
        expect(t.castSections.value).toEqual([])
    })

    it('by who is moving, answers for the moment on the clock, with the ones not in the story last', async () => {
        t.grouping.value = 'moving'
        // At 15 Ana is between the inn and the fort and Bo between the inn and the well; Cy is not yet anywhere.
        expect(sections()).toEqual([['On the road', ['Ana', 'Bo']], ['Not in the story now', ['Cy']]])
        t.now.value = 20
        expect(sections()).toEqual([['Standing somewhere', ['Ana', 'Cy']], ['On the road', ['Bo']]])
        await nextTick()
        expect(t.ensureWeb).not.toHaveBeenCalled()
    })

    it('asks for the relations web the first time it is cut by family or faction, and not otherwise', async () => {
        t.grouping.value = 'family'
        await nextTick()
        expect(t.ensureWeb).toHaveBeenCalledTimes(1)
        t.grouping.value = 'none'
        await nextTick()
        t.grouping.value = 'faction'
        await nextTick()
        expect(t.ensureWeb).toHaveBeenCalledTimes(2)
    })

    it('by family, puts kin together under the name they share, and the rest under no family', async () => {
        t.grouping.value = 'family'
        // Until the web comes, nobody has a family on record.
        expect(sections()).toEqual([['No family on record', ['Ana', 'Bo', 'Cy']]])
        await nextTick()
        expect(sections()).toEqual([['Vance', ['Ana', 'Bo']], ['No family on record', ['Cy']]])
    })

    it('by faction, puts those who ride together together, and the rest under no faction', async () => {
        t.grouping.value = 'faction'
        await nextTick()
        expect(sections()).toEqual([['Reds', ['Ana', 'Cy']], ['No faction', ['Bo']]])
    })
})

describe('the colours they are drawn in', () => {
    it('is their own while the list is flat, and a blue for anyone with none', () => {
        expect(t.sideColours.value).toBeNull()
        expect(t.colourOf(ANA)).toBe('#ff0000')
        expect(t.colourOf(BO)).toBe('#38bdf8')
        // A colour cleared in the character sheet comes back as an empty string, not null.
        expect(t.colourOf({ ...BO, Color: '' })).toBe('#38bdf8')
    })

    it('is their group\'s while it is cut up: the name\'s own hue, grey for the rest, a hand-set one over both', async () => {
        t.grouping.value = 'faction'
        await nextTick()
        expect(t.groupColour('Reds')).toBe(categoryColor('Reds'))
        expect(t.groupColour('No faction')).toBe('#94a3b8')
        expect(t.colourOf(ANA)).toBe(categoryColor('Reds'))
        expect(t.colourOf(BO)).toBe('#94a3b8')
        t.groupColours.value = { Reds: '#123456', 'No faction': '#abcdef' }
        expect(t.colourOf(CY)).toBe('#123456')
        expect(t.colourOf(BO)).toBe('#abcdef')
    })

    it('saves a colour set by hand, and gives the name its own hue back on null', () => {
        t.setGroupColour('Reds', '#123456')
        expect(t.groupColours.value).toEqual({ Reds: '#123456' })
        expect(saveGroupColours).toHaveBeenLastCalledWith(7, { Reds: '#123456' })
        t.setGroupColour('Reds', null)
        expect(t.groupColours.value).toEqual({})
        expect(saveGroupColours).toHaveBeenLastCalledWith(7, {})
        expect(t.failed).not.toHaveBeenCalled()
    })

    it('turns down something that is not a colour, says so, and saves nothing', () => {
        t.setGroupColour('Reds', 'red')
        expect(t.failed).toHaveBeenCalledWith('Could not set the group colour', expect.any(Error))
        expect(t.groupColours.value).toEqual({})
        expect(saveGroupColours).not.toHaveBeenCalled()
    })

    it('says so when the colour could not be saved', async () => {
        const ex = new Error('disk full')
        vi.mocked(saveGroupColours).mockRejectedValueOnce(ex)
        t.setGroupColour('Reds', '#123456')
        await Promise.resolve()
        await Promise.resolve()
        expect(t.failed).toHaveBeenCalledWith('Could not save the group colour', ex)
    })

    it('hands back the same colours while nobody changes side, so the dots are not rebuilt every frame', () => {
        t.grouping.value = 'moving'
        const first = t.sideColours.value
        t.now.value = 16
        expect(t.sideColours.value).toBe(first)
        // At 20 Ana and Cy are standing at the fort, and Bo is on the road: two of them changed side.
        t.now.value = 20
        expect(t.sideColours.value).not.toBe(first)
        expect(t.sideColours.value!.get('ana')).toBe(categoryColor('Standing somewhere'))
    })
})

describe('the one picked out, and the one pointed at', () => {
    it('lights everyone with nobody picked out, and only the one picked out with someone', () => {
        expect(t.spotlight.value).toBeNull()
        expect(t.hovered.value).toBeNull()
        expect(t.lightFor(['bo'])).toBe(1)
        t.spotlight.value = 'ana'
        expect(t.lightFor(['ana'])).toBe(1)
        expect(t.lightFor(['bo', 'ana'])).toBe(1)
        expect(t.lightFor(['bo'])).toBe(0.25)
    })

    it('lists their stops in order, each with who else was there, and nothing with nobody picked', () => {
        expect(t.spotStops.value).toEqual([])
        t.spotlight.value = 'ana'
        expect(t.spotStops.value.map(s => [s.locationId, s.title, s.with])).toEqual([
            ['inn', 'Feast', ['bo']], ['fort', 'Siege', ['cy']], ['fort', 'Truce', ['cy']],
        ])
    })
})

describe('the picked-out person, in words', () => {
    it('is nothing with nobody picked out, or with someone picked who is not on the list', () => {
        expect(t.castDetail()).toBeNull()
        t.spotlight.value = 'nobody'
        expect(t.castDetail()).toBeNull()
    })

    it('over their whole story: where they are, every stop, the trips, the road, the miles and the company', () => {
        t.spotlight.value = 'ana'
        expect(t.castDetail()).toEqual({
            id: 'ana', name: 'Ana', colour: '#ff0000',
            now: { text: 'On the road from The Inn to Fort, arriving Y20', why: 'Siege' },
            stops: [
                { from: 10, to: 12, date: 'Y10', place: 'The Inn', event: 'Feast' },
                { from: 20, to: 21, date: 'Y20', place: 'Fort', event: 'Siege' },
                { from: 25, to: 25, date: 'Y25', place: 'Fort', event: 'Truce' },
            ],
            trips: 1, places: 2, road: '8y', distance: '40 miles',
            // Cy was with her twice, Bo once: the most first.
            company: [{ id: 'cy', name: 'Cy', colour: '#00ff00', n: 2 }, { id: 'bo', name: 'Bo', colour: '#38bdf8', n: 1 }],
        })
    })

    it('says where they stand, with the dates of the event that has them there', () => {
        t.spotlight.value = 'ana'
        t.now.value = 11
        expect(t.castDetail()!.now).toEqual({ text: 'At The Inn, Y10 – Y12', why: 'Feast' })
    })

    it('calls staying put between two events at one place staying, not a road', () => {
        t.spotlight.value = 'ana'
        t.now.value = 22
        expect(t.castDetail()!.now).toEqual({ text: 'At Fort', why: 'Siege' })
    })

    it('says when they are not on the map yet, and where they were last seen once they are gone', () => {
        t.spotlight.value = 'ana'
        t.now.value = 5
        expect(t.castDetail()!.now).toEqual({ text: 'Not on the map yet: first at The Inn, Y10 – Y12', why: 'Feast' })
        t.now.value = 99
        expect(t.castDetail()!.now).toEqual({ text: 'Last seen at Fort, Y25', why: 'Truce' })
    })

    it('calls a place with no name "a place"', () => {
        t.spotlight.value = 'bo'
        t.now.value = 30
        expect(t.castDetail()!.now.text).toBe('At a place, Y30')
    })

    it('over an open range, counts only the trips and places inside it', () => {
        t.spotlight.value = 'ana'
        t.rangeOn.value = true
        // From 21 the trip to the fort had already been made; the siege's last day and the truce are inside.
        t.window0.value = 21
        t.now.value = 26
        const d = t.castDetail()!
        expect([d.trips, d.places, d.road, d.distance]).toEqual([0, 1, '0y', null])
        expect(d.company).toEqual([{ id: 'cy', name: 'Cy', colour: '#00ff00', n: 2 }])
        // The whole story again once the range closes, wherever its handles were left.
        t.rangeOn.value = false
        expect(t.castDetail()!.trips).toBe(1)
    })

    it('gives no distance on a map whose picture size is unknown', () => {
        scope.stop()
        t = setup({ maps: [world({ PictureWidth: 0 })] })
        t.spotlight.value = 'ana'
        expect(t.castDetail()!.distance).toBeNull()
        expect(t.castDetail()!.trips).toBe(1)
    })

    it('leaves out of the company anyone who is not on the list', () => {
        scope.stop()
        t = setup({ focus: 'cy' })
        t.spotlight.value = 'ana'
        expect(t.castDetail()!.company.map(c => c.id)).toEqual(['cy'])
    })

    it('wears the colours the map is showing, for them and their company', async () => {
        t.grouping.value = 'faction'
        await nextTick()
        t.spotlight.value = 'ana'
        const d = t.castDetail()!
        expect(d.colour).toBe(categoryColor('Reds'))
        expect(d.company.find(c => c.id === 'bo')!.colour).toBe('#94a3b8')
    })
})

describe('how far a trip was', () => {
    it('measures door to door on the map that holds both, once per pair until the maps change', () => {
        const first = t.legLength.value
        expect(first('inn', 'fort')).toEqual({ units: 40, unit: 'miles' })
        expect(first('inn', 'fort')).toBe(first('inn', 'fort'))
        expect(first('inn', 'nowhere')).toBeNull()
        t.maps.value = [world({ ScaleLength: 20 })]
        expect(t.legLength.value).not.toBe(first)
        expect(t.legLength.value('inn', 'fort')).toEqual({ units: 80, unit: 'miles' })
    })
})
