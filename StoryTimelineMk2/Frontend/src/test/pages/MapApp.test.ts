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

// ── The view: zoom, pan, turn ─────────────────────────────────────────────────

describe('MapApp — moving the view', () => {
    const FIT = 0.768            // 800 × 600 over a 1000 × 500 picture, with the 4% margin
    const scale = () => stage().attrs.scaleX

    it('opens fitted; the wheel zooms about the pointer, out and in', async () => {
        await open()
        expect(scale()).toBeCloseTo(FIT)
        stage().fire('wheel', { deltaY: -1 })
        expect(scale()).toBeCloseTo(FIT * 1.1)
        stage().fire('wheel', { deltaY: 1 })
        expect(scale()).toBeCloseTo(FIT * 1.1 * 0.9)
    })

    it('the zoom buttons zoom about the middle, and never past 12× or under 0.02×', async () => {
        const w = await open()
        await aria(w, 'Zoom in').trigger('click')
        expect(scale()).toBeCloseTo(FIT * 1.25)
        await aria(w, 'Zoom out').trigger('click')
        expect(scale()).toBeCloseTo(FIT)
        for (let i = 0; i < 30; i++) await aria(w, 'Zoom in').trigger('click')
        expect(scale()).toBe(12)
        for (let i = 0; i < 60; i++) await aria(w, 'Zoom out').trigger('click')
        expect(scale()).toBe(0.02)
        await aria(w, 'Fit the whole map in view').trigger('click')
        expect(scale()).toBeCloseTo(FIT)
    })

    it('the arrows pan a fifth of the view each way', async () => {
        const w = await open()
        const at = () => ({ x: stage().attrs.x, y: stage().attrs.y })
        const from = at()
        await aria(w, 'Pan up').trigger('click')
        expect(at()).toEqual({ x: from.x, y: from.y + 120 })
        await aria(w, 'Pan down').trigger('click')
        expect(at()).toEqual(from)
        await aria(w, 'Pan left').trigger('click')
        expect(at()).toEqual({ x: from.x + 160, y: from.y })
        await aria(w, 'Pan right').trigger('click')
        expect(at()).toEqual(from)
    })

    it('the turn buttons step fifteen degrees round, the dial reads it, and Square flies back to north', async () => {
        const w = await open()
        const squareUp = () => aria(w, 'Square the map up again')
        expect(squareUp().attributes('disabled')).toBeDefined()
        await aria(w, 'Turn the map right').trigger('click')
        expect(stage().attrs.rotation).toBe(15)
        expect(w.find('.dial-read').text()).toBe('15°')
        await aria(w, 'Turn the map left').trigger('click')
        await aria(w, 'Turn the map left').trigger('click')
        expect(stage().attrs.rotation).toBe(345)
        expect(w.find('.dial-read').text()).toBe('345°')
        expect(squareUp().attributes('disabled')).toBeUndefined()
        await squareUp().trigger('click')
        await flushPromises()
        expect(stage().attrs.rotation).toBe(0)
        expect(w.find('.dial-read').text()).toBe('0°')
    })

    it('dragging the dial holds the map wherever it points, snaps near north, and lets go on release', async () => {
        const w = await open()
        const dial = w.find('.dial').element as HTMLElement
        dial.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON() {} })
        const move = async (clientX: number, clientY: number) => {
            window.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY }))
            await flushPromises()
        }
        await w.find('.dial').trigger('pointerdown', { clientX: 100, clientY: 50 })
        expect(stage().attrs.rotation).toBe(90)
        await move(50, 100)
        expect(stage().attrs.rotation).toBe(180)
        // Three degrees off north is north.
        await move(52.6, 0)
        expect(stage().attrs.rotation).toBe(0)
        await move(0, 50)
        expect(stage().attrs.rotation).toBe(270)
        window.dispatchEvent(new MouseEvent('pointerup'))
        await move(100, 50)
        expect(stage().attrs.rotation).toBe(270)
        // A double-click on the dial squares it up.
        await w.find('.dial').trigger('dblclick')
        await flushPromises()
        expect(stage().attrs.rotation).toBe(0)
    })

    it('a shift-drag draws a band, and letting go flies to fill the screen with it', async () => {
        await open()
        h.state.pointer = { x: 500, y: 250 }
        stage().fire('mousedown', { shiftKey: true })
        const band = stage().find('Rect').find((r: any) => r.attrs.dash?.[0] === 6)
        expect(band).toBeTruthy()
        // The band takes the drag away from the stage.
        const stop = vi.spyOn(stage(), 'stopDrag')
        stage().fire('dragstart')
        expect(stop).toHaveBeenCalled()

        h.state.pointer = { x: 600, y: 300 }
        stage().fire('mousemove')
        expect(band.attrs.width).toBe(100)
        expect(band.attrs.height).toBe(50)
        window.dispatchEvent(new MouseEvent('mouseup'))
        await flushPromises()
        expect(band.attrs.destroyed).toBe(true)
        // A 100 × 50 box fills an 800 × 600 view at 8×.
        expect(scale()).toBeCloseTo(8)
    })

    it('a twitch of a shift-drag goes nowhere, and a plain or right-button drag draws no band', async () => {
        await open()
        stage().fire('mousedown', { shiftKey: true })
        h.state.pointer = { x: 503, y: 252 }
        stage().fire('mousemove')
        window.dispatchEvent(new MouseEvent('mouseup'))
        await flushPromises()
        expect(scale()).toBeCloseTo(FIT)

        stage().fire('mousedown')
        stage().fire('mousedown', { shiftKey: true, button: 2 })
        expect(stage().find('Rect').some((r: any) => r.attrs.dash?.[0] === 6)).toBe(false)
    })

    it('no band while measuring, where shift means a straight line', async () => {
        const w = await open()
        await aria(w, 'Measure between two places').trigger('click')
        stage().fire('mousedown', { shiftKey: true })
        expect(stage().find('Rect').some((r: any) => r.attrs.dash?.[0] === 6)).toBe(false)
    })

    it('the stage follows its box when the window is resized', async () => {
        let resized!: () => void
        const w = await (async () => {
            vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { resized = fn } observe() {} disconnect() {} })
            return open()
        })()
        const host = w.find('.map-stage').element
        // A box with no width yet (hidden) changes nothing.
        resized()
        expect(stage().attrs.width).toBe(800)
        Object.defineProperty(host, 'clientWidth', { value: 1200, configurable: true })
        Object.defineProperty(host, 'clientHeight', { value: 700, configurable: true })
        resized()
        expect(stage().attrs.width).toBe(1200)
        expect(stage().attrs.height).toBe(700)
    })

    it('zoomed in past the overview’s own pixels, the sharper copy is swapped in', async () => {
        const maps = world()
        maps[0]!.DetailPath = 'Maps/world-big.webp'
        api.GetMaps.mockResolvedValue(maps)
        const w = await open()
        expect(imageNode().attrs.image.src).toBe('https://media.app/Maps/world.webp')
        await aria(w, 'Zoom in').trigger('click')
        await flushPromises()
        // 0.96× of 1000 px is not yet stretching a 1000 px picture.
        expect(imageNode().attrs.image.src).toBe('https://media.app/Maps/world.webp')
        await aria(w, 'Zoom in').trigger('click')
        await flushPromises()
        expect(imageNode().attrs.image.src).toBe('https://media.app/Maps/world-big.webp')
    })
})

// ── The grid ──────────────────────────────────────────────────────────────────

