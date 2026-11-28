import { describe, it, expect, vi, afterEach } from 'vitest'
import {
	shotFit, paintBackdrop, SHOT_PAD, SHOT_GRID, SHOT_MAX_SIDE, SHOT_MAX_AREA,
	SHOT_LINE_INK, SHOT_DOT_INK, type ShotBack, pngOf, copyPng, downloadPng,
} from '@/utils/imageExport'

/**
 * A canvas context that writes down what it was asked to do. happy-dom has no real 2D context and
 * a real one would only let us check pixels, which is not what is worth pinning here: what matters
 * is that transparent paints nothing at all and that the paper is ruled in export pixels.
 */
function fakeCtx() {
	const calls: string[] = []
	const ctx = {
		calls,
		fillStyle: '', strokeStyle: '', lineWidth: 0,
		fillRect: () => calls.push('fillRect'),
		beginPath: () => calls.push('beginPath'),
		moveTo: () => calls.push('moveTo'),
		lineTo: () => calls.push('lineTo'),
		stroke: () => calls.push('stroke'),
		arc: () => calls.push('arc'),
		fill: () => calls.push('fill'),
	}
	return ctx as unknown as CanvasRenderingContext2D & { calls: string[] }
}

const paint = (back: ShotBack, w = 400, h = 300, ratio = 1) => {
	const ctx = fakeCtx()
	paintBackdrop(ctx, w, h, ratio, back, '#0f172a')
	return ctx
}

describe('shotFit', () => {
	it('crops to what was drawn, with a margin all round', () => {
		const fit = shotFit({ x: 10, y: -20, width: 600, height: 400 }, 2)!
		expect(fit.box).toEqual({
			x: 10 - SHOT_PAD, y: -20 - SHOT_PAD,
			width: 600 + SHOT_PAD * 2, height: 400 + SHOT_PAD * 2,
		})
	})

	it('keeps the ratio asked for when the picture is a sane size', () => {
		const fit = shotFit({ x: 0, y: 0, width: 800, height: 600 }, 4)!
		expect(fit.ratio).toBe(4)
		expect(fit.capped).toBe(false)
	})

	it('comes down to fit rather than handing back a blank canvas', () => {
		// The real case: the 41-person chain straightened out, which is 13,438 wide.
		const fit = shotFit({ x: 0, y: 0, width: 13438 - SHOT_PAD * 2, height: 321 }, 4)!
		expect(fit.capped).toBe(true)
		expect(Math.round(fit.box.width * fit.ratio)).toBe(SHOT_MAX_SIDE)
	})

	it('leaves that same picture alone at a ratio it can carry', () => {
		// 1x is under the cap, so nothing is taken off it — the other half of the branch.
		const fit = shotFit({ x: 0, y: 0, width: 13438 - SHOT_PAD * 2, height: 321 }, 1)!
		expect(fit.ratio).toBe(1)
		expect(fit.capped).toBe(false)
	})

	it('holds every export inside what a browser will encode', () => {
		// Square, wide, tall and enormous: no shape may come out over either ceiling.
		for (const [w, h] of [[900, 900], [40000, 300], [300, 40000], [20000, 20000]] as const) {
			for (const want of [1, 2, 4]) {
				const fit = shotFit({ x: 0, y: 0, width: w, height: h }, want)!
				const px = [fit.box.width * fit.ratio, fit.box.height * fit.ratio]
				expect(Math.max(...px), `${w}x${h} at ${want}`).toBeLessThanOrEqual(SHOT_MAX_SIDE + 1)
				expect(px[0]! * px[1]!, `${w}x${h} at ${want}`).toBeLessThanOrEqual(SHOT_MAX_AREA * 1.01)
			}
		}
	})

	it('says there is no picture rather than exporting a file nobody can open', () => {
		expect(shotFit(null, 2)).toBeNull()
		expect(shotFit({ x: 0, y: 0, width: 0, height: 0 }, 2)).toBeNull()
		expect(shotFit({ x: 0, y: 0, width: 500, height: 0 }, 2)).toBeNull()
	})
})

