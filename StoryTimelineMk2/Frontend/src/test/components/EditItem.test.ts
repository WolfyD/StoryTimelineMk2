import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

// Mock BackendAPI before importing the component
vi.mock('@/bridge/api', () => ({
  logError: vi.fn(),
  BackendAPI: {
    GetItemForEdit: vi.fn(),
    GetTimelineCharacters: vi.fn().mockResolvedValue([]),
    GetAllStories: vi.fn().mockResolvedValue([]),
    GetMaps: vi.fn().mockResolvedValue([]),
    SearchTags: vi.fn().mockResolvedValue([]),
    GetTopTags: vi.fn().mockResolvedValue([]),
    GetMiscSetting: vi.fn().mockResolvedValue({ status: 'ok', value: null }),
    SaveItem: vi.fn(),
    RemoveImageFromItem: vi.fn().mockResolvedValue({ status: 'ok' }),
    SearchBooks: vi.fn().mockResolvedValue([]),
    GetBookChapters: vi.fn().mockResolvedValue([]),
    DismissCharacterLink: vi.fn().mockResolvedValue(undefined),
    SaveCharacter: vi.fn(),
    SaveStory: vi.fn(),
    SaveBook: vi.fn(),
    SaveChapter: vi.fn(),
    OpenMapWindow: vi.fn().mockResolvedValue(undefined),
    onHostMessage: vi.fn(() => () => {}),
    WindowClose: vi.fn(),
    WindowGetMaximized: vi.fn().mockResolvedValue({ isMaximized: false }),
    WindowGetTopMost: vi.fn().mockResolvedValue({ isTopmost: false }),
    GetAppConfig: vi.fn().mockResolvedValue({ themeInitialized: true }),
    request: vi.fn(),
    send: vi.fn(),
  },
  // The browser build is the only host that needs the beforeunload guard, so the flag is on
  // here; nothing else in EditItem reads it, and the desktop close paths below are unaffected.
  IS_BROWSER_HOST: true,
}))

// Stub child components that are complex or canvas-dependent
vi.mock('@/components/LodDateInput.vue', () => ({
  default: {
    name: 'LodDateInput',
    template: '<div class="lod-date-input-stub"></div>',
    props: ['label', 'lodIndex', 'lodProfile', 'monthNames', 'monthLengths', 'seasonNames', 'weekCount', 'year', 'subtick'],
    emits: ['update:year', 'update:subtick'],
  },
}))

vi.mock('@/components/ImagePickerModal.vue', () => ({
  default: {
    name: 'ImagePickerModal',
    template: '<div class="image-picker-modal-stub"></div>',
    props: ['itemId', 'alreadyLinked'],
    emits: ['close', 'linked'],
  },
}))

