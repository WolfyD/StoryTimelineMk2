import { execFileSync } from 'node:child_process'
import { test, expect, openTimelinePage } from './fixtures'
import type { Page } from '@playwright/test'

/**
 * I-5: a file dialog must not stop the rest of the app. A picker used to run its import inside the
 * pump's Invoke (the portrait and map pickers), so every other window's bridge waited until it
 * closed. Others ran their work on the UI thread, beside the pump. These open a real native picker
 * and keep it open while another window goes on asking the backend for things.
 */

/** Finds a top-level native window by its exact title, and closes it (as Cancel) when asked. */
function nativeWindow(title: string, close = false): boolean {
  // [NullString]: PowerShell hands $null to a string parameter as "", and no window has that class.
  const ps = `
$ProgressPreference = 'SilentlyContinue'
Add-Type -Name W -Namespace U -MemberDefinition '
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
$h = [U.W]::FindWindow([NullString]::Value, '${title}')
if ($h -eq [IntPtr]::Zero) { 'none' } else { ${close ? '[void][U.W]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero); ' : ''}'found' }`
  const encoded = Buffer.from(ps, 'utf16le').toString('base64')
  return execFileSync('powershell', ['-NoProfile', '-EncodedCommand', encoded], { encoding: 'utf8' }).trim().endsWith('found')
}

/** The page's own bridge module, as Vite dev serves it: the same instance the app uses. */
const API = '/src/bridge/api.ts'
type Api = { BackendAPI: { request(action: string, payload: unknown): Promise<unknown> } }

/** Starts a request through the page's own BackendAPI and parks its promise on window. */
async function startRequest(page: Page, key: string, action: string, payload: object) {
  await page.evaluate(async ({ api, key, action, payload }) => {
    const { BackendAPI } = (await import(/* @vite-ignore */ api)) as Api
    ;(window as unknown as Record<string, Promise<unknown>>)[key] = BackendAPI.request(action, payload)
  }, { api: API, key, action, payload })
}

/** Ms for a plain data request from this page to come back. */
async function roundTrip(page: Page): Promise<number> {
  return page.evaluate(async (api) => {
    const { BackendAPI } = (await import(/* @vite-ignore */ api)) as Api
    const t = performance.now()
    await BackendAPI.request('GetAllTimelines', { args: [] })
    return performance.now() - t
  }, API)
}

async function holdPickerOpen(owner: Page, other: Page, title: string, action: string, payload: object, holdMs: number) {
  await owner.bringToFront()
  await startRequest(owner, '__pick', action, payload)
  await expect.poll(() => nativeWindow(title), { timeout: 10_000 }).toBe(true)

  try {
    const until = Date.now() + holdMs
    do {
      expect(await roundTrip(other), 'another window waited on the open picker').toBeLessThan(3000)
      await other.waitForTimeout(2000)
    } while (Date.now() < until)
  } finally {
    nativeWindow(title, true)
  }

  const reply = await owner.evaluate(() => (window as unknown as Record<string, Promise<unknown>>).__pick)
  expect(reply).toEqual({ status: 'cancelled' })
}

test.describe('File dialogs — real backend', () => {
  // A published copy (Start-E2EApp -Built) serves bundles, not /src: there is no API module to import.
  test.beforeEach(({ mainPage }) =>
    test.skip(mainPage.url().startsWith('https://app.local/'), 'needs Vite: it drives the page’s own bridge module'))

  test('a portrait picker held open past 30 s leaves another window working', async ({ mainPage, appContext, pageErrors }) => {
    test.setTimeout(90_000)
    const tl = await openTimelinePage(mainPage, appContext, pageErrors)
    // An id that is no one: cancelling never reaches the import, and the picker opens regardless.
    await holdPickerOpen(mainPage, tl, 'Select Portrait', 'SetCharacterPortrait', { characterId: 'e2e-nobody' }, 31_000)
    expect(pageErrors).toEqual([])
  })

  test('a calendar import picker leaves another window working, and a cancel is answered', async ({ mainPage, appContext, pageErrors }) => {
    const tl = await openTimelinePage(mainPage, appContext, pageErrors)
    await holdPickerOpen(tl, mainPage, 'Import calendar', 'ImportCalendar', {}, 4000)
    expect(pageErrors).toEqual([])
  })
})