describe('MapApp — the lettered grid', () => {
    const gridShape = () => stage().getChildren()[0].getChildren()[1].getChildren()[0]
    const paint = () => {
        const calls: [string, unknown[]][] = []
        const ctx = new Proxy({} as Record<string, unknown>, {
            get: (t, p: string) => (p in t ? t[p] : (...a: unknown[]) => { calls.push([p, a]) }),
            set: (t, p: string, v) => { t[p] = v; return true },
        })
        gridShape().attrs.sceneFunc(ctx)
        return { calls, ctx, texts: calls.filter(c => c[0] === 'fillText').map(c => c[1][0]) }
    }

    it('rules twelve columns by default, names every square in view, and says so on its button', async () => {
        const w = await open()
        expect(gridShape()).toBeUndefined()
        await aria(w, 'Show the lettered grid').trigger('click')
        expect(aria(w, 'Hide the grid — 12 squares across (Edit map to change)').exists()).toBe(true)
        const { calls, texts, ctx } = paint()
        // 13 lines down and 7 across a 1000 × 500 picture of 83⅓ px squares.
        expect(calls.filter(c => c[0] === 'moveTo')).toHaveLength(13 + 7)
        expect(texts).toContain('A1')
        expect(texts).toContain('L6')
        expect(texts).toHaveLength(12 * 6)
        expect(ctx.textAlign).toBe('left')
        expect(ctx.textBaseline).toBe('top')
        expect(calls.some(c => c[0] === 'rotate')).toBe(false)

        await aria(w, 'Hide the grid — 12 squares across (Edit map to change)').trigger('click')
        expect(gridShape()).toBeUndefined()
    })

    it('the map’s own column count is used', async () => {
        const maps = world()
        maps[0]!.GridCols = 4
        api.GetMaps.mockResolvedValue(maps)
        const w = await open()
        await aria(w, 'Show the lettered grid').trigger('click')
        expect(aria(w, 'Hide the grid — 4 squares across (Edit map to change)').exists()).toBe(true)
        expect(paint().texts).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2'])
    })

    it('squares too small on screen go unnamed, and a turned map turns its names back upright', async () => {
        const w = await open()
        await aria(w, 'Show the lettered grid').trigger('click')
        for (let i = 0; i < 3; i++) await aria(w, 'Zoom out').trigger('click')
        expect(paint().texts).toEqual([])
        await aria(w, 'Fit the whole map in view').trigger('click')
        for (let i = 0; i < 12; i++) await aria(w, 'Turn the map right').trigger('click')
        const turned = paint()
        expect(turned.calls.find(c => c[0] === 'rotate')![1][0]).toBeCloseTo(-Math.PI)
        // Upside down, the corner a square's name hangs from is its bottom right as the screen sees it.
        expect(turned.ctx.textAlign).toBe('right')
        expect(turned.ctx.textBaseline).toBe('bottom')
    })

    it('is not ruled onto a map with no picture, however it was left on', async () => {
        // Found in the 5c split: the canvas is cleared for a map with no picture, but changing that map's
        // columns re-ran the grid's watcher, which ruled squares the last map's size behind the
        // "no image yet" note.
        const w = await open()
        await aria(w, 'Show the lettered grid').trigger('click')
        expect(gridShape()).toBeDefined()
        await push('ShowMap', { MapId: 'blank' })
        expect(w.text()).toContain('has no image yet')
        expect(gridShape()).toBeUndefined()
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'save', { GridCols: 20 })
        expect(gridShape()).toBeUndefined()
    })
})

// ── The dock ──────────────────────────────────────────────────────────────────

describe('MapApp — the clock’s width', () => {
    it('the grip widens the dock both ways from the middle, within its limits, and remembers it', async () => {
        const w = await open()
        await button(w, 'Time').trigger('click')
        await flushPromises()
        const grip = w.find('.dock-grip').element as HTMLElement
        const dock = w.find('.map-dock').element as HTMLElement
        Object.defineProperty(dock, 'offsetParent', { value: { clientWidth: 1340 }, configurable: true })
        dock.getBoundingClientRect = () => ({ width: 500 } as DOMRect)
        grip.setPointerCapture = vi.fn()
        const move = async (clientX: number) => {
            grip.dispatchEvent(new MouseEvent('pointermove', { clientX }))
            await flushPromises()
        }
        await w.find('.dock-grip').trigger('pointerdown', { clientX: 100 })
        expect(grip.setPointerCapture).toHaveBeenCalled()
        await move(150)
        expect(dock.style.getPropertyValue('--dock-w')).toBe('600px')
        // No wider than the room the corners leave, no narrower than the buttons need.
        await move(2000)
        expect(dock.style.getPropertyValue('--dock-w')).toBe('1000px')
        await move(0)
        expect(dock.style.getPropertyValue('--dock-w')).toBe('400px')
        grip.dispatchEvent(new Event('lostpointercapture'))
        expect(localStorage.getItem('mapDockWidth')).toBe('400')
        await move(150)
        expect(dock.style.getPropertyValue('--dock-w')).toBe('400px')

        mounted.pop()!.unmount()
        const again = await open()
        expect((again.find('.map-dock').element as HTMLElement).style.getPropertyValue('--dock-w')).toBe('400px')
    })
})

// ── Footprints, pins being moved ─────────────────────────────────────────────

describe('MapApp — setting a door’s footprint', () => {
    it('drawn only while it is being set, with a corner that resizes it and is saved', async () => {
        const w = await open()
        expect(stage().find('.plot-handle')).toHaveLength(0)
        pinNode('p-king').fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Set its footprint').trigger('click')
        await flushPromises()
        expect(w.find('.pick-strip').text()).toContain('Drag the dashed corner to set how much ground Kingdom covers.')
        const handle = stage().find('.plot-handle')[0]
        expect(handle).toBeTruthy()

        handle.fire('mouseenter')
        expect(stage().container().style.cursor).toBe('nwse-resize')
        handle.fire('mouseleave')
        expect(stage().container().style.cursor).toBe('')

        // The pin is at 500 across; a corner 100 to its right is a patch 200 wide.
        handle.position({ x: 600, y: 300 })
        handle.fire('dragmove')
        handle.fire('dragend')
        expect(api.SaveLocation).toHaveBeenLastCalledWith(expect.objectContaining({ Id: 'p-king', FootprintW: 0.2 }))
        // Never wider than the map, never a speck.
        handle.position({ x: 5000, y: 300 })
        handle.fire('dragmove')
        handle.fire('dragend')
        expect(api.SaveLocation).toHaveBeenLastCalledWith(expect.objectContaining({ FootprintW: 1 }))
        handle.position({ x: 500, y: 300 })
        handle.fire('dragmove')
        handle.fire('dragend')
        expect(api.SaveLocation).toHaveBeenLastCalledWith(expect.objectContaining({ FootprintW: 0.004 }))

        await button(w, 'Finish').trigger('click')
        await flushPromises()
        expect(stage().find('.plot-handle')).toHaveLength(0)
    })

    it('a pin says it can be clicked, and one being moved carries on with the pointer', async () => {
        const w = await open()
        pinNode('p-port').fire('mouseenter')
        expect(stage().container().style.cursor).toBe('pointer')
        pinNode('p-port').fire('mouseleave')
        expect(stage().container().style.cursor).toBe('')

        pinNode('p-port').fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Move it on the map').trigger('click')
        await flushPromises()
        pinNode('p-port').position({ x: 300, y: 400 })
        pinNode('p-port').fire('dragmove')
        pinNode('p-port').fire('dragend')
        expect(api.SaveLocation).toHaveBeenCalledWith(expect.objectContaining({ Id: 'p-port', X: 0.3, Y: 0.8 }))
    })
})

// ── Odds and ends of the menu, the side and the strip ────────────────────────

