/**
 * Who the map is about: the cast, who of them is followed, how the cast window cuts the list up and the
 * colours that gives them, the one picked out and the one pointed at, and the picked-out person's whole
 * story in words for the cast window.
 *
 * Nothing here draws. The dots and trails read `followed`, `colourOf` and `lightFor` from here.
 */
import { ref, computed, watch, type Ref } from 'vue'
import { formatDistance, placeDistance } from '@/utils/mapScale'
import { parentMapIds } from '@/utils/mapTree'
import { castAround, castOf, eventSpan, eventsWith, legAt, stopsFor, type CastStop } from '@/utils/mapTime'
import { personFacts, type CompanyStop } from '@/utils/mapSummary'
import { categoryColor } from '@/utils/relationsGraph'
import { groupCast, kinGroups, kinNames, type CastGroup } from '@/utils/castGroups'
import { followSection, type CastDetail, type CastGrouping } from '@/utils/mapCast'
import { HEX, saveGroupColours } from '@/utils/timelinePrefs'
import type { CharacterItem, CharacterRelationship, MapEvent, MapItem, RelationshipType } from '@/types/models'

/** The relations web, as far as the cast needs it: families and factions. */
export interface CastWeb {
    Characters: CharacterItem[]
    Relations: CharacterRelationship[]
    Types: RelationshipType[]
}

