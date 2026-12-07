import { test, expect, openTimelinePage, openArchivePage, closeWindow, pickFromMore } from './fixtures'
import type { Page } from '@playwright/test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The Archive against the real backend. Nothing here deletes anything: the trash lives in the
 * window until it closes through its own title bar, and these tests restore what they trash and
 * close over the bridge.
 */

/** The items tab is the only one drawn with v-if; the rest stay in the page, hidden, with their own search boxes. */
const TABS = ['Stories', 'Characters', 'Places', 'Media', 'Tags', 'Notes', 'Misc']

test.describe('Archive window — real backend', () => {
  let tl: Page
  let ar: Page

  test.beforeEach(async ({ mainPage, appContext, pageErrors }) => {
    tl = await openTimelinePage(mainPage, appContext, pageErrors)
    ar = await openArchivePage(tl, appContext)
  })

  test.afterEach(async () => {
    await closeWindow(ar)
  })

  test('lists every item of the timeline, and the All chip counts them', async ({ pageErrors }) => {
    const rows = ar.locator('.ai-root > .ar-rows > .ar-row')
    await expect(rows.first()).toBeVisible({ timeout: 8000 })
    const all = Number(await ar.locator('.ai-root > .ar-tools .ar-chip', { hasText: 'All' }).locator('.ar-chip-count').innerText())
    await expect(rows).toHaveCount(all)
    // As many as the timeline window has loaded, less its two boundary markers, which are not items.
    const loaded = await tl.evaluate(() => {
      type Root = { __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<string, { items: { TypeId: number }[] }> } } } } }
      return (document.getElementById('app') as unknown as Root).__vue_app__.config.globalProperties.$pinia._s.get('timeline')!.items.length
    })
    expect(all).toBeGreaterThan(0)
    expect(all).toBeLessThanOrEqual(loaded)
    await expect(ar.locator('.ar-error')).toHaveCount(0)
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })

  test('opens centred on the timeline, and the app’s pictures are served to it', async ({ pageErrors }) => {
    const box = (p: Page) => p.evaluate(() => ({ x: window.screenX + window.outerWidth / 2, y: window.screenY + window.outerHeight / 2 }))
    const [a, t] = [await box(ar), await box(tl)]
    expect(Math.abs(a.x - t.x)).toBeLessThan(12)
    expect(Math.abs(a.y - t.y)).toBeLessThan(12)
    // A file put in the run's media folder (Start-E2EApp's data root) reaches the page; an unmapped
    // host, or a missing file, does not answer at all. no-cors: the page is another origin.
    const media = join(process.env.TEMP!, 'StoryTimelineE2E', 'Media')
    mkdirSync(media, { recursive: true })
    writeFileSync(join(media, 'e2e-probe.txt'), 'probe')
    try {
      const answered = await ar.evaluate(() => fetch('https://media.app/e2e-probe.txt', { mode: 'no-cors' }).then(() => true, () => false))
      expect(answered).toBe(true)
    } finally {
      rmSync(join(media, 'e2e-probe.txt'), { force: true })
    }
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })

  test('every tab opens without an error', async ({ pageErrors }) => {
    for (const name of TABS) {
      const tab = ar.locator('.ar-tab', { hasText: name })
      await tab.click()
      await expect(tab).toHaveClass(/ar-tab--active/)
      await expect(ar.locator('.ar-error')).toHaveCount(0)
    }
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })

  test('the search narrows the list to a title, and says when nothing matches', async ({ pageErrors }) => {
    const first = (await ar.locator('.ai-root > .ar-rows > .ar-row .ar-row-title').first().innerText()).trim()
    const search = ar.locator('.ai-root > .ar-tools .ar-search input')
    await search.fill(first)
    await expect(ar.locator('.ai-root > .ar-rows > .ar-row .ar-row-title', { hasText: first }).first()).toBeVisible()
    await search.fill('zzz nothing is called this')
    await expect(ar.locator('.ai-root > .ar-empty')).toContainText('Nothing matches')
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })

  test('trashing an item takes it off the list, asks before closing, and restoring brings it back', async ({ pageErrors }) => {
    const rows = ar.locator('.ai-root > .ar-rows > .ar-row')
    const before = await rows.count()
    const title = (await rows.first().locator('.ar-row-title').innerText()).trim()
    await rows.first().locator('[aria-label="Move to the trash"]').click()
    await expect(rows).toHaveCount(before - 1)
    const trashTab = ar.locator('.ar-tab', { hasText: 'Trash' })
    await expect(trashTab).toContainText('1')

    // The title bar's close asks, naming what would go; keeping it open loses nothing.
    await ar.locator('.tb-btn--close').click()
    const ask = ar.locator('.bm-panel', { hasText: 'Delete 1 item?' })
    await expect(ask).toBeVisible()
    await expect(ask).toContainText(title)
    await ask.locator('[data-cancel]').click()
    await expect(ask).toHaveCount(0)

    // The timeline's own entry for it closes it from the host's side (f_Archive.OnFormClosing),
    // which must hold the close and ask the page the same question.
    await tl.bringToFront()
    await pickFromMore(tl, 'archive')
    await expect(ask).toBeVisible({ timeout: 8000 })
    await ask.locator('[data-cancel]').click()
    await expect(ask).toHaveCount(0)
    expect(ar.isClosed()).toBe(false)

    await trashTab.click()
    await ar.locator('.ar-row', { hasText: title }).getByRole('button', { name: 'Restore' }).click()
    // The last one out of the trash takes the tab with it, back to the items.
    await expect(trashTab).toHaveCount(0)
    await expect(ar.locator('.ai-root > .ar-rows > .ar-row')).toHaveCount(before)
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })

  test('ticking rows brings up the bulk bar; clearing the ticks puts it away', async ({ pageErrors }) => {
    await ar.locator('.ai-root > .ar-tools input[role="switch"]').check()
    const picks = ar.locator('.ai-root > .ar-rows input.ar-pick')
    if ((await picks.count()) < 2) test.skip(true, 'fewer than two items that can be ticked')
    await picks.nth(0).click()
    await picks.nth(1).click()
    const bar = ar.locator('.ab-bar')
    await expect(bar.locator('.ab-count')).toHaveText('2 selected')
    await bar.locator('[aria-label="Clear the selection"]').click()
    await expect(bar).toHaveCount(0)
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })
})
