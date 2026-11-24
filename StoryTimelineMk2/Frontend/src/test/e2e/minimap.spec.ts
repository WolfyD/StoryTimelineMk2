import { test, expect, type Page } from '@playwright/test'
import { injectBridgeMock } from './bridge-mock'

/**
 * The overview strip under the canvas, in a real Chromium: happy-dom has no 2d context, so a Konva
 * stage cannot be mounted in a unit test.
 */

const item = (Id: string, TypeId: number, AbsoluteStart: number) => ({
  Id, Title: Id, Description: '', Content: '', StoryId: null, TypeId,
  Year: Math.floor(AbsoluteStart), EndYear: Math.floor(AbsoluteStart), AbsoluteStart, AbsoluteEnd: AbsoluteStart,
  BookTitle: '', Chapter: '', Page: '', Color: '#4a90d9', CreationGranularity: 3, TimelineId: 1,
  ItemIndex: 0, ShowInNotes: true, Importance: 5, MinLodLevel: 3, LodVisibilityMask: 255,
})

// The minimap's own margin either side of the strip it draws the range across.
const MARGIN = 36

async function open(page: Page, items: unknown[]) {
  await injectBridgeMock(page, { __items: items })
  await page.goto('/timeline.html?id=1')
  await page.waitForSelector('#timeline-overview canvas', { timeout: 20_000 })
}

/** Clicks `fraction` of the way along the range, below the axis line where no bookmark is. */
async function clickAlong(page: Page, fraction: number) {
  const box = (await page.locator('#timeline-overview').boundingBox())!
  await page.mouse.click(box.x + MARGIN + fraction * (box.width - 2 * MARGIN), box.y + box.height - 4)
}

test.describe('the minimap', () => {
  test('a click lands where it was made, not on the nearest whole year', async ({ page }) => {
    // A story inside one year: before, a click past the middle rounded up into the next year.
    await open(page, [item('start', 8, 2000), item('mid', 1, 2000.5), item('end', 9, 2001)])
    const year = page.locator('#jump-to-year-input')
    await clickAlong(page, 0.7)
    await expect(year).toHaveValue('2000')
    await clickAlong(page, 0.2)
    await expect(year).toHaveValue('2000')
  })

  test('further along is later', async ({ page }) => {
    await open(page, [item('start', 8, 1000), item('mid', 1, 1500), item('end', 9, 2000)])
    const year = page.locator('#jump-to-year-input')
    await clickAlong(page, 0.25)
    await expect(year).toHaveValue('1250')
    await clickAlong(page, 0.75)
    await expect(year).toHaveValue('1750')
  })
})