export function useMapCast(o: {
    timelineId: number
    /** Everything in this timeline that happened somewhere. */
    events: Ref<MapEvent[]>
    /** Opened from one character's timeline: the list is cut to the people they were somewhere with. */
    focusId: Ref<string | null>
    maps: Ref<MapItem[]>
    /** The relations web, or null until `ensureWeb` has fetched it. */
    web: Ref<CastWeb | null>
    ensureWeb: () => Promise<void>
    now: Ref<number>
    rangeOn: Ref<boolean>
    /** The near end of the window the map is showing. */
    window0: Ref<number>
    dateOf: (at: number) => string
    howLong: (years: number) => string
    failed: (what: string, ex: unknown) => void
}) {
    const { timelineId, events, focusId, maps, web, ensureWeb, now, rangeOn, window0, dateOf, howLong, failed } = o

    /**
     * Everyone with somewhere to be, once each. Names read in order, which is how the list is ticked —
     * or, when the window was opened from one character's timeline, only the people they were somewhere
     * with, because that is the story the reader came in on.
     */
    const cast = computed(() =>
        focusId.value ? castAround(events.value, focusId.value) : castOf(events.value))
    /** The focused character's own name, for the chip that says why the list is short. */
    const focusName = computed(() =>
        cast.value.find(c => c.CharacterId === focusId.value)?.Name ?? '')
    /**
     * Who the reader singled out. Null is everyone, so a timeline of a hundred and fifty characters shows
     * the whole crowd until someone thins it — asking for a choice before showing anything would show
     * nothing. An empty set is nobody, which is what "None" leaves behind.
     */
    const following = ref<Set<string> | null>(null)
    const followed = computed(() => {
        const only = following.value
        return only ? cast.value.filter(c => only.has(c.CharacterId)) : cast.value
    })
    const isFollowed = (id: string) => !following.value || following.value.has(id)
    /** Where each of them was, worked out once per load rather than per tick of the scrubber. */
    const stopsByCharacter = computed(() =>
        new Map(cast.value.map(c => [c.CharacterId, stopsFor(events.value, c.CharacterId)])))

    /**
     * Tick one name. While the list is untouched every box is ticked, so the first click is an *un*tick and
     * has to leave everyone else in — clicking it as "follow only this one" is not what a ticked box means.
     */
    function toggleFollow(id: string) {
        following.value = new Set(followSection(
            following.value && [...following.value],
            cast.value.map(c => c.CharacterId),
            [id],
            !isFollowed(id),
        ))
    }

    /** How the list is cut up. `none` is the flat list it has always been. */
    const grouping = ref<CastGrouping>('none')

    watch(grouping, how => { if (how === 'family' || how === 'faction') void ensureWeb() })

    const kin = computed(() => kinGroups(web.value?.Relations ?? [], web.value?.Types ?? []))
    const familyNames = computed(() => kinNames(web.value?.Characters ?? [], kin.value))
    const factions = computed(() =>
        new Map((web.value?.Characters ?? []).map(c => [c.Id, c.Faction ?? ''])))

    /** What each grouping calls the ones it has no group for. */
    const REST: Record<CastGrouping, string> = {
        none: '',
        moving: 'Not in the story now',
        family: 'No family on record',
        faction: 'No faction',
    }

    /**
     * The list as the cast window draws it: one unlabelled section when it is flat, and named ones when it
     * is not. Everyone, unsearched — the search box is the window's own.
     */
    const castSections = computed<CastGroup[]>(() => {
        const found = cast.value
        const rest = REST[grouping.value]
        switch (grouping.value) {
            case 'moving':
                // The moment's own answer, so a reader watching it run can see who it is about right now.
                return groupCast(found, w => {
                    const leg = legAt(stopsByCharacter.value.get(w.CharacterId) ?? [], now.value)
                    if (!leg) return ''
                    return leg.next ? 'On the road' : 'Standing somewhere'
                }, rest)
            case 'family':
                return groupCast(found, w => familyNames.value.get(kin.value.get(w.CharacterId) ?? '') ?? '', rest)
            case 'faction':
                return groupCast(found, w => factions.value.get(w.CharacterId) ?? '', rest)
            default:
                return found.length ? [{ key: '', label: '', members: found }] : []
        }
    })

    /** Those a grouping has no group for, while the map is coloured by groups: there, but not a side. */
    const UNSIDED = '#94a3b8'

    /** Colours set by hand in the cast window, by group name, for this timeline's every window. */
    const groupColours = ref<Record<string, string>>({})

    /**
     * A group's colour: the one set by hand, else the hue the relations window gives the same name, so a
     * faction is one colour everywhere. Grey for the ones left over.
     */
    const groupColour = (label: string) =>
        groupColours.value[label] ?? (label === REST[grouping.value] ? UNSIDED : categoryColor(label))

    /** Set by hand from the cast window, or given back to its name's own hue with null. */
    function setGroupColour(group: string, colour: string | null) {
        if (colour !== null && !HEX.test(colour)) return failed('Could not set the group colour', new Error(`Not a colour: ${colour}`))
        const next = { ...groupColours.value }
        if (colour) next[group] = colour
        else delete next[group]
        groupColours.value = next
        saveGroupColours(timelineId, next).catch(ex => failed('Could not save the group colour', ex))
    }

    /**
     * Colours by group, while the list is cut up: the map then answers "which houses are on the march"
     * rather than "which twelve people", and a road two houses share becomes two strands. Null while the
     * list is flat, and each character wears their own colour.
     *
     * The same map as last time when nothing in it changed, so a clock running under "By who is moving"
     * does not rebuild every dot every frame. ponytail: someone setting off or arriving still does — dots,
     * summary and chart — which is the point of the grouping; cache by group if that ever stutters.
     */
    const sideColours = computed<Map<string, string> | null>(prev => {
        if (grouping.value === 'none') return null
        const out = new Map<string, string>()
        for (const s of castSections.value) {
            const colour = groupColour(s.label)
            for (const w of s.members) out.set(w.CharacterId, colour)
        }
        return prev?.size === out.size && [...out].every(([id, c]) => prev.get(id) === c) ? prev : out
    })

    /** What a character is drawn in: their side's colour when the map is showing sides, else their own. */
    const colourOf = (who: { CharacterId: string; Color?: string | null }) =>
        sideColours.value?.get(who.CharacterId) ?? (who.Color || '#38bdf8')

    /**
     * The one character a left-click picked out: everyone else steps back and their whole way across this
     * map is drawn, walked solid and still to walk faint. Null is nobody. The clock is left alone — the
     * menu's "Show their journey" is the one that takes it over.
     */
    const spotlight = ref<string | null>(null)
    /** How far everyone else steps back while someone is picked out. */
    const SPOTLIT_DIM = 0.25
    /** Full strength for anything drawn for the one picked out, or with nobody picked; dimmed otherwise. */
    const lightFor = (ids: readonly string[]) => (!spotlight.value || ids.includes(spotlight.value) ? 1 : SPOTLIT_DIM)

    /**
     * The one under the pointer: on their dot here, or on their name or line in the cast window. Their dot
     * swells and comes to the top, so a name pointed at on the other screen can be found in a crowd.
     */
    const hovered = ref<string | null>(null)

    /** Every place on every map by id: someone picked out is named where they really were, not by a door. */
    const placeById = computed(() => new Map(maps.value.flatMap(m => m.Locations.map(l => [l.Id, l] as const))))
    const placeName = (id: string) => placeById.value.get(id)?.Name || 'a place'

    /** Their stops, each with who else was at the event. Worked out when the pick changes, not per frame. */
    const spotStops = computed<CompanyStop[]>(() => {
        const id = spotlight.value
        if (!id) return []
        return eventsWith(events.value, id)
            .map(ev => ({
                ...eventSpan(ev), locationId: ev.LocationId, title: ev.Title,
                with: ev.Cast.map(c => c.CharacterId).filter(c => c !== id),
            }))
            .sort((a, b) => a.from - b.from)
    })

    /** The same stops as the cast window lists them — dated once, not on every send. */
    const spotList = computed(() => spotStops.value.map(s => ({
        from: s.from, to: s.to, date: dateOf(s.from), place: placeName(s.locationId), event: s.title,
    })))

    /** How far one trip was, remembered per pair of places until the maps change: a long life is hundreds. */
    const legLength = computed(() => {
        const all = maps.value
        const parents = parentMapIds(all)
        const memo = new Map<string, ReturnType<typeof placeDistance>>()
        return (a: string, b: string) => {
            const key = `${a}>${b}`
            if (!memo.has(key)) memo.set(key, placeDistance(all, a, b, parents))
            return memo.get(key)!
        }
    })

    const datesOf = (s: CastStop) => (s.to > s.from ? `${dateOf(s.from)} – ${dateOf(s.to)}` : dateOf(s.from))

    /** Where the clock finds them, in words, and the event that has them there or is calling them on. */
    function whereNow(stops: CastStop[]): CastDetail['now'] {
        const leg = legAt(stops, now.value)
        if (leg?.next && leg.next.locationId !== leg.at.locationId) {
            return {
                text: `On the road from ${placeName(leg.at.locationId)} to ${placeName(leg.next.locationId)}, arriving ${dateOf(leg.next.from)}`,
                why: leg.next.title,
            }
        }
        // Between two events at the same place is staying put, not a road.
        if (leg) {
            const at = placeName(leg.at.locationId)
            return { text: leg.next ? `At ${at}` : `At ${at}, ${datesOf(leg.at)}`, why: leg.at.title }
        }
        const first = stops[0]
        const last = stops.at(-1)
        if (!first || !last) return { text: 'Never anywhere on a map', why: null }
        return first.from > now.value
            ? { text: `Not on the map yet: first at ${placeName(first.locationId)}, ${datesOf(first)}`, why: first.title }
            : { text: `Last seen at ${placeName(last.locationId)}, ${datesOf(last)}`, why: last.title }
    }

    /** The one picked out, for the cast window — over the range if one is open, their whole story if not. */
    function castDetail(): CastDetail | null {
        const byId = new Map(cast.value.map(c => [c.CharacterId, c]))
        const who = spotlight.value ? byId.get(spotlight.value) : undefined
        if (!who) return null
        const stops = spotStops.value
        const [lo, hi] = rangeOn.value ? [window0.value, now.value] : [-Infinity, Infinity]
        const f = personFacts(stops, lo, hi, legLength.value)
        return {
            id: who.CharacterId,
            name: who.Name,
            colour: colourOf(who),
            now: whereNow(stops),
            stops: spotList.value,
            trips: f.trips,
            places: f.places,
            road: howLong(f.road),
            distance: f.distance.size ? [...f.distance].map(([unit, n]) => `${formatDistance(n)} ${unit}`).join(' + ') : null,
            // ponytail: only people on the list. Opened from one character's timeline, the list is who they
            // met, and someone they never met cannot be picked out from it.
            company: [...f.company]
                .sort((x, y) => y[1] - x[1])
                .flatMap(([id, n]) => {
                    const c = byId.get(id)
                    return c ? [{ id, name: c.Name, colour: colourOf(c), n }] : []
                }),
        }
    }

    return {
        cast, focusName, following, followed, isFollowed, stopsByCharacter, toggleFollow,
        grouping, castSections, groupColours, groupColour, setGroupColour, sideColours, colourOf,
        spotlight, hovered, lightFor, spotStops, legLength, castDetail,
    }
}
