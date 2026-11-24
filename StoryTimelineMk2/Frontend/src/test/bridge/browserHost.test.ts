import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as browserHost from '@/bridge/browserHost'

/**
 * The browser's stand-in for the WinForms host (BL-68 phase 3). These cover the routing:
 * which action becomes a window, a picker, an upload or a download.
 */

const opened: { closed: boolean }[] = []

function fakeWindow() {
	const w = { closed: false, focus: vi.fn(), close: vi.fn(), postMessage: vi.fn(), location: { replace: vi.fn() }, screenX: 0, screenY: 0, innerWidth: 0, innerHeight: 0 }
	opened.push(w)
	return w
}

let openSpy: ReturnType<typeof vi.fn>
let backend: ReturnType<typeof vi.fn>

beforeEach(() => {
	// The shim reuses a window it still holds; retire the previous test's so each starts fresh.
	for (const w of opened.splice(0)) w.closed = true
	openSpy = vi.fn(() => fakeWindow())
	vi.stubGlobal('open', openSpy)
	backend = vi.fn().mockResolvedValue({ status: 'ok' })
	browserHost.useBackend(backend as never)
})

afterEach(() => {
	vi.useRealTimers()
	vi.unstubAllGlobals()
	vi.restoreAllMocks()
	localStorage.clear()
})

/** A file picker that answers with these files as soon as it is clicked; none is a cancel. */
function picker(files: File[]) {
	const input = { type: '', accept: '', multiple: false, style: {}, files, remove: vi.fn(), click: vi.fn(), addEventListener: vi.fn() }
	input.click = vi.fn(() => {
		const event = files.length ? 'change' : 'cancel'
		;(input.addEventListener.mock.calls.find((c: unknown[]) => c[0] === event)![1] as () => void)()
	})
	vi.spyOn(document, 'createElement').mockReturnValue(input as never)
	vi.spyOn(document.body, 'appendChild').mockImplementation((n) => n)
	return input
}

/** The pushes this page sent itself, as `[action, payload]`. */
function selfPushes(spy: { mock: { calls: unknown[][] } }) {
	return spy.mock.calls.map(([m]) => [(m as { action: string }).action, (m as { payload: unknown }).payload])
}

describe('browserHost routing', () => {
	it('claims the host actions and leaves the data actions to the backend', () => {
		expect(browserHost.handles('OpenAddEditItemWindow')).toBe(true)
		expect(browserHost.handles('WindowMaximizeRestore')).toBe(true)
		expect(browserHost.handles('ExportFullDB')).toBe(true)
		expect(browserHost.handles('GetTimelineData')).toBe(false)
		expect(browserHost.handles('SaveItem')).toBe(false)
	})

	it('rejects instead of throwing when a handler fails, so the caller sees it', async () => {
		openSpy.mockReturnValue(null) // the browser blocked the pop-up
		await expect(browserHost.run('OpenAddEditItemWindow', { timelineId: 1, itemId: 'i1' })).rejects.toThrow(/pop-ups/i)
	})

	it('rejects when the browser refuses full screen, so the maximize button does not just do nothing', async () => {
		const refusal = new Error('Permissions check failed')
		document.documentElement.requestFullscreen = vi.fn(() => Promise.reject(refusal))
		await expect(browserHost.run('WindowMaximizeRestore', {})).rejects.toBe(refusal)
	})
})

describe('windows', () => {
	it('opens the edit window with the same query string the host builds', async () => {
		await browserHost.run('OpenAddEditItemWindow', { timelineId: 3, typeId: 2, year: 1500, granularity: 4 })
		const [url] = openSpy.mock.calls[0]!
		expect(url).toBe('editItem.html?timelineId=3&typeId=2&year=1500&granularity=4')
	})

	it('reuses the open edit window and leaves out the new-item fields', async () => {
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)
		await browserHost.run('OpenAddEditItemWindow', { timelineId: 3, typeId: 1 })

		await browserHost.run('OpenAddEditItemWindow', { timelineId: 3, itemId: 'abc' })

		// Second open steers the window that is already there, the way the host reuses its form.
		expect(openSpy).toHaveBeenCalledTimes(1)
		expect(popup.location.replace).toHaveBeenCalledWith('editItem.html?timelineId=3&itemId=abc')
		expect(popup.focus).toHaveBeenCalled()
	})

	it('toggles the year calendar the way the host window does', async () => {
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)

		expect(await browserHost.run('OpenYearCalendarWindow', { timelineId: 1, calendarId: 'c1', year: -40 }))
			.toEqual({ status: 'opened' })
		expect(openSpy.mock.calls[0]![0]).toBe('yearCalendar.html?timelineId=1&calendarId=c1&year=-40')
		expect(await browserHost.run('OpenYearCalendarWindow', { timelineId: 1, calendarId: 'c1' }))
			.toEqual({ status: 'closed' })
		expect(popup.close).toHaveBeenCalled()
	})

	it('pushes the year into the open calendar window', async () => {
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)
		await browserHost.run('OpenYearCalendarWindow', { timelineId: 1, calendarId: 'c1' })

		await browserHost.run('SetCalendarYear', { year: 1200 })

		expect(popup.postMessage).toHaveBeenCalledWith(
			{ __storytimeline: true, action: 'SetCalendarYear', payload: { year: 1200 } },
			location.origin
		)
	})
})

