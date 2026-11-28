import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * The relations window's stage: the discs every view draws, and the fitting that puts a finished
 * picture on screen. The views on top of it are relationsViews.test; the page is RelationsApp.test.
 */

vi.mock('konva', async () => ({ default: (await import('@/test/utils/fakeKonva')).Konva }))

import {
    createStage, clearStage, zoomAtPointer, genderFrame, deathCross, buildNode, placeNode, drawnBox,
    fitStage, fitOrHold, markSelection, holdSelection, NODE_R, FRAME_R, type DiscHooks,
} from '@/utils/relationsStage'
import { initials } from '@/utils/characterItems'
import { konvaState, resetKonva } from '@/test/utils/fakeKonva'
import type { CharacterItem } from '@/types/models'

const who = (Id: string, over: Partial<CharacterItem> = {}) => ({
    Id, Name: `${Id} Mill`, FirstName: Id, LastName: 'Mill', Color: '#336699', Gender: null, PortraitPath: null,
    ...over,
}) as CharacterItem

const hooks = (): DiscHooks & Record<string, ReturnType<typeof vi.fn>> => ({
    selected: vi.fn(() => 'ada'),
    click: vi.fn(), open: vi.fn(), menu: vi.fn(), grab: vi.fn(), drop: vi.fn(),
}) as any

let host: HTMLDivElement
const make = (on = hooks()) => createStage(host, on)

beforeEach(() => {
    resetKonva()
    host = document.createElement('div')
})
afterEach(() => vi.unstubAllGlobals())

describe('createStage / clearStage', () => {
    it('puts one draggable stage in the host, the blobs and lines deaf, the discs listening, in that order', () => {
        const s = make()
        expect(konvaState.stages).toEqual([s.stage])
        expect(s.stage.attrs).toMatchObject({ container: host, width: 800, height: 600, draggable: true })
        expect(s.stage.children).toEqual([s.layer])
        expect(s.layer.children).toEqual([s.hulls, s.links, s.nodes])
        expect(s.hulls.attrs.listening).toBe(false)
        expect(s.links.attrs.listening).toBe(false)
        expect((s.nodes as any).attrs.listening).toBeUndefined()
        expect(s.shapes.size).toBe(0)
    })

    it('takes the host size when it has one', () => {
        Object.defineProperty(host, 'clientWidth', { value: 1200 })
        Object.defineProperty(host, 'clientHeight', { value: 700 })
        expect(make().stage.attrs).toMatchObject({ width: 1200, height: 700 })
    })

    it('clears the lines, the discs and who is where, and leaves the blobs to the knots', () => {
        const s = make()
        const blob = new (s.hulls.constructor as any)()
        s.hulls.add(blob)
        placeNode(s, who('ada'), { x: 1, y: 2 })
        s.links.add(new (s.hulls.constructor as any)())
        clearStage(s)
        expect(s.links.children).toEqual([])
        expect(s.nodes.children).toEqual([])
        expect(s.shapes.size).toBe(0)
        expect(s.hulls.children).toEqual([blob])
    })
})

describe('zoomAtPointer', () => {
    it('zooms about the pointer, out on a positive wheel and in on a negative one', () => {
        const { stage } = make()
        zoomAtPointer(stage, 1)
        expect(stage.scaleX()).toBeCloseTo(0.92)
        // The pointer is at (100, 100) on the fake, and the point under it stays under it.
        expect(stage.x()).toBeCloseTo(8)
        expect(stage.y()).toBeCloseTo(8)
        stage.scale({ x: 1, y: 1 })
        stage.position({ x: 0, y: 0 })
        zoomAtPointer(stage, -1)
        expect(stage.scaleX()).toBeCloseTo(1.08)
        expect(stage.x()).toBeCloseTo(-8)
    })

    it('stops at 3 and at 0.15', () => {
        const { stage } = make()
        stage.scale({ x: 3, y: 3 })
        zoomAtPointer(stage, -1)
        expect(stage.scaleX()).toBe(3)
        stage.scale({ x: 0.15, y: 0.15 })
        zoomAtPointer(stage, 1)
        expect(stage.scaleX()).toBe(0.15)
    })

    it('does nothing with no pointer over the stage', () => {
        const { stage } = make()
        ;(stage as any).getPointerPosition = () => null
        zoomAtPointer(stage, 1)
        expect(stage.scaleX()).toBe(1)
    })
})

describe('genderFrame / deathCross', () => {
    it('frames a woman in a circle, a man in a square and anyone else in a diamond', () => {
        const f = genderFrame(who('ada', { Gender: 'female' })) as any
        expect(f.className).toBe('Circle')
        expect(f.attrs).toMatchObject({ radius: FRAME_R, stroke: '#336699', listening: false })
        const m = genderFrame(who('bo', { Gender: 'male' })) as any
        expect(m.className).toBe('Rect')
        expect(m.attrs.rotation).toBe(0)
        const x = genderFrame(who('cy', { Gender: 'they' })) as any
        expect(x.className).toBe('Rect')
        expect(x.attrs.rotation).toBe(45)
        expect((genderFrame(who('dee', { Color: '' })) as any).attrs.stroke).toBe('#6366f1')
    })

    it('crosses the frame corner to corner', () => {
        expect((deathCross() as any).attrs.points).toEqual([-FRAME_R, -FRAME_R, FRAME_R, FRAME_R])
    })
})

