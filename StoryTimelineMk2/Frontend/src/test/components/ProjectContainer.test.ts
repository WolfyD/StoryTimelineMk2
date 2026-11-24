import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async (_where: string, e: unknown) => `${(e as Error).message} (logged)`),
  BackendAPI: {
    OpenTimeline: vi.fn(),
    DeleteTimeline: vi.fn(async () => {}),
    DuplicateTimeline: vi.fn(async () => {}),
    ExportTimeline: vi.fn(async () => {}),
  },
}))

import { flushPromises } from '@vue/test-utils'
import ProjectContainer from '@/components/ProjectContainer.vue'
import ConfirmDeleteModal from '@/components/ConfirmDeleteModal.vue'
import DuplicateTimelineModal from '@/components/DuplicateTimelineModal.vue'
import ExportTimelineModal from '@/components/ExportTimelineModal.vue'
import EditTimelineModal from '@/components/EditTimelineModal.vue'
import { BackendAPI, logError } from '@/bridge/api'
import { useTimelineStore } from '@/stores/timelineStore'
import type { TimelineProject } from '@/types/models'

const tl = (Id: number, Title: string, more: Partial<TimelineProject> = {}) =>
  ({ Id, Title, Author: '', Description: '', Color: null, ...more }) as TimelineProject

const many = (n: number) => Array.from({ length: n }, (_, i) => tl(i + 1, `Story ${i + 1}`))

function mountList(timelines: TimelineProject[], props: Record<string, unknown> = {}) {
  return mount(ProjectContainer, {
    props: { timelines, ...props },
    global: { stubs: { ConfirmDeleteModal: true, DuplicateTimelineModal: true, ExportTimelineModal: true, EditTimelineModal: true } },
  })
}

const rows = (w: ReturnType<typeof mountList>) => w.findAll('.project-timeline-row').map(r => r.text())

describe('ProjectContainer — the landing page list', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('a row click asks the page to open the timeline, and does not open it itself', async () => {
    const w = mountList(many(2))
    await w.findAll('.project-timeline-row-container')[1].trigger('click')
    expect(w.emitted('open')).toEqual([[2]])
    expect(BackendAPI.OpenTimeline).not.toHaveBeenCalled()
  })

  it('has no search box up to five timelines, and one from six', () => {
    expect(mountList(many(5)).find('#project-search').exists()).toBe(false)
    expect(mountList(many(6)).find('#project-search').exists()).toBe(true)
  })

  it('the search narrows the list by title, author and description', async () => {
    const list = [...many(5), tl(6, 'Ariad', { Author: 'Marton' }), tl(7, 'Eras', { Description: 'The long war' })]
    const w = mountList(list)
    const box = w.find('#project-search input')

    await box.setValue('  STORY 3 ')
    expect(rows(w)).toEqual(['Story 3'])
    await box.setValue('marton')
    expect(rows(w)).toEqual(['Ariad'])
    await box.setValue('long war')
    expect(rows(w)).toEqual(['Eras'])

    await box.setValue('zzz')
    expect(rows(w)).toEqual([])
    expect(w.find('.no-match').text()).toBe('No timeline matches “zzz”.')

    await box.setValue('')
    expect(rows(w)).toHaveLength(7)
  })

  it('Enter in the search opens the top match, and nothing when the box is empty', async () => {
    const w = mountList(many(6))
    const box = w.find('#project-search input')
    await box.trigger('keydown.enter')
    expect(w.emitted('open')).toBeUndefined()
    await box.setValue('story 4')
    await box.trigger('keydown.enter')
    expect(w.emitted('open')).toEqual([[4]])
  })

  it('a row says how many items it holds on hover, once the counts are in', () => {
    const tips = (w: ReturnType<typeof mountList>) =>
      w.findAll('.project-timeline-row-container').map(r => r.attributes('data-tip'))
    expect(tips(mountList(many(3)))).toEqual([undefined, undefined, undefined])
    expect(tips(mountList(many(3), { itemCounts: { 1: 340, 2: 1 } }))).toEqual(['340 items', '1 item', 'No items yet'])
  })

  it('marks the timeline opened last, but not when it is the only one', () => {
    const marked = (w: ReturnType<typeof mountList>) =>
      w.findAll('.project-timeline-row-container').filter(r => r.find('.last-opened-mark').exists()).map(r => r.find('.project-timeline-row').text())
    expect(marked(mountList(many(3), { lastOpened: 2 }))).toEqual(['Story 2'])
    expect(marked(mountList(many(3)))).toEqual([])
    expect(marked(mountList(many(1), { lastOpened: 1 }))).toEqual([])
  })

  it('no list yet is an empty list, and a timeline with no colour gets the grey dot', () => {
    expect(mountList(null as unknown as TimelineProject[]).findAll('.project-timeline-row')).toHaveLength(0)
    expect(mountList(many(1)).find('.timeline-color-dot').attributes('style')).toContain('background: #55555566')
    expect(mountList([tl(1, 'A', { Color: '#ff0000' })]).find('.timeline-color-dot').attributes('style')).toContain('background: #ff0000')
  })
})

