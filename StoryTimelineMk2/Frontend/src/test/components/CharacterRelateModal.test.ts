import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: {
    SaveCharacterRelation: vi.fn(), DeleteCharacterRelation: vi.fn(),
    SaveRelationshipType: vi.fn(), DeleteRelationshipType: vi.fn(),
  },
}))

import CharacterRelateModal from '@/components/CharacterRelateModal.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import { BackendAPI, logError } from '@/bridge/api'
import { blankRelation } from '@/utils/characterRelations'
import { DEFAULT_CALENDAR_CONFIG } from '@/utils/timelineLayout'
import type { CharacterItem, CharacterRelationship, LodLevel, RelationshipType } from '@/types/models'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
const who = (Id: string, Name: string, extra: Partial<CharacterItem> = {}) =>
  ({ Id, Name, FirstName: Name, LastName: '', BirthYear: null, Gender: null, Color: null, PortraitPath: null, Race: null, Nicknames: null, Aliases: null, ...extra }) as unknown as CharacterItem
const ANN = who('ann', 'Ann', { BirthYear: 1200, Gender: 'Female' })
const BEN = who('ben', 'Ben', { Race: 'Elf' })
const CAL = who('cal', 'Cal', { Aliases: 'The Grey' })
const TYPES = [
  { Id: 'parent', Name: 'Parent', Type: 'family', AToB: 'parent of', BToA: 'child of', AToBF: 'mother of', AToBM: null, BToAF: null, BToAM: null, OneWay: 0 },
  { Id: 'rival', Name: 'Rival', Type: 'social', AToB: 'rival of', BToA: 'rival of', AToBF: null, AToBM: null, BToAF: null, BToAM: null, OneWay: 0 },
] as RelationshipType[]
const LOD: LodLevel[] = [{ index: 3, formatKey: 'YEARS', stepFraction: 1 } as LodLevel]
const rel = (Id: number, other: string, type = 'rival', over: Partial<CharacterRelationship> = {}): CharacterRelationship =>
  ({ ...blankRelation('ann', 7, type), Id, Character2Id: other, ...over })

async function make(props: Record<string, unknown> = {}) {
  const w = mount(CharacterRelateModal, {
    props: {
      character: ANN, characters: [ANN, BEN, CAL], relations: [], types: TYPES, editing: null, timelineId: 7,
      lodProfile: LOD, monthNames: [], monthLengths: [], seasonNames: [], weekCount: 52, calendarConfig: DEFAULT_CALENDAR_CONFIG,
      ...props,
    },
    attachTo: document.body,
  })
  await flushPromises()
  return w
}
type W = Awaited<ReturnType<typeof make>>
const people = (w: W) => w.findAll('.rm-people li')
const person = (w: W, name: string) => people(w).find(p => p.find('.rm-person-name').text() === name)!
const primary = (w: W) => w.find('[data-primary]')
const savedRel = () => api.SaveCharacterRelation!.mock.calls.at(-1)![0] as CharacterRelationship
const save = async (w: W) => { await primary(w).trigger('click'); await flushPromises() }

beforeEach(() => {
  vi.clearAllMocks()
  document.body.innerHTML = ''
  for (const fn of Object.values(api)) fn.mockResolvedValue({ status: 'ok' })
})

