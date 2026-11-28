/**
 * A fake Konva that keeps the tree of what was drawn, so a test can click a disc, an arc or the
 * matrix and read what the code did. The relations window and its stage and views modules share it:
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
}

export function resetKonva() {
    konvaState.stages.length = 0
    konvaState.rect = { x: 0, y: 0, width: 400, height: 300 }
    konvaState.pointer = { x: 0, y: 0 }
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
        this.attrs = { x: 0, y: 0, scaleX: 1, scaleY: 1, visible: true, opacity: 1, ...attrs }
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
    getRelativePointerPosition() { return konvaState.pointer }
    getClientRect() { return konvaState.rect }
    toCanvas() { return document.createElement('canvas') }
    container() { return (this.attrs.container ??= { style: {} as Record<string, string> }) }
}

const kind = (name: string) => class extends Node { constructor(a?: Record<string, any>) { super(name, a) } }

export const Konva = {
    Stage: kind('Stage'), Layer: kind('Layer'), Group: kind('Group'), Circle: kind('Circle'),
    Rect: kind('Rect'), Line: kind('Line'), Text: kind('Text'), Shape: kind('Shape'), Arc: kind('Arc'),
}
