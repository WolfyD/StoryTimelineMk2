<script setup lang="ts">
// Arrange the sidebar: one list in the sidebar's own order, Timeline and Filter fixed at its head,
// Help and Settings at its foot, the pins between them with the empty stretch as a row of its own
// — so a drop past the last top pin lands in the bottom group, the way it will on the sidebar. Rows
// are dragged; the arrows stay as the keyboard's way, quiet until a row is hovered. Every change is
// saved as it is made; Close is the only button.
import { computed, ref, type Component } from 'vue'
import { PhArrowDown, PhArrowUp, PhDotsSixVertical, PhFunnel, PhGear, PhPushPin, PhQuestion, PhRuler, PhX } from '@phosphor-icons/vue'
import { useTimelineStore } from '@/stores/timelineStore'
import { TIMELINE_COMMANDS, commandById, type TimelineCommand } from '@/utils/timelineCommands'
import { isPinned, movedPin, placedPin, withPin } from '@/utils/railPins'
import BaseModal from './BaseModal.vue'

const emit = defineEmits<{ close: [] }>()
const store = useTimelineStore()

const known = (ids: string[]) => ids.map(id => commandById.get(id)).filter((c): c is TimelineCommand => !!c)
const top = computed(() => known(store.railPins.top))
const bottom = computed(() => known(store.railPins.bottom))
const unpinned = computed(() => TIMELINE_COMMANDS.filter(c => !isPinned(store.railPins, c.id)))

// Written from what is shown, so an id the catalogue does not know cannot swallow a move; it is gone after the first change.
const shown = () => ({ top: top.value.map(c => c.id), bottom: bottom.value.map(c => c.id) })
const move = (id: string, dir: -1 | 1) => { store.setRailPins(movedPin(shown(), id, dir)) }
const pin = (id: string, on: boolean) => { store.setRailPins(withPin(shown(), id, on)) }

// Only the two true ends are stuck: with no top pins, the first bottom pin can still go up across the stretch.
const first = computed(() => top.value[0]?.id)
const last = computed(() => bottom.value.at(-1)?.id)

// ── The list as rows, each with the index a drop on it means in the pins' one list ───────────────
// (top pins, the empty stretch, bottom pins). The fixed ends take a drop too: under Filter is the
// head of the top group, on Help or Settings the foot of the bottom one.
interface Row { key: string; label: string; icon: Component | null; at: number; fixed?: 'top' | 'bottom'; cmd?: TimelineCommand }
const name = (c: TimelineCommand) => c.menuLabel.replace(/…$/, '')
const rows = computed<Row[]>(() => {
    const t = top.value, b = bottom.value
    const end = t.length + 1 + b.length
    return [
        { key: 'Timeline', label: 'Timeline', icon: PhRuler, at: 0, fixed: 'top' },
        { key: 'Filter', label: 'Filter', icon: PhFunnel, at: 0, fixed: 'top' },
        ...t.map((c, i) => ({ key: c.id, label: name(c), icon: c.icon, at: i, cmd: c })),
        { key: 'gap', label: 'the empty stretch', icon: null, at: t.length },
        ...b.map((c, i) => ({ key: c.id, label: name(c), icon: c.icon, at: t.length + 1 + i, cmd: c })),
        { key: 'Help', label: 'Help', icon: PhQuestion, at: end, fixed: 'bottom' },
        { key: 'Settings', label: 'Settings', icon: PhGear, at: end, fixed: 'bottom' },
    ]
})

// ── Drag ─────────────────────────────────────────────────────────────────────────────────────────
// The dragged id lives here, not in dataTransfer: nothing else accepts these drops, and the test
// runner's events carry no dataTransfer at all.
const dragging = ref<string | null>(null)
const over = ref<string | null>(null)
const from = computed(() => dragging.value ? [...shown().top, null, ...shown().bottom].indexOf(dragging.value) : -1)

function dragStart(e: DragEvent, id: string) {
    dragging.value = id
    if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id) }
}
function dragEnd() { dragging.value = null; over.value = null }

// Where the line goes on the hovered row: a pin dragged down lands after it, one dragged up — or in
// from the ⋯-only list — takes its place.
const side = (r: Row) => r.fixed === 'top' ? 'after' : r.fixed === 'bottom' ? 'before' : from.value >= 0 && from.value < r.at ? 'after' : 'before'
const dropClass = (r: Row) => over.value === r.key && dragging.value && dragging.value !== r.key ? `drop--${side(r)}` : ''

function drop(r: Row) {
    if (dragging.value) store.setRailPins(placedPin(shown(), dragging.value, r.at))
    dragEnd()
}
function dropOff() {
    if (dragging.value) pin(dragging.value, false)
    dragEnd()
}
</script>

