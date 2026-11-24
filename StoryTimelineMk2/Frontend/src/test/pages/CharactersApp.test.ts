import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  BackendAPI: {
    GetTimelineCharacters: vi.fn(),
    GetTimelineCalendar: vi.fn().mockResolvedValue(null),
    GetCharacterAppearances: vi.fn().mockResolvedValue([]),
    GetCharacterRelations: vi.fn().mockResolvedValue({ Relations: [], Types: [] }),
    DeleteCharacter: vi.fn().mockResolvedValue({ status: 'ok' }),
    SaveCharacterFull: vi.fn(),
    OpenCharacterTimeline: vi.fn(),
    OpenFamilyTreeWindow: vi.fn(),
    OpenAddEditItemWindow: vi.fn(),
    FocusTimelineItem: vi.fn(),
    SetCharacterPortrait: vi.fn(),
    LinkImageToItem: vi.fn(),
    GetAppConfig: vi.fn().mockResolvedValue({ themeInitialized: true }),
    onHostMessage: vi.fn(() => () => {}),
  },
  IS_BROWSER_HOST: false,
  logError: vi.fn(),
}))

vi.mock('@/components/WindowTitleBar.vue', () => ({
  default: {
    name: 'WindowTitleBar',
    template: '<div class="title-bar-stub"></div>',
    props: ['title', 'subtitle', 'showMaximize'],
  },
}))

vi.mock('@/components/LodDateInput.vue', () => ({
  default: {
    name: 'LodDateInput',
    template: '<div class="lod-date-input-stub"></div>',
    props: ['label', 'lodIndex', 'lodProfile', 'monthNames', 'monthLengths', 'seasonNames', 'weekCount', 'year', 'subtick'],
    emits: ['update:year', 'update:subtick'],
  },
}))

// The relate dialog itself has its own tests; here it only has to prove the bar reached it.
vi.mock('@/components/CharacterRelateModal.vue', () => ({
  default: {
    name: 'CharacterRelateModal',
    template: '<div class="relate-modal-stub"></div>',
    props: ['character', 'characters', 'relations', 'types', 'editing', 'timelineId',
      'lodProfile', 'monthNames', 'monthLengths', 'seasonNames', 'weekCount', 'calendarConfig'],
    emits: ['close', 'changed'],
  },
}))

import CharactersApp from '@/pages/CharactersApp.vue'
import { BackendAPI, logError } from '@/bridge/api'
import { blankCharacter } from '@/utils/characterItems'

function cast() {
  return [
    { ...blankCharacter(1), Id: 'arin', Name: 'Arin', FirstName: 'Arin' },
    { ...blankCharacter(1), Id: 'bel', Name: 'Bel', FirstName: 'Bel' },
  ]
}

/** The window with the first character open — every button in the bar acts on that one. */
async function openFirst() {
  history.replaceState(null, '', '?timelineId=1')
  const wrapper = mount(CharactersApp)
  await flushPromises()
  await wrapper.findAll('.ch-row')[0]!.trigger('click')
  await flushPromises()
  return wrapper
}

const barButtons = (w: ReturnType<typeof mount>) =>
  w.findAll('.ch-bar button').map(b => b.text())

