import { ref, computed, type Ref } from 'vue'
import { BackendAPI } from '@/bridge/api'
import { relationLabel, relationOtherId } from '@/utils/characterRelations'
import * as G from '@/utils/relationsGraph'
import * as L from '@/utils/relationsLayouts'
import {
    factionsOf, chordMatrix as chordMatrixOf, chordRows as chordRowsOf, chordPickLabel as chordPickLabelOf,
    type ChordBy, type ChordPick,
} from '@/utils/relationsChord'
import type { CharacterItem, CharacterRelationship, RelationshipType } from '@/types/models'

/**
 * The relations window's web: the cast and their ties as loaded, the filters every view shares (the
 * year, the hidden kinds, the search), the selection and the path finder, and everything worked out
 * from them. No drawing: the views read these and the page decides when to redraw.
 */
export function useRelationsData(timelineId: Ref<number>) {
    const characters = ref<CharacterItem[]>([])
    const relations = ref<CharacterRelationship[]>([])
    const types = ref<RelationshipType[]>([])

    /** Fills the three lists; the caller says what a failure means. */
    async function fetch() {
        const data = await BackendAPI.GetTimelineRelations(timelineId.value)
        characters.value = data?.Characters ?? []
        relations.value = data?.Relations ?? []
        types.value = data?.Types ?? []
    }

    const selectedId = ref<string | null>(null)
    const search = ref('')
    const yearOn = ref(false)
    const year = ref(0)
    const hiddenCategories = ref<string[]>([])
    const pathFrom = ref('')
    const pathTo = ref('')
    const chordBy = ref<ChordBy>('faction')
    const chordPick = ref<ChordPick | null>(null)

    const charById = computed(() => new Map(characters.value.map(c => [c.Id, c])))
    const typeById = computed(() => new Map(types.value.map(t => [t.Id, t])))
    const relById = computed(() => new Map(relations.value.map(r => [r.Id, r])))
    const knownIds = computed(() => new Set(characters.value.map(c => c.Id)))
    const allEdges = computed(() => G.buildEdges(relations.value, typeById.value, knownIds.value))
    const categories = computed(() => [...new Set(allEdges.value.map(e => e.category))].sort())
    /** Null means "whenever" — the scrubber is opt-in, because most relations were never dated. */
    const asOfYear = computed(() => (yearOn.value ? year.value : null))
    const range = computed(() => G.yearRange(characters.value, relations.value))

    /**
     * Every recorded tie that held in the chosen year. The year is a claim about the story, so it
     * belongs here; the kind checkboxes are about what a picture draws and do not. This is what the
     * path finder and the genogram read.
     */
    const datedEdges = computed(() =>
        allEdges.value.filter(e => {
            const rel = relById.value.get(e.id)
            return !rel || G.relationActiveAt(rel, asOfYear.value)
        }),
    )

    /** The above, less the kinds unticked in the legend. What the views that own that legend draw. */
    const visibleEdges = computed(() =>
        datedEdges.value.filter(e => !hiddenCategories.value.includes(e.category)),
    )

    const sorted = computed(() => [...characters.value].sort((a, b) => a.Name.localeCompare(b.Name)))
    /** The knots both the clustered layout and the grid order by — one pass over the same web. */
    const clusters = computed(() => L.communities(sorted.value.map(c => c.Id), visibleEdges.value))

    /** Who is in which faction, flat — the matrix groups rows by it, the sociogram draws boxes. */
    const factionOf = computed(() => new Map(characters.value.map(c => [c.Id, c.Faction ?? ''])))
    const factions = computed(() => factionsOf(sorted.value))
    const chordMatrix = computed(() => chordMatrixOf(chordBy.value, visibleEdges.value, categories.value, factions.value))
    const chordRows = computed(() => chordRowsOf(chordPick.value, chordMatrix.value, visibleEdges.value,
        id => charById.value.get(id)?.Name ?? 'someone'))
    const chordPickLabel = computed(() => chordPickLabelOf(chordPick.value, chordMatrix.value, chordRows.value.length))

    const loners = computed(() => G.unconnected(characters.value, relations.value))

    const matches = computed(() => {
        const q = search.value.trim().toLowerCase()
        if (!q) return []
        return sorted.value.filter(c => c.Name.toLowerCase().includes(q)).slice(0, 8)
    })

    const selected = computed(() => (selectedId.value ? charById.value.get(selectedId.value) ?? null : null))

    /** The selected character's ties, worded from their end — the review list the graph is for. */
    const selectedTies = computed(() => {
        const id = selectedId.value
        if (!id) return []
        return relations.value
            .filter(r => r.Character1Id === id || r.Character2Id === id)
            .map(r => {
                const otherId = relationOtherId(r, id)
                return {
                    id: r.Id,
                    otherId,
                    other: charById.value.get(otherId)?.Name ?? 'someone',
                    label: relationLabel(r, id, typeById.value.get(r.RelationshipType), selected.value?.Gender ?? null),
                    color: G.categoryColor(G.categoryOf(typeById.value.get(r.RelationshipType))),
                }
            })
    })

    /**
     * The route between the finder's two ends, or null. Off `datedEdges` rather than `visibleEdges`,
     * because a kind unticked to unclutter a picture is not an answer to "how are they related" — and
     * the answer said so all along: *not through the relations recorded here*. The genogram made the
     * gap plain. Its legend edits `treeShown` and shows `hiddenCategories` nowhere, so a list left
     * behind in another view reported a married couple, drawn side by side with their children under
     * them, as unconnected.
     *
     * One search rather than one per reader: the sentence, the trail and the chain view all want the
     * same route, and a BFS over a few hundred people is not free to run three times a frame.
     */
    const pathFound = computed(() =>
        pathFrom.value && pathTo.value && pathFrom.value !== pathTo.value
            ? G.shortestPath(datedEdges.value, pathFrom.value, pathTo.value)
            : null,
    )

    const pathText = computed(() => {
        if (!pathFrom.value || !pathTo.value) return ''
        if (pathFrom.value === pathTo.value) return 'Pick two different characters.'
        if (!pathFound.value) return 'Nothing connects them — not through the relations recorded here.'
        return G.describePath(pathFound.value, relById.value, charById.value, typeById.value)
    })

    /** The route between the two ends in order, ends included. Empty when there is none. */
    const pathRoute = computed(() => pathFound.value?.nodes ?? [])
    /** The nodes on the path, so the stage can trace it. Empty when there is no route. */
    const pathNodes = computed(() => new Set(pathRoute.value))

    return {
        characters, relations, types, fetch,
        selectedId, search, yearOn, year, hiddenCategories, pathFrom, pathTo, chordBy, chordPick,
        charById, typeById, relById, allEdges, categories, asOfYear, range, datedEdges, visibleEdges,
        sorted, clusters, factionOf, factions, chordMatrix, chordRows, chordPickLabel, loners, matches,
        selected, selectedTies, pathFound, pathText, pathRoute, pathNodes,
    }
}