import EditItem from '@/pages/EditItem.vue'
import { BackendAPI, logError } from '@/bridge/api'
import { blankCharacter } from '@/utils/characterItems'
import type { ItemForEdit } from '@/types/models'

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeItemForEdit(overrides: Partial<ItemForEdit> = {}): ItemForEdit {
  return {
    Item: {
      Id: 'existing-uuid-1234',
      Title: 'The Great War',
      Description: 'A pivotal conflict',
      Content: 'Extended notes here',
      StoryId: null,
      TypeId: 1,
      Year: 1914,
      EndYear: 1914,
      AbsoluteStart: 1914,
      AbsoluteEnd: 1914,
      BookTitle: '',
      Chapter: '',
      Page: '',
      Color: '#ff0000',
      CreationGranularity: 3,
      TimelineId: 1,
      ItemIndex: 0,
      ShowInNotes: true,
      Importance: 7,
      MinLodLevel: 3,
      LodVisibilityMask: 255,
    },
    Tags: [{ Id: 1, Name: 'war' }],
    Characters: [],
    Dismissals: [],
    StoryRefs: [],
    ChapterRefs: [],
    Calendar: {
      Id: 'cal_gregorian',
      Name: 'Gregorian',
      ShortName: 'Greg.',
      AlternateName: '',
      NameBefore0: 'BCE',
      NameAfter0: 'CE',
      LodProfileId: 'lod_default',
      YearDefinition: '{}',
      LodProfile: { Id: 'lod_default', Name: 'Default', Profile: [] },
    },
    Pictures: [],
    ...overrides,
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// Override URL search params before mounting
function setUrlParams(params: Record<string, string>) {
  const search = new URLSearchParams(params).toString()
  Object.defineProperty(window, 'location', {
    value: { ...window.location, search: search ? `?${search}` : '' },
    writable: true,
    configurable: true,
  })
}

let pinia: ReturnType<typeof createPinia>

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('EditItem page', () => {
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    vi.clearAllMocks()

    // Default: new item (no itemId)
    setUrlParams({ timelineId: '1', typeId: '1' })
  })

  // ── New item mode ─────────────────────────────────────────────────────────

  it('renders loading state initially', () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}))

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    expect(wrapper.find('.loading-screen').exists()).toBe(true)
    wrapper.unmount()
  })

  it('shows type selector in the rendered form (new item)', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    // Type selector is a <select> bound to item.TypeId
    const typeSelect = wrapper.find('select')
    expect(typeSelect.exists()).toBe(true)
    wrapper.unmount()
  })

  it('renders Save and Cancel buttons', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const buttons = wrapper.findAll('button')
    const labels = buttons.map(b => b.text().trim())
    expect(labels.some(l => l.includes('Save'))).toBe(true)
    expect(labels.some(l => l.includes('Cancel'))).toBe(true)
    wrapper.unmount()
  })

  it('title input is empty when creating a new item', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())

    // No itemId in URL → new item
    setUrlParams({ timelineId: '1', typeId: '1' })

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const titleInput = wrapper.find<HTMLInputElement>('input[type="text"]')
    expect(titleInput.element.value).toBe('')
    wrapper.unmount()
  })

  it('new item starts with the LOD mask the backend stub carries', async () => {
    const d = makeItemForEdit()
    d.Item.LodVisibilityMask = 0b1000   // only LOD index 3
    d.Calendar.LodProfile.Profile = [
      { index: 0, formatKey: 'Millennia', stepFraction: 1000 },
      { index: 3, formatKey: 'Years', stepFraction: 1 },
    ] as any
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(d)

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const active = wrapper.findAll('.lod-toggle-btn.active')
    expect(active.map(b => b.attributes('data-tip'))).toEqual(['Years'])
    wrapper.unmount()
  })

  // ── Existing item mode ────────────────────────────────────────────────────

  it('populates title from loaded item data when editing an existing item', async () => {
    setUrlParams({ timelineId: '1', itemId: 'existing-uuid-1234', typeId: '1' })

    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const titleInput = wrapper.find<HTMLInputElement>('input[placeholder="Item title"]')
    expect(titleInput.element.value).toBe('The Great War')
    wrapper.unmount()
  })

  it('shows description from loaded item when editing', async () => {
    setUrlParams({ timelineId: '1', itemId: 'existing-uuid-1234', typeId: '1' })

    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const descTextarea = wrapper.find<HTMLTextAreaElement>('textarea[placeholder="Short description"]')
    expect(descTextarea.element.value).toBe('A pivotal conflict')
    wrapper.unmount()
  })

  // ── Save logic ────────────────────────────────────────────────────────────

  it('calls BackendAPI.SaveItem when Save button is clicked', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    ;(BackendAPI.SaveItem as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', itemId: 'new-id' })

    const windowClose = vi.spyOn(window, 'close').mockImplementation(() => {})

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const saveBtn = wrapper.findAll('button').find(b => b.text().includes('Save'))
    expect(saveBtn).toBeDefined()
    await saveBtn!.trigger('click')
    await flushPromises()

    expect(BackendAPI.SaveItem).toHaveBeenCalledOnce()
    windowClose.mockRestore()
    wrapper.unmount()
  })

  it('calls window.close on save success when closeOnSuccess=true', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    ;(BackendAPI.SaveItem as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', itemId: 'new-id' })

    const windowClose = vi.spyOn(window, 'close').mockImplementation(() => {})

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const saveBtn = wrapper.findAll('button').find(b => b.text().includes('Save'))
    await saveBtn!.trigger('click')
    await flushPromises()

    expect(windowClose).toHaveBeenCalledOnce()
    windowClose.mockRestore()
    wrapper.unmount()
  })

  it('shows the save error message when SaveItem returns an error', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    ;(BackendAPI.SaveItem as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: 'error',
      message: 'DB error: constraint violation',
    })

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const saveBtn = wrapper.findAll('button').find(b => b.text().includes('Save'))
    await saveBtn!.trigger('click')
    await flushPromises()

    expect(wrapper.find('.save-error').exists()).toBe(true)
    expect(wrapper.find('.save-error').text()).toContain('DB error: constraint violation')
    wrapper.unmount()
  })

  it('does not show save error initially', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    expect(wrapper.find('.save-error').exists()).toBe(false)
    wrapper.unmount()
  })

  // ── Cancel button ─────────────────────────────────────────────────────────

  it('calls BackendAPI.WindowClose when Cancel is clicked', async () => {
    // Cancel goes through the bridge (window.close() is a no-op in WebView2
    // for windows the script didn't open).
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const cancelBtn = wrapper.findAll('button').find(b => b.text().includes('Cancel'))
    expect(cancelBtn).toBeDefined()
    await cancelBtn!.trigger('click')

    expect(BackendAPI.WindowClose).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  // ── TypeId changes ────────────────────────────────────────────────────────

  it('type selector renders the correct number of item type options', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    // ITEM_TYPES has 7 entries: Event, Period, Age, Picture, Note, Bookmark, Character
    // The first select in the form is the type selector
    const typeSelect = wrapper.find('select')
    expect(typeSelect.exists()).toBe(true)
    const options = typeSelect.findAll('option')
    expect(options.length).toBe(7)
    // Character is the character window's to hand out — unpickable on an item that is not one.
    expect(options[6]!.attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('type selector contains "Period" as an option', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const typeSelect = wrapper.find('select')
    const options = typeSelect.findAll('option')
    const optionTexts = options.map(o => o.text())
    expect(optionTexts).toContain('Period')
    expect(optionTexts).toContain('Event')
    expect(optionTexts).toContain('Age')
    wrapper.unmount()
  })

  // ── Color picker ──────────────────────────────────────────────────────────

  it('renders a color input for the item color', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const colorInput = wrapper.find('input[type="color"]')
    expect(colorInput.exists()).toBe(true)
    wrapper.unmount()
  })

  it('updating color input changes the bound color value', async () => {
    setUrlParams({ timelineId: '1', itemId: 'existing-uuid-1234', typeId: '1' })

    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())

    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const colorInput = wrapper.find('input[type="color"]')
    await colorInput.setValue('#00ff00')
    await wrapper.vm.$nextTick()

    expect((colorInput.element as HTMLInputElement).value).toBe('#00ff00')
    wrapper.unmount()
  })

  // ── Close confirmation / hotkeys ──────────────────────────────────────────

  it('Save comes before Cancel in the header', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const buttons = wrapper.findAll('.header-actions button')
    expect(buttons.map(b => b.text())).toEqual([expect.stringContaining('Save'), expect.stringContaining('Cancel')])
    expect(buttons.map(b => b.find('.btn-hint').text())).toEqual(['Ctrl+S', 'Esc'])
    wrapper.unmount()
  })

  it('Ctrl+S saves', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    ;(BackendAPI.SaveItem as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', itemId: 'new-id' })
    const windowClose = vi.spyOn(window, 'close').mockImplementation(() => {})
    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }))
    await flushPromises()

    expect(BackendAPI.SaveItem).toHaveBeenCalledOnce()
    windowClose.mockRestore()
    wrapper.unmount()
  })

  it('top tags render as click-to-add chips, hiding ones already on the item', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit({ Tags: [{ Id: 1, Name: 'war' }] }))
    ;(BackendAPI.GetTopTags as ReturnType<typeof vi.fn>).mockResolvedValueOnce([{ Id: 1, Name: 'war' }, { Id: 2, Name: 'politics' }])
    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    expect(wrapper.findAll('.chip-suggest').map(c => c.text())).toEqual(['+ politics'])
    await wrapper.find('.chip-suggest').trigger('click')
    expect(wrapper.findAll('.chip-suggest')).toHaveLength(0)
    expect(wrapper.findAll('.tag-chips .chip').map(c => c.text())).toEqual(['war ×', 'politics ×'])
    wrapper.unmount()
  })

  it('Side toggle writes Placement: Auto = 0, Above = 1, Below = 2', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    ;(BackendAPI.SaveItem as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', itemId: 'existing-uuid-1234' })
    const windowClose = vi.spyOn(window, 'close').mockImplementation(() => {})
    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const btns = wrapper.findAll('.seg-btn')
    expect(btns.map(b => b.text())).toEqual(['Auto', 'Above', 'Below'])
    expect(btns[0].classes()).toContain('active')   // fixture has no Placement → Auto

    await btns[2].trigger('click')
    expect(btns[2].classes()).toContain('active')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }))
    await flushPromises()
    // SaveItem receives the live item object — read Placement before it changes again
    expect((BackendAPI.SaveItem as ReturnType<typeof vi.fn>).mock.calls[0][0].Placement).toBe(2)

    await btns[0].trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }))
    await flushPromises()
    expect((BackendAPI.SaveItem as ReturnType<typeof vi.fn>).mock.calls[1][0].Placement).toBe(0)

    windowClose.mockRestore()
    wrapper.unmount()
  })

  // A newly attached character takes the timeline's default, the switch flips it, and the save
  // carries it — the appearance rows are deleted and reinserted, so a dropped field is silent.
  it('a character added to an item starts at the timeline default and the switch saves', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    ;(BackendAPI.GetTimelineCharacters as ReturnType<typeof vi.fn>).mockResolvedValue([
      { Id: 'char-1', Name: 'Ada', Color: '#fff', PortraitPath: null },
    ])
    ;(BackendAPI.GetMiscSetting as ReturnType<typeof vi.fn>).mockImplementation((key: string) =>
      Promise.resolve({ status: 'ok', value: key === 'appearance_default_mentioned_only' ? '1' : null }),
    )
    ;(BackendAPI.SaveItem as ReturnType<typeof vi.fn>).mockResolvedValue({ status: 'ok', itemId: 'existing-uuid-1234' })
    const windowClose = vi.spyOn(window, 'close').mockImplementation(() => {})
    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    // The Characters section starts expanded: picker → pick Ada → Add
    await wrapper.findAll('.btn-secondary').find(b => b.text() === '+ Add character')!.trigger('click')
    await wrapper.find('.picker-item').trigger('click')
    await wrapper.findAll('.picker-footer .btn-primary')[0].trigger('click')

    const presence = () => wrapper.find('.char-presence')
    expect(presence().text()).toBe('Mentioned')      // the timeline default said so

    await presence().trigger('click')
    expect(presence().text()).toBe('Present')

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }))
    await flushPromises()
    expect((BackendAPI.SaveItem as ReturnType<typeof vi.fn>).mock.calls[0][2]).toEqual([
      { CharacterId: 'char-1', Role: null, AutoDetected: false, MentionedOnly: false },
    ])

    windowClose.mockRestore()
    wrapper.unmount()
  })

  it('Cancel on a dirty form asks first; Discard then closes the window', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    const wrapper = mount(EditItem, { global: { plugins: [pinia] }, attachTo: document.body })
    await flushPromises()

    await wrapper.find('input[placeholder="Item title"]').setValue('Changed')
    await wrapper.findAll('button').find(b => b.text().includes('Cancel'))!.trigger('click')
    await flushPromises()

    expect(BackendAPI.WindowClose).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Discard changes?')

    await wrapper.findAll('button').find(b => b.text() === 'Discard')!.trigger('click')
    expect(BackendAPI.WindowClose).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('title-bar X on a dirty form asks first instead of closing', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    const wrapper = mount(EditItem, { global: { plugins: [pinia] }, attachTo: document.body })
    await flushPromises()

    await wrapper.find('input[placeholder="Item title"]').setValue('Changed')
    await wrapper.find('.tb-btn--close').trigger('click')
    await flushPromises()

    expect(BackendAPI.WindowClose).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Discard changes?')
    wrapper.unmount()
  })

  // The tab's own close never reaches requestClose(), so this listener is the only thing
  // standing between an unsaved item and a shut window in the browser build.
  it('closing the tab on a dirty form is blocked; a clean one goes quietly', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    const wrapper = mount(EditItem, { global: { plugins: [pinia] }, attachTo: document.body })
    await flushPromises()

    const unload = () => {
      const e = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(e)
      return e.defaultPrevented
    }

    expect(unload()).toBe(false)

    await wrapper.find('input[placeholder="Item title"]').setValue('Changed')
    expect(unload()).toBe(true)

    // Unmounting has to take the listener with it, or a closed window keeps blocking the next.
    wrapper.unmount()
    expect(unload()).toBe(false)
  })

  it('Escape and a CloseRequested push close a clean form without asking', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    const addListener = window.chrome!.webview!.addEventListener as unknown as ReturnType<typeof vi.fn>
    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(BackendAPI.WindowClose).toHaveBeenCalledTimes(1)

    const push = new MessageEvent('message', { data: JSON.stringify({ action: 'CloseRequested' }) })
    addListener.mock.calls.filter(c => c[0] === 'message').forEach(c => (c[1] as (e: MessageEvent) => void)(push))
    expect(BackendAPI.WindowClose).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).not.toContain('Discard changes?')
    wrapper.unmount()
  })

  // BL-87: the host reuses this one window, so a second open takes it over. Clean, it just loads;
  // dirty, it asks — otherwise opening another item is a silent way to lose a half-typed one.
  it('a LoadItem push over a dirty form asks before taking the window over', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    const addListener = window.chrome!.webview!.addEventListener as unknown as ReturnType<typeof vi.fn>
    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    const pushLoadItem = (itemId: string) => {
      const e = new MessageEvent('message', { data: JSON.stringify({ action: 'LoadItem', payload: { timelineId: 1, itemId } }) })
      addListener.mock.calls.filter(c => c[0] === 'message').forEach(c => (c[1] as (e: MessageEvent) => void)(e))
    }

    await wrapper.find('input[placeholder="Item title"]').setValue('Half-typed')
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockClear()
    pushLoadItem('other-item')
    await flushPromises()

    expect(BackendAPI.GetItemForEdit).not.toHaveBeenCalled()
    expect(BackendAPI.WindowClose).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Open the other item?')

    // Keep editing stays on this item and drops the request
    await wrapper.findAll('button').find(b => b.text() === 'Keep editing')!.trigger('click')
    await flushPromises()
    expect(BackendAPI.GetItemForEdit).not.toHaveBeenCalled()
    expect((wrapper.find('input[placeholder="Item title"]').element as HTMLInputElement).value).toBe('Half-typed')

    // Asked again, discarding loads the other item — and never closes the window
    pushLoadItem('other-item')
    await flushPromises()
    await wrapper.findAll('button').find(b => b.text() === 'Discard and open')!.trigger('click')
    await flushPromises()
    expect((BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mock.calls[0]![1]).toBe('other-item')
    expect(BackendAPI.WindowClose).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('a LoadItem push over a clean form loads straight away', async () => {
    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockResolvedValue(makeItemForEdit())
    const addListener = window.chrome!.webview!.addEventListener as unknown as ReturnType<typeof vi.fn>
    const wrapper = mount(EditItem, { global: { plugins: [pinia] } })
    await flushPromises()

    ;(BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mockClear()
    const e = new MessageEvent('message', { data: JSON.stringify({ action: 'LoadItem', payload: { timelineId: 1, itemId: 'other-item' } }) })
    addListener.mock.calls.filter(c => c[0] === 'message').forEach(c => (c[1] as (e: MessageEvent) => void)(e))
    await flushPromises()

    expect((BackendAPI.GetItemForEdit as ReturnType<typeof vi.fn>).mock.calls[0]![1]).toBe('other-item')
    expect(wrapper.text()).not.toContain('Open the other item?')
    wrapper.unmount()
  })
})

// ── Every section, every failure ──────────────────────────────────────────────

const api = BackendAPI as unknown as Record<string, ReturnType<typeof vi.fn>>
const ada = { ...blankCharacter(1), Id: 'c-ada', Name: 'Ada Lovelace', FirstName: 'Ada', LastName: 'Lovelace', Color: '#123456' }
const bo  = { ...blankCharacter(1), Id: 'c-bo', Name: 'Bo', FirstName: 'Bo', LastName: '', Color: '#654321', PortraitPath: 'bo.png' }

// World → Helim (a door) → Market. Only the world has a picture to crop.
function makeMaps(): any[] {
  return [
    { Id: 'm-world', TimelineId: 1, Name: 'World', PictureId: 'p', OverviewPath: 'world_ov.png', PicturePath: 'world.png', PictureWidth: 3000, PictureHeight: 1500,
      Locations: [{ Id: 'l-helim', MapId: 'm-world', Name: 'Helim', X: 0.25, Y: 0.5, Color: '#ff0000', ChildMapId: 'm-helim' }] },
    { Id: 'm-helim', TimelineId: 1, Name: 'Helim map', PictureId: null, OverviewPath: null, PicturePath: null, PictureWidth: 0, PictureHeight: 0,
      Locations: [{ Id: 'l-market', MapId: 'm-helim', Name: 'Market', X: 0.1, Y: 0.2, Color: null, ChildMapId: null }] },
  ]
}

const pic = (id: string) => ({ Id: id, FileName: `${id}.png`, Title: `Pic ${id}`, FilePath: `${id}.png`, ThumbPath: `${id}_t.png` }) as any

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

describe('EditItem — every section, every failure', () => {
  let closeSpy: ReturnType<typeof vi.spyOn>
  // Every subscriber, not the last: the theme listens too.
  let hostCbs: ((m: any) => void)[] = []
  const host = (m: any) => hostCbs.forEach(cb => cb(m))
  // A test that fails before its unmount would leave its window shortcuts listening, and every
  // later test would save through it too.
  let live: VueWrapper[] = []

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    vi.clearAllMocks()
    // clearAllMocks keeps implementations, and the block above leaves some behind.
    api.GetTimelineCharacters!.mockResolvedValue([])
    api.GetAllStories!.mockResolvedValue([])
    api.GetMaps!.mockResolvedValue([])
    api.SearchTags!.mockResolvedValue([])
    api.GetTopTags!.mockResolvedValue([])
    api.GetMiscSetting!.mockResolvedValue({ status: 'ok', value: null })
    api.SearchBooks!.mockResolvedValue([])
    api.GetBookChapters!.mockResolvedValue([])
    api.RemoveImageFromItem!.mockResolvedValue({ status: 'ok' })
    api.SaveItem!.mockResolvedValue({ status: 'ok', itemId: 'existing-uuid-1234' })
    hostCbs = []
    api.onHostMessage!.mockImplementation((cb: (m: any) => void) => { hostCbs.push(cb); return () => {} })
    closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {})
  })

  afterEach(() => {
    for (const w of live) if (w.exists()) w.unmount()
    live = []
    closeSpy.mockRestore()
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  const EXISTING = { timelineId: '1', itemId: 'existing-uuid-1234', typeId: '1' }

  async function open(data: ItemForEdit = makeItemForEdit(), params: Record<string, string> = EXISTING) {
    setUrlParams(params)
    api.GetItemForEdit!.mockResolvedValue(data)
    const w = mount(EditItem, { global: { plugins: [pinia] }, attachTo: document.body })
    live.push(w)
    await flushPromises()
    return w
  }

  const btn = (w: VueWrapper, text: string) => w.findAll('button').find(b => b.text().trim() === text)
  const ctrlS = async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true })); await flushPromises() }
  const saved = (n = 0) => api.SaveItem!.mock.calls[n]!
  const err = (w: VueWrapper) => w.find('.save-error').text()
  const logged = (where: string) => expect(logError).toHaveBeenCalledWith(where, expect.anything())

  // ── Load ────────────────────────────────────────────────────────────────

  it('a new item at a mid-year canvas spot takes the stub colour and picks the season granularity', async () => {
    const d = makeItemForEdit({ Item: { ...makeItemForEdit().Item, Color: '#abcdef' } })
    d.Calendar.LodProfile.Profile = [
      { index: 3, formatKey: 'Years', stepFraction: 1 },
      { index: 4, formatKey: 'Seasons', stepFraction: 0.25 },
      { index: 5, formatKey: 'Months', stepFraction: 1 / 12 },
    ] as any
    const w = await open(d, { timelineId: '1', typeId: '1', year: '1914.5', granularity: '3' })
    api.SaveItem!.mockImplementationOnce(async (it: any) => ({ status: 'ok', itemId: it.Id }))

    expect(w.find('.item-id-label').text()).toBe('')
    expect((w.find('input[placeholder="Item title"]').element as HTMLInputElement).value).toBe('')
    expect((w.find('input[type="color"]').element as HTMLInputElement).value).toBe('#abcdef')
    expect((w.findAll('select')[1]!.element as HTMLSelectElement).value).toBe('4')
    await ctrlS()
    expect(saved()[0]).toMatchObject({ Year: 1914, CreationGranularity: 4, TimelineId: 1, TypeId: 1 })
    expect(saved()[0].Id).toMatch(/^[0-9a-f-]{36}$/)   // a fresh id, not the stub's
    w.unmount()
  })

  it('an existing item shows its short id, tags, title in the bar and type pill', async () => {
    const w = await open()
    expect(w.find('.item-id-label').text()).toBe('existing')
    expect(w.find('.type-pill').text()).toBe('Event')
    expect(w.findAll('.tag-chips .chip').map(c => c.text())).toEqual(['war ×'])
    expect(w.text()).toContain('The Great War')
    w.unmount()
  })

  it('a failed load is logged and said, and nothing can save the blank form', async () => {
    setUrlParams(EXISTING)
    api.GetItemForEdit!.mockRejectedValue(new Error('gone'))
    const w = mount(EditItem, { global: { plugins: [pinia] }, attachTo: document.body })
    live.push(w)
    await flushPromises()

    expect(err(w)).toBe('Could not load this item: gone')
    logged('EditItem: loadData error')
    expect(w.find('.header-actions .btn-primary').attributes('disabled')).toBeDefined()
    await ctrlS()
    expect(api.SaveItem).not.toHaveBeenCalled()
    w.unmount()
  })

  it('the most-used tags failing to load is logged and said', async () => {
    api.GetTopTags!.mockRejectedValue(new Error('tags down'))
    const w = await open()
    expect(err(w)).toContain('tags down')
    logged('EditItem: GetTopTags error')
    w.unmount()
  })

  // ── Header: colour ──────────────────────────────────────────────────────

  it('Random rolls a colour; the palette sets one, marks it and closes; a click outside closes it', async () => {
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const w = await open()
    await w.find('.color-tool[aria-label="Random"]').trigger('click')
    expect((w.find('input[type="color"]').element as HTMLInputElement).value).toBe('#800000')
    rnd.mockRestore()

    const palette = () => w.find('.color-tool[aria-label="Palette"]')
    await palette().trigger('click')
    const swatches = w.findAll('.color-swatch')
    expect(swatches.length).toBeGreaterThan(1)
    const pick = swatches[1]!.attributes('aria-label')!
    await swatches[1]!.trigger('click')
    expect(w.find('.color-palette').exists()).toBe(false)
    expect((w.find('input[type="color"]').element as HTMLInputElement).value).toBe(pick)

    await palette().trigger('click')
    expect(w.find('.color-swatch.active').attributes('aria-label')).toBe(pick)
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await flushPromises()
    expect(w.find('.color-palette').exists()).toBe(false)
    w.unmount()
  })

  // ── Type-dependent fields ───────────────────────────────────────────────

  it('each type shows only the switches that change how it is drawn', async () => {
    const w = await open()
    const labels = () => w.findAll('.checkbox-field label').map(l => l.text().trim())
    const typeSel = w.findAll('select')[0]!

    expect(labels()).toEqual(['Show in notes', 'Centered'])
    expect(w.findAll('.seg-btn')).toHaveLength(3)

    await typeSel.setValue('2')   // Period: open ends, end date, still a side
    expect(labels()).toEqual(['Show in notes', 'Open start', 'Open end'])
    expect(w.findAllComponents({ name: 'LodDateInput' })).toHaveLength(2)
    await w.findAll('.checkbox-field input')[1]!.setValue(true)
    expect(labels()).toContain('Fade out')

    await typeSel.setValue('3')   // Age: no side of the axis
    expect(w.findAll('.seg-btn')).toHaveLength(0)

    await typeSel.setValue('4')   // Picture: caption strip
    expect(labels()).toEqual(['Show in notes', 'Show title'])

    await typeSel.setValue('6')   // Bookmark: nothing to switch
    expect(labels()).toEqual(['Show in notes'])
    expect(w.findAllComponents({ name: 'LodDateInput' })).toHaveLength(1)
    w.unmount()
  })

  it('a range saves its own end; a point ends where it starts', async () => {
    const w = await open()
    const dates = () => w.findAllComponents({ name: 'LodDateInput' })
    dates()[0]!.vm.$emit('update:year', 1900)
    await ctrlS()
    expect(saved()[0]).toMatchObject({ Year: 1900, EndYear: 1900 })

    await w.findAll('select')[0]!.setValue('2')
    dates()[1]!.vm.$emit('update:year', 1950)
    await ctrlS()
    expect(saved(1)[0]).toMatchObject({ Year: 1900, EndYear: 1950, TypeId: 2 })
    w.unmount()
  })

  it('importance, show-in-notes and the item notes save', async () => {
    const w = await open()
    await w.find('input[type="range"]').setValue(9)
    expect(w.text()).toContain('Importance (9)')
    await w.findAll('.checkbox-field input')[0]!.setValue(false)

    expect(w.find('.item-notes textarea').exists()).toBe(false)
    await w.find('.item-notes .collapsible-header').trigger('click')
    await w.find('.item-notes textarea').setValue('only for me')
    await ctrlS()
    expect(saved()[0]).toMatchObject({ Importance: 9, ShowInNotes: false, ItemNotes: 'only for me' })
    w.unmount()
  })

  // ── Tags ────────────────────────────────────────────────────────────────

  it('Enter adds a trimmed lower-case tag once; blank adds nothing; × removes', async () => {
    const w = await open()
    const input = w.find('.tag-inline-input')
    await input.setValue('  Politics ')
    await input.trigger('keydown', { key: 'Enter' })
    expect((input.element as HTMLInputElement).value).toBe('')
    await input.setValue('politics')
    await input.trigger('keydown', { key: 'Enter' })
    await input.setValue('   ')
    await input.trigger('keydown', { key: 'Enter' })
    expect(w.findAll('.tag-chips .chip').map(c => c.text())).toEqual(['war ×', 'politics ×'])

    await w.findAll('.chip-remove')[0]!.trigger('click')
    await ctrlS()
    expect(saved()[1]).toEqual(['politics'])
    w.unmount()
  })

  it('typing searches after a pause, a suggestion adds itself, and blur or an emptied box hides them', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    api.SearchTags!.mockResolvedValue([{ Id: 5, Name: 'warfare' }])
    const w = await open()
    const input = w.find('.tag-inline-input')

    await input.setValue('wa')
    expect(api.SearchTags).not.toHaveBeenCalled()
    vi.advanceTimersByTime(200)
    await flushPromises()
    expect(api.SearchTags).toHaveBeenCalledWith('wa')
    await w.find('.suggestion-item').trigger('mousedown')
    expect(w.findAll('.tag-chips .chip').map(c => c.text())).toEqual(['war ×', 'warfare ×'])
    expect(w.find('.suggestion-item').exists()).toBe(false)

    await input.setValue('wa')
    vi.advanceTimersByTime(200)
    await flushPromises()
    expect(w.find('.suggestion-item').exists()).toBe(true)
    await input.trigger('blur')
    vi.advanceTimersByTime(150)
    await flushPromises()
    expect(w.find('.suggestion-item').exists()).toBe(false)

    await input.setValue('wa')
    vi.advanceTimersByTime(200)
    await flushPromises()
    await input.setValue('')
    expect(w.find('.suggestion-item').exists()).toBe(false)
    w.unmount()
  })

  it('a tag added before the pause runs out does not search for nothing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    api.SearchTags!.mockResolvedValue([{ Id: 9, Name: 'politics' }])
    const w = await open()
    const input = w.find('.tag-inline-input')
    await input.setValue('po')
    await input.trigger('keydown', { key: 'Enter' })
    vi.advanceTimersByTime(200)
    await flushPromises()
    expect(api.SearchTags).not.toHaveBeenCalled()
    expect(w.find('.suggestion-item').exists()).toBe(false)
    w.unmount()
  })

  it('closing the editor with a tag or book search still waiting runs neither', async () => {
    // A pending search outlived the window and fired into whatever ran next.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const w = await open()
    await w.find('.tag-inline-input').setValue('po')
    await w.find('input[placeholder="Book title…"]').setValue('Du')
    w.unmount()
    vi.advanceTimersByTime(300)
    await flushPromises()
    expect(api.SearchTags).not.toHaveBeenCalled()
    expect(api.SearchBooks).not.toHaveBeenCalled()
  })

  it('a search answering after its tag was added does not pop the list back up', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const late = deferred<any[]>()
    api.SearchTags!.mockReturnValue(late.promise)
    const w = await open()
    const input = w.find('.tag-inline-input')
    await input.setValue('wa')
    vi.advanceTimersByTime(200)
    await input.trigger('keydown', { key: 'Enter' })
    late.resolve([{ Id: 5, Name: 'warfare' }])
    await flushPromises()
    expect(w.find('.suggestion-item').exists()).toBe(false)
    w.unmount()
  })

  it('a failed tag search is logged and said', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    api.SearchTags!.mockRejectedValue(new Error('search down'))
    const w = await open()
    await w.find('.tag-inline-input').setValue('wa')
    vi.advanceTimersByTime(200)
    await flushPromises()
    expect(err(w)).toContain('search down')
    logged('EditItem: SearchTags error')
    w.unmount()
  })

  // ── Images ──────────────────────────────────────────────────────────────

  it('images list with a removal that unlinks them; none says so', async () => {
    const w = await open(makeItemForEdit({ Pictures: [pic('p1'), pic('p2')] }))
    expect(w.findAll('.image-thumb')).toHaveLength(2)
    await w.findAll('.image-thumb .btn-icon--danger')[0]!.trigger('click')
    await flushPromises()
    expect(api.RemoveImageFromItem).toHaveBeenCalledWith('p1', 'existing-uuid-1234')
    expect(w.findAll('.image-label').map(l => l.text())).toEqual(['Pic p2'])
    await w.find('.image-thumb .btn-icon--danger').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('No images attached.')
    w.unmount()
  })

  it('an image whose removal failed stays, and the failure is logged and said', async () => {
    const w = await open(makeItemForEdit({ Pictures: [pic('p1')] }))
    api.RemoveImageFromItem!.mockRejectedValueOnce(new Error('locked'))
    await w.find('.image-thumb .btn-icon--danger').trigger('click')
    await flushPromises()
    expect(w.findAll('.image-thumb')).toHaveLength(1)
    expect(err(w)).toContain('locked')
    logged('EditItem: RemoveImageFromItem error')

    api.RemoveImageFromItem!.mockResolvedValueOnce({ status: 'error', message: 'nope' })
    await w.find('.image-thumb .btn-icon--danger').trigger('click')
    await flushPromises()
    expect(w.findAll('.image-thumb')).toHaveLength(1)
    expect(err(w)).toContain('nope')
    w.unmount()
  })

  it('adding an image to a new item saves it first without closing; a failed save opens no picker', async () => {
    const w = await open(makeItemForEdit(), { timelineId: '1', typeId: '1' })
    api.SaveItem!.mockResolvedValueOnce({ status: 'error', message: 'disk full' })
    await btn(w, '+ Add Image')!.trigger('click')
    await flushPromises()
    expect(w.find('.image-picker-modal-stub').exists()).toBe(false)
    expect(err(w)).toBe('disk full')

    api.SaveItem!.mockResolvedValueOnce({ status: 'ok', itemId: 'fresh-id-0001' })
    await btn(w, '+ Add Image')!.trigger('click')
    await flushPromises()
    expect(closeSpy).not.toHaveBeenCalled()
    expect(w.find('.item-id-label').text()).toBe('fresh-id')
    const picker = w.findComponent({ name: 'ImagePickerModal' })
    expect(picker.props('itemId')).toBe('fresh-id-0001')

    picker.vm.$emit('linked', [pic('p1'), pic('p1')])
    await flushPromises()
    expect(w.findAll('.image-thumb')).toHaveLength(1)
    expect(w.find('.image-picker-modal-stub').exists()).toBe(false)

    // An item already saved goes straight to the picker; close just closes it
    await btn(w, '+ Add Image')!.trigger('click')
    await flushPromises()
    expect(api.SaveItem).toHaveBeenCalledTimes(2)
    expect(w.findComponent({ name: 'ImagePickerModal' }).props('alreadyLinked')).toEqual(['p1'])
    w.findComponent({ name: 'ImagePickerModal' }).vm.$emit('close')
    await flushPromises()
    expect(w.find('.image-picker-modal-stub').exists()).toBe(false)
    w.unmount()
  })

  // ── Place ───────────────────────────────────────────────────────────────

  it('the place picker lists maps and pins as a tree, filters, and says why it is empty', async () => {
    let w = await open()
    expect(w.text()).toContain('Nowhere in particular.')
    await btn(w, '+ Set place')!.trigger('click')
    expect(w.find('.picker-empty').text()).toBe('No places pinned yet — open the Map window and pin some.')
    w.unmount()

    api.GetMaps!.mockResolvedValue(makeMaps())
    w = await open()
    await btn(w, '+ Set place')!.trigger('click')
    const rows = () => w.findAll('.picker-list .picker-item')
    expect(rows().map(r => r.text())).toEqual(['World', 'Helim', 'Market'])
    expect(rows()[0]!.classes()).toContain('is-map')
    expect(rows()[2]!.attributes('style')).toContain('padding-left: 34px')

    await w.find('input[placeholder="Search places…"]').setValue('mark')
    expect(rows().map(r => r.text())).toEqual(['World', 'Helim', 'Market'])
    await w.find('input[placeholder="Search places…"]').setValue('zzz')
    expect(w.find('.picker-empty').text()).toBe('No place by that name.')

    await w.find('input[placeholder="Search places…"]').setValue('')
    await rows()[0]!.trigger('click')   // a map is not a place
    expect(w.find('input[placeholder="Search places…"]').exists()).toBe(true)
    await btn(w, 'Cancel')!.trigger('click')
    expect(w.find('input[placeholder="Search places…"]').exists()).toBe(false)
    w.unmount()
  })

  it('a picked place shows its trail and a crop of the map, and Clear lets it go', async () => {
    api.GetMaps!.mockResolvedValue(makeMaps())
    const w = await open()
    await btn(w, '+ Set place')!.trigger('click')
    await w.findAll('.picker-list .picker-item')[1]!.trigger('click')   // Helim, on the world map

    expect(w.find('input[placeholder="Search places…"]').exists()).toBe(false)
    expect(w.findAll('.place-step').map(s => s.text())).toEqual(['World', 'Helim'])
    expect(w.find('.place-step.here').text()).toBe('Helim')
    const crop = w.find('.place-crop').attributes('style')!
    expect(crop).toContain('world_ov.png')
    expect(crop).toContain('400% auto')
    expect(crop).toContain('25% 50%')
    expect(w.find('.place-dot').attributes('style')).toContain('left: 25%')
    await ctrlS()
    expect(saved()[0].LocationId).toBe('l-helim')

    await btn(w, 'Change')!.trigger('click')
    expect(w.find('.picker-item.selected').text()).toBe('Helim')
    await w.findAll('.picker-list .picker-item')[2]!.trigger('click')   // Market: its map has no picture
    expect(w.findAll('.place-step').map(s => s.text())).toEqual(['World', 'Helim', 'Market'])
    expect(w.find('.place-crop').exists()).toBe(false)

    await btn(w, 'Clear')!.trigger('click')
    expect(w.text()).toContain('Nowhere in particular.')
    w.unmount()
  })

  it('Show on map opens the map on the pin; a failure is logged and said', async () => {
    api.GetMaps!.mockResolvedValue(makeMaps())
    api.OpenMapWindow!.mockResolvedValueOnce(undefined)
    const w = await open(makeItemForEdit({ Item: { ...makeItemForEdit().Item, LocationId: 'l-market' } }))
    await btn(w, 'Show on map')!.trigger('click')
    expect(api.OpenMapWindow).toHaveBeenCalledWith(1, 'm-helim', 'l-market')

    api.OpenMapWindow!.mockRejectedValueOnce(new Error('no window'))
    await btn(w, 'Show on map')!.trigger('click')
    await flushPromises()
    expect(err(w)).toContain('Could not open the map')
    logged('EditItem: OpenMapWindow error')
    w.unmount()
  })

  it('places named in the text are offered, minus the one already set', async () => {
    api.GetMaps!.mockResolvedValue(makeMaps())
    const w = await open(makeItemForEdit({ Item: { ...makeItemForEdit().Item, Description: 'Met in Helim', Content: 'then the Market, and Helim again' } }))
    const offers = () => w.findAll('.place-suggest .chip-suggest').map(c => c.text())
    expect(offers()).toEqual(['+ World › Helim', '+ World › Helim › Market'])
    await w.findAll('.place-suggest .chip-suggest')[1]!.trigger('click')
    expect(w.find('.place-step.here').text()).toBe('Market')
    expect(offers()).toEqual(['+ World › Helim'])
    w.unmount()
  })

  // ── Characters ──────────────────────────────────────────────────────────

  it('the character picker filters, skips the linked, says why it is empty, and adds with a role', async () => {
    api.GetTimelineCharacters!.mockResolvedValue([ada, bo])
    const w = await open()
    await btn(w, '+ Add character')!.trigger('click')
    const names = () => w.findAll('.picker-list .picker-item').map(r => r.text())
    expect(names()).toEqual(['AL Ada Lovelace', 'Bo'])
    expect(w.find('.picker-list .picker-item img').attributes('alt')).toBe('Bo')
    const add = () => w.findAll('.picker-footer .btn-primary')[0]!
    expect(add().attributes('disabled')).toBeDefined()

    await w.find('input[placeholder="Filter…"]').setValue('ADA')
    expect(names()).toEqual(['AL Ada Lovelace'])
    await w.find('.picker-list .picker-item').trigger('click')
    expect(w.find('.picker-item.selected').exists()).toBe(true)
    await w.find('.picker-role input').setValue('inventor')
    await add().trigger('click')
    expect(w.find('input[placeholder="Filter…"]').exists()).toBe(false)

    await btn(w, '+ Add character')!.trigger('click')
    expect(names()).toEqual(['Bo'])   // Ada is already on the item, and the filter started over
    await w.find('input[placeholder="Filter…"]').setValue('zed')
    expect(w.find('.picker-empty').text()).toBe('No one by that name yet.')
    await w.find('.picker-header .btn-icon').trigger('click')
    expect(w.find('input[placeholder="Filter…"]').exists()).toBe(false)

    expect(w.find('.char-ref .char-avatar').text()).toBe('AL')
    await ctrlS()
    expect(saved()[2]).toEqual([{ CharacterId: 'c-ada', Role: 'inventor', AutoDetected: false, MentionedOnly: false }])
    w.unmount()
  })

  it('no characters at all says so', async () => {
    const w = await open()
    await btn(w, '+ Add character')!.trigger('click')
    expect(w.find('.picker-empty').text()).toBe('No characters found.')
    w.unmount()
  })

  it('a character made from the filter is selected; a failed one is logged and said', async () => {
    api.SaveCharacter!.mockResolvedValueOnce({ status: 'ok', character: { ...ada, Id: 'c-new', Name: 'Zed' } })
    const w = await open()
    await btn(w, '+ Add character')!.trigger('click')
    await w.find('input[placeholder="Filter…"]').setValue('  Zed ')
    await w.find('.picker-new').trigger('click')
    await flushPromises()
    expect(api.SaveCharacter!.mock.calls[0]![0]).toMatchObject({ Name: 'Zed', TimelineId: 1 })
    expect(w.find('.picker-item.selected').text()).toContain('Zed')
    expect(w.find('.picker-new').exists()).toBe(false)   // the filter was emptied

    await w.find('input[placeholder="Filter…"]').setValue('Yan')
    api.SaveCharacter!.mockResolvedValueOnce({ status: 'error' })
    await w.find('.picker-new').trigger('click')
    await flushPromises()
    expect(err(w)).toContain('Could not create the character')
    logged('EditItem: createCharacter error')
    w.unmount()
  })

  it('a row shows the portrait or initials, edits its role, and removing it is remembered', async () => {
    api.GetTimelineCharacters!.mockResolvedValue([ada, bo])
    const w = await open(makeItemForEdit({
      Item: { ...makeItemForEdit().Item, Description: 'Bo and Ada' },
      Characters: [
        { CharacterId: 'c-ada', CharacterName: 'Ada Lovelace', CharacterColor: '#123456', Role: 'lead', MentionedOnly: false },
        { CharacterId: 'c-bo', CharacterName: 'Bo', CharacterColor: '#654321', Role: null, MentionedOnly: true },
      ] as any,
    }))
    const rows = () => w.findAll('.char-ref')
    expect(rows()[0]!.find('.char-avatar').text()).toBe('AL')
    expect(rows()[1]!.find('.char-avatar img').attributes('alt')).toBe('Bo')
    expect(rows()[1]!.find('.char-presence').text()).toBe('Mentioned')

    await rows()[0]!.find('.char-role-input').setValue('')
    await rows()[1]!.find('.btn-icon').trigger('click')
    await flushPromises()
    expect(api.DismissCharacterLink).toHaveBeenCalledWith('existing-uuid-1234', 'c-bo')

    // Bo is named in the description, but a removal is an answer: blur does not bring him back
    await w.find('textarea[placeholder="Short description"]').trigger('blur')
    expect(rows().map(r => r.find('.char-name').text())).toEqual(['Ada Lovelace'])
    await ctrlS()
    expect(saved()[2]).toEqual([{ CharacterId: 'c-ada', Role: null, AutoDetected: false, MentionedOnly: false }])

    api.DismissCharacterLink!.mockRejectedValueOnce(new Error('db busy'))
    await rows()[0]!.find('.btn-icon').trigger('click')
    await flushPromises()
    expect(err(w)).toContain('Could not remember that removal')
    logged('EditItem: DismissCharacterLink error')
    w.unmount()
  })

  it('names in the text attach on blur, marked as found, skipping the dismissed', async () => {
    api.GetTimelineCharacters!.mockResolvedValue([ada, bo])
    const w = await open(makeItemForEdit({ Dismissals: ['c-bo'] }))
    const content = () => w.find('textarea[placeholder="Full content / notes…"]')
    await content().setValue('Ada met Bo')
    await content().trigger('blur')
    expect(w.findAll('.char-ref .char-name').map(n => n.text())).toEqual(['Ada Lovelace'])
    expect(w.find('.char-auto').exists()).toBe(true)
    await content().trigger('blur')
    expect(w.findAll('.char-ref')).toHaveLength(1)
    await ctrlS()
    expect(saved()[2]).toEqual([{ CharacterId: 'c-ada', Role: null, AutoDetected: true, MentionedOnly: false }])
    w.unmount()
  })

  it('the Place, Characters and Stories sections fold', async () => {
    const w = await open()
    for (const [title, button] of [['Place', '+ Set place'], ['Characters', '+ Add character'], ['Stories & Books', '+ Link story']]) {
      expect(btn(w, button!)).toBeDefined()
      await w.findAll('.collapsible-header').find(h => h.find('.section-title').text() === title)!.trigger('click')
      expect(btn(w, button!)).toBeUndefined()
    }
    w.unmount()
  })

  // ── Stories ─────────────────────────────────────────────────────────────

  it('stories link and unlink from the picker, filter, and chips remove', async () => {
    api.GetAllStories!.mockResolvedValue([{ Id: 's1', Title: 'The Saga', Description: null }, { Id: 's2', Title: 'Side Tale', Description: null }])
    const w = await open()
    await btn(w, '+ Link story')!.trigger('click')
    expect(btn(w, 'Close')).toBeDefined()
    const options = () => w.findAll('.story-option')
    await options()[0]!.find('input').trigger('change')
    await options()[1]!.find('input').trigger('change')
    expect(w.findAll('.ref-chips .chip').map(c => c.text())).toEqual(['The Saga ×', 'Side Tale ×'])
    await options()[1]!.find('input').trigger('change')
    expect(w.findAll('.ref-chips .chip')).toHaveLength(1)

    await w.find('.story-filter').setValue('SIDE')
    expect(options().map(o => o.text())).toEqual(['Side Tale'])
    await w.find('.story-filter').setValue('side tale')
    expect(w.find('.picker-new').exists()).toBe(false)   // only a title nobody has is offered as new

    await w.find('.ref-chips .chip-remove').trigger('click')
    await ctrlS()
    expect(saved()[3]).toEqual([])
    await btn(w, 'Close')!.trigger('click')
    expect(w.find('.story-filter').exists()).toBe(false)
    w.unmount()
  })

  it('a new story from the filter is made and linked by button or Enter; a failure is logged and said', async () => {
    api.SaveStory!
      .mockResolvedValueOnce({ status: 'ok', story: { Id: 's9', Title: 'Fresh', Description: null } })
      .mockResolvedValueOnce({ status: 'ok', story: { Id: 's10', Title: 'Second', Description: null } })
      .mockResolvedValueOnce({ status: 'error' })
    const w = await open()
    await btn(w, '+ Link story')!.trigger('click')
    expect(w.text()).toContain('No stories yet — type a title to add one.')

    await w.find('.story-filter').setValue(' Fresh ')
    await w.find('.picker-new').trigger('click')
    await flushPromises()
    expect(api.SaveStory!.mock.calls[0]![0]).toMatchObject({ Title: 'Fresh' })
    expect((w.find('.story-filter').element as HTMLInputElement).value).toBe('')

    await w.find('.story-filter').setValue('Second')
    await w.find('.story-filter').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(w.findAll('.ref-chips .chip').map(c => c.text())).toEqual(['Fresh ×', 'Second ×'])

    await w.find('.story-filter').setValue('Third')
    await w.find('.picker-new').trigger('click')
    await flushPromises()
    expect(err(w)).toContain('Could not create the story')
    logged('EditItem: createStory error')
    w.unmount()
  })

  it('a story renamed elsewhere renames its chip; a failed reload is logged and said', async () => {
    const w = await open(makeItemForEdit({ StoryRefs: [{ StoryId: 's1', StoryTitle: 'Old name' }] }))
    host({ action: 'SomethingElse' })
    expect(api.GetAllStories).toHaveBeenCalledTimes(1)

    api.GetAllStories!.mockResolvedValueOnce([{ Id: 's1', Title: 'New name', Description: null }])
    host({ action: 'StoriesChanged' })
    await flushPromises()
    expect(w.find('.ref-chips .chip').text()).toBe('New name ×')

    api.GetAllStories!.mockRejectedValueOnce(new Error('offline'))
    host({ action: 'StoriesChanged' })
    await flushPromises()
    expect(err(w)).toContain('Could not reload the stories')
    logged('EditItem: StoriesChanged reload error')
    w.unmount()
  })

  // ── Books & chapters ────────────────────────────────────────────────────

  const dune = { Id: 'b1', Title: 'Dune', Author: null }
  const chapters = [{ Id: 'ch1', BookId: 'b1', Number: 1, Title: 'Desert' }, { Id: 'ch2', BookId: 'b1', Number: 2, Title: null }]

  it('a book is searched, picked, and its chapters added once each; × removes one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    api.SearchBooks!.mockResolvedValue([dune])
    api.GetBookChapters!.mockResolvedValue(chapters)
    const w = await open()
    const search = w.find('input[placeholder="Book title…"]')
    await search.setValue('Du')
    expect(w.find('.suggestion-new').text()).toContain('Du')   // offered as new until the search says otherwise
    vi.advanceTimersByTime(250)
    await flushPromises()
    expect(api.SearchBooks).toHaveBeenCalledWith('Du')
    await w.findAll('.suggestion-item')[0]!.trigger('mousedown')
    await flushPromises()
    expect(api.GetBookChapters).toHaveBeenCalledWith('b1')
    expect((search.element as HTMLInputElement).value).toBe('Dune')
    expect(btn(w, '+ New chapter 3')).toBeDefined()

    const chapterSel = () => w.findAll('select').at(-1)!
    expect(chapterSel().findAll('option').map(o => o.text())).toEqual(['Select chapter…', '1 — Desert', '2'])
    await chapterSel().setValue('ch1')
    await btn(w, '+ Add')!.trigger('click')
    await chapterSel().setValue('ch1')
    await btn(w, '+ Add')!.trigger('click')
    await chapterSel().setValue('ch2')
    await btn(w, '+ Add')!.trigger('click')
    expect(w.findAll('.chapter-ref').map(r => r.text())).toEqual(['DuneCh. 1 — Desert×', 'DuneCh. 2×'])

    await w.findAll('.chapter-ref .btn-icon')[0]!.trigger('click')
    await ctrlS()
    expect(saved()[4]).toEqual(['ch2'])

    await search.setValue('')
    expect(w.find('.suggestions').exists()).toBe(false)
    w.unmount()
  })

  it('a new book and a new chapter are made from the search box; failures are logged and said', async () => {
    api.SaveBook!.mockResolvedValueOnce({ status: 'ok', book: { Id: 'b9', Title: 'Fresh', Author: null } }).mockResolvedValueOnce({ status: 'error' })
    api.SaveChapter!.mockResolvedValueOnce({ status: 'ok', chapter: { Id: 'ch9', BookId: 'b9', Number: 1, Title: null } }).mockResolvedValueOnce({ status: 'error' })
    const w = await open()
    const search = w.find('input[placeholder="Book title…"]')
    await search.setValue('Fresh')
    await w.find('.suggestion-new').trigger('mousedown')
    await flushPromises()
    expect(api.SaveBook!.mock.calls[0]![0]).toMatchObject({ Title: 'Fresh' })
    expect(api.GetBookChapters).toHaveBeenCalledWith('b9')

    await btn(w, '+ New chapter 1')!.trigger('click')
    await flushPromises()
    expect(api.SaveChapter!.mock.calls[0]![0]).toMatchObject({ BookId: 'b9', Number: 1 })
    await btn(w, '+ Add')!.trigger('click')
    expect(w.findAll('.chapter-ref')).toHaveLength(1)

    await btn(w, '+ New chapter 2')!.trigger('click')
    await flushPromises()
    expect(err(w)).toContain('Could not create the chapter')
    logged('EditItem: createChapter error')

    await search.setValue('Other')
    await w.find('.suggestion-new').trigger('mousedown')
    await flushPromises()
    expect(err(w)).toContain('Could not create the book')
    logged('EditItem: createBook error')
    w.unmount()
  })

  it('a book picked while a search is still pending keeps the list shut', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    api.SearchBooks!.mockResolvedValue([dune])
    const w = await open()
    const search = w.find('input[placeholder="Book title…"]')
    await search.setValue('Du')
    vi.advanceTimersByTime(250)
    await flushPromises()
    await search.setValue('Dun')
    await w.findAll('.suggestion-item')[0]!.trigger('mousedown')
    await flushPromises()
    vi.advanceTimersByTime(250)
    await flushPromises()
    expect(w.find('.suggestions').exists()).toBe(false)
    w.unmount()
  })

  it('a failed book search and a failed chapter load are logged and said', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    api.SearchBooks!.mockRejectedValueOnce(new Error('books down')).mockResolvedValueOnce([dune])
    api.GetBookChapters!.mockRejectedValueOnce(new Error('chapters down'))
    const w = await open()
    const search = w.find('input[placeholder="Book title…"]')
    await search.setValue('Du')
    vi.advanceTimersByTime(250)
    await flushPromises()
    expect(err(w)).toContain('books down')
    logged('EditItem: SearchBooks error')

    await search.setValue('Dun')
    vi.advanceTimersByTime(250)
    await flushPromises()
    await w.findAll('.suggestion-item')[0]!.trigger('mousedown')
    await flushPromises()
    expect(err(w)).toContain('chapters down')
    logged('EditItem: GetBookChapters error')
    w.unmount()
  })

  // ── Save ────────────────────────────────────────────────────────────────

  it('Save says Saving… and holds while it runs; a thrown save is logged and said', async () => {
    const pending = deferred<any>()
    api.SaveItem!.mockReturnValueOnce(pending.promise)
    const w = await open()
    const save = () => w.find('.header-actions .btn-primary')
    await save().trigger('click')
    expect(save().text()).toContain('Saving…')
    expect(save().attributes('disabled')).toBeDefined()
    await ctrlS()
    expect(api.SaveItem).toHaveBeenCalledTimes(1)
    pending.reject(new Error('bridge gone'))
    await flushPromises()
    expect(err(w)).toBe('Error: bridge gone')
    logged('EditItem: SaveItem error')
    expect(closeSpy).not.toHaveBeenCalled()
    w.unmount()
  })

  it('a refused save with no message still says it failed', async () => {
    api.SaveItem!.mockResolvedValueOnce({ status: 'error' })
    const w = await open()
    await ctrlS()
    expect(err(w)).toBe('Save failed')
    w.unmount()
  })

  it('Ctrl+Enter saves and closes too', async () => {
    const w = await open()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }))
    await flushPromises()
    expect(api.SaveItem).toHaveBeenCalledOnce()
    expect(closeSpy).toHaveBeenCalledOnce()
    w.unmount()
  })

  // ── Keys ────────────────────────────────────────────────────────────────

  it('Escape shuts an open picker before it closes the window', async () => {
    const w = await open()
    for (const opener of ['+ Add character', '+ Set place']) {
      await btn(w, opener)!.trigger('click')
      expect(w.find('.picker-overlay').exists()).toBe(true)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      await flushPromises()
      expect(w.find('.picker-overlay').exists()).toBe(false)
    }
    expect(api.WindowClose).not.toHaveBeenCalled()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(api.WindowClose).toHaveBeenCalledOnce()
    w.unmount()
  })

  it('F1 opens the help and F2 the shortcut list', async () => {
    const w = await open()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1' }))
    await flushPromises()
    expect(w.findComponent({ name: 'HelpModal' }).exists()).toBe(true)
    w.findComponent({ name: 'HelpModal' }).vm.$emit('close')   // an open modal holds the keys
    await flushPromises()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2' }))
    await flushPromises()
    expect(w.findComponent({ name: 'ShortcutsModal' }).exists()).toBe(true)
    w.unmount()
  })

  it('Tab walks title → description → tags, and Shift+Tab walks back', async () => {
    const w = await open()
    const title = w.find('input[placeholder="Item title"]').element as HTMLInputElement
    const desc = w.find('textarea[placeholder="Short description"]').element as HTMLTextAreaElement
    const tag = w.find('.tag-inline-input').element as HTMLInputElement
    title.focus()
    title.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    expect(document.activeElement).toBe(desc)
    desc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    expect(document.activeElement).toBe(tag)
    tag.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }))
    expect(document.activeElement).toBe(desc)
    w.unmount()
  })
})
