import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * What the backend pushes without being asked — another window saved an item, a tag merged, an
 * achievement unlocked — and where each one lands in this window. Over the WebView2 pipe of
 * `setup.ts`; `transport.test.ts` covers the browser socket.
 */

const flush = () => new Promise(r => setTimeout(r, 0))
let push: (data: unknown) => void
let api: typeof import('@/bridge/api')
let store: ReturnType<typeof import('@/stores/timelineStore').useTimelineStore>
const postMessage = () => window.chrome!.webview!.postMessage as ReturnType<typeof vi.fn>

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  window.alert = vi.fn()
  const { createPinia, setActivePinia } = await import('pinia')
  setActivePinia(createPinia())
  api = await import('@/bridge/api')
  store = (await import('@/stores/timelineStore')).useTimelineStore()
  const listener = (window.chrome!.webview!.addEventListener as ReturnType<typeof vi.fn>).mock.calls.find(a => a[0] === 'message')!
  push = data => listener[1]({ data })
})

/** Answers the last request sent, as the backend would. */
const reply = (payload: unknown) => push({ messageId: postMessage().mock.calls.at(-1)![0].messageId, payload })

describe('pushes from the backend', () => {
  it('the bridge imports no store, so the store -> api -> pushes loop cannot come back', () => {
    const sources = import.meta.glob('/src/bridge/**/*.ts', { query: '?raw', import: 'default', eager: true })
    expect(Object.keys(sources).length).toBeGreaterThan(3)
    for (const [file, src] of Object.entries(sources))
      expect(src as string, file).not.toMatch(/^import[^;]*from '@\/stores\//m)
  })

  it('the store has taken a push in before the page listeners hear of it', () => {
    const order: string[] = []
    vi.spyOn(store, 'removeItem').mockImplementation(() => { order.push('store') })
    api.BackendAPI.onHostMessage(() => order.push('page'))
    push({ action: 'ItemDeleted', payload: { ItemId: 'gone' } })
    expect(order).toEqual(['store', 'page'])
  })

  it('an item saved or deleted elsewhere is put in, or taken out of, this window', () => {
    const upsert = vi.spyOn(store, 'upsertItem').mockImplementation(() => {})
    const remove = vi.spyOn(store, 'removeItem').mockImplementation(() => {})
    push({ action: 'ItemSaved', payload: { Item: { Id: 'i' }, Tags: ['t'], Characters: [], StoryRefs: ['s'], HasPicture: true } })
    push({ action: 'ItemDeleted', payload: { ItemId: 'gone' } })
    expect(upsert).toHaveBeenCalledWith({ Id: 'i' }, ['t'], [], ['s'], true)
    expect(remove).toHaveBeenCalledWith('gone')
  })

  it('a tag renamed or merged, a note saved or deleted, reach the store', () => {
    const tag = vi.spyOn(store, 'syncTag').mockImplementation(() => {})
    const note = vi.spyOn(store, 'syncNote').mockImplementation(() => {})
    const noteGone = vi.spyOn(store, 'removeNote').mockImplementation(() => {})
    push({ action: 'TagsChanged', payload: { Id: 3 } })
    push({ action: 'TagsChanged', payload: { Id: 4, Into: 9 } })
    push({ action: 'NoteSaved', payload: { Id: 'n' } })
    push({ action: 'NoteDeleted', payload: { NoteId: 'n' } })
    expect(tag.mock.calls).toEqual([[3, null], [4, 9]])
    expect(note).toHaveBeenCalledWith({ Id: 'n' })
    expect(noteGone).toHaveBeenCalledWith('n')
  })

  it('hidden ranges apply only on the timeline they belong to', () => {
    const set = vi.spyOn(store, 'setHiddenRanges').mockImplementation(() => {})
    store.currentProject = { Id: 2 } as never
    push({ action: 'HiddenRangesChanged', payload: { TimelineId: 5, Ranges: [1] } })
    push({ action: 'HiddenRangesChanged', payload: { TimelineId: 2, Ranges: [2] } })
    expect(set.mock.calls).toEqual([[[2]]])
  })

  it('a story change refetches the titles only where story links are shown', async () => {
    const sync = vi.spyOn(store, 'syncStories').mockImplementation(() => {})
    push({ action: 'StoriesChanged' })
    expect(postMessage().mock.calls.some(c => c[0].action === 'GetAllStories')).toBe(false)
    store.itemStoryMap.set('i', [] as never)
    push({ action: 'StoriesChanged' })
    reply([{ Id: 's' }])
    await flush()
    expect(sync).toHaveBeenCalledWith([{ Id: 's' }])
  })

  it('a story refetch that fails is logged and shown', async () => {
    store.itemStoryMap.set('i', [] as never)
    push({ action: 'StoriesChanged' })
    reply({ status: 'error', message: 'db locked' })
    await flush()
    expect(postMessage().mock.calls.find(c => c[0].action === 'LogFrontendError')![0].payload).toMatchObject({ context: 'StoriesChanged', message: 'db locked' })
  })

  it('InitReload reloads the timeline list; CalendarsChanged tells the open lists', () => {
    const load = vi.spyOn(store, 'loadTimelines').mockResolvedValue(undefined as never)
    const heard = vi.fn()
    window.addEventListener('calendars-changed', heard)
    push({ action: 'InitReload' })
    push({ action: 'CalendarsChanged' })
    window.removeEventListener('calendars-changed', heard)
    expect(load).toHaveBeenCalledOnce()
    expect(heard).toHaveBeenCalledOnce()
  })

  it('an unlocked achievement becomes a toast', async () => {
    push({ action: 'AchievementUnlocked', payload: { Key: 'first', Title: 'First steps' } })
    await flush()
    const { useNotificationsStore } = await import('@/stores/notificationsStore')
    expect(JSON.stringify(useNotificationsStore().$state)).toContain('First steps')
  })

  it('every push reaches the subscribers until they unsubscribe; a reply does not', () => {
    const heard = vi.fn()
    const off = api.BackendAPI.onHostMessage(heard)
    push({ action: 'WindowMoved', payload: { x: 1 } })
    void api.BackendAPI.request('Anything')
    reply({ status: 'ok' })
    off()
    push({ action: 'WindowMoved', payload: { x: 2 } })
    expect(heard.mock.calls).toEqual([[{ action: 'WindowMoved', payload: { x: 1 } }]])
  })

  it('a message that cannot be read is logged and shown', async () => {
    push('{not json')
    await flush()
    const logged = postMessage().mock.calls.find(c => c[0].action === 'LogFrontendError')![0]
    expect(logged.payload.message).toMatch(/could not read/)
    reply({ status: 'ok', logPath: 'C:\\app.log' })
    await flush()
    expect(window.alert).toHaveBeenCalledWith(expect.stringMatching(/could not read[\s\S]*C:\\app\.log/))
  })

  it('a string-encoded reply resolves like an object one', async () => {
    const p = api.BackendAPI.request('Anything')
    push(JSON.stringify({ messageId: postMessage().mock.calls.at(-1)![0].messageId, payload: { status: 'ok', n: 1 } }))
    await expect(p).resolves.toEqual({ status: 'ok', n: 1 })
  })
})

describe('the page-wide nets', () => {
  it('a rejection nobody caught is logged and shown, bridge or not', async () => {
    const ev = new Event('unhandledrejection', { cancelable: true }) as PromiseRejectionEvent
    Object.assign(ev, { reason: new Error('stray') })
    window.dispatchEvent(ev)
    await flush()
    expect(postMessage().mock.calls.find(c => c[0].action === 'LogFrontendError')![0].payload).toMatchObject({ context: 'unhandledrejection', message: 'stray' })
    expect(ev.defaultPrevented).toBe(true)
  })

  it('a failed picture load is not a crash; a thrown error is', async () => {
    api.installErrorReporting({ config: {} } as never)
    window.dispatchEvent(new ErrorEvent('error', { message: 'img 404' }))
    await flush()
    expect(postMessage().mock.calls.some(c => c[0].action === 'LogFrontendError')).toBe(false)
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('thrown') }))
    await flush()
    expect(postMessage().mock.calls.find(c => c[0].action === 'LogFrontendError')![0].payload).toMatchObject({ context: 'window', message: 'thrown' })
  })

  it('logError resolves to the message even when the log cannot be written, and takes any value', async () => {
    const a = api.logError('here', new Error('first'))
    reply({ status: 'error', message: 'disk full' })
    await expect(a).resolves.toBe('first')
    const b = api.logError('here', 'just text')
    reply({ status: 'ok' })
    await expect(b).resolves.toBe('just text')
    expect(postMessage().mock.calls.at(-1)![0].payload).toMatchObject({ message: 'just text', stack: 'just text' })
  })
})
