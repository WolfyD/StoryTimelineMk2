import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'

/**
 * The relations window (BL-73/76/77) and the family tree window it doubles as (BL-88). The layouts
 * have their own tests (relationsGraph, relationsLayouts); here Konva is a fake that keeps the tree
 * of what was drawn, so a test can click a disc, an arc or the matrix and read what the window did.
 */

const h = vi.hoisted(() => {
    const SKIP = new Set(['then', 'toJSON', 'constructor'])
    const state = {
        handlers: [] as ((m: any) => void)[],
        settings: {} as Record<string, string | null>,
        unreadable: new Set<string>(),
        frames: [] as FrameRequestCallback[],
        stages: [] as any[],
        rect: { x: 0, y: 0, width: 400, height: 300 } as { x: number; y: number; width: number; height: number } | null,
        pointer: { x: 0, y: 0 },
    }
    class Node {
        attrs: Record<string, any>
        children: any[] = []
        parent: any = null
        handlers: Record<string, ((e: any) => void)[]> = {}
        self: any
        className: string
        constructor(className: string, attrs: Record<string, any> = {}) {
            this.className = className
            this.attrs = { x: 0, y: 0, scaleX: 1, scaleY: 1, visible: true, opacity: 1, ...attrs }
            // Anything Konva has that this does not is an attribute: `fill('#fff')` sets, `fill()` reads.
            this.self = new Proxy(this, {
                get(t, p, r) {
                    if (typeof p !== 'string' || p in t || SKIP.has(p) || p.startsWith('__v')) return Reflect.get(t, p, r)
                    return (...a: any[]) => {
                        if (!a.length) return t.attrs[p]
                        t.attrs[p] = a[0]
                        return r
                    }
                },
            })
            if (className === 'Stage') state.stages.push(this.self)
            return this.self
        }
        on(events: string, fn: (e: any) => void) {
            for (const e of events.split(' ')) (this.handlers[e] ??= []).push(fn)
            return this.self
        }
        fire(event: string, evt: Record<string, unknown> = {}) {
            const e = {
                evt: { button: 0, clientX: 10, clientY: 20, deltaY: 1, preventDefault() {}, ...evt },
                target: this.self,
                cancelBubble: false,
            }
            for (const fn of this.handlers[event] ?? []) fn(e)
            return e
        }
        add(...kids: any[]) {
            for (const c of kids) { c.parent = this.self; this.children.push(c) }
            return this.self
        }
        destroyChildren() { this.children = []; return this.self }
        destroy() {
            if (this.parent) this.parent.children = this.parent.children.filter((c: any) => c !== this.self)
            this.attrs.destroyed = true
        }
        find(sel: string): any[] {
            const out: any[] = []
            const walk = (n: any) => {
                for (const c of n.children) {
                    if (sel.startsWith('.') ? c.attrs.name === sel.slice(1) : c.className === sel) out.push(c)
                    walk(c)
                }
            }
            walk(this)
            return out
        }
        findOne(sel: string) { return this.find(sel)[0] }
        position(p?: { x: number; y: number }) {
            if (!p) return { x: this.attrs.x, y: this.attrs.y }
            this.attrs.x = p.x
            this.attrs.y = p.y
            return this.self
        }
        scale(p?: { x: number; y: number }) {
            if (!p) return { x: this.attrs.scaleX, y: this.attrs.scaleY }
            this.attrs.scaleX = p.x
            this.attrs.scaleY = p.y
            return this.self
        }
        setAttrs(o: Record<string, unknown>) { Object.assign(this.attrs, o); return this.self }
        getPointerPosition() { return { x: 100, y: 100 } }
        getRelativePointerPosition() { return state.pointer }
        getClientRect() { return state.rect }
        toCanvas() { return document.createElement('canvas') }
    }
    const kind = (name: string) => class extends Node { constructor(a?: Record<string, any>) { super(name, a) } }
    const Konva = {
        Stage: kind('Stage'), Layer: kind('Layer'), Group: kind('Group'), Circle: kind('Circle'),
        Rect: kind('Rect'), Line: kind('Line'), Text: kind('Text'), Shape: kind('Shape'), Arc: kind('Arc'),
    }
    return { ...state, state, Konva }
})

vi.mock('konva', () => ({ default: h.Konva }))
vi.mock('@/bridge/api', () => ({
    BackendAPI: {
        GetTimelineRelations: vi.fn(),
        GetMiscSetting: vi.fn(),
        SetMiscSetting: vi.fn().mockResolvedValue({ status: 'ok' }),
        OpenCharactersWindow: vi.fn().mockResolvedValue({ status: 'ok' }),
        OpenCharacterTimeline: vi.fn(),
        onHostMessage: vi.fn((fn: (m: any) => void) => {
            h.state.handlers.push(fn)
            return () => { h.state.handlers.splice(h.state.handlers.indexOf(fn), 1) }
        }),
    },
    logError: vi.fn(),
}))
vi.mock('@/components/WindowTitleBar.vue', () => ({ default: { name: 'WindowTitleBar', template: '<div></div>', props: ['title', 'subtitle', 'showMaximize'] } }))
vi.mock('@/components/HoverTip.vue', () => ({ default: { name: 'HoverTip', template: '<i></i>' } }))

import RelationsApp from '@/pages/RelationsApp.vue'
import { BackendAPI, logError } from '@/bridge/api'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>

const person = (Id: string, FirstName: string, LastName: string, over: Record<string, unknown> = {}) => ({
    Id, Name: `${FirstName} ${LastName}`, FirstName, LastName,
    Nicknames: null, Aliases: null, Race: null, Faction: null, Description: null, Notes: null,
    BirthYear: null, BirthDate: null, BirthAlternativeYear: null,
    DeathYear: null, DeathDate: null, DeathAlternativeYear: null,
    BirthGranularity: 0, DeathGranularity: 0, AbsoluteStart: null, AbsoluteEnd: null,
    Color: '#336699', Gender: null, PortraitPath: null,
    ...over,
})

