import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref, computed, effectScope } from 'vue'

/**
 * The relations window's Knots view on its own: the sim, the blobs behind the knots and the pinned
 * positions. The forces themselves are relationsGraph.test; switching to and from the view, the
 * sliders and the menu's unpin items are RelationsApp.test.
 */

vi.mock('konva', async () => ({ default: (await import('@/test/utils/fakeKonva')).Konva }))
vi.mock('@/bridge/api', () => ({ BackendAPI: { GetMiscSetting: vi.fn(), SetMiscSetting: vi.fn() } }))

import { useKnotsGraph } from '@/composables/useKnotsGraph'
import { BackendAPI } from '@/bridge/api'
import * as G from '@/utils/relationsGraph'
import * as L from '@/utils/relationsLayouts'
import { createStage, type RelStage, type DiscHooks } from '@/utils/relationsStage'
import { resetKonva } from '@/test/utils/fakeKonva'
import type { CharacterItem, CharacterRelationship, RelationshipType } from '@/types/models'

const api = BackendAPI as unknown as { GetMiscSetting: ReturnType<typeof vi.fn>; SetMiscSetting: ReturnType<typeof vi.fn> }

const person = (Id: string, over: Partial<CharacterItem> = {}) => ({
    Id, Name: Id[0]!.toUpperCase() + Id.slice(1), FirstName: Id[0]!.toUpperCase() + Id.slice(1), LastName: '', Gender: null, PortraitPath: null, Color: '#336699',
    BirthYear: null, DeathYear: null, ...over,
}) as CharacterItem

const tie = (Id: number, a: string, b: string) => ({
    Id, Character1Id: a, Character2Id: b, RelationshipType: 'friend', RelationshipStrength: 60,
    RelationshipModifier: null, StartYear: null, EndYear: null,
}) as unknown as CharacterRelationship

const friend = { Id: 'friend', Name: 'friend', Type: 'social', AToB: 'friend of', BToA: 'friend of' } as unknown as RelationshipType

let frames: FrameRequestCallback[] = []
/** Runs the frames asked for so far, and says whether the sim asked for another. */
const frame = () => { const now = frames.splice(0); for (const f of now) f(0); return frames.length > 0 }

/**
 * Ada, Bo and Cy all know each other, Bo the most; Dee and Eve are a pair; Fay knows nobody.
 * Ada was born in 1200 and died in 1260.
 */
function setup(over: { active?: boolean } = {}) {
    const characters = ref([
        person('ada', { BirthYear: 1200, DeathYear: 1260 }), person('bo'), person('cy'),
        person('dee'), person('eve'), person('fay'),
    ])
    const relations = ref([tie(1, 'ada', 'bo'), tie(2, 'bo', 'cy'), tie(3, 'ada', 'cy'), tie(4, 'dee', 'eve'), tie(5, 'bo', 'fay')])
    const allEdges = computed(() => G.buildEdges(relations.value, new Map([['friend', friend]]), new Set(characters.value.map(c => c.Id))))
    const hidden = ref<number[]>([5])
    const visibleEdges = computed(() => allEdges.value.filter(e => !hidden.value.includes(e.id)))
    const selectedId = ref<string | null>(null)
    const asOfYear = ref<number | null>(null)
    const pathNodes = ref(new Set<string>())
    const failed = vi.fn()
    const active = ref(over.active ?? true)
    const on = { selected: () => null, click: vi.fn(), open: vi.fn(), menu: vi.fn(), grab: vi.fn(), drop: vi.fn() } as DiscHooks
    let s: RelStage | null = createStage(document.createElement('div'), on)
    const scope = effectScope()
    const knots = scope.run(() => useKnotsGraph({
        stage: () => s, active: () => active.value, timelineId: ref(7), characters, allEdges, visibleEdges,
        clusters: computed(() => L.communities(characters.value.map(c => c.Id), visibleEdges.value)),
        selectedId, asOfYear, pathNodes, knotRoom: ref(50), failed,
    }))!
    return { knots, s: s!, scope, failed, selectedId, asOfYear, pathNodes, hidden, active, characters, noStage: () => { s = null } }
}

