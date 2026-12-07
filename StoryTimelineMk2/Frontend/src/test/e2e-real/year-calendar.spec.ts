import { test, expect, openTimelinePage, pickFromMore, waitForNewPage } from './fixtures'
import type { Page } from '@playwright/test'

/** The year calendar window against the real backend: opened and closed from the timeline's ⋯ menu. */

/** The year at the middle of the timeline's view, as the timeline sends it. */
const yearInView = (tl: Page) => tl.evaluate(() => {
  type Root = { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, { centerAbsoluteTime: number }> } } } } }
  return Math.floor((document.getElementById('app') as unknown as Root).__vue_app__.config.globalProperties.$pinia._s.get('timeline')!.centerAbsoluteTime)
})

test.describe('Year calendar window — real backend', () => {
  test('opens on the year in view, draws its months, and the same menu entry closes it', async ({ mainPage, appContext, pageErrors }) => {
    const tl = await openTimelinePage(mainPage, appContext, pageErrors)
    const year = await yearInView(tl)

    await pickFromMore(tl, 'yearCalendar')
    const yc = await waitForNewPage(appContext, 'yearCalendar', 15_000, pageErrors)
    // It used to open on this year's date, whatever the story's, until the view was panned across a year.
    await expect(yc.locator('.yc-year-label')).toHaveText(`Year ${year}`, { timeout: 10_000 })
    await expect(yc.locator('.yc-month-grid')).toBeVisible()
    await expect(yc.locator('.yc-error')).toHaveCount(0)
    await expect(yc.locator('.yc-warning')).toHaveCount(0)

    const toggles = yc.locator('.yc-toggle')
    await toggles.first().click()
    await expect(toggles.first()).not.toHaveClass(/active/)
    await toggles.first().click()
    await expect(toggles.first()).toHaveClass(/active/)

    // A year the timeline sends goes through the host (f_YearCalendar.SendYearUpdate) to the page.
    // Sent by hand, so the timeline's view, which it saves, stays where it was.
    await tl.evaluate(y => (window as unknown as { chrome: { webview: { postMessage(m: unknown): void } } })
      .chrome.webview.postMessage({ action: 'SetCalendarYear', payload: { year: y } }), year + 3)
    await expect(yc.locator('.yc-year-label')).toHaveText(`Year ${year + 3}`, { timeout: 10_000 })

    const placed = await bounds(yc)
    // Each launch re-seeds the database and nothing here moves the window, so it is where
    // f_YearCalendar puts one with no stored place: 740 px in from the screen's right, 60 down.
    // The few px of slack are the borderless frame's resize band around the page.
    expect(Math.abs(placed.x * placed.dpr - (placed.screenRight * placed.dpr - 740))).toBeLessThan(12)
    expect(Math.abs(placed.y * placed.dpr - (placed.screenTop * placed.dpr + 60))).toBeLessThan(12)

    await tl.bringToFront()
    await pickFromMore(tl, 'yearCalendar')
    await expect.poll(() => yc.isClosed(), { timeout: 10_000 }).toBe(true)

    // Closing remembers where it was, and the next one opens there.
    await pickFromMore(tl, 'yearCalendar')
    const again = await waitForNewPage(appContext, 'yearCalendar', 15_000, pageErrors)
    await expect(again.locator('.yc-month-grid')).toBeVisible({ timeout: 10_000 })
    expect(await bounds(again)).toEqual(placed)
    await tl.bringToFront()
    await pickFromMore(tl, 'yearCalendar')
    await expect.poll(() => again.isClosed(), { timeout: 10_000 }).toBe(true)
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })
})

/** Where the window is on screen, as its page sees it. */
const bounds = (p: Page) => p.evaluate(() => {
  const s = screen as Screen & { availLeft: number; availTop: number }
  return { x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight,
    screenRight: s.availLeft + s.availWidth, screenTop: s.availTop, dpr: window.devicePixelRatio }
})
