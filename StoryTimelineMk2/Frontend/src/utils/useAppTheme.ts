import type { ChromeTheme } from '@/types/models'
import { BackendAPI } from '@/bridge/api'
import { onMounted, onUnmounted } from 'vue'
import { invalidateCanvasThemeCache } from './canvasTheme'

export const DARK_PRESET: ChromeTheme = {
    tbBgFrom:        '#060c19',
    tbBgTo:          '#0a1424',
    tbBorderColor:   'rgba(79, 70, 229, 0.18)',
    tbText:          '#8ea5c0',
    tbSub:           '#71849e',
    tbBtnColor:      '#71849e',
    tbBtnHoverColor: '#8ca5bc',
    tbBtnHoverBg:    'rgba(255, 255, 255, 0.07)',
    tbOrb1:          '#4338ca',
    tbOrb2:          '#818cf8',
    appBg:            '#0f172a',
    appSurface:       '#0c1524',
    appSurfaceRaised: '#141e33',
    appSurfaceHigh:   '#1e2b44',
    appBorder:        '#2d3a56',
    appText:          '#e2e8f0',
    appTextMuted:     '#94a3b8',
    appTextDim:       '#8090a8',
    appAccent:        '#6366f1',
    appAccentHover:   '#818cf8',
    appSaveAccent:    '#446b40',
    appSaveAccentHover: '#52804c',
    appToolActiveColor:  '#86efac',
    appToolActiveBorder: '#4ade80',
    filterPanelBg:     '#111a11',
    filterPanelBorder: '#2a4a2a',
    filterChipColor:   '#7a9a7a',
    filterChipBorder:  '#3a5a3a',
    appRadius:   '8px',
    appRadiusSm: '4px',
    appRadiusLg: '12px',
}

export const LIGHT_PRESET: ChromeTheme = {
    tbBgFrom:        '#f0ecfb',
    tbBgTo:          '#e8e2f5',
    tbBorderColor:   'rgba(120, 100, 190, 0.22)',
    tbText:          '#2d2060',
    tbSub:           '#7a6aac',
    tbBtnColor:      '#7565ad',
    tbBtnHoverColor: '#2d2060',
    tbBtnHoverBg:    'rgba(99, 102, 241, 0.1)',
    tbOrb1:          '#4338ca',
    tbOrb2:          '#818cf8',
    appBg:            '#f0edf9',
    appSurface:       '#f9f7fe',
    appSurfaceRaised: '#f4f1fb',
    appSurfaceHigh:   '#e8e4f5',
    appBorder:        '#c8baec',
    appText:          '#1e1640',
    appTextMuted:     '#5b4d8a',
    appTextDim:       '#6b5c9c',
    appAccent:        '#6366f1',
    appAccentHover:   '#4f46e5',
    appSaveAccent:    '#3a7a36',
    appSaveAccentHover: '#4a9445',
    appToolActiveColor:  '#166534',
    appToolActiveBorder: '#16a34a',
    filterPanelBg:     '#e8f5e8',
    filterPanelBorder: '#a8d5a8',
    filterChipColor:   '#2d6b2d',
    filterChipBorder:  '#7ab87a',
    appRadius:   '8px',
    appRadiusSm: '4px',
    appRadiusLg: '12px',
}

const RADII = { appRadius: '8px', appRadiusSm: '4px', appRadiusLg: '12px' }

// The four film palettes (video/seeds/themes.py) as app themes, each naming its layout preset so an
// unlocked timeline's canvas and panels change with the chrome (D-47). Every text colour clears
// 4.5 : 1 on every surface it can land on; useAppTheme.test.ts holds the check.

/** Cream paper, umber text, oxblood accent. Cream, never white. */
export const PARCHMENT_PRESET: ChromeTheme = {
    tbBgFrom:        '#e2d3b2',
    tbBgTo:          '#d8c49c',
    tbBorderColor:   'rgba(160, 134, 88, 0.35)',
    tbText:          '#3b2a17',
    tbSub:           '#5c4526',
    tbBtnColor:      '#5c4526',
    tbBtnHoverColor: '#3b2a17',
    tbBtnHoverBg:    'rgba(122, 31, 31, 0.1)',
    tbOrb1:          '#7a1f1f',
    tbOrb2:          '#a08658',
    appBg:            '#efe4cc',
    appSurface:       '#f7efdc',
    appSurfaceRaised: '#f4ebd6',
    appSurfaceHigh:   '#e6d7b8',
    appBorder:        '#cdb991',
    appText:          '#3b2a17',
    appTextMuted:     '#5c4526',
    appTextDim:       '#6b5436',
    appAccent:        '#7a1f1f',
    appAccentHover:   '#962626',
    appSaveAccent:    '#4f6b3a',
    appSaveAccentHover: '#5f7f47',
    appToolActiveColor:  '#7a1f1f',
    appToolActiveBorder: '#a0463a',
    filterPanelBg:     '#e6d7b8',
    filterPanelBorder: '#a08658',
    filterChipColor:   '#5c4526',
    filterChipBorder:  '#a08658',
    ...RADII,
    layoutPresetId: 'ls_parchment',
    // Paper gets a serif on the title bar alone; the 12px UI stays in the sans, which reads better small.
    tbFont: 'Georgia, "Times New Roman", serif',
}