describe('MapApp — measuring from the menu, copying, the side list', () => {
    it('Measure from here, then to here, reads the distance between the two right-clicks', async () => {
        const w = await open()
        h.state.pointer = { x: 0, y: 0 }
        stage().fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Measure from here').trigger('click')
        expect(w.find('.pick-strip').text()).toContain('Click two places to measure between.')
        h.state.pointer = { x: 200, y: 0 }
        stage().fire('contextmenu')
        await flushPromises()
        expect(menuButtons(w)).toContain('Stop measuring')
        await menuButton(w, 'Measure to here').trigger('click')
        expect(w.find('.pick-strip .strip-value').text()).toBe('10 miles')
        stage().fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Stop measuring').trigger('click')
        expect(w.find('.pick-strip').exists()).toBe(false)
        expect(w.find('.map-menu').exists()).toBe(false)
    })

    it('half a measurement follows the pointer, straight along an axis with shift', async () => {
        const w = await open()
        await aria(w, 'Measure between two places').trigger('click')
        h.state.pointer = { x: 100, y: 100 }
        imageNode().fire('click')
        await flushPromises()
        h.state.pointer = { x: 300, y: 140 }
        stage().fire('mousemove', { shiftKey: true })
        // The second click lands where the pointer was locked to: straight across, 200 px — ten miles.
        imageNode().fire('click', { shiftKey: true })
        await flushPromises()
        expect(w.find('.pick-strip .strip-value').text()).toBe('10 miles')
    })

    it('Copy puts the picture on the clipboard and says so; a refusal is said', async () => {
        const ctx = new Proxy({}, { get: () => () => {} })
        const spies = [
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never),
            vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(new Blob(['png']))),
        ]
        const write = vi.fn().mockResolvedValue(undefined)
        vi.stubGlobal('ClipboardItem', class { constructor(public parts: unknown) {} })
        Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true })
        try {
            const w = await open()
            stage().fire('contextmenu')
            await flushPromises()
            await menuButton(w, 'Copy the picture').trigger('click')
            await flushPromises()
            expect(write).toHaveBeenCalledWith([expect.objectContaining({ parts: { 'image/png': expect.any(Blob) } })])
            expect(flash(w)).toBe('Picture copied.')

            write.mockRejectedValue(new Error('denied'))
            stage().fire('contextmenu')
            await flushPromises()
            await menuButton(w, 'Copy the picture').trigger('click')
            await flushPromises()
            expect(w.find('.map-flash.bad').text()).toContain('Could not copy the picture: denied')
        } finally {
            spies.forEach(s => s.mockRestore())
        }
    })

    it('a picture that will not encode is said', async () => {
        const ctx = new Proxy({}, { get: () => () => {} })
        const spies = [
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never),
            vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(null)),
        ]
        try {
            const w = await open()
            stage().fire('contextmenu')
            await flushPromises()
            await menuButton(w, 'Save the picture…').trigger('click')
            await flushPromises()
            expect(w.find('.map-flash.bad').text()).toContain('Could not save the picture: the picture would not encode as a PNG')
        } finally {
            spies.forEach(s => s.mockRestore())
        }
    })

    it('a door whose map will not draw is said, and the window stays where it was', async () => {
        h.state.badImages.add('https://media.app/Maps/kingdom.webp')
        const w = await open()
        pinNode('p-king').fire('dblclick')
        await flushPromises()
        expect(w.find('.map-flash.bad').text()).toContain('Could not go into that map: The map image at https://media.app/Maps/kingdom.webp could not be loaded: EncodingError')
        expect(logError).toHaveBeenCalledWith('MapApp: Could not go into that map', expect.any(Error))
        expect(crumbs(w)).toEqual(['World'])
    })

    it('the picker opened from the map editor closes on its own close', async () => {
        const w = await open()
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'pick-image')
        expect(modal(w, 'ImagePickerModal').exists()).toBe(true)
        await emit(w, 'ImagePickerModal', 'close')
        expect(modal(w, 'ImagePickerModal').exists()).toBe(false)
    })

    it('the side list drags wider and remembers it', async () => {
        const w = await open()
        const grip = w.find('.side-grip').element as HTMLElement
        grip.setPointerCapture = vi.fn()
        await w.find('.side-grip').trigger('pointerdown')
        grip.dispatchEvent(new MouseEvent('pointermove', { clientX: 333 }))
        grip.dispatchEvent(new Event('pointerup'))
        await flushPromises()
        expect(localStorage.getItem('mapSideWidth')).toBe('333')
    })
})

// ── Saved settings that will not save ────────────────────────────────────────

describe('MapApp — settings that will not save', () => {
    it.each([
        [{ trail: 10 }, 'the trail length'],
        [{ flight: 'cut' }, 'how far the view flies'],
        [{ fade: false }, 'the dissolve setting'],
        [{ roads: 3 }, 'how many roads are shown'],
        [{ places: 'names' }, 'what the places show'],
    ])('%o says it could not save %s', async (prefs, what) => {
        api.SetMiscSetting.mockRejectedValue(new Error('locked'))
        const w = await open()
        await push('MapCast', { kind: 'prefs', prefs })
        expect(w.find('.map-flash.bad').text()).toContain(`Could not save ${what}: locked`)
        expect(logError).toHaveBeenCalledWith(`MapApp: Could not save ${what}`, expect.any(Error))
    })

    it('a trail length is a whole share between nothing and all of it', async () => {
        await open()
        await push('MapCast', { kind: 'prefs', prefs: { trail: -5 } })
        expect(api.SetMiscSetting).toHaveBeenLastCalledWith('map_trail_length', '0', 7)
        await push('MapCast', { kind: 'prefs', prefs: { trail: 'lots' } })
        expect(api.SetMiscSetting).toHaveBeenLastCalledWith('map_trail_length', '0', 7)
        await push('MapCast', { kind: 'prefs', prefs: { trail: 33.6 } })
        expect(api.SetMiscSetting).toHaveBeenLastCalledWith('map_trail_length', '34', 7)
    })
})

// ── The people on the map ─────────────────────────────────────────────────────

/**
 * Four people across three maps: all but Dan land at the port in 1200; Ada, Bob and Dan sit in council
 * at the kingdom gate for half a year from 1210; Ada, Bob and Cyd sup at the inn, down in the city, in
 * 1220. On the world map the inn is stood for by the kingdom gate, its door.
 */
const journey = () => [
    ev('j1', 'Landing', 1200, 'p-port', 'world', ['ada', 'bob', 'cyd']),
    { ...ev('j2', 'Council', 1210, 'p-king', 'world', ['ada', 'bob', 'dan']), AbsoluteEnd: 1210.5 },
    ev('j3', 'Supper', 1220, 'p-inn', 'city', ['ada', 'bob', 'cyd']),
]
/** The whole story long, at the port: an age, not an event. */
const age = (ItemId: string, Title: string, Color: string | null = null) =>
    ({ ...ev(ItemId, Title, 1200, 'p-port', 'world', []), TypeId: 2, EndYear: 1220, AbsoluteEnd: 1220, Color })

const layerKids = () => stage().getChildren()[0].getChildren()
const moversG = () => layerKids()[6]
const summaryG = () => layerKids()[3]
const heads = () => moversG().getChildren().filter((c: any) => c.attrs.name === 'cast-mark')
const headName = (g: any) => g.children[2]?.attrs.text
const head = (name: string) => heads().find((g: any) => headName(g) === name)
const dateText = (w: VueWrapper) => w.find('.date-btn span').text()
const dates = (w: VueWrapper) => w.findAll('.date-btn').map(b => b.find('span').text())
const castState = () => api.MapCast.mock.calls.map(c => c[0]).filter((m: any) => m.kind === 'state').at(-1)
const castCharts = () => api.MapCast.mock.calls.map(c => c[0]).filter((m: any) => m.kind === 'chart')
/** Past the cast window's 150 ms of batching. */
const later = () => new Promise(r => setTimeout(r, 200))