describe('CharacterRelateModal: relations', () => {
  it('offers everyone but the character, and searches name, alias and race', async () => {
    const w = await make({ relations: [rel(1, 'cal')] })
    expect(people(w).map(p => p.find('.rm-person-name').text())).toEqual(['Ben', 'Cal'])
    expect(person(w, 'Cal').find('.rm-person-tag').text()).toBe('related')
    await w.find('.rm-search input').setValue('grey')
    expect(people(w).map(p => p.find('.rm-person-name').text())).toEqual(['Cal'])
    await w.find('.rm-search input').setValue('elf')
    expect(people(w).map(p => p.find('.rm-person-name').text())).toEqual(['Ben'])
    await w.find('.rm-search input').setValue('zzz')
    expect(w.find('.rm-empty').text()).toContain('Nothing matches')
  })

  it('a timeline of one says there is nobody else', async () => {
    const w = await make({ characters: [ANN] })
    expect(w.text()).toContain('There is nobody else in this timeline yet.')
  })

  it('reads the pick both ways, with the gendered word', async () => {
    const w = await make()
    await w.find('.rm-select').setValue('parent')
    await person(w, 'Ben').trigger('click')
    expect(w.find('.rm-reads').text()).toMatch(/Ann is mother of\s+Ben/)
    expect(w.find('.rm-reads em').text()).toContain('Ben is child of Ann')
  })

  it('adds a relation, tells the page, and starts a new one', async () => {
    const w = await make()
    await person(w, 'Ben').trigger('click')
    await w.find('.rm-input').setValue('Met at sea')
    await save(w)
    expect(savedRel()).toMatchObject({ Id: 0, Character1Id: 'ann', Character2Id: 'ben', RelationshipType: 'parent', Notes: 'Met at sea', TimelineId: 7 })
    expect(w.emitted('changed')).toHaveLength(1)
    expect(w.find('.rm-person--picked').exists()).toBe(false)
  })

  it('refuses a relation with nobody on the other end, or no kind, with a reason', async () => {
    const w = await make()
    await save(w)
    expect(w.find('.rm-error').text()).toBe('Pick the other character.')
    const none = await make({ types: [] })
    await person(none, 'Ben').trigger('click')
    await save(none)
    expect(none.find('.rm-error').text()).toBe('Pick what kind of relation this is.')
    expect(api.SaveCharacterRelation).not.toHaveBeenCalled()
  })

  it('swap reverses the pair, and editing keeps the order it was stored in', async () => {
    const stored = rel(4, 'ann', 'parent', { Character1Id: 'ben' })
    const w = await make({ relations: [stored], editing: stored })
    expect(primary(w).text()).toBe('Save changes')
    await person(w, 'Cal').trigger('click')
    await save(w)
    expect(savedRel()).toMatchObject({ Id: 4, Character1Id: 'cal', Character2Id: 'ann' })
    const s = await make()
    await person(s, 'Ben').trigger('click')
    await s.find('[aria-label^="Swap"]').trigger('click')
    await save(s)
    expect(savedRel()).toMatchObject({ Character1Id: 'ben', Character2Id: 'ann' })
  })

  it('a date starts from the birth year, and a cleared one saves as none', async () => {
    const w = await make()
    await person(w, 'Ben').trigger('click')
    const from = w.findAll('.rm-date')[0]!.find('input[type="checkbox"]')
    await from.setValue(true)
    await save(w)
    expect(savedRel()).toMatchObject({ StartYear: 1200, EndYear: null, AbsoluteEnd: null })
    expect(savedRel().AbsoluteStart).not.toBeNull()
    await person(w, 'Ben').trigger('click')
    await save(w)
    expect(savedRel()).toMatchObject({ StartYear: null, AbsoluteStart: null })
  })

  it('the list on the side edits and removes; removing the one being edited starts over', async () => {
    const r = rel(9, 'ben', 'rival', { Notes: 'old grudge' })
    const w = await make({ relations: [r] })
    expect(w.find('.rm-rels li').text()).toContain('Ben')
    await w.find('.rm-rels [aria-label="Edit"]').trigger('click')
    expect(w.find('.rm-rel--editing').exists()).toBe(true)
    expect((w.find('.rm-input').element as HTMLInputElement).value).toBe('old grudge')
    await w.find('.rm-rels [aria-label="Remove"]').trigger('click')
    await flushPromises()
    expect(api.DeleteCharacterRelation).toHaveBeenCalledWith(9)
    expect(primary(w).text()).toBe('Add relation')
    expect(w.emitted('changed')).toHaveLength(1)
  })

  it('a save or delete that fails is logged and said, and the buttons come back', async () => {
    const w = await make({ relations: [rel(9, 'ben')] })
    api.SaveCharacterRelation!.mockResolvedValue({ status: 'error' })
    await person(w, 'Cal').trigger('click')
    await save(w)
    expect(w.find('.rm-error').text()).toContain('Could not save the relation')
    expect(logError).toHaveBeenCalledWith('CharacterRelateModal: Could not save the relation', expect.any(Error))
    expect(primary(w).attributes('disabled')).toBeUndefined()
    api.DeleteCharacterRelation!.mockRejectedValue(new Error('locked'))
    await w.find('.rm-rels [aria-label="Remove"]').trigger('click')
    await flushPromises()
    expect(w.find('.rm-error').text()).toBe('Could not delete the relation: locked')
    expect(w.emitted('changed')).toBeUndefined()
  })
})

