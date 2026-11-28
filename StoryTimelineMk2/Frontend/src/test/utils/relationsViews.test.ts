import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref, computed } from 'vue'

/**
 * The relations window's six laid-out views, each drawn onto a fake stage from a small cast. The
 * layouts behind them are relationsGraph.test and relationsLayouts.test; the discs and the fitting
 * are relationsStage.test; switching between views and what the sidebar does is RelationsApp.test.
 */

vi.mock('konva', async () => ({ default: (await import('@/test/utils/fakeKonva')).Konva }))

import * as V from '@/utils/relationsViews'
import * as G from '@/utils/relationsGraph'
import * as L from '@/utils/relationsLayouts'
import { createStage, FRAME_R, type RelStage, type DiscHooks } from '@/utils/relationsStage'
import { factionsOf, chordMatrix, type ChordBy, type ChordPick } from '@/utils/relationsChord'
import { relationLabel } from '@/utils/characterRelations'
import { konvaState, resetKonva } from '@/test/utils/fakeKonva'
import type { CharacterItem, CharacterRelationship, RelationshipType } from '@/types/models'

const person = (Id: string, Name: string, over: Partial<CharacterItem> = {}) => ({
    Id, Name, FirstName: Name, LastName: '', Faction: null, Gender: null, PortraitPath: null, Color: '#336699',
    BirthYear: null, DeathYear: null, BirthGranularity: 0, DeathGranularity: 0,
    ...over,
}) as CharacterItem

const tie = (Id: number, a: string, b: string, RelationshipType: string) => ({
    Id, Character1Id: a, Character2Id: b, RelationshipType, Notes: null,
    StartYear: null, StartGranularity: 0, EndYear: null, EndGranularity: 0,
    RelationshipStrength: 60, RelationshipModifier: null, RelationshipDegree: null, TimelineId: 7,
}) as unknown as CharacterRelationship

const kindOf = (Id: string, Type: string, AToB: string, BToA: string) =>
    ({ Id, Name: Id, Type, AToB, BToA, AToBF: null, AToBM: null, BToAF: null, BToAM: null, OneWay: 0 }) as unknown as RelationshipType

/** Ada is Bo's mother and dead by 1260; Bo is Cy's friend; Dee is undated and knows nobody. */
function setup() {
    const characters = ref<CharacterItem[]>([
        person('ada', 'Ada', { Faction: 'Mill', Gender: 'female', BirthYear: 1200, DeathYear: 1260 }),
        person('bo', 'Bo', { Faction: 'Mill', Gender: 'male', BirthYear: 1225 }),
        person('cy', 'Cy', { Faction: 'Keep', BirthYear: 1230 }),
        person('dee', 'Dee'),
    ])
    const relations = ref<CharacterRelationship[]>([tie(1, 'ada', 'bo', 'parent'), tie(2, 'bo', 'cy', 'friend')])
    const types = [kindOf('parent', 'family', 'parent of', 'child of'), kindOf('friend', 'social', 'friend of', 'friend of')]
    const typeById = computed(() => new Map(types.map(t => [t.Id, t])))
    const charById = computed(() => new Map(characters.value.map(c => [c.Id, c])))
    const relById = computed(() => new Map(relations.value.map(r => [r.Id, r])))
    const sorted = computed(() => [...characters.value].sort((a, b) => a.Name.localeCompare(b.Name)))
    const datedEdges = computed(() => G.buildEdges(relations.value, typeById.value, new Set(characters.value.map(c => c.Id))))
    const hidden = ref<string[]>([])
    const visibleEdges = computed(() => datedEdges.value.filter(e => !hidden.value.includes(e.category)))
    const factions = computed(() => factionsOf(sorted.value))
    const pathFrom = ref('')
    const pathTo = ref('')
    const pathFound = computed(() => pathFrom.value && pathTo.value && pathFrom.value !== pathTo.value
        ? G.shortestPath(datedEdges.value, pathFrom.value, pathTo.value) : null)
    const chordBy = ref<ChordBy>('faction')
    const categories = computed(() => [...new Set(datedEdges.value.map(e => e.category))].sort())
    const flags = { panned: false }
    const v = {
        characters, relations, sorted, charById, relById, typeById, visibleEdges, datedEdges,
        clusters: computed(() => L.communities(sorted.value.map(c => c.Id), visibleEdges.value)),
        factionOf: computed(() => new Map(characters.value.map(c => [c.Id, c.Faction ?? '']))),
        factions,
        selectedId: ref<string | null>(null),
        treeRootId: ref<string | null>(null),
        pathFrom, pathTo, pathFound,
        pathRoute: computed(() => pathFound.value?.nodes ?? []),
        pathText: ref(''),
        showPath: ref(false),
        treeShown: ref<string[]>([]),
        asOfYear: ref<number | null>(null),
        arcSpread: ref(50),
        arcRows: ref(false),
        crossFade: ref(100),
        chordMatrix: computed(() => chordMatrix(chordBy.value, visibleEdges.value, categories.value, factions.value)),
        chordPick: ref<ChordPick | null>(null),
        groupColours: ref<Record<string, string>>({}),
        haloOn: ref(true),
        chainWrap: ref(false),
        treeEmpty: ref(false),
        panned: () => flags.panned,
    } satisfies V.RelViews
    const on = { selected: () => v.selectedId.value, click: vi.fn(), open: vi.fn(), menu: vi.fn(), grab: vi.fn(), drop: vi.fn() } as DiscHooks
    const s = createStage(document.createElement('div'), on)
    return { v, s, hidden, chordBy, flags }
}