async function openJourney(evs: unknown[] = journey(), search = '?timelineId=7') {
    api.GetMapEvents.mockImplementation(() => Promise.resolve(evs))
    const w = await open(search)
    if (!w.find('.time-strip').exists()) await button(w, 'Time').trigger('click')
    await flushPromises()
    return w
}
async function clockTo(at: number) {
    await push('MapCast', { kind: 'clock', at })
    await runFrames()
}
async function whoMenu(w: VueWrapper, name: string) {
    head(name).fire('contextmenu')
    await flushPromises()
    return w.find('.map-menu')
}

describe('MapApp — the people on the map', () => {
    it('everyone in the story has a named mark, where the clock says they are', async () => {
        await openJourney()
        expect(heads().map(headName)).toEqual(['Ada', 'Bob', 'Cyd', 'Dan'])
        expect(head('Ada').attrs.visible).toBe(true)
        expect(head('Ada').position()).toEqual({ x: 200, y: 150 })
        // Not in the story yet.
        expect(head('Dan').attrs.visible).toBe(false)
        await clockTo(1205)
        // Halfway along the road from the port to the gate.
        expect(head('Ada').position()).toEqual({ x: 350, y: 200 })
        expect(head('Dan').attrs.visible).toBe(false)
    })

    it('three standing in one place are fanned apart and ringed with their count', async () => {
        await openJourney()
        await clockTo(1210.25)
        const marks = moversG().getChildren()[1].getChildren().filter((g: any) => g.attrs.visible)
        expect(marks).toHaveLength(1)
        expect(marks[0].children[1].attrs.text).toBe('3')
        expect(marks[0].position()).toEqual({ x: 500, y: 250 })
        const offsets = ['Ada', 'Bob', 'Dan'].map(n => head(n).attrs.offset)
        expect(new Set(offsets.map(o => `${Math.round(o.x)},${Math.round(o.y)}`)).size).toBe(3)
        expect(offsets.every(o => Math.hypot(o.x, o.y) > 1)).toBe(true)
        // Moving on, the crowd breaks up and the ring goes.
        await clockTo(1215)
        expect(moversG().getChildren()[1].getChildren().filter((g: any) => g.attrs.visible)).toHaveLength(0)
    })

    it('a right-click on someone opens their own menu, and the sheet opens from it', async () => {
        const w = await openJourney()
        const e = head('Ada').fire('contextmenu')
        expect(e.cancelBubble).toBe(true)
        await flushPromises()
        expect(w.find('.map-menu .menu-title').text()).toBe('Ada')
        expect(menuButtons(w)).toEqual([
            'Open their character sheet', 'Show only Ada', 'Hide from the map', 'Show only their whole journey',
            'Their previous appearance', 'Their next appearance',
        ])
        expect(menuButton(w, 'Their previous appearance').attributes('disabled')).toBeDefined()
        expect(menuButton(w, 'Their next appearance').attributes('disabled')).toBeUndefined()
        await menuButton(w, 'Open their character sheet').trigger('click')
        await flushPromises()
        expect(api.OpenCharactersWindow).toHaveBeenCalledWith(7, 'ada')
        expect(w.find('.map-menu').exists()).toBe(false)
    })

    it('their next and previous appearance step the clock to them', async () => {
        const w = await openJourney()
        await whoMenu(w, 'Cyd')
        await menuButton(w, 'Their next appearance').trigger('click')
        await runFrames()
        // Cyd is not at the council: their next is the supper.
        expect(dateText(w)).toBe('1220')
        await whoMenu(w, 'Cyd')
        expect(menuButton(w, 'Their next appearance').attributes('disabled')).toBeDefined()
        await menuButton(w, 'Their previous appearance').trigger('click')
        await runFrames()
        expect(dateText(w)).toBe('1200')
    })

    it('Show only thins the map to them; the chip and the menu put everyone back', async () => {
        const w = await openJourney()
        await whoMenu(w, 'Ada')
        await menuButton(w, 'Show only Ada').trigger('click')
        await flushPromises()
        expect(heads().map(headName)).toEqual(['Ada'])
        expect(w.find('.shown-chip').text()).toContain('Showing 1 of 4')

        await whoMenu(w, 'Ada')
        await menuButton(w, 'Show everyone again').trigger('click')
        await flushPromises()
        expect(heads()).toHaveLength(4)
        expect(w.find('.shown-chip').exists()).toBe(false)

        await whoMenu(w, 'Bob')
        await menuButton(w, 'Hide from the map').trigger('click')
        await flushPromises()
        expect(heads().map(headName)).toEqual(['Ada', 'Cyd', 'Dan'])
        expect(w.find('.shown-chip').text()).toContain('Showing 3 of 4')
        await w.find('.shown-chip').trigger('click')
        expect(heads()).toHaveLength(4)
    })

    it('their whole journey is a date range over them alone', async () => {
        const w = await openJourney()
        await whoMenu(w, 'Cyd')
        await menuButton(w, 'Show only their whole journey').trigger('click')
        await flushPromises()
        expect(dates(w)).toEqual(['1200', '1220'])
        expect(heads().map(headName)).toEqual(['Cyd'])
        expect(aria(w, 'Back to one date at a time').exists()).toBe(true)
    })

    it('a whole journey starting late starts the range late', async () => {
        const w = await openJourney([...journey(), ev('j4', 'Wake', 1215, 'p-port', 'world', ['dan'])])
        await whoMenu(w, 'Dan')
        await menuButton(w, 'Show only their whole journey').trigger('click')
        await flushPromises()
        expect(dates(w)).toEqual(['1210', '1215'])
    })

    it('a click picks someone out and dims the rest; a second click, or the map, lets them go', async () => {
        await openJourney()
        const route = () => moversG().getChildren()[0].getChildren().filter((l: any) => l.className === 'Line' && l.attrs.visible)
        expect(route()).toHaveLength(0)
        const e = head('Ada').fire('click')
        expect(e.cancelBubble).toBe(true)
        await flushPromises()
        expect(head('Ada').attrs.opacity).toBe(1)
        expect(head('Bob').attrs.opacity).toBe(0.25)
        // Walked and still to walk, in their colour.
        expect(route()).toHaveLength(2)
        expect(route()[0].attrs.stroke).toBe('#336699')
        // Ahead of them: the council and the supper (stood for by the gate).
        expect(route()[1].attrs.points).toEqual([200, 150, 500, 250, 500, 250])

        head('Ada').fire('click', { button: 2 })
        await flushPromises()
        expect(head('Bob').attrs.opacity).toBe(0.25)
        head('Ada').fire('click')
        await flushPromises()
        expect(head('Bob').attrs.opacity).toBe(1)

        head('Bob').fire('click')
        await flushPromises()
        expect(head('Ada').attrs.opacity).toBe(0.25)
        imageNode().fire('click')
        await flushPromises()
        expect(head('Ada').attrs.opacity).toBe(1)
        expect(route()).toHaveLength(0)
    })

    it('pointing at someone swells their mark and shows the hand', async () => {
        await openJourney()
        head('Bob').fire('mouseenter')
        await flushPromises()
        expect(stage().container().style.cursor).toBe('pointer')
        expect(head('Bob').children[0].attrs.scaleX).toBe(1.35)
        expect(head('Bob').children[1].attrs.scaleX).toBe(1.35)
        // The name stays its size.
        expect(head('Bob').children[2].attrs.scaleX).toBe(1)
        head('Bob').fire('mouseleave')
        await flushPromises()
        expect(stage().container().style.cursor).toBe('')
        expect(head('Bob').children[0].attrs.scaleX).toBe(1)
    })

    it('the ages running are named over the clock and ringed round their place, the rest counted', async () => {
        const w = await openJourney([...journey(), age('a1', 'War', '#ff0000'), age('a2', 'Famine'), age('a3', 'Plague'), age('a4', 'Reign')])
        expect(w.find('.age-strip .age-names').text()).toBe('War · Famine · Plague')
        expect(w.find('.age-strip .age-more').text()).toBe('+1')
        const rings = () => pinNode('p-port').find('.lit-ring')
        // Something happening (the landing), three ages, and the rest as a count.
        expect(rings().map((r: any) => r.className)).toEqual(['Ring', 'Circle', 'Ring', 'Arc', 'Ring', 'Arc', 'Ring', 'Arc', 'Text'])
        expect(rings()[2].attrs.fill).toBe('#ff0000')
        expect(rings()[4].attrs.fill).toBe('#94a3b8')
        expect(rings()[3].attrs.angle).toBe(0)
        expect(rings().at(-1).attrs.text).toBe('+1')
        await clockTo(1210)
        // Halfway through, and nothing but the ages at the port now.
        expect(rings().map((r: any) => r.className)).toEqual(['Ring', 'Arc', 'Ring', 'Arc', 'Ring', 'Arc', 'Text'])
        expect(rings()[1].attrs.angle).toBe(180)
        // A place with nothing on is dimmed.
        expect(pinNode('p-port').attrs.opacity).toBe(1)
    })
})

