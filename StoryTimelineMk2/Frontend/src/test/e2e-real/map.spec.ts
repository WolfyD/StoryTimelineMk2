import { test, expect, openTimelinePage, openMapPage, waitForNewPage, closeWindow, catchPictures, PNG_HEAD } from './fixtures'
import type { Page } from '@playwright/test'
import path from 'node:path'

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

/**
 * One bridge call from inside a page, answered the way the page's own calls are: for setting up what
 * the UI cannot make without a picture, such as a place that opens into another map.
 */
async function call<T>(page: Page, action: string, payload: unknown): Promise<T> {
  return page.evaluate(({ action, payload }) => new Promise<T>((resolve, reject) => {
    const id = 990100 + Math.floor(Math.random() * 9000)
    const wv = window.chrome!.webview!
    const on = (e: MessageEvent) => {
      const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data
      if (d?.messageId !== id) return
      wv.removeEventListener('message', on as never)
      if (d.payload?.status === 'error') reject(new Error(d.payload.message))
      else resolve(d.payload)
    }
    wv.addEventListener('message', on as never)
    wv.postMessage({ action, payload, messageId: id })
  }), { action, payload })
}

const crumbs = (map: Page) => map.locator('.crumbs .crumb')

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

  test('the right-click menu copies the view and saves it under the map\'s name', async ({ appContext, pageErrors }) => {
    const timelineId = Number(new URL(map.url()).searchParams.get('timelineId'))
    // A name the file system would choke on: what cannot be in a file name comes out.
    const made = (await call<{ map: { Id: string } }>(map, 'SaveMap', { TimelineId: timelineId, Name: `${NAME}: v2?` })).map
    try {
      // A map with no picture draws no stage, so it gets one: the picture dialog's own import, minus the dialog.
      await call(map, 'SetMapPictureFromPath', { mapId: made.Id, path: path.resolve('../Resources/title.png') })
      await closeWindow(map)
      await call(tl, 'OpenMapWindow', { timelineId, mapId: made.Id })
      map = await waitForNewPage(appContext, 'map', 15_000, pageErrors)
      const stage = map.locator('.map-stage canvas').first()
      await expect(stage).toBeVisible({ timeout: 15_000 })
      const caught = await catchPictures(map)

      await stage.click({ button: 'right' })
      await map.locator('.map-menu button', { hasText: 'Copy the picture' }).click()
      await expect(map.locator('.map-flash')).toHaveText('Picture copied.')
      await stage.click({ button: 'right' })
      await map.locator('.map-menu button', { hasText: 'Save the picture' }).click()
      await expect(map.locator('.map-flash')).toHaveText('Picture saved.')

      const got = await caught()
      expect(got.map(p => [p.to, p.type, p.name])).toEqual([
        ['clipboard', 'image/png', ''],
        ['file', 'image/png', `${NAME} v2.png`],
      ])
      for (const p of got) expect(p.head).toEqual(PNG_HEAD)
    } finally {
      await call(map, 'DeleteMap', { mapId: made.Id }).catch(() => {})
    }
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

  test('sent to a map inside another, the trail runs from the top and a delete goes back up one', async ({ appContext, pageErrors }) => {
    const timelineId = Number(new URL(map.url()).searchParams.get('timelineId'))
    const outer = (await call<{ map: { Id: string } }>(map, 'SaveMap', { TimelineId: timelineId, Name: 'E2E Outer' })).map
    const inner = (await call<{ map: { Id: string } }>(map, 'SaveMap', { TimelineId: timelineId, Name: 'E2E Inner' })).map
    try {
      await call(map, 'SaveLocation', { MapId: outer.Id, Name: 'E2E Gate', X: 0.5, Y: 0.5, ChildMapId: inner.Id })

      // Opened straight onto the inner map, the way Show on map opens it.
      await closeWindow(map)
      await call(tl, 'OpenMapWindow', { timelineId, mapId: inner.Id })
      map = await waitForNewPage(appContext, 'map', 15_000, pageErrors)
      await expect(crumbs(map)).toHaveText(['E2E Outer', 'E2E Inner'], { timeout: 15_000 })
      await expect(map.locator('.exit-up')).toContainText('E2E Outer')

      // Out by the way up, then pointed back in while the window is open.
      await map.locator('.exit-up').click()
      await expect(crumbs(map)).toHaveText(['E2E Outer'])
      await call(tl, 'OpenMapWindow', { timelineId, mapId: inner.Id })
      await expect(crumbs(map)).toHaveText(['E2E Outer', 'E2E Inner'])

      // Deleting the inner map lands on the one it was in.
      await map.locator('.edit-btn', { hasText: 'Edit map' }).click()
      await map.locator('.bm-panel .act.danger').click()
      await map.locator('.bm-panel', { hasText: 'Delete this map?' }).locator('[data-primary]').click()
      await expect(crumbs(map)).toHaveText(['E2E Outer'], { timeout: 8000 })
    } finally {
      for (const id of [inner.Id, outer.Id]) await call(map, 'DeleteMap', { mapId: id }).catch(() => {})
    }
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
