import type { ChromeTheme } from '@/types/models'
import { contrast } from '@/utils/colorTheme'

/**
 * Rule 8's floor over every text/surface pair a theme can put on screen: the failing pairs, each
 * with its ratio, so the assertion is `toEqual([])` and the message names the colours.
 */
export function wcagFailures(t: ChromeTheme, min = 4.5): string[] {
  const pairs: [string, string][] = []
  for (const text of [t.appText, t.appTextMuted, t.appTextDim])
    for (const surface of [t.appBg, t.appSurface, t.appSurfaceRaised, t.appSurfaceHigh]) pairs.push([text, surface])
  for (const text of [t.tbText, t.tbSub, t.tbBtnColor])
    for (const surface of [t.tbBgFrom, t.tbBgTo]) pairs.push([text, surface])
  if (t.filterChipColor && t.filterPanelBg) pairs.push([t.filterChipColor, t.filterPanelBg])
  if (t.appToolActiveColor) pairs.push([t.appToolActiveColor, t.appSurfaceHigh])
  return pairs
    .filter(([fg, bg]) => contrast(fg, bg, t.appBg) < min)
    .map(([fg, bg]) => `${fg} on ${bg} = ${contrast(fg, bg, t.appBg).toFixed(2)}`)
}