const line = (s: RelStage, id: number) => s.links.findOne(`.edge-${id}`) as any
const disc = (s: RelStage, id: string) => s.shapes.get(id) as any
const hullTexts = (s: RelStage) => (s.hulls as any).find('Text').map((t: any) => t.attrs.text)
/** What the last write of the pinned positions said. */
const savedPins = () => JSON.parse(api.SetMiscSetting.mock.calls.at(-1)![1])

beforeEach(() => {
    resetKonva()
    frames = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    vi.stubGlobal('cancelAnimationFrame', () => { frames = [] })
    // Only the timeouts: the frames are the stub above, run by hand.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    api.GetMiscSetting.mockReset().mockResolvedValue(null)
    api.SetMiscSetting.mockReset().mockResolvedValue(undefined)
})
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('pinned positions', () => {
    it('puts whoever was dragged back where they were left, and nobody else', async () => {
        const { knots, s } = setup()
        api.GetMiscSetting.mockResolvedValue({ value: JSON.stringify({ bo: { x: 11, y: 22 } }) })
        await knots.loadPinned()
        expect(api.GetMiscSetting).toHaveBeenCalledWith('relations_positions', 7)
        knots.build()
        expect(knots.spot('bo')).toMatchObject({ x: 11, y: 22, pinned: true })
        expect(knots.spot('ada')?.pinned).toBeFalsy()
        expect(disc(s, 'bo').position()).toEqual({ x: 11, y: 22 })
    })

    it('starts loose on a setting that is not a layout, saying so only when it could not be read', async () => {
        const { knots, failed } = setup()
        for (const value of ['null', '', '5']) {
            api.GetMiscSetting.mockResolvedValue({ value })
            await knots.loadPinned()
            knots.build()
            expect(knots.spot('bo')?.pinned, value).toBeFalsy()
        }
        expect(failed).not.toHaveBeenCalled()
        // A number is not a layout: kept, the next drop would have nowhere to go.
        knots.drop('cy', 1, 2)
        await vi.advanceTimersByTimeAsync(600)
        expect(savedPins()).toEqual({ cy: { x: 1, y: 2 } })
        api.GetMiscSetting.mockResolvedValue({ value: '{not json' })
        await knots.loadPinned()
        api.GetMiscSetting.mockRejectedValue(new Error('locked'))
        await knots.loadPinned()
        expect(failed.mock.calls.map(c => c[0])).toEqual([
            'Could not read where you put them, so they start loose',
            'Could not read where you put them, so they start loose',
        ])
    })

    it('pins somebody where they are dropped and writes it once the dragging stops', async () => {
        const { knots } = setup()
        knots.build()
        knots.drop('cy', 5, 6)
        knots.drop('cy', 7, 8)
        expect(knots.spot('cy')).toMatchObject({ x: 7, y: 8, pinned: true })
        await vi.advanceTimersByTimeAsync(599)
        expect(api.SetMiscSetting).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(api.SetMiscSetting).toHaveBeenCalledTimes(1)
        expect(api.SetMiscSetting.mock.calls[0]![0]).toBe('relations_positions')
        expect(api.SetMiscSetting.mock.calls[0]![2]).toBe(7)
        expect(savedPins()).toEqual({ cy: { x: 7, y: 8 } })
        // Somebody who is not in the sim is not pinned, and nothing is written for them.
        knots.drop('nobody', 1, 1)
        await vi.advanceTimersByTimeAsync(600)
        expect(api.SetMiscSetting).toHaveBeenCalledTimes(1)
    })

    it('lets one go or all of them, and says so when that cannot be written', async () => {
        const { knots, failed } = setup()
        knots.build()
        knots.drop('ada', 1, 2)
        knots.drop('bo', 3, 4)
        knots.unpinOne('ada')
        await vi.advanceTimersByTimeAsync(600)
        expect(savedPins()).toEqual({ bo: { x: 3, y: 4 } })
        expect(knots.spot('ada')?.pinned).toBe(false)
        api.SetMiscSetting.mockRejectedValue(new Error('disk full'))
        knots.unpinAll()
        await vi.advanceTimersByTimeAsync(600)
        expect(savedPins()).toEqual({})
        expect(knots.spot('bo')?.pinned).toBe(false)
        expect(failed).toHaveBeenCalledWith('Could not remember where you put them', expect.any(Error))
    })

    it('drops a write still waiting when the window closes', async () => {
        const { knots, scope } = setup()
        knots.build()
        knots.drop('ada', 1, 2)
        scope.stop()
        await vi.advanceTimersByTimeAsync(600)
        expect(api.SetMiscSetting).not.toHaveBeenCalled()
        expect(frames).toHaveLength(0)
    })
})

