import { test as base, chromium, expect } from '@playwright/test'
import type { Browser, BrowserContext, Page } from '@playwright/test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const CDP_PORT = parseInt(process.env.STORYTIMELINE_REMOTE_DEBUG_PORT ?? '9222')
export const CDP_URL  = `http://localhost:${CDP_PORT}`

/** Worker-scoped: one CDP connection for the whole run, not one per test. */
export type RealWorkerFixtures = {
  appBrowser: Browser
  appContext: BrowserContext
}

export type RealFixtures = RealWorkerFixtures & {
  mainPage: Page
  /** Console errors and uncaught page exceptions collected from all CDP pages during this test. */
  pageErrors: string[]
}

export const test = base.extend<Omit<RealFixtures, keyof RealWorkerFixtures>, RealWorkerFixtures>({
  // Playwright reads the fixtures a function needs from its destructuring, so it must be there.
  // oxlint-disable-next-line no-empty-pattern
  appBrowser: [async ({}, use) => {
    const browser = await chromium.connectOverCDP(CDP_URL)
    await use(browser)
    await browser.close()
  }, { scope: 'worker' }],

  appContext: [async ({ appBrowser }, use) => {
    const ctx = appBrowser.contexts()[0]
    if (!ctx) throw new Error('CDP: no browser context found')
    await use(ctx)
  }, { scope: 'worker' }],

  // Test-scoped: fresh error bucket per test, auto-attaches to all open and future pages.
  pageErrors: async ({ appContext }, use) => {
    const errors: string[] = []

    const attachToPage = (page: Page) => {
      page.on('console', msg => {
        if (msg.type() === 'error') errors.push(`[console:error] ${msg.text()}`)
      })
      page.on('pageerror', err => {
        errors.push(`[uncaught] ${err.message}`)
      })
    }

    appContext.pages().forEach(attachToPage)
    appContext.on('page', attachToPage)

    await use(errors)

    appContext.off('page', attachToPage)
  },

  mainPage: async ({ appContext, pageErrors: _pe }, use) => {
    // _pe referenced only to ensure the listener is installed before the test body runs
    const page = findPageByRole(appContext, 'main')
    if (!page) throw new Error(`CDP: main page not found. URLs: ${appContext.pages().map(p => p.url()).join(', ')}`)
    await page.bringToFront()
    await use(page)
  },
})

export { expect }

// ─────────────────────────── helpers ────────────────────────────────────────

type PageRole = 'main' | 'timeline' | 'editItem' | 'calendar' | 'characters' | 'relations' | 'map' | 'mapCast' | 'archive' | 'yearCalendar'

function matchesRole(p: Page, role: PageRole): boolean {
  const u = p.url()
  switch (role) {
    case 'main': {
      // Pre-warmed windows sit on about:blank until shown — only the landing page is "main".
      const path = u.startsWith('http') ? new URL(u).pathname : ''
      return path === '/' || path.endsWith('/index.html')
    }
    case 'timeline': return u.includes('timeline.html')
    case 'editItem': return u.includes('editItem.html')
    case 'calendar': return u.includes('calendar.html')
    case 'characters': return u.includes('characters.html')
    case 'relations': return u.includes('relations.html')
    case 'map': return u.includes('/map.html')
    case 'mapCast': return u.includes('mapCast.html')
    case 'archive': return u.includes('archive.html')
    case 'yearCalendar': return u.includes('yearCalendar.html')
  }
}

export function findPageByRole(ctx: BrowserContext, role: PageRole): Page | undefined {
  return ctx.pages().find(p => matchesRole(p, role))
}

/**
 * Wait for a page matching the given role to appear in the CDP context.
 * If it times out, any collected page errors are appended to the thrown message.
 */
export async function waitForNewPage(
  ctx: BrowserContext,
  role: PageRole,
  timeoutMs = 8000,
  errors?: string[],
): Promise<Page> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const page = ctx.pages().find(p => matchesRole(p, role))
    if (page) return page
    await new Promise(r => setTimeout(r, 150))
  }
  const errSuffix = errors?.length
    ? `\n\nPage errors collected during wait:\n  ${errors.join('\n  ')}`
    : ''
  throw new Error(`CDP: timed out waiting for ${role} page (${timeoutMs}ms)${errSuffix}`)
}

/**
 * Close every modal on the page, topmost first: Esc reaches only the top one (`useModal`). The
 * real-app tests share one app, so a modal one test leaves open covers the page for every test
 * after it. Call this before clicking anything on a page an earlier test may have used.
 */
