import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import MapInfoPanel from '@/components/MapInfoPanel.vue'
import type { MapItem } from '@/types/models'

const MAP = { Id: 'm1', Name: 'The world', Description: 'North of the sea' } as MapItem
const make = (places = 3, map: Partial<MapItem> = {}) =>
  mount(MapInfoPanel, { props: { map: { ...MAP, ...map }, places } })

beforeEach(() => {
  localStorage.clear()
  Element.prototype.setPointerCapture = vi.fn()
})

describe('MapInfoPanel', () => {
  it('names the map, describes it and counts its places', () => {
    const w = make()
    expect(w.find('.head-name').text()).toBe('The world')
    expect(w.find('.info-desc').text()).toBe('North of the sea')
    expect(w.find('.info-count').text()).toBe('3 places pinned')
    expect(make(1).find('.info-count').text()).toBe('1 place pinned')
    expect(make(0).find('.info-count').text()).toBe('No places pinned')
  })

  it('a map with no description says so, dimmed', () => {
    const d = make(0, { Description: null }).find('.info-desc')
    expect(d.text()).toBe('No description yet.')
    expect(d.classes()).toContain('empty')
  })

  it('the X hides it and the button edits the map', async () => {
    const w = make()
    await w.find('[aria-label="Hide this panel"]').trigger('click')
    await w.find('.edit-btn').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
    expect(w.emitted('edit')).toHaveLength(1)
  })

  it('opens where it was left; a missing or garbled spot is the default corner', () => {
    expect(make().find('.info-card').attributes('style')).toBe('left: 12px; top: 44px;')
    localStorage.setItem('mapInfoPanelPos', 'nope,3')
    expect(make().find('.info-card').attributes('style')).toBe('left: 12px; top: 44px;')
    localStorage.setItem('mapInfoPanelPos', '200,90')
    expect(make().find('.info-card').attributes('style')).toBe('left: 200px; top: 90px;')
  })

  it('dragged by its head it moves, and the spot is remembered when let go', async () => {
    const w = make()
    const head = w.find('.info-head')
    await head.trigger('pointerdown', { clientX: 100, clientY: 100, pointerId: 1 })
    await head.trigger('pointermove', { clientX: 150, clientY: 130 })
    expect(w.find('.info-card').attributes('style')).toBe('left: 62px; top: 74px;')
    expect(localStorage.getItem('mapInfoPanelPos')).toBeNull()
    await head.trigger('pointerup')
    expect(localStorage.getItem('mapInfoPanelPos')).toBe('62,74')
    await head.trigger('pointermove', { clientX: 300, clientY: 300 })
    expect(w.find('.info-card').attributes('style'), 'let go, it stays').toBe('left: 62px; top: 74px;')
  })

  it('a press on the X does not start a drag', async () => {
    const w = make()
    await w.find('[aria-label="Hide this panel"]').trigger('pointerdown', { pointerId: 1 })
    expect(Element.prototype.setPointerCapture).not.toHaveBeenCalled()
  })
})
