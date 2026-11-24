import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import BaseModal from '@/components/BaseModal.vue'

beforeEach(() => {
  Element.prototype.setPointerCapture = vi.fn()
})

const make = (slots: Record<string, string> = {}, props: Record<string, unknown> = {}) =>
  mount(BaseModal, { props: { title: 'Edit map', ...props }, slots, attachTo: document.body })

/** happy-dom lays nothing out: give the panel a size so the clamp has something to keep on screen. */
function sized(w: ReturnType<typeof make>, width = 400, height = 300) {
  const el = w.find('.bm-panel').element as HTMLElement
  Object.defineProperty(el, 'offsetWidth', { value: width })
  Object.defineProperty(el, 'offsetHeight', { value: height })
  return w
}

const shift = (w: ReturnType<typeof make>) => w.find('.bm-panel').attributes('style')!.match(/translate\(([^)]*)\)/)![1]

describe('BaseModal', () => {
  it('shows its title, body and footer; no footer bar without a footer', () => {
    const w = make({ default: '<p class="body">Hi</p>', footer: '<button>OK</button>' })
    expect(w.find('.bm-title').text()).toBe('Edit map')
    expect(w.find('.body').exists()).toBe(true)
    expect(w.find('.bm-footer').text()).toBe('OK')
    expect(make().find('.bm-footer').exists()).toBe(false)
    expect(make({ header: '<b class="own">Mine</b>' }).find('.bm-header').html()).toContain('Mine')
    w.unmount()
  })

  it('takes its size and layer from the caller', () => {
    const w = make({}, { width: '300px', maxHeight: '80vh', zIndex: 2000 })
    expect(w.find('.bm-backdrop').attributes('style')).toContain('z-index: 2000')
    expect(w.find('.bm-panel').attributes('style')).toContain('width: 300px')
    expect(w.find('.bm-panel').attributes('style')).toContain('max-height: 80vh')
    w.unmount()
  })

  it('the X, Esc and a click on the backdrop close it; a click inside does not', async () => {
    const w = make()
    await w.find('.bm-close').trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await w.find('.bm-panel').trigger('mousedown')
    await w.find('.bm-panel').trigger('click')
    expect(w.emitted('close')).toHaveLength(2)
    await w.find('.bm-backdrop').trigger('mousedown')
    await w.find('.bm-backdrop').trigger('click')
    expect(w.emitted('close')).toHaveLength(3)
    w.unmount()
  })

  it('a press that started inside and let go on the backdrop does not close it', async () => {
    // Selecting text in a field and letting go past the panel's edge.
    const w = make()
    await w.find('.bm-panel').trigger('mousedown')
    await w.find('.bm-backdrop').trigger('click')
    expect(w.emitted('close')).toBeUndefined()
    w.unmount()
  })

  it('Enter presses the footer\'s primary button, unless it is disabled', async () => {
    const ok = vi.fn()
    const w = mount(BaseModal, {
      slots: { footer: '<button data-primary class="ok">Save</button>' },
      attachTo: document.body,
    })
    w.find('.ok').element.addEventListener('click', ok)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(ok).toHaveBeenCalledOnce()
    w.find('.ok').element.setAttribute('disabled', '')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(ok).toHaveBeenCalledOnce()
    w.unmount()
  })

  it('dragged by its header it moves, and stops when let go', async () => {
    const w = sized(make())
    const head = w.find('.bm-header')
    await head.trigger('pointerdown', { clientX: 100, clientY: 100, pointerId: 1 })
    await head.trigger('pointermove', { clientX: 150, clientY: 130 })
    expect(shift(w)).toBe('50px, 30px')
    await head.trigger('pointerup')
    await head.trigger('pointermove', { clientX: 400, clientY: 400 })
    expect(shift(w), 'let go, it stays').toBe('50px, 30px')
    w.unmount()
  })

  it('cannot be dragged so far that its header is out of reach', async () => {
    // 1024 × 768 window, 400 × 300 panel centred at 312, 234: 70 px of header always stays on screen,
    // and its top never goes above the window's.
    const w = sized(make())
    const head = w.find('.bm-header')
    await head.trigger('pointerdown', { clientX: 0, clientY: 0, pointerId: 1 })
    await head.trigger('pointermove', { clientX: 5000, clientY: 5000 })
    expect(shift(w)).toBe('642px, 464px')
    await head.trigger('pointermove', { clientX: -5000, clientY: -5000 })
    expect(shift(w)).toBe('-642px, -234px')
    w.unmount()
  })

  it('a press on the X does not start a drag', async () => {
    const w = make()
    await w.find('.bm-close').trigger('pointerdown', { pointerId: 1 })
    expect(Element.prototype.setPointerCapture).not.toHaveBeenCalled()
    w.unmount()
  })
})
