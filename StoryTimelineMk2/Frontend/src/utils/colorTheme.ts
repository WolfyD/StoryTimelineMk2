import type { ChromeTheme } from '@/types/models'

// A whole app theme from five colours, or from one colour and a harmony, or from a feeling (D-50).
// The maths is OKLCH, because a hue rotation there keeps the apparent lightness (HSL's yellow and
// blue partners come out one glaring and one murky), and WCAG 2 contrast, which is what rule 8 asks.
// No library: hex ↔ OKLCH is thirty lines (Björn Ottosson's matrices), contrast is ten.

export interface Oklch { l: number; c: number; h: number }
type Rgb = [number, number, number]

export const isHex = (s: string) => /^#[0-9a-f]{6}$/i.test(s.trim())

function hexToRgb(hex: string): Rgb {
    if (!isHex(hex)) throw new Error(`Not a colour: ${hex}`)
    const h = hex.trim()
    return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as Rgb
}
const rgbToHex = (rgb: Rgb) =>
    '#' + rgb.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')

const toLinear = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
const fromLinear = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const rad = Math.PI / 180

export function toOklch(hex: string): Oklch {
    const [r, g, b] = hexToRgb(hex).map(toLinear) as Rgb
    const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    const L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
    const A = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
    const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
    return { l: L, c: Math.hypot(A, B), h: (Math.atan2(B, A) / rad + 360) % 360 }
}

function oklchToLinear({ l, c, h }: Oklch): Rgb {
    const a = c * Math.cos(h * rad), b = c * Math.sin(h * rad)
    const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s_ = (l - 0.0894841775 * a - 1.2914855480 * b) ** 3
    return [
        4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
        -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
        -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_,
    ]
}

/** OKLCH → hex. A colour outside sRGB loses chroma, not lightness, until it fits, so a rotated partner stays as bright as its base. */
export function toHex(col: Oklch): string {
    const l = Math.min(1, Math.max(0, col.l))
    const inGamut = (c: Rgb) => c.every(v => v >= -0.0005 && v <= 1.0005)
    let rgb = oklchToLinear({ ...col, l })
    if (!inGamut(rgb)) {
        let lo = 0, hi = col.c
        for (let i = 0; i < 12; i++) {
            const mid = (lo + hi) / 2
            if (inGamut(oklchToLinear({ l, c: mid, h: col.h }))) lo = mid; else hi = mid
        }
        rgb = oklchToLinear({ l, c: lo, h: col.h })
    }
    return rgbToHex(rgb.map(v => fromLinear(Math.min(1, Math.max(0, v)))) as Rgb)
}

// ── WCAG 2 contrast ─────────────────────────────────────────────────────────

function rgbOf(c: string, over: Rgb): Rgb {
    const m = c.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/)
    if (!m) return hexToRgb(c)
    const a = m[4] === undefined ? 1 : parseFloat(m[4])
    return [m[1], m[2], m[3]].map((v, i) => parseInt(v!) * a + over[i]! * (1 - a)) as Rgb
}
const luminance = ([r, g, b]: Rgb) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)

