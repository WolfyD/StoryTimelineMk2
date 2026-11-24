import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: { GetSystemFonts: vi.fn(async () => ['Arial']) },
}))

import EditMapModal from '@/components/EditMapModal.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import MarkerStylePanel from '@/components/MarkerStylePanel.vue'
import type { MapItem } from '@/types/models'

const MAP = {
  Id: 'm1', TimelineId: 1, Name: 'The world', Description: null, PictureId: null,
  ScaleLength: 10, ScaleUnit: 'leagues', ScaleFraction: 0.2, GridCols: 0, MarkerStyle: '{"shape":"ring"}',
} as unknown as MapItem

async function make(props: Record<string, unknown> = {}) {
  const w = mount(EditMapModal, { props: { map: MAP, ...props }, attachTo: document.body })
  await flushPromises()
  return w
}
type W = Awaited<ReturnType<typeof make>>
const saved = (w: W) => w.emitted('save')!.at(-1)![0] as Partial<MapItem>
const nums = (w: W) => w.findAll('.modal-body > .field input[type="number"]')
const act = (w: W, text: string) => w.findAll('.act').find(b => b.text().includes(text))!
const primary = (w: W) => w.findAll('[data-primary]')[0]!

beforeEach(() => { vi.clearAllMocks(); document.body.innerHTML = '' })

describe('EditMapModal', () => {
  it('opens on the map as it is, the name focused, the grid on its default', async () => {
    const w = await make()
    const name = w.find('input[type="text"]').element as HTMLInputElement
    expect(name.value).toBe('The world')
    expect(document.activeElement).toBe(name)
    expect((nums(w)[1]!.element as HTMLInputElement).value).toBe('12')
    expect(w.find('.bar-label').text()).toMatch(/10\s+leagues/)
    w.unmount()
  })

  it('saves what was typed, and only the marker fields that differ from the built-in', async () => {
    const w = await make()
    await w.find('input[type="text"]').setValue('  Ashvale  ')
    await w.find('textarea').setValue('North of the sea')
    await nums(w)[0]!.setValue('25')
    await nums(w)[1]!.setValue('30')
    await primary(w).trigger('click')
    expect(saved(w)).toEqual({
      Name: 'Ashvale', Description: 'North of the sea', ScaleLength: 25, ScaleUnit: 'leagues', GridCols: 30,
      MarkerStyle: '{"shape":"ring"}',
    })
    w.unmount()
  })

  it('Enter in the name saves', async () => {
    const w = await make()
    await w.find('input[type="text"]').trigger('keydown', { key: 'Enter' })
    expect(w.emitted('save')).toHaveLength(1)
    w.unmount()
  })

  it('blank or impossible fields fall back instead of breaking the map', async () => {
    const w = await make()
    await w.find('input[type="text"]').setValue('   ')
    await nums(w)[0]!.setValue('0')
    await w.find('input[list="map-scale-units"]').setValue(' ')
    await nums(w)[1]!.setValue('1')
    expect(w.find('.bar-label').text()).toMatch(/\?\s+miles/)
    await primary(w).trigger('click')
    expect(saved(w)).toMatchObject({ Name: 'Untitled map', ScaleLength: 10, ScaleUnit: 'miles', GridCols: 2 })
    for (const [typed, want] of [['999', 200], ['7.6', 8], ['', 12]] as const) {
      await nums(w)[1]!.setValue(typed)
      await primary(w).trigger('click')
      expect(saved(w).GridCols, typed).toBe(want)
    }
    w.unmount()
  })

  it('the image, calibrate and compass buttons save first, then hand over', async () => {
    const w = await make({ canImport: true })
    for (const [text, event] of [['Choose image', 'pickImage'], ['Import image', 'importImage'], ['Set from map', 'calibrate'], ['Place the compass', 'placeCompass']] as const) {
      await act(w, text).trigger('click')
      expect(w.emitted(event), event).toHaveLength(1)
    }
    expect(w.emitted('save')).toHaveLength(4)
    w.unmount()
  })

  it('import is offered only where it can be done; a map with an image offers to change it', async () => {
    const w = await make({ map: { ...MAP, PictureId: 'p1' } })
    expect(act(w, 'Import image')).toBeUndefined()
    expect(act(w, 'Change image')).toBeDefined()
    w.unmount()
  })

  it('delete hands over without saving', async () => {
    const w = await make()
    await act(w, 'Delete this map').trigger('click')
    expect(w.emitted('remove')).toHaveLength(1)
    expect(w.emitted('save')).toBeUndefined()
    w.unmount()
  })

  it('Cancel with nothing changed just closes', async () => {
    const w = await make()
    await w.find('[data-cancel]').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })

  it('Cancel after a change asks first; Keep editing stays, Discard closes', async () => {
    const w = await make()
    await w.find('input[type="text"]').setValue('Changed')
    await w.find('[data-cancel]').trigger('click')
    expect(w.emitted('close')).toBeUndefined()
    const confirm = w.findComponent(ConfirmModal)
    confirm.vm.$emit('cancel')
    await flushPromises()
    expect(w.findComponent(ConfirmModal).exists()).toBe(false)
    await w.find('[data-cancel]').trigger('click')
    w.findComponent(ConfirmModal).vm.$emit('confirm')
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })

  it('a change to the marker counts as a change too', async () => {
    const w = await make()
    const marker = w.findComponent(MarkerStylePanel)
    await marker.findAll('.pill.shape')[0]!.trigger('click')
    await w.find('[data-cancel]').trigger('click')
    expect(w.findComponent(ConfirmModal).exists()).toBe(true)
    w.unmount()
  })
})