const tie = (Id: number, a: string, b: string, RelationshipType: string, over: Record<string, unknown> = {}) => ({
    Id, Character1Id: a, Character2Id: b, RelationshipType, Notes: null,
    StartYear: null, StartGranularity: 0, EndYear: null, EndGranularity: 0,
    AbsoluteStart: null, AbsoluteEnd: null, RelationshipStrength: 60,
    RelationshipModifier: null, RelationshipDegree: null, TimelineId: 7,
    ...over,
})

const kindOf = (Id: string, Type: string, AToB: string, BToA: string) =>
    ({ Id, Name: Id, Type, AToB, BToA, AToBF: null, AToBM: null, BToAF: null, BToAM: null, OneWay: 0 })

/**
 * Ada is Bo's mother; Bo has been Cy's friend since 1240; Dee knows nobody. Two houses and a
 * stray, so the factions, the loners, the path finder and the year all have something to say.
 * A fresh one each time: the page keeps what it is handed.
 */
const cast = (over: Record<string, unknown> = {}) => ({
    status: 'ok',
    Characters: [
        person('ada', 'Ada', 'Mill', { Faction: 'Mill', Gender: 'female', BirthYear: 1200, DeathYear: 1260 }),
        person('bo', 'Bo', 'Mill', { Faction: 'Mill', Gender: 'male', BirthYear: 1225 }),
        person('cy', 'Cy', 'Keep', { Faction: 'Keep', BirthYear: 1230 }),
        person('dee', 'Dee', 'Stray'),
    ],
    Relations: [
        tie(1, 'ada', 'bo', 'parent'),
        tie(2, 'bo', 'cy', 'friend', { StartYear: 1240 }),
    ],
    Types: [
        kindOf('parent', 'family', 'parent of', 'child of'),
        kindOf('friend', 'social', 'friend of', 'friend of'),
    ],
    ...over,
})

const mounted: VueWrapper[] = []

async function open(search = '?timelineId=7') {
    // An empty URL would keep the last test's query string; the bare path is what 'no ids' means.
    history.replaceState(null, '', search || location.pathname)
    const w = mount(RelationsApp, { attachTo: document.body })
    mounted.push(w)
    await flushPromises()
    return w
}

async function push(action: string, payload: unknown) {
    h.state.handlers.forEach(fn => fn({ action, payload }))
    await flushPromises()
}

const stage = () => h.state.stages.at(-1)
/** The disc drawn for someone in whatever view is up — the live tree, not anything since thrown away. */
const disc = (id: string) => stage().find('Group').find((g: any) => g.attrs.id === id)
const discIds = () => stage().find('Group').map((g: any) => g.attrs.id).filter(Boolean).sort()
const button = (w: VueWrapper, text: string) => w.findAll('button').find(b => b.text().includes(text))!
const mode = async (w: VueWrapper, name: string) => { await button(w, name).trigger('click'); await flushPromises() }
const selectedName = (w: VueWrapper) => w.find('section.rel-block--grow:not(.rel-block--chord) h3').text()
const section = (w: VueWrapper, text: string) => w.findAll('section.rel-block').find(s => s.text().includes(text))!
const menuButtons = (w: VueWrapper) => w.findAll('.rel-menu button').map(b => b.text())
const menuButton = (w: VueWrapper, text: string) => w.findAll('.rel-menu button').find(b => b.text() === text)!

beforeEach(() => {
    vi.clearAllMocks()
    h.state.handlers.length = 0
    h.state.stages.length = 0
    h.state.frames.length = 0
    h.state.settings = {}
    h.state.unreadable = new Set()
    h.state.rect = { x: 0, y: 0, width: 400, height: 300 }
    h.state.pointer = { x: 0, y: 0 }
    api.GetTimelineRelations.mockImplementation(() => Promise.resolve(cast()))
    api.GetMiscSetting.mockImplementation((key: string) => h.state.unreadable.has(key)
        ? Promise.reject(new Error('settings locked'))
        : Promise.resolve({ status: 'ok', value: h.state.settings[key] ?? null }))
    api.SetMiscSetting.mockResolvedValue({ status: 'ok' })
    api.OpenCharactersWindow.mockResolvedValue({ status: 'ok' })
    // The sim is the layouts' business; here a frame only runs when a test asks for one.
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => h.state.frames.push(fn))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    localStorage.clear()
})