describe('CharacterRelateModal: kinds', () => {
  const openKinds = async (w: W) => w.find('.rm-btn--ghost').trigger('click')

  it('lists the kinds; a new one is named, given an id from its name, and saved', async () => {
    const w = await make()
    await openKinds(w)
    expect(w.findAll('.rm-t-name').map(t => t.text())).toEqual(['Parent', 'Rival'])
    expect(primary(w).exists(), 'no relation save on this page').toBe(false)
    await w.findAll('.rm-btn').find(b => b.text().includes('New kind'))!.trigger('click')
    const save = w.findAll('.rm-btn').find(b => b.text().includes('Save kind'))!
    await save.trigger('click')
    expect(w.find('.rm-error').text()).toBe('A kind needs a name.')
    await w.find('.rm-type-form input').setValue('Sworn enemies')
    await save.trigger('click')
    await flushPromises()
    expect(api.SaveRelationshipType).toHaveBeenCalledWith(expect.objectContaining({ Id: expect.stringMatching(/sworn/), Name: 'Sworn enemies' }))
    expect(w.find('.rm-type-form').exists()).toBe(false)
    expect(w.emitted('changed')).toHaveLength(1)
  })

  it('deleting a kind asks first, says how many relations use it, and Keep keeps it', async () => {
    const w = await make({ relations: [rel(1, 'ben', 'rival'), rel(2, 'cal', 'rival')] })
    await openKinds(w)
    await w.findAll('.rm-types [aria-label="Delete"]')[1]!.trigger('click')
    const confirm = w.findComponent(ConfirmModal)
    expect(confirm.props('message')).toContain('2 of this character')
    confirm.vm.$emit('cancel')
    await flushPromises()
    expect(api.DeleteRelationshipType).not.toHaveBeenCalled()
    await w.findAll('.rm-types [aria-label="Delete"]')[0]!.trigger('click')
    expect(w.findComponent(ConfirmModal).props('message')).toContain('Nothing in this character')
    w.findComponent(ConfirmModal).vm.$emit('confirm')
    await flushPromises()
    expect(api.DeleteRelationshipType).toHaveBeenCalledWith('parent')
    expect(w.emitted('changed')).toHaveLength(1)
  })

  it('a kind that cannot be saved is logged and said', async () => {
    const w = await make()
    api.SaveRelationshipType!.mockRejectedValue(new Error('locked'))
    await openKinds(w)
    await w.findAll('.rm-types [aria-label="Edit"]')[0]!.trigger('click')
    await w.findAll('.rm-btn').find(b => b.text().includes('Save kind'))!.trigger('click')
    await flushPromises()
    expect(w.find('.rm-error').text()).toBe('Could not save the kind: locked')
    expect(w.find('.rm-type-form').exists(), 'the draft stays to try again').toBe(true)
  })

  it('Close closes', async () => {
    const w = await make()
    await w.find('[data-cancel]').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
  })
})
