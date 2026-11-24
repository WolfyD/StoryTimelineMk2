import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async () => 'logged'),
  BackendAPI: { GetTimelineCharacters: vi.fn(), SaveCharacterFull: vi.fn(), BulkRelate: vi.fn(), BulkEditPlaces: vi.fn() },
}))
vi.mock('@/utils/timelinePrefs', async (orig) => ({ ...(await orig<object>()), loadSwatches: vi.fn() }))

import ArchiveCastBar from '@/components/ArchiveCastBar.vue'
import ArchivePlaceBar from '@/components/ArchivePlaceBar.vue'
import { BackendAPI, logError } from '@/bridge/api'
import { loadSwatches } from '@/utils/timelinePrefs'
import type { CharacterItem, LocationItem, MapItem, RelationshipType } from '@/types/models'
import type { MapTreeRow } from '@/utils/mapTree'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
const swatches = loadSwatches as ReturnType<typeof vi.fn>
const SW = ['#111111', '#222222']

type W = ReturnType<typeof mount>
const btn = (w: W, text: string) => w.findAll('button').find(b => b.text().trim() === text)!
const primary = (w: W) => w.find('[data-primary]')
const errorText = (w: W) => w.find('.ab-error').text()

beforeEach(() => {
  vi.clearAllMocks()
  swatches.mockResolvedValue(SW)
  api.SaveCharacterFull!.mockResolvedValue({ status: 'ok' })
  api.BulkRelate!.mockResolvedValue(undefined)
  api.BulkEditPlaces!.mockResolvedValue(undefined)
})

// ── Characters ────────────────────────────────────────────────────────────────

const who = (Id: string, extra: Partial<CharacterItem> = {}) =>
  ({ Id, Name: Id, Faction: null, Color: null, Gender: null, BirthYear: 10, DeathYear: null, BirthItemId: null, DeathItemId: null, ShowOnTimeline: true, ...extra }) as unknown as CharacterItem
const ADA = who('Ada', { Faction: 'North' })
const BO = who('Bo', { Faction: 'North' })
const CY = who('Cy', { Faction: ' South ', BirthYear: null })
const TYPES = [
  { Id: 'parent', Name: 'Parent', Type: 'family', AToB: 'parent of', BToA: 'child of' },
  { Id: 'friend', Name: 'Friend', Type: 'social', AToB: 'friend of', BToA: 'friend of' },
] as unknown as RelationshipType[]

function cast(characters = [ADA, BO]) {
  // The save works on fresh copies, so the backend's are separate objects.
  api.GetTimelineCharacters!.mockResolvedValue([ADA, BO, CY].map(c => ({ ...c })))
  return mount(ArchiveCastBar, { props: { timelineId: 4, characters, cast: [ADA, BO, CY], types: TYPES } })
}
const savedChars = () => api.SaveCharacterFull!.mock.calls.map(c => c[0] as CharacterItem)