/** Deep green-black, mint accent, amber for the active tool. */
export const JADE_PRESET: ChromeTheme = {
    tbBgFrom:        '#06150f',
    tbBgTo:          '#0b1f19',
    tbBorderColor:   'rgba(52, 211, 153, 0.18)',
    tbText:          '#a7e6cc',
    tbSub:           '#7fc4a8',
    tbBtnColor:      '#7fc4a8',
    tbBtnHoverColor: '#e8fff5',
    tbBtnHoverBg:    'rgba(52, 211, 153, 0.1)',
    tbOrb1:          '#0f766e',
    tbOrb2:          '#34d399',
    appBg:            '#0b1f19',
    appSurface:       '#081a15',
    appSurfaceRaised: '#123027',
    appSurfaceHigh:   '#1d4a3e',
    appBorder:        '#265a4a',
    appText:          '#e8fff5',
    appTextMuted:     '#8fd8bb',
    appTextDim:       '#7fc4a8',
    appAccent:        '#34d399',
    appAccentHover:   '#6ee7b7',
    appSaveAccent:    '#2f6f55',
    appSaveAccentHover: '#3a8667',
    appToolActiveColor:  '#fbbf24',
    appToolActiveBorder: '#f59e0b',
    filterPanelBg:     '#0e2a22',
    filterPanelBorder: '#1d4a3e',
    filterChipColor:   '#8fd8bb',
    filterChipBorder:  '#2f6f55',
    ...RADII,
    layoutPresetId: 'ls_jade',
}

/** Blush surfaces, plum text, raspberry accent. */
export const SAKURA_PRESET: ChromeTheme = {
    tbBgFrom:        '#f4cadb',
    tbBgTo:          '#efb8cb',
    tbBorderColor:   'rgba(190, 24, 93, 0.22)',
    tbText:          '#4a1830',
    tbSub:           '#7c2a4f',
    tbBtnColor:      '#7c2a4f',
    tbBtnHoverColor: '#4a1830',
    tbBtnHoverBg:    'rgba(190, 24, 93, 0.1)',
    tbOrb1:          '#be185d',
    tbOrb2:          '#f472b6',
    appBg:            '#f9dce7',
    appSurface:       '#fff4f8',
    appSurfaceRaised: '#fce8f0',
    appSurfaceHigh:   '#f4cadb',
    appBorder:        '#efb8cb',
    appText:          '#4a1830',
    appTextMuted:     '#7c2a4f',
    appTextDim:       '#8a3a5e',
    appAccent:        '#be185d',
    appAccentHover:   '#9d174d',
    appSaveAccent:    '#3f7a4e',
    appSaveAccentHover: '#4d9460',
    appToolActiveColor:  '#9d174d',
    appToolActiveBorder: '#e0679a',
    filterPanelBg:     '#f4cadb',
    filterPanelBorder: '#e0679a',
    filterChipColor:   '#7c2a4f',
    filterChipBorder:  '#e0679a',
    ...RADII,
    layoutPresetId: 'ls_sakura',
}

/** Pale sky surfaces, navy text, sea-blue accent. */
export const LAGOON_PRESET: ChromeTheme = {
    tbBgFrom:        '#c4e0f8',
    tbBgTo:          '#b3d4f0',
    tbBorderColor:   'rgba(3, 105, 161, 0.22)',
    tbText:          '#0d2a45',
    tbSub:           '#265380',
    tbBtnColor:      '#265380',
    tbBtnHoverColor: '#0d2a45',
    tbBtnHoverBg:    'rgba(3, 105, 161, 0.1)',
    tbOrb1:          '#0369a1',
    tbOrb2:          '#38bdf8',
    appBg:            '#d6ebfd',
    appSurface:       '#f3f9ff',
    appSurfaceRaised: '#e6f3fe',
    appSurfaceHigh:   '#c4e0f8',
    appBorder:        '#b3d4f0',
    appText:          '#0d2a45',
    appTextMuted:     '#2c5d8a',
    appTextDim:       '#3d5a75',
    appAccent:        '#0369a1',
    appAccentHover:   '#0284c7',
    appSaveAccent:    '#2f7a5a',
    appSaveAccentHover: '#3a9470',
    appToolActiveColor:  '#0c4a6e',
    appToolActiveBorder: '#0369a1',
    filterPanelBg:     '#c4e0f8',
    filterPanelBorder: '#2f80c9',
    filterChipColor:   '#2c5d8a',
    filterChipBorder:  '#7fb3e0',
    ...RADII,
    layoutPresetId: 'ls_lagoon',
}

/**
 * The built-in app themes in the order the Presets row shows them. Dark and Light are the two
 * defaults the first run picks between by the system's side; the rest are extras. The ids are what
 * a theme of your own will name as the one it started from.
 */
