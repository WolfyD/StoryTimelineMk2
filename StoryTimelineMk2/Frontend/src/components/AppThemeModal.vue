<script setup lang="ts">
import { ref, reactive, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import type { ChromeTheme, SavedAppTheme } from '@/types/models'
import { BackendAPI, logError } from '@/bridge/api'
import { DARK_PRESET, APP_THEME_PRESETS, applyAppTheme } from '@/utils/useAppTheme'
import { PhX, PhCheck, PhPencilSimple, PhTrash, PhPlus, PhSparkle } from '@phosphor-icons/vue'
import { useModal } from '@/utils/modal'
import ConfirmModal from './ConfirmModal.vue'
import ThemeMaker from './ThemeMaker.vue'

const emit = defineEmits<{ close: [] }>()

const { root, onMousedown, onClick } = useModal(close)

// Color fields shown in the "App Colors" section (key → display label)
const colorFields: Partial<Record<keyof ChromeTheme, string>> = {
    appBg:            'Background',
    appSurface:       'Surface',
    appSurfaceRaised: 'Surface (raised)',
    appSurfaceHigh:   'Surface (high)',
    appBorder:        'Border',
    appText:          'Text',
    appTextMuted:     'Text (muted)',
    appTextDim:       'Text (dim)',
    appAccent:        'Accent',
    appAccentHover:   'Accent (hover)',
    appSaveAccent:      'Save accent',
    appSaveAccentHover: 'Save accent (hover)',
    appToolActiveColor:  'Active tool highlight',
    appToolActiveBorder: 'Active tool border',
}

const filterColorFields: Partial<Record<keyof ChromeTheme, string>> = {
    filterPanelBg:     'Panel background',
    filterPanelBorder: 'Panel border',
    filterChipColor:   'Chip text',
    filterChipBorder:  'Chip border',
}

// Extract a #rrggbb hex from any CSS color string (for rgba fields)
function toPickerHex(color: string): string {
    const m = color.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/)
    if (m) return `#${[m[1]!,m[2]!,m[3]!].map(n => parseInt(n).toString(16).padStart(2,'0')).join('')}`
    if (/^#[0-9a-f]{6}/i.test(color)) return color.slice(0, 7)
    return '#000000'
}

const theme = reactive<ChromeTheme>({ ...DARK_PRESET })

// ── Fonts (D-52) ────────────────────────────────────────────────────────────
// Stacks Windows and macOS both carry, so a theme travels; the box takes free text too.
const FONT_STACKS = [
    { name: 'System sans',     stack: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
    { name: 'Segoe UI',        stack: "'Segoe UI', system-ui, sans-serif" },
    { name: 'Story serif',     stack: "'Gelasio', Georgia, 'Times New Roman', serif" },
    { name: 'Georgia',         stack: "Georgia, 'Times New Roman', serif" },
    { name: 'Palatino',        stack: "Palatino, 'Palatino Linotype', 'Book Antiqua', serif" },
    { name: 'Garamond',        stack: "Garamond, 'EB Garamond', Georgia, serif" },
    { name: 'Times New Roman', stack: "'Times New Roman', Times, serif" },
    { name: 'Trebuchet MS',    stack: "'Trebuchet MS', 'Segoe UI', sans-serif" },
    { name: 'Verdana',         stack: "Verdana, Geneva, sans-serif" },
    { name: 'Monospace',       stack: "ui-monospace, Consolas, 'Cascadia Mono', Menlo, monospace" },
]
/** A font box writes `undefined` when emptied, so a cleared font is absent in the theme, not "". */
const fontField = (key: 'appFont' | 'tbFont') =>
    computed({ get: () => theme[key] ?? '', set: (v: string) => { theme[key] = v.trim() || undefined } })
const appFont = fontField('appFont')
const tbFont = fontField('tbFont')

const isSaving = ref(false)
const feedback = ref<{ type: 'success' | 'error'; msg: string } | null>(null)

// ── The theme list (D-49) ───────────────────────────────────────────────────
// The built-ins are the frontend's, yours come from config.json. `selectedId` is the theme the
// editor was loaded from, `activeId` the one the app is saved on; they differ while you try another.
const mine = ref<SavedAppTheme[]>([])
const activeId = ref<string | null>(null)
const selectedId = ref<string | null>(null)
/** What the app has saved. The editor previews live, so Cancel puts this back, and the footer compares against it. */
const saved = ref<ChromeTheme | null>(null)
/** The config has arrived; the maker reads the theme once on mount, so it waits for this. */
const loaded = ref(false)
/** The maker sits behind a button: picking a theme is the common path, making one the rare one (D-51). */
const makerOpen = ref(false)
// A built or rolled theme is no card's: Save asks for a name, Keep takes the feeling's word (D-50).
const generated = ref(false)
const rolledWord = ref<string | null>(null)

onMounted(async () => {
    const cfg = await BackendAPI.GetAppConfig()
    // Merge saved theme over the preset so new optional fields always have a default
    if (cfg?.chromeTheme) {
        Object.assign(theme, { ...DARK_PRESET, ...cfg.chromeTheme })
        saved.value = { ...theme }
    }
    mine.value = cfg?.themes ?? []
    activeId.value = selectedId.value = cfg?.activeThemeId ?? null
    loaded.value = true
    // Every theme change while the dialog is open fades the page over 250 ms (main.scss); off it,
    // the first paint stays instant.
    document.documentElement.classList.add('theme-fade')
})
onUnmounted(() => document.documentElement.classList.remove('theme-fade'))

// Live-preview as values change
watch(theme, (t) => applyAppTheme({ ...t }), { deep: true })

function sameTheme(a: ChromeTheme, b: ChromeTheme) {
    return (Object.keys({ ...a, ...b }) as (keyof ChromeTheme)[]).every(k => (a[k] ?? '') === (b[k] ?? ''))
}

const builtin = computed(() => APP_THEME_PRESETS.find(p => p.id === selectedId.value))
/** A built-in with your changes on it is saved as a theme of yours, so Dark stays Dark. */
const needsName = computed(() => generated.value || (!!builtin.value && !sameTheme(builtin.value.theme, theme)))
const own = computed(() => mine.value.find(t => t.id === selectedId.value))
/** The footer says what pressing it does: use the theme you picked, save changes to yours, save as new. */
const saveLabel = computed(() => {
    if (isSaving.value) return 'Saving…'
    if (needsName.value) return 'Save as…'
    if (own.value && !sameTheme(own.value.theme, theme)) return 'Save changes'
    if (selectedId.value && selectedId.value !== activeId.value)
        return `Use ${(builtin.value?.name ?? own.value?.name ?? '').replace(' (default)', '')}`
    return saved.value && sameTheme(saved.value, theme) ? 'In use' : 'Save changes'
})

function load(values: ChromeTheme) {
    // The optional tokens are cleared first: a theme that has none must not keep the last one's
    // layout pairing or Parchment's title bar font.
    Object.assign(theme, { layoutPresetId: undefined, appFont: undefined, tbFont: undefined }, values)
}

function select(id: string) {
    const values = APP_THEME_PRESETS.find(p => p.id === id)?.theme ?? mine.value.find(t => t.id === id)?.theme
    if (!values) return
    selectedId.value = id
    generated.value = false
    rolledWord.value = null
    load(values)
}

function onGenerated(t: ChromeTheme, word: string | null) {
    selectedId.value = null
    generated.value = true
    rolledWord.value = word
    load(t)
}

function uniqueName(base: string) {
    let name = base
    for (let i = 2; mine.value.some(t => t.name === name); i++) name = `${base} ${i}`
    return name
}

/** Keep: the rolled theme saved under its feeling's word, no name box. */
async function keepGenerated() {
    const copy: SavedAppTheme = { id: crypto.randomUUID(), name: uniqueName(rolledWord.value ?? 'My theme'), theme: { ...theme } }
    mine.value.push(copy)
    selectedId.value = copy.id
    generated.value = false
    await save()
}

// ── Naming: one inline row for New, Rename and Save-as, instead of a browser prompt ───────────
type Naming = { kind: 'new' | 'saveAs' } | { kind: 'rename'; id: string }
const naming = ref<Naming | null>(null)
const nameDraft = ref('')
const nameInput = ref<HTMLInputElement | null>(null)
const nameLabel = computed(() =>
    ({ new: 'Create', saveAs: 'Save as new theme', rename: 'Rename' })[naming.value?.kind ?? 'new'])

function suggestedName() {
    if (rolledWord.value) return uniqueName(rolledWord.value)
    if (builtin.value) return `My ${builtin.value.name.replace(' (default)', '')}`
    const own = mine.value.find(t => t.id === selectedId.value)
    return own ? `${own.name} copy` : 'New theme'
}

function askName(n: Naming) {
    nameDraft.value = n.kind === 'rename' ? mine.value.find(t => t.id === n.id)?.name ?? '' : suggestedName()
    naming.value = n
    nextTick(() => nameInput.value?.select())
}

async function confirmName() {
    const name = nameDraft.value.trim()
    const n = naming.value
    if (!name || !n) return
    naming.value = null
    if (n.kind === 'rename') {
        const t = mine.value.find(t => t.id === n.id)
        if (t) t.name = name
        await persistList()
        return
    }
    const copy: SavedAppTheme = { id: crypto.randomUUID(), name, theme: { ...theme } }
    mine.value.push(copy)
    selectedId.value = copy.id
    generated.value = false
    if (n.kind === 'saveAs') await save()
    else await persistList()
}

/** Rename, delete and new write the list on the spot; Save writes it together with the look. */
async function persistList() {
    try {
        await BackendAPI.SaveAppThemes(mine.value, activeId.value)
    } catch (e) {
        void logError('AppThemeModal: saving the theme list failed', e)
        feedback.value = { type: 'error', msg: `Saving the theme list failed: ${e instanceof Error ? e.message : String(e)}` }
    }
}

const deleting = ref<SavedAppTheme | null>(null)
async function deleteTheme() {
    const t = deleting.value
    deleting.value = null
    if (!t) return
    mine.value = mine.value.filter(x => x.id !== t.id)
    // The colours on screen stay; the list just has nothing to tick until the next pick.
    if (activeId.value === t.id) activeId.value = null
    if (selectedId.value === t.id) selectedId.value = null
    await persistList()
}

async function save() {
    if (needsName.value) { askName({ kind: 'saveAs' }); return }
    isSaving.value = true
    feedback.value = null
    try {
        const own = mine.value.find(t => t.id === selectedId.value)
        if (own) own.theme = { ...theme }
        if (selectedId.value) {
            activeId.value = selectedId.value
            await BackendAPI.SaveAppThemes(mine.value, activeId.value)
        }
        await BackendAPI.SaveChromeTheme({ ...theme })
        saved.value = { ...theme }
        feedback.value = { type: 'success', msg: 'Theme saved.' }
        setTimeout(() => { feedback.value = null }, 3000)
    } catch (e) {
        void logError('AppThemeModal: saving the theme failed', e)
        feedback.value = { type: 'error', msg: `Saving the theme failed: ${e instanceof Error ? e.message : String(e)}` }
    } finally {
        isSaving.value = false
    }
}

function close() {
    if (saved.value) applyAppTheme(saved.value)
    emit('close')
}

function onColorInput(key: string, e: Event) {
    (theme as Record<string, string>)[key] = (e.target as HTMLInputElement).value
}
</script>

<template>
    <div class="atm-backdrop" ref="root" @mousedown="onMousedown" @click="onClick">
        <div class="atm-panel" role="dialog" aria-modal="true">

            <div class="atm-header">
                <span class="atm-title">App Theme</span>
                <button class="atm-close" @click="close"><PhX :size="16" /></button>
            </div>

            <div class="atm-body">

                <!-- ── Themes ───────────────────────────────────────────── -->
                <section class="atm-section">
                    <h4 class="atm-section-label">Themes</h4>
                    <div class="theme-grid">
                        <button v-for="p in APP_THEME_PRESETS" :key="p.id" type="button" class="theme-card"
                            :class="{ 'is-selected': selectedId === p.id }" @click="select(p.id)">
                            <span class="theme-swatches">
                                <span :style="{ background: p.theme.tbBgFrom }"></span>
                                <span :style="{ background: p.theme.appBg }"></span>
                                <span :style="{ background: p.theme.appAccent }"></span>
                            </span>
                            <span class="theme-name">{{ p.name }}</span>
                            <PhCheck v-if="activeId === p.id" :size="14" weight="bold" class="theme-active" data-tip="In use" />
                        </button>
                    </div>

                    <template v-if="mine.length">
                        <div class="theme-sub">Yours</div>
                        <div class="theme-grid">
                            <!-- A div, not a button: the rename and delete buttons sit inside it. -->
                            <div v-for="t in mine" :key="t.id" class="theme-card" role="button" tabindex="0"
                                :class="{ 'is-selected': selectedId === t.id }" @click="select(t.id)" @keydown.enter.self="select(t.id)">
                                <span class="theme-swatches">
                                    <span :style="{ background: t.theme.tbBgFrom }"></span>
                                    <span :style="{ background: t.theme.appBg }"></span>
                                    <span :style="{ background: t.theme.appAccent }"></span>
                                </span>
                                <span class="theme-name">{{ t.name }}</span>
                                <PhCheck v-if="activeId === t.id" :size="14" weight="bold" class="theme-active" data-tip="In use" />
                                <span class="theme-tools">
                                    <button type="button" class="theme-tool" data-tip="Rename" @click.stop="askName({ kind: 'rename', id: t.id })"><PhPencilSimple :size="13" /></button>
                                    <button type="button" class="theme-tool" data-tip="Delete" @click.stop="deleting = t"><PhTrash :size="13" /></button>
                                </span>
                            </div>
                        </div>
                    </template>

                    <div v-if="naming" class="name-row">
                        <input ref="nameInput" class="color-text name-input" type="text" v-model="nameDraft" placeholder="Theme name"
                            data-enter-self @keydown.enter="confirmName" @keydown.escape.stop="naming = null" />
                        <button type="button" class="atm-btn atm-btn--save" :disabled="!nameDraft.trim()" @click="confirmName">{{ nameLabel }}</button>
                        <button type="button" class="atm-btn atm-btn--cancel" @click="naming = null">Cancel</button>
                    </div>
                    <div v-else class="theme-actions">
                        <button type="button" class="theme-new" @click="askName({ kind: 'new' })">
                            <PhPlus :size="13" /> New theme from these colours…
                        </button>
                        <button type="button" class="theme-new theme-make" :class="{ 'is-on': makerOpen }"
                            :aria-pressed="makerOpen" @click="makerOpen = !makerOpen">
                            <PhSparkle :size="13" /> Make a theme…
                        </button>
                    </div>
                </section>

                <!-- ── Make a theme: behind the button above; mounts on open, so it reads the theme then ── -->
                <section v-if="makerOpen && loaded" class="atm-section">
                    <h4 class="atm-section-label">Make a theme</h4>
                    <ThemeMaker :current="theme" @apply="onGenerated" @keep="keepGenerated" />
                </section>

                <!-- ── Title Bar ────────────────────────────────────────── -->
                <section class="atm-section">
                    <h4 class="atm-section-label">Title Bar</h4>

                    <div class="field-grid">
                        <div class="color-row">
                            <label>Background</label>
                            <div class="dual-pick">
                                <div class="color-pick-wrap">
                                    <div class="color-swatch" :style="{ background: theme.tbBgFrom }">
                                        <input type="color" :value="theme.tbBgFrom" @input="onColorInput('tbBgFrom', $event)" />
                                    </div>
                                    <input class="color-text" type="text" v-model="theme.tbBgFrom" />
                                </div>
                                <span class="dual-arrow">→</span>
                                <div class="color-pick-wrap">
                                    <div class="color-swatch" :style="{ background: theme.tbBgTo }">
                                        <input type="color" :value="theme.tbBgTo" @input="onColorInput('tbBgTo', $event)" />
                                    </div>
                                    <input class="color-text" type="text" v-model="theme.tbBgTo" />
                                </div>
                            </div>
                        </div>

                        <div class="color-row">
                            <label>Border</label>
                            <div class="color-pick-wrap">
                                <div class="color-swatch" :style="{ background: toPickerHex(theme.tbBorderColor) }">
                                    <input type="color" :value="toPickerHex(theme.tbBorderColor)" @input="onColorInput('tbBorderColor', $event)" />
                                </div>
                                <input class="color-text" type="text" v-model="theme.tbBorderColor" placeholder="rgba(…)" />
                            </div>
                        </div>

                        <div class="color-row">
                            <label>Title text</label>
                            <div class="color-pick-wrap">
                                <div class="color-swatch" :style="{ background: theme.tbText }">
                                    <input type="color" :value="theme.tbText" @input="onColorInput('tbText', $event)" />
                                </div>
                                <input class="color-text" type="text" v-model="theme.tbText" />
                            </div>
                        </div>

                        <div class="color-row">
                            <label>Subtitle text</label>
                            <div class="color-pick-wrap">
                                <div class="color-swatch" :style="{ background: theme.tbSub }">
                                    <input type="color" :value="theme.tbSub" @input="onColorInput('tbSub', $event)" />
                                </div>
                                <input class="color-text" type="text" v-model="theme.tbSub" />
                            </div>
                        </div>

                        <div class="color-row">
                            <label>Orb gradient</label>
                            <div class="dual-pick">
                                <div class="color-pick-wrap">
                                    <div class="color-swatch" :style="{ background: theme.tbOrb1 }">
                                        <input type="color" :value="theme.tbOrb1" @input="onColorInput('tbOrb1', $event)" />
                                    </div>
                                    <input class="color-text" type="text" v-model="theme.tbOrb1" />
                                </div>
                                <span class="dual-arrow">→</span>
                                <div class="color-pick-wrap">
                                    <div class="color-swatch" :style="{ background: theme.tbOrb2 }">
                                        <input type="color" :value="theme.tbOrb2" @input="onColorInput('tbOrb2', $event)" />
                                    </div>
                                    <input class="color-text" type="text" v-model="theme.tbOrb2" />
                                </div>
                            </div>
                        </div>

                        <div class="color-row">
                            <label>Button icons</label>
                            <div class="color-pick-wrap">
                                <div class="color-swatch" :style="{ background: theme.tbBtnColor }">
                                    <input type="color" :value="theme.tbBtnColor" @input="onColorInput('tbBtnColor', $event)" />
                                </div>
                                <input class="color-text" type="text" v-model="theme.tbBtnColor" />
                            </div>
                        </div>

                        <div class="color-row">
                            <label>Button hover icon</label>
                            <div class="color-pick-wrap">
                                <div class="color-swatch" :style="{ background: theme.tbBtnHoverColor }">
                                    <input type="color" :value="theme.tbBtnHoverColor" @input="onColorInput('tbBtnHoverColor', $event)" />
                                </div>
                                <input class="color-text" type="text" v-model="theme.tbBtnHoverColor" />
                            </div>
                        </div>

                        <div class="color-row">
                            <label>Button hover bg</label>
                            <div class="color-pick-wrap">
                                <div class="color-swatch" :style="{ background: toPickerHex(theme.tbBtnHoverBg) }">
                                    <input type="color" :value="toPickerHex(theme.tbBtnHoverBg)" @input="onColorInput('tbBtnHoverBg', $event)" />
                                </div>
                                <input class="color-text" type="text" v-model="theme.tbBtnHoverBg" placeholder="rgba(…)" />
                            </div>
                        </div>
                    </div>
                </section>

                <!-- ── App Colors ───────────────────────────────────────── -->
                <section class="atm-section">
                    <h4 class="atm-section-label">App Colors</h4>

                    <div class="field-grid">
                        <div v-for="(label, key) in colorFields" :key="key" class="color-row">
                            <label>{{ label }}</label>
                            <div class="color-pick-wrap">
                                <div class="color-swatch" :style="{ background: theme[key] as string }">
                                    <input type="color" :value="theme[key] as string" @input="onColorInput(key, $event)" />
                                </div>
                                <input class="color-text" type="text" :value="theme[key] as string"
                                    @input="e => (theme as any)[key] = (e.target as HTMLInputElement).value" />
                            </div>
                        </div>
                    </div>
                </section>

                <!-- ── Filter Panel ────────────────────────────────────── -->
                <section class="atm-section">
                    <h4 class="atm-section-label">Filter Panel</h4>

                    <div class="field-grid">
                        <div v-for="(label, key) in filterColorFields" :key="key" class="color-row">
                            <label>{{ label }}</label>
                            <div class="color-pick-wrap">
                                <div class="color-swatch" :style="{ background: theme[key] as string }">
                                    <input type="color" :value="theme[key] as string" @input="onColorInput(key, $event)" />
                                </div>
                                <input class="color-text" type="text" :value="theme[key] as string"
                                    @input="e => (theme as any)[key] = (e.target as HTMLInputElement).value" />
                            </div>
                        </div>
                    </div>
                </section>

                <!-- ── Sizes ────────────────────────────────────────────── -->
                <section class="atm-section">
                    <h4 class="atm-section-label">Sizes</h4>

                    <div class="field-grid field-grid--sizes">
                        <div class="size-row">
                            <label>Border radius</label>
                            <input class="size-input" type="text" v-model="theme.appRadius" placeholder="8px" />
                        </div>
                        <div class="size-row">
                            <label>Radius (small)</label>
                            <input class="size-input" type="text" v-model="theme.appRadiusSm" placeholder="4px" />
                        </div>
                        <div class="size-row">
                            <label>Radius (large)</label>
                            <input class="size-input" type="text" v-model="theme.appRadiusLg" placeholder="12px" />
                        </div>
                    </div>
                </section>

                <!-- ── Fonts: a native datalist, so the box is a dropdown of safe stacks and free text in one ── -->
                <section class="atm-section">
                    <h4 class="atm-section-label">Fonts</h4>

                    <div class="field-grid field-grid--sizes">
                        <div class="size-row">
                            <label>App text</label>
                            <input class="size-input size-input--font" type="text" list="atm-fonts" v-model="appFont"
                                placeholder="System sans (default)" />
                        </div>
                        <div class="size-row">
                            <label>Title bar</label>
                            <input class="size-input size-input--font" type="text" list="atm-fonts" v-model="tbFont"
                                placeholder="Same as app text" />
                        </div>
                    </div>
                    <datalist id="atm-fonts">
                        <option v-for="f in FONT_STACKS" :key="f.name" :value="f.stack">{{ f.name }}</option>
                    </datalist>
                </section>

                <!-- ── Feedback ─────────────────────────────────────────── -->
                <div v-if="feedback" class="atm-feedback" :class="`atm-feedback--${feedback.type}`">
                    {{ feedback.msg }}
                </div>

            </div>

            <div class="atm-footer">
                <button class="atm-btn atm-btn--cancel" @click="close">Cancel</button>
                <button class="atm-btn atm-btn--save" :disabled="isSaving || saveLabel === 'In use'" @click="save">{{ saveLabel }}</button>
            </div>

        </div>

        <ConfirmModal v-if="deleting" title="Delete theme?"
            :message="`${deleting.name} will be removed from your themes. The colours on screen stay as they are.`"
            confirm-label="Delete" danger @confirm="deleteTheme" @cancel="deleting = null" />
    </div>
</template>

<style scoped lang="scss">
.atm-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.72);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: var(--z-lightbox);
    padding: 20px;
}

