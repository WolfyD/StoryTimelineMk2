<script setup lang="ts">
/**
 * Who is on the map, in its cast window: a box puts each of them on the map, a name picks them out, and
 * the map's groups fold away. The search and the folds are the page's, kept per timeline (MapCastApp):
 * this list is gone while a chart's tab is up, and they must not go with it.
 */
import { computed, nextTick, ref, watch } from 'vue'
import {
    PhArrowCounterClockwise, PhArrowsInLineVertical, PhArrowsOutLineVertical, PhCaretRight, PhFootprints,
    PhMagnifyingGlass, PhPencilSimple, PhUserFocus, PhX,
} from '@phosphor-icons/vue'
import { reveal } from '@/utils/modal'
import { followCommand, follows, listSections, type CastCommand, type CastGrouping, type CastPerson, type CastState } from '@/utils/mapCast'
import { HEX } from '@/utils/timelinePrefs'

const p = defineProps<{ state: CastState }>()
const emit = defineEmits<{ send: [command: CastCommand]; spot: [id: string]; hover: [id: string | null]; menu: [e: MouseEvent, id: string] }>()
const query = defineModel<string>('query', { required: true })
/** Sections the reader folded away, by key. */
const closed = defineModel<Set<string>>('closed', { required: true })

const send = (command: CastCommand) => emit('send', command)
const followCount = computed(() => p.state.following?.length ?? p.state.cast.length)
const isFollowed = (id: string) => follows(p.state, id)

const sections = computed(() => listSections(p.state, query.value))
const visible = (s: { key: string; label: string; members: CastPerson[] }) =>
    s.label && closed.value.has(s.key) ? [] : s.members

function toggleClosed(key: string) {
    const next = new Set(closed.value)
    if (!next.delete(key)) next.add(key)
    closed.value = next
}

const groupKeys = computed(() => sections.value.filter(s => s.label).map(s => s.key))
const allFolded = computed(() => groupKeys.value.length > 0 && groupKeys.value.every(k => closed.value.has(k)))
/** Any group open folds them all; all folded opens them all. Groups of another grouping keep theirs. */
function foldAll() {
    const keys = new Set(groupKeys.value)
    closed.value = allFolded.value
        ? new Set([...closed.value].filter(k => !keys.has(k)))
        : new Set([...closed.value, ...keys])
}

let paint: CanvasRenderingContext2D | null | undefined
/**
 * What a colour picker can open on: it takes #rrggbb only, and a group's own hue is an hsl(). A canvas
 * reads any CSS colour back as #rrggbb.
 */
function pickerHex(colour: string): string {
    paint ??= document.createElement('canvas').getContext('2d')
    if (!paint) return HEX.test(colour) ? colour : '#94a3b8'
    paint.fillStyle = '#94a3b8'
    paint.fillStyle = colour
    return String(paint.fillStyle)
}

const follow = (ids: string[], on: boolean) => send(followCommand(p.state, ids, on))

function groupState(members: CastPerson[]): 'all' | 'some' | 'none' {
    const on = members.filter(p => isFollowed(p.id)).length
    return on === members.length ? 'all' : on ? 'some' : 'none'
}

function setGrouping(e: Event) {
    send({ kind: 'group', grouping: (e.target as HTMLSelectElement).value as CastGrouping })
}

const listEl = ref<HTMLElement | null>(null)
// Someone clicked on the map: bring their name into view here.
watch(() => p.state.spotlight, id => {
    if (id) void nextTick(() => reveal(listEl.value, listEl.value?.querySelector(`[data-who="${CSS.escape(id)}"]`)))
})

const valueOf = (e: Event) => (e.target as HTMLInputElement).value
</script>

