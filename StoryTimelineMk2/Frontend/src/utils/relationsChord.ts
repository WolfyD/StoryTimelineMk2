/**
 * The relations window's chord circle, as data: which groups go round it, the square of ties between
 * them, and what a clicked arc or ribbon is made of. The drawing is the page's; this is what it counts.
 */
import { categoryColor, type GraphEdge } from '@/utils/relationsGraph'
import { plural } from '@/utils/plural'

/** What goes round the circle. A faction groups people; a kind groups the ties themselves. */
export type ChordBy = 'faction' | 'kind'
/** The last arc or ribbon clicked. `b === null` is a whole arc, `a === b` a group's own loop. */
export interface ChordPick { a: number; b: number | null }

/** Everyone the writer never put in a faction still gets an arc — belonging to nothing is a fact. */
export const NO_FACTION = 'No faction'

export interface Factions { groups: { name: string; ids: string[] }[]; loose: string[] }

/**
 * The cast split by faction, for the sociogram's boxes and the chord's arcs. Alphabetical, so the
 * ring keeps its order across sessions instead of reshuffling every time somebody changes houses.
 * `people` comes in the order the members should be listed in.
 */
export function factionsOf(people: { Id: string; Faction?: string | null }[]): Factions {
    const by = new Map<string, string[]>()
    const loose: string[] = []
    for (const c of people) {
        const name = c.Faction?.trim()
        if (!name) { loose.push(c.Id); continue }
        const members = by.get(name)
        if (members) members.push(c.Id)
        else by.set(name, [c.Id])
    }
    const groups = [...by.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([name, ids]) => ({ name, ids }))
    return { groups, loose }
}

export interface ChordMatrix {
    by: ChordBy
    names: string[]
    counts: number[][]
    /** By kind: the kinds each person has. */
    has: Map<string, Set<number>>
    /** By faction: which group each person is in. */
    of: Map<string, number>
}

/**
 * The circle's groups and the square of ties between them, in whichever of the two readings is
 * switched on.
 *
 * **Faction** is the straight one: a group is a set of people, `counts[i][j]` is the ties running
 * between two of them and `counts[i][i]` the ties that stay at home.
 *
 * **Kind** groups the ties instead, and a person can be in several groups at once, so it asks a
 * different question: of everyone with a family tie, how many also have a hostile one? A ribbon is
 * the people who have both, and a group's own loop is the people who have only that kind. It is
 * about the cast, not about any one pair — two people almost never have two relations between
 * them, so a ribbon counted per pair would be an empty circle on real data.
 */
export function chordMatrix(by: ChordBy, edges: GraphEdge[], categories: string[], factions: Factions): ChordMatrix {
    const zeros = (n: number) => Array.from({ length: n }, () => Array.from({ length: n }, () => 0))

    if (by === 'kind') {
        const names = categories
        const idx = new Map(names.map((n, i) => [n, i]))
        const has = new Map<string, Set<number>>()
        for (const e of edges) {
            const k = idx.get(e.category)
            if (k === undefined) continue
            for (const id of [e.aId, e.bId]) {
                const there = has.get(id)
                if (there) there.add(k)
                else has.set(id, new Set([k]))
            }
        }
        const counts = zeros(names.length)
        for (const set of has.values()) {
            const ks = [...set]
            if (ks.length === 1) { counts[ks[0]!]![ks[0]!]! += 1; continue }
            for (let a = 0; a < ks.length; a++) {
                for (let b = a + 1; b < ks.length; b++) {
                    counts[ks[a]!]![ks[b]!]! += 1
                    counts[ks[b]!]![ks[a]!]! += 1
                }
            }
        }
        return { by, names, counts, has, of: new Map() }
    }

    const { groups, loose } = factions
    const names = groups.map(g => g.name)
    if (loose.length) names.push(NO_FACTION)
    const of = new Map<string, number>()
    for (const [i, g] of groups.entries()) for (const id of g.ids) of.set(id, i)
    for (const id of loose) of.set(id, names.length - 1)

    const counts = zeros(names.length)
    for (const e of edges) {
        const i = of.get(e.aId)
        const j = of.get(e.bId)
        if (i === undefined || j === undefined) continue
        counts[i]![j]! += 1
        if (i !== j) counts[j]![i]! += 1
    }
    return { by, names, counts, has: new Map(), of }
}

/** Does a tie between groups `i` and `j` belong to what was clicked? */
export function inPick(i: number, j: number, pick: ChordPick): boolean {
    if (pick.b === null) return i === pick.a || j === pick.a
    return (i === pick.a && j === pick.b) || (i === pick.b && j === pick.a)
}

export interface ChordRow { key: string; id: string; text: string; sub: string; color: string }

/** What the clicked arc or ribbon is actually made of: ties by name, or people by name. */
export function chordRows(pick: ChordPick | null, m: ChordMatrix, edges: GraphEdge[], nameOf: (id: string) => string): ChordRow[] {
    if (!pick) return []
    const rows: ChordRow[] = []

    if (m.by === 'kind') {
        for (const [id, set] of m.has) {
            const keep = pick.b === null
                ? set.has(pick.a)
                // A group's own loop is the people who have that kind and nothing else, which is
                // exactly what the matrix counted — so the list has to agree with the ribbon.
                : pick.a === pick.b
                    ? set.size === 1 && set.has(pick.a)
                    : set.has(pick.a) && set.has(pick.b)
            if (!keep) continue
            rows.push({
                key: id, id, text: nameOf(id),
                sub: [...set].map(k => m.names[k] ?? '').sort().join(', '),
                color: categoryColor(m.names[pick.a] ?? ''),
            })
        }
        return rows.sort((a, b) => a.text.localeCompare(b.text))
    }

    for (const e of edges) {
        const i = m.of.get(e.aId)
        const j = m.of.get(e.bId)
        if (i === undefined || j === undefined || !inPick(i, j, pick)) continue
        rows.push({
            key: String(e.id), id: e.aId,
            text: `${nameOf(e.aId)} — ${nameOf(e.bId)}`,
            sub: e.kind,
            color: categoryColor(e.category),
        })
    }
    return rows.sort((a, b) => a.text.localeCompare(b.text))
}

/** The heading over that list: what was clicked, and how much of it there is. */
export function chordPickLabel(pick: ChordPick | null, m: ChordMatrix, count: number): string {
    if (!pick) return ''
    const a = m.names[pick.a] ?? ''
    const what = plural(count, m.by === 'kind' ? 'character' : 'tie')
    if (pick.b === null) return `${a} — ${what}`
    if (pick.a === pick.b) return m.by === 'kind' ? `${a} only — ${what}` : `Inside ${a} — ${what}`
    const joiner = m.by === 'kind' ? 'and' : '↔'
    return `${a} ${joiner} ${m.names[pick.b] ?? ''} — ${what}`
}