.atm-panel {
    width: min(640px, 100%);
    max-height: 88vh;
    background: var(--app-surface-raised, #141e33);
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: var(--app-radius, 8px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.7);
}

// ── Header ──────────────────────────────────────────────────────────────────

.atm-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 20px;
    background: var(--app-surface-high, #1e2b44);
    border-bottom: 1px solid var(--app-border, #2d3a56);
    flex-shrink: 0;
}

.atm-title {
    font-size: 15px;
    font-weight: 600;
    color: var(--app-text, #e2e8f0);
}

.atm-close {
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    color: var(--app-text-muted, #94a3b8);
    cursor: pointer;
    padding: 4px;
    border-radius: 4px;
    transition: color 0.15s, background 0.15s;

    &:hover {
        color: var(--app-text, #e2e8f0);
        background: rgba(255, 255, 255, 0.08);
    }
}

// ── Body ────────────────────────────────────────────────────────────────────

.atm-body {
    flex: 1;
    overflow-y: auto;
    padding: 16px 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;

    &::-webkit-scrollbar { width: 5px; }
    &::-webkit-scrollbar-track { background: transparent; }
    &::-webkit-scrollbar-thumb { background: var(--app-border, #2d3a56); border-radius: 3px; }
}

.atm-section {
    background: var(--app-surface, #0c1524);
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: var(--app-radius-sm, 4px);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.atm-section-label {
    margin: 0 0 2px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--app-text-dim, #4a6080);
}

// ── Themes ──────────────────────────────────────────────────────────────────

.theme-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
}

.theme-card {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 7px 10px;
    border-radius: var(--app-radius-sm, 4px);
    border: 1px solid var(--app-border, #2d3a56);
    background: var(--app-surface-raised, #141e33);
    color: var(--app-text-muted, #94a3b8);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.15s, color 0.15s;

    &:hover, &:focus-visible {
        border-color: var(--app-accent, #6366f1);
        color: var(--app-text, #e2e8f0);
        outline: none;
    }
    &.is-selected {
        border-color: var(--app-accent, #6366f1);
        color: var(--app-text, #e2e8f0);
        box-shadow: inset 0 0 0 1px var(--app-accent, #6366f1);
    }
}

.theme-swatches {
    display: flex;
    gap: 3px;
    flex-shrink: 0;

    span {
        display: block;
        width: 12px;
        height: 12px;
        border-radius: 50%;
        border: 1px solid rgba(255, 255, 255, 0.12);
    }
}

.theme-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.theme-active {
    flex-shrink: 0;
    color: var(--app-accent-hover, #818cf8);
}

.theme-tools {
    display: flex;
    gap: 2px;
    flex-shrink: 0;
}

.theme-tool {
    display: flex;
    padding: 2px;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: var(--app-text-muted, #94a3b8);
    cursor: pointer;

    &:hover {
        color: var(--app-text, #e2e8f0);
        background: var(--app-surface-high, #1e2b44);
    }
}

.theme-sub {
    margin-top: 2px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--app-text-dim, #4a6080);
}

.name-row {
    display: flex;
    align-items: center;
    gap: 6px;
}

.name-input {
    font-family: inherit;
    font-size: 12px;
    padding: 5px 8px;
}

.theme-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.theme-make.is-on {
    border-style: solid;
    border-color: var(--app-accent, #6366f1);
    color: var(--app-text, #e2e8f0);
}

.theme-new {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border: 1px dashed var(--app-border, #2d3a56);
    border-radius: var(--app-radius-sm, 4px);
    background: transparent;
    color: var(--app-text-muted, #94a3b8);
    font: inherit;
    font-size: 12px;
    cursor: pointer;

    &:hover {
        border-color: var(--app-accent, #6366f1);
        color: var(--app-text, #e2e8f0);
    }
}

// ── Color rows ──────────────────────────────────────────────────────────────

.field-grid {
    display: flex;
    flex-direction: column;
    gap: 7px;
}

.color-row {
    display: flex;
    align-items: center;
    gap: 10px;

    label {
        width: 120px;
        flex-shrink: 0;
        font-size: 12px;
        color: var(--app-text-muted, #94a3b8);
    }
}

.dual-pick {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
}

.dual-arrow {
    font-size: 11px;
    color: var(--app-text-dim, #4a6080);
    flex-shrink: 0;
}

.color-pick-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
}

.color-swatch {
    position: relative;
    width: 22px;
    height: 22px;
    border-radius: 4px;
    border: 1px solid var(--app-border, #2d3a56);
    flex-shrink: 0;
    cursor: pointer;
    overflow: hidden;

    input[type="color"] {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        opacity: 0;
        cursor: pointer;
        padding: 0;
        border: none;
    }

    &:hover {
        border-color: var(--app-accent, #6366f1);
    }
}

.color-text {
    flex: 1;
    min-width: 0;
    background: var(--app-surface-raised, #141e33);
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: 3px;
    color: var(--app-text, #e2e8f0);
    font-size: 11px;
    font-family: monospace;
    padding: 4px 7px;
    outline: none;
    transition: border-color 0.13s;

    &:focus { border-color: var(--app-accent, #6366f1); }

    &--wide { flex: 1; }
}

// ── Sizes ───────────────────────────────────────────────────────────────────

.field-grid--sizes {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 10px;
}

.size-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1;
    min-width: 100px;

    label {
        font-size: 11px;
        color: var(--app-text-muted, #94a3b8);
    }
}

.size-input {
    background: var(--app-surface-raised, #141e33);
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: 3px;
    color: var(--app-text, #e2e8f0);
    font-size: 12px;
    font-family: monospace;
    padding: 5px 8px;
    outline: none;
    transition: border-color 0.13s;
    width: 100%;
    box-sizing: border-box;

    &:focus { border-color: var(--app-accent, #6366f1); }
}

// A font box shows its text in the UI font, which is live: typing a stack shows it as you type.
.size-input--font {
    font-family: inherit;
    min-width: 200px;
}

// ── Feedback ────────────────────────────────────────────────────────────────

.atm-feedback {
    padding: 8px 12px;
    border-radius: var(--app-radius-sm, 4px);
    font-size: 12px;

    &--success { background: #1a3326; color: #6fcf97; border: 1px solid #2d6b4a; }
    &--error   { background: #3a1a1a; color: #f87171; border: 1px solid #6b2d2d; }
}

// ── Footer ──────────────────────────────────────────────────────────────────

.atm-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 20px;
    background: var(--app-surface-high, #1e2b44);
    border-top: 1px solid var(--app-border, #2d3a56);
    flex-shrink: 0;
}

.atm-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 16px;
    border-radius: var(--app-radius-sm, 4px);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;

    &:disabled { opacity: 0.45; cursor: not-allowed; }

    &--cancel {
        background: transparent;
        border: 1px solid var(--app-border, #2d3a56);
        color: var(--app-text-muted, #94a3b8);
        &:hover:not(:disabled) { background: var(--app-hover-bg); color: var(--app-text, #e2e8f0); }
    }

    // The accent at low alpha, so a theme that is not indigo gets a Save in its own colour (D-50).
    &--save {
        background: color-mix(in srgb, var(--app-accent, #6366f1) 15%, transparent);
        border: 1px solid color-mix(in srgb, var(--app-accent, #6366f1) 40%, transparent);
        color: var(--app-accent-hover, #818cf8);
        &:hover:not(:disabled) {
            background: color-mix(in srgb, var(--app-accent, #6366f1) 25%, transparent);
            border-color: color-mix(in srgb, var(--app-accent, #6366f1) 60%, transparent);
        }
    }
}
</style>
