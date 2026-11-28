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

type Root = { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, { items: { Id: string; Title: string; TypeId: number; Year: number }[] }> } } } } }

/** The timeline store's items, as the page holds them. */
const items = (tl: Page) => tl.evaluate(() =>
  (document.getElementById('app') as unknown as Root).__vue_app__.config.globalProperties.$pinia._s.get('timeline')!.items
    .map(i => ({ Id: i.Id, Title: i.Title, TypeId: i.TypeId, Year: i.Year })))

/** Where a Konva node (`box-<id>`, `bookmark-<id>`, `boundary-<id>`) sits on the page; null when it is not drawn. */
async function nodeOnPage(tl: Page, nodeId: string) {
  const box = await canvasBox(tl)
  const at = await tl.evaluate((id) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const node = (window as any).__timelineStage?.findOne('#' + id)
    if (!node) return null
    const r = node.getClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }, nodeId)
  return at && { x: box.x + at.x, y: box.y + at.y }
}

/** Where the node sits once it has stopped moving: a new node can still be easing in, or the view
  * re-clamping to a new flag, and a click on its first position missed it under load. */
async function settledOnPage(tl: Page, nodeId: string) {
  let last: { x: number; y: number } | null = null
  await expect.poll(async () => {
    const now = await nodeOnPage(tl, nodeId)
    const same = !!now && !!last && now.x === last.x && now.y === last.y
    last = now
    return same
  }, { timeout: 5_000, intervals: [100] }).toBe(true)
  // Off the canvas, a click lands on whatever is beside it (the sidebar opened its arrange dialog).
  const box = await canvasBox(tl)
  expect(last!.x, `${nodeId} is drawn off the canvas`).toBeGreaterThan(box.x)
  expect(last!.x).toBeLessThan(box.x + box.width)
  return last!
}

/**
 * Right-click the empty top of the canvas, a quarter in, and pick a row under Special. Not the
 * corner: the marker snaps to the nearest tick (BL-85), and from 30 px in that tick can sit left
 * of the canvas, where nothing can click it.
 */
async function fromSpecial(tl: Page, row: string) {
  const box = await canvasBox(tl)
  await tl.mouse.click(box.x + box.width / 4, box.y + 12, { button: 'right' })
  await tl.locator('.context-menu .menu-item--special').hover()
  await tl.locator('.context-menu .submenu').getByText(row, { exact: true }).click()
  await expect(tl.locator('.context-menu')).toHaveCount(0)
}