describe('buildNode', () => {
    const parts = (g: any) => ({
        sel: g.findOne('.sel'),
        label: g.findOne('.label'),
        texts: g.find('Text').map((t: any) => t.attrs.text),
    })

    it('is a group named after them, with their initials, their name and a ring only if selected', () => {
        const s = make()
        const ada = buildNode(s, who('ada'), true) as any
        expect(ada.attrs).toMatchObject({ id: 'ada', draggable: true })
        expect(ada.findOne('Circle').attrs).toMatchObject({ radius: NODE_R, stroke: '#336699' })
        expect(parts(ada).sel.attrs.visible).toBe(true)
        expect(parts(ada).label.attrs.text).toBe('ada Mill')
        expect(parts(ada).texts).toEqual([initials(who('ada')), 'ada Mill'])
        const bo = buildNode(s, who('bo', { Color: '' }), false) as any
        expect(bo.attrs.draggable).toBe(false)
        expect(parts(bo).sel.attrs.visible).toBe(false)
        expect(bo.findOne('Circle').attrs.stroke).toBe('#6366f1')
    })

    it('hands a left click, a tap, a double-click, a right-click and a drag to the page', () => {
        const on = hooks()
        const s = make(on)
        const g = buildNode(s, who('bo'), true) as any
        expect(g.fire('click').cancelBubble).toBe(true)
        expect(on.click).toHaveBeenCalledWith('bo')
        // A tap carries no button at all.
        g.handlers.tap[0]({ evt: {}, cancelBubble: false })
        expect(on.click).toHaveBeenCalledTimes(2)
        g.fire('dblclick')
        expect(on.open).toHaveBeenCalledWith('bo')
        const prevent = vi.fn()
        expect(g.fire('contextmenu', { clientX: 33, clientY: 44, preventDefault: prevent }).cancelBubble).toBe(true)
        expect(prevent).toHaveBeenCalled()
        expect(on.menu).toHaveBeenCalledWith('bo', 33, 44)
        g.fire('dragstart')
        expect(on.grab).toHaveBeenCalled()
        g.position({ x: 5, y: 6 })
        g.fire('dragend')
        expect(on.drop).toHaveBeenCalledWith('bo', 5, 6)
    })

    it('ignores the click Konva also fires for a right or middle button', () => {
        const on = hooks()
        const g = buildNode(make(on), who('bo'), true) as any
        g.fire('click', { button: 2 })
        g.fire('click', { button: 1 })
        expect(on.click).not.toHaveBeenCalled()
    })

    it('shows the pointer over a disc and puts it back off one', () => {
        const s = make()
        const g = buildNode(s, who('bo'), true) as any
        g.fire('mouseenter')
        expect(host.style.cursor).toBe('pointer')
        g.fire('mouseleave')
        expect(host.style.cursor).toBe('default')
    })

    describe('portraits', () => {
        const loaded: any[] = []
        beforeEach(() => {
            loaded.length = 0
            vi.stubGlobal('Image', class {
                width = 200
                height = 100
                src = ''
                onload: (() => void) | null = null
                onerror: (() => void) | null = null
                constructor() { loaded.push(this) }
            })
        })

        it('paints the portrait into the disc instead of the initials, and loads it once', () => {
            const s = make()
            const c = who('ada', { PortraitPath: 'faces/ada.png' })
            const g = buildNode(s, c, false) as any
            expect(parts(g).texts).toEqual(['ada Mill'])
            expect(loaded).toHaveLength(1)
            expect(loaded[0].src).toContain('ada.png')
            loaded[0].onload()
            const disc = g.findOne('Circle')
            expect(disc.attrs.fillPatternImage).toBe(loaded[0])
            expect(disc.attrs.fillPriority).toBe('pattern')
            // Scaled so the short side fills the disc, centred.
            expect(disc.attrs.fillPatternScale).toEqual({ x: (NODE_R * 2) / 100, y: (NODE_R * 2) / 100 })
            expect(disc.attrs.fillPatternOffset).toEqual({ x: 100, y: 50 })
            expect(s.images.get('ada')).toBe(loaded[0])

            const again = buildNode(s, c, false) as any
            expect(loaded).toHaveLength(1)
            expect(again.findOne('Circle').attrs.fillPatternImage).toBe(loaded[0])
        })

        it('leaves a missing portrait as a plain disc and says so in the console', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
            const s = make()
            const g = buildNode(s, who('ada', { PortraitPath: 'gone.png' }), false) as any
            loaded[0].onerror()
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('ada Mill'))
            expect(g.findOne('Circle').attrs.fillPatternImage).toBeUndefined()
            expect(s.images.size).toBe(0)
            warn.mockRestore()
        })
    })
})

