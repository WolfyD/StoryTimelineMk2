import { describe, it, expect } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { placeTip, noNativeMenu, reveal, keepOnScreenWhenOpen } from '@/utils/modal'

describe('placeTip', () => {
  const tip = () => {
    const el = document.createElement('div')
    el.getBoundingClientRect = () => ({ width: 100, height: 40 }) as DOMRect
    return el
  }
  const at = (x: number, y: number) => {
    const el = tip()
    placeTip(el, x, y)
    return [el.style.left, el.style.top]
  }

  it('stands clear of the pointer: above and right, left at the right edge, below the arrow at the top', () => {
    const { innerWidth: w } = window
    expect(at(200, 300)).toEqual(['216px', '244px'])
    expect(at(w - 50, 300)).toEqual([`${w - 50 - 16 - 100}px`, '244px'])
    expect(at(200, 20)).toEqual(['216px', `${20 + 24 + 16}px`])
  })
})

describe('keepOnScreenWhenOpen', () => {
    it('each time the menu opens somewhere new it is measured once drawn and pulled inside the window', async () => {
        const at = ref<{ x: number; y: number } | null>(null)
        const el = ref<HTMLElement | null>(document.createElement('div'))
        el.value!.getBoundingClientRect = () => ({ width: 100, height: 50 }) as DOMRect
        effectScope().run(() => keepOnScreenWhenOpen(at, el))
        at.value = { x: window.innerWidth - 10, y: window.innerHeight - 10 }
        expect(at.value).toEqual({ x: window.innerWidth - 10, y: window.innerHeight - 10 })   // not before it is drawn
        await nextTick(); await nextTick()
        expect(at.value).toEqual({ x: window.innerWidth - 104, y: window.innerHeight - 54 })
        at.value = { x: -20, y: 5 }
        await nextTick(); await nextTick()
        expect(at.value).toEqual({ x: 4, y: 5 })
        at.value = null
        await nextTick(); await nextTick()
        expect(at.value).toBeNull()
    })
})

describe('noNativeMenu', () => {
  const right = (el: Element) => {
    const evt = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    el.dispatchEvent(evt)
    return evt
  }

  it('no page menu over the window, but the text fields keep theirs for cut and paste', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>words</p><input /><textarea></textarea><select></select><label><input type="text" /></label>'
    root.addEventListener('contextmenu', noNativeMenu)
    document.body.append(root)
    try {
      expect(right(root.querySelector('p')!).defaultPrevented).toBe(true)
      expect(right(root).defaultPrevented).toBe(true)
      for (const sel of ['input', 'textarea', 'select', 'label input']) {
        expect(right(root.querySelector(sel)!).defaultPrevented).toBe(false)
      }
    } finally {
      root.remove()
    }
  })
})

describe('reveal', () => {
  // jsdom lays nothing out, so each box is given its numbers by hand.
  const box = (el: HTMLElement, top: number, height: number) => {
    Object.defineProperty(el, 'offsetTop', { value: top })
    Object.defineProperty(el, 'offsetHeight', { value: height })
    return el
  }
  const list = (scrollTop: number) => {
    const el = document.createElement('ol')
    Object.defineProperty(el, 'clientHeight', { value: 100 })
    el.scrollTop = scrollTop
    return el
  }
  const row = (top: number) => box(document.createElement('li'), top, 20)

  it('scrolls up to a row above, down just far enough for one below, and leaves one in view be', () => {
    const l = list(50)
    reveal(l, row(30))
    expect(l.scrollTop).toBe(30)
    reveal(l, row(200))
    expect(l.scrollTop).toBe(120)
    reveal(l, row(150))
    expect(l.scrollTop).toBe(120)
    // Its bottom edge exactly at the list's: in view.
    reveal(l, row(200))
    expect(l.scrollTop).toBe(120)
    // A pixel short of the bottom edge: in view too.
    reveal(l, row(199))
    expect(l.scrollTop).toBe(120)
  })

  it('does nothing without a list or a row', () => {
    const l = list(40)
    reveal(null, row(0))
    reveal(l, null)
    reveal(l, undefined)
    // Not an HTML element, so it has no box to scroll to, whatever it says.
    reveal(l, box(document.createElementNS('http://www.w3.org/2000/svg', 'g') as unknown as HTMLElement, 0, 20))
    expect(l.scrollTop).toBe(40)
  })
})