export async function closeModals(page: Page): Promise<void> {
  const panels = page.locator('.bm-panel')
  for (let i = 0; i < 5 && (await panels.count()) > 0; i++) {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
  }
  await expect(panels, 'a modal would not close on Esc').toHaveCount(0, { timeout: 2000 })
}

/**
 * Close any open timeline windows via the WinForms bridge, then open the first
 * timeline on the landing page and wait for it to finish loading.
 *
 * Uses the WindowClose bridge action (proper WinForms close) instead of
 * window.close() which is a no-op in WebView2.
 */
export async function openTimelinePage(
  mainPage: Page,
  ctx: BrowserContext,
  pageErrors?: string[],
): Promise<Page> {
  const existingTimelines = ctx.pages().filter(p => p.url().includes('timeline.html'))
  for (const page of existingTimelines) {
    try {
      await page.evaluate(() => {
        window.chrome!.webview!.postMessage({ action: 'WindowClose', payload: null })
      })
    } catch {
      // page may already be closing or detached — ignore
    }
    // Wait until it is really gone. This used to give up silently after 3 s, and a window still
    // closing was then the "timeline" waitForNewPage and findPageByRole handed the test, which
    // lost its flyout or panel when the window finished closing (the About/Help flakes).
    await expect.poll(() => page.isClosed(), { timeout: 10_000, message: 'an earlier timeline window would not close' }).toBe(true)
  }

  await closeModals(mainPage)
  const firstRow = mainPage.locator('.project-timeline-row-container').first()
  await expect(firstRow).toBeVisible({ timeout: 8000 })
  await firstRow.click()

  const tl = await waitForNewPage(ctx, 'timeline', 10_000, pageErrors)
  await tl.waitForSelector('#timeline-workspace', { timeout: 10_000 })
  return tl
}

/** Close a window the WinForms way — window.close() is a no-op in WebView2. */
export async function closeWindow(page: Page): Promise<void> {
  try {
    await page.evaluate(() => {
      window.chrome!.webview!.postMessage({ action: 'WindowClose', payload: null })
    })
    await page.waitForEvent('close', { timeout: 3000 }).catch(() => {})
  } catch {
    // already closing or detached
  }
}

/**
 * Whether the window serves the app's pictures at https://media.app/: a file put in the run's media
 * folder (Start-E2EApp's data root) answers; an unmapped host, like a missing file, does not answer
 * at all. no-cors: the page is another origin.
 */
export async function servesMedia(page: Page): Promise<boolean> {
  const media = join(process.env.TEMP!, 'StoryTimelineE2E', 'Media')
  mkdirSync(media, { recursive: true })
  writeFileSync(join(media, 'e2e-probe.txt'), 'probe')
  try {
    return await page.evaluate(() => fetch('https://media.app/e2e-probe.txt', { mode: 'no-cors' }).then(() => true, () => false))
  } finally {
    rmSync(join(media, 'e2e-probe.txt'), { force: true })
  }
}

/** Pick a command from the toolbar's ⋯ menu — the project's windows live there unless pinned to the sidebar. */
export async function pickFromMore(tl: Page, id: string) {
  await tl.locator('.tb-more').click()
  await tl.locator(`.tb-menu [data-cmd="${id}"]`).click()
}

/**
 * Open the Characters window from the timeline's ⋯ menu and wait for its cast to load.
 *
 * It waits on the list rather than on a new page: the window is pre-warmed, so in a build with a
 * `dist` folder beside the exe the page is already navigated and sitting on `SetCharactersContext`
 * before anyone clicks. Either way it is only usable once `.ch-list` is up.
 */
export async function openCharactersPage(tl: Page, ctx: BrowserContext): Promise<Page> {
  await pickFromMore(tl, 'characters')
  const page = await waitForNewPage(ctx, 'characters', 15_000)
  await page.bringToFront()
  await expect(page.locator('.ch-list')).toBeVisible({ timeout: 15_000 })
  return page
}

/** The same for the Relations window — ready when its sidebar has its view buttons. */
export async function openRelationsPage(tl: Page, ctx: BrowserContext): Promise<Page> {
  await pickFromMore(tl, 'relations')
  const page = await waitForNewPage(ctx, 'relations', 15_000)
  await page.bringToFront()
  await expect(page.locator('.rel-modes button').first()).toBeVisible({ timeout: 15_000 })
  return page
}