describe('window chrome', () => {
	it('reports fullscreen as the browser is maximised', async () => {
		expect(await browserHost.run('WindowGetMaximized', {})).toEqual({ isMaximized: false })
	})

	it('has no always-on-top to report', async () => {
		expect(await browserHost.run('WindowGetTopMost', {})).toEqual({ isTopmost: false })
	})
})

describe('fonts', () => {
	it('falls back to the web-safe list when the browser has no local font access', async () => {
		const fonts = (await browserHost.run('GetSystemFonts', {})) as string[]
		expect(fonts).toContain('Segoe UI')
		expect(fonts).toContain('monospace')
	})

	it('uses queryLocalFonts when the user granted it', async () => {
		vi.stubGlobal('queryLocalFonts', vi.fn().mockResolvedValue([{ family: 'Fira Code' }, { family: 'Fira Code' }]))
		expect(await browserHost.run('GetSystemFonts', {})).toEqual(['Fira Code'])
	})
})

describe('export', () => {
	it('posts the bridge message to /export and saves what comes back', async () => {
		const click = vi.fn()
		vi.spyOn(document, 'createElement').mockReturnValue({ click, href: '', download: '' } as never)
		vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() })
		const fetchMock = vi.fn().mockResolvedValue({
			ok: true,
			headers: { get: () => 'My%20Timeline.stlm' },
			blob: async () => new Blob(['zip']),
		})
		vi.stubGlobal('fetch', fetchMock)

		const result = await browserHost.run('ExportTimeline', { id: 4, includeIds: true, includeMedia: false })

		const [url, init] = fetchMock.mock.calls[0]!
		expect(url).toBe('/export')
		expect(JSON.parse(init.body)).toEqual({
			action: 'ExportTimeline',
			payload: { id: 4, includeIds: true, includeMedia: false },
		})
		expect(click).toHaveBeenCalled()
		expect(result).toEqual({ status: 'ok', path: 'My Timeline.stlm' })
	})

	it.each(['ExportTimeline', 'ExportFullDB', 'ExportCalendar', 'ExportSessionChanges'])('%s is run on the server as itself', async (action) => {
		vi.spyOn(document, 'createElement').mockReturnValue({ click: vi.fn(), href: '', download: '' } as never)
		vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() })
		const fetchMock = vi.fn().mockResolvedValue({ ok: true, headers: { get: () => null }, blob: async () => new Blob(['x']) })
		vi.stubGlobal('fetch', fetchMock)

		expect(await browserHost.run(action, { id: 1 })).toEqual({ status: 'ok', path: 'export' })
		expect(JSON.parse(fetchMock.mock.calls[0]![1].body).action).toBe(action)
	})

	it('fails loudly when the server refuses', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, text: async () => 'boom' }))
		await expect(browserHost.run('ExportFullDB', {})).rejects.toThrow(/500 boom/)
	})
})