describe('the sim', () => {
    it('draws a line for every tie and a draggable disc for everyone', () => {
        const { knots, s } = setup()
        knots.build()
        expect(s.links.children.map((l: any) => l.attrs.name)).toEqual(['edge-1', 'edge-2', 'edge-3', 'edge-4', 'edge-5'])
        expect([...s.shapes.keys()]).toEqual(['ada', 'bo', 'cy', 'dee', 'eve', 'fay'])
        expect(disc(s, 'ada').attrs.draggable).toBe(true)
        knots.build()
        expect(s.nodes.children).toHaveLength(6)
    })

    it('does nothing with no stage, and runs only while the knots are up', () => {
        const a = setup()
        a.noStage()
        a.knots.build()
        a.knots.kick()
        expect(frames).toHaveLength(0)
        const b = setup({ active: false })
        b.knots.build()
        expect(frames).toHaveLength(0)
        expect(line(b.s, 1).attrs.points).toEqual([0, 0, 0, 0])
    })

    it('moves everyone and comes to rest on its own', () => {
        const { knots, s } = setup()
        knots.build()
        const start = disc(s, 'ada').position()
        let n = 0
        while (frame() && n < 2000) n++
        expect(n).toBeLessThan(2000)
        expect(disc(s, 'ada').position()).not.toEqual(start)
        // The line follows the people at its ends.
        const [a, b] = [knots.spot('ada')!, knots.spot('bo')!]
        expect(line(s, 1).attrs.points).toEqual([a.x, a.y, b.x, b.y])
    })

    it('stops as soon as nobody is moving, before it has cooled', async () => {
        const { knots } = setup()
        const everyone = Object.fromEntries(['ada', 'bo', 'cy', 'dee', 'eve', 'fay'].map((id, i) => [id, { x: i * 90, y: 50 }]))
        api.GetMiscSetting.mockResolvedValue({ value: JSON.stringify(everyone) })
        await knots.loadPinned()
        knots.build()
        expect(frame()).toBe(false)
    })

    it('keeps the picture framed while it settles, unless somebody is grabbed', () => {
        const a = setup()
        a.knots.build()
        frame()
        expect(a.s.stage.position()).not.toEqual({ x: 0, y: 0 })
        const b = setup()
        b.knots.build()
        b.knots.grab()
        while (frame()) { /* settle */ }
        expect(b.s.stage.position()).toEqual({ x: 0, y: 0 })
        b.knots.refit()
        frame()
        expect(b.s.stage.position()).not.toEqual({ x: 0, y: 0 })
    })

    it('stops when another view goes up, and forgets who was in it', () => {
        const { knots } = setup()
        knots.build()
        knots.stop()
        expect(frames).toHaveLength(0)
        expect(knots.spot('ada')).toBeUndefined()
    })
})