describe('MapApp — the roads people leave', () => {
    const ground = () => moversG().getChildren()[0]
    const roads = () => ground().getChildren()[0]
    const drawn = () => roads().getChildren().filter((l: any) => l.attrs.visible)

    it.each([
        ['trail', [8, 6], false],
        ['flow', [], true],
        ['comet', [], false],
    ])('%s draws the way they came, and rings where they stayed only if it says so', async (how, dash, rings) => {
        await openJourney()
        // The whole story long, so the landing and the council are both still behind them at 1215.
        await push('MapCast', { kind: 'prefs', prefs: { movement: how, trail: 100 } })
        await clockTo(1215)
        expect(drawn().length).toBeGreaterThan(0)
        expect(drawn()[0].attrs.dash).toEqual(dash)
        expect(drawn()[0].attrs.stroke).toBe('#336699')
        const pools = ground().getChildren().filter((g: any) => g.className === 'Group' && g !== roads())
        const shown = pools.flatMap((p: any) => p.getChildren()).filter((r: any) => r.attrs.visible)
        expect(shown.length > 0).toBe(rings)
    })

    it('gliding leaves no road at all', async () => {
        await openJourney()
        await clockTo(1215)
        expect(ground().getChildren().some((g: any) => g.className === 'Group')).toBe(false)
    })

    it('a trail of nothing draws nothing', async () => {
        await openJourney()
        await push('MapCast', { kind: 'prefs', prefs: { movement: 'trail', trail: 0 } })
        await clockTo(1215)
        expect(drawn()).toHaveLength(0)
    })

    it('a drag of the map stands the roads down behind a picture of them, and puts them back after', async () => {
        await openJourney()
        await push('MapCast', { kind: 'prefs', prefs: { movement: 'flow', trail: 100 } })
        await clockTo(1215)
        stage().fire('dragstart')
        expect(ground().attrs.visible).toBe(false)
        const still = moversG().getChildren().find((c: any) => c.className === 'Image')
        expect(still).toBeTruthy()
        // A second dragstart does not stack a second picture.
        stage().fire('dragstart')
        expect(moversG().getChildren().filter((c: any) => c.className === 'Image')).toHaveLength(1)
        stage().fire('dragend')
        expect(ground().attrs.visible).toBe(true)
        expect(still.attrs.destroyed).toBe(true)
    })

    it('with nothing to freeze, a drag of the map leaves everything as it was', async () => {
        await openJourney()
        stage().fire('dragstart')
        expect(ground().attrs.visible).toBe(true)
        expect(moversG().getChildren().some((c: any) => c.className === 'Image')).toBe(false)
        stage().fire('dragend')
    })
})

describe('MapApp — a date range as a summary', () => {
    async function wholeStory(evs: unknown[] = journey()) {
        const w = await openJourney(evs)
        await clockTo(1220)
        await aria(w, 'Open a date range: every path between the two dates, drawn at once').trigger('click')
        await w.findAll('.date-btn')[0]!.trigger('click')
        await w.find('.date-edit input[aria-label="Year"]').setValue(1200)
        await w.find('.date-edit').trigger('keydown', { key: 'Enter' })
        await runFrames()
        return w
    }
    const lanes = () => summaryG().getChildren().filter((n: any) => n.className === 'Line' && n.attrs.hitStrokeWidth)
    const groups = (kids: string[]) => summaryG().getChildren().filter((n: any) =>
        n.className === 'Group' && n.children.map((c: any) => c.className).join() === kids.join())

    it('the range draws the roads used, the stays and the meetings, each with its card', async () => {
        const w = await wholeStory()
        expect(dates(w)).toEqual(['1200', '1220'])
        expect(lanes().length).toBeGreaterThan(0)
        lanes()[0].fire('mouseenter', { clientX: 50, clientY: 60 })
        await flushPromises()
        const tip = () => w.find('.map-tip').findAll('p').map(p => p.text())
        expect(tip()[0]).toBe('Port → Kingdom gate')
        expect(tip()[1]).toBe('3 journeys by 3 people')
        expect(tip()[2]).toBe('Ada, Bob, Cyd')
        lanes()[0].fire('mouseleave')
        await flushPromises()
        expect(w.find('.map-tip').exists()).toBe(false)

        const meeting = groups(['Circle', 'Text'])
        expect(meeting.length).toBeGreaterThan(0)
        meeting[0].fire('mouseenter', { clientX: 5, clientY: 5 })
        await flushPromises()
        expect(tip()[1]).toBe('3 of them here together at once')

        const stays = groups(['Circle'])
        expect(stays.length).toBeGreaterThan(0)
        stays[0].fire('mousemove', { clientX: 5, clientY: 5 })
        await flushPromises()
        expect(tip()[1]).toMatch(/ spent here, everyone together$/)
        // The moment's own crowd rings stand down in a range.
        expect(moversG().getChildren()[1].getChildren().filter((g: any) => g.attrs.visible)).toHaveLength(0)
    })

    it('a range draws its summary instead of everyone’s own trail', async () => {
        const w = await openJourney()
        await push('MapCast', { kind: 'prefs', prefs: { movement: 'trail', trail: 100 } })
        await clockTo(1215)
        const shown = () => moversG().getChildren()[0].getChildren()[0].getChildren().filter((l: any) => l.attrs.visible)
        expect(shown().length).toBeGreaterThan(0)
        await aria(w, 'Open a date range: every path between the two dates, drawn at once').trigger('click')
        await runFrames()
        expect(shown()).toHaveLength(0)
    })

    it('one walker, once, is one journey by one person', async () => {
        const w = await wholeStory([ev('s1', 'Out', 1200, 'p-port', 'world', ['ada']), ev('s2', 'In', 1220, 'p-king', 'world', ['ada'])])
        lanes()[0].fire('mouseenter')
        await flushPromises()
        expect(w.find('.map-tip').findAll('p')[1]!.text()).toBe('1 journey by 1 person')
    })

    it('the places can show comings and goings instead', async () => {
        const w = await wholeStory()
        await push('MapCast', { kind: 'prefs', prefs: { places: 'flow' } })
        const stays = groups(['Circle'])
        expect(stays.length).toBeGreaterThan(0)
        stays[0].fire('mouseenter')
        await flushPromises()
        expect(w.find('.map-tip').findAll('p')[1]!.text()).toMatch(/^\d+ arrivals?, \d+ departures?$/)
    })

    it('a hand on the handles fades the summary until it lets go', async () => {
        const w = await wholeStory()
        const track = w.findComponent({ name: 'TimeTrack' })
        track.vm.$emit('hold', true)
        track.vm.$emit('update:at', 1215)
        await flushPromises()
        await runFrames()
        expect(summaryG().attrs.opacity).toBe(0.35)
        track.vm.$emit('hold', false)
        await flushPromises()
        await runFrames()
        expect(summaryG().attrs.opacity).toBe(1)
    })

    it('the range in words goes to the cast window', async () => {
        await wholeStory()
        await push('MapCast', { kind: 'hello' })
        expect(castState().facts).toMatchObject({ moved: 3, busiest: { text: 'Port → Kingdom gate', people: 3 } })
        expect(castState().clock).toMatchObject({ from: 1200, at: 1220, text: '1200 – 1220' })
        await push('MapCast', { kind: 'prefs', prefs: { roads: 1 } })
        await later()
        expect(castState().prefs.roads).toBe(1)
    })

    it('a drag of the map freezes the summary, not the moment', async () => {
        await wholeStory()
        stage().fire('dragstart')
        expect(summaryG().attrs.visible).toBe(false)
        stage().fire('dragend')
        expect(summaryG().attrs.visible).toBe(true)
    })
})