describe('import', () => {
	it('uploads the picked file and hands its path to the data action', async () => {
		picker([new File(['db'], 'backup.sqlite')])
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ path: 'C:/tmp/abc.sqlite' }) }))

		await browserHost.run('BrowseAndPreviewImport', {})

		expect(backend).toHaveBeenCalledWith('PreviewImportDb', { path: 'C:/tmp/abc.sqlite' })
	})

	it.each([
		['ImportCalendar', '.json,application/json', 'ImportCalendarFile'],
		['BrowseAndPreviewImport', '.sqlite,.db,.db3,.sql,.sqlite3,.stlm', 'PreviewImportDb'],
		['BrowseAndPreviewTimelineImport', '.stlm', 'PreviewTimelineImport'],
		['BrowseAndPreviewSessionChanges', '.stlc,application/json', 'PreviewSessionChanges'],
	])('%s offers its own files and hands them to %s', async (action, accept, then) => {
		const input = picker([new File(['x'], 'f')])
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ path: 'C:/tmp/f' }) }))

		await browserHost.run(action, {})

		expect(input.accept).toBe(accept)
		expect(backend).toHaveBeenCalledWith(then, { path: 'C:/tmp/f' })
	})

	it('reports a cancelled picker without calling the backend', async () => {
		picker([])

		expect(await browserHost.run('ImportCalendar', {})).toEqual({ status: 'cancelled' })
		expect(backend).not.toHaveBeenCalled()
	})
})

describe('before the transport is ready', () => {
	it('rejects a backend call instead of leaving it hanging', async () => {
		vi.resetModules()
		const fresh = await import('@/bridge/browserHost')
		await expect(fresh.run('OpenDataFolder', {})).rejects.toThrow(/before the transport was ready/)
	})
})

describe('sidebar windows', () => {
	it.each([
		['OpenCharactersWindow', { timelineId: 2, characterId: 'c 1' }, 'characters.html?timelineId=2&characterId=c%201', 'characters'],
		['OpenRelationsWindow', { timelineId: 2, characterId: 'c1' }, 'relations.html?timelineId=2&characterId=c1', 'relations'],
		['OpenMapWindow', { timelineId: 2, mapId: 'm1', locationId: 'l1', characterId: 'c1' }, 'map.html?timelineId=2&mapId=m1&locationId=l1&characterId=c1', 'map'],
		['OpenArchiveWindow', { timelineId: 2 }, 'archive.html?timelineId=2', 'archive'],
	])('%s opens its window, says so, and says when it is closed', async (action, payload, url, win) => {
		vi.useFakeTimers()
		const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)

		expect(await browserHost.run(action, payload)).toEqual({ status: 'ok' })
		expect(openSpy.mock.calls[0]![0]).toBe(url)
		expect(selfPushes(post)).toEqual([['WindowOpened', { Window: win }]])

		vi.advanceTimersByTime(500)
		expect(selfPushes(post)).toHaveLength(1)
		popup.closed = true
		vi.advanceTimersByTime(500)
		expect(selfPushes(post)).toEqual([['WindowOpened', { Window: win }], ['WindowClosed', { Window: win }]])
	})

	it('steers a window that is up without announcing it again, and the toggle closes it', async () => {
		const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)
		await browserHost.run('OpenCharactersWindow', { timelineId: 2 })

		await browserHost.run('OpenCharactersWindow', { timelineId: 2, characterId: 'c9' })
		expect(popup.location.replace).toHaveBeenCalledWith('characters.html?timelineId=2&characterId=c9')
		expect(selfPushes(post)).toHaveLength(1)

		await browserHost.run('OpenCharactersWindow', { timelineId: 2, toggle: true })
		expect(popup.close).toHaveBeenCalled()
		expect(openSpy).toHaveBeenCalledTimes(1)
	})

	it('the toggle opens a window that is not up', async () => {
		vi.spyOn(window, 'postMessage').mockImplementation(() => {})
		expect(await browserHost.run('OpenRelationsWindow', { timelineId: 2, toggle: true })).toEqual({ status: 'ok' })
		expect(openSpy).toHaveBeenCalledOnce()
	})

	it('never navigates the archive in place: the toggle asks it to close, anything else brings it forward', async () => {
		vi.spyOn(window, 'postMessage').mockImplementation(() => {})
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)
		await browserHost.run('OpenArchiveWindow', { timelineId: 2 })

		await browserHost.run('OpenArchiveWindow', { timelineId: 2 })
		expect(popup.focus).toHaveBeenCalled()
		expect(popup.location.replace).not.toHaveBeenCalled()

		await browserHost.run('OpenArchiveWindow', { timelineId: 2, toggle: true })
		expect(popup.postMessage).toHaveBeenCalledWith({ __storytimeline: true, action: 'CloseRequested', payload: {} }, location.origin)
		expect(popup.close).not.toHaveBeenCalled()
	})

	it('opens the family tree alone', async () => {
		await browserHost.run('OpenFamilyTreeWindow', { timelineId: 2, characterId: 'c1' })
		expect(openSpy.mock.calls[0]![0]).toBe('relations.html?timelineId=2&characterId=c1&only=tree')
	})
})