/** The Map window — ready once its side list has stopped saying Loading. */
export async function openMapPage(tl: Page, ctx: BrowserContext): Promise<Page> {
  await pickFromMore(tl, 'map')
  const page = await waitForNewPage(ctx, 'map', 15_000)
  await page.bringToFront()
  await expect(page.locator('.places-block .side-head')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.places-block .side-note', { hasText: 'Loading' })).toHaveCount(0, { timeout: 15_000 })
  return page
}

/** The Archive window — ready once the items tab has stopped saying Loading. */
export async function openArchivePage(tl: Page, ctx: BrowserContext): Promise<Page> {
  await pickFromMore(tl, 'archive')
  const page = await waitForNewPage(ctx, 'archive', 15_000)
  await page.bringToFront()
  await expect(page.locator('.ar-tabs')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.ar-empty', { hasText: 'Loading' })).toHaveCount(0, { timeout: 15_000 })
  return page
}

/**
 * Open the item editor from the timeline window — a new item of `typeId`, or `itemId` reopened.
 *
 * The host keeps one editor window and hides it rather than destroying it, so the page is often
 * already there from an earlier test. Waiting on the title field is what proves *this* open landed:
 * a new item comes up blank, a reopened one comes up with its own title.
 */
export async function openEditItemPage(
  tl: Page,
  ctx: BrowserContext,
  opts: { typeId?: number; itemId?: string | null; expectTitle?: string } = {},
  pageErrors?: string[],
): Promise<Page> {
  const { typeId = 1, itemId = null, expectTitle = '' } = opts
  await tl.evaluate(({ typeId, itemId }) => {
    type Root = { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, { currentProject: { Id: number } }> } } } } }
    const store = (document.getElementById('app') as unknown as Root).__vue_app__.config.globalProperties.$pinia._s.get('timeline')!
    window.chrome!.webview!.postMessage({
      action: 'OpenAddEditItemWindow',
      payload: { timelineId: store.currentProject.Id, typeId, itemId },
    })
  }, { typeId, itemId })

  const page = await waitForNewPage(ctx, 'editItem', 10_000, pageErrors)
  await page.bringToFront()
  await expect(page.locator('.edit-item-root')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('input[placeholder="Item title"]')).toHaveValue(expectTitle, { timeout: 10_000 })
  return page
}

/** The id of a loaded item, by the title the store knows it under — null if it is not there. */
export async function itemIdByTitle(tl: Page, title: string): Promise<string | null> {
  return tl.evaluate((wanted) => {
    type Root = { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, { items: { Id: string; Title: string }[] }> } } } } }
    const store = (document.getElementById('app') as unknown as Root).__vue_app__.config.globalProperties.$pinia._s.get('timeline')!
    return store.items.find(i => i.Title === wanted)?.Id ?? null
  }, title)
}

/**
 * Make one character through the Characters window and leave them open in the form.
 * Returns their name, which is what the list and every relation label them by.
 */
export async function createCharacter(
  ch: Page,
  first: string,
  last: string,
  birthYear?: number,
): Promise<string> {
  await ch.locator('.ch-list-head .ch-btn--primary').click()
  const grid = ch.locator('.ch-grid')
  await expect(grid).toBeVisible({ timeout: 5000 })
  await grid.locator('input').nth(0).fill(first)
  await grid.locator('input').nth(1).fill(last)

  if (birthYear !== undefined) {
    const birth = ch.locator('.ch-date-block').first()
    await birth.locator('input[type="checkbox"]').check()
    await birth.locator('.lod-date-input input').first().fill(String(birthYear))
    await birth.locator('.lod-date-input input').first().blur()
  }

  await ch.locator('.ch-bar .ch-btn--primary').click()
  const name = `${first} ${last}`.trim()
  await expect(ch.locator('.ch-row', { hasText: name })).toBeVisible({ timeout: 8000 })
  return name
}

/** Remove a character through the list + the app's own confirm dialog. */
export async function deleteCharacter(ch: Page, name: string): Promise<void> {
  const row = ch.locator('.ch-row', { hasText: name })
  if (!(await row.count())) return
  await row.first().click()
  await ch.locator('.ch-bar .ch-btn--danger').click()
  await ch.locator('[data-primary]').click()
  await expect(ch.locator('.ch-row', { hasText: name })).toHaveCount(0, { timeout: 8000 })
}

