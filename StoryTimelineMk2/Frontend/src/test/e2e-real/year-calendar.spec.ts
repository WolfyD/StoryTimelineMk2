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

    await tl.bringToFront()
    await pickFromMore(tl, 'yearCalendar')
    await expect.poll(() => yc.isClosed(), { timeout: 10_000 }).toBe(true)
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })
})