describe('paintBackdrop', () => {
	it('paints nothing at all when the picture is to be transparent', () => {
		expect(paint('none').calls).toEqual([])
	})

	it('fills once and rules nothing for plain', () => {
		expect(paint('plain').calls).toEqual(['fillRect'])
	})

	it('rules the paper both ways', () => {
		const ctx = paint('lines', 400, 300)
		expect(ctx.calls.filter(c => c === 'moveTo')).toHaveLength(
			Math.ceil(400 / SHOT_GRID) - 1 + Math.ceil(300 / SHOT_GRID) - 1)
		expect(ctx.calls).toContain('stroke')
		expect(ctx.strokeStyle).toBe(SHOT_LINE_INK)
	})

	it('puts a dot at every crossing, in its own darker ink', () => {
		const ctx = paint('dots', 400, 300)
		expect(ctx.calls.filter(c => c === 'arc')).toHaveLength(
			(Math.ceil(400 / SHOT_GRID) - 1) * (Math.ceil(300 / SHOT_GRID) - 1))
		expect(ctx.fillStyle).toBe(SHOT_DOT_INK)
	})

	it('rules in export pixels, so the paper looks the same at every size', () => {
		// Twice the ratio is twice the canvas, so the count of rules has to come out the same.
		const one = paint('lines', 400, 300, 1).calls.filter(c => c === 'moveTo').length
		const four = paint('lines', 1600, 1200, 4).calls.filter(c => c === 'moveTo').length
		expect(four).toBe(one)
	})
})

describe('pngOf, copyPng and downloadPng', () => {
	afterEach(() => {
		vi.restoreAllMocks()
		vi.unstubAllGlobals()
		document.documentElement.style.removeProperty('--app-bg')
	})

	const shot = () => Object.assign(document.createElement('canvas'), { width: 30, height: 20 })
	const withCtx = () => {
		const ctx = { ...fakeCtx(), drawImage: vi.fn() }
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
		return ctx
	}

	it('paints the page\'s own dark behind the shot, the shot on top, and hands back the PNG', async () => {
		document.documentElement.style.setProperty('--app-bg', '#123456')
		const ctx = withCtx()
		const blob = new Blob(['png'])
		const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(blob))
		const s = shot()
		expect(await pngOf(s, 2, 'plain')).toBe(blob)
		expect(ctx.fillStyle).toBe('#123456')
		expect(ctx.calls).toEqual(['fillRect'])
		expect(ctx.drawImage).toHaveBeenCalledWith(s, 0, 0)
		expect(toBlob.mock.calls[0]![1]).toBe('image/png')
	})

	it('no --app-bg is the app\'s slate; transparent paints nothing behind', async () => {
		const ctx = withCtx()
		vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(new Blob(['png'])))
		await pngOf(shot(), 1, 'plain')
		expect(ctx.fillStyle).toBe('#0f172a')
		const bare = withCtx()
		await pngOf(shot(), 1, 'none')
		expect(bare.calls).toEqual([])
	})

	it('says so when there is no 2D canvas, or the PNG will not encode', async () => {
		vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
		await expect(pngOf(shot(), 1, 'plain')).rejects.toThrow('this window would not give the page a 2D canvas')
		withCtx()
		vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(null))
		await expect(pngOf(shot(), 1, 'plain')).rejects.toThrow('the picture would not encode as a PNG')
	})

	it('copy: without ClipboardItem it says to save instead and never builds the picture', async () => {
		vi.stubGlobal('ClipboardItem', undefined)
		const make = vi.fn(async () => new Blob(['png']))
		await expect(copyPng(make)).rejects.toThrow('this window has no clipboard access — save the picture instead')
		expect(make).not.toHaveBeenCalled()
	})

	it('copy: the PNG goes onto the clipboard as image/png', async () => {
		class Item { constructor(public parts: Record<string, Blob>) {} }
		vi.stubGlobal('ClipboardItem', Item)
		const write = vi.fn(async () => {})
		vi.stubGlobal('navigator', { clipboard: { write } })
		const blob = new Blob(['png'])
		await copyPng(async () => blob)
		expect((write.mock.calls[0] as unknown as [Item[]])[0][0]!.parts).toEqual({ 'image/png': blob })
	})

	it('save: clicks a link with the name, and lets the URL go even when the click throws', async () => {
		const revoke = vi.fn()
		vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: revoke }))
		const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
		await downloadPng(Promise.resolve(new Blob(['png'])), 'web.png')
		const clicked = click.mock.contexts[0] as HTMLAnchorElement
		expect(clicked.download).toBe('web.png')
		expect(clicked.href).toBe('blob:x')
		expect(revoke).toHaveBeenCalledWith('blob:x')
		click.mockImplementation(() => { throw new Error('no') })
		await expect(downloadPng(Promise.resolve(new Blob(['png'])), 'a.png')).rejects.toThrow('no')
		expect(revoke).toHaveBeenCalledTimes(2)
	})

	it('save: a picture that failed to build makes no URL at all', async () => {
		const make = vi.fn(() => 'blob:x')
		vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: make, revokeObjectURL: vi.fn() }))
		await expect(downloadPng(Promise.reject(new Error('nothing drawn')), 'a.png')).rejects.toThrow('nothing drawn')
		expect(make).not.toHaveBeenCalled()
	})
})
