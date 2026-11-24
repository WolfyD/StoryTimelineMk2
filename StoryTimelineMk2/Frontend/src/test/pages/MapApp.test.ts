import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'

/**
 * The map window (BL-16). The maths has its own tests (mapTree, mapTime, mapScale, mapFootprint,
 * mapMarker); here Konva is a fake that keeps the tree of what was drawn, so a test can click a pin,
 * right-click the map or read where the view went, and the window's own wiring is what is under test.
 * Flights land on the frame they start: the fake Animation runs its one frame a long way in.
 */

const h = vi.hoisted(() => {
    const SKIP = new Set(['then', 'toJSON', 'constructor'])
    const state = {
        handlers: [] as ((m: any) => void)[],
        settings: {} as Record<string, string | null>,
        frames: [] as FrameRequestCallback[],
        stages: [] as any[],
        pointer: { x: 500, y: 250 },
        badImages: new Set<string>(),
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
            this.attrs = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, visible: true, opacity: 1, ...attrs }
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
                evt: { button: 0, clientX: 10, clientY: 20, deltaY: 1, shiftKey: false, preventDefault() {}, ...evt },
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
        getChildren() { return this.children }
        hasChildren() { return this.children.length > 0 }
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
        size(p?: { width: number; height: number }) {
            if (!p) return { width: this.attrs.width, height: this.attrs.height }
            this.attrs.width = p.width
            this.attrs.height = p.height
            return this.self
        }
        setAttrs(o: Record<string, unknown>) { Object.assign(this.attrs, o); return this.self }
        /** A tween straight to its end. */
        to(cfg: Record<string, any>) {
            const { onUpdate, onFinish, duration: _d, easing: _e, ...attrs } = cfg
            Object.assign(this.attrs, attrs)
            onUpdate?.()
            onFinish?.()
        }
        clone(a: Record<string, unknown> = {}) { return new (this.constructor as any)({ ...this.attrs, ...a }) }
        container() { return this.attrs.container ?? (this.attrs.container = { style: {} }) }
        getAbsoluteTransform() {
            const s = this.attrs.scaleX || 1
            const { x, y } = this.attrs
            const inverse = { point: (p: { x: number; y: number }) => ({ x: (p.x - x) / s, y: (p.y - y) / s }) }
            return { copy: () => ({ invert: () => inverse }) }
        }
        stopDrag() {}
        getPointerPosition() { return { x: 400, y: 300 } }
        getRelativePointerPosition() { return state.pointer }
        toCanvas() { return document.createElement('canvas') }
    }
    const kind = (name: string) => class extends Node { constructor(a?: Record<string, any>) { super(name, a) } }
    const Konva = {
        Stage: kind('Stage'), Layer: kind('Layer'), Group: kind('Group'), Circle: kind('Circle'),
        Rect: kind('Rect'), Line: kind('Line'), Text: kind('Text'), Shape: kind('Shape'), Arc: kind('Arc'),
        Image: kind('Image'), Label: kind('Label'), Tag: kind('Tag'), Ring: kind('Ring'), Path: kind('Path'),
        Star: kind('Star'),
        Animation: class {
            fn: (f: { time: number }) => void
            constructor(fn: (f: { time: number }) => void) { this.fn = fn }
            start() { this.fn({ time: 1e9 }) }
            stop() {}
        },
        Tween: class { play() {} destroy() {} },
        Easings: { EaseInOut: (t: number, b: number, c: number, d: number) => b + (c * t) / d, EaseOut: (t: number, b: number, c: number, d: number) => b + (c * t) / d },
        Util: { colorToRGBA: () => ({ r: 1, g: 2, b: 3, a: 1 }) },
    }
    /** A picture that decodes, unless its address is on the bad list. */
    class FakeImage {
        src = ''
        naturalWidth = 1000
        naturalHeight = 500
        decode() {
            return state.badImages.has(this.src) ? Promise.reject(new Error('EncodingError')) : Promise.resolve()
        }
    }
    return { state, Konva, FakeImage }
})

vi.mock('konva', () => ({ default: h.Konva }))
vi.mock('@/utils/useAppTheme', () => ({ useAppTheme: () => {} }))
vi.mock('@/bridge/api', () => ({
    BackendAPI: {
        GetMaps: vi.fn(),
        EnsureMapViews: vi.fn(),
        SaveMap: vi.fn(),
        SetMapPicture: vi.fn(),
        DeleteMap: vi.fn(),
        SaveLocation: vi.fn(),
        DeleteLocation: vi.fn(),
        GetLocationItems: vi.fn(),
        GetMapEvents: vi.fn(),
        GetTimelineCalendar: vi.fn(),
        GetCharacterAppearances: vi.fn(),
        GetTimelineRelations: vi.fn(),
        GetMiscSetting: vi.fn(),
        SetMiscSetting: vi.fn(),
        OpenMapCastWindow: vi.fn(),
        CloseMapCastWindow: vi.fn(),
        MapCast: vi.fn(),
        OpenCharactersWindow: vi.fn(),
        onHostMessage: vi.fn((fn: (m: any) => void) => {
            h.state.handlers.push(fn)
            return () => { h.state.handlers.splice(h.state.handlers.indexOf(fn), 1) }
        }),
    },
    logError: vi.fn(),
}))
vi.mock('@/components/WindowTitleBar.vue', () => ({ default: { name: 'WindowTitleBar', template: '<div></div>', props: ['title', 'subtitle', 'showMaximize'] } }))
vi.mock('@/components/HoverTip.vue', () => ({ default: { name: 'HoverTip', template: '<i></i>' } }))
vi.mock('@/components/TimeTrack.vue', () => ({ default: { name: 'TimeTrack', template: '<div class="time-track"></div>', props: ['at', 'from', 'min', 'max', 'ticks', 'step', 'label'] } }))
vi.mock('@/components/MapInfoPanel.vue', () => ({ default: { name: 'MapInfoPanel', template: '<div class="info-panel"></div>', props: ['map', 'places'] } }))
vi.mock('@/components/EditMapModal.vue', () => ({ default: { name: 'EditMapModal', template: '<div class="edit-map"></div>', props: ['map', 'canImport'] } }))
vi.mock('@/components/EditPlaceModal.vue', () => ({ default: { name: 'EditPlaceModal', template: '<div class="edit-place"></div>', props: ['pin', 'maps', 'currentMapId'] } }))
vi.mock('@/components/ImagePickerModal.vue', () => ({ default: { name: 'ImagePickerModal', template: '<div class="picker"></div>', props: ['itemId', 'alreadyLinked', 'pickOnly'] } }))
vi.mock('@/components/ConfirmModal.vue', () => ({
    default: {
        name: 'ConfirmModal',
        template: '<div class="confirm"><h3>{{ title }}</h3><p>{{ message }}</p></div>',
        props: ['title', 'message', 'confirmLabel', 'danger'],
    },
}))