<template>
    <BaseModal title="Arrange the sidebar" width="min(440px, 92vw)" max-height="88vh" @close="emit('close')">
        <div class="as-body">
            <p class="hint">
                What you pin from the <b>⋯</b> menu sits on the sidebar, in this order. Drag a row to where it should
                go — past the empty stretch it changes ends — or into the list below to take it off. Everything stays in <b>⋯</b> too.
            </p>

            <ul class="rail" aria-label="The sidebar" @dragleave="over = null">
                <li
                    v-for="r in rows" :key="r.key"
                    class="row" :class="[dropClass(r), { 'row--fixed': r.fixed, 'row--gap': r.key === 'gap', 'row--dragging': dragging === r.key }]"
                    :data-pin="r.cmd?.id" :draggable="!!r.cmd"
                    @dragstart="r.cmd && dragStart($event, r.cmd.id)" @dragend="dragEnd"
                    @dragover.prevent="over = r.key" @drop.prevent="drop(r)"
                >
                    <PhDotsSixVertical v-if="r.cmd" class="grip" :size="16" />
                    <component v-if="r.icon" :is="r.icon" :size="16" />
                    <span class="name">{{ r.label }}</span>
                    <template v-if="r.cmd">
                        <button class="btn btn--ghost btn--icon btn--sm" type="button" aria-label="Move up" data-tip="Move up" :disabled="r.cmd.id === first" @click="move(r.cmd.id, -1)"><PhArrowUp :size="14" /></button>
                        <button class="btn btn--ghost btn--icon btn--sm" type="button" aria-label="Move down" data-tip="Move down" :disabled="r.cmd.id === last" @click="move(r.cmd.id, 1)"><PhArrowDown :size="14" /></button>
                        <button class="btn btn--ghost btn--icon btn--sm" type="button" aria-label="Unpin" data-tip="Unpin — it stays in the ⋯ menu" @click="pin(r.cmd.id, false)"><PhX :size="14" /></button>
                    </template>
                </li>
            </ul>

            <template v-if="unpinned.length || dragging">
                <h3>Only in the ⋯ menu</h3>
                <ul
                    class="rail" :class="{ 'rail--catch': dragging && isPinned(store.railPins, dragging) }" aria-label="Only in the ⋯ menu"
                    @dragover.prevent @drop.prevent="dropOff"
                >
                    <li
                        v-for="c in unpinned" :key="c.id" class="row" :class="{ 'row--dragging': dragging === c.id }" :data-unpinned="c.id"
                        draggable="true" @dragstart="dragStart($event, c.id)" @dragend="dragEnd"
                    >
                        <PhDotsSixVertical class="grip" :size="16" />
                        <component :is="c.icon" :size="16" />
                        <span class="name">{{ name(c) }}</span>
                        <button class="btn btn--sm" type="button" @click="pin(c.id, true)"><PhPushPin :size="14" /> Pin</button>
                    </li>
                    <li v-if="!unpinned.length" class="row row--gap"><span class="name">drop here to unpin</span></li>
                </ul>
            </template>
        </div>
        <template #footer>
            <button class="btn btn--ghost" data-cancel @click="emit('close')">Close</button>
        </template>
    </BaseModal>
</template>

<style scoped lang="scss">
.as-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px 20px;
    font-size: var(--fs-md);
    overflow-y: auto;
}

.hint { margin: 0; color: var(--app-text-muted); line-height: 1.45; }
.hint b { font-weight: 600; color: var(--app-text); }
h3 { margin: 4px 0 -6px; font-size: var(--fs-sm); font-weight: 600; color: var(--app-text-muted); }

.rail {
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-sm);
    transition: border-color 0.12s ease, background-color 0.12s ease;

    // A pinned row is over the ⋯-only list: letting go here unpins it.
    &--catch { border-color: var(--app-accent); background: color-mix(in srgb, var(--app-accent) 8%, transparent); }
}

.row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 34px;
    padding: 2px 4px 2px 6px;

    & + & { border-top: 1px solid var(--app-border); }
    > svg { flex-shrink: 0; color: var(--app-text-muted); }
    .btn { flex-shrink: 0; }
    &[draggable='true'] { cursor: grab; }
    &[draggable='true']:active { cursor: grabbing; }

    // The arrows and Unpin are the keyboard's way; the mouse drags, so they wait for a hover.
    .btn--icon { opacity: 0; transition: opacity 0.12s ease; }
    &:hover .btn--icon, &:focus-within .btn--icon { opacity: 1; }

    // Always there, not yours to move.
    &--fixed { padding-left: 30px; color: var(--app-text-muted); background: color-mix(in srgb, var(--app-text) 4%, transparent); }
    // Where the sidebar's room goes when there is more of it than pins.
    &--gap { color: var(--app-text-dim); font-style: italic; justify-content: center; background: repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in srgb, var(--app-text) 4%, transparent) 6px 12px); }
    &--dragging { opacity: 0.4; }
}

// The line a drop would land on, drawn over the row's edge so the list does not jump about.
.drop--before::before, .drop--after::before {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    height: 2px;
    background: var(--app-accent);
    pointer-events: none;
}
.drop--before::before { top: -1px; }
.drop--after::before { bottom: -1px; }

.grip { color: var(--app-text-dim) !important; }
.name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