describe('ArchiveCastBar', () => {
  it('counts the ticked; Trash and Clear hand over', async () => {
    const w = cast()
    expect(w.find('.ab-count').text()).toBe('2 selected')
    await btn(w, 'Trash').trigger('click')
    await w.find('[aria-label="Clear the selection"]').trigger('click')
    expect(w.emitted('trash')).toHaveLength(1)
    expect(w.emitted('clear')).toHaveLength(1)
  })

  it('Faction opens on what they share, offers every faction, and saves each on a fresh copy', async () => {
    const w = cast()
    await btn(w, 'Faction').trigger('click')
    expect((w.find('input[type="text"]').element as HTMLInputElement).value).toBe('North')
    expect(w.findAll('datalist option').map(o => o.attributes('value'))).toEqual(['North', 'South'])
    await w.find('input[type="text"]').setValue(' West ')
    await primary(w).trigger('click')
    await flushPromises()
    expect(savedChars().map(c => [c.Id, c.Faction])).toEqual([['Ada', 'West'], ['Bo', 'West']])
    expect(savedChars()[0]).not.toBe(ADA)
    expect(api.GetTimelineCharacters).toHaveBeenCalledWith(4)
    expect(w.emitted('saved')).toHaveLength(1)
    expect(w.findComponent({ name: 'BaseModal' }).exists()).toBe(false)
  })

  it('mixed factions open blank, which cannot be applied; No faction clears them', async () => {
    const w = cast([ADA, CY])
    await btn(w, 'Faction').trigger('click')
    expect((w.find('input[type="text"]').element as HTMLInputElement).value).toBe('')
    expect(primary(w).attributes('disabled')).toBeDefined()
    await btn(w, 'No faction').trigger('click')
    await flushPromises()
    expect(savedChars().map(c => c.Faction)).toEqual([null, null])
  })

  it('a save refused part-way says how far it got, is logged, and still tells the tab', async () => {
    api.SaveCharacterFull!.mockResolvedValueOnce({ status: 'ok' }).mockResolvedValueOnce({ status: 'error' })
    const w = cast()
    await btn(w, 'Faction').trigger('click')
    await primary(w).trigger('click')
    await flushPromises()
    expect(errorText(w)).toBe('Stopped after 1 of 2: Bo was not saved.')
    expect(logError).toHaveBeenCalledWith('ArchiveCastBar: Stopped after 1 of 2', expect.any(Error))
    expect(w.emitted('saved')).toHaveLength(1)
    expect(primary(w).attributes('disabled'), 'the buttons come back').toBeUndefined()
  })

  it('someone gone from the timeline stops it before anything is written', async () => {
    const w = cast([who('Gone', { Faction: 'North' })])
    await btn(w, 'Faction').trigger('click')
    await primary(w).trigger('click')
    await flushPromises()
    expect(errorText(w)).toBe('Nothing was changed: Gone is no longer in this timeline.')
    expect(api.SaveCharacterFull).not.toHaveBeenCalled()
    expect(w.emitted('saved')).toBeUndefined()
  })

  it('Colour offers the timeline swatches and paints each of them', async () => {
    const w = cast()
    await btn(w, 'Colour').trigger('click')
    await flushPromises()
    expect(w.findAll('.ab-swatch').map(s => s.attributes('aria-label'))).toEqual(SW)
    await w.findAll('.ab-swatch')[1]!.trigger('click')
    expect(w.find('.ab-swatch--on').attributes('aria-label')).toBe('#222222')
    await primary(w).trigger('click')
    await flushPromises()
    expect(savedChars().map(c => c.Color)).toEqual(['#222222', '#222222'])
  })

  it('swatches that cannot be read are said, and the colour can still be picked', async () => {
    swatches.mockRejectedValue(new Error('locked'))
    const w = cast()
    await btn(w, 'Colour').trigger('click')
    await flushPromises()
    expect(errorText(w)).toBe('Could not read the colour swatches: locked')
    expect(w.findAll('.ab-swatch').length).toBeGreaterThan(0)
  })

  it('Show on timeline warns about the undated, and shows only those with a date', async () => {
    const w = cast([ADA, CY])
    await btn(w, 'Show on timeline').trigger('click')
    expect(w.find('.ab-hint--warn').text()).toContain('1 of them have no birth or death date')
    await primary(w).trigger('click')
    await flushPromises()
    expect(savedChars().map(c => [c.Id, c.ShowOnTimeline])).toEqual([['Ada', true], ['Cy', false]])
    const all = cast([CY])
    await btn(all, 'Show on timeline').trigger('click')
    expect(all.find('.ab-hint--warn').text()).toContain('None of them has a birth or death date')
  })

  it('Hide from timeline hides them all', async () => {
    const w = cast()
    await btn(w, 'Show on timeline').trigger('click')
    await btn(w, 'Hide from timeline').trigger('click')
    await flushPromises()
    expect(savedChars().map(c => c.ShowOnTimeline)).toEqual([false, false])
  })

  it('Relation starts on Parent, reads both ways, and sends one call for all of them', async () => {
    const w = cast()
    await btn(w, 'Relation').trigger('click')
    const [kind, of] = w.findAll('select')
    expect((kind!.element as HTMLSelectElement).value).toBe('parent')
    expect(primary(w).attributes('disabled'), 'nobody picked yet').toBeDefined()
    await of!.setValue('Cy')
    expect(w.find('.ab-hint').text()).toMatch(/child of\s+Cy · Cy is parent of each of them/)
    await w.find('[aria-label="Swap the two ends"]').trigger('click')
    await w.find('.ab-check input').setValue(true)
    await primary(w).trigger('click')
    await flushPromises()
    expect(api.BulkRelate).toHaveBeenCalledWith({
      ids: ['Ada', 'Bo'], otherId: 'Cy', relationshipType: 'parent', tickedFirst: true,
      relationshipModifier: null, relationshipDegree: null, replace: true, timelineId: 4,
    })
    expect(w.emitted('saved')).toHaveLength(1)
  })

  it('a kind that reads the same both ways has no swap; picking a ticked one warns it is left out', async () => {
    const w = cast()
    await btn(w, 'Relation').trigger('click')
    await w.findAll('select')[0]!.setValue('friend')
    expect(w.find('[aria-label="Swap the two ends"]').exists()).toBe(false)
    await w.findAll('select')[1]!.setValue('Bo')
    expect(w.find('.ab-hint--warn').text()).toBe('Bo is ticked too, and is left out.')
  })

  it('a relation refused is said and logged; nothing is told', async () => {
    api.BulkRelate!.mockRejectedValue(new Error('locked'))
    const w = cast()
    await btn(w, 'Relation').trigger('click')
    await w.findAll('select')[1]!.setValue('Cy')
    await primary(w).trigger('click')
    await flushPromises()
    expect(errorText(w)).toBe('The relations were not changed: locked')
    expect(w.emitted('saved')).toBeUndefined()
  })

  it('cannot be closed while a save is on its way', async () => {
    let release!: (v: unknown) => void
    api.SaveCharacterFull!.mockImplementation(() => new Promise(r => { release = r }))
    const w = cast([ADA])
    await btn(w, 'Faction').trigger('click')
    await primary(w).trigger('click')
    await flushPromises()
    expect(w.find('[data-cancel]').attributes('disabled')).toBeDefined()
    w.findComponent({ name: 'BaseModal' }).vm.$emit('close')
    await flushPromises()
    expect(w.findComponent({ name: 'BaseModal' }).exists()).toBe(true)
    release({ status: 'ok' })
    await flushPromises()
    expect(w.findComponent({ name: 'BaseModal' }).exists()).toBe(false)
  })
})

