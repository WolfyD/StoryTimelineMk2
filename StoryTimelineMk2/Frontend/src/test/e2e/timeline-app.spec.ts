import { test, expect } from '@playwright/test'
import { injectBridgeMock } from './bridge-mock'

/**
 * Tests for the main app page (localhost:5173/).
 *
 * This page is driven by App.vue which renders:
 *   - A <SplashTitle> with "Story Timeline" h1
 *   - A <ProjectContainer> showing the project list
 *   - A bottom menu with import/export icons, a gear (app settings), and a
 *     new-project expand button
 *   - A jump-to-year input (inside timeline.html, not this page — but the
 *     bottom menu has the new-project input here)
 */

test.describe('Main app page — project list', () => {
  test.beforeEach(async ({ page }) => {
    await injectBridgeMock(page)
    await page.goto('/')
  })

  test('page loads — "Story Timeline" heading is visible', async ({ page }) => {
    await expect(page.locator('h1')).toContainText('Story Timeline')
  })

  test('project list renders the mocked timeline title', async ({ page }) => {
    // The bridge mock returns a GetAllTimelines response with Title: 'Test Timeline'.
    // App.vue calls HandleGetTimelines() on load, which populates store.projects,
    // rendered by ProjectContainer as .project-timeline-row elements.
    await expect(page.locator('.project-timeline-row')).toContainText('Test Timeline', { timeout: 5000 })
  })

  test('new-project button is visible', async ({ page }) => {
    // The PhPlusCircle icon is inside #new-project-open-button which lives
    // inside #new-project-container.
    await expect(page.locator('#new-project-container')).toBeVisible()
  })

  test('clicking new-project button opens the project setup panel', async ({ page }) => {
    // The container expands (gets class "open") and shows the text input.
    const container = page.locator('#new-project-container')
    await container.locator('#new-project-open-button').click()
    await expect(container).toHaveClass(/open/)
    await expect(page.locator('#new-project-title')).toBeVisible()
  })

  test('new-project name input accepts text', async ({ page }) => {
    // Expand first, then type.
    const container = page.locator('#new-project-container')
    await container.locator('#new-project-open-button').click()
    await expect(page.locator('#new-project-title')).toBeVisible()
    await page.locator('#new-project-title').fill('My Great Story')
    await expect(page.locator('#new-project-title')).toHaveValue('My Great Story')
  })

  test('app settings gear icon is visible', async ({ page }) => {
    // The PhGear button sits inside #import-export-container.
    await expect(page.locator('#import-export-container')).toBeVisible()
  })
})

test.describe('Main app page — what used to go wrong', () => {
  test('a long list scrolls inside its box', async ({ page }) => {
    const data = Array.from({ length: 30 }, (_, i) => ({ Id: i + 1, Title: `Story ${i + 1}`, Color: null }))
    await injectBridgeMock(page, { GetAllTimelines: { status: 'ok', data } })
    await page.goto('/')
    const last = page.locator('.project-timeline-row-container').last()
    await expect(last).toContainText('Story 30')
    // The rows used to run out of the box and under the bottom menu.
    await last.scrollIntoViewIfNeeded()
    const box = (await page.locator('#project-container').boundingBox())!
    const row = (await last.boundingBox())!
    expect(row.y + row.height).toBeLessThanOrEqual(box.y + box.height + 1)
    await expect(page.locator('#new-project-container')).toBeInViewport()
  })

  test('a failed duplicate says why instead of doing nothing', async ({ page }) => {
    await injectBridgeMock(page, { DuplicateTimeline: { status: 'error', message: 'boom' } })
    await page.goto('/')
    await page.locator('.ellipsis-button').first().click()
    await page.locator('[data-tip="Duplicate"]').first().click()
    await page.locator('[data-primary]').click()
    await expect(page.locator('.bm-title')).toHaveText('The timeline could not be duplicated')
    await expect(page.locator('.confirm-msg')).toHaveText('boom')
  })

  test('a name already in use is explained, and the bar keeps it', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('lastAuthor', 'Test Author'))
    // The backend's answer to a taken name: -1, which used to be dropped without a word.
    await injectBridgeMock(page, { CreateProject: -1 })
    await page.goto('/')
    await page.locator('#new-project-open-button').click()
    await page.locator('#new-project-title').fill('Test Timeline')
    await page.locator('#start-project-button').click()
    await expect(page.locator('.bm-title')).toHaveText('That name is taken')
    await expect(page.locator('#new-project-title')).toHaveValue('Test Timeline')
  })
})

test.describe('Main app page — finding and opening a timeline', () => {
  test('a new timeline opens as soon as it is made, and is marked for the way back', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('lastAuthor', 'Test Author'))
    const data = [{ Id: 1, Title: 'Old', Color: null }, { Id: 7, Title: 'Fresh', Color: null }]
    await injectBridgeMock(page, { CreateProject: 7, GetAllTimelines: { status: 'ok', data } })
    await page.goto('/')
    await expect(page.locator('.last-opened-mark')).toHaveCount(0)

    const opened: number[] = []
    await page.exposeFunction('_opened', (id: number) => { opened.push(id) })
    await page.evaluate(() => {
      const orig = window.chrome!.webview!.postMessage.bind(window.chrome!.webview!)
      window.chrome!.webview!.postMessage = (msg: unknown) => {
        const parsed = typeof msg === 'string' ? JSON.parse(msg) : msg
        if (parsed?.action === 'OpenTimeline') {
          (window as unknown as { _opened: (id: number) => void })._opened(parsed.payload.id)
        }
        orig(msg)
      }
    })

    await page.locator('#new-project-open-button').click()
    await page.locator('#new-project-title').fill('Fresh')
    await page.locator('#start-project-button').click()

    await expect.poll(() => opened).toEqual([7])
    const fresh = page.locator('.project-timeline-row-container', { hasText: 'Fresh' })
    await expect(fresh.locator('.last-opened-mark')).toBeVisible()
    await expect(page.locator('.last-opened-mark')).toHaveCount(1)
  })

  test('past five timelines a search box narrows the list, and Enter opens the top match', async ({ page }) => {
    const data = Array.from({ length: 30 }, (_, i) => ({ Id: i + 1, Title: `Story ${i + 1}`, Color: null }))
    await injectBridgeMock(page, { GetAllTimelines: { status: 'ok', data, itemCounts: { 17: 340 } } })
    await page.goto('/')
    const rows = page.locator('.project-timeline-row-container')
    await expect(rows).toHaveCount(30)

    const box = page.locator('#project-search input')
    await box.fill('story 17')
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toHaveAttribute('data-tip', '340 items')

    await box.press('Enter')
    await expect(page.locator('.last-opened-mark')).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('lastOpenedTimeline'))).toBe('17')
  })
})