<template>
    <section class="side-block cast-block">
        <header class="side-head"><PhFootprints :size="14" /> Who is on the map</header>

        <p v-if="!state.cast.length" class="side-note">Nobody in this timeline has been anywhere yet.</p>
        <template v-else>
            <!-- Opened from one character's timeline: the list is already only who they meet. -->
            <p v-if="state.focus" class="cast-focus">
                <PhUserFocus :size="13" />
                <span class="focus-name">Around {{ state.focus.name || 'that character' }}</span>
                <button class="icon-btn" aria-label="Show everyone on this timeline" data-tip="Show everyone on this timeline" @click="send({ kind: 'unfocus' })">
                    <PhX :size="11" />
                </button>
            </p>

            <div class="search-row">
                <PhMagnifyingGlass :size="13" class="search-icon" />
                <input v-model="query" placeholder="Find someone…" />
                <button v-if="query" class="icon-btn" aria-label="Clear" data-tip="Clear" @click="query = ''">
                    <PhX :size="12" />
                </button>
            </div>

            <div class="cast-tools">
                <button class="chip" data-tip="Show everyone" @click="send({ kind: 'follow', ids: null })">All</button>
                <button class="chip" data-tip="Show nobody" @click="send({ kind: 'follow', ids: [] })">None</button>
                <select :value="state.grouping" class="cast-pick" aria-label="How the list is cut up" data-tip="How the list is cut up" @change="setGrouping">
                    <option value="none">Flat list</option>
                    <option value="moving">By who is moving</option>
                    <option value="family">By family</option>
                    <option value="faction">By faction</option>
                </select>
            </div>

            <!-- Above the carets it works on. -->
            <div class="list-head">
                <button
                    v-if="state.grouping !== 'none'"
                    class="chip"
                    :data-tip="allFolded ? 'Open every group' : 'Fold every group'"
                    @click="foldAll"
                >
                    <PhArrowsOutLineVertical v-if="allFolded" :size="12" />
                    <PhArrowsInLineVertical v-else :size="12" />
                    {{ allFolded ? 'Open all' : 'Fold all' }}
                </button>
                <p class="side-note">{{ followCount }} of {{ state.cast.length }} on the map</p>
            </div>

            <ul ref="listEl" class="cast-list">
                <template v-for="group in sections" :key="group.key">
                    <li v-if="group.label" class="cast-group-head">
                        <button
                            class="icon-btn twisty"
                            :aria-label="closed.has(group.key) ? 'Show them' : 'Hide them'"
                            :data-tip="closed.has(group.key) ? 'Show them' : 'Hide them'"
                            @click="toggleClosed(group.key)"
                        >
                            <PhCaretRight :size="11" :class="{ open: !closed.has(group.key) }" />
                        </button>
                        <input
                            type="checkbox"
                            :checked="groupState(group.members) === 'all'"
                            :indeterminate="groupState(group.members) === 'some'"
                            :aria-label="`Show all of ${group.label}`"
                            :data-tip="`Show all of ${group.label}`"
                            @change="follow(group.members.map(p => p.id), groupState(group.members) !== 'all')"
                        />
                        <span v-if="group.colour" class="place-dot" :style="{ background: group.colour }" />
                        <span class="group-name">{{ group.label }}</span>
                        <template v-if="group.colour">
                            <!-- The picker itself, unseen over the pencil, so it opens where it was clicked. -->
                            <label class="icon-btn colour-btn" :data-tip="`Colour ${group.label} on the map and in the relations window`">
                                <PhPencilSimple :size="11" />
                                <input
                                    type="color"
                                    :aria-label="`Colour ${group.label} on the map and in the relations window`"
                                    :value="pickerHex(group.colour)"
                                    @change="send({ kind: 'colour', group: group.label, colour: valueOf($event) })"
                                />
                            </label>
                            <button
                                v-if="group.own"
                                class="icon-btn"
                                :aria-label="`Give ${group.label} back its own colour`"
                                :data-tip="`Give ${group.label} back its own colour`"
                                @click="send({ kind: 'colour', group: group.label, colour: null })"
                            >
                                <PhArrowCounterClockwise :size="11" />
                            </button>
                        </template>
                        <span class="pin-count">{{ group.members.length }}</span>
                    </li>
                    <!-- The box puts them on the map; the name picks them out. -->
                    <li
                        v-for="who in visible(group)"
                        :key="who.id"
                        class="cast-row"
                        :class="{ nested: !!group.label, on: state.spotlight === who.id, hot: state.hover === who.id }"
                        :data-who="who.id"
                        @contextmenu.prevent="emit('menu', $event, who.id)"
                        @mouseenter="emit('hover', who.id)"
                        @mouseleave="emit('hover', null)"
                    >
                        <input
                            type="checkbox"
                            :aria-label="isFollowed(who.id) ? 'Take them off the map' : 'Show them on the map'"
                            :data-tip="isFollowed(who.id) ? 'Take them off the map' : 'Show them on the map'"
                            :checked="isFollowed(who.id)"
                            @change="follow([who.id], !isFollowed(who.id))"
                        />
                        <!-- The second click of a double-click is not a second toggle. -->
                        <button
                            class="who"
                            :data-tip="state.spotlight === who.id
                                ? 'Put them back among everyone — double-click to go to them'
                                : 'Pick them out on the map — double-click to go to them'"
                            @click="$event.detail < 2 && emit('spot', who.id)"
                            @dblclick="send({ kind: 'fly', id: who.id })"
                        >
                            <span class="place-dot" :style="{ background: who.colour }" />
                            {{ who.name }}
                        </button>
                    </li>
                </template>
                <li v-if="!sections.length" class="side-note">Nobody by that name.</li>
            </ul>
        </template>
    </section>