afterEach(() => {
    while (mounted.length) mounted.pop()!.unmount()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

// ── Opening ───────────────────────────────────────────────────────────────────

describe('RelationsApp — opening', () => {
    it('says it is loading until the cast is in, then draws everyone in the knots', async () => {
        let answer!: (v: unknown) => void
        api.GetTimelineRelations.mockReturnValueOnce(new Promise(r => { answer = r }))
        const w = await open()
        expect(w.find('.rel-loading').text()).toBe('Loading…')
        expect(api.GetTimelineRelations).toHaveBeenCalledWith(7)

        answer(cast())
        await flushPromises()
        expect(w.find('.rel-loading').exists()).toBe(false)
        expect(discIds()).toEqual(['ada', 'bo', 'cy', 'dee'])
        expect(button(w, 'Knots').classes()).toContain('is-on')
        expect(w.findComponent({ name: 'WindowTitleBar' }).props()).toMatchObject({ title: 'Relations', subtitle: '4' })
    })

    it('opens on the first character, their ties listed and the finder starting from them', async () => {
        const w = await open()
        expect(selectedName(w)).toBe('Ada Mill')
        expect(w.findAll('.rel-select')[0]!.element).toHaveProperty('value', 'ada')
    })

    it('opens on the character the URL names', async () => {
        const w = await open('?timelineId=7&characterId=cy')
        expect(selectedName(w)).toBe('Cy Keep')
        expect(w.findAll('.rel-select')[0]!.element).toHaveProperty('value', 'cy')
    })

    it('says so when the timeline has no characters', async () => {
        api.GetTimelineRelations.mockResolvedValueOnce(cast({ Characters: [], Relations: [] }))
        const w = await open()
        expect(w.find('.rel-overlay').text()).toBe('This timeline has no characters yet.')
        expect(w.find('section.rel-block--grow').exists()).toBe(false)
    })

    it('says a failed load and logs it', async () => {
        api.GetTimelineRelations.mockRejectedValueOnce(new Error('the database is gone'))
        const w = await open()
        expect(w.find('.rel-error').text()).toBe('Could not load the relations: the database is gone')
        expect(logError).toHaveBeenCalledWith('RelationsApp: Could not load the relations', expect.any(Error))
    })

    it('pre-warmed with no ids, waits for the host, then loads and puts the ids in the URL for F5', async () => {
        const w = await open('')
        expect(api.GetTimelineRelations).not.toHaveBeenCalled()

        await push('SetRelationsContext', { timelineId: 9, characterId: 'bo' })
        expect(api.GetTimelineRelations).toHaveBeenCalledWith(9)
        expect(location.search).toBe('?timelineId=9&characterId=bo')
        expect(selectedName(w)).toBe('Bo Mill')
    })

    it('with no character in the push, the URL carries the timeline alone', async () => {
        await open('')
        await push('SetRelationsContext', { timelineId: 9, characterId: null })
        expect(location.search).toBe('?timelineId=9')
    })

    it('lets go of the host and the stage when it closes', async () => {
        const w = await open()
        const s = stage()
        mounted.splice(mounted.indexOf(w), 1)
        w.unmount()
        expect(h.state.handlers).toHaveLength(0)
        expect(s.attrs.destroyed).toBe(true)
    })
})

// ── What it remembers ────────────────────────────────────────────────────────

describe('RelationsApp — what it remembers', () => {
    it('puts everyone back where they were dragged', async () => {
        h.state.settings.relations_positions = JSON.stringify({ ada: { x: 5, y: 6 } })
        await open()
        expect(disc('ada').position()).toEqual({ x: 5, y: 6 })
        expect(api.GetMiscSetting).toHaveBeenCalledWith('relations_positions', 7)
    })

    it('positions it cannot read start loose, with a banner saying so', async () => {
        h.state.unreadable.add('relations_positions')
        const w = await open()
        expect(w.find('.rel-error').text()).toBe('Could not read where you put them, so they start loose: settings locked')
        expect(discIds()).toHaveLength(4)
    })

    it('a stored layout that is not an object is ignored, not drawn', async () => {
        h.state.settings.relations_positions = '7'
        const w = await open()
        expect(w.find('.rel-error').exists()).toBe(false)
        expect(disc('ada').position()).not.toEqual({ x: 7, y: 7 })
    })

    it('a dragged disc stays put, and is saved once the hand has stopped', async () => {
        vi.useFakeTimers()
        await open()
        disc('ada').position({ x: 40, y: 50 })
        disc('ada').fire('dragend')
        vi.advanceTimersByTime(599)
        expect(api.SetMiscSetting).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(api.SetMiscSetting).toHaveBeenCalledWith('relations_positions', JSON.stringify({ ada: { x: 40, y: 50 } }), 7)
    })

    it('says so when where they were put cannot be saved', async () => {
        vi.useFakeTimers()
        api.SetMiscSetting.mockRejectedValue(new Error('disk full'))
        const w = await open()
        disc('ada').fire('dragend')
        vi.advanceTimersByTime(600)
        await flushPromises()
        expect(w.find('.rel-error').text()).toBe('Could not remember where you put them: disk full')
        expect(logError).toHaveBeenCalledWith('RelationsApp: Could not remember where you put them', expect.any(Error))
    })

    it('Unpin all forgets every position', async () => {
        vi.useFakeTimers()
        h.state.settings.relations_positions = JSON.stringify({ ada: { x: 5, y: 6 } })
        const w = await open()
        await button(w, 'Unpin all').trigger('click')
        vi.advanceTimersByTime(600)
        expect(api.SetMiscSetting).toHaveBeenCalledWith('relations_positions', '{}', 7)
    })

    it('brings the three sliders back as they were left', async () => {
        h.state.settings = { relations_arc_spread: '70', relations_knot_room: '30', relations_cross_fade: '40' }
        const w = await open()
        expect(section(w, 'Knot distance').find('b').text()).toBe('30')
        await mode(w, 'Arc')
        expect(section(w, 'Spread').find('b').text()).toBe('70')
        await mode(w, 'Sociogram')
        expect(section(w, 'Crossing ties').find('b').text()).toBe('40')
    })

    it('a stored slider out of range is held to 0–100, and junk falls back', async () => {
        h.state.settings = { relations_knot_room: '250', relations_arc_spread: 'wide' }
        const w = await open()
        expect(section(w, 'Knot distance').find('b').text()).toBe('100')
        await mode(w, 'Arc')
        expect(section(w, 'Spread').find('b').text()).toBe('50')
    })

    it('putting the stored sliders back does not write them straight back again', async () => {
        vi.useFakeTimers()
        h.state.settings = { relations_arc_spread: '70', relations_knot_room: '30', relations_cross_fade: '40' }
        await open()
        vi.advanceTimersByTime(2000)
        await flushPromises()
        expect(api.SetMiscSetting).not.toHaveBeenCalled()
    })

    it.each([
        ['Arc', 'Spread', 'relations_arc_spread', 'spread', 50],
        ['Knots', 'Knot distance', 'relations_knot_room', 'knot distance', 50],
        ['Sociogram', 'Crossing ties', 'relations_cross_fade', 'crossing ties', 100],
    ])('%s: the %s slider is saved once it stops moving, and a failed read or write is said', async (view, label, key, what, fallback) => {
        vi.useFakeTimers()
        h.state.unreadable.add(key)
        const w = await open()
        expect(w.find('.rel-error').text()).toBe(`Could not read the ${what}, so it starts at ${fallback}: settings locked`)
        await mode(w, view)
        expect(section(w, label).find('b').text()).toBe(String(fallback))

        await section(w, label).find('input.rel-range').setValue('20')
        await section(w, label).find('input.rel-range').setValue('80')
        vi.advanceTimersByTime(599)
        expect(api.SetMiscSetting).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(api.SetMiscSetting).toHaveBeenCalledTimes(1)
        expect(api.SetMiscSetting).toHaveBeenCalledWith(key, '80', 7)

        api.SetMiscSetting.mockRejectedValueOnce(new Error('disk full'))
        await section(w, label).find('input.rel-range').setValue('60')
        vi.advanceTimersByTime(600)
        await flushPromises()
        expect(w.find('.rel-error').text()).toBe(`Could not remember the ${what}: disk full`)
    })

    it('moving a slider away and back inside the wait writes nothing', async () => {
        vi.useFakeTimers()
        h.state.settings = { relations_knot_room: '30' }
        const w = await open()
        await section(w, 'Knot distance').find('input.rel-range').setValue('45')
        await section(w, 'Knot distance').find('input.rel-range').setValue('30')
        vi.advanceTimersByTime(1000)
        expect(api.SetMiscSetting).not.toHaveBeenCalled()
    })
})

// ── Pushes from the host ─────────────────────────────────────────────────────

describe('RelationsApp — pushes from the host', () => {
    it('FocusCharacter selects them; the family tree push means nothing here', async () => {
        const w = await open()
        await push('FocusCharacter', { CharacterId: 'cy' })
        expect(selectedName(w)).toBe('Cy Keep')
        await push('SetTreeRoot', { CharacterId: 'bo' })
        expect(selectedName(w)).toBe('Cy Keep')
        await push('FocusCharacter', {})
        expect(selectedName(w)).toBe('Cy Keep')
    })

    it('as the family tree: the genogram alone, titled with its root, re-rooted by SetTreeRoot only', async () => {
        const w = await open('?timelineId=7&characterId=ada&only=tree')
        const bar = () => w.findComponent({ name: 'WindowTitleBar' }).props()
        expect(bar()).toMatchObject({ title: 'Family tree', subtitle: 'Ada Mill' })
        expect(w.find('.rel-side').exists()).toBe(false)
        expect(disc('ada').findOne('Circle').attrs.strokeWidth).toBe(5)

        await push('SetTreeRoot', { CharacterId: 'bo' })
        expect(bar().subtitle).toBe('Bo Mill')
        expect(disc('bo').findOne('Circle').attrs.strokeWidth).toBe(5)

        await push('FocusCharacter', { CharacterId: 'ada' })
        expect(bar().subtitle).toBe('Bo Mill')
    })
})

// ── The sidebar ──────────────────────────────────────────────────────────────

describe('RelationsApp — the sidebar', () => {
    it.each([
        ['Knots', 'Everyone loose'],
        ['Matrix', 'Everyone down the side'],
        ['Genogram', 'Ancestors above'],
        ['Arc', 'The whole cast on one line'],
        ['Sociogram', 'One box per faction'],
        ['Chord', 'Groups round a circle'],
        ['Chain', 'The shortest way'],
    ])('%s is lit when picked and says what it is for', async (name, hint) => {
        const w = await open()
        await mode(w, name)
        expect(button(w, name).classes()).toContain('is-on')
        expect(w.findAll('.rel-modes')[0]!.findAll('.is-on')).toHaveLength(1)
        expect(w.find('.rel-modehint').text()).toContain(hint)
        expect(w.find('.rel-error').exists()).toBe(false)
    })

    it('the views that draw discs draw everybody they should', async () => {
        const w = await open()
        await mode(w, 'Arc')
        expect(discIds()).toEqual(['ada', 'bo', 'cy', 'dee'])
        await mode(w, 'Sociogram')
        expect(discIds()).toEqual(['ada', 'bo', 'cy', 'dee'])
        await mode(w, 'Genogram')
        expect(discIds()).toEqual(['ada', 'bo'])
    })

    it('search finds by any part of the name; a hit selects them and clears the search', async () => {
        const w = await open()
        await w.find('.rel-search input').setValue('MILL')
        expect(w.findAll('.rel-search + .rel-hits li').map(li => li.text())).toEqual([
            expect.stringContaining('Ada Mill'), expect.stringContaining('Bo Mill'),
        ])
        await w.find('.rel-search input').setValue('keep')
        await w.findAll('.rel-search + .rel-hits li')[0]!.trigger('click')
        expect(selectedName(w)).toBe('Cy Keep')
        expect((w.find('.rel-search input').element as HTMLInputElement).value).toBe('')
        expect(w.find('.rel-search + .rel-hits').exists()).toBe(false)
    })

    it('a search that matches nobody lists nothing', async () => {
        const w = await open()
        await w.find('.rel-search input').setValue('zz')
        expect(w.find('.rel-search + .rel-hits').exists()).toBe(false)
    })

    it('lists the selected character\'s ties from their end, and a tie walks to the other person', async () => {
        const w = await open()
        expect(w.findAll('.rel-ties li').map(li => li.text())).toEqual(['parent of Bo Mill'])
        await w.findAll('.rel-ties li')[0]!.trigger('click')
        expect(selectedName(w)).toBe('Bo Mill')
        expect(w.findAll('.rel-ties li').map(li => li.text())).toEqual(['child of Ada Mill', 'friend of Cy Keep'])
    })

    it('someone with no ties says so, and is listed as related to nobody', async () => {
        const w = await open('?timelineId=7&characterId=dee')
        expect(w.find('section.rel-block--grow .rel-hint').text()).toBe('No relations recorded.')
        const loners = section(w, 'Not related to anyone')
        expect(loners.findAll('li').map(li => li.text())).toEqual(['Dee Stray'])
        await mode(w, 'Arc')
        await loners.findAll('li')[0]!.trigger('click')
        expect(selectedName(w)).toBe('Dee Stray')
    })

    it('the finder says how two people are related, through whoever joins them', async () => {
        const w = await open()
        await w.findAll('.rel-select')[1]!.setValue('cy')
        const said = w.find('.rel-path').text()
        expect(said).toContain('Bo Mill')
        expect(said).toContain('parent of')
        expect(said).toContain('friend of')
    })

    it('the finder asks for two different people, and says when nothing joins them', async () => {
        const w = await open()
        await w.findAll('.rel-select')[1]!.setValue('ada')
        expect(w.find('.rel-path').text()).toBe('Pick two different characters.')
        await w.findAll('.rel-select')[1]!.setValue('dee')
        expect(w.find('.rel-path').text()).toBe('Nothing connects them — not through the relations recorded here.')
        await w.findAll('.rel-select')[1]!.setValue('')
        expect(w.find('.rel-path').exists()).toBe(false)
    })

    it('the year is off until ticked; before a tie began, it does not join anyone', async () => {
        const w = await open()
        const year = section(w, 'As of year')
        expect(year.find('input.rel-range').attributes('disabled')).toBeDefined()
        expect(year.find('input.rel-range').attributes()).toMatchObject({ min: '1200', max: '1260' })

        await year.find('input[type=checkbox]').setValue(true)
        expect(year.find('b').text()).toBe('1260')
        await w.findAll('.rel-select')[1]!.setValue('cy')
        expect(w.find('.rel-path').text()).toContain('Bo Mill')

        await year.find('input.rel-range').setValue('1235')
        expect(w.find('.rel-path').text()).toBe('Nothing connects them — not through the relations recorded here.')
    })

    it('a cast with no years has no year to scrub', async () => {
        api.GetTimelineRelations.mockResolvedValueOnce(cast({
            Characters: [person('ada', 'Ada', 'Mill'), person('bo', 'Bo', 'Mill')],
            Relations: [tie(1, 'ada', 'bo', 'parent')],
        }))
        const w = await open()
        expect(section(w, 'How are they related')).toBeDefined()
        expect(w.findAll('section.rel-block').some(s => s.text().includes('As of year'))).toBe(false)
    })

    it('unticking a kind hides its lines but does not unrelate anybody', async () => {
        const w = await open()
        const kinds = section(w, 'Kinds')
        expect(kinds.findAll('label').map(l => l.text())).toEqual(['family', 'social'])
        expect(stage().findOne('.edge-2').attrs.visible).toBe(true)

        await kinds.findAll('input')[1]!.setValue(false)
        expect(stage().findOne('.edge-2').attrs.visible).toBe(false)
        await w.findAll('.rel-select')[1]!.setValue('cy')
        expect(w.find('.rel-path').text()).toContain('Bo Mill')

        await kinds.findAll('input')[1]!.setValue(true)
        expect(stage().findOne('.edge-2').attrs.visible).toBe(true)
    })

    it('the genogram\'s kinds start off and are its own: ticking one there hides nothing elsewhere', async () => {
        const w = await open()
        await mode(w, 'Genogram')
        const boxes = () => section(w, 'Kinds').findAll('input').map(i => (i.element as HTMLInputElement).checked)
        expect(boxes()).toEqual([false, false])
        expect(section(w, 'Kinds').text()).toContain('Off by default here')
        await section(w, 'Kinds').findAll('input')[1]!.setValue(true)
        expect(boxes()).toEqual([false, true])

        await mode(w, 'Knots')
        expect(boxes()).toEqual([true, true])
        expect(section(w, 'Kinds').text()).not.toContain('Off by default here')
    })

    it('the sociogram says when nobody has a faction', async () => {
        api.GetTimelineRelations.mockResolvedValueOnce(cast({
            Characters: [person('ada', 'Ada', 'Mill'), person('bo', 'Bo', 'Mill')],
        }))
        const w = await open()
        await mode(w, 'Sociogram')
        expect(w.text()).toContain('Nobody has a faction yet, so there is one ring')
        await mode(w, 'Chord')
        expect(w.text()).toContain('Nobody has a faction yet, so there is one arc')
    })

    it('with factions, the sociogram has no such hint', async () => {
        const w = await open()
        await mode(w, 'Sociogram')
        expect(w.text()).not.toContain('Nobody has a faction yet')
    })

    it('the chain asks for two people until it has them, then draws the route between', async () => {
        const w = await open()
        await mode(w, 'Chain')
        expect(stage().find('Text').some((t: any) => String(t.attrs.text).startsWith('Pick two people'))).toBe(true)
        expect(discIds()).toEqual([])

        await w.findAll('.rel-select')[1]!.setValue('cy')
        expect(discIds()).toEqual(['ada', 'bo', 'cy'])
        expect(stage().find('Text').map((t: any) => t.attrs.text)).toEqual(expect.arrayContaining(['parent of', 'friend of']))
    })

    it('the chain folds to fit and straightens back out', async () => {
        const w = await open()
        await mode(w, 'Chain')
        await button(w, 'Fit the chain on screen').trigger('click')
        expect(button(w, 'Straighten the chain out')).toBeDefined()
        await button(w, 'Straighten the chain out').trigger('click')
        expect(button(w, 'Fit the chain on screen')).toBeDefined()
    })

    it('Reset view puts the zoom and the pan back', async () => {
        const w = await open()
        stage().scale({ x: 2, y: 2 })
        stage().position({ x: 30, y: 40 })
        await button(w, 'Reset view').trigger('click')
        expect(stage().scale()).toEqual({ x: 1, y: 1 })
        expect(stage().position()).toEqual({ x: 0, y: 0 })
    })

    it('Unpin all is only offered where there is a layout to let loose', async () => {
        const w = await open()
        expect(w.find('.rel-tools').text()).toContain('Unpin all')
        await mode(w, 'Arc')
        expect(w.find('.rel-tools').text()).not.toContain('Unpin all')
    })
})

// ── The chord circle ─────────────────────────────────────────────────────────

describe('RelationsApp — the chord circle', () => {
    const arcs = () => stage().find('Arc')
    const heading = (w: VueWrapper) => w.find('.rel-block--chord h3').text()

    it('clicking an arc lists the ties it is made of; clicking it again lets it go', async () => {
        const w = await open()
        await mode(w, 'Chord')
        expect(arcs()).toHaveLength(2)
        expect(w.find('.rel-block--chord').exists()).toBe(false)

        arcs()[0]!.fire('click')
        await flushPromises()
        expect(heading(w)).toBe('Keep — 1 tie')
        expect(w.findAll('.rel-block--chord li .rel-tie-text').map(t => t.text())).toEqual(['Bo Mill — Cy Keep'])
        expect(w.findAll('.rel-block--chord li em').map(t => t.text())).toEqual(['friend'])

        arcs()[1]!.fire('click')
        await flushPromises()
        expect(heading(w)).toBe('Mill — 2 ties')

        arcs()[1]!.fire('click')
        await flushPromises()
        expect(w.find('.rel-block--chord').exists()).toBe(false)
    })

    it('a ribbon lists the ties between its two groups, and a row picks the person', async () => {
        const w = await open()
        await mode(w, 'Chord')
        // Own loops are drawn first, so the last ribbon is the one that crosses.
        stage().find('Shape').at(-1).fire('click')
        await flushPromises()
        expect(heading(w)).toMatch(/^(Keep ↔ Mill|Mill ↔ Keep) — 1 tie$/)
        await w.findAll('.rel-block--chord li')[0]!.trigger('click')
        expect(selectedName(w)).toBe('Bo Mill')
    })

    it('by kind, an arc is the people who have that kind of tie', async () => {
        const w = await open()
        await mode(w, 'Chord')
        await button(w, 'Kinds').trigger('click')
        await flushPromises()
        expect(button(w, 'Kinds').classes()).toContain('is-on')
        expect(w.text()).toContain('One arc per kind of relation')

        arcs()[0]!.fire('click')
        await flushPromises()
        expect(heading(w)).toBe('family — 2 characters')
        expect(w.findAll('.rel-block--chord li em').map(e => e.text())).toEqual(['family', 'family, social'])
    })

    it('switching what goes round the circle, or the view, drops the pick', async () => {
        const w = await open()
        await mode(w, 'Chord')
        arcs()[0]!.fire('click')
        await flushPromises()
        await button(w, 'Kinds').trigger('click')
        await flushPromises()
        expect(w.find('.rel-block--chord').exists()).toBe(false)

        arcs()[0]!.fire('click')
        await flushPromises()
        await mode(w, 'Knots')
        await mode(w, 'Chord')
        expect(w.find('.rel-block--chord').exists()).toBe(false)
    })

    it('a click on the empty dark drops the pick and the selection', async () => {
        const w = await open()
        await mode(w, 'Chord')
        arcs()[0]!.fire('click')
        await flushPromises()
        stage().fire('click')
        await flushPromises()
        expect(w.find('.rel-block--chord').exists()).toBe(false)
        expect(w.find('section.rel-block--grow').exists()).toBe(false)
    })
})

// ── The matrix ───────────────────────────────────────────────────────────────

describe('RelationsApp — the matrix', () => {
    /** Down the side, in the order the grid laid them out. */
    const order = () => stage().find('Text')
        .filter((t: any) => t.attrs.align === 'right')
        .sort((a: any, b: any) => a.attrs.y - b.attrs.y)
    const sheet = () => stage().find('Rect').find((r: any) => r.attrs.fill === 'transparent')

    it('a square asks how its row and its column are related', async () => {
        const w = await open()
        await mode(w, 'Matrix')
        const names = order().map((t: any) => t.attrs.text)
        // Row 0, column 1, a cell being 22 px.
        h.state.pointer = { x: 27, y: 5 }
        sheet().fire('click')
        await flushPromises()
        const ids: Record<string, string> = { 'Ada Mill': 'ada', 'Bo Mill': 'bo', 'Cy Keep': 'cy', 'Dee Stray': 'dee' }
        expect(w.findAll('.rel-select')[0]!.element).toHaveProperty('value', ids[names[0]])
        expect(w.findAll('.rel-select')[1]!.element).toHaveProperty('value', ids[names[1]])
        expect(w.find('.rel-path').exists()).toBe(true)
    })

    it('the diagonal selects that person', async () => {
        const w = await open()
        await mode(w, 'Matrix')
        const last = order().at(-1).attrs.text
        h.state.pointer = { x: 22 * 3 + 5, y: 22 * 3 + 5 }
        sheet().fire('click')
        await flushPromises()
        expect(selectedName(w)).toBe(last)
    })

    it('a click that ends a pan picks nothing', async () => {
        const w = await open()
        await mode(w, 'Matrix')
        stage().fire('mousedown')
        stage().fire('dragmove')
        h.state.pointer = { x: 22 * 3 + 5, y: 22 * 3 + 5 }
        sheet().fire('click')
        await flushPromises()
        expect(selectedName(w)).toBe('Ada Mill')
    })

    it('a name down the side fills the first end, one across the top the second', async () => {
        const w = await open()
        await mode(w, 'Matrix')
        order().find((t: any) => t.attrs.text === 'Cy Keep').fire('click')
        stage().find('Text').find((t: any) => t.attrs.rotation === -90 && t.attrs.text === 'Bo Mill').fire('click')
        await flushPromises()
        expect(w.findAll('.rel-select')[0]!.element).toHaveProperty('value', 'cy')
        expect(w.findAll('.rel-select')[1]!.element).toHaveProperty('value', 'bo')
        expect(w.find('.rel-path').text()).toContain('friend of')
        expect(w.text()).toContain('Show the route on the grid')
    })
})

// ── Discs on the stage ───────────────────────────────────────────────────────

describe('RelationsApp — discs on the stage', () => {
    it('a click selects them and rings them', async () => {
        const w = await open()
        disc('cy').fire('click')
        await flushPromises()
        expect(selectedName(w)).toBe('Cy Keep')
        expect(disc('cy').findOne('.sel').attrs.visible).toBe(true)
        expect(disc('ada').findOne('.sel').attrs.visible).toBe(false)
    })

    it('a right-button click is the menu\'s, not a selection', async () => {
        const w = await open()
        disc('cy').fire('click', { button: 2 })
        await flushPromises()
        expect(selectedName(w)).toBe('Ada Mill')
    })

    it('a tap, which has no button, still selects', async () => {
        const w = await open()
        disc('bo').handlers.tap[0]({ evt: {}, cancelBubble: false })
        await flushPromises()
        expect(selectedName(w)).toBe('Bo Mill')
    })

    it('in the genogram a click re-roots the chart on them', async () => {
        const w = await open()
        await mode(w, 'Genogram')
        expect(disc('ada').findOne('Circle').attrs.strokeWidth).toBe(5)
        disc('bo').fire('click')
        await flushPromises()
        expect(disc('bo').findOne('Circle').attrs.strokeWidth).toBe(5)
        expect(disc('ada').findOne('Circle').attrs.strokeWidth).toBe(2.5)
    })

    it('the genogram says when the root has no family recorded', async () => {
        const w = await open('?timelineId=7&characterId=cy')
        await mode(w, 'Genogram')
        expect(w.find('.rel-overlay').text()).toContain('No parents or children recorded for this character yet')
    })

    it('a double-click opens them in the characters window', async () => {
        await open()
        disc('bo').fire('dblclick')
        expect(api.OpenCharactersWindow).toHaveBeenCalledWith(7, 'bo')
    })

    it('says so when the characters window will not open', async () => {
        api.OpenCharactersWindow.mockRejectedValueOnce(new Error('no window'))
        const w = await open()
        disc('bo').fire('dblclick')
        await flushPromises()
        expect(w.find('.rel-error').text()).toBe('Could not open the characters window: no window')
        expect(logError).toHaveBeenCalledWith('RelationsApp: Could not open the characters window', expect.any(Error))
    })

    it('the pointer shows a hand over a disc', async () => {
        await open()
        disc('bo').fire('mouseenter')
        expect(stage().attrs.container.style.cursor).toBe('pointer')
        disc('bo').fire('mouseleave')
        expect(stage().attrs.container.style.cursor).toBe('default')
    })
})

// ── The right-click menu ─────────────────────────────────────────────────────

describe('RelationsApp — the right-click menu', () => {
    it('opens at the pointer on whoever was right-clicked, and rings them', async () => {
        const w = await open()
        disc('bo').fire('contextmenu', { clientX: 33, clientY: 44 })
        await flushPromises()
        expect(w.find('.rel-menu').attributes('style')).toContain('left: 33px')
        expect(w.find('.rel-menu').attributes('style')).toContain('top: 44px')
        expect(menuButtons(w)).toEqual(['Their timeline', 'Open in characters', 'Centre the genogram here', 'Unpin', 'Relation A', 'Relation B'])
        expect(selectedName(w)).toBe('Bo Mill')
        expect(disc('bo').findOne('.sel').attrs.visible).toBe(true)
    })

    it('opened in a corner of the window, it is pulled whole back inside by its drawn size', async () => {
        const w = await open()
        const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 190, height: 220 } as DOMRect)
        disc('bo').fire('contextmenu', { clientX: window.innerWidth - 2, clientY: window.innerHeight - 2 })
        await flushPromises()
        expect(w.find('.rel-menu').attributes('style')).toContain(`left: ${window.innerWidth - 194}px`)
        expect(w.find('.rel-menu').attributes('style')).toContain(`top: ${window.innerHeight - 224}px`)
        rect.mockRestore()
    })

    it('offers Unpin only in the knots', async () => {
        const w = await open()
        await mode(w, 'Arc')
        disc('bo').fire('contextmenu')
        await flushPromises()
        expect(menuButtons(w)).not.toContain('Unpin')
    })

    it('Their timeline and Open in characters ask the host, and close the menu', async () => {
        const w = await open()
        disc('bo').fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Their timeline').trigger('click')
        expect(api.OpenCharacterTimeline).toHaveBeenCalledWith(7, 'bo')
        expect(w.find('.rel-menu').exists()).toBe(false)

        disc('cy').fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Open in characters').trigger('click')
        expect(api.OpenCharactersWindow).toHaveBeenCalledWith(7, 'cy')
        expect(w.find('.rel-menu').exists()).toBe(false)
    })

    it('Open in characters says so when it fails', async () => {
        api.OpenCharactersWindow.mockRejectedValueOnce(new Error('no window'))
        const w = await open()
        disc('cy').fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Open in characters').trigger('click')
        await flushPromises()
        expect(w.find('.rel-error').text()).toBe('Could not open the characters window: no window')
    })

    it('Centre the genogram here switches to the genogram rooted on them', async () => {
        const w = await open()
        disc('bo').fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Centre the genogram here').trigger('click')
        await flushPromises()
        expect(button(w, 'Genogram').classes()).toContain('is-on')
        expect(disc('bo').findOne('Circle').attrs.strokeWidth).toBe(5)
    })

    it('Relation A and B fill the two ends of the finder', async () => {
        const w = await open()
        disc('cy').fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Relation A').trigger('click')
        disc('dee').fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Relation B').trigger('click')
        expect(w.findAll('.rel-select')[0]!.element).toHaveProperty('value', 'cy')
        expect(w.findAll('.rel-select')[1]!.element).toHaveProperty('value', 'dee')
    })

    it('Unpin lets one person loose and saves the rest', async () => {
        vi.useFakeTimers()
        h.state.settings.relations_positions = JSON.stringify({ ada: { x: 5, y: 6 }, bo: { x: 1, y: 2 } })
        const w = await open()
        disc('ada').fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Unpin').trigger('click')
        vi.advanceTimersByTime(600)
        expect(api.SetMiscSetting).toHaveBeenCalledWith('relations_positions', JSON.stringify({ bo: { x: 1, y: 2 } }), 7)
    })

    it('on the backdrop, the menu is the view\'s: fit, and unpin all', async () => {
        const w = await open()
        stage().fire('contextmenu')
        await flushPromises()
        expect(menuButtons(w)).toEqual(['Fit to window', 'Unpin all'])
        stage().scale({ x: 3, y: 3 })
        await menuButton(w, 'Fit to window').trigger('click')
        expect(stage().scaleX()).not.toBe(3)
        expect(w.find('.rel-menu').exists()).toBe(false)
    })

    it('a click off the menu closes it', async () => {
        const w = await open()
        disc('bo').fire('contextmenu')
        await flushPromises()
        await w.find('.rel-menu-backdrop').trigger('click')
        expect(w.find('.rel-menu').exists()).toBe(false)
    })

    it('in the family tree window there is no finder to fill', async () => {
        const w = await open('?timelineId=7&characterId=ada&only=tree')
        disc('bo').fire('contextmenu')
        await flushPromises()
        expect(menuButtons(w)).toEqual(['Their timeline', 'Open in characters', 'Centre the genogram here'])
    })

    it('the browser\'s own menu is kept off the window, but not off a text field', async () => {
        const w = await open()
        const off = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
        w.find('.rel-stage').element.dispatchEvent(off)
        expect(off.defaultPrevented).toBe(true)
        const on = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
        w.find('.rel-search input').element.dispatchEvent(on)
        expect(on.defaultPrevented).toBe(false)
    })
})

