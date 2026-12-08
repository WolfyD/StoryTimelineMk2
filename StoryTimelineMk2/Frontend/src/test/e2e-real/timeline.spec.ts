import { test, expect, findPageByRole, openTimelinePage, servesMedia } from './fixtures'
import type { Page } from '@playwright/test'

type Settings = { UseCustomScaling: boolean; CustomScale: number }
type Root = { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, {
  currentProject: { Id: number }; layoutSettings?: { Id: string }; settings?: Settings }> } } } } }

/** The page's copy of the zoom settings. */
const zoomInStore = (tl: Page) => tl.evaluate(() => {
  const s = (document.getElementById('app') as unknown as Root).__vue_app__.config.globalProperties.$pinia._s.get('timeline')!.settings!
  return { on: s.UseCustomScaling, scale: s.CustomScale }
})

/** Saves the timeline's zoom the way the settings dialog does: SaveSettings, which the host applies to the window. */
const saveZoom = (tl: Page, on: boolean, scale: number) => tl.evaluate(({ on, scale }) => {
  const store = (document.getElementById('app') as unknown as Root).__vue_app__.config.globalProperties.$pinia._s.get('timeline')!
  window.chrome!.webview!.postMessage({ action: 'SaveSettings', payload: {
    timelineId: store.currentProject.Id, layoutPresetId: store.layoutSettings?.Id ?? 'ls_default',
    useCustomScaling: on, customScale: scale } })
}, { on, scale })


test.describe('Timeline canvas — real backend', () => {
  test.beforeEach(async ({ mainPage, appContext, pageErrors }) => {
    await openTimelinePage(mainPage, appContext, pageErrors)
  })

  test('timeline workspace and header are rendered', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await expect(tl.locator('#timeline-workspace')).toBeVisible()
    await expect(tl.locator('#timeline-header h1')).not.toBeEmpty()
  })

  test('canvas container is present', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await expect(tl.locator('#timeline-main')).toBeVisible()
    await expect(tl.locator('#timeline-main canvas').first()).toBeVisible()
  })

  test('notes and distance tabs are present', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    const panel = tl.locator('#timeline-data-notes')
    await expect(panel).toBeVisible()
    const tabs = panel.locator('.tab-btn')
    await expect(tabs).toHaveCount(2)
    await expect(tabs.nth(0)).toContainText('Notes')
    await expect(tabs.nth(1)).toContainText('Distance')
  })

  test('jump-to-year input accepts a value', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    const input = tl.locator('#jump-to-year-input')
    await expect(input).toBeVisible()
    await input.fill('500')
    await input.press('Enter')
    await expect(tl.locator('#timeline-workspace')).toBeVisible()
  })

  test('LOD buttons are present and clickable', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    const lodContainer = tl.locator('#timeline-lod-container')
    await expect(lodContainer).toBeVisible()

    const buttons = lodContainer.locator('button')
    await expect(buttons).toHaveCount(2)

    await buttons.nth(1).click()
    await expect(tl.locator('#timeline-workspace')).toBeVisible()
  })

  test('clicking Distance tab switches to distance view', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    const panel = tl.locator('#timeline-data-notes')
    const distTab = panel.locator('.tab-btn', { hasText: 'Distance' })
    await distTab.click()
    await expect(distTab).toHaveClass(/active/)
  })

  test('it serves the app pictures', async ({ appContext }) => {
    expect(await servesMedia(findPageByRole(appContext, 'timeline')!)).toBe(true)
  })

  test('its browser zoom is kept per timeline: applied, told back to the page, and there again on reopening', async ({ mainPage, appContext, pageErrors }) => {
    let tl = findPageByRole(appContext, 'timeline')!
    const dpr = (p: Page) => p.evaluate(() => window.devicePixelRatio)
    await saveZoom(tl, false, 1)
    await expect.poll(() => zoomInStore(tl)).toEqual({ on: false, scale: expect.any(Number) })
    const plain = await dpr(tl)
    // Every ZoomChanged the host sends, as it arrives: whether one came at all, apart from what the store made of it.
    type Pushed = Window & { __zoomPushes?: unknown[] }
    const zoomPushes = (p: Page) => p.evaluate(() => (window as Pushed).__zoomPushes!)
    const recordZoomPushes = (p: Page) => p.evaluate(() => {
      const w = window as Pushed
      w.__zoomPushes = []
      window.chrome!.webview!.addEventListener('message', (e: MessageEvent) => {
        const msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data
        if (msg?.action === 'ZoomChanged') w.__zoomPushes!.push(msg.payload)
      })
    })
    try {
      await recordZoomPushes(tl)
      await saveZoom(tl, true, 1.25)
      await expect.poll(() => dpr(tl), { message: 'the window took the saved zoom' }).toBeCloseTo(plain * 1.25, 2)
      // The host's ZoomChanged, so a later settings Save does not put the old zoom back.
      await expect.poll(() => zoomPushes(tl), { message: 'the host told the page its new zoom' })
        .toContainEqual({ useCustomScaling: true, customScale: 1.25 })
      await expect.poll(() => zoomInStore(tl)).toEqual({ on: true, scale: 1.25 })

      tl = await openTimelinePage(mainPage, appContext, pageErrors)
      await expect.poll(() => dpr(tl), { message: 'the reopened window came back zoomed' }).toBeCloseTo(plain * 1.25, 2)

      // F10 goes back to 100%, and only clears the flag: the scale stays for the next F10.
      await recordZoomPushes(tl)
      await tl.bringToFront()
      await tl.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await tl.keyboard.press('F10')
      await expect.poll(() => dpr(tl), { message: 'F10 went back to 100%' }).toBeCloseTo(plain, 2)
      await expect.poll(() => zoomPushes(tl), { message: 'the host told the page about F10' })
        .toContainEqual({ useCustomScaling: false, customScale: 1.25 })
      await expect.poll(() => zoomInStore(tl)).toEqual({ on: false, scale: 1.25 })
    } finally {
      await saveZoom(tl, false, 1)
    }
    await expect.poll(() => dpr(tl)).toBeCloseTo(plain, 2)
  })
})
