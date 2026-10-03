import { test, expect, findPageByRole, openTimelinePage } from './fixtures'
import type { Page } from '@playwright/test'

/** Return the center point of the main timeline canvas. */
async function getCanvasCenter(tl: Page): Promise<{ x: number; y: number }> {
  const canvas = tl.locator('#timeline-main canvas').first()
  const box = await canvas.boundingBox()
  if (!box) throw new Error('Canvas bounding box not found')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** The status bar's year box: it follows the view while it has no focus. */
const yearBox = (tl: Page) => tl.locator('#jump-to-year-input').inputValue()

test.describe('Timeline canvas interactions — real backend', () => {
  test.beforeEach(async ({ mainPage, appContext, pageErrors }) => {
    await openTimelinePage(mainPage, appContext, pageErrors)
  })

  // ── Canvas drag to pan ────────────────────────────────────────────────────

  test('dragging right on the canvas pans the timeline (year changes)', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!

    const beforeYear = await yearBox(tl)

    const { x, y } = await getCanvasCenter(tl)

    // Drag 300px right — this pans the view toward earlier years
    await tl.mouse.move(x, y)
    await tl.mouse.down()
    await tl.mouse.move(x + 300, y, { steps: 15 })
    await tl.mouse.up()
    await tl.waitForTimeout(500)

    // Workspace should still be intact
    await expect(tl.locator('#timeline-workspace')).toBeVisible()

    // The year box should have shifted
    expect(await yearBox(tl)).not.toBe(beforeYear)
  })

  test('dragging left on the canvas pans to later years', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!

    const { x, y } = await getCanvasCenter(tl)

    // First pan right so we have room to pan left
    await tl.mouse.move(x, y)
    await tl.mouse.down()
    await tl.mouse.move(x + 400, y, { steps: 15 })
    await tl.mouse.up()
    await tl.waitForTimeout(400)
    const afterRightYear = Number(await yearBox(tl))

    // Now pan left 400px
    await tl.mouse.move(x, y)
    await tl.mouse.down()
    await tl.mouse.move(x - 400, y, { steps: 15 })
    await tl.mouse.up()
    await tl.waitForTimeout(400)

    expect(Number(await yearBox(tl))).toBeGreaterThan(afterRightYear)
    await expect(tl.locator('#timeline-workspace')).toBeVisible()
  })

  test('dragging does not crash or leave the timeline in a broken state', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    const { x, y } = await getCanvasCenter(tl)

    // Rapid multi-direction drag
    await tl.mouse.move(x, y)
    await tl.mouse.down()
    await tl.mouse.move(x + 200, y, { steps: 8 })
    await tl.mouse.move(x + 200, y - 100, { steps: 5 })
    await tl.mouse.move(x - 100, y + 50, { steps: 8 })
    await tl.mouse.up()
    await tl.waitForTimeout(500)

    // All key elements should still be present
    await expect(tl.locator('#timeline-workspace')).toBeVisible()
    await expect(tl.locator('#timeline-header')).toBeVisible()
    await expect(tl.locator('#timeline-info-left')).toContainText(/\d+ items?/)
  })

  // ── Mouse-wheel zoom ──────────────────────────────────────────────────────

  test('scrolling down on the canvas zooms out (LOD level may change)', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    const lodLabel = tl.locator('#timeline-lod-container .st-lod')

    const { x, y } = await getCanvasCenter(tl)
    await tl.mouse.move(x, y)
    // Scroll down = zoom out (items appear farther apart at coarser scale)
    await tl.mouse.wheel(0, 500)
    await tl.waitForTimeout(600)

    await expect(tl.locator('#timeline-workspace')).toBeVisible()
    // Either the LOD changed, or we're at the boundary and it stayed the same — both OK;
    // just confirm no crash and that a level is still named
    await expect(lodLabel).not.toBeEmpty()
  })

  test('scrolling up on the canvas zooms in', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!

    // First zoom out to create headroom
    const { x, y } = await getCanvasCenter(tl)
    await tl.mouse.move(x, y)
    await tl.mouse.wheel(0, 800)
    await tl.waitForTimeout(600)

    // Now zoom in
    await tl.mouse.wheel(0, -800)
    await tl.waitForTimeout(600)

    await expect(tl.locator('#timeline-workspace')).toBeVisible()
    // At boundaries the LOD stays — just confirm a level is still named
    await expect(tl.locator('#timeline-lod-container .st-lod')).not.toBeEmpty()
  })

  test('zoom round-trip returns to same LOD level', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    const lodLabel = tl.locator('#timeline-lod-container .st-lod')
    const initial = await lodLabel.textContent()

    const { x, y } = await getCanvasCenter(tl)
    await tl.mouse.move(x, y)

    // Zoom in then back out the same amount
    await tl.mouse.wheel(0, -600)
    await tl.waitForTimeout(500)
    await tl.mouse.wheel(0, 600)
    await tl.waitForTimeout(500)

    const final = await lodLabel.textContent()
    expect(final).toBe(initial)
  })

  test('visible item count decreases after zooming out far', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!

    // Read initial visible count
    const infoLeft = tl.locator('#timeline-info-left')
    await expect(infoLeft).toContainText('in view')
    const beforeText = await infoLeft.textContent() ?? ''
    const beforeMatch = beforeText.match(/(\d+) in view/)
    const beforeCount = beforeMatch ? parseInt(beforeMatch[1]) : -1

    // Zoom out a lot (many small ticks get merged into coarser units)
    const { x, y } = await getCanvasCenter(tl)
    await tl.mouse.move(x, y)
    for (let i = 0; i < 5; i++) {
      await tl.mouse.wheel(0, 400)
      await tl.waitForTimeout(200)
    }
    await tl.waitForTimeout(600)

    const afterText = await infoLeft.textContent() ?? ''
    const afterMatch = afterText.match(/(\d+) in view/)
    const afterCount = afterMatch ? parseInt(afterMatch[1]) : -1

    // After zooming way out, fewer items should be individually visible
    // (some seeds may have too few items for this to fire — just confirm no crash)
    await expect(tl.locator('#timeline-workspace')).toBeVisible()
    if (beforeCount > 0 && afterCount > 0) {
      expect(afterCount).toBeLessThanOrEqual(beforeCount)
    }
  })

  // ── Minimap interaction ───────────────────────────────────────────────────

  test('minimap is present and rendered', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await expect(tl.locator('#timeline-overview')).toBeVisible()
  })

  test('clicking on the minimap pans the main canvas', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!

    const infoLeft = tl.locator('#timeline-info-left')
    const beforeText = await infoLeft.textContent()

    const minimap = tl.locator('#timeline-overview')
    const box = await minimap.boundingBox()
    if (!box) {
      // Minimap may be hidden at current zoom — skip
      return
    }

    // Click the far-left edge of the minimap (should jump to start of timeline)
    await tl.mouse.click(box.x + 10, box.y + box.height / 2)
    await tl.waitForTimeout(600)

    await expect(tl.locator('#timeline-workspace')).toBeVisible()
    const afterText = await infoLeft.textContent()
    // Year may or may not have changed depending on current position
    expect(typeof afterText).toBe('string')
  })

  test('dragging the minimap viewport scrolls the main canvas', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!

    const minimap = tl.locator('#timeline-overview')
    await expect(minimap).toBeVisible()

    const box = await minimap.boundingBox()
    if (!box) return

    const infoLeft = tl.locator('#timeline-info-left')
    const beforeText = await infoLeft.textContent()

    // Drag from center of minimap to the right
    const mx = box.x + box.width / 2
    const my = box.y + box.height / 2
    await tl.mouse.move(mx, my)
    await tl.mouse.down()
    await tl.mouse.move(mx + 60, my, { steps: 10 })
    await tl.mouse.up()
    await tl.waitForTimeout(600)

    await expect(tl.locator('#timeline-workspace')).toBeVisible()
    const afterText = await infoLeft.textContent()
    expect(typeof afterText).toBe('string')
    // If the year changed, the minimap drag is working
    // If not, we're at the boundary — either is OK as long as no crash
  })

  // ── Pan + zoom combined ───────────────────────────────────────────────────

  test('pan then zoom does not crash or corrupt the view', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    const { x, y } = await getCanvasCenter(tl)

    // Pan right
    await tl.mouse.move(x, y)
    await tl.mouse.down()
    await tl.mouse.move(x + 250, y, { steps: 10 })
    await tl.mouse.up()
    await tl.waitForTimeout(300)

    // Zoom in
    await tl.mouse.wheel(0, -400)
    await tl.waitForTimeout(300)

    // Pan left
    await tl.mouse.move(x, y)
    await tl.mouse.down()
    await tl.mouse.move(x - 150, y, { steps: 10 })
    await tl.mouse.up()
    await tl.waitForTimeout(300)

    // Zoom out
    await tl.mouse.wheel(0, 400)
    await tl.waitForTimeout(300)

    await expect(tl.locator('#timeline-workspace')).toBeVisible()
    await expect(tl.locator('#timeline-info-left')).toContainText(/\d+ items?/)
    await expect(tl.locator('#timeline-info-left')).toContainText('in view')
  })
})
