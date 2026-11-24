import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// We need to re-import the module fresh each test so pendingRequests/messageCounter
// state doesn't bleed. Use a dynamic import pattern with resetModules.
// For simplicity we test via the already-loaded module but reset mock call counts.

describe('BackendAPI', () => {
  // postMessage mock is set up in setup.ts via window.chrome.webview
  // But the module registers the event listener at load time,
  // so we work with the singleton.

  let postMessageMock: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    // Ensure the chrome.webview mock is in place (done by setup.ts)
    // Grab the mock reference
    postMessageMock = window.chrome!.webview!.postMessage as ReturnType<typeof vi.fn>
    postMessageMock.mockClear()
  })

  describe('send', () => {
    it('calls postMessage without a messageId', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      BackendAPI.send('OpenDataFolder', {})
      expect(postMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'OpenDataFolder' })
      )
      const call = postMessageMock.mock.calls[0]![0]
      expect(call.messageId).toBeUndefined()
    })
  })

  describe('request', () => {
    it('calls postMessage with the correct action', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      // Kick off without awaiting (it never resolves without a reply)
      BackendAPI.request('GetTimelineData', { id: 1 })
      expect(postMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'GetTimelineData', payload: { id: 1 } })
      )
    })

    it('includes a numeric messageId', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      BackendAPI.request('AnyAction', null)
      const call = postMessageMock.mock.calls[0]![0]
      expect(typeof call.messageId).toBe('number')
      expect(call.messageId).toBeGreaterThan(0)
    })

    it('resolves when a matching reply event fires', async () => {
      // A fresh module, so its webview listener lands in this test's mock history: vitest
      // clears mock calls before every test, and the first import happened tests ago.
      vi.resetModules()
      const { BackendAPI } = await import('@/bridge/api')

      // Grab the messageId that will be used for this request
      const promise = BackendAPI.request<{ status: string }>('SaveItem', { item: {} })

      // Find the messageId from the last postMessage call
      const sentMsg = postMessageMock.mock.calls[postMessageMock.mock.calls.length - 1]![0]
      const msgId = sentMsg.messageId

      // The C# reply, through the listener api.ts registered on the webview at load. This
      // test used to skip the reply when it found no listener and never awaited the promise,
      // so it passed whatever the bridge did.
      const listener = (window.chrome!.webview!.addEventListener as ReturnType<typeof vi.fn>).mock.calls
        .find((args: unknown[]) => args[0] === 'message')
      expect(listener, 'api.ts registers a message listener on the webview').toBeDefined()
      listener![1]({ data: { messageId: msgId, payload: { status: 'ok', itemId: 'abc' } } })

      await expect(promise).resolves.toEqual({ status: 'ok', itemId: 'abc' })
    })

    describe('the 30s timeout', () => {
      async function freshApi() {
        vi.resetModules()
        const api = await import('@/bridge/api')
        const listener = (window.chrome!.webview!.addEventListener as ReturnType<typeof vi.fn>).mock.calls
          .find((args: unknown[]) => args[0] === 'message')!
        const reply = (payload: unknown) => {
          const sent = postMessageMock.mock.calls[postMessageMock.mock.calls.length - 1]![0]
          listener[1]({ data: { messageId: sent.messageId, payload } })
        }
        return { ...api, reply }
      }

      beforeEach(() => { vi.useFakeTimers() })
      afterEach(() => { vi.useRealTimers() })

      it('fails a request the backend never answers', async () => {
        const { BackendAPI } = await freshApi()
        const promise = BackendAPI.request('GetTimelineData', { id: 1 })
        const failed = expect(promise).rejects.toThrow(/Bridge timeout/)
        vi.advanceTimersByTime(30_001)
        await failed
      })

      it.each([
        'AddImageToItem', 'SetCharacterPortrait', 'SetMapPicture',
        'ExportTimeline', 'ExportSessionChanges', 'ExportCalendar', 'ExportFullDB',
        'ImportCalendar', 'BrowseAndPreviewImport', 'BrowseAndPreviewTimelineImport',
        'BrowseAndPreviewSessionChanges', 'BrowseDataFolder',
      ])('waits as long as the user keeps the %s dialog open', async (action) => {
        const { BackendAPI, reply } = await freshApi()
        const promise = BackendAPI.request(action, {})
        let settled = false
        promise.then(() => { settled = true }, () => { settled = true })

        vi.advanceTimersByTime(5 * 60_000)
        await Promise.resolve()
        expect(settled).toBe(false)

        // The export still wrote its file; the page has to hear that it did.
        reply({ status: 'ok', path: 'C:/out.stlm' })
        await expect(promise).resolves.toEqual({ status: 'ok', path: 'C:/out.stlm' })
      })
    })
  })

  describe('GetItemForEdit', () => {
    it('sends GetItemForEdit action with correct payload shape', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      postMessageMock.mockClear()
      BackendAPI.GetItemForEdit(1, 'item-uuid', 1)
      expect(postMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'GetItemForEdit',
          payload: expect.objectContaining({ timelineId: 1, itemId: 'item-uuid', typeId: 1 }),
        })
      )
    })
  })

  describe('SaveItem', () => {
    it('sends SaveItem action with correct payload shape', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      postMessageMock.mockClear()
      const item = { Id: 'i1' } as any
      BackendAPI.SaveItem(item, ['tag1'], [], [], [])
      expect(postMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'SaveItem',
          payload: expect.objectContaining({
            item,
            tagNames: ['tag1'],
          }),
        })
      )
    })
  })

  describe('LoadTimelineData', () => {
    it('sends GetTimelineData action with id in payload', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      postMessageMock.mockClear()
      BackendAPI.LoadTimelineData(42)
      expect(postMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'GetTimelineData',
          payload: { id: 42 },
        })
      )
    })
  })

  describe('OpenYearCalendarWindow', () => {
    it('sends OpenYearCalendarWindow action with timelineId and calendarId', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      postMessageMock.mockClear()
      BackendAPI.OpenYearCalendarWindow(7, 'cal_gregorian', 1455)
      expect(postMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'OpenYearCalendarWindow',
          payload: { timelineId: 7, calendarId: 'cal_gregorian', year: 1455 },
          messageId: expect.any(Number),
        })
      )
    })
  })

  describe('GetItemsForYear', () => {
    it('sends GetItemsForYear action with timelineId and year', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      postMessageMock.mockClear()
      BackendAPI.GetItemsForYear(3, 1944)
      expect(postMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'GetItemsForYear',
          payload: { timelineId: 3, year: 1944 },
          messageId: expect.any(Number),
        })
      )
    })
  })

  describe('SetCalendarYear', () => {
    it('sends SetCalendarYear via send (fire-and-forget, no messageId)', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      postMessageMock.mockClear()
      BackendAPI.SetCalendarYear(1500)
      expect(postMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'SetCalendarYear',
          payload: { year: 1500 },
        })
      )
      const call = postMessageMock.mock.calls[0]![0]
      expect(call.messageId).toBeUndefined()
    })
  })

  describe('WindowGetTopMost', () => {
    it('sends WindowGetTopMost as a request (has messageId)', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      postMessageMock.mockClear()
      BackendAPI.WindowGetTopMost()
      expect(postMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'WindowGetTopMost',
          messageId: expect.any(Number),
        })
      )
    })
  })

  describe('WindowSetTopMost', () => {
    it('sends WindowSetTopMost via send (fire-and-forget, no messageId)', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      postMessageMock.mockClear()
      BackendAPI.WindowSetTopMost(true)
      expect(postMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'WindowSetTopMost',
          payload: { topmost: true },
        })
      )
      const call = postMessageMock.mock.calls[0]![0]
      expect(call.messageId).toBeUndefined()
    })

    it('sends topmost: false correctly', async () => {
      const { BackendAPI } = await import('@/bridge/api')
      postMessageMock.mockClear()
      BackendAPI.WindowSetTopMost(false)
      const call = postMessageMock.mock.calls[0]![0]
      expect(call.payload.topmost).toBe(false)
    })
  })
})

describe('the BackendAPI facade', () => {
  it('no wrapper is in two of the action groups, so spreading them together drops none', async () => {
    const groups = await Promise.all([
      import('@/bridge/actions/timelines').then(m => m.timelines),
      import('@/bridge/actions/items').then(m => m.items),
      import('@/bridge/actions/world').then(m => m.world),
      import('@/bridge/actions/app').then(m => m.app),
    ])
    const names = groups.flatMap(g => Object.keys(g))
    expect(names.length).toBe(new Set(names).size)
    const { BackendAPI } = await import('@/bridge/api')
    expect(Object.keys(BackendAPI).length).toBe(names.length + 3) // + send, request, onHostMessage
  })
})
