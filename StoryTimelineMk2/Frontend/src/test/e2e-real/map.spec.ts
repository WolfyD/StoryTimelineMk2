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

/** The map clock's controls. The date is the button's first span; the rest are unseen sizers. */
const clockControls = (map: Page) => ({
  date: map.locator('.date-btn > span:first-child'),
  year: map.locator('[aria-label="Year"]'),
  next: map.locator('[aria-label="On to the next thing that happens (→)"]'),
  back: map.locator('[aria-label="Back to the previous thing that happened (←)"]'),
})

/**
 * A picture, an inn and a fort on a map just made, and three events at them: arriving at the inn in
 * 1000, a siege at the fort in 1004, leaving the inn in 1010. Whole years, so the dates read the same
 * whatever calendar the seed's timeline has. `who`, if given, is at all three. Each event's id goes
 * into `items` as it is made, for the test's `finally` to delete.
 */
async function stockClockMap(page: Page, mapId: string, timelineId: number, items: string[], who?: string): Promise<void> {
  await call(page, 'SetMapPictureFromPath', { mapId, path: path.resolve('../Resources/title.png') })
  const pin = async (Name: string, X: number) =>
    (await call<{ location: { Id: string } }>(page, 'SaveLocation', { MapId: mapId, Name, X, Y: 0.5 })).location.Id
  const inn = await pin('E2E Inn', 0.3)
  const fort = await pin('E2E Fort', 0.7)
  for (const [Title, year, LocationId] of [['E2E Arrive', 1000, inn], ['E2E Siege', 1004, fort], ['E2E Leave', 1010, inn]] as const) {
    const Id = crypto.randomUUID()
    items.push(Id)
    await call(page, 'SaveItem', {
      item: {
        Id, Title, TypeId: 1, TimelineId: timelineId, LocationId,
        Year: year, EndYear: year, AbsoluteStart: year, AbsoluteEnd: year,
        Description: '', Content: '', BookTitle: '', Chapter: '', Page: '', Color: '#6366f1', ItemNotes: '',
        CreationGranularity: 3, Importance: 5, MinLodLevel: 3, LodVisibilityMask: 255, ShowTitle: true, ShowInNotes: true,
      },
      tagNames: [],
      characterAppearances: who ? [{ CharacterId: who, Role: null, AutoDetected: false, MentionedOnly: false }] : [],
      storyRefs: [], chapterRefs: [],
    })
  }
}