describe('other windows', () => {
	it('opens a reference timeline beside this one', async () => {
		await browserHost.run('OpenTimeline', { id: 5, readOnly: true })
		expect(openSpy.mock.calls[0]![0]).toBe('timeline.html?id=5&readOnly=1')
	})

	it('replaces the page for a normal open, the way the desktop app hides the landing page', async () => {
		const href = vi.spyOn(window.location, 'href', 'set').mockImplementation(() => {})
		await browserHost.run('OpenTimeline', { id: 5, characterId: 'c1' })
		expect(href).toHaveBeenCalledWith('timeline.html?id=5&characterId=c1')
		expect(openSpy).not.toHaveBeenCalled()
	})

	it('tells the page the calendars may have changed when the calendar editor closes', async () => {
		vi.useFakeTimers()
		const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)
		await browserHost.run('OpenCalendarEditorWindow', { calendarId: 'k1' })
		expect(openSpy.mock.calls[0]![0]).toBe('calendar.html?calendarId=k1')

		popup.closed = true
		vi.advanceTimersByTime(500)
		expect(selfPushes(post)).toEqual([['CalendarsChanged', {}]])
	})

	it('tells the timeline when the year calendar is closed', async () => {
		vi.useFakeTimers()
		const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)
		await browserHost.run('OpenYearCalendarWindow', { timelineId: 1 })

		popup.closed = true
		vi.advanceTimersByTime(500)
		expect(selfPushes(post)).toEqual([['YearCalendarClosed', {}]])
	})
})

describe('the cast window', () => {
	beforeEach(() => {
		// The screen permission is asked for on every open; what the browser answers is its own test.
		vi.spyOn(console, 'warn').mockImplementation(() => {})
	})

	it('opens where it was left, keeps track of where it is, and says when it is closed', async () => {
		vi.useFakeTimers()
		localStorage.setItem('mapCastWindowPlace', JSON.stringify({ x: 10, y: 20, w: 300, h: 600 }))
		const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)

		await browserHost.run('OpenMapCastWindow', { timelineId: 2, activate: true })
		const [url, , features] = openSpy.mock.calls[0]!
		expect(url).toBe('mapCast.html?timelineId=2')
		expect(features).toContain(',left=10,top=20,width=300,height=600')

		Object.assign(popup, { screenX: 1930, screenY: 40, innerWidth: 380, innerHeight: 700 })
		vi.advanceTimersByTime(500)
		expect(JSON.parse(localStorage.getItem('mapCastWindowPlace')!)).toEqual({ x: 1930, y: 40, w: 380, h: 700 })

		popup.closed = true
		vi.advanceTimersByTime(500)
		expect(selfPushes(post)).toEqual([['MapCastClosed', {}]])
	})

	it('opens where the browser puts it when the remembered place is unreadable', async () => {
		localStorage.setItem('mapCastWindowPlace', '{not json')
		await browserHost.run('OpenMapCastWindow', { timelineId: 2 })
		expect(openSpy.mock.calls[0]![2]).toBe('popup=yes,width=380,height=760')
	})

	it('brings an open one forward unless the map opened it by itself', async () => {
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)
		await browserHost.run('OpenMapCastWindow', { timelineId: 2 })

		await browserHost.run('OpenMapCastWindow', { timelineId: 2, activate: false })
		expect(popup.focus).not.toHaveBeenCalled()
		await browserHost.run('OpenMapCastWindow', { timelineId: 2 })
		expect(popup.focus).toHaveBeenCalledOnce()
		expect(openSpy).toHaveBeenCalledTimes(1)
	})

	it('a blocked pop-up is an answer when the map opened it by itself, and an error after a click', async () => {
		openSpy.mockReturnValue(null)
		expect(await browserHost.run('OpenMapCastWindow', { timelineId: 2, activate: false })).toEqual({ status: 'blocked' })
		await expect(browserHost.run('OpenMapCastWindow', { timelineId: 2, activate: true })).rejects.toThrow(/pop-ups/i)
	})

	it('closes on request, and the next open makes a new window', async () => {
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)
		await browserHost.run('OpenMapCastWindow', { timelineId: 2 })

		await browserHost.run('CloseMapCastWindow', {})
		expect(popup.close).toHaveBeenCalled()
		openSpy.mockReturnValue(fakeWindow())
		await browserHost.run('OpenMapCastWindow', { timelineId: 2 })
		expect(openSpy).toHaveBeenCalledTimes(2)
	})

	it('asks to use every screen only while the browser has not been answered', async () => {
		const getScreenDetails = vi.fn().mockResolvedValue({})
		vi.stubGlobal('getScreenDetails', getScreenDetails)
		const ask = vi.spyOn(navigator.permissions, 'query').mockResolvedValue({ state: 'prompt' } as PermissionStatus)
		await browserHost.run('OpenMapCastWindow', { timelineId: 2 })
		await vi.waitFor(() => expect(getScreenDetails).toHaveBeenCalledOnce())
		expect(ask).toHaveBeenCalledWith({ name: 'window-management' })

		for (const w of opened) w.closed = true
		ask.mockResolvedValue({ state: 'granted' } as PermissionStatus)
		await browserHost.run('OpenMapCastWindow', { timelineId: 2 })
		await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2))
		expect(getScreenDetails).toHaveBeenCalledOnce()
	})

	it('still opens, and keeps watching, when the browser will not say or store where it is', async () => {
		vi.useFakeTimers()
		vi.spyOn(navigator.permissions, 'query').mockRejectedValue(new TypeError('window-management is not a permission'))
		vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
		const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
		const popup = fakeWindow()
		openSpy.mockReturnValue(popup)

		await browserHost.run('OpenMapCastWindow', { timelineId: 2 })
		vi.advanceTimersByTime(500)
		popup.closed = true
		vi.advanceTimersByTime(500)

		expect(selfPushes(post)).toEqual([['MapCastClosed', {}]])
		expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('position'), expect.any(Error))
		expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Window management'), expect.any(TypeError))
	})

	it('goes with the page that opened it, and so does the archive', async () => {
		const cast = fakeWindow()
		openSpy.mockReturnValue(cast)
		await browserHost.run('OpenMapCastWindow', { timelineId: 2 })
		const archive = fakeWindow()
		openSpy.mockReturnValue(archive)
		vi.spyOn(window, 'postMessage').mockImplementation(() => {})
		await browserHost.run('OpenArchiveWindow', { timelineId: 2 })

		window.dispatchEvent(new Event('pagehide'))
		expect(cast.close).toHaveBeenCalled()
		expect(archive.close).toHaveBeenCalled()
	})
})

