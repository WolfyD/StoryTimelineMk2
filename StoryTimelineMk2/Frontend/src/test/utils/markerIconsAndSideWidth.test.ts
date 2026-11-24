import { describe, it, expect, vi, beforeEach } from 'vitest'
import { iconPath, MARKER_ICONS, MARKER_ICON_GROUPS } from '@/utils/markerIcons'
import { useSideWidth } from '@/composables/useSideWidth'

describe('markerIcons', () => {
  it('every grouped icon is in the lookup, under one name each', () => {
    const names = MARKER_ICON_GROUPS.flatMap(g => Object.keys(g.icons))
    expect(new Set(names).size).toBe(names.length)
    expect(Object.keys(MARKER_ICONS).sort()).toEqual([...names].sort())
  })

  it('an icon becomes the path data the canvas draws, the same each time', () => {
    const d = iconPath('PhCrown')
    expect(d).toMatch(/^M[\d. ,-]/)
    expect(iconPath('PhCrown')).toBe(d)
    expect(iconPath('PhSword')).not.toBe(d)
  })

  it('no name, or one not in the set, draws no icon', () => {
    expect(iconPath(null)).toBeNull()
    expect(iconPath('')).toBeNull()
    expect(iconPath('PhRenamedAway')).toBeNull()
  })
})

describe('useSideWidth', () => {
  beforeEach(() => localStorage.clear())

  it('starts at what was kept, or the default, and inside its bounds', () => {
    expect(useSideWidth('w').width.value).toBe(260)
    localStorage.setItem('w', 'junk')
    expect(useSideWidth('w').width.value).toBe(260)
    localStorage.setItem('w', '333')
    expect(useSideWidth('w').width.value).toBe(333)
    localStorage.setItem('w', '9000')
    expect(useSideWidth('w').width.value).toBe(560)
    localStorage.setItem('w', '50')
    expect(useSideWidth('w', 300, 100, 400).width.value).toBe(100)
  })

  it('follows the pointer while dragged, clamped, and keeps the width when let go', () => {
    const { width, startResize } = useSideWidth('w')
    const grip = document.createElement('div')
    grip.setPointerCapture = vi.fn()
    grip.addEventListener('pointerdown', e => startResize(e as PointerEvent))
    const fire = (type: string, clientX = 0) => grip.dispatchEvent(Object.assign(new MouseEvent(type, { clientX }), { pointerId: 1 }))
    fire('pointerdown')
    expect(grip.setPointerCapture).toHaveBeenCalledWith(1)
    fire('pointermove', 300.4)
    expect(width.value).toBe(300)
    fire('pointermove', 10)
    expect(width.value).toBe(200)
    expect(localStorage.getItem('w')).toBeNull()
    fire('pointerup')
    expect(localStorage.getItem('w')).toBe('200')
    fire('pointermove', 400)
    expect(width.value, 'let go, it stops following').toBe(200)
  })
})
