import { test, expect, openTimelinePage, openMapPage, waitForNewPage, closeWindow } from './fixtures'
import type { Page } from '@playwright/test'

/**
 * The Map window against the real backend: making, renaming and deleting a map goes through
 * `MapViews` and the map tables, and each step is checked again after the window is reopened —
 * what is on screen straight after a save is the page's own copy, not proof it was written.
 */

const NAME = 'E2E Atlas'
// Not a longer form of NAME: the rows are found by the text in them.
const RENAMED = 'E2E Globe'

const row = (map: Page, name: string) => map.locator('.tree-row', { has: map.locator('.map-link', { hasText: name }) })

/** Rename a map through its pencil and the editor's Save. */
async function rename(map: Page, from: string, to: string): Promise<void> {
  await row(map, from).first().locator('[aria-label="Edit this map"]').click()
  const modal = map.locator('.bm-panel', { hasText: 'Edit map' })
  await expect(modal).toBeVisible({ timeout: 5000 })
  await modal.locator('input.s-input[type="text"]').first().fill(to)
  await modal.locator('[data-primary]').click()
  await expect(modal).toHaveCount(0)
}

/** Delete a map through its editor and the confirm dialog. Nothing if there is no such map. */
async function deleteMap(map: Page, name: string): Promise<void> {
  if (!(await row(map, name).count())) return
  await row(map, name).first().locator('[aria-label="Edit this map"]').click()
  await map.locator('.bm-panel .act.danger').click()
  await map.locator('.bm-panel', { hasText: 'Delete this map?' }).locator('[data-primary]').click()
  await expect(row(map, name)).toHaveCount(0, { timeout: 8000 })
}

test.describe('Map window — real backend', () => {
  let tl: Page
  let map: Page

  test.beforeEach(async ({ mainPage, appContext, pageErrors }) => {
    tl = await openTimelinePage(mainPage, appContext, pageErrors)
    map = await openMapPage(tl, appContext)
  })

  test.afterEach(async ({ appContext }) => {
    // Whatever a failed test left behind, so the next run starts from the seed's maps.
    if (map.isClosed()) map = await openMapPage(tl, appContext)
    await deleteMap(map, RENAMED)
    await deleteMap(map, NAME)
    await closeWindow(map)
  })

  test('opens without erroring and lists the places, or says there are none', async ({ pageErrors }) => {
    const list = map.locator('.places-block')
    await expect(list.locator('.map-list').or(list.locator('.side-note', { hasText: 'No maps yet' }))).toBeVisible()
    await expect(map.locator('.map-stage')).toBeVisible()
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })

  test('a new map is made, renamed and deleted, and each survives a reopen', async ({ appContext, pageErrors }) => {
    await map.locator('[aria-label="New top-level map"]').click()
    await expect(row(map, 'New map').first()).toBeVisible({ timeout: 8000 })
    // A map with no picture says so, and offers one.
    await expect(map.locator('.stage-note', { hasText: 'has no image yet' })).toBeVisible()

    await rename(map, 'New map', NAME)
    await expect(map.locator('.crumb.here')).toHaveText(NAME)

    await closeWindow(map)
    map = await openMapPage(tl, appContext)
    await expect(row(map, NAME)).toHaveCount(1)

    await rename(map, NAME, RENAMED)
    await closeWindow(map)
    map = await openMapPage(tl, appContext)
    await expect(row(map, RENAMED)).toHaveCount(1)
    await expect(row(map, NAME)).toHaveCount(0)

    await deleteMap(map, RENAMED)
    await closeWindow(map)
    map = await openMapPage(tl, appContext)
    await expect(row(map, RENAMED)).toHaveCount(0)
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })

  test('the search box looks for places, says when nothing matches, and clears', async ({ pageErrors }) => {
    await map.locator('[aria-label="New top-level map"]').click()
    await expect(row(map, 'New map').first()).toBeVisible({ timeout: 8000 })
    await rename(map, 'New map', NAME)

    const search = map.locator('.search-row input')
    // It finds what is pinned, not the maps themselves: a map with no places is not a hit.
    await search.fill('atlas')
    await expect(row(map, NAME)).toHaveCount(0)
    await search.fill('zzz no such place')
    await expect(map.locator('.map-list .side-note', { hasText: 'No place by that name' })).toBeVisible()
    await map.locator('.search-row [aria-label="Clear"]').click()
    await expect(search).toHaveValue('')
    await expect(row(map, NAME)).toHaveCount(1)
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })

  test('the Who is where window opens beside the map and hears its clock is off', async ({ appContext, pageErrors }) => {
    await map.evaluate(() => {
      const id = Number(new URLSearchParams(location.search).get('timelineId'))
      window.chrome!.webview!.postMessage({ action: 'OpenMapCastWindow', payload: { timelineId: id, activate: true }, messageId: 990001 })
    })
    const cast = await waitForNewPage(appContext, 'mapCast', 15_000, pageErrors)
    await expect(cast.locator('.cast-root')).toBeVisible({ timeout: 10_000 })
    // The map answers the cast's hello: "Waiting for the map…" gives way to the clock's state.
    await expect(cast.locator('.side-note', { hasText: "The map's clock is off" })).toBeVisible({ timeout: 10_000 })
    await closeWindow(cast)
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })
})