/** What `GetMaps` sends back, as far as these tests read it. */
type MapRow = {
  Id: string; ScaleFraction: number; ScaleLength: number; ScaleUnit: string; CompassX: number; CompassY: number
  Locations: { Name: string; MarkerStyle: string | null }[]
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

  test('the ruler measures and sets the scale, the compass moves, and a label is designed, all written down', async ({ appContext, pageErrors }) => {
    const timelineId = Number(new URL(map.url()).searchParams.get('timelineId'))
    const made = (await call<{ map: { Id: string } }>(map, 'SaveMap', { TimelineId: timelineId, Name: 'E2E Tools' })).map
    try {
      await call(map, 'SetMapPictureFromPath', { mapId: made.Id, path: path.resolve('../Resources/title.png') })
      await call(map, 'SaveLocation', { MapId: made.Id, Name: 'E2E Inn', X: 0.5, Y: 0.5 })
      await closeWindow(map)
      await call(tl, 'OpenMapWindow', { timelineId, mapId: made.Id })
      map = await waitForNewPage(appContext, 'map', 15_000, pageErrors)
      const stage = map.locator('.map-stage canvas').first()
      await expect(stage).toBeVisible({ timeout: 15_000 })
      const strip = map.locator('.pick-strip')
      // Two spots on the picture — a 480 × 115 strip across the middle — left of the pin in its centre.
      const pickTwo = async () => {
        const box = (await stage.boundingBox())!
        await stage.click({ position: { x: box.width * 0.3, y: box.height * 0.5 } })
        await stage.click({ position: { x: box.width * 0.42, y: box.height * 0.5 } })
      }

      // Measuring: two clicks read a distance out, and Done puts the strip away.
      await map.locator('[aria-label="Measure between two places"]').click()
      await expect(strip).toContainText('Click two places to measure between.')
      await pickTwo()
      await expect(strip.locator('.strip-value')).toContainText('miles')
      await strip.locator('button', { hasText: 'Done' }).click()
      await expect(strip).toHaveCount(0)

      // Setting the scale from the map: the same two clicks, then what they really are apart.
      await map.locator('.edit-btn', { hasText: 'Edit map' }).click()
      await map.locator('.bm-panel button', { hasText: 'Set from map' }).click()
      await expect(strip).toContainText('Click the two places you know the distance between.')
      await pickTwo()
      await strip.locator('.strip-num').fill('50')
      await strip.locator('.strip-unit').fill('leagues')
      await strip.locator('button', { hasText: 'Set scale' }).click()
      await expect(strip).toHaveCount(0)
      await expect(map.locator('.scale-label')).toContainText('leagues')

      // The compass: moved by its grip, then Finish hands the map's editor back, and its Save keeps it.
      await map.locator('.edit-btn', { hasText: 'Edit map' }).click()
      await map.locator('.bm-panel button', { hasText: 'Place the compass' }).click()
      await expect(map.locator('.compass.live')).toBeVisible()
      const grip = (await map.locator('[aria-label="Move the compass"]').boundingBox())!
      const stageBox = (await stage.boundingBox())!
      await map.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
      await map.mouse.down()
      await map.mouse.move(stageBox.x + stageBox.width * 0.2, stageBox.y + stageBox.height * 0.7, { steps: 5 })
      await map.mouse.up()
      await strip.locator('button', { hasText: 'Finish' }).click()
      const editor = map.locator('.bm-panel', { hasText: 'Edit map' })
      await expect(editor).toBeVisible()
      await editor.locator('[data-primary]').click()
      await expect(editor).toHaveCount(0)

      // The label designer: the name typed in the strip, the line Finish stores.
      await row(map, 'E2E Inn').locator('[aria-label="Edit this place"]').click()
      await map.locator('.bm-panel button', { hasText: 'Set label design' }).click()
      const name = map.locator('[aria-label="What the label says"]')
      await expect(name).toHaveValue('E2E Inn')
      await name.fill('E2E Tavern')
      await strip.locator('button', { hasText: 'Finish' }).click()
      await expect(map.locator('.bm-panel').first()).toBeVisible()

      const saved = (await call<MapRow[]>(map, 'GetMaps', { timelineId })).find(m => m.Id === made.Id)!
      expect(saved).toMatchObject({ ScaleLength: 50, ScaleUnit: 'leagues' })
      expect(saved.ScaleFraction).toBeGreaterThan(0.002)
      // Dragged towards the bottom left, from the top-right corner it starts in.
      expect(saved.CompassX).toBeLessThan(0.5)
      expect(saved.CompassY).toBeGreaterThan(0.5)
      const inn = saved.Locations[0]!
      expect(inn.Name).toBe('E2E Tavern')
      expect(JSON.parse(inn.MarkerStyle ?? '{}').labelW).toBeGreaterThan(0)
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

  test('the clock steps, plays, takes a typed date and opens a range over what happened where', async ({ appContext, pageErrors }) => {
    const timelineId = Number(new URL(map.url()).searchParams.get('timelineId'))
    const made = (await call<{ map: { Id: string } }>(map, 'SaveMap', { TimelineId: timelineId, Name: 'E2E Clock' })).map
    const items: string[] = []
    try {
      await stockClockMap(map, made.Id, timelineId, items)
      await closeWindow(map)
      await call(tl, 'OpenMapWindow', { timelineId, mapId: made.Id })
      map = await waitForNewPage(appContext, 'map', 15_000, pageErrors)
      await expect(map.locator('.map-stage canvas').first()).toBeVisible({ timeout: 15_000 })

      const count = map.locator('.time-count > span:first-child')
      const { date, year, next, back } = clockControls(map)

      await map.locator('.tool', { hasText: 'Time' }).click()
      await expect(date).toHaveText('1000')
      await expect(count).toHaveText('1 event')
      await expect(back).toBeDisabled()

      // Stepped by the button and by the keys, gliding to each happening in turn.
      await next.click()
      await expect(date).toHaveText('1004')
      await map.keyboard.press('ArrowRight')
      await expect(date).toHaveText('1010')
      await expect(next).toBeDisabled()
      await map.keyboard.press('ArrowLeft')
      await expect(date).toHaveText('1004')

      // A typed date goes there; one outside the story goes as far as it runs and says so.
      await date.click()
      await expect(year).toBeFocused()
      await year.fill('1000')
      await year.press('Enter')
      await expect(date).toHaveText('1000')
      await date.click()
      await year.fill('900')
      await year.press('Enter')
      await expect(map.locator('.map-flash')).toContainText('so that is as far as it goes')
      await expect(date).toHaveText('1000')

      // Play from the start walks to the end and stops there.
      await map.locator('[aria-label^="Play"]').click()
      await expect(map.locator('[aria-label="Pause (Space)"]')).toBeVisible()
      await expect(date).toHaveText('1010', { timeout: 8000 })
      await expect(map.locator('[aria-label^="Play"]')).toBeVisible()

      // A range: the stepper goes, the near end is a date of its own, and the far end can be typed.
      await map.locator('[aria-label^="Open a date range"]').click()
      await expect(next).toHaveCount(0)
      await expect(date).toHaveCount(2)
      await date.last().click()
      await year.fill('1004')
      await year.press('Enter')
      await expect(date.last()).toHaveText('1004')
      await date.first().click()
      await year.fill('1000')
      await year.press('Enter')
      await expect(date.first()).toHaveText('1000')
      await expect(date.last()).toHaveText('1004')
      await map.locator('[aria-label="Back to one date at a time"]').click()
      await expect(date).toHaveCount(1)
      await expect(date).toHaveText('1004')
      await expect(next).toBeEnabled()
    } finally {
      for (const id of items) await call(map, 'DeleteItem', { itemId: id }).catch(() => {})
      await call(map, 'DeleteMap', { mapId: made.Id }).catch(() => {})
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
    // Each run starts from a fresh data root and nothing here moves it, so it is where f_MapCast puts
    // one with no saved place: down the screen's right edge, 20 px in and 40 down. The few px of
    // slack are the borderless frame's resize band around the page.
    const at = await cast.evaluate(() => {
      const s = screen as Screen & { availLeft: number; availTop: number }
      const d = window.devicePixelRatio
      return { right: (window.screenX + window.outerWidth) * d, top: window.screenY * d,
        screenRight: (s.availLeft + s.availWidth) * d, screenTop: s.availTop * d }
    })
    expect(Math.abs(at.right - (at.screenRight - 20))).toBeLessThan(12)
    expect(Math.abs(at.top - (at.screenTop + 40))).toBeLessThan(12)
    await closeWindow(cast)
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })

  test('Who is where lists who walks the clock, picks one out, and says a range in words', async ({ appContext, pageErrors }) => {
    const timelineId = Number(new URL(map.url()).searchParams.get('timelineId'))
    const made = (await call<{ map: { Id: string } }>(map, 'SaveMap', { TimelineId: timelineId, Name: 'E2E Cast' })).map
    const who = crypto.randomUUID()
    const items: string[] = []
    let cast: Page | null = null
    try {
      await call(map, 'SaveCharacter', { Id: who, FirstName: 'E2E', LastName: 'Wanderer', TimelineId: timelineId })
      await stockClockMap(map, made.Id, timelineId, items, who)
      await closeWindow(map)
      await call(tl, 'OpenMapWindow', { timelineId, mapId: made.Id })
      map = await waitForNewPage(appContext, 'map', 15_000, pageErrors)
      await expect(map.locator('.map-stage canvas').first()).toBeVisible({ timeout: 15_000 })
      const { date, year } = clockControls(map)

      // With someone to show, turning Time on opens the window by itself.
      await map.locator('.tool', { hasText: 'Time' }).click()
      await expect(date).toHaveText('1000')
      cast = await waitForNewPage(appContext, 'mapCast', 15_000, pageErrors)
      const name = cast.locator('.cast-row .who', { hasText: 'E2E Wanderer' })
      await expect(name).toBeVisible({ timeout: 10_000 })
      await expect(cast.locator('.cast-clock')).toContainText('1000')

      // Picked out: where they have been, and a stop sets the map's clock there.
      await name.click()
      const card = cast.locator('.who-block')
      await expect(card.locator('.who-name')).toHaveText('E2E Wanderer')
      await expect(card).toContainText('In all: 2 journeys, 2 places')
      const stops = card.locator('.who-stops button')
      await expect(stops).toHaveCount(3)
      await expect(stops.nth(1)).toContainText('E2E Fort')
      await stops.nth(1).click()
      await expect(date).toHaveText('1004')
      await expect(stops.nth(1)).toHaveClass(/\bnow\b/)

      // A range over the whole story, said in words, and the card counts over it.
      await map.locator('[aria-label^="Open a date range"]').click()
      await date.last().click()
      await year.fill('1010')
      await year.press('Enter')
      await date.first().click()
      await year.fill('1000')
      await year.press('Enter')
      await expect(cast.locator('.range-block')).toContainText('1 person travelled, 2 journeys')
      await expect(card).toContainText('In this range:')

      // Put back among everyone: the card goes.
      await card.locator('.who-head button').click()
      await expect(card).toHaveCount(0)
    } finally {
      if (cast) await closeWindow(cast)
      for (const id of items) await call(map, 'DeleteItem', { itemId: id }).catch(() => {})
      await call(map, 'DeleteCharacter', { id: who }).catch(() => {})
      await call(map, 'DeleteMap', { mapId: made.Id }).catch(() => {})
    }
    expect(pageErrors, pageErrors.join('\n')).toHaveLength(0)
  })
})