</template>

<style scoped lang="scss">
@use '@/styles/mapShared';
@use '@/styles/castShared';

// A zero basis: the list takes what the card leaves. Sized by its content it shared every drag
// with the card, which then moved half as far as the pointer.
.cast-block {
    flex: 1 1 0;

    .cast-list { flex: 1 1 auto; min-height: 0; }
}

.cast-list {
    list-style: none;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    position: relative;
}

.cast-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 4px 0 2px;
    border-radius: var(--app-radius-sm, 4px);
    font-size: 0.8rem;
    color: var(--app-text, #e2e8f0);

    input { accent-color: var(--app-accent, #6366f1); margin: 0; cursor: pointer; }
    &.nested { padding-left: 15px; }
    // Pointed at here or on the map.
    &.hot { background: color-mix(in srgb, var(--app-accent, #6366f1) 14%, transparent); }

    .who {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 2px 0;
        border: none;
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;

        &:hover { color: var(--app-accent, #6366f1); }
    }

    &.on .who { color: var(--app-accent-hover, #818cf8); font-weight: 600; }
}

.cast-tools {
    display: flex;
    align-items: center;
    gap: 4px;

    .cast-pick {
        flex: 1;
        min-width: 0;
        padding: 2px 4px;
        border: 1px solid var(--app-border, #2d3a56);
        border-radius: var(--app-radius-sm, 4px);
        background: var(--app-bg, #0f172a);
        color: var(--app-text, #e2e8f0);
        font: inherit;
        font-size: 0.72rem;
    }
}

.cast-focus {
    display: flex;
    align-items: center;
    gap: 5px;
    margin: 0;
    font-size: 0.74rem;
    color: var(--app-accent, #818cf8);

    .focus-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}

.cast-group-head {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 5px 0 1px;
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--app-text-dim, #64748b);
    user-select: none;

    input { accent-color: var(--app-accent, #6366f1); margin: 0; flex-shrink: 0; }

    .group-name {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .colour-btn {
        position: relative;
        display: inline-flex;

        input { position: absolute; inset: 0; width: 100%; height: 100%; padding: 0; border: 0; opacity: 0; cursor: pointer; }
    }
}

.list-head {
    display: flex;
    align-items: center;
    gap: 6px;
}
</style>
