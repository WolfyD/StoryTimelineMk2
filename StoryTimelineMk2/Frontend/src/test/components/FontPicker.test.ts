import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import FontPicker from '@/components/FontPicker.vue'

const FONTS = ['Arial', 'Georgia', 'Garamond', 'Verdana', ...Array.from({ length: 70 }, (_, i) => `Font ${i}`)]

function make(props: Record<string, unknown> = {}) {
  return mount(FontPicker, { props: { modelValue: 'Georgia', fonts: FONTS, ...props }, attachTo: document.body })
}
type W = ReturnType<typeof make>
const options = () => [...document.body.querySelectorAll('.fp-option')] as HTMLElement[]
const input = (w: W) => w.find('input')
const picked = (w: W) => w.emitted('update:modelValue')?.map(e => e[0])

afterEach(() => { document.body.innerHTML = ''; vi.useRealTimers() })

describe('FontPicker', () => {
  it('shows the current font, and opens on focus with the first 60 fonts', async () => {
    const w = make()
    expect((input(w).element as HTMLInputElement).value).toBe('Georgia')
    expect(options()).toHaveLength(0)
    await input(w).trigger('focus')
    expect(options()).toHaveLength(60)
    expect(options().find(o => o.textContent!.trim() === 'Georgia')!.classList).toContain('is-selected')
    w.unmount()
  })

  it('typing filters, ignoring case', async () => {
    const w = make()
    await input(w).setValue('GA')
    expect(options().map(o => o.textContent!.trim())).toEqual(['Garamond'])
    w.unmount()
  })

  it('a mouse pick sets the font and closes', async () => {
    const w = make()
    await input(w).trigger('focus')
    options().find(o => o.textContent!.trim() === 'Verdana')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await w.vm.$nextTick()
    expect(picked(w)).toEqual(['Verdana'])
    expect(options()).toHaveLength(0)
    w.unmount()
  })

  it('arrows move the highlight within the list, and Enter picks it', async () => {
    const w = make()
    await input(w).setValue('a')
    expect(options().map(o => o.textContent!.trim())).toEqual(['Arial', 'Georgia', 'Garamond', 'Verdana'])
    for (let i = 0; i < 6; i++) await input(w).trigger('keydown', { key: 'ArrowDown' })
    expect(options()[3]!.classList, 'stops at the last').toContain('is-highlighted')
    await input(w).trigger('keydown', { key: 'ArrowUp' })
    await input(w).trigger('keydown', { key: 'Enter' })
    expect(picked(w)).toEqual(['Garamond'])
    w.unmount()
  })

  it('Enter with nothing matching picks nothing', async () => {
    const w = make()
    await input(w).setValue('zzz')
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    await input(w).trigger('keydown', { key: 'Enter' })
    expect(picked(w)).toBeUndefined()
    w.unmount()
  })

  it('Escape closes; another key opens it again', async () => {
    const w = make()
    await input(w).trigger('focus')
    await input(w).trigger('keydown', { key: 'Escape' })
    expect(options()).toHaveLength(0)
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    expect(options().length).toBeGreaterThan(0)
    w.unmount()
  })

  it('leaving the field closes it and puts back the chosen font', async () => {
    vi.useFakeTimers()
    const w = make()
    await input(w).setValue('Gar')
    await input(w).trigger('blur')
    vi.advanceTimersByTime(150)
    await w.vm.$nextTick()
    expect(options()).toHaveLength(0)
    expect((input(w).element as HTMLInputElement).value).toBe('Georgia')
    expect(picked(w)).toBeUndefined()
    w.unmount()
  })

  it('follows a font set from outside, and the sample is written in it', async () => {
    const w = make({ sample: 'The quick fox' })
    await w.setProps({ modelValue: 'Arial' })
    expect((input(w).element as HTMLInputElement).value).toBe('Arial')
    expect((w.find('.fp-sample').element as HTMLElement).style.fontFamily).toBe('Arial')
    await input(w).trigger('focus')
    expect(options()[0]!.querySelector('.fp-name')!.textContent).toBe('Arial')
    w.unmount()
  })
})