export const APP_THEME_PRESETS: { id: string; name: string; theme: ChromeTheme }[] = [
    { id: 'dark',      name: 'Dark (default)',  theme: DARK_PRESET },
    { id: 'light',     name: 'Light (default)', theme: LIGHT_PRESET },
    { id: 'parchment', name: 'Parchment',       theme: PARCHMENT_PRESET },
    { id: 'jade',      name: 'Jade',            theme: JADE_PRESET },
    { id: 'sakura',    name: 'Sakura',          theme: SAKURA_PRESET },
    { id: 'lagoon',    name: 'Lagoon',          theme: LAGOON_PRESET },
]

export function applyAppTheme(theme: ChromeTheme) {
    invalidateCanvasThemeCache()
    const r = document.documentElement
    // Native controls (checkboxes, radios, selects, date pickers, scrollbars) follow this, not the
    // CSS around them: without it a dark theme gets white boxes. Same test as C# ChromeTheme.IsDark,
    // and an unreadable background counts as dark.
    r.style.colorScheme = parseInt(theme.appBg?.slice(1, 3), 16) >= 128 ? 'light' : 'dark'
    r.style.setProperty('--tb-bg-from',         theme.tbBgFrom)
    r.style.setProperty('--tb-bg-to',           theme.tbBgTo)
    r.style.setProperty('--tb-border-color',    theme.tbBorderColor)
    r.style.setProperty('--tb-text',            theme.tbText)
    r.style.setProperty('--tb-sub',             theme.tbSub)
    r.style.setProperty('--tb-btn-color',       theme.tbBtnColor)
    r.style.setProperty('--tb-btn-hover-color', theme.tbBtnHoverColor)
    r.style.setProperty('--tb-btn-hover-bg',    theme.tbBtnHoverBg)
    r.style.setProperty('--tb-orb-1',           theme.tbOrb1)
    r.style.setProperty('--tb-orb-2',           theme.tbOrb2)
    r.style.setProperty('--app-bg',             theme.appBg)
    r.style.setProperty('--app-surface',        theme.appSurface)
    r.style.setProperty('--app-surface-raised', theme.appSurfaceRaised)
    r.style.setProperty('--app-surface-high',   theme.appSurfaceHigh)
    r.style.setProperty('--app-border',         theme.appBorder)
    r.style.setProperty('--app-text',           theme.appText)
    r.style.setProperty('--app-text-muted',     theme.appTextMuted)
    r.style.setProperty('--app-text-dim',       theme.appTextDim)
    r.style.setProperty('--app-accent',            theme.appAccent)
    r.style.setProperty('--app-accent-hover',      theme.appAccentHover)
    r.style.setProperty('--app-save-accent',       theme.appSaveAccent)
    r.style.setProperty('--app-save-accent-hover', theme.appSaveAccentHover)
    r.style.setProperty('--app-tool-active-color',  theme.appToolActiveColor  ?? '#86efac')
    r.style.setProperty('--app-tool-active-border', theme.appToolActiveBorder ?? '#4ade80')
    r.style.setProperty('--filter-panel-bg',     theme.filterPanelBg     ?? '#111a11')
    r.style.setProperty('--filter-panel-border', theme.filterPanelBorder ?? '#2a4a2a')
    r.style.setProperty('--filter-chip-color',   theme.filterChipColor   ?? '#7a9a7a')
    r.style.setProperty('--filter-chip-border',  theme.filterChipBorder  ?? '#3a5a3a')
    r.style.setProperty('--app-radius',            theme.appRadius)
    r.style.setProperty('--app-radius-sm',      theme.appRadiusSm)
    r.style.setProperty('--app-radius-lg',      theme.appRadiusLg)
    // Fonts are optional (D-52): without one the inline value goes, so main.scss's :root stack shows
    // through instead of a copy of it living here. --tb-font falls back to --font-ui in the stylesheet.
    const font = (name: string, stack?: string) => stack ? r.style.setProperty(name, stack) : r.style.removeProperty(name)
    font('--font-ui', theme.appFont)
    font('--tb-font', theme.tbFont)
}

export function useAppTheme() {
    let stop: (() => void) | undefined
    onMounted(async () => {
        // A theme saved in any window recolours every open page at once, not on its next load.
        stop = BackendAPI.onHostMessage(msg => {
            if (msg.action === 'ChromeThemeChanged' && msg.payload) applyAppTheme(msg.payload)
        })
        const cfg = await BackendAPI.GetAppConfig()
        if (!cfg?.themeInitialized) {
            // Use the OS registry value (passed from C#) — more reliable than
            // window.matchMedia inside WebView2, which doesn't always match the OS.
            const prefersDark = cfg?.systemPrefersDark ?? window.matchMedia('(prefers-color-scheme: dark)').matches
            const preset = prefersDark ? DARK_PRESET : LIGHT_PRESET
            applyAppTheme(preset)
            await BackendAPI.SaveChromeTheme(preset)
            // So App Theme can mark the card the look came from (D-49).
            await BackendAPI.SaveAppThemes(cfg?.themes ?? [], prefersDark ? 'dark' : 'light')
        } else if (cfg?.chromeTheme) {
            applyAppTheme(cfg.chromeTheme)
        }
    })
    onUnmounted(() => stop?.())
}