describe('painting', () => {
    it('hides the ties of a kind unticked, without losing their lines', () => {
        const { knots, s, hidden } = setup()
        knots.build()
        expect(line(s, 5).attrs.visible).toBe(false)
        hidden.value = []
        knots.paint()
        expect(line(s, 5).attrs.visible).toBe(true)
    })

    it('dims everyone but the selected and their neighbours, and rings the selected', () => {
        const { knots, s, selectedId } = setup()
        knots.build()
        expect(disc(s, 'dee').attrs.opacity).toBe(1)
        expect(line(s, 4).attrs.opacity).toBe(0.55)
        selectedId.value = 'ada'
        knots.paint()
        expect(['ada', 'bo', 'cy', 'dee'].map(id => disc(s, id).attrs.opacity)).toEqual([1, 1, 1, 0.18])
        expect([line(s, 2).attrs.opacity, line(s, 4).attrs.opacity]).toEqual([0.55, 0.1])
        expect(disc(s, 'ada').findOne('Circle').attrs.strokeWidth).toBe(5)
        expect(disc(s, 'bo').findOne('Circle').attrs.strokeWidth).toBe(2.5)
    })

    it('fades the not yet born further than the dead', () => {
        const { knots, s, asOfYear } = setup()
        asOfYear.value = 1100
        knots.build()
        expect(disc(s, 'ada').attrs.opacity).toBe(0.12)
        asOfYear.value = 1300
        knots.paint()
        expect(disc(s, 'ada').attrs.opacity).toBe(0.45)
        expect(disc(s, 'bo').attrs.opacity).toBe(1)
    })

    it('traces a route: its ties drawn thick and full, everyone off it faded', () => {
        const { knots, s, pathNodes } = setup()
        pathNodes.value = new Set(['ada', 'bo'])
        knots.build()
        expect([line(s, 1).attrs.strokeWidth, line(s, 1).attrs.opacity]).toEqual([3.4, 1])
        expect(line(s, 2).attrs.strokeWidth).toBe(G.edgeWidth(60))
        expect([disc(s, 'ada').attrs.opacity, disc(s, 'cy').attrs.opacity]).toEqual([1, 0.15])
    })
})

describe('the blobs behind the knots', () => {
    it('draws one per knot of two or more, named after whoever in it has the most ties', () => {
        const { knots, s } = setup()
        knots.build()
        expect(s.hulls.visible()).toBe(true)
        expect(hullTexts(s).sort()).toEqual(['Ada and 2 others', 'Dee and 1 other'])
        const lines = (s.hulls as any).find('Line')
        expect(lines).toHaveLength(2)
        expect(lines[0].attrs.fill).not.toBe(lines[1].attrs.fill)
        // Three people make a polygon, two a capsule.
        expect(lines.map((l: any) => l.attrs.closed).sort()).toEqual([false, true])
    })

    it('names the knot after its most tied member', () => {
        const { knots, s, hidden } = setup()
        hidden.value = [3, 5]
        knots.build()
        expect(hullTexts(s)).toContain('Bo and 2 others')
    })

    it('only builds the blobs again when the knots change, not as people move', () => {
        const { knots, s, hidden } = setup()
        knots.build()
        const first = (s.hulls as any).find('Line')[0]
        const before = [...first.attrs.points]
        frame()
        expect((s.hulls as any).find('Line')[0]).toBe(first)
        expect(first.attrs.points).not.toEqual(before)
        hidden.value = [4, 5]
        knots.paint()
        expect((s.hulls as any).find('Line')[0]).not.toBe(first)
        expect(hullTexts(s)).toEqual(['Ada and 2 others'])
    })

    it('builds them afresh when the view comes back', () => {
        const { knots, s } = setup()
        knots.build()
        const first = (s.hulls as any).find('Line')[0]
        knots.stop()
        knots.build()
        expect((s.hulls as any).find('Line')[0]).not.toBe(first)
    })
})
