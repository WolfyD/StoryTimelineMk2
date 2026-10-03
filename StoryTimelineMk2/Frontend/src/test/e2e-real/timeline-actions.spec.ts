import { test, expect, findPageByRole, openTimelinePage } from './fixtures'
import type { Page } from '@playwright/test'

/** Pick a row from the toolbar's ⋯ menu. The three under test each open a dialog of their own. */
async function fromMoreMenu(tl: Page, cmd: string) {
  await tl.locator('.tb-more').click()
  await expect(tl.locator('.tb-menu')).toBeVisible({ timeout: 3000 })
  await tl.locator(`.tb-menu [data-cmd="${cmd}"]`).click()
  await expect(tl.locator('.tb-menu')).toHaveCount(0)
  await expect(tl.locator('.bm-panel')).toBeVisible({ timeout: 3000 })
}

/** Show every hidden stretch again, from an open Hide years dialog. */
async function clearAllRanges(tl: Page) {
  const del = tl.locator('.bm-panel .range-row button')
  while (await del.count() > 0) {
    await del.first().click()
    await tl.waitForTimeout(500)
  }
}

test.describe('Timeline ⋯ menu — real backend', () => {
  test.beforeEach(async ({ mainPage, appContext, pageErrors }) => {
    await openTimelinePage(mainPage, appContext, pageErrors)
  })

  // ── The menu ───────────────────────────────────────────────────────────────

  test('⋯ on the toolbar opens a menu with every timeline-wide command', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await tl.locator('.tb-more').click()
    const menu = tl.locator('.tb-menu')
    await expect(menu).toBeVisible({ timeout: 3000 })
    for (const cmd of ['tags', 'massAdd', 'yearCalendar', 'reference', 'export', 'miniMode', 'hideYears', 'shiftItems', 'itemVisibility'])
      await expect(menu.locator(`[data-cmd="${cmd}"]`)).toBeVisible()
  })

  test('Escape closes the menu', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await tl.locator('.tb-more').click()
    await expect(tl.locator('.tb-menu')).toBeVisible({ timeout: 3000 })
    await tl.keyboard.press('Escape')
    await expect(tl.locator('.tb-menu')).toHaveCount(0)
  })

  test('clicking outside the menu closes it', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await tl.locator('.tb-more').click()
    await expect(tl.locator('.tb-menu')).toBeVisible({ timeout: 3000 })
    await tl.locator('#timeline-header h1').click()
    await expect(tl.locator('.tb-menu')).toHaveCount(0)
  })

  // ── Hide years ─────────────────────────────────────────────────────────────

  test('Hide years… opens its dialog with start, end and label fields', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await fromMoreMenu(tl, 'hideYears')
    const panel = tl.locator('.bm-panel')
    await expect(panel.locator('.bm-title')).toHaveText('Hide years')
    const form = panel.locator('form.add')
    await expect(form.locator('input[type="number"]')).toHaveCount(2)
    await expect(form.locator('input[type="text"]')).toHaveCount(1)
    await expect(form.locator('.range-add')).toBeVisible()
  })

  test('Hide with no years says both are needed', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await fromMoreMenu(tl, 'hideYears')
    await tl.locator('.bm-panel .range-add').click()
    await expect(tl.locator('.bm-panel [role="alert"]')).toContainText('Enter both years')
  })

  test('an end year before the start is refused', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await fromMoreMenu(tl, 'hideYears')
    const years = tl.locator('.bm-panel form.add input[type="number"]')
    await years.first().fill('500')
    await years.last().fill('400')
    await tl.locator('.bm-panel .range-add').click()
    await expect(tl.locator('.bm-panel [role="alert"]')).toContainText('greater')
  })

  test('the error goes once a range is added', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await fromMoreMenu(tl, 'hideYears')
    const years = tl.locator('.bm-panel form.add input[type="number"]')
    const alert = tl.locator('.bm-panel [role="alert"]')
    await years.first().fill('500')
    await years.last().fill('300')
    await tl.locator('.bm-panel .range-add').click()
    await expect(alert).toBeVisible({ timeout: 2000 })
    await years.last().fill('600')
    await tl.locator('.bm-panel .range-add').click()
    await expect(alert).toHaveCount(0, { timeout: 3000 })
    await clearAllRanges(tl)
  })

  test('a hidden range is listed with its years and label, and the bin shows them again', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await fromMoreMenu(tl, 'hideYears')
    const form = tl.locator('.bm-panel form.add')
    const years = form.locator('input[type="number"]')
    await years.first().fill('100')
    await years.last().fill('200')
    await form.locator('input[type="text"]').fill('Test Gap')
    await form.locator('.range-add').click()

    const row = tl.locator('.bm-panel .range-row', { hasText: 'Test Gap' })
    await expect(row).toBeVisible({ timeout: 4000 })
    await expect(row).toContainText('100')
    await expect(row).toContainText('200')
    await row.locator('button').click()
    await expect(row).toHaveCount(0, { timeout: 3000 })
  })

  test('Enter in a field adds the range', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await fromMoreMenu(tl, 'hideYears')
    const form = tl.locator('.bm-panel form.add')
    const years = form.locator('input[type="number"]')
    await years.first().fill('700')
    await years.last().fill('800')
    await years.last().press('Enter')
    await expect(tl.locator('.bm-panel .range-row', { hasText: '700' })).toBeVisible({ timeout: 4000 })
    await clearAllRanges(tl)
  })

  test('with nothing hidden the dialog says so', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await fromMoreMenu(tl, 'hideYears')
    await clearAllRanges(tl)
    await expect(tl.locator('.bm-panel .empty')).toBeVisible({ timeout: 2000 })
  })

  // ── Shift all items ────────────────────────────────────────────────────────

  test('Shift stays disabled until there is a number', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await fromMoreMenu(tl, 'shiftItems')
    const apply = tl.locator('.bm-panel .shift-apply')
    await expect(apply).toBeDisabled()
    await tl.locator('.bm-panel input[type="number"]').fill('50')
    await expect(apply).toBeEnabled()
    // Cancel, not Esc: the field has focus, and the first Esc only leaves it.
    await tl.locator('.bm-panel [data-cancel]').click()
    await expect(tl.locator('.bm-panel')).toHaveCount(0)
  })

  test('shifting reports how many items moved, and shifting back undoes it', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    const toast = tl.locator('.toast', { hasText: 'Shifted' })

    await fromMoreMenu(tl, 'shiftItems')
    await tl.locator('.bm-panel input[type="number"]').fill('2')
    await tl.locator('.bm-panel .shift-apply').click()
    await expect(tl.locator('.bm-panel')).toHaveCount(0, { timeout: 6000 })
    await expect(toast).toContainText(/Shifted \d+ items? by \+2 years/)

    await fromMoreMenu(tl, 'shiftItems')
    await tl.locator('.bm-panel input[type="number"]').fill('-2')
    await tl.locator('.bm-panel .shift-apply').click()
    await expect(tl.locator('.bm-panel')).toHaveCount(0, { timeout: 6000 })
    await expect(toast).toContainText('by -2 years')
  })

  // ── Visibility of all items ────────────────────────────────────────────────

  test('Visibility of all items… applies to every item and says how many', async ({ appContext }) => {
    const tl = findPageByRole(appContext, 'timeline')!
    await fromMoreMenu(tl, 'itemVisibility')
    const panel = tl.locator('.bm-panel')
    await expect(panel.locator('.lod-row')).not.toHaveCount(0)
    await expect(panel.locator('.lod-apply')).toHaveText(/Apply to \d+ items?/)

    // Cancel changes nothing
    await panel.locator('[data-cancel]').click()
    await expect(panel).toHaveCount(0, { timeout: 2000 })

    // Apply (all levels ticked = the seed items' own default) writes and reports the count
    await fromMoreMenu(tl, 'itemVisibility')
    await panel.locator('.lod-apply').click()
    await expect(panel).toHaveCount(0, { timeout: 6000 })
    await expect(tl.locator('.toast', { hasText: 'Updated' })).toContainText(/Updated \d+ items?/)
  })
})