import MapApp from '@/pages/MapApp.vue'
import { BackendAPI, logError } from '@/bridge/api'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>

const pin = (Id: string, MapId: string, Name: string, X: number, Y: number, over: Record<string, unknown> = {}) => ({
    Id, MapId, Name, X, Y, ChildMapId: null, Description: null, Color: null, FootprintW: null, MarkerStyle: null,
    ...over,
})

const map = (Id: string, Name: string, Locations: any[], over: Record<string, unknown> = {}) => ({
    Id, TimelineId: 7, Name, Description: null, PictureId: `pic-${Id}`,
    NorthOffset: 0, CompassX: 1, CompassY: 0, CompassSize: 38,
    ScaleLength: 10, ScaleUnit: 'miles', ScaleFraction: 0.2, GridCols: 0, MarkerStyle: null,
    PicturePath: null, PictureWidth: 1000, PictureHeight: 500,
    OverviewPath: `Maps/${Id}.webp`, DetailPath: `Maps/${Id}.webp`, ViewError: null,
    Locations,
    ...over,
})

/**
 * The world holds a kingdom, the kingdom a city, the city an inn — three levels of doors, which is what
 * a trail is for. A second root with no picture yet sits beside the world. A fresh copy each time: the
 * page writes into what it is handed.
 */
const world = () => [
    map('world', 'World', [
        pin('p-king', 'world', 'Kingdom gate', 0.5, 0.5, { ChildMapId: 'kingdom' }),
        pin('p-port', 'world', 'Port', 0.2, 0.3),
    ]),
    map('kingdom', 'Kingdom', [pin('p-city', 'kingdom', 'City gate', 0.4, 0.6, { ChildMapId: 'city' })]),
    map('city', 'City', [pin('p-inn', 'city', 'Inn', 0.7, 0.2)]),
    map('blank', 'Blank', [], { PictureId: null, OverviewPath: null, DetailPath: null, PictureWidth: null, PictureHeight: null }),
]

const ev = (ItemId: string, Title: string, year: number, LocationId: string, MapId: string, who = ['ada']) => ({
    ItemId, Title, TypeId: 1, Color: null, Year: year, EndYear: 0,
    AbsoluteStart: year, AbsoluteEnd: year, LocationId, MapId,
    Cast: who.map(id => ({ CharacterId: id, Name: id[0]!.toUpperCase() + id.slice(1), Color: '#336699' })),
})

const happenings = () => [
    ev('e1', 'Landing', 1200, 'p-port', 'world'),
    ev('e2', 'Feast', 1210, 'p-port', 'world'),
]

const mounted: VueWrapper[] = []

async function open(search = '?timelineId=7') {
    history.replaceState(null, '', search || location.pathname)
    const w = mount(MapApp, { attachTo: document.body })
    mounted.push(w)
    await flushPromises()
    return w
}

async function push(action: string, payload: unknown) {
    h.state.handlers.forEach(fn => fn({ action, payload }))
    await flushPromises()
}

const stage = () => h.state.stages.at(-1)
const pinNode = (id: string) => stage().find(`.${id}`)[0]
const imageNode = () => stage().find('Image')[0]
const crumbs = (w: VueWrapper) => w.findAll('.crumbs .crumb').map(b => b.text())
const button = (w: VueWrapper, text: string) => w.findAll('button').find(b => b.text().includes(text))!
const aria = (w: VueWrapper, label: string) => w.find(`button[aria-label="${label}"]`)
const menuButtons = (w: VueWrapper) => w.findAll('.map-menu button').map(b => b.text())
const menuButton = (w: VueWrapper, text: string) => w.findAll('.map-menu button').find(b => b.text().includes(text))!
const flash = (w: VueWrapper) => w.find('.map-flash').text()
const modal = (w: VueWrapper, name: string) => w.findComponent({ name })
const emit = async (w: VueWrapper, name: string, event: string, ...args: unknown[]) => {
    modal(w, name).vm.$emit(event, ...args)
    await flushPromises()
}
/** Every frame queued so far, run a long way past its start — a glide arrives. */
const runFrames = async () => {
    for (let i = 0; i < 20 && h.state.frames.length; i++) {
        const due = h.state.frames.splice(0)
        due.forEach(fn => fn(performance.now() + 1e6))
    }
    await flushPromises()
}
const key = async (k: string) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
    await flushPromises()
}