/** Every node under a group, of one kind. */
const all = (g: any, kind: string): any[] => g.find(kind)
const texts = (g: any): string[] => all(g, 'Text').map(t => t.attrs.text)
const disc = (s: RelStage, id: string) => s.shapes.get(id) as any

beforeEach(() => resetKonva())

it('every view starts from an empty stage, so drawing one twice draws it once', () => {
    const { v, s } = setup()
    v.pathFrom.value = 'ada'
    v.pathTo.value = 'cy'
    for (const build of [V.buildMatrix, V.buildTree, V.buildArc, V.buildSociogram, V.buildChord, V.buildChain]) {
        build(s, v)
        const once = [s.links.children.length, s.nodes.children.length]
        build(s, v)
        expect([s.links.children.length, s.nodes.children.length], build.name).toEqual(once)
    }
})

describe('the matrix', () => {
    const CELL = 22
    const GUTTER = 150
    const order = (v: V.RelViews) => L.matrixOrder(v.sorted.value.map(c => c.Id), v.visibleEdges.value, v.clusters.value, v.factionOf.value)
    const sheetOf = (s: RelStage) => s.nodes.children[0] as any
    const filled = (s: RelStage) => all(s.links, 'Rect').filter(r => r.attrs.cornerRadius === 3 && r.attrs.fill)

    it('names everyone down the side and across the top, and fills both halves for each tie', () => {
        const { v, s, hidden } = setup()
        V.buildMatrix(s, v)
        for (const name of ['Ada', 'Bo', 'Cy', 'Dee']) expect(texts(s.nodes).filter(t => t === name)).toHaveLength(2)
        expect(filled(s)).toHaveLength(4)
        expect(all(s.nodes, 'Text').filter(t => t.attrs.rotation === -90)).toHaveLength(4)
        hidden.value = ['social']
        V.buildMatrix(s, v)
        expect(filled(s)).toHaveLength(2)
    })

    it('bands the selected row and column, and marks the pair the finder is asking about', () => {
        const { v, s } = setup()
        const bands = () => all(s.links, 'Rect').filter(r => r.attrs.fill === '#6366f1')
        const pair = () => all(s.links, 'Rect').filter(r => r.attrs.stroke === '#f8fafc')
        V.buildMatrix(s, v)
        expect(bands()).toHaveLength(0)
        expect(pair()).toHaveLength(0)
        v.selectedId.value = 'bo'
        v.pathFrom.value = 'ada'
        v.pathTo.value = 'dee'
        V.buildMatrix(s, v)
        expect(bands()).toHaveLength(2)
        expect(pair()).toHaveLength(2)
    })

    it('reads a click on a square as the pair, and on the diagonal as the person', () => {
        const { v, s } = setup()
        V.buildMatrix(s, v)
        const o = order(v)
        konvaState.pointer = { x: 2 * CELL + 5, y: 5 }
        sheetOf(s).fire('click')
        expect([v.pathFrom.value, v.pathTo.value]).toEqual([o[0], o[2]])
        konvaState.pointer = { x: 3 * CELL + 5, y: 3 * CELL + 5 }
        sheetOf(s).fire('click')
        expect(v.selectedId.value).toBe(o[3])
    })

    it('ignores the click that ends a pan, and one off the end of the grid', () => {
        const { v, s, flags } = setup()
        V.buildMatrix(s, v)
        flags.panned = true
        konvaState.pointer = { x: 5, y: 2 * CELL + 5 }
        sheetOf(s).fire('click')
        expect(v.pathFrom.value).toBe('')
        flags.panned = false
        konvaState.pointer = { x: 9 * CELL, y: 5 }
        sheetOf(s).fire('click')
        expect([v.pathFrom.value, v.selectedId.value]).toEqual(['', null])
    })

    it('fills A from a name down the side and B from one across the top, selecting them either way', () => {
        const { v, s, flags } = setup()
        V.buildMatrix(s, v)
        const label = (name: string, top: boolean) =>
            all(s.nodes, 'Text').find(t => t.attrs.text === name && (t.attrs.rotation === -90) === top)
        label('Cy', false).fire('click')
        expect([v.pathFrom.value, v.selectedId.value]).toEqual(['cy', 'cy'])
        label('Dee', true).fire('click')
        expect([v.pathTo.value, v.selectedId.value]).toEqual(['dee', 'dee'])
        flags.panned = true
        label('Ada', false).fire('click')
        expect(v.pathFrom.value).toBe('cy')
    })

    it('shows a crosshair over the grid and a pointer over a name', () => {
        const { v, s } = setup()
        V.buildMatrix(s, v)
        sheetOf(s).fire('mouseenter')
        expect(s.stage.container().style.cursor).toBe('crosshair')
        all(s.nodes, 'Text')[0].fire('mouseenter')
        expect(s.stage.container().style.cursor).toBe('pointer')
        all(s.nodes, 'Text')[0].fire('mouseleave')
        expect(s.stage.container().style.cursor).toBe('default')
    })

    it('numbers the steps of a route through somebody, only with the route switched on', () => {
        const { v, s } = setup()
        v.pathFrom.value = 'ada'
        v.pathTo.value = 'cy'
        V.buildMatrix(s, v)
        expect(texts(s.links)).toEqual([])
        v.showPath.value = true
        V.buildMatrix(s, v)
        expect(texts(s.links)).toEqual(['1', '2'])
        expect(all(s.links, 'Line').filter(l => l.attrs.dash)).toHaveLength(1)
    })

    it('fits the whole grid', () => {
        const { v, s } = setup()
        V.buildMatrix(s, v)
        const size = GUTTER + 4 * CELL + 10
        expect(s.stage.position()).toEqual({ x: (800 - size) / 2, y: (600 - size) / 2 })
    })
})