// ── Places ────────────────────────────────────────────────────────────────────

const pin = (Id: string, MapId: string, extra: Partial<LocationItem> = {}) =>
  ({ Id, MapId, Name: Id, ChildMapId: null, Color: null, ...extra }) as LocationItem
const KEEP = pin('keep', 'realm', { ChildMapId: 'town', Color: '#123456' })
const FORD = pin('ford', 'realm', { Color: '#123456' })
const GATE = pin('gate', 'town')
const MAPS = [
  { Id: 'realm', Name: 'Realm', Locations: [KEEP, FORD] },
  { Id: 'town', Name: 'Town', Locations: [GATE] },
  { Id: 'sea', Name: 'Sea', Locations: [] },
] as unknown as MapItem[]
const row = (map: string, loc?: LocationItem) => ({ key: loc?.Id ?? map, map: MAPS.find(m => m.Id === map)!, loc, depth: 0 }) as MapTreeRow
const places = (rows: MapTreeRow[]) => mount(ArchivePlaceBar, { props: { timelineId: 4, rows, maps: MAPS } })

describe('ArchivePlaceBar', () => {
  it('a map alone has no pin to colour or reset', () => {
    const w = places([row('sea')])
    expect(btn(w, 'Pin colour').attributes('disabled')).toBeDefined()
    expect(btn(w, 'Reset look').attributes('disabled')).toBeDefined()
    expect(btn(w, 'Move under…').attributes('disabled')).toBeUndefined()
  })

  it('Pin colour opens on the colour they share, and sends it for the pins only', async () => {
    const w = places([row('realm', KEEP), row('realm', FORD), row('sea')])
    await btn(w, 'Pin colour').trigger('click')
    await flushPromises()
    expect((w.find('input[type="color"]').element as HTMLInputElement).value).toBe('#123456')
    expect(w.find('.ab-hint--warn').text()).toBe('One top-level map has no pin of its own and is left alone.')
    expect(primary(w).text()).toBe('Apply to 2 places')
    await primary(w).trigger('click')
    await flushPromises()
    expect(api.BulkEditPlaces).toHaveBeenCalledWith({ ids: ['keep', 'ford'], color: '#123456' })
    expect(w.emitted('saved')).toHaveLength(1)
  })

  it('No colour sends an empty one; Reset look sends the reset', async () => {
    const w = places([row('realm', FORD)])
    await btn(w, 'Pin colour').trigger('click')
    await btn(w, 'No colour').trigger('click')
    await flushPromises()
    expect(api.BulkEditPlaces).toHaveBeenLastCalledWith({ ids: ['ford'], color: '' })
    await btn(w, 'Reset look').trigger('click')
    await primary(w).trigger('click')
    await flushPromises()
    expect(api.BulkEditPlaces).toHaveBeenLastCalledWith({ ids: ['ford'], resetLook: true })
  })

  it('Move lists every map by its way down, and nothing inside what is ticked', async () => {
    const w = places([row('realm', KEEP), row('sea')])
    await btn(w, 'Move under…').trigger('click')
    const opts = w.findAll('select option').slice(1)
    expect(opts.map(o => [o.text(), o.attributes('disabled') !== undefined])).toEqual([
      ['Realm', false], ['Realm › Town — inside what is ticked', true], ['Sea — inside what is ticked', true],
    ])
    expect(primary(w).attributes('disabled')).toBeDefined()
    await w.find('select').setValue('realm')
    expect(w.find('.ab-hint').text()).toContain('A top-level map gets a door')
    await primary(w).trigger('click')
    await flushPromises()
    expect(api.BulkEditPlaces).toHaveBeenCalledWith({ ids: ['keep'], mapIds: ['sea'], moveTo: 'realm' })
  })

  it('a change refused is said and logged; the dialog stays', async () => {
    api.BulkEditPlaces!.mockRejectedValue(new Error('would loop'))
    const w = places([row('realm', FORD)])
    await btn(w, 'Reset look').trigger('click')
    await primary(w).trigger('click')
    await flushPromises()
    expect(errorText(w)).toBe('Nothing was changed: would loop')
    expect(logError).toHaveBeenCalledWith('ArchivePlaceBar: Nothing was changed', expect.any(Error))
    expect(w.emitted('saved')).toBeUndefined()
    expect(primary(w).exists()).toBe(true)
  })

  it('swatches that cannot be read are said', async () => {
    swatches.mockRejectedValue(new Error('locked'))
    const w = places([row('realm', FORD)])
    await btn(w, 'Pin colour').trigger('click')
    await flushPromises()
    expect(errorText(w)).toBe('Could not read the colour swatches: locked')
  })
})