beforeEach(() => {
    vi.clearAllMocks()
    h.state.handlers.length = 0
    h.state.stages.length = 0
    h.state.frames.length = 0
    h.state.settings = {}
    h.state.pointer = { x: 500, y: 250 }
    h.state.badImages = new Set()
    let maps = world()
    api.GetMaps.mockImplementation(() => Promise.resolve(maps))
    // A reload asks again; what was deleted is gone from the answer.
    api.DeleteMap.mockImplementation((id: string) => { maps = maps.filter(m => m.Id !== id); return Promise.resolve({ status: 'ok' }) })
    api.EnsureMapViews.mockResolvedValue(null)
    api.SaveMap.mockImplementation((m: any) => Promise.resolve({ status: 'ok', map: { ...map('fresh', m.Name, []), ...m, Id: m.Id ?? 'fresh' } }))
    api.SetMapPicture.mockResolvedValue({ status: 'cancelled' })
    api.SaveLocation.mockImplementation((l: any) => Promise.resolve({ status: 'ok', location: { ...pin('p-new', l.MapId, l.Name, l.X, l.Y), ...l, Id: l.Id ?? 'p-new' } }))
    api.DeleteLocation.mockResolvedValue({ status: 'ok' })
    api.GetLocationItems.mockResolvedValue([])
    api.GetMapEvents.mockImplementation(() => Promise.resolve(happenings()))
    api.GetTimelineCalendar.mockResolvedValue(null)
    api.GetCharacterAppearances.mockResolvedValue([])
    api.GetTimelineRelations.mockResolvedValue({ Characters: [], Relations: [], Types: [] })
    api.GetMiscSetting.mockImplementation((k: string) => Promise.resolve({ status: 'ok', value: h.state.settings[k] ?? null }))
    api.SetMiscSetting.mockResolvedValue({ status: 'ok' })
    api.OpenMapCastWindow.mockResolvedValue({ status: 'ok' })
    api.CloseMapCastWindow.mockResolvedValue({ status: 'ok' })
    api.MapCast.mockResolvedValue({ status: 'ok' })
    api.OpenCharactersWindow.mockResolvedValue({ status: 'ok' })
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => h.state.frames.push(fn))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('Image', h.FakeImage)
    localStorage.clear()
})

