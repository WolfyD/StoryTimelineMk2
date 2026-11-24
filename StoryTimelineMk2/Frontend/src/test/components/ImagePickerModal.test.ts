import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  logError: vi.fn(async (_where: string, e: unknown) => (e as Error).message),
  BackendAPI: { GetAllPictures: vi.fn(), LinkImageToItem: vi.fn(), AddImageToItem: vi.fn() },
}))

import ImagePickerModal from '@/components/ImagePickerModal.vue'
import { BackendAPI, logError } from '@/bridge/api'
import type { MediaItem } from '@/types/models'

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
const pic = (Id: string, Title: string, FileName = `${Id}.png`) => ({ Id, Title, FileName, ThumbPath: '', FileType: 'png', FileSize: 2048 }) as unknown as MediaItem
const LIBRARY = [pic('p1', 'Castle'), pic('p2', '', 'river.jpg'), pic('p3', 'Forest')]

async function make(props: Record<string, unknown> = {}) {
  const w = mount(ImagePickerModal, { props: { itemId: 'item-1', alreadyLinked: ['p3'], ...props } })
  await flushPromises()
  return w
}
type W = Awaited<ReturnType<typeof make>>
const cells = (w: W) => w.findAll('.thumb-cell')
const cell = (w: W, name: string) => cells(w).find(c => c.find('.thumb-name').text() === name)!
const primary = (w: W) => w.find('.btn-primary')

beforeEach(() => {
  vi.clearAllMocks()
  api.GetAllPictures!.mockResolvedValue(LIBRARY)
  api.LinkImageToItem!.mockResolvedValue({ status: 'ok' })
  api.AddImageToItem!.mockResolvedValue({ status: 'cancelled' })
})

describe('ImagePickerModal', () => {
  it('lists the library, with the already attached ones marked and not selectable', async () => {
    const w = await make()
    expect(cells(w).map(c => c.find('.thumb-name').text())).toEqual(['Castle', 'river.jpg', 'Forest'])
    expect(cell(w, 'Forest').classes()).toContain('thumb-cell--linked')
    await cell(w, 'Forest').trigger('click')
    expect(primary(w).attributes('disabled')).toBeDefined()
    expect(cell(w, 'Castle').find('.thumb-meta').text()).toBe('PNG · 2 KB')
  })

  it('search matches the title or the file name, and says when nothing matches', async () => {
    const w = await make()
    await w.find('.search-input').setValue('RIVER')
    expect(cells(w)).toHaveLength(1)
    await w.find('.search-input').setValue('zzz')
    expect(w.find('.picker-status').text()).toBe('No results.')
  })

  it('an empty library says how to start', async () => {
    api.GetAllPictures!.mockResolvedValue(null)
    const w = await make()
    expect(w.find('.picker-status').text()).toContain('No images in library yet')
  })

  it('a click selects, a second click deselects, and the button counts', async () => {
    const w = await make()
    await cell(w, 'Castle').trigger('click')
    await cell(w, 'river.jpg').trigger('click')
    expect(primary(w).text()).toBe('Add 2 Images')
    await cell(w, 'river.jpg').trigger('click')
    expect(primary(w).text()).toBe('Add Image')
    expect(w.find('.selection-hint').text()).toBe('1 image selected')
  })

  it('links the selected pictures to the item and hands them back', async () => {
    const w = await make()
    await cell(w, 'Castle').trigger('click')
    await cell(w, 'river.jpg').trigger('click')
    await primary(w).trigger('click')
    await flushPromises()
    expect(api.LinkImageToItem).toHaveBeenCalledWith('p1', 'item-1')
    expect(api.LinkImageToItem).toHaveBeenCalledWith('p2', 'item-1')
    expect((w.emitted('linked')![0]![0] as MediaItem[]).map(p => p.Id)).toEqual(['p1', 'p2'])
  })

  it('pick-only hands the picture back without linking, and offers no import', async () => {
    const w = await make({ pickOnly: true })
    expect(w.find('.btn-import').exists()).toBe(false)
    expect(w.find('.picker-title').text()).toBe('Choose Image')
    await cell(w, 'Castle').trigger('click')
    await primary(w).trigger('click')
    expect(api.LinkImageToItem).not.toHaveBeenCalled()
    expect((w.emitted('linked')![0]![0] as MediaItem[]).map(p => p.Id)).toEqual(['p1'])
  })

  it('imported files join the library and are handed back; a cancelled import does nothing', async () => {
    const w = await make()
    await w.find('.btn-import').trigger('click')
    await flushPromises()
    expect(w.emitted('linked')).toBeUndefined()
    api.AddImageToItem!.mockResolvedValue({ status: 'ok', Pictures: [pic('p9', 'New one')] })
    await w.find('.btn-import').trigger('click')
    await flushPromises()
    expect(api.AddImageToItem).toHaveBeenCalledWith('item-1')
    expect(cells(w)[0]!.find('.thumb-name').text()).toBe('New one')
    expect((w.emitted('linked')![0]![0] as MediaItem[]).map(p => p.Id)).toEqual(['p9'])
  })

  it('a library that cannot be loaded is logged and said, not left on "Loading…"', async () => {
    api.GetAllPictures!.mockRejectedValue(new Error('db locked'))
    const w = await make()
    expect(logError).toHaveBeenCalledWith('ImagePickerModal: GetAllPictures', expect.any(Error))
    expect(w.find('.picker-status').text()).not.toBe('Loading…')
    expect(w.find('[role="alert"]').text()).toContain('db locked')
  })

  it('a link that throws is logged and said, and the buttons come back', async () => {
    const w = await make()
    api.LinkImageToItem!.mockRejectedValue(new Error('disk full'))
    await cell(w, 'Castle').trigger('click')
    await primary(w).trigger('click')
    await flushPromises()
    expect(logError).toHaveBeenCalledWith('ImagePickerModal: LinkImageToItem', expect.any(Error))
    expect(w.find('[role="alert"]').text()).toContain('disk full')
    expect(primary(w).attributes('disabled')).toBeUndefined()
    expect(w.emitted('linked')).toBeUndefined()
  })

  it('an import that throws is logged and said, and the buttons come back', async () => {
    const w = await make()
    api.AddImageToItem!.mockRejectedValue(new Error('unreadable file'))
    await w.find('.btn-import').trigger('click')
    await flushPromises()
    expect(logError).toHaveBeenCalledWith('ImagePickerModal: AddImageToItem', expect.any(Error))
    expect(w.find('[role="alert"]').text()).toContain('unreadable file')
    expect(w.find('.btn-import').attributes('disabled')).toBeUndefined()
  })

  it('Cancel and the X close', async () => {
    const w = await make()
    await w.find('.btn-cancel').trigger('click')
    await w.find('.close-btn').trigger('click')
    expect(w.emitted('close')).toHaveLength(2)
  })
})