describe('ProjectContainer — a row\'s actions', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  const menu = (w: ReturnType<typeof mountList>, row = 0) => w.findAll('.row-action-buttons')[row]
  async function act(w: ReturnType<typeof mountList>, tip: string, row = 0) {
    await menu(w, row).find('.ellipsis-button').trigger('click')
    await menu(w, row).find(`[data-tip="${tip}"]`).trigger('click')
  }

  it('the dots open one row\'s menu at a time, and close it again; a menu click opens nothing', async () => {
    const w = mountList(many(3))
    await menu(w, 0).find('.ellipsis-button').trigger('click')
    expect(menu(w, 0).classes()).toContain('visible')
    await menu(w, 1).find('.ellipsis-button').trigger('click')
    expect(menu(w, 0).classes()).not.toContain('visible')
    expect(menu(w, 1).classes()).toContain('visible')
    await menu(w, 1).find('.ellipsis-button').trigger('click')
    expect(menu(w, 1).classes()).not.toContain('visible')
    expect(w.emitted('open')).toBeUndefined()
  })

  it('Delete asks first; yes deletes it and refreshes, no leaves it', async () => {
    const w = mountList(many(2))
    await act(w, 'Delete', 1)
    expect(menu(w, 1).classes(), 'the menu folds when a dialog opens').not.toContain('visible')
    expect(w.findComponent(ConfirmDeleteModal).props('title')).toBe('Story 2')
    w.findComponent(ConfirmDeleteModal).vm.$emit('close')
    await flushPromises()
    expect(w.findComponent(ConfirmDeleteModal).exists()).toBe(false)
    expect(BackendAPI.DeleteTimeline).not.toHaveBeenCalled()

    await act(w, 'Delete', 1)
    w.findComponent(ConfirmDeleteModal).vm.$emit('confirm')
    await flushPromises()
    expect(BackendAPI.DeleteTimeline).toHaveBeenCalledWith(2)
    expect(w.findComponent(ConfirmDeleteModal).exists()).toBe(false)
    expect(w.emitted('refresh')).toHaveLength(1)
  })

  it('Duplicate offers the taken names and makes the copy under the new one', async () => {
    const w = mountList(many(2))
    await act(w, 'Duplicate')
    const dlg = w.findComponent(DuplicateTimelineModal)
    expect(dlg.props('originalTitle')).toBe('Story 1')
    expect(dlg.props('taken')).toEqual(['Story 1', 'Story 2'])
    dlg.vm.$emit('confirm', 'Story 1 copy')
    await flushPromises()
    expect(BackendAPI.DuplicateTimeline).toHaveBeenCalledWith(1, 'Story 1 copy')
    expect(w.emitted('refresh')).toHaveLength(1)
  })

  it('Export passes the two choices on, and does not reload the list', async () => {
    const w = mountList(many(2))
    await act(w, 'Export')
    expect(w.findComponent(ExportTimelineModal).props('title')).toBe('Story 1')
    w.findComponent(ExportTimelineModal).vm.$emit('confirm', true, false)
    await flushPromises()
    expect(BackendAPI.ExportTimeline).toHaveBeenCalledWith(1, true, false)
    expect(w.findComponent(ExportTimelineModal).exists()).toBe(false)
    expect(w.emitted('refresh')).toBeUndefined()
  })

  it('Edit hands the dialog the timeline and the taken names; saved reloads the list, closed does not', async () => {
    const list = many(2)
    const w = mountList(list)
    await act(w, 'Edit')
    expect(w.findComponent(EditTimelineModal).props('timeline')).toEqual(list[0])
    expect(w.findComponent(EditTimelineModal).props('taken')).toEqual(['Story 1', 'Story 2'])
    w.findComponent(EditTimelineModal).vm.$emit('close')
    await flushPromises()
    expect(w.emitted('refresh')).toBeUndefined()

    await act(w, 'Edit')
    w.findComponent(EditTimelineModal).vm.$emit('saved')
    await flushPromises()
    expect(w.findComponent(EditTimelineModal).exists()).toBe(false)
    expect(w.emitted('refresh')).toHaveLength(1)
  })

  it.each([
    ['Delete', ConfirmDeleteModal, [], 'DeleteTimeline', 'deleted'],
    ['Duplicate', DuplicateTimelineModal, ['Copy'], 'DuplicateTimeline', 'duplicated'],
    ['Export', ExportTimelineModal, [false, true], 'ExportTimeline', 'exported'],
  ] as const)('a %s that fails is logged and said on the page, and the dialog does not stay stuck', async (tip, dialog, args, call, what) => {
    vi.mocked(BackendAPI[call]).mockRejectedValueOnce(new Error('disk full'))
    const w = mountList(many(2))
    await act(w, tip)
    w.findComponent(dialog as typeof ConfirmDeleteModal).vm.$emit('confirm', ...args)
    await flushPromises()

    expect(w.findComponent(dialog as typeof ConfirmDeleteModal).exists()).toBe(false)
    expect(logError).toHaveBeenCalledWith(`ProjectContainer: ${what}`, expect.objectContaining({ message: 'disk full' }))
    expect(useTimelineStore().loadNotice).toEqual({ title: `The timeline could not be ${what}`, message: 'disk full (logged)' })
  })
})