afterEach(() => {
    while (mounted.length) mounted.pop()!.unmount()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

// ── Opening ───────────────────────────────────────────────────────────────────

describe('MapApp — opening', () => {
    it('says it is loading, then opens on the first top-level map with its places drawn', async () => {
        let answer!: (v: unknown) => void
        api.GetMaps.mockReturnValueOnce(new Promise(r => { answer = r }))
        const w = await open()
        expect(w.find('.places-block .side-note').text()).toBe('Loading…')

        answer(world())
        await flushPromises()
        expect(api.GetMaps).toHaveBeenCalledWith(7)
        expect(crumbs(w)).toEqual(['World'])
        expect(w.find('.exit-up').exists()).toBe(false)
        expect(pinNode('p-king')).toBeTruthy()
        expect(pinNode('p-port')).toBeTruthy()
        expect(imageNode().attrs.image.src).toBe('https://media.app/Maps/world.webp')
        expect(modal(w, 'WindowTitleBar').props()).toMatchObject({ title: 'World', subtitle: 'World' })
    })

    it('with no maps at all, says so in the list and offers a new one on the stage', async () => {
        api.GetMaps.mockResolvedValue([])
        const w = await open()
        expect(w.find('.places-block .side-note').text()).toBe('No maps yet. Make one, then give it an image.')
        expect(w.find('.stage-note').text()).toContain('No maps in this timeline yet.')
        expect(w.find('.bar-actions').exists()).toBe(false)
    })

    it('opened on a map three levels down, the trail runs from the world and the way out is there', async () => {
        const w = await open('?timelineId=7&mapId=city')
        expect(crumbs(w)).toEqual(['World', 'Kingdom', 'City'])
        expect(w.find('.exit-up').text()).toBe('Kingdom')
        expect(modal(w, 'WindowTitleBar').props('subtitle')).toBe('World › Kingdom › City')
    })

    it('opened on a place, selects it and lists what happened there', async () => {
        api.GetLocationItems.mockResolvedValue([{ Id: 'e9', Title: 'The brawl' }])
        const w = await open('?timelineId=7&mapId=city&locationId=p-inn')
        expect(api.GetLocationItems).toHaveBeenCalledWith('p-inn')
        expect(w.find('.place-block .place-name').text()).toContain('Inn')
        expect(w.find('.here-items').text()).toContain('The brawl')
        expect(crumbs(w)).toEqual(['World', 'Kingdom', 'City'])
    })

    it('a calendar that will not load is said, and the map opens anyway', async () => {
        api.GetTimelineCalendar.mockRejectedValue(new Error('bad json'))
        const w = await open()
        expect(w.find('.map-flash.bad').text()).toContain('Could not load the calendar — map dates will read in the default one: bad json')
        expect(logError).toHaveBeenCalledWith('MapApp: Could not load the calendar — map dates will read in the default one', expect.any(Error))
        expect(crumbs(w)).toEqual(['World'])
    })

    it('a picture that will not decode is said rather than left as an empty canvas', async () => {
        h.state.badImages.add('https://media.app/Maps/world.webp')
        const w = await open()
        expect(w.find('.map-flash.bad').text()).toContain('Could not draw that map: The map image at https://media.app/Maps/world.webp could not be loaded: EncodingError')
        expect(logError).toHaveBeenCalledWith('MapApp: Could not draw that map', expect.any(Error))
        await w.find('.map-flash.bad button[aria-label="Dismiss"]').trigger('click')
        expect(w.find('.map-flash.bad').exists()).toBe(false)
    })

    it('a map with no drawable copies yet asks for them once, and says why when they could not be made', async () => {
        const maps = world()
        maps[0]!.OverviewPath = null as never
        api.GetMaps.mockResolvedValue(maps)
        api.EnsureMapViews.mockResolvedValue({ ...maps[0], OverviewPath: null, ViewError: 'The picture file is missing.' })
        const w = await open()
        expect(api.EnsureMapViews).toHaveBeenCalledWith('world')
        expect(w.find('.stage-note.error').text()).toBe('The picture file is missing.')
    })

    it('a map with no image offers the picker, and a picture chosen there is saved onto the map', async () => {
        const w = await open('?timelineId=7&mapId=blank')
        expect(w.find('.stage-note').text()).toContain('“Blank” has no image yet.')
        await button(w, 'Choose image…').trigger('click')
        expect(modal(w, 'ImagePickerModal').exists()).toBe(true)

        await emit(w, 'ImagePickerModal', 'linked', [{ Id: 'pic-9' }])
        expect(modal(w, 'ImagePickerModal').exists()).toBe(false)
        expect(api.SaveMap).toHaveBeenCalledWith(expect.objectContaining({ Id: 'blank', PictureId: 'pic-9', OverviewPath: null }))
        // The new picture's copies are asked for, rather than the old ones believed.
        expect(api.EnsureMapViews).toHaveBeenCalledWith('blank')
    })

    it('opened from a character, loads their timeline and the web, and starts with the clock on', async () => {
        const w = await open('?timelineId=7&characterId=ada')
        expect(api.GetCharacterAppearances).toHaveBeenCalledWith('ada')
        expect(api.GetTimelineRelations).toHaveBeenCalledWith(7)
        expect(button(w, 'Time').classes()).toContain('active')
        expect(w.find('.time-strip').exists()).toBe(true)
    })

    it('a character whose timeline will not load is said', async () => {
        api.GetCharacterAppearances.mockRejectedValue(new Error('gone'))
        const w = await open('?timelineId=7&characterId=ada')
        expect(w.find('.map-flash.bad').text()).toContain('Could not load what is on their timeline — the time bar shows only where they were: gone')
    })

    it('a relations web that will not load is said', async () => {
        api.GetTimelineRelations.mockRejectedValue(new Error('locked'))
        const w = await open('?timelineId=7&characterId=ada')
        expect(w.find('.map-flash.bad').text()).toContain('Could not load who is related to whom: locked')
    })
})

// ── The host pointing the window somewhere ───────────────────────────────────

describe('MapApp — the host pointing an open window', () => {
    it('ShowMap onto a nested map rebuilds the whole trail, not a one-map stub', async () => {
        const w = await open()
        await push('ShowMap', { MapId: 'city' })
        expect(crumbs(w)).toEqual(['World', 'Kingdom', 'City'])
        expect(w.find('.exit-up').text()).toBe('Kingdom')
    })

    it('ShowMap with a place selects it on that map', async () => {
        const w = await open()
        await push('ShowMap', { MapId: 'city', LocationId: 'p-inn' })
        expect(w.find('.place-block .place-name').text()).toContain('Inn')
    })

    it('ShowMap with a character sets the focus; without one clears it', async () => {
        const w = await open()
        await push('ShowMap', { CharacterId: 'ada' })
        expect(api.GetCharacterAppearances).toHaveBeenCalledWith('ada')
        expect(button(w, 'Time').classes()).toContain('active')
        api.GetCharacterAppearances.mockClear()
        await push('ShowMap', { MapId: 'world' })
        expect(api.GetCharacterAppearances).not.toHaveBeenCalled()
        expect(crumbs(w)).toEqual(['World'])
    })

    it('other messages are none of its business', async () => {
        const w = await open()
        await push('SomethingElse', { MapId: 'city' })
        expect(crumbs(w)).toEqual(['World'])
    })
})

// ── Moving between maps ───────────────────────────────────────────────────────

describe('MapApp — between maps', () => {
    it('double-clicking a door goes in, and the trail grows a level', async () => {
        const w = await open()
        pinNode('p-king').fire('dblclick')
        await flushPromises()
        expect(crumbs(w)).toEqual(['World', 'Kingdom'])
        expect(pinNode('p-city')).toBeTruthy()
        // A place that is not a door goes nowhere.
        await push('ShowMap', { MapId: 'world' })
        pinNode('p-port').fire('dblclick')
        await flushPromises()
        expect(crumbs(w)).toEqual(['World'])
    })

    it('the way out and the crumbs both go back up', async () => {
        const w = await open('?timelineId=7&mapId=city')
        await w.find('.exit-up').trigger('click')
        await flushPromises()
        expect(crumbs(w)).toEqual(['World', 'Kingdom'])
        await w.findAll('.crumbs .crumb')[0]!.trigger('click')
        await flushPromises()
        expect(crumbs(w)).toEqual(['World'])
        expect(w.find('.exit-up').exists()).toBe(false)
    })

    it('a map that is deleted lands on the one above it, with the trail above that kept', async () => {
        const w = await open('?timelineId=7&mapId=city')
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'remove')
        expect(w.find('.confirm h3').text()).toBe('Delete this map?')
        expect(w.find('.confirm p').text()).toContain('“City” and its places go.')
        await emit(w, 'ConfirmModal', 'confirm')
        expect(api.DeleteMap).toHaveBeenCalledWith('city')
        expect(crumbs(w)).toEqual(['World', 'Kingdom'])
    })

    it('a delete that is cancelled deletes nothing', async () => {
        const w = await open('?timelineId=7&mapId=city')
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'remove')
        await emit(w, 'ConfirmModal', 'cancel')
        expect(api.DeleteMap).not.toHaveBeenCalled()
        expect(w.find('.confirm').exists()).toBe(false)
    })

    it('a new top-level map is made, and the window goes to it', async () => {
        const w = await open()
        api.GetMaps.mockResolvedValueOnce([...world(), map('fresh', 'New map', [])])
        await w.find('button[aria-label="New top-level map"]').trigger('click')
        await flushPromises()
        expect(api.SaveMap).toHaveBeenCalledWith({ TimelineId: 7, Name: 'New map' })
        expect(crumbs(w)).toEqual(['New map'])
    })

    it('the map editor saves what it came back with', async () => {
        const w = await open()
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'save', { Name: 'The Known World' })
        expect(api.SaveMap).toHaveBeenCalledWith(expect.objectContaining({ Id: 'world', Name: 'The Known World' }))
        expect(crumbs(w)).toEqual(['The Known World'])
    })

    it('importing a picture replaces the map when it worked, and leaves it alone when cancelled', async () => {
        const w = await open()
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'import-image')
        expect(api.SetMapPicture).toHaveBeenCalledWith('world')
        expect(imageNode().attrs.image.src).toBe('https://media.app/Maps/world.webp')

        api.SetMapPicture.mockResolvedValue({ status: 'ok', Map: map('world', 'World', world()[0]!.Locations, { OverviewPath: 'Maps/world2.webp' }) })
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'import-image')
        expect(imageNode().attrs.image.src).toBe('https://media.app/Maps/world2.webp')
    })
})

// ── The list of places ────────────────────────────────────────────────────────

