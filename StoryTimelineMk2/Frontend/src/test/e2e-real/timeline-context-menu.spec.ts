import { test, expect, findPageByRole, openTimelinePage } from './fixtures'
import type { Page } from '@playwright/test'
import { jumpToYear } from '../ruler-probe'

/** The canvas's box on the page. */
async function canvasBox(tl: Page) {
  const box = await tl.locator('#timeline-main canvas').first().boundingBox()
  if (!box) throw new Error('Canvas bounding box not found')
  return box
}

/** The menu is whole inside the window: a guessed height once let the bottom rows fall off. */
async function expectOnScreen(tl: Page) {
  const menu = tl.locator('.context-menu')
  await expect(menu).toBeVisible()
  const box = (await menu.boundingBox())!
  const { w, h } = await tl.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(w)
  expect(box.y + box.height).toBeLessThanOrEqual(h)
}

/** Where a drawn item's box sits on the page, by its title; null when it is not on the stage. */
async function itemOnPage(tl: Page, title: string) {
  const box = await canvasBox(tl)
  const at = await tl.evaluate((wanted) => {
    type Root = { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, { items: { Id: string; Title: string }[] }> } } } } }
    const store = (document.getElementById('app') as unknown as Root).__vue_app__.config.globalProperties.$pinia._s.get('timeline')!
    const id = store.items.find(i => i.Title === wanted)?.Id
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const node = id && (window as any).__timelineStage?.findOne('#box-' + id)
    if (!node) return null
    const r = node.getClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, title)
  return at && { x: box.x + at.x, y: box.y + at.y }
}

test.describe('Timeline context menu — real backend', () => {
  let tl: Page

  test.beforeEach(async ({ mainPage, appContext, pageErrors }) => {
    await openTimelinePage(mainPage, appContext, pageErrors)
    tl = findPageByRole(appContext, 'timeline')!
  })

  test('right-click on the empty canvas offers the item types and the distance points', async () => {
    const box = await canvasBox(tl)
    await tl.mouse.click(box.x + 30, box.y + 12, { button: 'right' })
    const menu = tl.locator('.context-menu')
    for (const row of ['Event', 'Period', 'Age', 'Picture', 'Note', 'Distance – From', 'Distance – To', 'Special']) {
      await expect(menu.getByText(row, { exact: true })).toBeVisible()
    }
    await expectOnScreen(tl)
  })

  test('opened in the bottom-right corner, the menu stays whole on screen', async () => {
    const box = await canvasBox(tl)
    await tl.mouse.click(box.x + box.width - 3, box.y + box.height - 3, { button: 'right' })
    await expectOnScreen(tl)
  })

  test('a press outside closes it', async () => {
    const box = await canvasBox(tl)
    await tl.mouse.click(box.x + 30, box.y + 12, { button: 'right' })
    await expect(tl.locator('.context-menu')).toBeVisible()
    await tl.mouse.click(box.x + 20, box.y + box.height - 20)
    await expect(tl.locator('.context-menu')).toHaveCount(0)
  })

  test('Distance – From sets the start point and closes the menu', async () => {
    const box = await canvasBox(tl)
    await tl.mouse.click(box.x + 30, box.y + 12, { button: 'right' })
    await tl.locator('.context-menu').getByText('Distance – From', { exact: true }).click()
    await expect(tl.locator('.context-menu')).toHaveCount(0)
    const from = await tl.evaluate(() => {
      type Root = { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, { distanceFrom: number | null }> } } } } }
      return (document.getElementById('app') as unknown as Root).__vue_app__.config.globalProperties.$pinia._s.get('timeline')!.distanceFrom
    })
    expect(from).not.toBeNull()
  })

  test('right-click on an item names it and offers its actions, on screen', async () => {
    const item = await tl.evaluate(() => {
      type Root = { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, { items: { Title: string; TypeId: number; Year: number }[] }> } } } } }
      const store = (document.getElementById('app') as unknown as Root).__vue_app__.config.globalProperties.$pinia._s.get('timeline')!
      return store.items.find(i => i.TypeId === 1) ?? null
    })
    test.skip(!item, 'the first timeline holds no event')
    await jumpToYear(tl, item!.Year)
    await expect.poll(() => itemOnPage(tl, item!.Title), { timeout: 5_000 }).not.toBeNull()
    const at = (await itemOnPage(tl, item!.Title))!
    await tl.mouse.click(at.x, at.y, { button: 'right' })
    const menu = tl.locator('.context-menu')
    await expect(menu.locator('.menu-header')).toHaveText(item!.Title)
    for (const row of ['Edit', 'Distance – From', 'Distance – To', 'Delete']) {
      await expect(menu.getByText(row, { exact: true })).toBeVisible()
    }
    await expectOnScreen(tl)
  })
})