describe('CharactersApp bottom bar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(BackendAPI.GetTimelineCharacters as ReturnType<typeof vi.fn>).mockResolvedValue(cast())
    ;(BackendAPI.GetCharacterRelations as ReturnType<typeof vi.fn>).mockResolvedValue({ Relations: [], Types: [] })
    ;(BackendAPI.GetCharacterAppearances as ReturnType<typeof vi.fn>).mockResolvedValue([])
  })

  it('holds the four actions, and only once a character is open', async () => {
    history.replaceState(null, '', '?timelineId=1')
    const wrapper = mount(CharactersApp)
    await flushPromises()
    expect(wrapper.find('.ch-bar').exists()).toBe(false)

    await wrapper.findAll('.ch-row')[0]!.trigger('click')
    await flushPromises()
    expect(barButtons(wrapper)).toEqual(['Save', 'Delete', 'Relate', 'Their timeline', 'Family tree'])
    // Inside the form's pane, not across the window — it acts on the open character, not the list.
    expect(wrapper.find('.ch-pane > .ch-bar').exists()).toBe(true)
    // Red standing, not only under the pointer.
    expect(wrapper.find('.ch-bar .ch-btn--danger').text()).toBe('Delete')
  })

  it('asks in the app’s own dialog before deleting, and Keep means keep', async () => {
    const wrapper = await openFirst()
    await wrapper.find('.ch-bar .ch-btn--danger').trigger('click')

    expect(wrapper.text()).toContain('Delete Arin?')
    expect(BackendAPI.DeleteCharacter).not.toHaveBeenCalled()

    await wrapper.find('[data-cancel]').trigger('click')
    expect(BackendAPI.DeleteCharacter).not.toHaveBeenCalled()
    // Still the same character open, dialog gone.
    expect((wrapper.find('.ch-grid input').element as HTMLInputElement).value).toBe('Arin')
    expect(wrapper.text()).not.toContain('Delete Arin?')
  })

  it('deletes once the dialog is confirmed', async () => {
    const wrapper = await openFirst()
    await wrapper.find('.ch-bar .ch-btn--danger').trigger('click')
    await wrapper.find('[data-primary]').trigger('click')
    await flushPromises()

    expect(BackendAPI.DeleteCharacter).toHaveBeenCalledWith('arin')
  })

  it('a new character is discarded outright — nothing is saved to warn about', async () => {
    const wrapper = await openFirst()
    await wrapper.find('.ch-list-head .ch-btn--primary').trigger('click')
    await flushPromises()

    expect(wrapper.find('.ch-bar .ch-btn--danger').text()).toBe('Discard')
    await wrapper.find('.ch-bar .ch-btn--danger').trigger('click')
    expect(wrapper.text()).not.toContain('Their portrait')
    expect(BackendAPI.DeleteCharacter).not.toHaveBeenCalled()
    expect(wrapper.find('.ch-bar').exists()).toBe(false)
  })

  it('Relate opens the relations dialog the panel owns', async () => {
    const wrapper = await openFirst()
    expect(wrapper.find('.relate-modal-stub').exists()).toBe(false)

    await wrapper.findAll('.ch-bar button')[2]!.trigger('click')
    expect(wrapper.find('.relate-modal-stub').exists()).toBe(true)
  })

  it('Relate is dead until there is somebody else to tie them to', async () => {
    ;(BackendAPI.GetTimelineCharacters as ReturnType<typeof vi.fn>)
      .mockResolvedValue([{ ...blankCharacter(1), Id: 'arin', Name: 'Arin', FirstName: 'Arin' }])
    const wrapper = await openFirst()

    expect(wrapper.findAll('.ch-bar button')[2]!.attributes('disabled')).toBeDefined()
  })

  it('Their timeline asks the host for the one character’s timeline', async () => {
    const wrapper = await openFirst()
    await wrapper.findAll('.ch-bar button')[3]!.trigger('click')

    expect(BackendAPI.OpenCharacterTimeline).toHaveBeenCalledWith(1, 'arin')
  })
})

describe('CharactersApp save', () => {
  const ok = (over: Record<string, unknown> = {}) => ({
    status: 'ok',
    character: { ...blankCharacter(1), Id: 'arin', Name: 'Arin', FirstName: 'Arin', ...over },
  })
  const save = (w: ReturnType<typeof mount>) => w.findAll('.ch-bar button')[0]!.trigger('click')
  const callsTo = () => (BackendAPI.SaveCharacterFull as ReturnType<typeof vi.fn>).mock.calls

  beforeEach(() => {
    vi.clearAllMocks()
    ;(BackendAPI.GetCharacterRelations as ReturnType<typeof vi.fn>).mockResolvedValue({ Relations: [], Types: [] })
    ;(BackendAPI.GetCharacterAppearances as ReturnType<typeof vi.fn>).mockResolvedValue([])
    ;(BackendAPI.SaveCharacterFull as ReturnType<typeof vi.fn>).mockResolvedValue(ok())
  })

  it('sends the character and the items it generates as one call', async () => {
    ;(BackendAPI.GetTimelineCharacters as ReturnType<typeof vi.fn>).mockResolvedValue([
      { ...blankCharacter(1), Id: 'arin', Name: 'Arin', FirstName: 'Arin',
        ShowOnTimeline: true, BirthYear: 10 },
    ])
    const wrapper = await openFirst()
    await save(wrapper)
    await flushPromises()

    const [character, dropped, birthItem, deathItem] = callsTo()[0]!
    expect(character.Id).toBe('arin')
    expect(dropped).toEqual([])
    // Planned before the call, so one write stores the id rather than a save and a re-save.
    expect(birthItem).toMatchObject({ Id: character.BirthItemId, TypeId: 7, Year: 10 })
    expect(deathItem).toBeNull()                       // no death year — nothing to generate
    expect(wrapper.text()).not.toContain('Save failed')
  })

  it('leaves the draft alone when the save fails, so the retry still drops the same item', async () => {
    // The birth date has been cleared, but the item it made is still owned: this save deletes it.
    ;(BackendAPI.GetTimelineCharacters as ReturnType<typeof vi.fn>).mockResolvedValue([
      { ...blankCharacter(1), Id: 'arin', Name: 'Arin', FirstName: 'Arin',
        ShowOnTimeline: false, BirthYear: null, BirthItemId: 'old-birth' },
    ])
    const wrapper = await openFirst()
    ;(BackendAPI.SaveCharacterFull as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error('the bridge is down'))

    await save(wrapper)
    await flushPromises()
    expect(wrapper.text()).toContain('Save failed')
    expect(callsTo()[0]![1]).toEqual(['old-birth'])

    await save(wrapper)
    await flushPromises()
    // The planning ran on a copy, so the failed attempt did not clear the id off the draft.
    expect(callsTo()[1]![1]).toEqual(['old-birth'])
  })
})