describe('MapApp — the places list', () => {
    const rows = (w: VueWrapper) => w.findAll('.map-list .map-link').map(b => b.text().replace(/\s+\d+$/, ''))

    it('lists the places through the doors they open, and folds a branch away', async () => {
        const w = await open()
        expect(rows(w)).toEqual(['World', 'Kingdom gate', 'City gate', 'Inn', 'Port', 'Blank'])
        await w.find('.map-list .twisty').trigger('click')
        expect(rows(w)).toEqual(['World', 'Blank'])
    })

    it('a search keeps the hit and the places above it, and says when nothing matches', async () => {
        const w = await open()
        await w.find('.search-row input').setValue('inn')
        expect(rows(w)).toEqual(['World', 'Kingdom gate', 'City gate', 'Inn'])
        await w.find('.search-row input').setValue('nowhere')
        expect(w.find('.map-list .side-note').text()).toBe('No place by that name.')
        await w.find('.search-row button[aria-label="Clear"]').trigger('click')
        expect(rows(w)).toHaveLength(6)
    })

    it('clicking a place on another map goes there and selects it', async () => {
        const w = await open()
        await w.findAll('.map-list .map-link').find(b => b.text().startsWith('Inn'))!.trigger('click')
        await flushPromises()
        expect(crumbs(w)).toEqual(['World', 'Kingdom', 'City'])
        expect(w.find('.place-block .place-name').text()).toContain('Inn')
    })

    it('the enter button on a door goes into its map', async () => {
        const w = await open()
        await aria(w, 'Go into Kingdom').trigger('click')
        await flushPromises()
        expect(crumbs(w)).toEqual(['World', 'Kingdom'])
    })

    it('the pencil on a place opens its editor, on a map the map editor', async () => {
        const w = await open()
        await w.findAll('button[aria-label="Edit this place"]')[0]!.trigger('click')
        await flushPromises()
        expect(modal(w, 'EditPlaceModal').props('pin')).toMatchObject({ Id: 'p-king' })
        await emit(w, 'EditPlaceModal', 'close')
        await w.find('button[aria-label="Edit this map"]').trigger('click')
        await flushPromises()
        expect(modal(w, 'EditMapModal').props('map')).toMatchObject({ Id: 'world' })
    })

    it('a right-click on a row folds the list to that level, and again unfolds it', async () => {
        const w = await open()
        await w.findAll('.tree-row')[1]!.trigger('contextmenu')
        expect(menuButtons(w)).toEqual(['Fold to this level'])
        await menuButton(w, 'Fold to this level').trigger('click')
        expect(rows(w)).toEqual(['World', 'Kingdom gate', 'Port', 'Blank'])
        await w.findAll('.tree-row')[1]!.trigger('contextmenu')
        await menuButton(w, 'Unfold this level').trigger('click')
        expect(rows(w)).toHaveLength(6)
    })
})

// ── Places on the map ─────────────────────────────────────────────────────────

describe('MapApp — places', () => {
    it('clicking a pin selects it; clicking the bare map lets it go', async () => {
        const w = await open()
        pinNode('p-port').fire('click')
        await flushPromises()
        expect(w.find('.place-block .place-name').text()).toContain('Port')
        expect(w.find('.place-block').text()).not.toContain('Opens into')
        imageNode().fire('click')
        await flushPromises()
        expect(w.find('.place-block').exists()).toBe(false)
    })

    it('a door says where it opens into, and Enter goes there', async () => {
        const w = await open()
        pinNode('p-king').fire('click')
        await flushPromises()
        expect(w.find('.place-door').text()).toBe('Opens into Kingdom')
        await button(w, 'Enter').trigger('click')
        await flushPromises()
        expect(crumbs(w)).toEqual(['World', 'Kingdom'])
    })

    it('Add place drops one where the map is clicked and opens its editor', async () => {
        const w = await open()
        await button(w, 'Add place').trigger('click')
        expect(button(w, 'Click the map…').exists()).toBe(true)
        h.state.pointer = { x: 250, y: 100 }
        imageNode().fire('click')
        await flushPromises()
        expect(api.SaveLocation).toHaveBeenCalledWith({ MapId: 'world', Name: 'New place', X: 0.25, Y: 0.2 })
        expect(pinNode('p-new')).toBeTruthy()
        expect(modal(w, 'EditPlaceModal').props('pin')).toMatchObject({ Id: 'p-new' })
    })

    it('a place that cannot be added is said', async () => {
        api.SaveLocation.mockRejectedValue(new Error('disk full'))
        const w = await open()
        await button(w, 'Add place').trigger('click')
        imageNode().fire('click')
        await flushPromises()
        expect(w.find('.map-flash.bad').text()).toContain('Could not add a place: disk full')
    })

    it('the place editor saves what it came back with', async () => {
        const w = await open()
        pinNode('p-port').fire('click')
        await flushPromises()
        await button(w, 'Edit').trigger('click')
        await emit(w, 'EditPlaceModal', 'save', { Name: 'Harbour' })
        expect(api.SaveLocation).toHaveBeenCalledWith(expect.objectContaining({ Id: 'p-port', Name: 'Harbour' }))
        expect(modal(w, 'EditPlaceModal').exists()).toBe(false)
    })

    it('Give it a map makes one, hangs it off the place and goes in', async () => {
        const w = await open()
        pinNode('p-port').fire('click')
        await flushPromises()
        const maps = world()
        maps.push(map('fresh', 'Port', []))
        maps[0]!.Locations[1]!.ChildMapId = 'fresh' as never
        api.GetMaps.mockResolvedValue(maps)
        await button(w, 'Give it a map').trigger('click')
        await flushPromises()
        expect(api.SaveMap).toHaveBeenCalledWith({ TimelineId: 7, Name: 'Port' })
        expect(api.SaveLocation).toHaveBeenCalledWith(expect.objectContaining({ Id: 'p-port', ChildMapId: 'fresh' }))
        expect(crumbs(w)).toEqual(['World', 'Port'])
    })

    it('Delete place asks first, then deletes it and takes it off the map', async () => {
        const w = await open()
        pinNode('p-port').fire('click')
        await flushPromises()
        await button(w, 'Delete place').trigger('click')
        expect(w.find('.confirm h3').text()).toBe('Delete this place?')
        expect(w.find('.confirm p').text()).toContain('“Port” goes.')
        await emit(w, 'ConfirmModal', 'confirm')
        expect(api.DeleteLocation).toHaveBeenCalledWith('p-port')
        expect(pinNode('p-port')).toBeUndefined()
        expect(w.find('.place-block').exists()).toBe(false)
    })

    it('a pin only drags while its own Move is running, and the drag is saved clamped onto the map', async () => {
        const w = await open()
        expect(pinNode('p-port').attrs.draggable).toBe(false)
        pinNode('p-port').fire('click')
        await flushPromises()
        await button(w, 'Edit').trigger('click')
        await emit(w, 'EditPlaceModal', 'move-pin')
        expect(w.find('.pick-strip').text()).toContain('Drag Port where it belongs.')
        expect(pinNode('p-port').attrs.draggable).toBe(true)
        expect(pinNode('p-king').attrs.draggable).toBe(false)

        pinNode('p-port').position({ x: 1500, y: 100 })
        pinNode('p-port').fire('dragend')
        expect(api.SaveLocation).toHaveBeenCalledWith(expect.objectContaining({ Id: 'p-port', X: 1, Y: 0.2 }))

        await button(w, 'Finish').trigger('click')
        await flushPromises()
        expect(w.find('.pick-strip').exists()).toBe(false)
        // Back to the editor it came from.
        expect(modal(w, 'EditPlaceModal').exists()).toBe(true)
    })

    it('a label that cannot be saved is said', async () => {
        const w = await open()
        pinNode('p-port').fire('click')
        await flushPromises()
        await button(w, 'Edit').trigger('click')
        await emit(w, 'EditPlaceModal', 'design-label')
        expect(w.find('.pick-strip input[aria-label="What the label says"]').element).toHaveProperty('value', 'Port')
        api.SaveLocation.mockRejectedValue(new Error('locked'))
        await button(w, 'Finish').trigger('click')
        await flushPromises()
        expect(w.find('.map-flash.bad').text()).toContain('Could not save the label: locked')
    })
})

