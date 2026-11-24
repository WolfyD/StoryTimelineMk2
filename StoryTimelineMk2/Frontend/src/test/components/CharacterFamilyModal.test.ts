import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: { GetCharacterRelations: vi.fn(), SaveCharacterRelation: vi.fn() },
}))

import CharacterFamilyModal from '@/components/CharacterFamilyModal.vue'
import { BackendAPI, logError } from '@/bridge/api'
import type { CharacterItem, CharacterRelationship, RelationshipType } from '@/types/models'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
const who = (Id: string, Name: string, BirthYear: number | null, LastName = 'Stark') =>
  ({ Id, Name, FirstName: Name, LastName, BirthYear, Gender: null, Color: null, PortraitPath: null }) as unknown as CharacterItem
const NED = who('ned', 'Ned', 260)
const ARYA = who('arya', 'Arya', 289)
const SANSA = who('sansa', 'Sansa', 286)
const CAST = [NED, ARYA, SANSA, who('jon', 'Jon', 283, 'Snow')]
const TYPES = [
  { Id: 'parent', Name: 'Parent', Type: 'family', AToB: 'parent of', BToA: 'child of' },
  { Id: 'sibling', Name: 'Sibling', Type: 'family', AToB: 'sibling of', BToA: 'sibling of' },
  { Id: 'friend', Name: 'Friend', Type: 'social', AToB: 'friend of', BToA: 'friend of' },
] as unknown as RelationshipType[]

async function make() {
  const w = mount(CharacterFamilyModal, { props: { character: NED, characters: CAST, types: TYPES, timelineId: 7 } })
  await flushPromises()
  return w
}
type W = Awaited<ReturnType<typeof make>>
const rows = (w: W) => w.findAll('.fm-rows li')
const primary = (w: W) => w.find('[data-primary]')
const savedPairs = () => api.SaveCharacterRelation!.mock.calls.map(c => {
  const r = c[0] as CharacterRelationship
  return `${r.Character1Id} ${r.RelationshipType} ${r.Character2Id}`
})

beforeEach(() => {
  vi.clearAllMocks()
  api.GetCharacterRelations!.mockResolvedValue({ Relations: [] })
  api.SaveCharacterRelation!.mockResolvedValue({ status: 'ok' })
})

describe('CharacterFamilyModal', () => {
  it('pairs up everyone with the last name, guessing the kind from the birth years', async () => {
    const w = await make()
    expect(w.find('.fm-lead').text()).toContain('3 characters share the name Stark')
    expect(rows(w).map(r => r.findAll('.fm-who b').map(b => b.text()).join(' > ') + ' ' + (r.find('select').element as HTMLSelectElement).value))
      .toEqual(['Ned > Arya parent', 'Ned > Sansa parent', 'Arya > Sansa sibling'])
    expect(primary(w).text()).toBe('Add 3 relations')
    expect(api.GetCharacterRelations).toHaveBeenCalledTimes(3)
  })

  it('a pair already related is listed but unticked', async () => {
    api.GetCharacterRelations!.mockImplementation(async (id: string) =>
      ({ Relations: id === 'arya' ? [{ Character1Id: 'sansa', Character2Id: 'arya' }] : [] }))
    const w = await make()
    const last = rows(w)[2]!
    expect(last.find('.fm-tag').text()).toBe('already related')
    expect((last.find('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false)
    expect(primary(w).text()).toBe('Add 2 relations')
  })

  it('saves the ticked rows as they read now: re-kinded, swapped, unticked', async () => {
    const w = await make()
    await rows(w)[0]!.find('input[type="checkbox"]').setValue(false)
    await rows(w)[1]!.find('select').setValue('friend')
    await rows(w)[2]!.find('.fm-icon').trigger('click')
    await primary(w).trigger('click')
    await flushPromises()
    expect(savedPairs()).toEqual(['ned friend sansa', 'sansa sibling arya'])
    expect((api.SaveCharacterRelation!.mock.calls[0]![0] as CharacterRelationship).TimelineId).toBe(7)
    expect(w.emitted('changed')).toHaveLength(1)
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('with nothing ticked there is nothing to add', async () => {
    const w = await make()
    for (const r of rows(w)) await r.find('input[type="checkbox"]').setValue(false)
    expect(primary(w).attributes('disabled')).toBeDefined()
  })

  it('a refused save stops, says so and is logged; trying again does not write the saved ones twice', async () => {
    const w = await make()
    api.SaveCharacterRelation!
      .mockResolvedValueOnce({ status: 'ok' })
      .mockResolvedValueOnce({ status: 'error' })
    await primary(w).trigger('click')
    await flushPromises()
    expect(w.find('.fm-error').text()).toContain('Could not add the relations')
    expect(logError).toHaveBeenCalledWith('CharacterFamilyModal: Family relations save failed', expect.any(Error))
    expect(w.emitted('close')).toBeUndefined()
    expect(w.emitted('changed'), 'the one that was saved is shown behind').toHaveLength(1)
    await primary(w).trigger('click')
    await flushPromises()
    expect(savedPairs()).toEqual(['ned parent arya', 'ned parent sansa', 'ned parent sansa', 'arya sibling sansa'])
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('relations that cannot be checked are logged and said', async () => {
    api.GetCharacterRelations!.mockRejectedValue(new Error('db locked'))
    const w = await make()
    expect(w.find('.fm-error').text()).toContain('db locked')
    expect(w.find('.fm-empty').exists(), 'not "nothing left to suggest"').toBe(false)
    expect(logError).toHaveBeenCalledWith('CharacterFamilyModal: Family suggestion load failed', expect.any(Error))
  })

  it('Cancel closes without saving', async () => {
    const w = await make()
    await w.find('[data-cancel]').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
    expect(api.SaveCharacterRelation).not.toHaveBeenCalled()
  })
})