describe('the genogram', () => {
    it('draws the family round the root, framed, the root ringed and the dead crossed', () => {
        const { v, s } = setup()
        v.treeRootId.value = 'ada'
        V.buildTree(s, v)
        expect(v.treeEmpty.value).toBe(false)
        expect([...s.shapes.keys()].sort()).toEqual(['ada', 'bo'])
        expect(disc(s, 'ada').findOne('Circle').attrs.strokeWidth).toBe(5)
        expect(disc(s, 'bo').findOne('Circle').attrs.strokeWidth).toBe(2.5)
        // A woman's frame is a circle, a man's a square; Ada died in 1260.
        expect(all(disc(s, 'ada'), 'Circle').some(c => c.attrs.radius === FRAME_R)).toBe(true)
        expect(all(disc(s, 'bo'), 'Rect')).toHaveLength(1)
        expect(all(disc(s, 'ada'), 'Line')).toHaveLength(1)
        expect(all(disc(s, 'bo'), 'Line')).toHaveLength(0)
        // The union square between parent and child.
        expect(all(s.links, 'Rect')).toHaveLength(1)
    })

    it('roots on the selection when nobody was asked for, and says when the root has nobody', () => {
        const { v, s } = setup()
        v.selectedId.value = 'dee'
        V.buildTree(s, v)
        expect(v.treeEmpty.value).toBe(true)
        expect([...s.shapes.keys()]).toEqual(['dee'])
        v.selectedId.value = null
        V.buildTree(s, v)
        expect(v.treeEmpty.value).toBe(true)
        expect(s.shapes.size).toBe(0)
    })

    it('lays the ties it is not built from over it, only the kinds ticked', () => {
        const { v, s } = setup()
        v.relations.value = [...v.relations.value, tie(3, 'ada', 'bo', 'friend')]
        v.treeRootId.value = 'ada'
        const overlay = () => all(s.links, 'Line').filter(l => l.attrs.tension === 0.5)
        V.buildTree(s, v)
        expect(overlay()).toHaveLength(0)
        v.treeShown.value = ['social']
        V.buildTree(s, v)
        expect(overlay()).toHaveLength(1)
    })

    it('numbers the people on a route found inside the chart', () => {
        const { v, s } = setup()
        v.treeRootId.value = 'ada'
        v.pathFrom.value = 'ada'
        v.pathTo.value = 'bo'
        const rings = () => all(s.nodes, 'Circle').filter(c => c.attrs.radius === FRAME_R + 7)
        V.buildTree(s, v)
        expect(rings()).toHaveLength(0)
        v.showPath.value = true
        V.buildTree(s, v)
        expect(rings()).toHaveLength(2)
        expect(s.nodes.children.filter((n: any) => n.className === 'Text').map((t: any) => t.attrs.text)).toEqual(['1', '2'])
        // Cy is not on Ada's chart, so there is no route to draw to them.
        v.pathTo.value = 'cy'
        V.buildTree(s, v)
        expect(rings()).toHaveLength(0)
    })
})