describe('CharactersApp — the list, the form, every failure', () => {
  type Fn = ReturnType<typeof vi.fn>
  const api = BackendAPI as unknown as Record<string, Fn>
  /** Every host listener this window registered, told the same thing. */
  const hostSay = (action: string, payload: unknown) =>
    api.onHostMessage!.mock.calls.forEach(([cb]) => (cb as (m: unknown) => void)({ action, payload }))

  const CAST = () => [
    { ...blankCharacter(1), Id: 'arin', Name: 'Arin', FirstName: 'Arin', Race: 'Elf',
      Faction: ' Night Watch ', Nicknames: 'Ari' },
    { ...blankCharacter(1), Id: 'bel', Name: 'Bel', FirstName: 'Bel', DeathYear: 40,
      Faction: 'Crows', PortraitPath: 'C:/p/bel.png', Color: '#ff0000' },
    { ...blankCharacter(1), Id: 'cal', Name: 'Cal Vey', FirstName: 'Cal', LastName: 'Vey',
      Aliases: 'The Grey', Faction: 'Night Watch', State: 'missing' },
  ]

  async function at(query = '?timelineId=1') {
    history.replaceState(null, '', query)
    const w = mount(CharactersApp)
    await flushPromises()
    return w
  }
  const rows = (w: ReturnType<typeof mount>) => w.findAll('.ch-row')
  const open = async (w: ReturnType<typeof mount>, i: number) => { await rows(w)[i]!.trigger('click'); await flushPromises() }
  const field = (w: ReturnType<typeof mount>, label: string) =>
    w.findAll('.ch-field').find(f => f.find('span').text() === label)!.find('input, textarea')
  const bar = (w: ReturnType<typeof mount>, text: string) =>
    w.findAll('.ch-bar button').find(b => b.text().includes(text))!
  const dateBox = (w: ReturnType<typeof mount>, i: number) => w.findAll('.ch-date-block input[type="checkbox"]')[i]!
  const timelineBox = (w: ReturnType<typeof mount>) => w.findAll('.ch-check--timeline input')[0]!

  beforeEach(() => {
    vi.clearAllMocks()
    api.GetTimelineCharacters!.mockResolvedValue(CAST())
    api.GetTimelineCalendar!.mockResolvedValue(null)
    api.GetCharacterRelations!.mockResolvedValue({ Relations: [], Types: [] })
    api.GetCharacterAppearances!.mockResolvedValue([])
    api.SaveCharacterFull!.mockResolvedValue({ status: 'ok', character: {} })
    api.DeleteCharacter!.mockResolvedValue({ status: 'ok' })
    api.SetCharacterPortrait!.mockResolvedValue({ status: 'ok' })
    api.LinkImageToItem!.mockResolvedValue({ status: 'ok' })
    api.FocusTimelineItem!.mockResolvedValue(undefined)
    api.OpenFamilyTreeWindow!.mockResolvedValue(undefined)
    api.onHostMessage!.mockImplementation(() => () => {})
  })

  // ── Loading ────────────────────────────────────────────────────────────────
  it('says Loading until both reads are back, then counts the cast in the title', async () => {
    let done!: (v: unknown) => void
    api.GetTimelineCharacters!.mockReturnValueOnce(new Promise(r => { done = r }))
    history.replaceState(null, '', '?timelineId=1')
    const w = mount(CharactersApp)
    await flushPromises()
    expect(w.text()).toContain('Loading…')
    done(CAST())
    await flushPromises()
    expect(w.text()).not.toContain('Loading…')
    expect(api.GetTimelineCharacters).toHaveBeenCalledWith(1)
    expect(api.GetTimelineCalendar).toHaveBeenCalledWith(1)
    expect(w.findComponent({ name: 'WindowTitleBar' }).props('subtitle')).toBe('3')
    expect(w.text()).toContain('Pick a character, or add a new one.')
  })

  it('a failed load is said in the window, not only logged', async () => {
    api.GetTimelineCharacters!.mockRejectedValueOnce(new Error('disk gone'))
    const w = await at()
    expect(w.find('.ch-error').text()).toBe('Failed to load: disk gone')
    expect(logError).toHaveBeenCalledWith('CharactersApp: Failed to load', expect.any(Error))
    expect(w.text()).not.toContain('Loading…')
  })

  it('a pre-warmed window waits for the host to say which timeline, then opens on it', async () => {
    const w = await at('/')
    expect(api.GetTimelineCharacters).not.toHaveBeenCalled()
    expect(w.text()).toContain('Loading…')

    hostSay('SomethingElse', {})
    await flushPromises()
    expect(api.GetTimelineCharacters).not.toHaveBeenCalled()

    hostSay('SetCharactersContext', { timelineId: 4, characterId: 'bel' })
    await flushPromises()
    expect(api.GetTimelineCharacters).toHaveBeenCalledWith(4)
    expect(window.location.search).toBe('?timelineId=4&characterId=bel')
    expect((field(w, 'First name').element as HTMLInputElement).value).toBe('Bel')
  })

  it('a context push with no character leaves the id out of the address', async () => {
    await at('/')
    hostSay('SetCharactersContext', { timelineId: 7 })
    await flushPromises()
    expect(window.location.search).toBe('?timelineId=7')
  })

  it('opens on the character the address names', async () => {
    const w = await at('?timelineId=1&characterId=cal')
    expect((field(w, 'Last name').element as HTMLInputElement).value).toBe('Vey')
    expect(rows(w)[2]!.classes()).toContain('ch-row--selected')
  })

  it('fills the date inputs from the timeline calendar, profile as text or as an object', async () => {
    const YD = JSON.stringify({
      length: 100, months: 2, month_definition: { 0: { name: 'Thaw', length: 40 }, 1: { name: 'Frost', length: 60 } },
      seasons: 1, season_definition: { 0: { name: 'Wet' } }, week_definition: { length: 10 },
    })
    const profile = [{ index: 0, formatKey: 'Years' }, { index: 3, formatKey: 'Days' }]
    for (const Profile of [JSON.stringify(profile), profile]) {
      api.GetTimelineCalendar!.mockResolvedValueOnce({ LodProfile: { Profile }, YearDefinition: YD })
      const w = await at()
      await open(w, 1)                    // Bel died in 40
      expect(w.findAll('.ch-lod-select option').map(o => o.text())).toEqual(['Years', 'Days'])
      const input = w.findComponent({ name: 'LodDateInput' })
      expect(input.props()).toMatchObject({
        monthNames: ['Thaw', 'Frost'], monthLengths: [40, 60], seasonNames: ['Wet'], weekCount: 10, year: 40,
      })
    }
  })

  // ── The list ───────────────────────────────────────────────────────────────
  it('rows show the portrait or the initials, and race and state underneath', async () => {
    const w = await at()
    const [a, b, c] = rows(w)
    expect(a!.find('.ch-avatar--initials').text()).toBe('A')
    expect(a!.find('.ch-avatar--initials').attributes('style')).toContain('background')
    expect(c!.find('.ch-avatar--initials').text()).toBe('CV')
    expect(b!.find('img.ch-avatar').attributes('src')).toContain('bel.png')
    expect(a!.find('.ch-row-sub').text()).toBe('Elf · alive')
    expect(b!.find('.ch-row-sub').text()).toBe('dead')
    expect(c!.find('.ch-row-sub').text()).toBe('missing')
  })

  it('search reads name, nicknames, aliases, race and faction, any case, trimmed', async () => {
    const w = await at()
    const names = () => rows(w).map(r => r.find('.ch-row-name').text())
    const search = w.find('.ch-search input')
    for (const [q, want] of [['ari', ['Arin']], ['GREY', ['Cal Vey']], ['  crows ', ['Bel']], ['elf', ['Arin']],
      ['night', ['Arin', 'Cal Vey']], ['', ['Arin', 'Bel', 'Cal Vey']]] as const) {
      await search.setValue(q)
      expect(names(), q).toEqual(want)
    }
    await search.setValue('zzz')
    expect(w.text()).toContain('Nothing matches “zzz”.')
  })

  it('an empty cast says so', async () => {
    api.GetTimelineCharacters!.mockResolvedValueOnce(null)
    const w = await at()
    expect(w.text()).toContain('No characters yet. Add the first one.')
    expect(w.findComponent({ name: 'WindowTitleBar' }).props('subtitle')).toBe('0')
  })

  // ── The form ───────────────────────────────────────────────────────────────
  it('suggests the factions already in use, once each and sorted, and the state it would show', async () => {
    const w = await at()
    await open(w, 0)
    expect(w.findAll('#ch-factions option').map(o => o.attributes('value'))).toEqual(['Crows', 'Night Watch'])
    expect(field(w, 'State').attributes('placeholder')).toBe('alive')
    expect(w.findAll('#ch-states option').length).toBe(6)
    expect(w.findAll('#ch-genders option').length).toBe(7)
    await open(w, 1)
    expect(field(w, 'State').attributes('placeholder')).toBe('dead')
  })

  it('the portrait shows the picture or the initials, and the button says set or change', async () => {
    const w = await at()
    await open(w, 0)
    expect(w.find('.ch-portrait--initials').text()).toBe('A')
    expect(w.find('.ch-portrait-row button').text()).toBe('Set portrait')
    await open(w, 1)
    expect(w.find('img.ch-portrait').attributes('src')).toContain('bel.png')
    expect(w.find('.ch-portrait-row button').text()).toBe('Change portrait')
  })

  it('Born and Died switch their date on and off; with neither, Show on timeline goes off and dead', async () => {
    api.GetTimelineCharacters!.mockResolvedValueOnce([
      { ...blankCharacter(1), Id: 'arin', Name: 'Arin', FirstName: 'Arin', BirthYear: 5, ShowOnTimeline: true },
    ])
    const w = await at()
    await open(w, 0)
    expect(w.findAllComponents({ name: 'LodDateInput' }).length).toBe(1)
    expect((timelineBox(w).element as HTMLInputElement).checked).toBe(true)

    await dateBox(w, 1).setValue(true)                       // Died, from year 0
    expect(w.findAllComponents({ name: 'LodDateInput' })[1]!.props('year')).toBe(0)

    await dateBox(w, 0).setValue(false)
    expect((timelineBox(w).element as HTMLInputElement).checked).toBe(true)   // death still dates it
    await dateBox(w, 1).setValue(false)
    expect(w.findAllComponents({ name: 'LodDateInput' }).length).toBe(0)
    expect((timelineBox(w).element as HTMLInputElement).checked).toBe(false)
    expect(timelineBox(w).attributes('disabled')).toBeDefined()
    expect(w.find('.ch-check--off').exists()).toBe(true)
  })

  it('switching a date off forgets its step, so switching it back starts from the top', async () => {
    const w = await at()
    await open(w, 1)                                          // Bel, died 40
    const died = () => w.findAllComponents({ name: 'LodDateInput' })[0]!
    died().vm.$emit('update:subtick', 3)
    await flushPromises()
    expect(died().props('subtick')).toBe(3)
    await dateBox(w, 1).setValue(false)
    await dateBox(w, 1).setValue(true)
    expect(died().props('subtick')).toBe(0)
    expect(died().props('year')).toBe(0)
  })

  it('an untouched date saves where it was; a moved one moves', async () => {
    api.GetTimelineCharacters!.mockResolvedValue([
      { ...blankCharacter(1), Id: 'arin', Name: 'Arin', FirstName: 'Arin', BirthYear: 10, AbsoluteStart: 10.37 },
    ])
    const w = await at()
    await open(w, 0)
    await bar(w, 'Save').trigger('click')
    await flushPromises()
    expect(api.SaveCharacterFull!.mock.calls[0]![0].AbsoluteStart).toBeCloseTo(10.37)

    const born = w.findComponent({ name: 'LodDateInput' })
    born.vm.$emit('update:year', 12)
    await flushPromises()
    await bar(w, 'Save').trigger('click')
    await flushPromises()
    expect(api.SaveCharacterFull!.mock.calls[1]![0].AbsoluteStart).toBeCloseTo(12.37)

    w.findComponent({ name: 'LodDateInput' }).vm.$emit('update:subtick', 1)
    await flushPromises()
    await bar(w, 'Save').trigger('click')
    await flushPromises()
    expect(api.SaveCharacterFull!.mock.calls[2]![0].AbsoluteStart).not.toBeCloseTo(12.37)
    expect(api.SaveCharacterFull!.mock.calls[2]![0].AbsoluteEnd).toBeNull()
  })

  // ── Save ───────────────────────────────────────────────────────────────────
  it('refuses a nameless character without calling the backend', async () => {
    const w = await at()
    await w.find('.ch-list-head .ch-btn--primary').trigger('click')
    await bar(w, 'Save').trigger('click')
    await flushPromises()
    expect(w.find('.ch-error').text()).toBe('A character needs a name.')
    expect(api.SaveCharacterFull).not.toHaveBeenCalled()
    await field(w, 'Last name').setValue('   ')
    await bar(w, 'Save').trigger('click')
    expect(api.SaveCharacterFull).not.toHaveBeenCalled()
    // Either half is a name.
    await field(w, 'Last name').setValue('Vey')
    await bar(w, 'Save').trigger('click')
    await flushPromises()
    expect(api.SaveCharacterFull).toHaveBeenCalledTimes(1)
  })

  it('a new character: blank form, no appearances or relations, save makes it one of the cast', async () => {
    const w = await at()
    await open(w, 0)
    await w.find('.ch-list-head .ch-btn--primary').trigger('click')
    await flushPromises()
    expect((field(w, 'First name').element as HTMLInputElement).value).toBe('')
    expect(w.find('.ch-appearances').exists()).toBe(false)
    expect(w.findComponent({ name: 'CharacterRelationsPanel' }).exists()).toBe(false)
    expect(bar(w, 'Their timeline').attributes('disabled')).toBeDefined()
    expect(bar(w, 'Family tree').attributes('disabled')).toBeDefined()
    expect(bar(w, 'Relate').attributes('disabled')).toBeDefined()
    expect(api.GetCharacterAppearances).toHaveBeenCalledTimes(1)          // only Arin's

    await field(w, 'First name').setValue('Dov')
    const id = api.SaveCharacterFull!.mock.calls.length
    api.SaveCharacterFull!.mockImplementationOnce(async (c: { Id: string }) =>
      ({ status: 'ok', character: { ...c, Name: 'Dov the Saved' } }))
    api.GetTimelineCharacters!.mockImplementation(async () => {
      const sent = api.SaveCharacterFull!.mock.calls[id]![0]
      return [...CAST(), { ...sent, Name: 'Dov the Saved' }]
    })
    await bar(w, 'Save').trigger('click')
    await flushPromises()

    expect(api.SaveCharacterFull!.mock.calls[id]![0]).toMatchObject({ FirstName: 'Dov', TimelineId: 1 })
    expect(w.find('.ch-row--selected .ch-row-name').text()).toBe('Dov the Saved')
    expect(bar(w, 'Delete').exists()).toBe(true)
    expect(w.find('.ch-appearances').exists()).toBe(true)
    expect(api.GetCharacterAppearances).toHaveBeenLastCalledWith(api.SaveCharacterFull!.mock.calls[id]![0].Id)
  })

  it('says Saving and holds the bar while the write is out', async () => {
    let done!: (v: unknown) => void
    api.SaveCharacterFull!.mockReturnValueOnce(new Promise(r => { done = r }))
    const w = await at()
    await open(w, 0)
    await bar(w, 'Save').trigger('click')
    expect(bar(w, 'Saving…').attributes('disabled')).toBeDefined()
    expect(bar(w, 'Delete').attributes('disabled')).toBeDefined()
    done({ status: 'ok', character: {} })
    await flushPromises()
    expect(bar(w, 'Save').attributes('disabled')).toBeUndefined()
  })

  it('a save the backend did not confirm is an error, not a success', async () => {
    api.SaveCharacterFull!.mockResolvedValueOnce({ status: 'error' })
    const w = await at()
    await open(w, 0)
    await bar(w, 'Save').trigger('click')
    await flushPromises()
    expect(w.find('.ch-error').text()).toBe('Save failed: The character was not saved.')
    expect(logError).toHaveBeenCalledWith('CharactersApp: Save failed', expect.any(Error))
  })

  it('picking another character clears the last error', async () => {
    api.SaveCharacterFull!.mockRejectedValueOnce('plain string')
    const w = await at()
    await open(w, 0)
    await bar(w, 'Save').trigger('click')
    await flushPromises()
    expect(w.find('.ch-error').text()).toBe('Save failed: plain string')
    await open(w, 1)
    expect(w.find('.ch-error').exists()).toBe(false)
  })

  // ── Delete ─────────────────────────────────────────────────────────────────
  it('a confirmed delete closes the form and reloads the cast', async () => {
    const w = await at()
    await open(w, 0)
    api.GetTimelineCharacters!.mockResolvedValueOnce(CAST().slice(1))
    await bar(w, 'Delete').trigger('click')
    await w.find('[data-primary]').trigger('click')
    await flushPromises()
    expect(w.find('.ch-bar').exists()).toBe(false)
    expect(rows(w).length).toBe(2)
  })

  it('a failed delete keeps the character open and says why', async () => {
    api.DeleteCharacter!.mockRejectedValueOnce(new Error('locked'))
    const w = await at()
    await open(w, 0)
    await bar(w, 'Delete').trigger('click')
    await w.find('[data-primary]').trigger('click')
    await flushPromises()
    expect(w.find('.ch-error').text()).toBe('Delete failed: locked')
    expect((field(w, 'First name').element as HTMLInputElement).value).toBe('Arin')
    expect(bar(w, 'Delete').attributes('disabled')).toBeUndefined()
  })

  it('a character with no name is asked about as this character', async () => {
    api.GetTimelineCharacters!.mockResolvedValueOnce([
      { ...blankCharacter(1), Id: 'x', FirstName: 'X' }, { ...blankCharacter(1), Id: 'y', FirstName: 'Y' },
    ])
    const w = await at()
    await open(w, 0)
    await bar(w, 'Delete').trigger('click')
    expect(w.text()).toContain('Delete this character?')
  })

  // ── Portrait ───────────────────────────────────────────────────────────────
  it('a new portrait reloads the character and is put on the items they own', async () => {
    const w = await at()
    await open(w, 0)
    api.GetTimelineCharacters!.mockResolvedValueOnce([
      { ...CAST()[0]!, PortraitPictureId: 'p1', PortraitPath: 'C:/p/arin.png', BirthItemId: 'b1', DeathItemId: null },
    ])
    await w.find('.ch-portrait-row button').trigger('click')
    await flushPromises()
    expect(api.SetCharacterPortrait).toHaveBeenCalledWith('arin')
    expect(api.LinkImageToItem).toHaveBeenCalledTimes(1)
    expect(api.LinkImageToItem).toHaveBeenCalledWith('p1', 'b1')
    expect(w.find('img.ch-portrait').attributes('src')).toContain('arin.png')
  })

  it('a cancelled picker changes nothing; a failed one says so', async () => {
    const w = await at()
    await open(w, 0)
    const loads = api.GetTimelineCharacters!.mock.calls.length
    api.SetCharacterPortrait!.mockResolvedValueOnce({ status: 'cancelled' })
    await w.find('.ch-portrait-row button').trigger('click')
    await flushPromises()
    expect(api.GetTimelineCharacters).toHaveBeenCalledTimes(loads)

    api.SetCharacterPortrait!.mockRejectedValueOnce(new Error('bad image'))
    await w.find('.ch-portrait-row button').trigger('click')
    await flushPromises()
    expect(w.find('.ch-error').text()).toBe('Could not set the portrait: bad image')
  })

  it('a portrait with no picture id links nothing', async () => {
    const w = await at()
    await open(w, 0)
    await w.find('.ch-portrait-row button').trigger('click')
    await flushPromises()
    expect(api.LinkImageToItem).not.toHaveBeenCalled()
  })

  it('a new character is saved before the picker opens, and a nameless one never reaches it', async () => {
    const w = await at()
    await w.find('.ch-list-head .ch-btn--primary').trigger('click')
    await w.find('.ch-portrait-row button').trigger('click')
    await flushPromises()
    expect(w.find('.ch-error').text()).toBe('A character needs a name.')
    expect(api.SetCharacterPortrait).not.toHaveBeenCalled()

    await field(w, 'First name').setValue('Dov')
    await w.find('.ch-portrait-row button').trigger('click')
    await flushPromises()
    const sent = api.SaveCharacterFull!.mock.calls[0]![0]
    expect(sent.FirstName).toBe('Dov')
    expect(api.SetCharacterPortrait).toHaveBeenCalledWith(sent.Id)
  })

  // ── Appearances ────────────────────────────────────────────────────────────
  it('lists where they appear, and a row jumps the timeline there', async () => {
    api.GetCharacterAppearances!.mockResolvedValue([
      { ItemId: 'i1', Title: 'The Siege', TypeId: 2, Year: 30, Role: 'captain', Color: '#123456', AbsoluteStart: 30.5 },
      { ItemId: 'i2', Title: '', TypeId: 99, Year: 31, Role: null, Color: null, AbsoluteStart: 31 },
    ])
    const w = await at()
    await open(w, 0)
    expect(api.GetCharacterAppearances).toHaveBeenCalledWith('arin')
    expect(w.find('.ch-appearances h3').text()).toBe('Appears in 2')
    const [a, b] = w.findAll('.ch-appearances li')
    expect(a!.find('.ch-app-title').text()).toBe('The Siege')
    expect(a!.find('.ch-app-meta').text()).toBe('Period · 30')
    expect(a!.find('.ch-app-role').text()).toBe('captain')
    expect(b!.find('.ch-app-title').text()).toBe('Untitled')
    expect(b!.find('.ch-app-meta').text()).toBe('Item · 31')
    expect(b!.find('.ch-app-role').exists()).toBe(false)

    await a!.trigger('click')
    expect(api.FocusTimelineItem).toHaveBeenCalledWith('i1', 30.5)
    await b!.find('.ch-app-edit').trigger('click')
    expect(api.OpenAddEditItemWindow).toHaveBeenCalledWith(1, 'i2')
    expect(api.FocusTimelineItem).toHaveBeenCalledTimes(1)          // the pencil does not jump too
  })

  it('no appearances says how to make one; a failed read or jump says so', async () => {
    const w = await at()
    await open(w, 0)
    expect(w.text()).toContain('Nothing yet — attach them to an item in the item editor.')

    api.GetCharacterAppearances!.mockRejectedValueOnce(new Error('timeout'))
    await open(w, 1)
    expect(w.find('.ch-error').text()).toBe('Could not load the appearances: timeout')

    api.GetCharacterAppearances!.mockResolvedValueOnce([{ ItemId: 'i1', Title: 'T', TypeId: 1, Year: 1, AbsoluteStart: 1 }])
    await open(w, 2)
    api.FocusTimelineItem!.mockRejectedValueOnce(new Error('closed'))
    await w.find('.ch-appearances li').trigger('click')
    await flushPromises()
    expect(w.find('.ch-error').text()).toBe('Could not reach the timeline window: closed')
  })

  // ── Host messages and the bar ──────────────────────────────────────────────
  it('FocusCharacter reloads the cast and opens that one; anything else is ignored', async () => {
    const w = await at()
    const loads = api.GetTimelineCharacters!.mock.calls.length
    hostSay('Nope', { CharacterId: 'bel' })
    await flushPromises()
    expect(api.GetTimelineCharacters).toHaveBeenCalledTimes(loads)

    hostSay('FocusCharacter', { CharacterId: 'bel' })
    await flushPromises()
    expect(api.GetTimelineCharacters).toHaveBeenCalledTimes(loads + 1)
    expect((field(w, 'First name').element as HTMLInputElement).value).toBe('Bel')
  })

  it('a FocusCharacter that cannot load says so, even with nobody open', async () => {
    const w = await at()
    api.GetTimelineCharacters!.mockRejectedValueOnce(new Error('gone'))
    hostSay('FocusCharacter', { CharacterId: 'bel' })
    await flushPromises()
    expect(w.find('.ch-error').text()).toBe('Could not open that character: gone')
  })

  it('stops listening to the host when the window goes', async () => {
    const stops: Fn[] = []
    api.onHostMessage!.mockImplementation(() => { const s = vi.fn(); stops.push(s); return s })
    const w = await at()
    expect(stops.length).toBe(3)                              // focus, context, and the theme's own
    w.unmount()
    stops.forEach(s => expect(s).toHaveBeenCalledTimes(1))
  })

  it('Family tree opens for the open character; a refusal says so', async () => {
    const w = await at()
    await open(w, 1)
    await bar(w, 'Family tree').trigger('click')
    expect(api.OpenFamilyTreeWindow).toHaveBeenCalledWith(1, 'bel')
    api.OpenFamilyTreeWindow!.mockRejectedValueOnce(new Error('no window'))
    await bar(w, 'Family tree').trigger('click')
    await flushPromises()
    expect(w.find('.ch-error').text()).toBe('Could not open the family tree: no window')
  })
})