describe('MapApp — flying with the cast', () => {
    const camera = (w: VueWrapper) => w.find('button[aria-label^="Fly with the people on the map"]')

    it('goes down to the closest map that holds them all, and back out when they part', async () => {
        const w = await openJourney()
        await clockTo(1220)
        await camera(w).trigger('click')
        await flushPromises()
        expect(crumbs(w)).toEqual(['World', 'Kingdom', 'City'])
        expect(w.find('button[aria-label^="Stop flying with them"]').exists()).toBe(true)
        await clockTo(1200)
        await flushPromises()
        expect(crumbs(w)).toEqual(['World'])
        await w.find('button[aria-label^="Stop flying with them"]').trigger('click')
        await clockTo(1220)
        expect(crumbs(w)).toEqual(['World'])
    })

    it('with nobody followed, or nobody anywhere, it says why nothing moved', async () => {
        const w = await openJourney()
        await push('MapCast', { kind: 'follow', ids: [] })
        await camera(w).trigger('click')
        expect(flash(w)).toBe('Nobody is on the map to fly with — right-click a person, or tick them in Who is where.')
        await w.find('button[aria-label^="Stop flying with them"]').trigger('click')
        await push('MapCast', { kind: 'follow', ids: ['dan'] })
        await camera(w).trigger('click')
        expect(flash(w)).toBe('Nobody on the map is anywhere at this date; the view goes with them once someone turns up.')
    })

    it('does not fly out from under an open menu', async () => {
        const w = await openJourney()
        await camera(w).trigger('click')
        await whoMenu(w, 'Ada')
        await clockTo(1220)
        expect(crumbs(w)).toEqual(['World'])
    })
})

describe('MapApp — what the cast window asks for', () => {
    it('cut up by who is moving, the sections say who is on the road and colour them', async () => {
        await openJourney()
        await push('MapCast', { kind: 'hello' })
        await push('MapCast', { kind: 'group', grouping: 'moving' })
        await later()
        expect(castState().grouping).toBe('moving')
        // At the landing itself they are standing on it.
        expect(castState().sections.map((s: any) => [s.label, s.ids])).toEqual([
            ['Standing somewhere', ['ada', 'bob', 'cyd']],
            ['Not in the story now', ['dan']],
        ])
        await clockTo(1205)
        await later()
        expect(castState().sections.map((s: any) => [s.label, s.ids])).toEqual([
            ['On the road', ['ada', 'bob', 'cyd']],
            ['Not in the story now', ['dan']],
        ])
        expect(castState().sections[1].colour).toBe('#94a3b8')
        expect(head('Dan').children[1].attrs.fill).toBe('#94a3b8')
        await push('MapCast', { kind: 'group', grouping: 'none' })
        await later()
        expect(castState().sections).toEqual([{ key: '', label: '', ids: ['ada', 'bob', 'cyd', 'dan'], colour: null, own: false }])
        expect(head('Dan').children[1].attrs.fill).toBe('#336699')
    })

    it('by faction, the web is fetched once, and a colour set by hand is worn until it is given back', async () => {
        api.GetTimelineRelations.mockResolvedValue({ Characters: [{ Id: 'ada', Name: 'Ada', Faction: 'Mill' }, { Id: 'bob', Name: 'Bob', Faction: 'Mill' }], Relations: [], Types: [] })
        await openJourney()
        await push('MapCast', { kind: 'hello' })
        await push('MapCast', { kind: 'group', grouping: 'faction' })
        expect(api.GetTimelineRelations).toHaveBeenCalledTimes(1)
        await push('MapCast', { kind: 'group', grouping: 'family' })
        await push('MapCast', { kind: 'group', grouping: 'faction' })
        expect(api.GetTimelineRelations).toHaveBeenCalledTimes(1)
        await later()
        expect(castState().sections.map((s: any) => [s.label, s.ids])).toEqual([['Mill', ['ada', 'bob']], ['No faction', ['cyd', 'dan']]])
        const mill = head('Ada').children[1].attrs.fill
        expect(mill).not.toBe('#336699')

        await push('MapCast', { kind: 'colour', group: 'Mill', colour: '#112233' })
        expect(head('Ada').children[1].attrs.fill).toBe('#112233')
        expect(api.SetMiscSetting).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('#112233'), 7)
        await later()
        expect(castState().sections[0]).toMatchObject({ colour: '#112233', own: true })

        await push('MapCast', { kind: 'colour', group: 'Mill', colour: null })
        expect(head('Ada').children[1].attrs.fill).toBe(mill)
        await later()
        expect(castState().sections[0]).toMatchObject({ colour: mill, own: false })
    })

    it('picking someone out there follows them first, and says where they are and with whom', async () => {
        await openJourney()
        await push('MapCast', { kind: 'hello' })
        await clockTo(1205)
        await push('MapCast', { kind: 'follow', ids: ['ada'] })
        await push('MapCast', { kind: 'spot', id: 'bob' })
        expect(heads().map(headName)).toEqual(['Ada', 'Bob'])
        await later()
        const d = castState().detail
        expect(castState().spotlight).toBe('bob')
        expect(d).toMatchObject({ id: 'bob', name: 'Bob', colour: '#336699', trips: 2 })
        expect(d.now).toEqual({ text: 'On the road from Port to Kingdom gate, arriving 1210', why: 'Council' })
        expect(d.stops.map((s: any) => [s.date, s.place, s.event])).toEqual([['1200', 'Port', 'Landing'], ['1210', 'Kingdom gate', 'Council'], ['1220', 'Inn', 'Supper']])
        expect(d.company.map((c: any) => [c.name, c.n])).toEqual([['Ada', 3], ['Cyd', 2], ['Dan', 1]])
        await push('MapCast', { kind: 'spot', id: null })
        await later()
        expect(castState().detail).toBeNull()
    })

    it.each([
        [1200, 'dan', 'Not on the map yet: first at Kingdom gate, ', 'Council'],
        [1210.25, 'dan', 'At Kingdom gate, ', 'Council'],
        [1220, 'dan', 'Last seen at Kingdom gate, ', 'Council'],
        [1220, 'cyd', 'At Inn, 1220', 'Supper'],
    ])('at %s, %s is said to be: %s', async (at, id, text, why) => {
        await openJourney()
        await clockTo(at as number)
        await push('MapCast', { kind: 'hello' })
        await push('MapCast', { kind: 'spot', id })
        await later()
        expect(castState().detail.now.text.startsWith(text as string)).toBe(true)
        expect(castState().detail.now.why).toBe(why)
    })

    it('pointing at a name there swells their mark here, and a closed window lets go', async () => {
        await openJourney()
        await push('MapCast', { kind: 'hover', id: 'cyd' })
        expect(head('Cyd').children[1].attrs.scaleX).toBe(1.35)
        await push('MapCastClosed', null)
        expect(head('Cyd').children[1].attrs.scaleX).toBe(1)
    })

    it('its arrow keys step the clock, but not in a range', async () => {
        const w = await openJourney()
        await push('MapCast', { kind: 'key', key: 'ArrowRight' })
        await runFrames()
        expect(dateText(w)).toBe('1210')
        await aria(w, 'Open a date range: every path between the two dates, drawn at once').trigger('click')
        await push('MapCast', { kind: 'key', key: 'ArrowRight' })
        await runFrames()
        expect(dates(w)[1]).toBe('1210')
    })

    it('a click on its chart takes the clock there; a range keeps its length and stays on the track', async () => {
        const w = await openJourney()
        await clockTo(1215)
        expect(dateText(w)).toMatch(/^1215/)
        await clockTo(5000)
        expect(dateText(w)).toBe('1220')
        await aria(w, 'Open a date range: every path between the two dates, drawn at once').trigger('click')
        // 15% of twenty years back from the end.
        expect(dates(w)).toEqual(['1217', '1220'])
        await clockTo(1210)
        expect(dates(w)).toEqual(['1207', '1210'])
        await clockTo(1100)
        expect(dates(w)).toEqual(['1200', '1203'])
    })

    it('a double-click on a name there goes to them, and the clock too if they are not about', async () => {
        const w = await openJourney([...journey(), ev('j4', 'Wake', 1215, 'p-port', 'world', ['dan'])])
        await push('MapCast', { kind: 'follow', ids: ['ada'] })
        await push('MapCast', { kind: 'fly', id: 'dan' })
        await runFrames()
        // Their next turn-up, not their last.
        expect(dateText(w)).toBe('1210')
        expect(heads().map(headName)).toEqual(['Ada', 'Dan'])
        expect(head('Dan').attrs.opacity).toBe(1)
        expect(head('Ada').attrs.opacity).toBe(0.25)
        expect(crumbs(w)).toEqual(['World'])

        await clockTo(1220)
        await push('MapCast', { kind: 'fly', id: 'cyd' })
        await runFrames()
        expect(crumbs(w)).toEqual(['World', 'Kingdom', 'City'])

        // Nobody by that name: nothing happens.
        await push('MapCast', { kind: 'fly', id: 'zed' })
        expect(crumbs(w)).toEqual(['World', 'Kingdom', 'City'])
    })

    it('opened from a character, the focus goes when the window lets it go', async () => {
        await openJourney(journey(), '?timelineId=7&characterId=ada')
        await push('MapCast', { kind: 'hello' })
        expect(castState().focus).toEqual({ id: 'ada', name: 'Ada' })
        // The star is theirs.
        expect(head('Ada').children[1].className).toBe('Star')
        expect(head('Bob').children[1].className).toBe('Circle')
        await push('MapCast', { kind: 'unfocus' })
        await later()
        expect(castState().focus).toBeNull()
    })

    it('a chart tab is worked out and sent, not while the handles are held, and its failure is said', async () => {
        const w = await openJourney()
        await push('MapCast', { kind: 'hello' })
        await push('MapCast', { kind: 'tab', tab: 'story' })
        await later()
        expect(castCharts().length).toBe(1)

        const track = w.findComponent({ name: 'TimeTrack' })
        track.vm.$emit('hold', true)
        await push('MapCast', { kind: 'tab', tab: 'tables' })
        await later()
        expect(castCharts().length).toBe(1)
        track.vm.$emit('hold', false)
        await flushPromises()
        await later()
        expect(castCharts().length).toBe(2)

        api.MapCast.mockRejectedValue(new Error('gone'))
        await push('MapCast', { kind: 'tab', tab: 'met', ask: { a: 'ada', b: 'bob' } })
        await later()
        expect(w.find('.map-flash.bad').text()).toContain('Could not send the chart to the cast window: gone')

        // Back to the people: nothing more is worked out.
        api.MapCast.mockResolvedValue({ status: 'ok' })
        const sent = castCharts().length
        await push('MapCast', { kind: 'tab', tab: 'people' })
        await later()
        expect(castCharts().length).toBe(sent)
    })
})

