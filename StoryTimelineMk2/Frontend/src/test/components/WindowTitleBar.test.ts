import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/bridge/api', () => ({
  BackendAPI: {
    WindowGetMaximized: vi.fn().mockResolvedValue({ isMaximized: false }),
    WindowGetTopMost:   vi.fn().mockResolvedValue({ isTopmost: false }),
    WindowSetTopMost:   vi.fn(),
    WindowMinimize:     vi.fn(),
    WindowMaximizeRestore: vi.fn(),
    WindowClose:        vi.fn(),
    WindowStartDrag:    vi.fn(),
  },
}))

import WindowTitleBar from '@/components/WindowTitleBar.vue'
import { BackendAPI } from '@/bridge/api'

describe('WindowTitleBar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(BackendAPI.WindowGetMaximized as ReturnType<typeof vi.fn>).mockResolvedValue({ isMaximized: false })
    ;(BackendAPI.WindowGetTopMost as ReturnType<typeof vi.fn>).mockResolvedValue({ isTopmost: false })
  })

  function mountBar(props = {}) {
    return mount(WindowTitleBar, {
      props: { title: 'Test Window', showMaximize: true, ...props },
    })
  }

  // ── Initial state ──────────────────────────────────────────────────────────

  it('calls WindowGetTopMost on mount and reflects the result', async () => {
    ;(BackendAPI.WindowGetTopMost as ReturnType<typeof vi.fn>).mockResolvedValue({ isTopmost: true })

    const wrapper = mountBar()
    await flushPromises()

    expect(BackendAPI.WindowGetTopMost).toHaveBeenCalledOnce()
    const pinBtn = wrapper.find('.tb-btn--pin')
    expect(pinBtn.classes()).toContain('tb-btn--pin-active')

    wrapper.unmount()
  })

  it('pin button is not active when WindowGetTopMost returns false', async () => {
    const wrapper = mountBar()
    await flushPromises()

    const pinBtn = wrapper.find('.tb-btn--pin')
    expect(pinBtn.classes()).not.toContain('tb-btn--pin-active')

    wrapper.unmount()
  })

  // ── close ──────────────────────────────────────────────────────────────────

  it('X closes the window directly by default', async () => {
    const wrapper = mountBar()
    await flushPromises()
    await wrapper.find('.tb-btn--close').trigger('click')
    expect(BackendAPI.WindowClose).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('X defers to closeHandler when one is given', async () => {
    const closeHandler = vi.fn()
    const wrapper = mountBar({ closeHandler })
    await flushPromises()
    await wrapper.find('.tb-btn--close').trigger('click')
    expect(closeHandler).toHaveBeenCalledOnce()
    expect(BackendAPI.WindowClose).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  // ── toggleTopmost ──────────────────────────────────────────────────────────

  it('clicking the pin button calls WindowSetTopMost(true) and marks button active', async () => {
    const wrapper = mountBar()
    await flushPromises()

    const pinBtn = wrapper.find('.tb-btn--pin')
    await pinBtn.trigger('click')

    expect(BackendAPI.WindowSetTopMost).toHaveBeenCalledWith(true)
    expect(pinBtn.classes()).toContain('tb-btn--pin-active')

    wrapper.unmount()
  })

  it('clicking pin button twice toggles back to false', async () => {
    const wrapper = mountBar()
    await flushPromises()

    const pinBtn = wrapper.find('.tb-btn--pin')
    await pinBtn.trigger('click')
    await pinBtn.trigger('click')

    const calls = (BackendAPI.WindowSetTopMost as ReturnType<typeof vi.fn>).mock.calls
    expect(calls[0][0]).toBe(true)
    expect(calls[1][0]).toBe(false)
    expect(pinBtn.classes()).not.toContain('tb-btn--pin-active')

    wrapper.unmount()
  })

  // ── TopMostChanged push ────────────────────────────────────────────────────

  it('onTopMostPush updates isTopmost when action is TopMostChanged', async () => {
    const wrapper = mountBar()
    await flushPromises()

    // Retrieve the listener registered on webview
    const addSpy = window.chrome!.webview!.addEventListener as ReturnType<typeof vi.fn>
    const call = addSpy.mock.calls.find((args: unknown[]) => args[0] === 'message')
    expect(call).toBeDefined()

    const handler = call![1]
    handler({ data: { action: 'TopMostChanged', payload: { isTopmost: true } } })
    await wrapper.vm.$nextTick()

    expect(wrapper.find('.tb-btn--pin').classes()).toContain('tb-btn--pin-active')

    wrapper.unmount()
  })

  it('ignores push messages with a different action', async () => {
    const wrapper = mountBar()
    await flushPromises()

    const addSpy = window.chrome!.webview!.addEventListener as ReturnType<typeof vi.fn>
    const handler = addSpy.mock.calls.find((args: unknown[]) => args[0] === 'message')![1]
    handler({ data: { action: 'SomethingElse', payload: { isTopmost: true } } })
    await wrapper.vm.$nextTick()

    expect(wrapper.find('.tb-btn--pin').classes()).not.toContain('tb-btn--pin-active')

    wrapper.unmount()
  })

  // ── Listener cleanup ───────────────────────────────────────────────────────

  it('removes the message listener on unmount', async () => {
    const wrapper = mountBar()
    await flushPromises()

    const removeSpy = window.chrome!.webview!.removeEventListener as ReturnType<typeof vi.fn>
    wrapper.unmount()

    expect(removeSpy).toHaveBeenCalledWith('message', expect.any(Function))
  })

  // ── pin icon class ─────────────────────────────────────────────────────────

  it('shows ri-pushpin-line icon when not pinned', async () => {
    const wrapper = mountBar()
    await flushPromises()

    expect(wrapper.find('.tb-btn--pin i').classes()).toContain('ri-pushpin-line')
    wrapper.unmount()
  })

  it('shows ri-pushpin-fill icon when pinned', async () => {
    ;(BackendAPI.WindowGetTopMost as ReturnType<typeof vi.fn>).mockResolvedValue({ isTopmost: true })

    const wrapper = mountBar()
    await flushPromises()

    expect(wrapper.find('.tb-btn--pin i').classes()).toContain('ri-pushpin-fill')
    wrapper.unmount()
  })

  // ── minimize / maximize ────────────────────────────────────────────────────

  it('minimize, and maximize from the button or a double-click on the bar, each flipping the label', async () => {
    ;(BackendAPI.WindowGetMaximized as ReturnType<typeof vi.fn>).mockResolvedValue({ isMaximized: true })
    const wrapper = mountBar({ subtitle: 'Book 1' })
    await flushPromises()
    expect(wrapper.find('.title-bar__sub').text()).toBe('Book 1')
    const max = wrapper.find('.tb-btn--max')
    expect(max.attributes('aria-label'), 'starts as the window is').toBe('Restore')

    await wrapper.find('.tb-btn--min').trigger('click')
    expect(BackendAPI.WindowMinimize).toHaveBeenCalledOnce()
    await max.trigger('click')
    expect(max.attributes('aria-label')).toBe('Maximize')
    await wrapper.find('.title-bar__drag').trigger('dblclick')
    expect(max.attributes('aria-label')).toBe('Restore')
    expect(BackendAPI.WindowMaximizeRestore).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('no maximize button when the window cannot be resized; no answer leaves the defaults', async () => {
    ;(BackendAPI.WindowGetMaximized as ReturnType<typeof vi.fn>).mockResolvedValue(null)
    ;(BackendAPI.WindowGetTopMost as ReturnType<typeof vi.fn>).mockResolvedValue(null)
    const wrapper = mountBar({ showMaximize: false, title: '' })
    await flushPromises()
    expect(wrapper.find('.tb-btn--max').exists()).toBe(false)
    expect(wrapper.find('.tb-btn--pin').classes()).not.toContain('tb-btn--pin-active')
    expect(wrapper.find('.title-bar__name').text()).toBe('Story Timeline')
    wrapper.unmount()
  })

  // ── drag ───────────────────────────────────────────────────────────────────

  it('a drag starts only once the mouse has moved past the threshold, and only for the left button', async () => {
    const wrapper = mountBar()
    await flushPromises()
    const bar = wrapper.find('.title-bar__drag')
    const move = (screenX: number, screenY: number) => window.dispatchEvent(new MouseEvent('mousemove', { screenX, screenY }))

    await bar.trigger('mousedown', { button: 2, screenX: 100, screenY: 100 })
    move(200, 200)
    expect(BackendAPI.WindowStartDrag, 'right button').not.toHaveBeenCalled()

    await bar.trigger('mousedown', { button: 0, screenX: 100, screenY: 100 })
    move(104, 96)
    expect(BackendAPI.WindowStartDrag, 'inside the threshold: a click, not a drag').not.toHaveBeenCalled()
    move(100, 105)
    expect(BackendAPI.WindowStartDrag).toHaveBeenCalledOnce()
    move(300, 300)
    expect(BackendAPI.WindowStartDrag, 'once per press').toHaveBeenCalledOnce()

    await bar.trigger('mousedown', { button: 0, screenX: 100, screenY: 100 })
    window.dispatchEvent(new MouseEvent('mouseup'))
    move(300, 300)
    expect(BackendAPI.WindowStartDrag, 'let go first: no drag').toHaveBeenCalledOnce()

    await bar.trigger('mousedown', { button: 0, screenX: 100, screenY: 100 })
    await wrapper.find('.tb-btn--max').trigger('click')
    move(300, 300)
    expect(BackendAPI.WindowStartDrag, 'maximizing drops a press in progress').toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('a push sent as a string is read too; one that is not JSON, or has no flag, changes nothing', async () => {
    const wrapper = mountBar()
    await flushPromises()
    const addSpy = window.chrome!.webview!.addEventListener as ReturnType<typeof vi.fn>
    const handler = addSpy.mock.calls.find((args: unknown[]) => args[0] === 'message')![1]
    handler({ data: '{not json' })
    handler({ data: { action: 'TopMostChanged', payload: {} } })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.tb-btn--pin').classes()).not.toContain('tb-btn--pin-active')
    handler({ data: JSON.stringify({ action: 'TopMostChanged', payload: { isTopmost: true } }) })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.tb-btn--pin').classes()).toContain('tb-btn--pin-active')
    handler({ data: { action: 'TopMostChanged', payload: {} } })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.tb-btn--pin').classes(), 'a push with no flag does not unpin').toContain('tb-btn--pin-active')
    wrapper.unmount()
  })
})

// ── Browser build (BL-68) ───────────────────────────────────────
//
// No WebView2: the tab is the window, so the bar collapses to a title plus the way back.

describe('WindowTitleBar in a browser', () => {
  const realChrome = window.chrome
  const realPath = location.pathname

  beforeEach(() => {
    vi.clearAllMocks()
    window.chrome = undefined
  })

  afterEach(() => {
    window.chrome = realChrome
    setOpener(null)
    history.pushState({}, '', realPath)
  })

  // window.opener is a getter in happy-dom, so it has to be redefined, not assigned.
  function setOpener(value: unknown) {
    Object.defineProperty(window, 'opener', { value, configurable: true, writable: true })
  }

  function mountAt(path: string, props = {}) {
    history.pushState({}, '', path)
    return mount(WindowTitleBar, { props: { title: 'The Long War', ...props } })
  }

  it('drops the pin, minimize and maximize buttons', async () => {
    const wrapper = mountAt('/timeline.html')
    await flushPromises()

    expect(wrapper.find('.tb-btn--pin').exists()).toBe(false)
    expect(wrapper.find('.tb-btn--min').exists()).toBe(false)
    expect(wrapper.find('.tb-btn--max').exists()).toBe(false)
    // Those two only feed buttons that are gone now.
    expect(BackendAPI.WindowGetMaximized).not.toHaveBeenCalled()
    expect(BackendAPI.WindowGetTopMost).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  it('a page that replaced the project list gets Back, which routes through WindowClose', async () => {
    const wrapper = mountAt('/timeline.html')
    await flushPromises()

    expect(wrapper.find('.tb-back').text()).toBe('Back')
    await wrapper.find('.tb-back').trigger('click')
    expect(BackendAPI.WindowClose).toHaveBeenCalledOnce()

    wrapper.unmount()
  })

  it('the project list itself has nowhere to go back to', async () => {
    const wrapper = mountAt('/index.html')
    await flushPromises()

    expect(wrapper.find('.tb-back').exists()).toBe(false)
    expect(wrapper.find('.tb-btn--close').exists()).toBe(false)

    wrapper.unmount()
  })

  it('a pop-up renders no bar: the browser window has the title and the X already', async () => {
    setOpener({})
    const wrapper = mountAt('/archive.html', { closeHandler: vi.fn() })
    await flushPromises()

    expect(wrapper.find('.title-bar').exists()).toBe(false)
    expect(document.title).toBe('The Long War — Story Timeline')   // the one thing it still does there

    wrapper.unmount()
  })

  it('the window title becomes the tab title', async () => {
    const wrapper = mountAt('/timeline.html')
    await flushPromises()

    expect(document.title).toBe('The Long War — Story Timeline')

    await wrapper.setProps({ title: 'Story Timeline' })
    expect(document.title).toBe('Story Timeline')

    wrapper.unmount()
  })
})
