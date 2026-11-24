import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async (_where: string, e: unknown) => (e as Error).message),
  BackendAPI: { GetCalendarList: vi.fn(), SaveTimelineInfo: vi.fn(), send: vi.fn() },
}))

import EditTimelineModal from '@/components/EditTimelineModal.vue'
import { BackendAPI, logError } from '@/bridge/api'
import type { TimelineProject } from '@/types/models'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
const TIMELINE = { Id: 3, Title: 'Saga', Author: 'Me', Description: 'd', StartYear: 10, Color: '#112233', CalendarId: 'c1' } as unknown as TimelineProject
const CALS = [{ Id: 'c1', Name: 'Gregorian' }, { Id: 'c2', Name: 'Elvish' }]

async function make(taken: string[] = ['Saga', 'Other']) {
  const w = mount(EditTimelineModal, { props: { timeline: TIMELINE, taken }, attachTo: document.body })
  await flushPromises()
  return w
}
type W = Awaited<ReturnType<typeof make>>
const save = async (w: W) => { await w.find('[data-primary]').trigger('click'); await flushPromises() }

beforeEach(() => {
  vi.clearAllMocks()
  api.GetCalendarList!.mockResolvedValue(CALS)
  api.SaveTimelineInfo!.mockResolvedValue({ status: 'ok' })
})

describe('EditTimelineModal', () => {
  it('opens on the timeline as it is, with its calendar picked', async () => {
    const w = await make()
    expect((w.find('input[type="text"]').element as HTMLInputElement).value).toBe('Saga')
    expect((w.find('select').element as HTMLSelectElement).value).toBe('c1')
    expect(w.findAll('option:not([disabled])').map(o => o.text())).toEqual(['Gregorian', 'Elvish'])
    w.unmount()
  })

  it('saves every field, trimmed, and says it saved', async () => {
    const w = await make()
    const [title, author] = w.findAll('input[type="text"]')
    await title!.setValue('  Saga Redux ')
    await author!.setValue('You')
    await w.find('input[type="number"]').setValue('42')
    await w.find('select').setValue('c2')
    await save(w)
    expect(api.SaveTimelineInfo).toHaveBeenCalledWith(3, 'Saga Redux', 'You', 'd', 42, '#112233', 'c2')
    expect(w.emitted('saved')).toHaveLength(1)
    w.unmount()
  })

  it('a cleared colour is saved as none', async () => {
    const w = await make()
    await w.find('.clear-color').trigger('click')
    expect(w.find('.color-hex').text()).toBe('none')
    await save(w)
    expect(api.SaveTimelineInfo!.mock.calls[0]![5]).toBeNull()
    w.unmount()
  })

  it('an empty title is refused with a reason', async () => {
    const w = await make()
    await w.find('input[type="text"]').setValue('  ')
    await save(w)
    expect(w.find('.error-msg').text()).toBe('Title is required.')
    expect(api.SaveTimelineInfo).not.toHaveBeenCalled()
    w.unmount()
  })

  it("another timeline's name is said while typing and cannot be saved; its own name can", async () => {
    const w = await make()
    await w.find('input[type="text"]').setValue('Other')
    expect(w.find('[role="alert"]').exists()).toBe(true)
    expect(w.find('[data-primary]').attributes('disabled')).toBeDefined()
    await w.find('input[type="text"]').setValue('Saga')
    expect(w.find('[role="alert"]').exists()).toBe(false)
    w.unmount()
  })

  it('a refused save says so and nothing is reported saved', async () => {
    const w = await make()
    api.SaveTimelineInfo!.mockResolvedValue({ status: 'error' })
    await save(w)
    expect(w.find('.error-msg').text()).toContain('Save failed')
    expect(w.emitted('saved')).toBeUndefined()
    w.unmount()
  })

  it('a save that throws is logged, shown, and the button comes back', async () => {
    const w = await make()
    api.SaveTimelineInfo!.mockRejectedValue(new Error('disk full'))
    await save(w)
    expect(logError).toHaveBeenCalledWith('EditTimelineModal: SaveTimelineInfo', expect.any(Error))
    expect(w.find('.error-msg').text()).toBe('disk full')
    expect(w.find('[data-primary]').text()).toBe('Save Changes')
    w.unmount()
  })

  it('calendars that cannot be loaded are logged and said, not left on "Loading…"', async () => {
    api.GetCalendarList!.mockRejectedValue(new Error('db locked'))
    const w = await make()
    expect(logError).toHaveBeenCalledWith('EditTimelineModal: GetCalendarList', expect.any(Error))
    expect(w.find('.error-msg').text()).toContain('The calendars could not be loaded: db locked')
    w.unmount()
  })

  it('Edit and New open the calendar editor', async () => {
    const w = await make()
    const [edit, create] = w.findAll('.cal-btn')
    await edit!.trigger('click')
    await create!.trigger('click')
    expect(api.send).toHaveBeenNthCalledWith(1, 'OpenCalendarEditorWindow', { calendarId: 'c1' })
    expect(api.send).toHaveBeenNthCalledWith(2, 'OpenCalendarEditorWindow', { calendarId: null })
    w.unmount()
  })

  it('a calendar made in the editor is picked when the list comes back', async () => {
    const w = await make()
    api.GetCalendarList!.mockResolvedValue([...CALS, { Id: 'c9', Name: 'New' }])
    window.dispatchEvent(new Event('calendars-changed'))
    await flushPromises()
    expect((w.find('select').element as HTMLSelectElement).value).toBe('c9')
    w.unmount()
    api.GetCalendarList!.mockClear()
    window.dispatchEvent(new Event('calendars-changed'))
    expect(api.GetCalendarList, 'stops listening once closed').not.toHaveBeenCalled()
  })

  it('Cancel closes without saving', async () => {
    const w = await make()
    await w.find('[data-cancel]').trigger('click')
    expect(w.emitted('close')).toHaveLength(1)
    expect(api.SaveTimelineInfo).not.toHaveBeenCalled()
    w.unmount()
  })
})