// ── The right-click menu ──────────────────────────────────────────────────────

describe('MapApp — the right-click menu', () => {
    it('on the bare map offers what can be done anywhere, and adds a place where it was opened', async () => {
        const w = await open()
        h.state.pointer = { x: 100, y: 400 }
        stage().fire('contextmenu')
        await flushPromises()
        expect(menuButtons(w)).toEqual([
            'Add a place here', 'Measure from here', 'Fit the whole map', 'Copy the picture', 'Save the picture…',
        ])
        await menuButton(w, 'Add a place here').trigger('click')
        await flushPromises()
        expect(api.SaveLocation).toHaveBeenCalledWith({ MapId: 'world', Name: 'New place', X: 0.1, Y: 0.8 })
        expect(w.find('.map-menu').exists()).toBe(false)
    })

    it('on a door offers its own entries, and Delete asks first', async () => {
        const w = await open()
        pinNode('p-king').fire('contextmenu')
        await flushPromises()
        expect(menuButtons(w).slice(0, 6)).toEqual([
            'Enter Kingdom', 'Edit this place', 'Move it on the map', 'Design its label', 'Set its footprint', 'Delete this place',
        ])
        await menuButton(w, 'Delete this place').trigger('click')
        expect(w.find('.confirm h3').text()).toBe('Delete this place?')
    })

    it('on a plain place has no Enter and no footprint', async () => {
        const w = await open()
        pinNode('p-port').fire('contextmenu')
        await flushPromises()
        expect(menuButtons(w)).not.toContain('Set its footprint')
        expect(menuButtons(w).some(t => t.startsWith('Enter'))).toBe(false)
    })

    it('inside a map offers the way back out', async () => {
        const w = await open('?timelineId=7&mapId=kingdom')
        stage().fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Back out to World').trigger('click')
        await flushPromises()
        expect(crumbs(w)).toEqual(['World'])
    })

    it('closes on the backdrop and on Escape', async () => {
        const w = await open()
        stage().fire('contextmenu')
        await flushPromises()
        await w.find('.map-menu-backdrop').trigger('click')
        expect(w.find('.map-menu').exists()).toBe(false)
        stage().fire('contextmenu')
        await flushPromises()
        await key('Escape')
        expect(w.find('.map-menu').exists()).toBe(false)
    })

    it('Copy says plainly when the window has no clipboard', async () => {
        vi.stubGlobal('ClipboardItem', undefined)
        const w = await open()
        stage().fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Copy the picture').trigger('click')
        await flushPromises()
        expect(w.find('.map-flash.bad').text()).toContain('Could not copy the picture: this window has no clipboard access — save the picture instead')
    })

    it('Save saves the view as a PNG named for the map, and says so', async () => {
        const ctx = new Proxy({}, { get: () => () => {} })
        const spies = [
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never),
            vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(new Blob(['png']))),
        ]
        const names: string[] = []
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download) })
        vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }))
        try {
            const w = await open()
            stage().fire('contextmenu')
            await flushPromises()
            await menuButton(w, 'Save the picture…').trigger('click')
            await flushPromises()
            expect(names).toEqual(['World.png'])
            expect(flash(w)).toBe('Picture saved.')
        } finally {
            spies.forEach(s => s.mockRestore())
            click.mockRestore()
        }
    })

    it('Save says so when the window will not give it a canvas', async () => {
        const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
        try {
            const w = await open()
            stage().fire('contextmenu')
            await flushPromises()
            await menuButton(w, 'Save the picture…').trigger('click')
            await flushPromises()
            expect(w.find('.map-flash.bad').text()).toContain('Could not save the picture: this window would not give the page a 2D canvas')
        } finally {
            spy.mockRestore()
        }
    })
})

// ── Measuring and the scale ───────────────────────────────────────────────────