describe('the arc', () => {
    const bowOf = (s: RelStage, category: string) =>
        all(s.links, 'Line').find(l => l.attrs.tension === 0.5 && l.attrs.stroke === G.categoryColor(category))

    it('puts everyone along the line with their birth year, and the undated past a fence', () => {
        const { v, s } = setup()
        V.buildArc(s, v)
        expect(s.shapes.size).toBe(4)
        expect(texts(disc(s, 'ada'))).toContain('1200')
        expect(texts(disc(s, 'dee'))).toContain('—')
        expect(texts(s.links)).toContain('no birth year')
        expect(disc(s, 'dee').x()).toBeGreaterThan(disc(s, 'cy').x())
    })

    it("leaves the selected person's ties lit and fades everyone else's", () => {
        const { v, s } = setup()
        V.buildArc(s, v)
        expect([bowOf(s, 'family').attrs.opacity, bowOf(s, 'social').attrs.opacity]).toEqual([0.85, 0.85])
        v.selectedId.value = 'cy'
        V.buildArc(s, v)
        expect([bowOf(s, 'family').attrs.opacity, bowOf(s, 'social').attrs.opacity]).toEqual([0.1, 0.85])
        expect(disc(s, 'cy').findOne('Circle').attrs.strokeWidth).toBe(5)
    })

    it('drops a generation a row in rows, and labels the rows', () => {
        const { v, s } = setup()
        V.buildArc(s, v)
        expect(disc(s, 'bo').y()).toBe(disc(s, 'ada').y())
        v.arcRows.value = true
        V.buildArc(s, v)
        expect(disc(s, 'bo').y()).toBeGreaterThan(disc(s, 'ada').y())
        expect(texts(s.links)).toEqual(expect.arrayContaining(['generation 1', 'generation 2']))
    })
})

describe('the sociogram', () => {
    const lineOf = (s: RelStage, category: string) =>
        all(s.links, 'Line').find(l => l.attrs.stroke === G.categoryColor(category))

    it('boxes each faction and fades the ties that stay inside one', () => {
        const { v, s } = setup()
        V.buildSociogram(s, v)
        expect(texts(s.links)).toEqual(expect.arrayContaining(['Mill', 'Keep']))
        expect(s.shapes.size).toBe(4)
        expect(lineOf(s, 'family').attrs.opacity).toBe(0.12)
        expect(lineOf(s, 'social').attrs.opacity).toBe(0.85)
    })

    it('turns the crossings down with the slider, and keeps the selected person lit whatever it says', () => {
        const { v, s } = setup()
        v.crossFade.value = 50
        V.buildSociogram(s, v)
        expect(lineOf(s, 'social').attrs.opacity).toBeCloseTo(0.425)
        v.selectedId.value = 'ada'
        V.buildSociogram(s, v)
        expect(lineOf(s, 'family').attrs.opacity).toBe(0.9)
        expect(lineOf(s, 'social').attrs.opacity).toBeCloseTo(0.425 * 0.35)
    })
})

