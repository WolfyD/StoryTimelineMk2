import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import LightboxOverlay from '@/components/LightboxOverlay.vue'
import { useLightbox } from '@/composables/useLightbox'

const click = (rect = { left: 10, top: 20, width: 30, height: 40 }) =>
  ({ currentTarget: { getBoundingClientRect: () => rect } }) as unknown as MouseEvent

describe('useLightbox: which picture', () => {
  it('opens on the picture clicked, and steps through its collection without running off the ends', () => {
    const lb = useLightbox()
    lb.openLightbox(click(), 'b', ['a', 'b', 'c'])
    expect([lb.lightboxSrc.value, lb.lightboxIndex.value]).toEqual(['b', 1])
    expect(lb.lightboxOrigin.value).toMatchObject({ left: 10, width: 30 })
    lb.lightboxNext(); lb.lightboxNext()
    expect(lb.lightboxSrc.value).toBe('c')
    lb.lightboxPrev(); lb.lightboxPrev(); lb.lightboxPrev()
    expect([lb.lightboxSrc.value, lb.lightboxIndex.value]).toEqual(['a', 0])
    lb.closeLightbox()
    expect(lb.lightboxSrc.value).toBeNull()
  })

  it('alone it is a collection of one; one not in its collection opens on the first', () => {
    const lb = useLightbox()
    lb.openLightbox(click(), 'solo')
    expect(lb.lightboxCollection.value).toEqual(['solo'])
    lb.lightboxNext()
    expect(lb.lightboxSrc.value).toBe('solo')
    lb.openLightbox(click(), 'x', ['a', 'b'])
    expect([lb.lightboxSrc.value, lb.lightboxIndex.value]).toEqual(['a', 0])
  })
})

describe('useLightbox: the zoom', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0 })
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  const backdrop = () => {
    const bd = document.createElement('div')
    bd.appendChild(document.createElement('img'))
    return [bd, bd.querySelector('img')!] as const
  }

  it('grows out of the thumbnail and says when it is done', () => {
    const lb = useLightbox()
    lb.openLightbox(click(), 'a')
    const [bd, img] = backdrop()
    lb.onLbBeforeEnter(bd)
    expect([bd.style.opacity, img.style.transform]).toEqual(['0', 'scale(0.05)'])
    const done = vi.fn()
    lb.onLbEnter(bd, done)
    expect([bd.style.opacity, img.style.transform, img.style.opacity]).toEqual(['1', 'scale(1)', '1'])
    expect(img.style.transformOrigin).toMatch(/px .*px$/)
    expect(done).not.toHaveBeenCalled()
    vi.advanceTimersByTime(340)
    expect(done).toHaveBeenCalledOnce()
  })

  it('shrinks back into it on close', () => {
    const lb = useLightbox()
    lb.openLightbox(click(), 'a')
    const [bd, img] = backdrop()
    lb.onLbBeforeLeave(bd)
    expect(img.style.transformOrigin).toBe('25px 40px')
    const done = vi.fn()
    lb.onLbLeave(bd, done)
    expect([bd.style.opacity, img.style.transform]).toEqual(['0', 'scale(0.05)'])
    vi.advanceTimersByTime(220)
    expect(done).toHaveBeenCalledOnce()
  })

  it('a backdrop with no picture still fades, and finishes', () => {
    const lb = useLightbox()
    const bd = document.createElement('div')
    lb.onLbBeforeEnter(bd)
    const done = vi.fn()
    lb.onLbEnter(bd, done)
    lb.onLbLeave(bd, done)
    vi.advanceTimersByTime(340)
    expect(done).toHaveBeenCalledTimes(2)
  })
})

describe('LightboxOverlay', () => {
  const make = (hasPrev = true, hasNext = true) => mount(LightboxOverlay, { props: { src: 'pic.png', hasPrev, hasNext }, attachTo: document.body })
  const key = (k: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))

  it('shows the picture; its arrows only where there is one to go to', () => {
    expect(make().find('.lb-img').attributes('src')).toBe('pic.png')
    expect(make().findAll('.lb-nav')).toHaveLength(2)
    expect(make(false, true).find('.lb-nav--prev').exists()).toBe(false)
    expect(make(true, false).find('.lb-nav--next').exists()).toBe(false)
  })

  it('the X and the backdrop close it; a click on the picture does not', async () => {
    const w = make()
    await w.find('.lb-img').trigger('click')
    expect(w.emitted('close')).toBeUndefined()
    await w.find('.lb-close').trigger('click')
    await w.find('.lb-backdrop').trigger('click')
    expect(w.emitted('close')).toHaveLength(2)
  })

  it('the arrow buttons step, and do not close it', async () => {
    const w = make()
    await w.find('.lb-nav--prev').trigger('click')
    await w.find('.lb-nav--next').trigger('click')
    expect([w.emitted('prev'), w.emitted('next'), w.emitted('close')]).toEqual([[[]], [[]], undefined])
  })

  it('Esc closes, the arrow keys step only where they can, and it stops listening once gone', () => {
    const onClose = vi.fn()
    const w = mount(LightboxOverlay, { props: { src: 'p', hasPrev: false, hasNext: true, onClose } })
    key('ArrowLeft'); key('ArrowRight'); key('Escape')
    expect([w.emitted('prev'), w.emitted('next')]).toEqual([undefined, [[]]])
    expect(onClose).toHaveBeenCalledOnce()
    w.unmount()
    key('Escape')
    expect(onClose).toHaveBeenCalledOnce()
  })
})