describe('MapApp — measuring and calibrating', () => {
    const click = async (x: number, y: number) => {
        h.state.pointer = { x, y }
        imageNode().fire('click')
        await flushPromises()
    }

    it('two clicks read the distance in the map’s units; Again starts over, Done ends it', async () => {
        const w = await open()
        await aria(w, 'Measure between two places').trigger('click')
        expect(w.find('.pick-strip').text()).toContain('Click two places to measure between.')
        await click(0, 0)
        await click(200, 0)
        // A fifth of the width is ten miles.
        expect(w.find('.pick-strip .strip-value').text()).toBe('10 miles')
        await button(w, 'Again').trigger('click')
        expect(w.find('.pick-strip').text()).toContain('Click two places to measure between.')
        await button(w, 'Done').trigger('click')
        expect(w.find('.pick-strip').exists()).toBe(false)
    })

    it('calibrating sets the scale from two points and a distance, in miles when no unit is given', async () => {
        const w = await open()
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'calibrate')
        expect(w.find('.pick-strip').text()).toContain('Click the two places you know the distance between.')
        await click(0, 0)
        await click(500, 0)
        await w.find('.strip-num').setValue(40)
        await w.find('.strip-unit').setValue('  ')
        await button(w, 'Set scale').trigger('click')
        await flushPromises()
        expect(api.SaveMap).toHaveBeenCalledWith(expect.objectContaining({ ScaleFraction: 0.5, ScaleLength: 40, ScaleUnit: 'miles' }))
        expect(w.find('.pick-strip').exists()).toBe(false)
    })

    it('two clicks on the same spot are refused, and so is a distance of nothing', async () => {
        const w = await open()
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'calibrate')
        await click(100, 100)
        await click(100.5, 100)
        await button(w, 'Set scale').trigger('click')
        expect(w.find('.strip-error').text()).toBe('Those are practically the same spot — pick two points further apart.')
        await click(0, 0)
        await click(400, 0)
        await w.find('.strip-num').setValue(0)
        await button(w, 'Set scale').trigger('click')
        expect(w.find('.strip-error').text()).toBe('A distance has to be more than nothing.')
        expect(api.SaveMap).not.toHaveBeenCalled()
    })

    it('Escape ends a measurement', async () => {
        const w = await open()
        await aria(w, 'Measure between two places').trigger('click')
        await key('Escape')
        expect(w.find('.pick-strip').exists()).toBe(false)
    })
})

// ── Time ──────────────────────────────────────────────────────────────────────

describe('MapApp — time', () => {
    const dateText = (w: VueWrapper) => w.find('.date-btn span').text()

    it('Time is off with nothing placed in time', async () => {
        api.GetMapEvents.mockResolvedValue([])
        const w = await open()
        expect(button(w, 'Time').attributes('disabled')).toBeDefined()
    })

    it('turning it on opens the cast window, off closes it', async () => {
        const w = await open()
        await button(w, 'Time').trigger('click')
        await flushPromises()
        expect(api.OpenMapCastWindow).toHaveBeenCalledWith(7, false)
        expect(dateText(w)).toBe('1200')
        expect(w.find('.time-count').text()).toContain('1 event')
        await button(w, 'Time').trigger('click')
        await flushPromises()
        expect(api.CloseMapCastWindow).toHaveBeenCalled()
    })

    it('a cast window the browser held back is said', async () => {
        api.OpenMapCastWindow.mockResolvedValue({ status: 'blocked' })
        const w = await open()
        await button(w, 'Time').trigger('click')
        await flushPromises()
        expect(flash(w)).toBe('The browser held back the Who is where window — the people button opens it.')
    })

    it('a cast window that cannot open is said', async () => {
        api.OpenMapCastWindow.mockRejectedValue(new Error('no host'))
        const w = await open()
        await button(w, 'Time').trigger('click')
        await flushPromises()
        expect(w.find('.map-flash.bad').text()).toContain('Could not open the cast window: no host')
    })

    it('steps to the next and previous happening, by button and by arrow key', async () => {
        const w = await open()
        await button(w, 'Time').trigger('click')
        await aria(w, 'On to the next thing that happens (→)').trigger('click')
        await runFrames()
        expect(dateText(w)).toBe('1210')
        expect(aria(w, 'On to the next thing that happens (→)').attributes('disabled')).toBeDefined()
        await key('ArrowLeft')
        await runFrames()
        expect(dateText(w)).toBe('1200')
    })

    it('Space plays to the end and stops there', async () => {
        const w = await open()
        await button(w, 'Time').trigger('click')
        await key(' ')
        expect(aria(w, 'Pause (Space)').exists()).toBe(true)
        await runFrames()
        expect(dateText(w)).toBe('1210')
        expect(aria(w, 'Play: walk from one happening to the next (Space)').exists()).toBe(true)
    })

    it('a typed date past the end of the story goes to the end and says why', async () => {
        const w = await open()
        await button(w, 'Time').trigger('click')
        await w.find('.date-btn').trigger('click')
        await w.find('.date-edit input[aria-label="Year"]').setValue(1300)
        await button(w, 'Go').trigger('click')
        await runFrames()
        expect(flash(w)).toBe('The story runs 1200 – 1210, so that is as far as it goes.')
        expect(dateText(w)).toBe('1210')
    })

    it('Escape shuts the date box before anything else', async () => {
        const w = await open()
        await button(w, 'Time').trigger('click')
        await w.find('.date-btn').trigger('click')
        expect(w.find('.date-edit').exists()).toBe(true)
        await key('Escape')
        expect(w.find('.date-edit').exists()).toBe(false)
        expect(w.find('.time-strip').exists()).toBe(true)
    })

    it('a date range with nothing in it says so', async () => {
        const w = await open()
        await button(w, 'Time').trigger('click')
        await aria(w, 'On to the next thing that happens (→)').trigger('click')
        await runFrames()
        await aria(w, 'Open a date range: every path between the two dates, drawn at once').trigger('click')
        expect(w.findAll('.date-btn')).toHaveLength(2)
        await push('ShowMap', { MapId: 'kingdom' })
        expect(w.find('.time-count').text()).toContain('nothing here')
    })
})

// ── The cast window ───────────────────────────────────────────────────────────

