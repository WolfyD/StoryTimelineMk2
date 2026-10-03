<script setup lang="ts">
import { reactive, ref, computed } from 'vue'
import type { ChromeTheme } from '@/types/models'
import { PhArrowsClockwise, PhCheck, PhSparkle } from '@phosphor-icons/vue'
import {
    deriveTheme, harmonyKeys, emotionKeys, isHex, isDarkHex,
    EMOTIONS, SCHEMES, SCHEME_LABELS, KEY_LABELS,
    type Scheme, type Side, type ThemeKeys, type Emotion,
} from '@/utils/colorTheme'

// Three ways into a theme (D-50): a feeling, one colour and a harmony, or the five keys by hand.
// Each one only emits; the dialog that holds this owns the editor, the list and Save.
const props = defineProps<{ current: ChromeTheme }>()
const emit = defineEmits<{ apply: [theme: ChromeTheme, word: string | null]; keep: [] }>()

// The five keys start as the theme on screen, so changing one key and building is a small move.
const keys = reactive<ThemeKeys>({
    bg: props.current.appBg, text: props.current.appText, accent: props.current.appAccent,
    accent2: props.current.appSaveAccent, highlight: props.current.appToolActiveColor ?? props.current.appAccent,
})
// The side you are on; a roll keeps it (dark stays dark) until you flip it here yourself.
const side = ref<Side>(isHex(props.current.appBg) && !isDarkHex(props.current.appBg) ? 'light' : 'dark')
// One way in at a time (D-51): a switch, so the panel shows one row instead of three.
const MODES = { feeling: 'A feeling', colour: 'One colour', keys: 'Five colours' } as const
const mode = ref<keyof typeof MODES>('feeling')
const scheme = ref<Scheme>('complementary')
const base = ref(props.current.appAccent)
const word = ref<Emotion | null>(null)
const error = ref('')

const keysValid = computed(() => Object.values(keys).every(isHex))
const swatch = (hex: string) => (isHex(hex) ? hex : '#888888')

function build(k: ThemeKeys, w: Emotion | null) {
    if (!Object.values(k).every(isHex)) { error.value = 'Every key needs a six-digit colour like #6366f1.'; return }
    error.value = ''
    Object.assign(keys, k)
    word.value = w
    emit('apply', deriveTheme(k), w?.word ?? null)
}
function harmony() {
    if (!isHex(base.value)) { error.value = 'The colour needs six hex digits like #6366f1.'; return }
    build(harmonyKeys(base.value, scheme.value, side.value), null)
}
const roll = (e: Emotion) => build(emotionKeys(e, side.value), e)
</script>