describe('window chrome, acting', () => {
	it('leaves full screen when already in it', async () => {
		Object.defineProperty(document, 'fullscreenElement', { value: document.body, configurable: true })
		document.exitFullscreen = vi.fn(() => Promise.resolve())
		try {
			await browserHost.run('WindowMaximizeRestore', {})
			expect(document.exitFullscreen).toHaveBeenCalled()
			expect(await browserHost.run('WindowGetMaximized', {})).toEqual({ isMaximized: true })
		} finally {
			delete (document as { fullscreenElement?: unknown }).fullscreenElement
		}
	})

	it('a pop-up closes itself, even a timeline one', async () => {
		Object.defineProperty(window, 'opener', { value: {}, configurable: true, writable: true })
		const href = vi.spyOn(window.location, 'href', 'set').mockImplementation(() => {})
		const close = vi.spyOn(window, 'close').mockImplementation(() => {})
		const was = location.pathname
		try {
			history.replaceState(null, '', '/timeline.html')
			await browserHost.run('WindowClose', {})
			expect(close).toHaveBeenCalled()
			expect(href).not.toHaveBeenCalled()
		} finally {
			window.opener = null
			history.replaceState(null, '', was)
		}
	})

	it('a closed timeline goes back to the landing page, and the landing page closes the tab', async () => {
		const href = vi.spyOn(window.location, 'href', 'set').mockImplementation(() => {})
		const close = vi.spyOn(window, 'close').mockImplementation(() => {})
		const was = location.pathname
		try {
			history.replaceState(null, '', '/timeline.html')
			await browserHost.run('WindowClose', {})
			expect(href).toHaveBeenCalledWith('index.html')
			expect(close).not.toHaveBeenCalled()

			history.replaceState(null, '', '/index.html')
			await browserHost.run('WindowClose', {})
			expect(close).toHaveBeenCalled()
		} finally {
			history.replaceState(null, '', was)
		}
	})

	it('has nothing to do for minimize, drag or always-on-top', async () => {
		for (const action of ['WindowMinimize', 'WindowStartDrag', 'WindowSetTopMost'])
			expect(await browserHost.run(action, {})).toBeUndefined()
	})
})