describe('the chord', () => {
    const ribbons = (s: RelStage) => s.nodes.children.filter((n: any) => n.className === 'Shape')
    const arcs = (s: RelStage) => s.nodes.children.filter((n: any) => n.className === 'Arc')

    it('centres the circle on the stage and names every group round it', () => {
        const { v, s } = setup()
        V.buildChord(s, v)
        expect(s.stage.position()).toEqual({ x: 400, y: 300 })
        expect(texts(s.nodes).sort()).toEqual([...v.chordMatrix.value.names].sort())
        expect(ribbons(s).length).toBeGreaterThan(0)
    })

    it('picks out a ribbon or a group on a click, and lets it go on a second', () => {
        const { v, s } = setup()
        V.buildChord(s, v)
        const r = ribbons(s).at(-1)!
        r.fire('click')
        const pick = v.chordPick.value!
        expect(pick).not.toBeNull()
        V.buildChord(s, v)
        expect(ribbons(s).at(-1)!.attrs.opacity).toBe(0.85)
        ribbons(s).at(-1)!.fire('click')
        expect(v.chordPick.value).toBeNull()
        V.buildChord(s, v)
        arcs(s)[0].fire('click')
        expect(v.chordPick.value).toEqual({ a: 0, b: null })
        V.buildChord(s, v)
        expect(arcs(s).map((a: any) => a.attrs.opacity)).toEqual([1, ...arcs(s).slice(1).map(() => 0.35)])
        expect(arcs(s).length).toBeGreaterThan(1)
        arcs(s)[0].fire('click')
        expect(v.chordPick.value).toBeNull()
    })
})

describe('the chain', () => {
    it('asks for two people until there is a route, or says why there is none', () => {
        const { v, s } = setup()
        V.buildChain(s, v)
        expect(texts(s.nodes)[0]).toContain('Pick two people')
        v.pathText.value = 'Nothing connects them.'
        V.buildChain(s, v)
        expect(texts(s.nodes)).toEqual(['Nothing connects them.'])
        expect(s.shapes.size).toBe(0)
    })

    it('draws the route in order, each step worded from the end it starts at, over the discs', () => {
        const { v, s } = setup()
        v.pathFrom.value = 'ada'
        v.pathTo.value = 'cy'
        V.buildChain(s, v)
        expect(['ada', 'bo', 'cy'].map(id => disc(s, id).x())).toEqual(['ada', 'bo', 'cy'].map(id => disc(s, id).x()).sort((a, b) => a - b))
        expect(disc(s, 'bo').attrs.draggable).toBe(true)
        const said = [
            relationLabel(v.relations.value[0]!, 'ada', v.typeById.value.get('parent'), 'female'),
            relationLabel(v.relations.value[1]!, 'bo', v.typeById.value.get('friend'), 'male'),
        ]
        const words = s.nodes.children.slice(-2).map((t: any) => t.attrs.text)
        expect(words).toEqual(said)
    })

    it('hangs the people a step also knows off it, small and nameless, unless the side circles are off', () => {
        const { v, s } = setup()
        v.relations.value = [...v.relations.value, tie(3, 'cy', 'dee', 'friend')]
        v.pathFrom.value = 'ada'
        v.pathTo.value = 'bo'
        V.buildChain(s, v)
        expect(disc(s, 'cy').scaleX()).toBe(0.46)
        expect(disc(s, 'cy').findOne('.label')).toBeUndefined()
        const spokes = () => all(s.links, 'Line').filter(l => l.attrs.strokeWidth === 1.4)
        expect(spokes()).toHaveLength(1)
        v.haloOn.value = false
        V.buildChain(s, v)
        expect(s.shapes.has('cy')).toBe(false)
        expect(spokes()).toHaveLength(0)
    })

    it('drags a step with its ring and its lines, and leaves a satellite where it is put', () => {
        const { v, s } = setup()
        v.relations.value = [...v.relations.value, tie(3, 'bo', 'dee', 'friend')]
        v.pathFrom.value = 'ada'
        v.pathTo.value = 'bo'
        V.buildChain(s, v)
        const bo = disc(s, 'bo')
        const dee = disc(s, 'dee')
        const off = { x: dee.x() - bo.x(), y: dee.y() - bo.y() }
        bo.position({ x: bo.x() + 50, y: bo.y() + 30 })
        bo.fire('dragmove')
        expect({ x: dee.x() - bo.x(), y: dee.y() - bo.y() }).toEqual(off)
        const route = all(s.links, 'Line').find(l => l.attrs.strokeWidth === 4.5)
        expect(route.attrs.points.slice(2)).toEqual([bo.x(), bo.y()])
        dee.position({ x: dee.x() + 10, y: dee.y() })
        dee.fire('dragmove')
        bo.position({ x: bo.x() - 50, y: bo.y() })
        bo.fire('dragmove')
        expect(dee.x() - bo.x()).toBe(off.x + 10)
    })
})
