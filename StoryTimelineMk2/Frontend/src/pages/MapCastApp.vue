<script setup lang="ts">
/**
 * BL-16: the map's cast, in a window of its own so it can live on a second screen. It holds nothing of
 * its own but a search and which sections are folded: the map sends what to show (`CastState`) and this
 * sends back what the reader asked for. See mapCast.ts.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
    PhClock, PhMagnifyingGlassMinus, PhQuestion, PhSlidersHorizontal, PhSquaresFour, PhUsers, PhX,
} from '@phosphor-icons/vue'
import CastCharts from '@/components/CastCharts.vue'
import CastDetailCard from '@/components/CastDetailCard.vue'
import CastPeopleList from '@/components/CastPeopleList.vue'
import CastRangeFacts from '@/components/CastRangeFacts.vue'
import CastWhoMenu from '@/components/CastWhoMenu.vue'
import WindowTitleBar from '@/components/WindowTitleBar.vue'
import HoverTip from '@/components/HoverTip.vue'
import { BackendAPI, type BridgeMessage } from '@/bridge/api'
import { CHARTS, CHART_HELP, TIMED_HELP, useCastChartTabs } from '@/composables/useCastChartTabs'
import { failureReporter } from '@/utils/failureReporter'
import { keepOnScreen } from '@/utils/modal'
import {
    clockKey, followCommand, follows, isTimed,
    type CastCommand, type CastPrefs, type CastState, type ChartState, type WhoAction,
} from '@/utils/mapCast'
import { ROADS_SHOWN, loadMapCastView, saveMapCastView } from '@/utils/timelinePrefs'

const state = ref<CastState | null>(null)
const error = ref('')
const query = ref('')
/** Sections the reader folded away, by key. */
const closed = ref(new Set<string>())

const failed = failureReporter(error, 'MapCastApp')

function send(command: CastCommand) {
    BackendAPI.MapCast(command).catch(ex => failed('Could not reach the map', ex))
}

// Each chart has a tab only if the reader ticked it, so the strip stays short; which ones is per machine.
const {
    tab, chart, zooms, zoom, ask, take, unzoom, go, openCharts, shownCharts, chartInfo, toggleChart, pickAt, pickEl, openPick,
} = useCastChartTabs({ state, send, failed })

let stopListening: (() => void) | null = null

/**
 * The map's clock keys work here too, so the story can be stepped from the second screen. Not during a
 * range, where the map ignores them as well, and Space scrolls this list as it always did.
 */
function onKey(e: KeyboardEvent) {
    // Escape backs out of whatever is up: a menu, then one zoom of a time chart.
    if (e.key === 'Escape' && !e.defaultPrevented) {
        if (menu.value || pickAt.value) {
            menu.value = null
            pickAt.value = null
        } else if (!unzoom()) return
        e.preventDefault()
        return
    }
    const key = clockKey(e)
    if (!key || !state.value?.timeOn || state.value.clock.from !== null || menu.value || pickAt.value) return
    e.preventDefault()
    // A button left focused by a click would take the space as a press of its own on the way up.
    if (key === ' ' && e.target instanceof HTMLButtonElement) e.target.blur()
    send({ kind: 'key', key })
}

onMounted(() => {
    stopListening = BackendAPI.onHostMessage((m: BridgeMessage) => {
        if (m?.action !== 'MapCast') return
        if (m.payload?.kind === 'state') state.value = m.payload as CastState
        else if (m.payload?.kind === 'chart') take(m.payload as ChartState)
    })
    window.addEventListener('keydown', onKey)
    // Opened after the map last spoke: ask it to say it again.
    send({ kind: 'hello' })
    void restoreView()
})

onBeforeUnmount(() => {
    stopListening?.()
    window.removeEventListener('keydown', onKey)
})

// ── The search and the folds, kept per timeline ────────────────────────────────

const timelineId = parseInt(new URLSearchParams(location.search).get('timelineId') ?? '0', 10)
let viewTimer = 0
/** Off until the stored view is in, so the empty one it starts with is not saved over it. */
let viewLoaded = false
/** What is stored, so restoring it, or undoing a change within the half second, is not written again. */
let savedView = ''
const viewNow = () => ({ query: query.value, closed: [...closed.value] })