describe('fonts, refused', () => {
	it('falls back to the web-safe list when the user declines', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {})
		vi.stubGlobal('queryLocalFonts', vi.fn().mockRejectedValue(new Error('NotAllowedError')))
		expect(await browserHost.run('GetSystemFonts', {})).toContain('monospace')
	})

	it('falls back when the browser hands back no fonts at all', async () => {
		vi.stubGlobal('queryLocalFonts', vi.fn().mockResolvedValue([]))
		expect(await browserHost.run('GetSystemFonts', {})).toContain('monospace')
	})
})

describe('pictures', () => {
	it.each([
		['SetCharacterPortrait', { characterId: 'c1' }, 'SetCharacterPortraitFromPath'],
		['SetMapPicture', { mapId: 'm1' }, 'SetMapPictureFromPath'],
	])('%s uploads the picked image and hands its path on with what it is for', async (action, payload, then) => {
		picker([new File(['png'], 'my face.png')])
		const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ path: 'C:/tmp/f.png' }) })
		vi.stubGlobal('fetch', fetchMock)

		await browserHost.run(action, payload)

		expect(fetchMock.mock.calls[0]![0]).toBe('/upload?name=my%20face.png')
		expect(backend).toHaveBeenCalledWith(then, { ...payload, path: 'C:/tmp/f.png' })
	})

	it('adds every picked image to the item', async () => {
		const input = picker([new File(['a'], 'a.png'), new File(['b'], 'b.png')])
		vi.stubGlobal('fetch', vi.fn()
			.mockResolvedValueOnce({ ok: true, json: async () => ({ path: 'C:/tmp/a.png' }) })
			.mockResolvedValueOnce({ ok: true, json: async () => ({ path: 'C:/tmp/b.png' }) }))

		await browserHost.run('AddImageToItem', { itemId: 'i1' })

		expect(input.multiple).toBe(true)
		expect(backend).toHaveBeenCalledWith('AddImagesToItem', { itemId: 'i1', paths: ['C:/tmp/a.png', 'C:/tmp/b.png'] })
	})

	it('adds nothing when the picker is cancelled', async () => {
		picker([])
		expect(await browserHost.run('AddImageToItem', { itemId: 'i1' })).toEqual({ status: 'cancelled' })
		expect(backend).not.toHaveBeenCalled()
	})

	it("fails with the server's reason when it refuses an upload, and imports nothing", async () => {
		picker([new File(['x'], 'huge.png')])
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 413, text: async () => 'too big' }))
		await expect(browserHost.run('SetMapPicture', { mapId: 'm1' })).rejects.toThrow("Upload of 'huge.png' failed: 413 too big")
		expect(backend).not.toHaveBeenCalled()
	})
})

describe('shell', () => {
	it('opens a link in a new tab that cannot reach back into this one', async () => {
		await browserHost.run('OpenExternalUrl', { url: 'https://example.org' })
		expect(openSpy).toHaveBeenCalledWith('https://example.org', '_blank', 'noopener,noreferrer')
	})

	it.each([
		['OpenDataFolder', 'Data folder', 'D:/story'],
		['OpenBackupsFolder', 'Backups folder', 'D:/story/backups'],
	])('%s shows the path it cannot open', async (action, label, path) => {
		const alertMock = vi.fn()
		vi.stubGlobal('alert', alertMock)
		backend.mockResolvedValue({ DataRoot: 'D:/story', BackupsFolder: 'D:/story/backups' })

		await browserHost.run(action, {})

		expect(backend).toHaveBeenCalledWith('GetAppConfig', {})
		expect(alertMock.mock.calls[0]![0]).toMatch(new RegExp(`^${label}:\\s+${path}\\s`))
	})

	it('says a data folder can only be chosen in the desktop app, and chooses none', async () => {
		const alertMock = vi.fn()
		vi.stubGlobal('alert', alertMock)
		expect(await browserHost.run('BrowseDataFolder', {})).toEqual({ path: null })
		expect(alertMock.mock.calls[0]![0]).toContain('only possible in the desktop app')
	})
})