<template>
    <div class="tm">
        <div class="tm-head">
            <div class="tm-seg tm-tabs" role="tablist" aria-label="Start from">
                <button v-for="(label, m) in MODES" :key="m" type="button" role="tab" :aria-selected="mode === m"
                    :class="{ 'is-on': mode === m }" @click="mode = m">{{ label }}</button>
            </div>
            <!-- Five colours carry their own side in the background key. -->
            <div v-if="mode !== 'keys'" class="tm-seg" role="group" aria-label="Side">
                <button type="button" :class="{ 'is-on': side === 'dark' }" @click="side = 'dark'">Dark</button>
                <button type="button" :class="{ 'is-on': side === 'light' }" @click="side = 'light'">Light</button>
            </div>
        </div>

        <template v-if="mode === 'feeling'">
            <div class="tm-body">
                <button v-for="e in EMOTIONS" :key="e.word" type="button" class="tm-chip"
                    :class="{ 'is-on': word?.word === e.word }" @click="roll(e)">{{ e.word }}</button>
            </div>
            <div v-if="word" class="tm-body">
                <button type="button" class="tm-btn" @click="roll(word)"><PhArrowsClockwise :size="13" /> Again</button>
                <button type="button" class="tm-btn tm-btn--keep" @click="emit('keep')"><PhCheck :size="13" /> Keep as “{{ word.word }}”</button>
            </div>
        </template>

        <div v-else-if="mode === 'colour'" class="tm-body">
            <label class="tm-swatch" :style="{ background: swatch(base) }" data-tip="Your colour">
                <input type="color" :value="swatch(base)" @input="base = ($event.target as HTMLInputElement).value" />
            </label>
            <input class="tm-text" type="text" v-model="base" aria-label="Your colour" />
            <select class="tm-select" v-model="scheme" aria-label="Harmony">
                <option v-for="s in SCHEMES" :key="s" :value="s">{{ SCHEME_LABELS[s] }}</option>
            </select>
            <button type="button" class="tm-btn" @click="harmony"><PhSparkle :size="13" /> Build</button>
        </div>

        <div v-else class="tm-body">
            <div v-for="(label, k) in KEY_LABELS" :key="k" class="tm-key">
                <label class="tm-swatch" :style="{ background: swatch(keys[k]) }" :data-tip="label">
                    <input type="color" :value="swatch(keys[k])" @input="keys[k] = ($event.target as HTMLInputElement).value" />
                </label>
                <input class="tm-text" type="text" v-model="keys[k]" :aria-label="label" />
            </div>
            <button type="button" class="tm-btn" :disabled="!keysValid" @click="build({ ...keys }, null)"><PhSparkle :size="13" /> Build</button>
        </div>

        <div v-if="error" class="tm-error">{{ error }}</div>
    </div>
</template>

<style scoped lang="scss">
.tm {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.tm-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
}

.tm-body {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
}

.tm-chip {
    padding: 3px 9px;
    border-radius: 999px;
    border: 1px solid var(--app-border, #2d3a56);
    background: var(--app-surface-raised, #141e33);
    color: var(--app-text-muted, #94a3b8);
    font: inherit;
    font-size: 11px;
    cursor: pointer;
    transition: border-color 0.15s, color 0.15s;

    &:hover, &.is-on {
        border-color: var(--app-accent, #6366f1);
        color: var(--app-text, #e2e8f0);
    }
}

.tm-key {
    display: flex;
    align-items: center;
    gap: 4px;
}

.tm-swatch {
    position: relative;
    display: block;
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
    &:hover { border-color: var(--app-accent, #6366f1); }
}

.tm-text, .tm-select {
    background: var(--app-surface-raised, #141e33);
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: 3px;
    color: var(--app-text, #e2e8f0);
    font-size: 11px;
    padding: 4px 7px;
    outline: none;
    &:focus { border-color: var(--app-accent, #6366f1); }
}

.tm-text {
    width: 76px;
    font-family: monospace;
}

.tm-select {
    font-family: inherit;
    cursor: pointer;
}

// One segmented switch for the three ways in and for Dark / Light.
.tm-seg {
    display: inline-flex;
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: 3px;
    overflow: hidden;

    button {
        padding: 4px 10px;
        border: none;
        background: transparent;
        color: var(--app-text-muted, #94a3b8);
        font: inherit;
        font-size: 11px;
        cursor: pointer;

        &.is-on {
            background: var(--app-surface-high, #1e2b44);
            color: var(--app-text, #e2e8f0);
        }
    }
}

.tm-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    border-radius: var(--app-radius-sm, 4px);
    border: 1px solid var(--app-border, #2d3a56);
    background: transparent;
    color: var(--app-text-muted, #94a3b8);
    font: inherit;
    font-size: 12px;
    cursor: pointer;

    &:hover:not(:disabled) {
        border-color: var(--app-accent, #6366f1);
        color: var(--app-text, #e2e8f0);
    }
    &:disabled { opacity: 0.45; cursor: not-allowed; }

    &--keep {
        border-color: var(--app-save-accent, #446b40);
        color: var(--app-text, #e2e8f0);
        &:hover:not(:disabled) { background: var(--app-save-accent, #446b40); border-color: var(--app-save-accent, #446b40); }
    }
}

.tm-error {
    font-size: 11px;
    color: #f87171;
}
</style>
