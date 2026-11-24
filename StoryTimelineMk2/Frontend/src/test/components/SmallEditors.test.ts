import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async (_w: string, e: unknown) => (e instanceof Error ? e.message : String(e))),
  BackendAPI: { BulkEditMedia: vi.fn(), GetCharacterRelations: vi.fn() },
}))

import SwatchEditorModal from '@/components/SwatchEditorModal.vue'
import StoryQuoteModal from '@/components/StoryQuoteModal.vue'
import ArchiveMediaBar from '@/components/ArchiveMediaBar.vue'
import ThemeMaker from '@/components/ThemeMaker.vue'
import MemorableDaysModal, { type MemorableDay } from '@/components/MemorableDaysModal.vue'
import CharacterRelationsPanel from '@/components/CharacterRelationsPanel.vue'
import CharacterRelateModal from '@/components/CharacterRelateModal.vue'
import { BackendAPI, logError } from '@/bridge/api'
import { DEFAULT_SWATCHES } from '@/utils/timelinePrefs'
import { EMOTIONS } from '@/utils/colorTheme'
import type { ChromeTheme, MediaItem, TimelineItem } from '@/types/models'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
type W = { findAll: (s: string) => { text: () => string }[] }
const btn = (w: W, text: string) => w.findAll('button').find(b => b.text().includes(text)) as never as
  { trigger: (e: string) => Promise<void>; attributes: (a: string) => string | undefined; exists: () => boolean } | undefined

beforeEach(() => vi.clearAllMocks())