describe('MapApp — the clock’s smaller parts', () => {
    it('a place’s happenings each take the clock to when they were, and the one going on is lit', async () => {
        api.GetLocationItems.mockResolvedValue([{ Id: 'j1', Title: 'Landing' }, { Id: 'x9', Title: 'Not on the clock' }])
        const w = await openJourney()
        pinNode('p-port').fire('click')
        await flushPromises()
        expect(w.find('.here-items li.now').text()).toBe('Landing')
        expect(w.findAll('.here-go').map(b => b.text())).toEqual(['Landing'])
        await clockTo(1220)
        expect(w.find('.here-items li.now').exists()).toBe(false)
        await w.find('.here-go').trigger('click')
        await runFrames()
        expect(dateText(w)).toBe('1200')
    })

    it('the date box takes a day, goes on Enter and shuts on Escape', async () => {
        const w = await openJourney()
        await w.find('.date-btn').trigger('click')
        expect(w.find('.date-edit .range-tag').text()).toBe('Go to')
        await w.find('.date-edit input[aria-label="Year"]').setValue(1210)
        await w.find('.date-edit').trigger('keydown', { key: 'Enter' })
        await runFrames()
        expect(dateText(w)).toBe('1210')
        await w.find('.date-btn').trigger('click')
        await w.find('.date-edit').trigger('keydown', { key: 'Escape' })
        expect(w.find('.date-edit').exists()).toBe(false)
        await w.find('.date-btn').trigger('click')
        await aria(w, 'Cancel').trigger('click')
        expect(w.find('.date-edit').exists()).toBe(false)
    })

    it('in a range, the date boxes set each end, and an end past the other is held to it', async () => {
        const w = await openJourney()
        await clockTo(1220)
        await aria(w, 'Open a date range: every path between the two dates, drawn at once').trigger('click')
        await w.findAll('.date-btn')[1]!.trigger('click')
        expect(w.find('.date-edit .range-tag').text()).toBe('To')
        await w.find('.date-edit input[aria-label="Year"]').setValue(1210)
        await button(w, 'Go').trigger('click')
        await flushPromises()
        // The far end came back past the near one, which came with it.
        expect(dates(w)).toEqual(['1210', '1210'])
        await w.findAll('.date-btn')[0]!.trigger('click')
        expect(w.find('.date-edit .range-tag').text()).toBe('From')
        await w.find('.date-edit input[aria-label="Year"]').setValue(1215)
        await button(w, 'Go').trigger('click')
        await flushPromises()
        expect(dates(w)).toEqual(['1210', '1210'])
    })

    it('play from the end starts again from the beginning', async () => {
        const w = await openJourney()
        await clockTo(1220)
        await aria(w, 'Play: walk from one happening to the next (Space)').trigger('click')
        expect(dateText(w)).toBe('1200')
        await aria(w, 'Pause (Space)').trigger('click')
        expect(aria(w, 'Play: walk from one happening to the next (Space)').exists()).toBe(true)
    })

    it('the speed is picked from the list, and the people button brings the cast window forward', async () => {
        const w = await openJourney()
        const speed = w.find('select[aria-label^="How fast play walks"]')
        expect(speed.findAll('option').map(o => o.text())).toEqual(['¼×', '½×', '1×', '2×', '4×'])
        await speed.setValue('8')
        expect((speed.element as HTMLSelectElement).value).toBe('8')
        await aria(w, 'Who is where: the cast, in its own window').trigger('click')
        await flushPromises()
        expect(api.OpenMapCastWindow).toHaveBeenLastCalledWith(7, true)
    })

    it('a space on a button clicked with the mouse plays rather than pressing it again', async () => {
        const w = await openJourney()
        const btn = button(w, 'Time').element as HTMLButtonElement
        btn.focus()
        // Tabbed to, the space is the button's own.
        btn.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
        await flushPromises()
        expect(aria(w, 'Pause (Space)').exists()).toBe(false)
        // jsdom cannot tell a click's focus from a tab's, so the click is said outright.
        vi.spyOn(btn, 'matches').mockImplementation((sel: string) => sel !== ':focus-visible' && Element.prototype.matches.call(btn, sel))
        btn.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
        await flushPromises()
        expect(aria(w, 'Pause (Space)').exists()).toBe(true)
        expect(document.activeElement).not.toBe(btn)
    })

    it('Escape backs out of placing a pin, then of an on-map edit', async () => {
        const w = await openJourney()
        stage().fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Add a place here').trigger('click')
        await key('Escape')
        expect(w.find('.map-menu').exists()).toBe(false)
        pinNode('p-port').fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Move it on the map').trigger('click')
        expect(w.find('.pick-strip').exists()).toBe(true)
        await key('Escape')
        await flushPromises()
        expect(w.find('.pick-strip').exists()).toBe(false)
        expect(modal(w, 'EditPlaceModal').exists()).toBe(true)
    })
})

