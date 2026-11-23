# Themes: proposal (2026-10-02; approved the same day, A–F done, D-46 … D-50)

Your words: use the video themes in the app's default color sets with the data panel themed too; add 4–5 more app themes (papyrus / parchment, a glassy one); let the user create a theme, not only edit; a quick theme from ~5 key colours with a colour-harmony pick; emotion words that roll a semi-random theme.

Approved with one caveat: Dark and Light stay the two defaults (the app follows the system's side on first run; `ls_default`/`ls_dark` stay the pair an unlocked timeline follows); everything else is optional. Steps are ticked below as they land; each has a D-entry in `decisions.md`.

---

## What exists today (so the plan is honest about the gaps)

Two colour systems, one hook between them.

| System | What it colours | Where it lives | How many |
| --- | --- | --- | --- |
| **App theme** (`ChromeTheme`) | Title bar, every window's chrome: surfaces, borders, text, accent, save-green, tool-active, filter panel, radii. 28 colours + 3 sizes. | One saved theme in `config.json` (`chromeTheme`). Two hardcoded presets, Dark and Light, in `useAppTheme.ts` and twinned in `AppConfig.cs`. `AppThemeModal` edits the one theme and saves it. | 1 saved, 2 presets |
| **Layout preset** (`layout_settings` row) | The canvas: boxes, stems, ticks, axis, fonts; and the four panels: notes, gallery, calendar, **data panel** (6 colours + font). ~90 columns. | Database. Built-ins `ls_default` "Default (Light)" and `ls_dark` "Dark"; the user can copy one and edit it (Timeline Settings → Layout Preset). | 2 built-in + user copies |
| **The hook** | An unlocked timeline follows the app theme: `IsDark() ? ls_dark : ls_default` (`TimelineRepo.GetTimelineById`). Picking a preset by hand locks the timeline to it. | | |

The five video themes (`video/seeds/themes.py`: Dark, Sakura, Jade, Parchment, Lagoon) are **layout presets**: copies of `ls_dark` with the cosmetic columns changed (canvas colours, notes, gallery, calendar). None of them sets `data_panel_*`, which is why the data panel came out unthemed in the films. They have no app-theme half at all: the window chrome in the films is the Dark app theme throughout.

Terminology I am assuming: **"default color sets" = the Layout Presets** in Timeline Settings. 🟡 Say so if you meant the two App Theme presets instead; the plan covers both anyway.

---

## The plan, in six steps that build on each other

### A. The four film themes become built-in layout presets, data panel included

**Done 2026-10-02 (D-46).**

- Seed `ls_sakura`, `ls_jade`, `ls_parchment`, `ls_lagoon` as built-ins (the film's Dark is `ls_dark` already). Geometry copied from `ls_dark`, colours from `themes.py`, **plus the six data-panel colours and font written for each**, checked at 4.5 : 1 or better (rule 8). First values, to be checked before they are written:

| Preset | Panel bg | Card | Age title | Period title | Item title | Body | Font |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Parchment | `#efe4cc` | `#f7efdcaa` | `#3b2a17` | `#5c4526` | `#7a1f1f` | `#5a4630` | Georgia 14 |
| Jade | `#0b1f19` | `#12302744` | `#e8fff5` | `#8fd8bb` | `#34d399` | `#9fcbb8` | the preset's |
| Sakura | `#f9dce7` | `#fff4f8aa` | `#4a1830` | `#9d3d66` | `#be185d` | `#6b3a50` | the preset's |
| Lagoon | `#d6ebfd` | `#f3f9ffaa` | `#0d2a45` | `#2c5d8a` | `#0369a1` | `#3d5a75` | the preset's |

- A migration inserts them when missing (the `InsertDarkPreset` pattern). `ResetBuiltinPreset` learns the four ids from one list instead of "default, else dark"; Timeline Settings reads the built-in ids from the same list instead of hardcoding two, so Reset works for all six.
- The film seeds stay as they are: they already look for `ls_theme_*` ids and are not part of the app.
- Half a day.

### B. An app theme names its layout preset

- `ChromeTheme` gains an optional `layoutPresetId`. The rule in `GetTimelineById` becomes: the theme's preset if it names one and the row exists, else today's dark/light rule. One line in the repo, one field in two twins, no schema change.
- Effect: pick the Parchment app theme and every **unlocked** timeline's canvas, notes, gallery, calendar and data panel turn parchment with it. A timeline you locked to a preset by hand keeps it, as now.
- `TimelineApp` already re-applies the chrome theme when the timeline is set; it will refetch the layout when the saved theme changes (the `OnChromeThemeApplied` broadcast exists for the forms; the pages get the same push).
- Half a day, with A.

**Done 2026-10-02 (D-47).** `LayoutSettingsRepo.ForTheme` holds the rule; `ChromeThemeChanged` is the push; `GetTimelineLayout` is what the timeline page asks for. Caught on the way: every Timeline Settings save locks the layout (F-3), so the pairing is invisible on a timeline whose settings were ever saved until that is fixed.

### C. Five new app themes

Each is a chrome preset (TS + C# twin, like Dark and Light) paired by B with a layout preset.

| Theme | Side | Pairs with | Character |
| --- | --- | --- | --- |
| **Parchment** | light | `ls_parchment` | Cream paper `#efe4cc`-ish surfaces, umber text, oxblood accent, Georgia in the title bar. Lower contrast than the Light theme: cream, never white. |
| **Jade** | dark | `ls_jade` | Deep green-black, mint accent, amber hover. |
| **Sakura** | light | `ls_sakura` | Blush surfaces, plum text, raspberry accent. |
| **Lagoon** | light | `ls_lagoon` | Pale sky surfaces, navy text, sea-blue accent. |
| **Glass** | dark | `ls_dark` | Translucent surfaces (`rgba` with alpha) with a 1 px light inner edge, `backdrop-filter: blur()` on panels and dialogs, over a soft dark gradient background. Thin highlights, no glow. |

- Glass needs two new tokens: `appBgImage` (a gradient string behind `--app-bg`, empty for every other theme) and `appSurfaceBlur` (px, 0 for every other theme). Glass over a flat colour is just a flat colour. Everything else is alpha in the existing surface colours.
- 🟡 **Real window transparency is not on the table.** The forms are opaque borderless WinForms; blur-behind needs DWM calls per form and the browser build cannot do it at all. CSS glass is what I can deliver, and it reads as glass against the gradient.
- 🟡 **Light themes flash dark on every window open.** Every WebView2 is created with a hardcoded navy `DefaultBackgroundColor`, so Light, Parchment, Sakura and Lagoon show navy for a frame, then the page. The migraine rule says no sudden brightness changes; three more light themes make this three times as likely. Fix in the same step: `BorderlessFormBase` reads `ChromeTheme.AppBg` for the colour (one place, all forms). Built, not run, as with every host change in the sandbox.
- Presets are shown with three swatches and the name, as today's two.
- One day.

**Done 2026-10-02 (D-48).** Five presets in `useAppTheme.ts`, `APP_THEME_PRESETS` drives the row, Glass through `appBgImage` + `appSurfaceBlur`, the navy flash fixed in `BorderlessFormBase.ApplyChromeColor`. Not done: C# twins (the existing two are unused), the Georgia title bar (no font token). Two contrast shortfalls in Dark and Light noted for your call.

**Done 2026-10-03 (D-52).** The font token exists now: `appFont` (the whole UI) and `tbFont` (the title bar alone), both optional; Parchment names `Georgia` for its title bar and keeps the sans for the 12px UI. Two boxes under App Theme → Fonts, each a native datalist of safe stacks plus free text.

**Done 2026-10-03 (D-53).** The 🟡 above about real window transparency is overturned: the user wanted "the real thing". `windowGlass` on the theme (Glass sets it; any theme can, under App Theme → Window) makes the Windows host show the blurred desktop through the rim and the title bar strip (Windows 11 22H2+ acrylic backdrop; Windows 10 1803+ accent blur-behind with the page colour as tint), and the page paints nothing under its title bar there. Browser, Mac and Linux keep CSS glass; a native Mac/Linux shell is BL-90.

**Removed 2026-10-03 (D-54).** The user tried the D-53 build: "ok never mind, we can undo the glass theme, remove the whole thing, it's so slow it's useless". The Glass row above, its two tokens, the three `backdrop-filter`s and the whole of D-53's window glass are out; BL-90 is deleted with them. The four film themes, the fonts, the theme list and the maker stand. Six built-in themes now.

### D. Themes you make and name

- **Storage**: `config.json` gains `themes: [{ id, name, theme, layoutPresetId }]` and `activeThemeId`; `chromeTheme` stays the applied values, so nothing older breaks and every window keeps reading one field. 🟡 The alternative is the database (`misc_settings`, travels with the data folder). I recommend `config.json`: the active theme is already there, and a theme is a preference of the eyes, not of the story.
- **UI**, in `AppThemeModal`: the Presets row becomes a **theme list**, built-ins first, yours after, each a swatch card with its name; the active one marked. Under it: *New from this…* (copies the current values under a name you type), *Rename*, *Delete* for yours; built-ins are read-only and editing one then pressing Save asks for a name (so Dark stays Dark). Save still applies the theme app-wide, as now. ConfirmModal for Delete, the app's own name box, no browser prompts.
- **Bridge**: `GetAppConfig` returns the list and the active id; one new action `SaveAppThemes(list, activeId)`; `SaveChromeTheme` unchanged.
- One day.

**Done 2026-10-02 (D-49).** Stored as `themes: [{ id, name, theme }]` + `activeThemeId` in `config.json` (no second `layoutPresetId`: it is inside the theme since D-47). The list, the inline name row, ConfirmModal for delete, Save-as for a changed built-in; Cancel now restores the saved theme (a pre-existing live-preview bug). One day: theme export/import.

### E. A theme from five key colours, with a harmony pick

- **Five keys**: Background, Text, Accent, Second accent (the save-green's job), Highlight (the tool-active's job). From them the generator derives the other 23: three surfaces as steps away from the background; border as a mix of background and text; muted and dim text pulled toward the background **but stopped at 4.5 : 1**; accent hover a step lighter or darker; title bar a notch darker than the background with its gradient and orbs from the accents; filter panel tinted by the second accent.
- **Harmony**: or pick one colour and a scheme (Complementary · Analogous · Triadic · Split-complementary · Tetradic · Monochrome) and a side (dark / light). The scheme chooses the four other keys by rotating hue: accent is your colour, second accent and highlight are its harmony partners, background and text are a deep or pale tint of the base. Then the same derivation.
- **Maths**: a small `utils/colorTheme.ts`: hex ↔ OKLCH (perceptual: a hue rotation keeps the same apparent lightness, which HSL does not, so yellow and blue partners come out equally bright), WCAG contrast, mix, step. About 120 lines, no library; one test file with the contrast floor and a round-trip. Existing helpers (`hexToRgb`, `hslOf`, `textHalo`) stay where they are.
- 🟡 **The canvas**: a generated theme pairs with `ls_dark` or `ls_default` by its side, as today, so the canvas is unchanged. Deriving a whole layout preset from five colours (some sixty canvas colours) is a further day; I would do it only if you ask.
- One day.

**Done 2026-10-02 (D-50, with F).** `utils/colorTheme.ts` (OKLCH, contrast, derive, harmony), `ThemeMaker.vue` under the theme list. The canvas stays on the side's built-in layout, as approved.

### F. Emotion words

- A row of chips in the same panel: **Calm · Melancholy · Fierce · Warm · Mysterious · Hopeful · Dread · Nostalgic · Playful · Regal · Cold · Earthy**. Each word is a range: hue band(s), saturation range, lightness range, a preferred side and a preferred harmony. A click rolls inside the ranges, feeds E, previews live; *Again* rerolls; *Keep* saves it under the word's name (D).
- Migraine rule: the roll stays on your current side (dark stays dark) unless you flip the side switch yourself; and the preview fades the page background over 250 ms instead of cutting, for every theme change in the modal, not only these.
- Half a day.

**Done 2026-10-02 (D-50).** Twelve chips, Again, Keep under the word; the roll stays on your side; the 250 ms fade is one CSS rule under `html.theme-fade`, set while the dialog is open. The per-word "preferred side" was dropped: the side rule means it would never be read.

Total about four and a half days in the order A → B → C → D → E → F. Each step leaves something usable; stopping after C gives you the seven themes with the panels themed, stopping after D gives you your own.

---

## Questions

- 🔴 **Go ahead?** All six, or name the steps. The order is fixed by what builds on what.
- 🟡 "Default color sets" = the Layout Presets in Timeline Settings? (Assumed above.)
- 🟡 Custom themes in `config.json` (per machine, recommended) or in the database (travels with the data folder)?
- 🟡 Glass as CSS translucency over a gradient (what I can do), not real window transparency. Fine?
- 🟡 Fix the navy flash on light themes as part of C (host change, built not run)?
- 🟡 Generated and emotion themes leave the canvas on the dark/light built-in (v1), or also derive a layout preset (+1 day)?
- 🟡 Editing a built-in theme and saving asks for a name and saves a copy, instead of overwriting as today?
