import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: { GetSystemFonts: vi.fn(async () => ['Arial']) },
}))

import EditPlaceModal from '@/components/EditPlaceModal.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import MarkerStylePanel from '@/components/MarkerStylePanel.vue'
import type { LocationItem, MapItem } from '@/types/models'

const MAPS = [
  { Id: 'm1', Name: 'The world', MarkerStyle: '{"shape":"ring","size":20}' },
  { Id: 'm2', Name: 'Ashvale' },
  { Id: 'm3', Name: 'The sea' },
] as unknown as MapItem[]
const PIN = { Id: 'l1', MapId: 'm1', ChildMapId: null, Name: 'Ashvale', Description: null, Color: null, MarkerStyle: null } as unknown as LocationItem

async function make(pin: Partial<LocationItem> = {}) {
  const w = mount(EditPlaceModal, { props: { pin: { ...PIN, ...pin }, maps: MAPS, currentMapId: 'm1' }, attachTo: document.body })
  await flushPromises()
  return w
}
type W = Awaited<ReturnType<typeof make>>
const saved = (w: W) => w.emitted('save')!.at(-1)![0] as Partial<LocationItem>
const act = (w: W, text: string) => w.findAll('.act').find(b => b.text().includes(text))
const select = (w: W) => w.find('.field--grow select')

beforeEach(() => { vi.clearAllMocks(); document.body.innerHTML = '' })

describe('EditPlaceModal', () => {
  it('opens on the place, focused; opens into any map but its own', async () => {
    const w = await make()
    const name = w.find('input[type="text"]').element as HTMLInputElement
    expect(name.value).toBe('Ashvale')
    expect(document.activeElement).toBe(name)
    expect(select(w).findAll('option').map(o => o.text())).toEqual(['— nothing —', 'Ashvale', 'The sea'])
    expect((w.find('input[type="color"]').element as HTMLInputElement).value).toBe('#f59e0b')
    w.unmount()
  })

  it('saving an untouched place records nothing of the look: it keeps following the map', async () => {
    const w = await make()
    await w.find('[data-primary]').trigger('click')
    expect(saved(w)).toEqual({ Name: 'Ashvale', Description: '', Color: '#f59e0b', ChildMapId: null, MarkerStyle: null })
    w.unmount()
  })

  it('saves what was typed, and only the marker fields that differ from the map', async () => {
    const w = await make()
    await w.find('input[type="text"]').setValue('  Ashvale Keep ')
    await w.find('textarea').setValue('A keep')
    await w.find('input[type="color"]').setValue('#00ff00')
    await select(w).setValue('m3')
    await w.findComponent(MarkerStylePanel).findAll('.pill.shape')[0]!.trigger('click')
    await w.find('[data-primary]').trigger('click')
    expect(saved(w)).toEqual({ Name: 'Ashvale Keep', Description: 'A keep', Color: '#00ff00', ChildMapId: 'm3', MarkerStyle: '{"shape":"dot"}' })
    w.unmount()
  })

  it('a blank name saves as "New place"; Enter saves', async () => {
    const w = await make()
    await w.find('input[type="text"]').setValue('  ')
    await w.find('input[type="text"]').trigger('keydown', { key: 'Enter' })
    expect(saved(w).Name).toBe('New place')
    w.unmount()
  })

  it('the footprint is offered only for a place that opens into a map', async () => {
    const w = await make()
    expect(act(w, 'footprint')).toBeUndefined()
    await select(w).setValue('m2')
    expect(act(w, 'footprint')).toBeDefined()
    w.unmount()
  })

  it('move, label and footprint save first, then hand over', async () => {
    const w = await make({ ChildMapId: 'm2' })
    for (const [text, event] of [['Move on the map', 'movePin'], ['Set label design', 'designLabel'], ['footprint', 'setFootprint']] as const) {
      await act(w, text)!.trigger('click')
      expect(w.emitted(event), event).toHaveLength(1)
    }
    expect(w.emitted('save')).toHaveLength(3)
    expect(saved(w).ChildMapId).toBe('m2')
    w.unmount()
  })

  it('Cancel with nothing changed closes; after a change it asks, and Discard closes', async () => {
    const w = await make()
    await w.find('[data-cancel]').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
    await w.find('textarea').setValue('changed')
    await w.find('[data-cancel]').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
    w.findComponent(ConfirmModal).vm.$emit('cancel')
    await flushPromises()
    expect(w.findComponent(ConfirmModal).exists()).toBe(false)
    await w.find('[data-cancel]').trigger('click')
    w.findComponent(ConfirmModal).vm.$emit('confirm')
    expect(w.emitted('close')).toHaveLength(2)
    w.unmount()
  })
})