// ── Pictures ─────────────────────────────────────────────────────────────────

describe('RelationsApp — pictures', () => {
    const shot = (w: VueWrapper, label: string) => w.find(`.rel-shots button[aria-label="${label}"]`)

    it('Copy says plainly when the window has no clipboard', async () => {
        vi.stubGlobal('ClipboardItem', undefined)
        const w = await open()
        await shot(w, 'Copy the picture to the clipboard').trigger('click')
        await flushPromises()
        expect(w.find('.rel-error').text()).toBe('Could not copy the picture: this window has no clipboard access — save the picture instead')
        expect(logError).toHaveBeenCalledWith('RelationsApp: Could not copy the picture', expect.any(Error))
    })

    it('Save says so when there is nothing drawn to save', async () => {
        h.state.rect = { x: 0, y: 0, width: 0, height: 0 }
        const w = await open()
        await shot(w, 'Save the picture as a PNG').trigger('click')
        await flushPromises()
        expect(w.find('.rel-error').text()).toBe('Could not save the picture: there is nothing drawn to make a picture of')
    })

    it('Save saves the whole drawing as a PNG named for the view, and puts the view back', async () => {
        const ctx = new Proxy({}, { get: () => () => {} })
        const spies = [
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never),
            vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(new Blob(['png']))),
        ]
        const clicks: string[] = []
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push(this.download) })
        vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }))
        try {
            const w = await open()
            await mode(w, 'Arc')
            stage().scale({ x: 0.5, y: 0.5 })
            stage().position({ x: 12, y: 34 })
            await shot(w, 'Save the picture as a PNG').trigger('click')
            await flushPromises()
            expect(clicks).toEqual(['relations-arc.png'])
            expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x')
            expect(w.find('.rel-notice').text()).toBe('Picture saved.')
            expect(stage().scale()).toEqual({ x: 0.5, y: 0.5 })
            expect(stage().position()).toEqual({ x: 12, y: 34 })
        } finally {
            spies.forEach(s => s.mockRestore())
            click.mockRestore()
        }
    })

    it('Save says so when the page gets no canvas to paint on', async () => {
        const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
        try {
            const w = await open()
            await shot(w, 'Save the picture as a PNG').trigger('click')
            await flushPromises()
            expect(w.find('.rel-error').text()).toBe('Could not save the picture: this window would not give the page a 2D canvas')
        } finally {
            spy.mockRestore()
        }
    })

    it('the options say how big the picture comes out, and change with the size', async () => {
        const w = await open()
        expect(w.find('.rel-shot-opts').exists()).toBe(false)
        await shot(w, 'How the picture comes out').trigger('click')
        await nextTick()
        const dims = () => w.find('.rel-shot-opts .rel-hint').text()
        expect(dims()).toMatch(/\d+ × \d+ pixels\.$/)
        const at2 = dims()
        await w.findAll('.rel-shot-row button').find(b => b.text() === '1×')!.trigger('click')
        expect(dims()).not.toBe(at2)
        expect(w.findAll('.rel-shot-opts input[type=radio]')).toHaveLength(4)
    })

    it('with nothing drawn, the options say so', async () => {
        h.state.rect = null
        const w = await open()
        await shot(w, 'How the picture comes out').trigger('click')
        await nextTick()
        expect(w.find('.rel-shot-opts .rel-hint').text()).toContain('Nothing drawn yet.')
    })

    it('a press on the stage shuts the options', async () => {
        const w = await open()
        await shot(w, 'How the picture comes out').trigger('click')
        stage().fire('mousedown')
        await nextTick()
        expect(w.find('.rel-shot-opts').exists()).toBe(false)
    })
})
