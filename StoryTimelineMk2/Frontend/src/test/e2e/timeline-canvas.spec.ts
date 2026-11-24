import { test, expect } from '@playwright/test'
import { injectBridgeMock } from './bridge-mock'
import { jumpToYear, rulerIsDrawn, settledRuler } from '../ruler-probe'

/**
 * Tests for the timeline canvas page (localhost:5173/timeline.html).
 *
 * timeline.html → timeline.ts → TimelineApp.vue
 *
 * The page requires ?id=<timelineId> in the URL; without it TimelineApp shows
 * a critical error message. With a valid id it calls GetTimelineData and
 * renders the full timeline workspace.
 *
 * Key DOM facts from TimelineApp.vue:
 *   - #timeline-workspace wraps everything when loaded successfully
 *   - #timeline-header contains the <h1> with store.title and <h2> with author
 *   - TimelineCanvas renders a Konva stage — the outer div is the canvas container
 *     inside the Pane with id="timeline-main"
 *   - TimelineNotesPanel is inside Pane id="timeline-data-notes"
 *       - .tab-bar contains two .tab-btn elements: "Notes" and "Distance"
 *   - footer#timeline-status holds the year box (#jump-to-year-input) and
 *     #timeline-lod-container: Zoom out / Zoom in buttons around .st-lod
 */

test.describe('Timeline canvas page', () => {
  test.beforeEach(async ({ page }) => {
    await injectBridgeMock(page)
    // ?id=1 — the bridge mock returns GetTimelineData with Project.Id = 1
    await page.goto('/timeline.html?id=1')
    // Wait for the workspace to be rendered (isLoading → false)
    await page.waitForSelector('#timeline-workspace', { timeout: 5000 })
  })

  test('page loads — timeline workspace is visible', async ({ page }) => {
    await expect(page.locator('#timeline-workspace')).toBeVisible()
  })

  test('timeline title and author are rendered in the header', async ({ page }) => {
    // The bridge mock returns Title: 'Test Timeline', Author: 'Test Author'
    await expect(page.locator('#timeline-header h1')).toContainText('Test Timeline')
    await expect(page.locator('#timeline-header h2')).toContainText('Test Author')
  })

  test('canvas container (timeline-main pane) is visible', async ({ page }) => {
    // The Konva stage is mounted inside the Pane with id="timeline-main".
    // Konva creates a <div> wrapper and then a <canvas> inside it.
    await expect(page.locator('#timeline-main')).toBeVisible()
  })

  test('notes panel is visible with Notes and Distance tabs', async ({ page }) => {
    const notesPanel = page.locator('#timeline-data-notes')
    await expect(notesPanel).toBeVisible()

    // The tab bar has exactly two buttons
    const tabBtns = notesPanel.locator('.tab-btn')
    await expect(tabBtns).toHaveCount(2)

    await expect(tabBtns.nth(0)).toContainText('Notes')
    await expect(tabBtns.nth(1)).toContainText('Distance')
  })

  test('clicking Distance tab switches to distance view', async ({ page }) => {
    const notesPanel = page.locator('#timeline-data-notes')
    const distanceTab = notesPanel.locator('.tab-btn', { hasText: 'Distance' })

    await distanceTab.click()

    // After clicking, the Distance tab should get the 'active' class
    await expect(distanceTab).toHaveClass(/active/)

    // The Notes tab should no longer be active
    const notesTab = notesPanel.locator('.tab-btn', { hasText: 'Notes' })
    await expect(notesTab).not.toHaveClass(/active/)
  })

  test('jump-to-year input is visible and accepts numeric input', async ({ page }) => {
    const input = page.locator('#jump-to-year-input')
    await expect(input).toBeVisible()
    await input.fill('1500')
    await expect(input).toHaveValue('1500')
  })

  // Year 9999932800100000 at the years rung froze the window: past 2^53 the ruler's year-by-year
  // walk could not advance. The view stops at the furthest year an item can be dated instead, and
  // the box refuses anything beyond it with the browser's own message.
  test('the view stops at the furthest year, and the box refuses one beyond it', async ({ page }) => {
    await rulerIsDrawn(page)
    await jumpToYear(page, 2147483647)
    const atEdge = await settledRuler(page)
    expect(atEdge.some(l => l.includes('2147483'))).toBe(true)

    await jumpToYear(page, 9999932800100000)
    await expect(page.locator('#jump-to-year-input:invalid')).toHaveCount(1)
    expect(await settledRuler(page)).toEqual(atEdge)
  })

  test('LOD zoom buttons (+ and -) are visible', async ({ page }) => {
    const lodContainer = page.locator('#timeline-lod-container')
    await expect(lodContainer).toBeVisible()

    const buttons = lodContainer.locator('button')
    await expect(buttons).toHaveCount(2)
    await expect(buttons.first()).toHaveAttribute('aria-label', 'Zoom out')
    await expect(buttons.last()).toHaveAttribute('aria-label', 'Zoom in')
  })

  test('LOD label names the current level', async ({ page }) => {
    await expect(page.locator('#timeline-lod-container .st-lod')).not.toBeEmpty()
  })
})

test.describe('Timeline canvas page — missing id', () => {
  test('without ?id param, loading state is shown while waiting for host', async ({ page }) => {
    await injectBridgeMock(page)
    await page.goto('/timeline.html')

    // No ?id in URL → waitingForId = true → the loading status
    await expect(page.locator('#status-container')).toContainText('Loading timeline', { timeout: 5000 })
  })
})

test.describe('Timeline canvas page — the timeline will not load', () => {
  test('says so once, and the empty canvas does not throw on every resize after it', async ({ page }) => {
    await injectBridgeMock(page, { GetTimelineData: { status: 'error', message: 'db locked' } })
    // Every report the page sends the host, whichever net caught it.
    await page.addInitScript(() => {
      const wv = window.chrome!.webview!
      const post = wv.postMessage.bind(wv)
      ;(window as unknown as { __reports: string[] }).__reports = []
      wv.postMessage = (m: { action?: string; payload?: { context?: string; message?: string } }) => {
        if (m?.action === 'LogFrontendError') (window as unknown as { __reports: string[] }).__reports.push(`${m.payload?.context}: ${m.payload?.message}`)
        return post(m)
      }
    })
    await page.goto('/timeline.html?id=1')

    await expect(page.locator('.bm-panel', { hasText: 'This timeline could not be loaded' })).toBeVisible({ timeout: 5000 })
    await page.setViewportSize({ width: 900, height: 600 })
    await page.setViewportSize({ width: 1100, height: 700 })
    await page.waitForTimeout(300)
    const reports = await page.evaluate(() => (window as unknown as { __reports: string[] }).__reports)
    expect(reports, reports.join('\n')).toEqual(['timelineStore: Bridge Error loading timeline: db locked'])
  })
})
