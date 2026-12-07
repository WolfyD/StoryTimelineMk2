import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref } from 'vue'

vi.mock('@/bridge/api', () => ({ BackendAPI: { GetTimelineRelations: vi.fn() }, logError: vi.fn() }))

import { BackendAPI } from '@/bridge/api'
import { useRelationsData } from '@/composables/useRelationsData'
import { blankRelation } from '@/utils/characterRelations'
import { blankCharacter } from '@/utils/characterItems'
import type { CharacterItem, CharacterRelationship, RelationshipType } from '@/types/models'

/**
 * The relations window's web on its own: what it loads, and what every view and the sidebar read
 * off it. RelationsApp.test.ts drives the same through the page and the stage.
 */

const PARENT: RelationshipType = {
    Id: 'parent', Name: 'Parent / child', Type: 'family',
    AToB: 'parent of', BToA: 'child of',
    AToBF: 'mother of', AToBM: 'father of', BToAF: 'daughter of', BToAM: 'son of', OneWay: 0,
}
const RIVAL: RelationshipType = {
    Id: 'rival', Name: 'Rival', Type: 'Hostile ',
    AToB: 'rival of', BToA: 'rival of', AToBF: '', AToBM: '', BToAF: '', BToAM: '', OneWay: 0,
}
const person = (id: string, extra: Partial<CharacterItem> = {}): CharacterItem => ({ ...blankCharacter(1), Id: id, Name: id, ...extra })
let nextId = 1
const tie = (kind: string, a: string, b: string, extra: Partial<CharacterRelationship> = {}): CharacterRelationship =>
    ({ ...blankRelation(a, 1, kind), Id: nextId++, Character2Id: b, ...extra })

const get = BackendAPI.GetTimelineRelations as unknown as ReturnType<typeof vi.fn>

/** Ada is Bo's mother; Bo and Cy were rivals from 1200 to 1210; Dee knows nobody; Eve is a ghost. */
async function loaded() {
    nextId = 1
    get.mockResolvedValue({
        Characters: [person('cy', { Faction: 'North' }), person('ada', { Gender: 'F', Faction: 'North' }), person('bo', { Faction: 'South' }), person('dee')],
        Relations: [tie('parent', 'ada', 'bo'), tie('rival', 'bo', 'cy', { StartYear: 1200, EndYear: 1210 }), tie('parent', 'eve', 'ada')],
        Types: [PARENT, RIVAL],
    })
    const d = useRelationsData(ref(7))
    await d.fetch()
    return d
}

beforeEach(() => get.mockReset())

