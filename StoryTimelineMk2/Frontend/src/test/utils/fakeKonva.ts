/**
 * A fake Konva that keeps the tree of what was drawn, so a test can click a disc, an arc or the
 * matrix and read what the code did. The relations window, its stage and views modules, and the map's
 * stage and tools share it:
 *
 *     vi.mock('konva', async () => ({ default: (await import('@/test/utils/fakeKonva')).Konva }))
 *
 * Any method Konva has that this does not is an attribute: `fill('#fff')` sets, `fill()` reads.
 */

export const konvaState = {
    /** Every stage made, newest last. */
    stages: [] as any[],
    /** What every node's `getClientRect` answers. */
    rect: { x: 0, y: 0, width: 400, height: 300 } as { x: number; y: number; width: number; height: number } | null,
    /** What every node's `getRelativePointerPosition` answers. */
    pointer: { x: 0, y: 0 },
    /** What every stage's `getPointerPosition` answers. */
    screenPointer: { x: 100, y: 100 } as { x: number; y: number } | null,
    /** Every animation started and not stopped. */
    running: [] as { fn: (f: { time: number }) => void }[],
}

export function resetKonva() {
    konvaState.stages.length = 0
    konvaState.rect = { x: 0, y: 0, width: 400, height: 300 }
    konvaState.pointer = { x: 0, y: 0 }
    konvaState.screenPointer = { x: 100, y: 100 }
    konvaState.running.length = 0
}

const SKIP = new Set(['then', 'toJSON', 'constructor'])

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
        if (className === 'Stage') konvaState.stages.push(this.self)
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
    /** Last of its parent's children, which is what drawing on top of the rest means. */
    moveToTop() {
        if (this.parent) {
            this.parent.children = this.parent.children.filter((c: any) => c !== this.self)
            this.parent.children.push(this.self)
        }
        return this.self
    }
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
    /** Screen = position + turn(scale × point), so the inverse undoes them in the other order. */
    getAbsoluteTransform() {
        const { x, y, scaleX, rotation } = this.attrs
        const s = scaleX || 1
        const r = (-(rotation || 0) * Math.PI) / 180
        const point = (p: { x: number; y: number }) => {
            const dx = p.x - x
            const dy = p.y - y
            return { x: (dx * Math.cos(r) - dy * Math.sin(r)) / s, y: (dx * Math.sin(r) + dy * Math.cos(r)) / s }
        }
        return { copy: () => ({ invert: () => ({ point }) }) }
    }
    stopDrag() { this.attrs.dragStopped = true }
    getPointerPosition() { return konvaState.screenPointer }
    getRelativePointerPosition() { return konvaState.pointer }
    getClientRect() { return konvaState.rect }
    toCanvas() { return document.createElement('canvas') }
    container() { return (this.attrs.container ??= { style: {} as Record<string, string> }) }
}

const kind = (name: string) => class extends Node { constructor(a?: Record<string, any>) { super(name, a) } }

/** Runs nothing by itself: a test steps `konvaState.running` to whatever time it wants. */
class Animation {
    fn: (f: { time: number }) => void
    constructor(fn: (f: { time: number }) => void) { this.fn = fn }
    start() { konvaState.running.push(this) }
    stop() {
        const at = konvaState.running.indexOf(this)
        if (at >= 0) konvaState.running.splice(at, 1)
    }
}

const linear = (t: number, b: number, c: number, d: number) => b + (c * t) / d

export const Konva = {
    Stage: kind('Stage'), Layer: kind('Layer'), Group: kind('Group'), Circle: kind('Circle'),
    Rect: kind('Rect'), Line: kind('Line'), Text: kind('Text'), Shape: kind('Shape'), Arc: kind('Arc'),
    Image: kind('Image'), Label: kind('Label'), Tag: kind('Tag'), Star: kind('Star'),
    Animation,
    Tween: class { play() {} destroy() {} },
    Easings: { EaseInOut: linear, EaseOut: linear },
    /** `#rrggbb` only; anything else is a colour Konva could not read. */
    Util: {
        colorToRGBA(c: string) {
            const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c)
            return m ? { r: parseInt(m[1]!, 16), g: parseInt(m[2]!, 16), b: parseInt(m[3]!, 16), a: 1 } : undefined
        },
    },
}
