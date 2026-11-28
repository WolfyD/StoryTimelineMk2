import { describe, it, expect } from 'vitest'
import { factionsOf, chordMatrix, inPick, chordRows, chordPickLabel, NO_FACTION } from '@/utils/relationsChord'
import { categoryColor, type GraphEdge } from '@/utils/relationsGraph'

let next = 1
const edge = (aId: string, bId: string, category: string, kind = category): GraphEdge =>
    ({ id: next++, aId, bId, category, kind, strength: 50, modifier: null })
const names: Record<string, string> = { a: 'Ann', b: 'Bo', c: 'Cy', d: 'Di', e: 'Ed' }
const nameOf = (id: string) => names[id] ?? 'someone'

describe('factionsOf', () => {
    it('one group per faction, alphabetical, members in the order given; no faction is loose', () => {
        const f = factionsOf([
            { Id: 'a', Faction: 'Wolves' }, { Id: 'b', Faction: ' Bears ' }, { Id: 'c', Faction: 'Wolves' },
            { Id: 'd', Faction: '  ' }, { Id: 'e', Faction: null }, { Id: 'f' },
        ])
        expect(f.groups).toEqual([{ name: 'Bears', ids: ['b'] }, { name: 'Wolves', ids: ['a', 'c'] }])
        expect(f.loose).toEqual(['d', 'e', 'f'])
    })
})

describe('chordMatrix', () => {
    const factions = { groups: [{ name: 'F1', ids: ['a', 'b'] }, { name: 'F2', ids: ['c'] }], loose: ['d'] }

    it('by faction: the ties between groups both ways, a group\'s own once, the factionless an arc of their own', () => {
        const m = chordMatrix('faction', [edge('a', 'b', 'family'), edge('a', 'c', 'hostile'), edge('c', 'd', 'friend')], [], factions)
        expect(m.names).toEqual(['F1', 'F2', NO_FACTION])
        expect(m.counts).toEqual([[1, 1, 0], [1, 0, 1], [0, 1, 0]])
        expect(m.of.get('d')).toBe(2)
    })

    it('by faction: no arc for the factionless when there are none, and a tie to a stranger counts nowhere', () => {
        const m = chordMatrix('faction', [edge('a', 'zz', 'family')], [], { groups: factions.groups, loose: [] })
        expect(m.names).toEqual(['F1', 'F2'])
        expect(m.counts.flat().every(n => n === 0)).toBe(true)
    })

    it('by kind: a ribbon is the people with both kinds, a loop the people with only the one', () => {
        // a has family and hostile; b and d and e family only; c hostile only.
        const m = chordMatrix('kind', [edge('a', 'b', 'family'), edge('a', 'c', 'hostile'), edge('d', 'e', 'family'), edge('a', 'e', 'unlisted')],
            ['family', 'hostile'], factions)
        expect(m.names).toEqual(['family', 'hostile'])
        expect(m.counts).toEqual([[3, 1], [1, 1]])
        expect([...m.has.get('a')!]).toEqual([0, 1])
    })
})

describe('inPick', () => {
    it('a whole arc takes every tie touching it; a ribbon its two ends, either way round', () => {
        expect(inPick(0, 2, { a: 2, b: null })).toBe(true)
        expect(inPick(0, 1, { a: 2, b: null })).toBe(false)
        expect(inPick(1, 0, { a: 0, b: 1 })).toBe(true)
        expect(inPick(0, 0, { a: 0, b: 1 })).toBe(false)
        expect(inPick(1, 1, { a: 1, b: 1 })).toBe(true)
    })
})

describe('chordRows and chordPickLabel', () => {
    const factions = { groups: [{ name: 'F1', ids: ['a', 'b'] }, { name: 'F2', ids: ['c'] }], loose: [] }
    // Ann's hostile tie comes first, so her kinds are met out of order and the list has to sort them.
    const edges = [edge('a', 'c', 'hostile', 'rival'), edge('b', 'a', 'family', 'sister'), edge('b', 'c', 'friend')]

    it('nothing picked is nothing listed and no heading', () => {
        const m = chordMatrix('faction', edges, [], factions)
        expect(chordRows(null, m, edges, nameOf)).toEqual([])
        expect(chordPickLabel(null, m, 0)).toBe('')
    })

    it('by faction: a ribbon lists its ties by name, sorted, with the kind and its colour', () => {
        const m = chordMatrix('faction', edges, [], factions)
        const rows = chordRows({ a: 1, b: 0 }, m, edges, nameOf)
        expect(rows.map(r => [r.text, r.sub, r.id])).toEqual([['Ann — Cy', 'rival', 'a'], ['Bo — Cy', 'friend', 'b']])
        expect(rows[0]!.color).toBe(categoryColor('hostile'))
        expect(chordPickLabel({ a: 1, b: 0 }, m, rows.length)).toBe('F2 ↔ F1 — 2 ties')
        expect(chordPickLabel({ a: 0, b: 0 }, m, 1)).toBe('Inside F1 — 1 tie')
        expect(chordPickLabel({ a: 0, b: null }, m, 3)).toBe('F1 — 3 ties')
    })

    it('by kind: an arc lists its people with every kind they have; a loop only those with nothing else', () => {
        const m = chordMatrix('kind', edges, ['family', 'friend', 'hostile'], factions)
        expect(chordRows({ a: 0, b: null }, m, edges, nameOf).map(r => [r.text, r.sub])).toEqual([['Ann', 'family, hostile'], ['Bo', 'family, friend']])
        // Cy has friend and hostile, so is nobody's loop; the friend–hostile ribbon is Cy alone.
        expect(chordRows({ a: 2, b: 2 }, m, edges, nameOf)).toEqual([])
        expect(chordRows({ a: 1, b: 2 }, m, edges, nameOf).map(r => r.text)).toEqual(['Cy'])
        expect(chordPickLabel({ a: 2, b: 2 }, m, 0)).toBe('hostile only — 0 characters')
        expect(chordPickLabel({ a: 1, b: 2 }, m, 1)).toBe('friend and hostile — 1 character')
    })

    it('a name it does not know is "someone"', () => {
        const m = chordMatrix('faction', [edge('a', 'c', 'hostile')], [], factions)
        expect(chordRows({ a: 0, b: 1 }, m, [edge('a', 'c', 'hostile')], () => 'someone')[0]!.text).toBe('someone — someone')
    })
})