describe('SwatchEditorModal', () => {
  const make = (modelValue = ['#111111', '#222222']) => {
    const onUpdate = vi.fn(), onClose = vi.fn()
    return { w: mount(SwatchEditorModal, { props: { modelValue, 'onUpdate:modelValue': onUpdate, onClose } }), onUpdate, onClose }
  }

  it('edits a copy, handed back on Apply', async () => {
    const original = ['#111111', '#222222']
    const { w, onUpdate, onClose } = make(original)
    await w.findAll('.swatch-input')[1]!.setValue('#abcdef')
    expect(w.findAll('.swatch-hex').map(h => h.text())).toEqual(['#111111', '#abcdef'])
    expect(original[1]).toBe('#222222')
    await btn(w, 'Apply')!.trigger('click')
    expect(onUpdate).toHaveBeenCalledWith(['#111111', '#abcdef'])
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('Reset brings back the defaults; Cancel hands nothing back', async () => {
    const { w, onUpdate, onClose } = make()
    await btn(w, 'Reset to defaults')!.trigger('click')
    expect(w.findAll('.swatch-hex').map(h => h.text())).toEqual(DEFAULT_SWATCHES)
    await btn(w, 'Cancel')!.trigger('click')
    expect([onUpdate.mock.calls.length, onClose.mock.calls.length]).toEqual([0, 1])
  })
})

describe('StoryQuoteModal', () => {
  const make = (quote = [] as { text: string; speaker: string }[]) => {
    const onSave = vi.fn(), onClose = vi.fn()
    const w = mount(StoryQuoteModal, { props: { quote, names: ['Ann', 'Bo'], onSave, onClose }, attachTo: document.body })
    return { w, onSave, onClose }
  }

  it('a new quote starts on one empty line, and Done waits for words', async () => {
    const { w } = make()
    expect(w.text()).toContain('New quote')
    expect(w.findAll('textarea')).toHaveLength(1)
    expect(btn(w, 'Done')!.attributes('disabled')).toBeDefined()
    expect(w.findAll('datalist option').map(o => o.attributes('value'))).toEqual(['Ann', 'Bo'])
    w.unmount()
  })

  it('saves what was said, trimmed, without the blank lines', async () => {
    const { w, onSave } = make()
    await w.find('textarea').setValue('  Hold the door.  ')
    await w.find('input[list]').setValue(' Ann ')
    await btn(w, 'Add a line')!.trigger('click')
    await btn(w, 'Add a line')!.trigger('click')
    await w.findAll('textarea')[2]!.setValue('No.')
    await btn(w, 'Done')!.trigger('click')
    expect(onSave).toHaveBeenCalledWith([{ text: 'Hold the door.', speaker: 'Ann' }, { text: 'No.', speaker: '' }])
    w.unmount()
  })

  it('a line can be taken out, but not the last one', async () => {
    const { w } = make([{ text: 'a', speaker: '' }, { text: 'b', speaker: '' }])
    expect(w.text()).toContain('Edit quote')
    await w.find('.sq-x').trigger('click')
    expect(w.findAll<HTMLTextAreaElement>('textarea').map(t => t.element.value)).toEqual(['b'])
    expect(w.find('.sq-x').exists()).toBe(false)
    w.unmount()
  })

  it('Cancel with nothing changed just closes; with a change it asks first', async () => {
    const { w, onClose } = make([{ text: 'a', speaker: 'Bo' }])
    await btn(w, 'Cancel')!.trigger('click')
    expect(onClose).toHaveBeenCalledOnce()
    await w.find('textarea').setValue('changed')
    await btn(w, 'Cancel')!.trigger('click')
    expect(onClose).toHaveBeenCalledOnce()
    expect(w.text()).toContain('Discard changes?')
    await btn(w, 'Keep editing')!.trigger('click')
    expect(w.text()).not.toContain('Discard changes?')
    await btn(w, 'Cancel')!.trigger('click')
    await btn(w, 'Discard')!.trigger('click')
    expect(onClose).toHaveBeenCalledTimes(2)
    w.unmount()
  })
})

describe('ArchiveMediaBar', () => {
  const item = (Id: string, Title: string, TypeId = 1, AbsoluteStart = 0) => ({ Id, Title, TypeId, AbsoluteStart }) as TimelineItem
  const ITEMS = new Map([item('late', 'Siege', 1, 20), item('early', 'Coronation', 1, 10), item('born', 'Ann born', 7, 5), item('end', 'End', 9, 99)].map(i => [i.Id, i]))
  const pic = (Id: string, uses: { Id: string; TypeId: number; Here: boolean }[] = []) =>
    ({ Id, Uses: uses.map(u => ({ Kind: 'item', ...u })) }) as unknown as MediaItem
  const make = (pictures: MediaItem[]) => {
    const on = { saved: vi.fn(), trash: vi.fn(), clear: vi.fn() }
    const w = mount(ArchiveMediaBar, { props: { timelineId: 4, pictures, items: ITEMS, when: (i: TimelineItem) => `y${i.AbsoluteStart}`, onSaved: on.saved, onTrash: on.trash, onClear: on.clear } })
    return { w, on }
  }

  it('counts the ticked pictures; Trash and the X are the page\'s to do', async () => {
    const { w, on } = make([pic('p1'), pic('p2')])
    expect(w.find('.ab-count').text()).toBe('2 selected')
    await btn(w, 'Trash')!.trigger('click')
    await w.find('.ab-clear').trigger('click')
    expect([on.trash.mock.calls.length, on.clear.mock.calls.length]).toEqual([1, 1])
  })

  it('putting them on an item offers the plain items in time order, found by title', async () => {
    const { w, on } = make([pic('p1'), pic('p2')])
    await btn(w, 'Put on an item')!.trigger('click')
    expect(w.findAll('option').map(o => o.text())).toEqual(['Coronation · y10', 'Siege · y20'])
    await w.find('input[type="text"]').setValue('sie')
    expect(w.findAll('option').map(o => o.text())).toEqual(['Siege · y20'])
    await w.find('input[type="text"]').setValue('zzz')
    expect(w.find('.ab-hint').text()).toBe('No item matches “zzz”.')
    await w.find('input[type="text"]').setValue('')
    expect(btn(w, 'Put all 2 on it')!.attributes('disabled')).toBeDefined()
    await w.find('select').setValue('late')
    api.BulkEditMedia!.mockResolvedValue({ status: 'ok', affected: 2 })
    await btn(w, 'Put all 2 on it')!.trigger('click')
    await flushPromises()
    expect(api.BulkEditMedia).toHaveBeenCalledWith({ ids: ['p1', 'p2'], attachTo: 'late' })
    expect(on.saved).toHaveBeenCalledOnce()
    expect(w.find('.ab-body').exists()).toBe(false)
  })

  it('taking them off counts the items here that lose one; a birth keeps its portrait', async () => {
    const { w } = make([pic('p1', [{ Id: 'early', TypeId: 1, Here: true }, { Id: 'born', TypeId: 7, Here: true }, { Id: 'x', TypeId: 1, Here: false }]), pic('p2', [{ Id: 'early', TypeId: 1, Here: true }])])
    await btn(w, 'Take off items')!.trigger('click')
    expect(w.find('.ab-hint').text()).toMatch(/^1 item of this timeline stop showing them/)
    api.BulkEditMedia!.mockResolvedValue({ status: 'ok', affected: 1 })
    await btn(w, 'Take off 1 item')!.trigger('click')
    expect(api.BulkEditMedia).toHaveBeenCalledWith({ ids: ['p1', 'p2'], detachFrom: 4 })
  })

  it('nothing to take off: it says so, and the button is off', async () => {
    const { w } = make([pic('p1', [{ Id: 'born', TypeId: 7, Here: true }])])
    await btn(w, 'Take off items')!.trigger('click')
    expect(w.find('.ab-hint').text()).toMatch(/^None of them is on an item/)
    expect(btn(w, 'Take off 0 items')!.attributes('disabled')).toBeDefined()
  })

  it('a refused change stays open, says nothing was changed, and is logged', async () => {
    const { w, on } = make([pic('p1')])
    await btn(w, 'Put on an item')!.trigger('click')
    await w.find('select').setValue('early')
    api.BulkEditMedia!.mockRejectedValue(new Error('locked'))
    await btn(w, 'Put it on it')!.trigger('click')
    await flushPromises()
    expect(w.find('.ab-error').text()).toBe('Nothing was changed: locked')
    expect(logError).toHaveBeenCalledWith('ArchiveMediaBar: Nothing was changed', expect.any(Error))
    expect(on.saved).not.toHaveBeenCalled()
  })
})

describe('ThemeMaker', () => {
  const CURRENT = { appBg: '#101418', appText: '#e0e0e0', appAccent: '#6366f1', appSaveAccent: '#446b40', appToolActiveColor: '#ffaa00' } as ChromeTheme
  const make = (current = CURRENT) => {
    const onApply = vi.fn(), onKeep = vi.fn()
    return { w: mount(ThemeMaker, { props: { current, onApply, onKeep } }), onApply, onKeep }
  }
  const tab = (w: ReturnType<typeof make>['w'], label: string) => w.findAll('[role="tab"]').find(t => t.text() === label)!.trigger('click')

  it('a feeling builds a theme named after it; Again rolls once more, Keep keeps it', async () => {
    const { w, onApply, onKeep } = make()
    expect(w.findAll('.tm-chip').map(c => c.text())).toEqual(EMOTIONS.map(e => e.word))
    await w.findAll('.tm-chip')[0]!.trigger('click')
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ appBg: expect.stringMatching(/^#[0-9a-f]{6}$/i) }), EMOTIONS[0]!.word)
    await btn(w, 'Again')!.trigger('click')
    expect(onApply).toHaveBeenCalledTimes(2)
    await btn(w, `Keep as “${EMOTIONS[0]!.word}”`)!.trigger('click')
    expect(onKeep).toHaveBeenCalledOnce()
  })

  it('a dark theme on screen starts the switch on Dark, a light one on Light', () => {
    expect(make().w.find('.tm-seg[aria-label="Side"] .is-on').text()).toBe('Dark')
    expect(make({ ...CURRENT, appBg: '#f4f4f4' }).w.find('.tm-seg[aria-label="Side"] .is-on').text()).toBe('Light')
  })

  it('one colour and a harmony builds; a colour that is not one says so', async () => {
    const { w, onApply } = make()
    await tab(w, 'One colour')
    expect((w.find('.tm-text').element as HTMLInputElement).value).toBe('#6366f1')
    await w.find('.tm-select').setValue('triadic')
    await btn(w, 'Build')!.trigger('click')
    expect(onApply).toHaveBeenLastCalledWith(expect.any(Object), null)
    await w.find('.tm-text').setValue('blue')
    await btn(w, 'Build')!.trigger('click')
    expect(onApply).toHaveBeenCalledOnce()
    expect(w.find('.tm-error').text()).toMatch(/six hex digits/)
  })

  it('five colours start as the theme on screen, and a broken one holds Build back', async () => {
    const { w, onApply } = make()
    await tab(w, 'Five colours')
    expect(w.find('.tm-seg[aria-label="Side"]').exists()).toBe(false)
    expect(w.findAll<HTMLInputElement>('.tm-text').map(t => t.element.value)).toEqual(['#101418', '#e0e0e0', '#6366f1', '#446b40', '#ffaa00'])
    await w.findAll('.tm-text')[2]!.setValue('#12')
    expect(btn(w, 'Build')!.attributes('disabled')).toBeDefined()
    await w.findAll('.tm-text')[2]!.setValue('#123456')
    await btn(w, 'Build')!.trigger('click')
    expect(onApply.mock.calls[0]![0].appAccent).toBe('#123456')
  })
})

describe('MemorableDaysModal', () => {
  const day = (id: string, over: Partial<MemorableDay> = {}) =>
    ({ id, name: id, color: '#ff0000', type: 'fixed', startMonth: 0, startDay: 3, endMonth: 1, endDay: 2, isRange: false, weekDays: [], rule: {} as never, ...over }) as MemorableDay
  const make = (days: MemorableDay[], selectedId: string | null = null) => {
    const on = { select: vi.fn(), add: vi.fn(), remove: vi.fn(), close: vi.fn() }
    const w = mount(MemorableDaysModal, {
      props: { days, selectedId, months: [{ name: 'Frost', length: 30 }, { name: 'Thaw', length: 30 }], seasons: [], hasSeasons: false, hasWeekDef: true, weekLength: 5, dayLabels: ['Mo', 'Tu', 'We', 'Th', 'Fr'], weekendDays: [4],
        'onUpdate:selectedId': on.select, onAdd: on.add, onRemove: on.remove, onClose: on.close },
      global: { stubs: { CalendarDayPicker: true, RelativeRuleEditor: true } },
    })
    return { w, on }
  }

  it('lists each day with what it falls on; the first is open when none is picked', () => {
    const { w } = make([day('Solstice'), day('Fair', { isRange: true }), day('Market', { type: 'weekly', weekDays: [1, 3] }), day('Easter', { type: 'relative' }), day('', { type: 'weekly' })])
    expect(w.findAll('.md-row').map(r => r.text())).toEqual(['SolsticeFrost 3', 'FairFrost 3 → Thaw 2', 'MarketTu, Th', 'EasterRelative', 'UnnamedNo days'])
    expect(w.find('.md-row.selected').text()).toContain('Solstice')
  })

  it('a click picks a day; Add, Delete and Close are the parent\'s', async () => {
    const { w, on } = make([day('a'), day('b')], 'b')
    await w.findAll('.md-row')[0]!.trigger('click')
    expect(on.select).toHaveBeenCalledWith('a')
    await w.find('.md-delete').trigger('click')
    await w.find('.md-add').trigger('click')
    await w.find('.md-close').trigger('click')
    expect([on.remove.mock.calls, on.add.mock.calls.length, on.close.mock.calls.length]).toEqual([[['b']], 1, 1])
  })

  it('edits land in the day itself, live', async () => {
    const days = [day('a')]
    const { w } = make(days)
    await w.find('.md-name').setValue('Harvest')
    await w.find('.md-type').setValue('weekly')
    expect(days[0]).toMatchObject({ name: 'Harvest', type: 'weekly' })
    expect(w.findComponent({ name: 'WeekDayPicker' }).exists()).toBe(true)
  })

  it('with no days it says so, and Delete is off', () => {
    const { w } = make([])
    expect(w.find('.md-empty').text()).toBe('No memorable days yet.')
    expect(w.find('.md-delete').attributes('disabled')).toBeDefined()
  })
})

describe('CharacterRelationsPanel', () => {
  const ch = (Id: string, Name: string, LastName = '') => ({ Id, Name, LastName, Color: '#123456' }) as never
  const CAST = [ch('a', 'Ann', 'Reed'), ch('b', 'Bo', 'Reed'), ch('c', 'Cy')]
  const rel = (Id: string, other: string) => ({ Id, Character1Id: 'a', Character2Id: other, RelationshipType: 'friend', Notes: '' })
  const make = (character = CAST[0]) => mount(CharacterRelationsPanel, {
    props: { character, characters: CAST, timelineId: 1, lodProfile: [], monthNames: [], monthLengths: [], seasonNames: [], weekCount: 0, calendarConfig: {} as never },
    global: { stubs: { CharacterRelateModal: true, CharacterFamilyModal: true } },
  })

  it('lists who they are tied to, and offers the family by last name only while some are not tied', async () => {
    api.GetCharacterRelations!.mockResolvedValue({ Relations: [rel('r1', 'c')], Types: [] })
    const w = make()
    await flushPromises()
    expect(w.findAll('.rl-name').map(n => n.text())).toEqual(['Cy'])
    expect(w.find('.rl-family').text()).toContain('2 characters named Reed')
    api.GetCharacterRelations!.mockResolvedValue({ Relations: [rel('r1', 'c'), rel('r2', 'b')], Types: [] })
    await w.find('li').trigger('click')
    w.findComponent(CharacterRelateModal).vm.$emit('changed')
    await flushPromises()
    expect(w.find('.rl-family').exists()).toBe(false)
  })

  it('nobody yet, or nobody else at all, each says so', async () => {
    api.GetCharacterRelations!.mockResolvedValue({ Relations: [], Types: [] })
    expect((await (async () => { const w = make(); await flushPromises(); return w })()).find('.rl-empty').text()).toMatch(/Nobody yet/)
    const alone = mount(CharacterRelationsPanel, {
      props: { character: CAST[2], characters: [CAST[2]], timelineId: 1, lodProfile: [], monthNames: [], monthLengths: [], seasonNames: [], weekCount: 0, calendarConfig: {} as never },
      global: { stubs: { CharacterRelateModal: true, CharacterFamilyModal: true } },
    })
    await flushPromises()
    expect(alone.find('.rl-empty').text()).toMatch(/nobody else in this timeline/)
  })

  it('a relations load that fails is shown and logged', async () => {
    api.GetCharacterRelations!.mockRejectedValue(new Error('db locked'))
    const w = make()
    await flushPromises()
    expect(w.find('.rl-error').text()).toBe('Could not load the relations: db locked')
    expect(logError).toHaveBeenCalledWith('CharacterRelationsPanel: GetCharacterRelations failed', expect.any(Error))
  })

  it('switching character drops the last one\'s failure', async () => {
    api.GetCharacterRelations!.mockRejectedValueOnce(new Error('db locked')).mockResolvedValue({ Relations: [], Types: [] })
    const w = make()
    await flushPromises()
    await w.setProps({ character: CAST[1] })
    await flushPromises()
    expect(w.find('.rl-error').exists()).toBe(false)
  })

  it('clicking quickly through people shows the last one\'s ties, however the loads finish', async () => {
    let first!: (v: unknown) => void
    api.GetCharacterRelations!
      .mockReturnValueOnce(new Promise(r => { first = r }))
      .mockResolvedValueOnce({ Relations: [{ ...rel('r9', 'c'), Character1Id: 'b' }], Types: [] })
    const w = make()
    await w.setProps({ character: CAST[1] })
    await flushPromises()
    first({ Relations: [rel('r1', 'b')], Types: [] })
    await flushPromises()
    expect(w.findAll('.rl-name').map(n => n.text())).toEqual(['Cy'])
  })
})