/** WCAG 2 contrast of `fg` on `bg`. An rgba surface is composited over `page` first, which is what the eye gets at worst. */
export function contrast(fg: string, bg: string, page = '#000000'): number {
    const b = rgbOf(bg, rgbOf(page, [0, 0, 0]))
    const [l1, l2] = [luminance(rgbOf(fg, b)), luminance(b)]
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

// ── Steps and mixes ─────────────────────────────────────────────────────────

export const isDarkHex = (hex: string) => toOklch(hex).l < 0.6

/** `t` of the way from `a` to `b`, in OKLab, so the midpoint looks like the midpoint. */
export function mix(a: string, b: string, t: number): string {
    const A = toOklch(a), B = toOklch(b)
    const x = A.c * Math.cos(A.h * rad) * (1 - t) + B.c * Math.cos(B.h * rad) * t
    const y = A.c * Math.sin(A.h * rad) * (1 - t) + B.c * Math.sin(B.h * rad) * t
    return toHex({ l: A.l + (B.l - A.l) * t, c: Math.hypot(x, y), h: (Math.atan2(y, x) / rad + 360) % 360 })
}

/** Lightness moved by `dl`; hue and chroma kept. */
export const step = (hex: string, dl: number) => { const c = toOklch(hex); return toHex({ ...c, l: c.l + dl }) }

/** `fg` pushed away from the surfaces in `bgs`, 0.02 of lightness at a time, until it reads at `min` on all of them or lightness runs out. */
export function ensureContrast(fg: string, bgs: string[], min = 4.5): string {
    const dir = isDarkHex(bgs[0]!) ? 1 : -1
    let col = toOklch(fg), hex = fg
    while (bgs.some(bg => contrast(hex, bg) < min) && col.l > 0 && col.l < 1) {
        col = { ...col, l: Math.min(1, Math.max(0, col.l + dir * 0.02)) }
        hex = toHex(col)
    }
    return hex
}

// ── Five keys → a theme ─────────────────────────────────────────────────────

export interface ThemeKeys { bg: string; text: string; accent: string; accent2: string; highlight: string }
export const KEY_LABELS: Record<keyof ThemeKeys, string> =
    { bg: 'Background', text: 'Text', accent: 'Accent', accent2: 'Second accent', highlight: 'Highlight' }

const RADII = { appRadius: '8px', appRadiusSm: '4px', appRadiusLg: '12px' }
const rgba = (hex: string, a: number) => `rgba(${hexToRgb(hex).join(', ')}, ${a})`

/**
 * The colour tokens from five keys. Surfaces are steps from the page toward the text, the border a
 * mix of the two, muted and dim text pulled toward the page but held at 4.5 : 1 on every surface,
 * the title bar a notch beyond the page with the accents as its orbs, the filter panel tinted by
 * the second accent (the save-green's job). Side (dark/light) is read from the page colour.
 */
export function deriveTheme(k: ThemeKeys): ChromeTheme {
    const dark = isDarkHex(k.bg)
    const toText = (t: number) => mix(k.bg, k.text, t)
    const surfaces = {
        appBg: k.bg,
        appSurface: step(k.bg, dark ? -0.025 : 0.025),
        appSurfaceRaised: toText(0.04),
        appSurfaceHigh: toText(0.1),
    }
    const all = Object.values(surfaces)
    const tbBgFrom = step(k.bg, dark ? -0.04 : 0.025), tbBgTo = step(tbBgFrom, dark ? 0.02 : -0.015)
    const tb = [tbBgFrom, tbBgTo]
    const tbQuiet = ensureContrast(mix(k.text, k.bg, 0.4), tb)
    const filterPanelBg = mix(k.bg, k.accent2, 0.12)
    const hover = (hex: string) => step(hex, dark ? 0.08 : -0.08)
    return {
        ...surfaces,
        appBorder: toText(0.22),
        appText: ensureContrast(k.text, all),
        appTextMuted: ensureContrast(mix(k.text, k.bg, 0.3), all),
        appTextDim: ensureContrast(mix(k.text, k.bg, 0.45), all),
        appAccent: k.accent,
        appAccentHover: hover(k.accent),
        appSaveAccent: k.accent2,
        appSaveAccentHover: hover(k.accent2),
        appToolActiveColor: ensureContrast(k.highlight, all),
        appToolActiveBorder: step(k.highlight, dark ? -0.1 : 0.1),
        tbBgFrom, tbBgTo,
        tbBorderColor: rgba(k.accent, 0.2),
        tbText: ensureContrast(mix(k.text, k.bg, 0.2), tb),
        tbSub: tbQuiet,
        tbBtnColor: tbQuiet,
        tbBtnHoverColor: ensureContrast(k.text, tb),
        tbBtnHoverBg: rgba(k.text, 0.08),
        tbOrb1: k.accent,
        tbOrb2: k.accent2,
        filterPanelBg,
        filterPanelBorder: mix(k.bg, k.accent2, 0.35),
        filterChipColor: ensureContrast(mix(k.text, k.accent2, 0.4), [filterPanelBg]),
        filterChipBorder: mix(k.bg, k.accent2, 0.5),
        ...RADII,
    }
}

// ── One colour + a harmony → five keys ──────────────────────────────────────

export const SCHEMES = ['complementary', 'analogous', 'triadic', 'split', 'tetradic', 'monochrome'] as const
export type Scheme = typeof SCHEMES[number]
export const SCHEME_LABELS: Record<Scheme, string> = {
    complementary: 'Complementary', analogous: 'Analogous', triadic: 'Triadic',
    split: 'Split-complementary', tetradic: 'Tetradic', monochrome: 'Monochrome',
}
/** Hue offsets of the second accent and the highlight from the accent. Monochrome tells them apart by lightness instead. */
const PARTNERS: Record<Scheme, [number, number]> = {
    complementary: [180, 180], analogous: [30, -30], triadic: [120, 240],
    split: [150, 210], tetradic: [90, 180], monochrome: [0, 0],
}
export type Side = 'dark' | 'light'

/** Five keys from one colour: the accent is yours, the partners come from the scheme, the page and text are a faint tint of your hue on the side asked for. */
export function harmonyKeys(base: string, scheme: Scheme, side: Side, tint = 0.03): ThemeKeys {
    const b = toOklch(base)
    const dark = side === 'dark'
    const [p1, p2] = PARTNERS[scheme]
    const c = Math.min(b.c, 0.22)
    const at = (dh: number, l: number, chroma: number) => toHex({ l, c: chroma, h: (b.h + dh + 360) % 360 })
    return {
        bg: at(0, dark ? 0.18 : 0.96, Math.min(tint, 0.05)),
        text: at(0, dark ? 0.92 : 0.2, Math.min(tint, 0.03)),
        accent: toHex({ ...b, l: Math.min(0.78, Math.max(0.5, b.l)), c }),
        accent2: at(p1, 0.5, scheme === 'monochrome' ? c * 0.5 : Math.min(c, 0.12)),
        highlight: at(p2, dark ? 0.85 : 0.42, scheme === 'monochrome' ? c * 0.8 : Math.min(c, 0.14)),
    }
}

// ── A feeling → a roll inside its ranges ────────────────────────────────────

export interface Emotion { word: string; hue: [number, number]; chroma: [number, number]; light: [number, number]; scheme: Scheme; tint: number }
// OKLCH hues: red ≈ 30, orange ≈ 55, yellow ≈ 100, green ≈ 140, cyan ≈ 195, blue ≈ 260, purple ≈ 300, pink ≈ 350.
export const EMOTIONS: Emotion[] = [
    { word: 'Calm',       hue: [190, 240], chroma: [0.06, 0.12], light: [0.60, 0.75], scheme: 'analogous',     tint: 0.02 },
    { word: 'Melancholy', hue: [255, 290], chroma: [0.05, 0.10], light: [0.50, 0.65], scheme: 'monochrome',    tint: 0.03 },
    { word: 'Fierce',     hue: [20, 50],   chroma: [0.18, 0.25], light: [0.55, 0.70], scheme: 'complementary', tint: 0.02 },
    { word: 'Warm',       hue: [55, 90],   chroma: [0.12, 0.18], light: [0.65, 0.78], scheme: 'analogous',     tint: 0.04 },
    { word: 'Mysterious', hue: [295, 335], chroma: [0.10, 0.16], light: [0.50, 0.65], scheme: 'split',         tint: 0.03 },
    { word: 'Hopeful',    hue: [110, 150], chroma: [0.12, 0.18], light: [0.65, 0.78], scheme: 'triadic',       tint: 0.02 },
    { word: 'Dread',      hue: [20, 45],   chroma: [0.03, 0.06], light: [0.40, 0.55], scheme: 'monochrome',    tint: 0.01 },
    { word: 'Nostalgic',  hue: [70, 95],   chroma: [0.06, 0.10], light: [0.60, 0.72], scheme: 'analogous',     tint: 0.04 },
    { word: 'Playful',    hue: [340, 380], chroma: [0.18, 0.25], light: [0.65, 0.80], scheme: 'tetradic',      tint: 0.02 },
    { word: 'Regal',      hue: [290, 310], chroma: [0.14, 0.20], light: [0.50, 0.62], scheme: 'split',         tint: 0.03 },
    { word: 'Cold',       hue: [220, 260], chroma: [0.04, 0.09], light: [0.60, 0.75], scheme: 'monochrome',    tint: 0.02 },
    { word: 'Earthy',     hue: [60, 110],  chroma: [0.05, 0.10], light: [0.50, 0.65], scheme: 'analogous',     tint: 0.04 },
]

/** A roll inside the word's ranges, on the side you are on: dark stays dark unless you flip it (migraine rule). */
export function emotionKeys(e: Emotion, side: Side, rand: () => number = Math.random): ThemeKeys {
    const pick = ([a, b]: [number, number]) => a + (b - a) * rand()
    return harmonyKeys(toHex({ l: pick(e.light), c: pick(e.chroma), h: pick(e.hue) % 360 }), e.scheme, side, e.tint)
}