describe('MapApp — turning, moving and sizing the compass', () => {
    const box = (el: Element, r: Partial<DOMRect>) => {
        (el as HTMLElement).getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON() {}, ...r }) as DOMRect
    }
    const move = async (clientX: number, clientY: number) => {
        window.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY }))
        await flushPromises()
    }
    const up = async () => {
        window.dispatchEvent(new Event('pointerup'))
        await flushPromises()
    }

    it('dragging the rose turns the view, not the map’s north', async () => {
        const w = await open()
        box(w.find('.compass').element, {})
        await w.find('.compass').trigger('pointerdown', { clientX: 100, clientY: 50 })
        expect(stage().attrs.rotation).toBe(90)
        await move(50, 100)
        expect(stage().attrs.rotation).toBe(180)
        await up()
        await move(100, 50)
        expect(stage().attrs.rotation).toBe(180)
        expect(api.SaveMap).not.toHaveBeenCalled()
        // The double-click squares it up again.
        await w.find('.compass').trigger('dblclick')
        await flushPromises()
        expect(stage().attrs.rotation).toBe(0)
    })

    it('placing the compass, dragging the rose sets north without the view’s own turn, and saves', async () => {
        const w = await open()
        await aria(w, 'Turn the map right').trigger('click')
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'place-compass')
        box(w.find('.compass').element, {})
        await w.find('.compass').trigger('pointerdown', { clientX: 100, clientY: 50 })
        await move(50, 100)
        await up()
        expect(api.SaveMap).toHaveBeenCalledWith(expect.objectContaining({ Id: 'world', NorthOffset: 165 }))
        expect(w.find('.compass svg').attributes('style')).toContain('rotate(180deg)')
    })

    it('the grip moves it inside the view, and the corner sizes it within its limits', async () => {
        const w = await open()
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'place-compass')
        box(w.find('.map-stage').element, { width: 800, height: 600 })
        await w.find('.rose-grip.move').trigger('pointerdown', { clientX: 400, clientY: 300 })
        await move(2000, -50)
        await up()
        expect(api.SaveMap).toHaveBeenLastCalledWith(expect.objectContaining({ CompassX: 1, CompassY: 0 }))
        expect(w.find('.compass').attributes('style')).toContain('left: 750px')
        expect(w.find('.compass').attributes('style')).toContain('top: 12px')

        await w.find('.rose-grip.size').trigger('pointerdown', { clientX: 0, clientY: 0 })
        await move(20, 20)
        expect(w.find('.compass').attributes('style')).toContain('width: 58px')
        await move(-500, -500)
        expect(w.find('.compass').attributes('style')).toContain('width: 24px')
        await up()
        expect(api.SaveMap).toHaveBeenLastCalledWith(expect.objectContaining({ CompassSize: 24 }))
        await w.find('.rose-grip.size').trigger('pointerdown', { clientX: 0, clientY: 0 })
        await move(900, 900)
        await up()
        expect(api.SaveMap).toHaveBeenLastCalledWith(expect.objectContaining({ CompassSize: 160 }))
    })
})

describe('MapApp — the label designer', () => {
    async function designing() {
        const w = await open()
        pinNode('p-port').fire('contextmenu')
        await flushPromises()
        await menuButton(w, 'Design its label').trigger('click')
        await flushPromises()
        const line = stage().find('Group').find((g: any) => g.attrs.draggable === true && g.children.length === 4)
        return { w, line, rule: line.children[0], text: line.children[1], ends: line.children.slice(2) }
    }

    it('the line, the name and the ends each show what a drag of them does', async () => {
        const { rule, text, ends } = await designing()
        for (const [node, shape] of [[rule, 'move'], [text, 'move'], [ends[0], 'grab'], [ends[1], 'grab']]) {
            node.fire('mouseenter')
            expect(stage().container().style.cursor).toBe(shape)
            node.fire('mouseleave')
            expect(stage().container().style.cursor).toBe('')
        }
    })

    it('typing the name puts it on the line; Finish saves it with the line as drawn', async () => {
        const { w, text, ends, line } = await designing()
        await w.find('.pick-strip input[aria-label="What the label says"]').setValue('Harbour')
        expect(text.attrs.text).toBe('Harbour')
        // An end dragged out to 100 px right of the pin, the other at 100 px left: a level line 200 long.
        h.state.pointer = { x: -100, y: 0 }
        ends[0].fire('dragmove')
        // Shift holds the line level, three pixels of wobble or not.
        h.state.pointer = { x: 100, y: 3 }
        ends[1].fire('dragmove', { shiftKey: true })
        expect(line.attrs.rotation).toBe(0)
        // The whole line moved down by 10.
        line.attrs.y = line.attrs.y + 10
        line.fire('dragmove')
        await button(w, 'Finish').trigger('click')
        await flushPromises()
        const saved = api.SaveLocation.mock.calls.at(-1)![0]
        expect(saved.Name).toBe('Harbour')
        // Level and centred are the map's own defaults, so only the length and the drop are this pin's.
        expect(JSON.parse(saved.MarkerStyle)).toEqual({ labelW: 200, labelDy: 10 })
    })

    it('a name typed away to nothing keeps the old one', async () => {
        const { w } = await designing()
        await w.find('.pick-strip input[aria-label="What the label says"]').setValue('   ')
        await button(w, 'Finish').trigger('click')
        await flushPromises()
        expect(api.SaveLocation.mock.calls.at(-1)![0].Name).toBe('Port')
    })
})

describe('MapApp — the last of the mutation gaps', () => {
    it('between two events at one place, someone is at it, not on a road to it', async () => {
        await openJourney([...journey(), ev('k1', 'Feast', 1200, 'p-port', 'world', ['eve']), ev('k2', 'Funeral', 1210, 'p-port', 'world', ['eve'])])
        await clockTo(1205)
        await push('MapCast', { kind: 'hello' })
        await push('MapCast', { kind: 'spot', id: 'eve' })
        await later()
        expect(castState().detail.now).toEqual({ text: 'At Port', why: 'Feast' })
    })

    it('with north set off true, the rose turns the view from the map’s north, not the screen’s', async () => {
        const w = await open()
        await emit(w, 'MapInfoPanel', 'edit')
        await emit(w, 'EditMapModal', 'place-compass')
        const rose = w.find('.compass').element as HTMLElement
        rose.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON() {} }) as DOMRect
        // North a quarter turn round.
        await w.find('.compass').trigger('pointerdown', { clientX: 100, clientY: 50 })
        window.dispatchEvent(new Event('pointerup'))
        await flushPromises()
        expect(api.SaveMap).toHaveBeenLastCalledWith(expect.objectContaining({ NorthOffset: 90 }))
        await key('Escape')
        await flushPromises()
        // Pointed down the screen: half a turn, less the quarter north already is.
        await w.find('.compass').trigger('pointerdown', { clientX: 50, clientY: 100 })
        expect(stage().attrs.rotation).toBe(90)
        window.dispatchEvent(new Event('pointerup'))
    })
})