describe('MapApp — talking to the cast window', () => {
    const state = () => api.MapCast.mock.calls.map(c => c[0]).filter((m: any) => m.kind === 'state').at(-1)

    it('a hello is answered with the whole state', async () => {
        await open()
        await push('MapCast', { kind: 'hello' })
        expect(state()).toMatchObject({ kind: 'state', timeOn: false, cast: [{ id: 'ada', name: 'Ada' }] })
    })

    it('nothing is sent before the window has said hello', async () => {
        const w = await open()
        await button(w, 'Time').trigger('click')
        await flushPromises()
        expect(api.MapCast).not.toHaveBeenCalled()
    })

    it('a window closed by hand while the clock runs is not opened again by the next toggle', async () => {
        const w = await open()
        await button(w, 'Time').trigger('click')
        await flushPromises()
        await push('MapCastClosed', null)
        await button(w, 'Time').trigger('click')
        await button(w, 'Time').trigger('click')
        await flushPromises()
        expect(api.OpenMapCastWindow).toHaveBeenCalledTimes(1)
    })

    it('an update that cannot be sent is said', async () => {
        api.MapCast.mockRejectedValue(new Error('window gone'))
        const w = await open()
        await push('MapCast', { kind: 'hello' })
        expect(w.find('.map-flash.bad').text()).toContain('Could not update the cast window: window gone')
    })

    it('a group colour that is not a colour is refused and said', async () => {
        const w = await open()
        await push('MapCast', { kind: 'colour', group: 'Mill', colour: 'red' })
        expect(w.find('.map-flash.bad').text()).toContain('Could not set the group colour: Not a colour: red')
        expect(api.SetMiscSetting).not.toHaveBeenCalled()
    })

    it('a group colour that will not save is said', async () => {
        api.SetMiscSetting.mockRejectedValue(new Error('locked'))
        const w = await open()
        await push('MapCast', { kind: 'colour', group: 'Mill', colour: '#112233' })
        expect(w.find('.map-flash.bad').text()).toContain('Could not save the group colour: locked')
    })

    it('settings changed there are saved here, and a failure is said', async () => {
        const w = await open()
        await push('MapCast', { kind: 'prefs', prefs: { trail: 140 } })
        expect(api.SetMiscSetting).toHaveBeenCalledWith('map_trail_length', '100', 7)
        api.SetMiscSetting.mockRejectedValue(new Error('locked'))
        await push('MapCast', { kind: 'prefs', prefs: { movement: 'trail' } })
        expect(w.find('.map-flash.bad').text()).toContain('Could not save how people move: locked')
    })

    it('a character sheet asked for there is opened, and a failure said', async () => {
        const w = await open()
        await push('MapCast', { kind: 'who', what: 'sheet', id: 'ada' })
        expect(api.OpenCharactersWindow).toHaveBeenCalledWith(7, 'ada')
        api.OpenCharactersWindow.mockRejectedValue(new Error('busy'))
        await push('MapCast', { kind: 'who', what: 'sheet', id: 'ada' })
        expect(w.find('.map-flash.bad').text()).toContain('Could not open the character: busy')
    })
})

// ── The view's own switches ───────────────────────────────────────────────────

describe('MapApp — switches that are remembered', () => {
    it('the map card and the controls hide, and stay hidden next time', async () => {
        const w = await open()
        expect(w.find('.info-panel').exists()).toBe(true)
        expect(w.find('.nav-pad').exists()).toBe(true)
        await aria(w, 'Hide the map panel').trigger('click')
        await aria(w, 'Hide the map controls — the pan and zoom pad, and the hint under it').trigger('click')
        expect(localStorage.getItem('mapInfoPanel')).toBe('0')
        expect(localStorage.getItem('mapChrome')).toBe('0')
        mounted.pop()!.unmount()

        const again = await open()
        expect(again.find('.info-panel').exists()).toBe(false)
        expect(again.find('.nav-pad').exists()).toBe(false)
        // The way back is never hidden with them.
        expect(aria(again, 'Show the map controls').exists()).toBe(true)
    })

    it('the flight button cycles and saves; the dissolve saves and is off for a cut', async () => {
        const w = await open()
        const flightBtn = () => w.find('.nav-pad .nav-mid:last-child button')
        expect(flightBtn().attributes('aria-label')).toContain('Flying out of this map and into the last one')
        await flightBtn().trigger('click')
        expect(api.SetMiscSetting).toHaveBeenCalledWith('map_flight', 'cut', 7)
        expect(aria(w, 'Stop dissolving between one map and the next').attributes('disabled')).toBeDefined()
        await flightBtn().trigger('click')
        expect(api.SetMiscSetting).toHaveBeenCalledWith('map_flight', 'full', 7)
        await aria(w, 'Stop dissolving between one map and the next').trigger('click')
        expect(api.SetMiscSetting).toHaveBeenCalledWith('map_descent_fade', '0', 7)
    })

    it('a saved flight setting is what the window opens with', async () => {
        h.state.settings.map_flight = 'full'
        const w = await open()
        expect(w.find('.nav-pad .nav-mid:last-child button').attributes('aria-label')).toContain('Flying every map between here and there')
    })

    it('the grid button rules the map and names a selected place’s square', async () => {
        const w = await open()
        await aria(w, 'Show the lettered grid').trigger('click')
        pinNode('p-port').fire('click')
        await flushPromises()
        expect(w.find('.place-square').text()).toMatch(/^[A-Z]+\d+$/)
    })
})

// ── The compass ───────────────────────────────────────────────────────────────

describe('MapApp — the compass', () => {
    it('placed from the map editor, a double-click puts north back to up and saves it', async () => {
        const maps = world()
        maps[0]!.NorthOffset = 30
        api.GetMaps.mockResolvedValue(maps)
        const w = await open()
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'place-compass')
        expect(w.find('.compass').classes()).toContain('live')
        await w.find('.compass').trigger('dblclick')
        await flushPromises()
        expect(api.SaveMap).toHaveBeenCalledWith(expect.objectContaining({ Id: 'world', NorthOffset: 0 }))
        await button(w, 'Finish').trigger('click')
        await flushPromises()
        expect(modal(w, 'EditMapModal').exists()).toBe(true)
    })

    it('a compass move that will not save is said', async () => {
        api.SaveMap.mockRejectedValue(new Error('locked'))
        const w = await open()
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'place-compass')
        await w.find('.rose-grip.size').trigger('pointerdown')
        window.dispatchEvent(new Event('pointerup'))
        await flushPromises()
        expect(w.find('.map-flash.bad').text()).toContain('Could not save the compass: locked')
    })
})