describe('placeNode / drawnBox', () => {
    it('builds the disc where it was asked for, findable by id and on the stage', () => {
        const s = make()
        const g = placeNode(s, who('ada'), { x: 7, y: 9 }) as any
        expect(g.position()).toEqual({ x: 7, y: 9 })
        expect(g.attrs.draggable).toBe(false)
        expect(s.shapes.get('ada')).toBe(g)
        expect(s.nodes.children).toEqual([g])
        expect((placeNode(s, who('bo'), { x: 0, y: 0 }, true) as any).attrs.draggable).toBe(true)
    })

    it('reads what the layer drew', () => {
        konvaState.rect = { x: 1, y: 2, width: 3, height: 4 }
        expect(drawnBox(make())).toEqual({ x: 1, y: 2, width: 3, height: 4 })
    })
})

describe('fitStage / fitOrHold', () => {
    it('centres a box that fits, at full size', () => {
        const s = make()
        fitStage(s, 100, 0, 480, 280)
        expect(s.stage.scale()).toEqual({ x: 1, y: 1 })
        expect(s.stage.position()).toEqual({ x: 210 - 100, y: 160 })
    })

    it('shrinks a box that does not, and eases only the closing in', () => {
        const s = make()
        fitStage(s, 0, 0, 1520, 280)
        expect(s.stage.scaleX()).toBeCloseTo(0.5)
        s.stage.scale({ x: 0.2, y: 0.2 })
        fitStage(s, 0, 0, 380, 280, 0.1)
        expect(s.stage.scaleX()).toBeCloseTo(0.28)
    })

    it('fits a chart that is still readable fitted, and holds the floor on the focus past that', () => {
        const s = make()
        fitOrHold(s, 0, 0, 380, 280, { x: 0, y: 0 })
        expect(s.stage.scaleX()).toBe(1)
        fitOrHold(s, 0, 0, 4000, 300, { x: 2000, y: 150 })
        expect(s.stage.scaleX()).toBe(0.45)
        // Centred on the focus across; a chart shorter than the stage is centred down.
        expect(s.stage.x()).toBeCloseTo(400 - 2000 * 0.45)
        expect(s.stage.y()).toBeCloseTo((600 - 300 * 0.45) / 2)
        // The 40 pixels kept clear count: 760 / 1700 is just under the floor, so this holds.
        fitOrHold(s, 0, 0, 1700, 300, { x: 850, y: 150 })
        expect(s.stage.scaleX()).toBe(0.45)
    })

    it('keeps the chart covering the stage rather than centring on a focus near its end', () => {
        const s = make()
        fitOrHold(s, 0, 0, 4000, 300, { x: 0, y: 150 })
        expect(s.stage.x()).toBe(20)
    })

    it('fits whatever the scale with no focus to hold, and takes its own floor', () => {
        const s = make()
        fitOrHold(s, 0, 0, 4000, 300)
        expect(s.stage.scaleX()).toBeCloseTo(760 / 4000, 6)
        fitOrHold(s, 0, 0, 1000, 300, { x: 500, y: 150 }, 1)
        expect(s.stage.scaleX()).toBe(1)
    })
})

describe('markSelection / holdSelection', () => {
    it('moves the ring onto whoever is picked, and off everyone for nobody', () => {
        const s = make()
        const ring = (id: string) => (s.shapes.get(id) as any).findOne('.sel').attrs.visible
        placeNode(s, who('ada'), { x: 0, y: 0 })
        placeNode(s, who('bo'), { x: 0, y: 0 })
        markSelection(s, 'bo')
        expect([ring('ada'), ring('bo')]).toEqual([false, true])
        markSelection(s, null)
        expect([ring('ada'), ring('bo')]).toEqual([false, false])
    })

    it('leaves the view alone while they are on screen and brings them to the middle when not', () => {
        const s = make()
        placeNode(s, who('ada'), { x: 100, y: 100 })
        placeNode(s, who('bo'), { x: 2000, y: 100 })
        holdSelection(s, 'ada')
        expect(s.stage.position()).toEqual({ x: 0, y: 0 })
        holdSelection(s, 'bo')
        expect(s.stage.position()).toEqual({ x: 400 - 2000, y: 300 - 100 })
    })

    it('counts the margin a disc needs as off screen', () => {
        const s = make()
        placeNode(s, who('ada'), { x: 40, y: 100 })
        holdSelection(s, 'ada')
        expect(s.stage.x()).toBe(400 - 40)
    })

    it('does nothing for nobody, or for someone this view did not draw', () => {
        const s = make()
        s.stage.position({ x: 3, y: 4 })
        holdSelection(s, null)
        holdSelection(s, 'ghost')
        expect(s.stage.position()).toEqual({ x: 3, y: 4 })
    })
})