test.describe('Timeline context menu — real backend', () => {
  let tl: Page

  let before: Set<string>
  test.beforeEach(async ({ mainPage, appContext, pageErrors }) => {
    await openTimelinePage(mainPage, appContext, pageErrors)
    tl = findPageByRole(appContext, 'timeline')!
    before = new Set((await items(tl)).map(i => i.Id))
  })

  // A test that fails half way leaves its marker in the shared database, and a stray end flag
  // hides every event after it from the tests that follow. Whatever a test added, it takes away.
  test.afterEach(async () => {
    const strays = (await items(tl)).filter(i => !before.has(i.Id)).map(i => i.Id)
    // A string, so Playwright's transform cannot turn the page's import() into a require().
    if (strays.length) await tl.evaluate(`import('/src/bridge/api.ts').then(async ({ BackendAPI }) => {
      for (const id of ${JSON.stringify(strays)}) await BackendAPI.DeleteItem(id)
    })`)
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

  test('with both distance points set and shown in the timeline, the bracket joins them', async () => {
    const box = await canvasBox(tl)
    for (const [at, row] of [[box.width / 4, 'Distance – From'], [box.width * 3 / 4, 'Distance – To']] as const) {
      await tl.mouse.click(box.x + at, box.y + 12, { button: 'right' })
      await tl.locator('.context-menu').getByText(row, { exact: true }).click()
    }
    const setShown = (on: boolean) => tl.evaluate((v) => {
      type Root = { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, { showMeasureInTimeline: boolean }> } } } } }
      (document.getElementById('app') as unknown as Root).__vue_app__.config.globalProperties.$pinia._s.get('timeline')!.showMeasureInTimeline = v
    }, on)
    await setShown(true)
    const lines = tl.locator('#timeline-main svg.measure line')
    await expect(lines).toHaveCount(3)
    const [from, to] = await Promise.all([0, 1].map(async i => Number(await lines.nth(i).getAttribute('x1'))))
    expect(from).toBeLessThan(to)
    await setShown(false)
    await expect(lines).toHaveCount(0)
  })

  test('right-click on an item names it and offers its actions, on screen', async () => {
    const item = (await items(tl)).find(i => i.TypeId === 1)
    test.skip(!item, 'the first timeline holds no event')
    await jumpToYear(tl, item!.Year)
    await expect.poll(() => nodeOnPage(tl, 'box-' + item!.Id), { timeout: 5_000 }).not.toBeNull()
    const at = (await nodeOnPage(tl, 'box-' + item!.Id))!
    await tl.mouse.click(at.x, at.y, { button: 'right' })
    const menu = tl.locator('.context-menu')
    await expect(menu.locator('.menu-header')).toHaveText(item!.Title)
    for (const row of ['Edit', 'Distance – From', 'Distance – To', 'Delete']) {
      await expect(menu.getByText(row, { exact: true })).toBeVisible()
    }
    await expectOnScreen(tl)
  })

  test('Special → Bookmark drops one; its own menu deletes it', async () => {
    const before = new Set((await items(tl)).map(i => i.Id))
    await fromSpecial(tl, 'Bookmark')
    await expect.poll(async () => (await items(tl)).filter(i => !before.has(i.Id)).length).toBe(1)
    const bm = (await items(tl)).find(i => !before.has(i.Id))!
    expect(bm.TypeId).toBe(6)
    expect(bm.Title).toBe(`Bookmark ${bm.Year}`)
    const at = await settledOnPage(tl, 'bookmark-' + bm.Id)
    await tl.mouse.click(at.x, at.y, { button: 'right' })
    await tl.locator('.context-menu').getByText('Delete', { exact: true }).click()
    await expect.poll(async () => (await items(tl)).some(i => i.Id === bm.Id)).toBe(false)
  })

  test('Special → Timeline End drops the flag; a click on the flag removes it', async () => {
    test.skip((await items(tl)).some(i => i.TypeId === 9), 'this timeline already has an end')
    await fromSpecial(tl, 'Timeline End')
    await expect.poll(async () => (await items(tl)).find(i => i.TypeId === 9)?.Title ?? null).toBe('Timeline End')
    const end = (await items(tl)).find(i => i.TypeId === 9)!
    const at = await settledOnPage(tl, 'boundary-' + end.Id)
    await tl.mouse.click(at.x, at.y)
    const menu = tl.locator('.context-menu')
    await expect(menu.locator('.menu-header')).toHaveText('Timeline End')
    await menu.getByText('Remove marker', { exact: true }).click()
    await expect.poll(async () => (await items(tl)).some(i => i.TypeId === 9)).toBe(false)
  })

  // The data panel's locate button: the item's box swells with a glow and it fades again.
  test('a pulsed item glows on the canvas, then fades', async () => {
    const item = (await items(tl)).find(i => i.TypeId === 1)
    test.skip(!item, 'the first timeline holds no event')
    await jumpToYear(tl, item!.Year)
    await expect.poll(() => nodeOnPage(tl, 'box-' + item!.Id), { timeout: 5_000 }).not.toBeNull()
    const glow = () => tl.evaluate((id) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return ((window as any).__timelineStage.findOne('#box-' + id)?.shadowOpacity() ?? 0) as number
    }, item!.Id)
    await tl.evaluate((id) => {
      type Store = { pulseItemId: string | null }
      ;((document.getElementById('app') as unknown as { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, Store> } } } } })
        .__vue_app__.config.globalProperties.$pinia._s.get('timeline')!).pulseItemId = id
    }, item!.Id)
    await expect.poll(glow, { timeout: 2_000 }).toBeGreaterThan(0.5)
    await expect.poll(glow, { timeout: 3_000 }).toBe(0)
  })
})