/**
 * Delete a timeline from the landing page through the row menu + confirm modal.
 * Tests that create timelines must call this, otherwise the leftover row sorts
 * ahead of the seed timeline and every later spec opens an empty timeline.
 */
/**
 * Delete a timeline the test has just made. A new timeline opens as soon as it is made, so its
 * window is waited for and closed first: deleting under a window still loading left it asking
 * for a timeline that was gone ("Sequence contains no elements" in the log). A duplicate opens no
 * window: pass no `ctx` for one.
 */
export async function deleteTimelineRow(mainPage: Page, title: string, ctx?: BrowserContext): Promise<void> {
  if (ctx) {
    // Another test's timeline window may still be up: the one to close is the one showing this title.
    let opened: Page | undefined
    await expect.poll(async () => {
      for (const p of ctx.pages().filter(p => matchesRole(p, 'timeline'))) {
        if ((await p.locator('#timeline-header h1').textContent().catch(() => null))?.trim() === title) opened = p
      }
      return !!opened
    }, { message: `the new timeline "${title}" did not open`, timeout: 15_000 }).toBe(true)
    await closeWindow(opened!)
    await mainPage.bringToFront()
  }
  await closeModals(mainPage)
  const row = mainPage.locator('.project-timeline-row-container', { hasText: title })
  await expect(row).toBeVisible({ timeout: 8000 })
  await row.locator('.ellipsis-button').click()
  await row.locator('.row-action-button[data-tip="Delete"]').click()
  const modal = mainPage.locator('.bm-panel')
  await expect(modal).toBeVisible({ timeout: 3000 })
  await modal.locator('[data-primary]').click()
  await expect(row).not.toBeVisible({ timeout: 8000 })
}

/**
 * Drag the horizontal splitter down until the notes panel is in its tall layout
 * (textarea + "Add Note" button). Pane sizes are not persisted, so call this after
 * every openTimelinePage(). Below ~260px the panel switches to short/tiny modes
 * that hide the button or move the editor into a modal.
 */
export async function ensureNotesTall(tl: Page): Promise<void> {
  const notesTab = tl.locator('#timeline-data-notes .notes-tab')
  if (await notesTab.evaluate(el => el.classList.contains('mode-tall')).catch(() => false)) return
  const splitter = tl.locator('.timeline-splitpanes-wrapper > .splitpanes__splitter').first()
  const box = await splitter.boundingBox()
  if (!box) throw new Error('horizontal splitter not found')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await tl.mouse.move(x, y)
  await tl.mouse.down()
  await tl.mouse.move(x, y + 300, { steps: 10 })
  await tl.mouse.up()
  await expect(notesTab).toHaveClass(/mode-tall/, { timeout: 3000 })
}

/** A picture a window handed over: where it went, under what name, and its first bytes. */
export interface CaughtPicture { to: 'clipboard' | 'file'; name: string; type: string; head: number[] }

/**
 * Keep the pictures a page copies or saves instead of letting them go: a test run must not overwrite
 * the writer's clipboard or fill their Downloads folder. Everything up to the hand-over is the page's
 * own — the stage, the backdrop, the PNG encoding — so the bytes are the real picture.
 */
export async function catchPictures(page: Page): Promise<() => Promise<CaughtPicture[]>> {
  await page.evaluate(() => {
    const w = window as unknown as { __pictures: Promise<unknown>[] }
    w.__pictures = []
    const head = async (b: Blob) => [...new Uint8Array(await b.slice(0, 8).arrayBuffer())]
    const blobs = new Map<string, Blob>()
    const make = URL.createObjectURL.bind(URL)
    URL.createObjectURL = (b: Blob | MediaSource) => {
      const url = make(b)
      if (b instanceof Blob) blobs.set(url, b)
      return url
    }
    HTMLAnchorElement.prototype.click = function () {
      const b = blobs.get(this.href)
      if (b) w.__pictures.push(head(b).then(h => ({ to: 'file', name: this.download, type: b.type, head: h })))
    }
    Clipboard.prototype.write = async function (items: ClipboardItem[]) {
      for (const item of items) {
        for (const type of item.types) {
          w.__pictures.push(item.getType(type).then(async b => ({ to: 'clipboard', name: '', type, head: await head(b) })))
        }
      }
    }
  })
  return () => page.evaluate(() => Promise.all((window as unknown as { __pictures: Promise<unknown>[] }).__pictures)) as Promise<CaughtPicture[]>
}

/** The eight bytes every PNG starts with. */
export const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