describe('useRelationsData', () => {
    it('loads the timeline asked for, and an empty answer is an empty cast', async () => {
        const d = await loaded()
        expect(get).toHaveBeenCalledWith(7)
        expect(d.characters.value).toHaveLength(4)
        expect(d.relations.value).toHaveLength(3)
        get.mockResolvedValueOnce(null)
        await d.fetch()
        expect([d.characters.value, d.relations.value, d.charById.value.size]).toEqual([[], [], 0])
    })

    it('a failed load rejects, for the page to say', async () => {
        get.mockRejectedValueOnce(new Error('locked'))
        await expect(useRelationsData(ref(1)).fetch()).rejects.toThrow('locked')
    })

    it('ties to someone not in the cast are dropped; kinds are named once, sorted, trimmed and lower-case', async () => {
        const d = await loaded()
        expect(d.allEdges.value.map(e => [e.aId, e.bId])).toEqual([['ada', 'bo'], ['bo', 'cy']])
        expect(d.categories.value).toEqual(['family', 'hostile'])
        expect(d.sorted.value.map(c => c.Id)).toEqual(['ada', 'bo', 'cy', 'dee'])
        expect(d.loners.value.map(c => c.Id)).toEqual(['dee'])
        expect(d.range.value).toEqual({ min: 1200, max: 1210 })
    })

    it('the year only filters with the scrubber on; a hidden kind leaves the dated ties alone', async () => {
        const d = await loaded()
        d.year.value = 1300
        expect(d.asOfYear.value).toBeNull()
        expect(d.datedEdges.value).toHaveLength(2)
        d.yearOn.value = true
        expect(d.asOfYear.value).toBe(1300)
        expect(d.datedEdges.value.map(e => e.category)).toEqual(['family'])
        d.year.value = 1205
        d.hiddenCategories.value = ['hostile']
        expect(d.datedEdges.value).toHaveLength(2)
        expect(d.visibleEdges.value.map(e => e.category)).toEqual(['family'])
    })

    it('the search is trimmed, ignores case, keeps the name order and stops at eight', async () => {
        const d = await loaded()
        expect(d.matches.value).toEqual([])
        d.search.value = '  B '
        expect(d.matches.value.map(c => c.Id)).toEqual(['bo'])
        d.characters.value = Array.from({ length: 12 }, (_, i) => person(`n${String(i).padStart(2, '0')}`))
        d.search.value = 'n'
        expect(d.matches.value.map(c => c.Id)).toEqual(['n00', 'n01', 'n02', 'n03', 'n04', 'n05', 'n06', 'n07'])
    })

    it('the selected character and their ties, worded from their end, a ghost as someone', async () => {
        const d = await loaded()
        expect([d.selected.value, d.selectedTies.value]).toEqual([null, []])
        d.selectedId.value = 'ada'
        expect(d.selected.value?.Id).toBe('ada')
        expect(d.selectedTies.value.map(t => [t.otherId, t.other, t.label])).toEqual([
            ['bo', 'bo', 'mother of'],
            ['eve', 'someone', 'daughter of'],
        ])
        expect(d.selectedTies.value[0]!.color).toBe('#f59e0b')
        d.selectedId.value = 'nobody'
        expect([d.selected.value, d.selectedTies.value]).toEqual([null, []])
    })

    it('the path finder: nothing until both ends, the same twice, a route, and none', async () => {
        const d = await loaded()
        d.pathFrom.value = 'ada'
        expect([d.pathText.value, d.pathFound.value]).toEqual(['', null])
        d.pathTo.value = 'ada'
        expect(d.pathText.value).toBe('Pick two different characters.')
        expect(d.pathFound.value).toBeNull()
        d.pathTo.value = 'cy'
        expect(d.pathRoute.value).toEqual(['ada', 'bo', 'cy'])
        expect([...d.pathNodes.value]).toEqual(['ada', 'bo', 'cy'])
        expect(d.pathText.value).toContain('bo')
        d.pathTo.value = 'dee'
        expect(d.pathText.value).toBe('Nothing connects them — not through the relations recorded here.')
        expect(d.pathRoute.value).toEqual([])
    })

    it('a kind hidden from the picture still connects; a year when the tie did not hold does not', async () => {
        const d = await loaded()
        d.pathFrom.value = 'ada'
        d.pathTo.value = 'cy'
        d.hiddenCategories.value = ['hostile']
        expect(d.pathRoute.value).toEqual(['ada', 'bo', 'cy'])
        d.yearOn.value = true
        d.year.value = 1211
        expect(d.pathFound.value).toBeNull()
    })

    it('factions, the knots, and the chord by faction with a pick', async () => {
        const d = await loaded()
        expect(d.factionOf.value.get('ada')).toBe('North')
        expect(d.factionOf.value.get('dee')).toBe('')
        expect(d.factions.value).toEqual({ groups: [{ name: 'North', ids: ['ada', 'cy'] }, { name: 'South', ids: ['bo'] }], loose: ['dee'] })
        expect(d.clusters.value.get('ada')).toBe(d.clusters.value.get('bo'))
        expect(d.chordMatrix.value.names).toEqual(['North', 'South', 'No faction'])
        expect(d.chordPickLabel.value).toBe('')
        d.chordPick.value = { a: 0, b: 1 }
        expect(d.chordRows.value).toHaveLength(2)
        expect(d.chordPickLabel.value).toBe('North ↔ South — 2 ties')
        d.chordBy.value = 'kind'
        expect(d.chordMatrix.value.names).toEqual(['family', 'hostile'])
        d.hiddenCategories.value = ['hostile']
        expect(d.chordMatrix.value.names).toEqual(['family', 'hostile'])   // the ring keeps every kind; its counts drop
    })
})
