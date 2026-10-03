import { describe, it, expect } from 'vitest'
import {
  toOklch, toHex, contrast, deriveTheme, harmonyKeys, emotionKeys, EMOTIONS, SCHEMES,
} from '@/utils/colorTheme'
import { DARK_PRESET, LIGHT_PRESET } from '@/utils/useAppTheme'
import { wcagFailures } from './wcag'

const hue = (hex: string) => toOklch(hex).h
const hueGap = (a: string, b: string) => Math.abs(((hue(b) - hue(a)) % 360 + 360) % 360)

describe('colorTheme', () => {
  it('hex → OKLCH → hex round-trips', () => {
    for (const hex of ['#000000', '#ffffff', '#6366f1', '#0f172a', '#f0edf9', '#86efac', '#ff0000', '#446b40'])
      expect(toHex(toOklch(hex))).toBe(hex)
  })

  it('a colour outside sRGB loses chroma, not lightness', () => {
    const back = toOklch(toHex({ l: 0.7, c: 0.4, h: 150 }))
    expect(back.l).toBeCloseTo(0.7, 1)
    expect(back.c).toBeLessThan(0.4)
  })

  it('contrast is WCAG 2, with rgba composited over the page', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 1)
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2)
    expect(contrast('#ffffff', 'rgba(0, 0, 0, 0.5)', '#000000')).toBeCloseTo(contrast('#ffffff', '#000000'), 1)
    expect(contrast('#ffffff', 'rgba(0, 0, 0, 0.5)', '#ffffff')).toBeCloseTo(contrast('#ffffff', '#808080'), 1)
  })

  it("Dark's and Light's own five keys derive a theme that holds the floor and keeps the keys", () => {
    for (const p of [DARK_PRESET, LIGHT_PRESET]) {
      const t = deriveTheme({ bg: p.appBg, text: p.appText, accent: p.appAccent, accent2: p.appSaveAccent, highlight: p.appToolActiveColor! })
      expect(wcagFailures(t)).toEqual([])
      expect([t.appBg, t.appAccent, t.appSaveAccent]).toEqual([p.appBg, p.appAccent, p.appSaveAccent])
      expect(t.layoutPresetId, 'the canvas follows the side, as approved').toBeUndefined()
    }
  })

  it('harmony partners sit where the scheme says, on the side asked for', () => {
    const dark = harmonyKeys('#6366f1', 'complementary', 'dark')
    expect(hueGap(dark.accent, dark.accent2)).toBeCloseTo(180, 0)
    expect(toOklch(dark.bg).l).toBeLessThan(0.3)
    expect(toOklch(dark.text).l).toBeGreaterThan(0.8)

    const light = harmonyKeys('#6366f1', 'triadic', 'light')
    expect(hueGap(light.accent, light.accent2)).toBeCloseTo(120, 0)
    expect(hueGap(light.accent, light.highlight)).toBeCloseTo(240, 0)
    expect(toOklch(light.bg).l).toBeGreaterThan(0.9)
    expect(toOklch(light.text).l).toBeLessThan(0.3)
  })

  it('every scheme and every feeling derive a readable theme on both sides', () => {
    let seed = 7
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    const failing: string[] = []
    for (const side of ['dark', 'light'] as const) {
      for (const s of SCHEMES)
        failing.push(...wcagFailures(deriveTheme(harmonyKeys('#c2410c', s, side))).map(f => `${s}/${side}: ${f}`))
      for (const e of EMOTIONS)
        for (let i = 0; i < 5; i++)
          failing.push(...wcagFailures(deriveTheme(emotionKeys(e, side, rand))).map(f => `${e.word}/${side}: ${f}`))
    }
    expect(failing).toEqual([])
  })

  it('a feeling rolls inside its ranges and stays on the side you are on', () => {
    const calm = EMOTIONS.find(e => e.word === 'Calm')!
    for (let i = 0; i < 20; i++) {
      const k = emotionKeys(calm, 'light')
      expect(toOklch(k.bg).l, 'light stays light').toBeGreaterThan(0.9)
      const h = hue(k.accent)
      expect(h).toBeGreaterThanOrEqual(calm.hue[0] - 2)
      expect(h).toBeLessThanOrEqual(calm.hue[1] + 2)
    }
  })

  it('refuses a half-typed colour instead of deriving from NaN', () => {
    const k = { bg: '#ff', text: '#000000', accent: '#000000', accent2: '#000000', highlight: '#000000' }
    expect(() => deriveTheme(k)).toThrow(/Not a colour: #ff/)
  })
})
