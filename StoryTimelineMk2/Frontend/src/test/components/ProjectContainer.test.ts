import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: { OpenTimeline: vi.fn() },
}))

import ProjectContainer from '@/components/ProjectContainer.vue'
import { BackendAPI } from '@/bridge/api'
import type { TimelineProject } from '@/types/models'

const tl = (Id: number, Title: string, more: Partial<TimelineProject> = {}) =>
  ({ Id, Title, Author: '', Description: '', Color: null, ...more }) as TimelineProject

const many = (n: number) => Array.from({ length: n }, (_, i) => tl(i + 1, `Story ${i + 1}`))

function mountList(timelines: TimelineProject[], props: Record<string, unknown> = {}) {
  return mount(ProjectContainer, {
    props: { timelines, ...props },
    global: { plugins: [createPinia()] },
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
})