async function restoreView() {
    const view = await loadMapCastView(timelineId)
    savedView = JSON.stringify({ query: view.query, closed: view.closed })
    // Typed into before it arrived: what the reader typed wins.
    if (!query.value) query.value = view.query
    closed.value = new Set([...closed.value, ...view.closed])
    viewLoaded = true
}

watch([query, closed], () => {
    if (!viewLoaded) return
    window.clearTimeout(viewTimer)
    const view = viewNow()
    if (JSON.stringify(view) === savedView) return
    viewTimer = window.setTimeout(() => {
        saveMapCastView(timelineId, view)
            .then(() => { savedView = JSON.stringify(view) })
            .catch(ex => failed('Could not remember the search and folds', ex))
    }, 500)
})

const isFollowed = (id: string) => !!state.value && follows(state.value, id)

// ── The one picked out ─────────────────────────────────────────────────────────

/** Pick someone out on the map, or put the one already picked back among everyone. */
const spot = (id: string | null) => send({ kind: 'spot', id: id && state.value?.spotlight === id ? null : id })
/** Point at someone here and their dot swells on the map. */
const hover = (id: string | null) => send({ kind: 'hover', id })

// ── How the window is laid out ─────────────────────────────────────────────────
// Per machine, like the sidebar widths (see useSideWidth): about the screen, not the story.

const CARD_KEY = 'mapCastCardHeight'
const HELP_KEY = 'mapCastHelpOpen'
/** The card's height, dragged by the strip under it. Null is the default: up to half the window. */
const cardHeight = ref<number | null>(Number(localStorage.getItem(CARD_KEY)) || null)
const cardEl = ref<InstanceType<typeof CastDetailCard> | null>(null)

function resizeCard(e: PointerEvent) {
    const grip = e.currentTarget as HTMLElement
    const card = cardEl.value?.$el as HTMLElement | undefined
    if (!card) return
    grip.setPointerCapture(e.pointerId)
    const top = card.getBoundingClientRect().top
    // The list below keeps room for a few names.
    const max = card.offsetHeight + ((grip.nextElementSibling as HTMLElement | null)?.offsetHeight ?? 0) - 100
    const move = (m: PointerEvent) => { cardHeight.value = Math.round(Math.max(80, Math.min(max, m.clientY - top))) }
    grip.addEventListener('pointermove', move)
    grip.addEventListener('pointerup', () => {
        grip.removeEventListener('pointermove', move)
        localStorage.setItem(CARD_KEY, String(cardHeight.value))
    }, { once: true })
}

function resetCard() {
    cardHeight.value = null
    localStorage.removeItem(CARD_KEY)
}

/** "How to read this" under a chart: opened or folded for every chart at once. */
const helpOpen = ref(localStorage.getItem(HELP_KEY) === '1')
watch(helpOpen, o => localStorage.setItem(HELP_KEY, o ? '1' : '0'))

// ── The right-click menu ────────────────────────────────────────────────────────

const menu = ref<{ x: number; y: number; id: string } | null>(null)
const menuEl = ref<HTMLElement | null>(null)
const menuWho = computed(() => state.value?.cast.find(p => p.id === menu.value?.id) ?? null)

function openMenu(e: MouseEvent, id: string) {
    menu.value = { x: e.clientX, y: e.clientY, id }
    void nextTick(() => menu.value && keepOnScreen(menuEl.value, menu.value))
}

function fromMenu(what: WhoAction | 'toggle' | 'everyone') {
    const who = menuWho.value
    menu.value = null
    if (what === 'everyone') { send({ kind: 'follow', ids: null }); return }
    const s = state.value
    if (!who || !s) return
    if (what === 'toggle') send(followCommand(s, [who.id], !follows(s, who.id)))
    else send({ kind: 'who', what, id: who.id })
}

// ── The map's settings ─────────────────────────────────────────────────────────

function setPref<K extends keyof CastPrefs>(key: K, value: CastPrefs[K]) {
    send({ kind: 'prefs', prefs: { [key]: value } })
}

const valueOf = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value
const ms = (n: number) => n.toFixed(1)
</script>

<template>
    <div class="cast-root">
        <WindowTitleBar title="Who is where" subtitle="Map" />

        <div class="cast-body">
            <p v-if="error" class="cast-flash">
                {{ error }}
                <button class="icon-btn" aria-label="Dismiss" data-tip="Dismiss" @click="error = ''"><PhX :size="11" /></button>
            </p>

            <p v-if="!state" class="side-note">Waiting for the map…</p>
            <p v-else-if="!state.timeOn" class="side-note">The map's clock is off. Turn on Time to see who is where.</p>

            <template v-else>
                <p class="cast-clock" data-tip="The map's clock"><PhClock :size="13" /> {{ state.clock.text }}</p>

                <div class="cast-tabs" role="tablist">
                    <button role="tab" :aria-selected="tab === 'people'" :class="{ on: tab === 'people' }" @click="tab = 'people'">
                        <PhUsers :size="16" /> People
                    </button>
                    <button
                        v-for="c in shownCharts"
                        :key="c.id"
                        role="tab"
                        :aria-selected="tab === c.id"
                        :aria-label="c.label"
                        :class="{ on: tab === c.id }"
                        :data-tip="`${c.label} — ${c.about}`"
                        @click="tab = c.id"
                    >
                        <component :is="c.icon" :size="18" />
                    </button>
                    <button class="tab-pick" data-tip="Pick which charts have a tab" :aria-expanded="!!pickAt" @click="openPick">
                        <PhSquaresFour :size="15" /> Charts
                    </button>
                </div>

                <template v-if="tab === 'people'">
                <CastRangeFacts v-if="state.facts" :facts="state.facts" />

                <CastDetailCard
                    v-if="state.detail"
                    ref="cardEl"
                    :style="cardHeight ? { height: `${cardHeight}px`, maxHeight: 'none' } : undefined"
                    :detail="state.detail"
                    :clock="state.clock"
                    :hover="state.hover"
                    @spot="spot"
                    @hover="hover"
                    @clock="at => send({ kind: 'clock', at })"
                />
                <!-- Between the card and the list, so the reader decides which gets the room. -->
                <div
                    v-if="state.detail"
                    class="card-grip"
                    data-tip="Drag to resize — double-click for the default"
                    @pointerdown.prevent="resizeCard"
                    @dblclick="resetCard"
                />

                <CastPeopleList
                    v-model:query="query"
                    v-model:closed="closed"
                    :state="state"
                    @send="send"
                    @spot="spot"
                    @hover="hover"
                    @menu="openMenu"
                />
                </template>

                <!-- The chart whose tab is up, over the people followed: the range if one is open, else the whole story. -->
                <section v-else-if="chartInfo" class="side-block chart-block">
                    <header class="side-head">
                        <component :is="chartInfo.icon" :size="14" /> {{ chartInfo.label }}
                        <button
                            v-if="zoom && isTimed(chartInfo.id)"
                            class="icon-btn chart-scope zoom-out"
                            :data-tip="zooms.length > 1
                                ? 'Back one step, to the stretch zoomed into before (Escape)'
                                : `Back to ${state.clock.from !== null ? 'the whole range' : 'the whole story'} (Escape)`"
                            @click="zooms.pop()"
                        >
                            <PhMagnifyingGlassMinus :size="12" /> Zoom out
                        </button>
                        <span v-else class="chart-scope">{{ state.clock.from !== null ? 'This range' : 'The whole story' }}</span>
                    </header>
                    <CastCharts
                        :chart="chart"
                        :state="state"
                        :zoomed="!!zoom"
                        @send="send"
                        @ask="ask"
                        @go="go"
                        @zoom="zooms.push($event)"
                        @menu="openMenu"
                    />
                    <details class="chart-help" :open="helpOpen" @toggle="helpOpen = ($event.target as HTMLDetailsElement).open">
                        <summary><PhQuestion :size="13" /> How to read this</summary>
                        <p>{{ CHART_HELP[chartInfo.id].how }}</p>
                        <p v-if="isTimed(chartInfo.id)">{{ TIMED_HELP }}</p>
                        <p class="help-eg"><span>Example</span> {{ CHART_HELP[chartInfo.id].eg }}</p>
                    </details>
                </section>
            </template>
        </div>

        <!-- The map's own settings: set here, they reach the open map at once and are kept per timeline. -->
        <details v-if="state" class="cast-settings">
            <summary><PhSlidersHorizontal :size="13" /> Map settings</summary>
            <label class="set-row" data-tip="How people get from one place to the next on the map">
                <span>Movement</span>
                <select :value="state.prefs.movement" @change="setPref('movement', valueOf($event) as CastPrefs['movement'])">
                    <option value="glide">Glide</option>
                    <option value="trail">Dashed trail</option>
                    <option value="flow">Flowing trail</option>
                    <option value="comet">Comet</option>
                </select>
            </label>
            <label v-if="state.prefs.movement !== 'glide'" class="set-row" data-tip="How far back the trail reaches, as a share of the whole story">
                <span>Trail length (%)</span>
                <input
                    type="number"
                    min="0"
                    max="100"
                    step="5"
                    :value="state.prefs.trail"
                    @change="setPref('trail', Number(valueOf($event)))"
                />
            </label>
            <label class="set-row" data-tip="How much of a journey across several maps is flown">
                <span>Flight</span>
                <select :value="state.prefs.flight" @change="setPref('flight', valueOf($event) as CastPrefs['flight'])">
                    <option value="full">Every level</option>
                    <option value="ends">Ends only</option>
                    <option value="cut">Arrive</option>
                </select>
            </label>
            <label class="set-row" data-tip="Dissolve into the map behind a place while the view flies into it; off cuts instead">
                <span>Descent fade</span>
                <input type="checkbox" :checked="state.prefs.fade" @change="setPref('fade', ($event.target as HTMLInputElement).checked)" />
            </label>
            <label class="set-row" data-tip="In a date range, how many of the busiest roads are drawn in full; the rest are faint">
                <span>Roads shown</span>
                <select :value="state.prefs.roads" @change="setPref('roads', Number(valueOf($event)))">
                    <option v-for="n in ROADS_SHOWN" :key="n" :value="n">{{ n ? `Busiest ${n}` : 'All' }}</option>
                </select>
            </label>
            <label class="set-row" data-tip="In a date range, what the soft disc at each place measures">
                <span>Places show</span>
                <select :value="state.prefs.places" @change="setPref('places', valueOf($event) as CastPrefs['places'])">
                    <option value="time">Time spent</option>
                    <option value="flow">Arrivals vs departures</option>
                </select>
            </label>
            <!-- Debug builds only: what the last frame of a drag cost, to find what is slow. -->
            <p v-if="state.timing" class="side-note timing">
                frame {{ ms(state.timing.frame) }} ms · summary {{ ms(state.timing.sum) }} ms ·
                build {{ ms(state.timing.draw) }} ms · paint {{ ms(state.timing.paint) }} ms
            </p>
        </details>

        <div v-if="menu && menuWho" ref="menuEl" class="map-menu" :style="{ left: `${menu.x}px`, top: `${menu.y}px` }">
            <CastWhoMenu
                :name="menuWho.name"
                :colour="menuWho.colour"
                :followed="isFollowed(menuWho.id)"
                :following="!!state?.following"
                :can-prev="!!menuWho.prev"
                :can-next="!!menuWho.next"
                @pick="fromMenu"
            />
        </div>

        <!-- Ticking one gives it a tab; it stays open for ticking several. -->
        <div v-if="pickAt" ref="pickEl" class="map-menu" :style="{ left: `${pickAt.x}px`, top: `${pickAt.y}px` }">
            <p class="menu-title"><PhSquaresFour :size="14" /> Charts with a tab</p>
            <label v-for="c in CHARTS" :key="c.id" :data-tip="c.about">
                <input type="checkbox" :checked="openCharts.includes(c.id)" @change="toggleChart(c.id)" />
                <component :is="c.icon" :size="14" /> {{ c.label }}
            </label>
        </div>
        <div
            v-if="menu || pickAt"
            class="map-menu-backdrop"
            @click="menu = null; pickAt = null"
            @contextmenu.prevent="menu = null; pickAt = null"
        />

        <HoverTip />
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/mapShared';
@use '@/styles/castShared';

// The same look as the map's sidebar it came out of, so the two read as one thing on two screens.
.cast-root {
    display: flex;
    flex-direction: column;
    height: 100vh;
    background: var(--app-surface, #0c1524);
    color: var(--app-text, #e2e8f0);
    overflow: hidden;
}

.cast-body {
    flex: 1;
    min-height: 0;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.cast-flash {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    padding: 5px 8px;
    border: 1px solid #7f1d1d;
    border-radius: var(--app-radius-sm, 4px);
    background: #7f1d1d33;
    color: #fca5a5;
    font-size: 0.75rem;

    .icon-btn { margin-left: auto; }
}

// Sits in the gap between the card and the list, so it costs no room.
.card-grip {
    flex: 0 0 6px;
    margin: -10px 0;
    border-radius: 3px;
    cursor: row-resize;
    touch-action: none;
    transition: background 0.12s ease;

    &:hover, &:active { background: var(--app-accent, #6366f1); }
}

.cast-clock {
    display: flex;
    align-items: center;
    gap: 5px;
    margin: 0;
    font-size: 0.8rem;
    color: #fbbf24;
}

// People and up to nine chart icons: in a window narrower than they are, the strip scrolls.
.cast-tabs {
    display: flex;
    flex-shrink: 0;
    gap: 1px;
    border-bottom: 1px solid var(--app-border, #2d3a56);
    overflow-x: auto;
    scrollbar-width: none;

    button {
        display: flex;
        flex-shrink: 0;
        align-items: center;
        gap: 5px;
        padding: 5px 9px;
        border: none;
        border-bottom: 2px solid transparent;
        background: none;
        color: var(--app-text-muted, #94a3b8);
        font: inherit;
        font-size: 0.76rem;
        cursor: pointer;

        &:hover { color: var(--app-text, #e2e8f0); }
        &.on { color: var(--app-text, #e2e8f0); border-bottom-color: var(--app-accent, #6366f1); }
    }

    // Not a tab but what changes the tabs, so it looks like a button: outlined in the accent, filled while open.
    .tab-pick {
        align-self: center;
        margin: 0 2px 0 auto;
        padding: 3px 9px;
        border: 1px solid var(--app-accent, #6366f1);
        border-radius: var(--app-radius-sm, 4px);
        color: var(--app-accent-hover, #818cf8);

        &:hover, &[aria-expanded="true"] { background: rgb(99 102 241 / 0.2); color: var(--app-text, #e2e8f0); }
    }
}

.chart-block { flex: 1 1 auto; }

.chart-scope { margin-left: auto; text-transform: none; letter-spacing: 0; }

.zoom-out {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 0;
    font: inherit;
    color: var(--app-accent-hover, #818cf8);

    &:hover { color: var(--app-text, #e2e8f0); }
}

// A fold's heading, under the chart and at the foot of the window alike.
.chart-help summary, .cast-settings summary {
    display: flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    color: var(--app-text-dim, #64748b);
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;

    &:hover { color: var(--app-text, #e2e8f0); }
}

// Under the chart; opened, it takes its room from the chart, and scrolls past a point.
.chart-help {
    flex: 0 0 auto;
    max-height: 40vh;
    overflow-y: auto;
    padding-top: 6px;
    border-top: 1px solid var(--app-border, #2d3a56);
    font-size: 0.76rem;
    line-height: 1.4;
    color: var(--app-text-muted, #94a3b8);

    &[open] summary { margin-bottom: 5px; }
    p { margin: 0 0 5px; }

    .help-eg span {
        margin-right: 4px;
        font-size: 0.66rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--app-text-dim, #64748b);
    }
}

.cast-settings {
    flex-shrink: 0;
    padding: 6px 10px 8px;
    border-top: 1px solid var(--app-border, #2d3a56);
    font-size: 0.76rem;

    &[open] summary { margin-bottom: 6px; }

    .timing { margin-top: 6px; font-style: normal; font-variant-numeric: tabular-nums; }
}

.set-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2px 0;

    span { flex: 1; color: var(--app-text-muted, #94a3b8); }

    select, input[type='number'] {
        width: 150px;
        padding: 2px 4px;
        border: 1px solid var(--app-border, #2d3a56);
        border-radius: var(--app-radius-sm, 4px);
        background: var(--app-bg, #0f172a);
        color: var(--app-text, #e2e8f0);
        font: inherit;
        font-size: 0.74rem;
    }

    input[type='checkbox'] { accent-color: var(--app-accent, #6366f1); margin: 0; }
}

</style>
