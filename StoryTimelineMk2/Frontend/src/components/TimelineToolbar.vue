<script setup lang="ts">
// The timeline window's header: the title, the way back out of Reading view, and ⋯ — where every
// command has a row and a pin, so the user decides what goes on the sidebar. The everyday buttons
// (Search, New item) live on the status bar. It only says what was asked for (`run`); the page
// carries it out, through the same table the keyboard uses, so a button and its key can never drift
// apart.
import { computed } from 'vue'
import { PhBookOpenText, PhDotsThreeOutline, PhPushPin, PhSidebarSimple, PhX } from '@phosphor-icons/vue'
import { useTimelineStore } from '@/stores/timelineStore'
import { keyHint } from '@/utils/shortcuts'
import { useMenu } from '@/utils/modal'
import { TIMELINE_COMMANDS, commandShown, type TimelineCommand } from '@/utils/timelineCommands'
import { isPinned, withPin } from '@/utils/railPins'

const props = defineProps<{
    /** What is up or on right now — a window, a dialog, a panel: 'search', 'yearCalendar', 'panels', 'miniMode', … */
    openTools: ReadonlySet<string>
}>()
const emit = defineEmits<{ run: [id: string] }>()
const store = useTimelineStore()

const hint = (id: string) => keyHint('timeline', id)
const tip = (label: string, id: string) => hint(id) ? `${label} (${hint(id)})` : label

// Toolbar Title (timeline settings): 0 the title large with the author under it, 1 the title alone
// on a slim bar, 2 no title — the bar keeps ⋯.
const mode = computed(() => (['full', 'compact', 'hidden'] as const)[store.settings?.HeaderMode ?? 0] ?? 'full')

// ── ⋯ menu: the catalogue in its three groups, then the sidebar itself ─────────────────────────
const groups = computed(() => {
    const shown = TIMELINE_COMMANDS.filter(c => commandShown(c, store))
    return (['windows', 'views', 'everyItem'] as const).map(g => shown.filter(c => c.group === g)).filter(g => g.length)
})
const checked = (c: TimelineCommand) => c.toggle ? props.openTools.has(c.id) : undefined
const pinned = (id: string) => isPinned(store.railPins, id)
// The menu stays open: pinning two or three in a row is the usual case.
const togglePin = (id: string) => { store.setRailPins(withPin(store.railPins, id, !pinned(id))) }

// Right-aligned under ⋯.
const { open: menuOpen, at: menuAt, trigger: moreBtn, menu: menuEl, show: openMenu, hide: closeMenu, toggle: toggleMenu, onKeydown: onMenuKey }
    = useMenu((r, m) => ({ x: r.right - m.offsetWidth, y: r.bottom + 4 }))

function pick(id: string) {
    closeMenu(true)
    emit('run', id)
}

defineExpose({ openMenu })
</script>

<template>
    <header id="timeline-header" class="tb" :class="`tb--${mode}`">
        <div class="tb-title">
            <template v-if="mode !== 'hidden'">
                <h1>{{ store.title }}</h1>
                <h2 v-if="mode === 'full' && store.author">{{ store.author }}</h2>
            </template>
            <span
                v-if="store.readOnly" class="tb-mode"
                :data-tip="store.characterFocus ? 'One character\'s timeline. Edit items in the main window.' : 'Opened for reference. Nothing here can be changed.'"
            >{{ store.characterFocus?.Name ?? 'Read only' }}</span>
        </div>

        <div class="tb-actions">
            <!-- Reading view is left the way it was entered: the one toggle that earns a place on the bar while it is on. -->
            <button
                v-if="openTools.has('miniMode')" class="btn btn--ghost tb-btn tb-btn--reading on" type="button"
                :data-tip="tip('Back to the full timeline', 'miniMode')" @click="emit('run', 'miniMode')"
            >
                <PhBookOpenText :size="16" />
                <span class="tb-label">Reading view</span>
                <PhX :size="12" />
            </button>

            <button
                ref="moreBtn" class="btn btn--ghost btn--icon tb-more" :class="{ on: menuOpen }" type="button"
                aria-label="More" aria-haspopup="menu" :aria-expanded="menuOpen"
                :data-tip="tip('More', 'actionsMenu')"
                @click="toggleMenu"
            >
                <PhDotsThreeOutline :size="18" weight="fill" />
            </button>
        </div>

        <span v-if="store.currentProject?.Color" class="tb-colour" :style="{ background: store.currentProject.Color }" />

        <Teleport to="body">
            <div
                v-if="menuOpen" ref="menuEl" class="popmenu tb-menu" role="menu" aria-label="More"
                :style="{ left: menuAt.x + 'px', top: menuAt.y + 'px' }"
                @keydown="onMenuKey"
            >
                <template v-for="(group, g) in groups" :key="g">
                    <div v-if="g" class="popmenu-sep" role="separator" />
                    <!-- The pin is a sibling, not a child: a button cannot hold a button, and the menu's
                         arrow keys walk only the rows. -->
                    <div v-for="c in group" :key="c.id" class="tb-row">
                        <button
                            class="popmenu-item" :data-cmd="c.id" type="button" tabindex="-1"
                            :role="c.toggle ? 'menuitemcheckbox' : 'menuitem'"
                            :aria-checked="checked(c)"
                            @click="pick(c.id)"
                        >
                            <component :is="c.icon" :size="15" :weight="checked(c) ? 'fill' : 'regular'" />
                            <span>{{ c.menuLabel }}</span>
                            <span class="kbd">{{ hint(c.id) }}</span>
                        </button>
                        <button
                            class="tb-pin" :class="{ on: pinned(c.id) }" type="button" tabindex="-1"
                            :aria-label="pinned(c.id) ? `Unpin ${c.menuLabel} from the sidebar` : `Pin ${c.menuLabel} to the sidebar`"
                            :aria-pressed="pinned(c.id)"
                            :data-tip="pinned(c.id) ? 'Unpin from the sidebar' : 'Pin to the sidebar'"
                            @click.stop="togglePin(c.id)"
                        >
                            <PhPushPin :size="14" :weight="pinned(c.id) ? 'fill' : 'regular'" />
                        </button>
                    </div>
                </template>
                <div class="popmenu-sep" role="separator" />
                <button class="popmenu-item" data-cmd="sidebar" type="button" role="menuitem" tabindex="-1" @click="pick('sidebar')">
                    <PhSidebarSimple :size="15" />
                    <span>Arrange sidebar…</span>
                    <span class="kbd" />
                </button>
            </div>
        </Teleport>
    </header>
</template>

<style scoped lang="scss">
.tb {
    position: relative;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 48px;
    padding: 0 12px 0 16px;
    background: var(--app-surface);
    border-bottom: 1px solid var(--app-border);
    user-select: none;
}

// The project's colour, as a hairline under the bar rather than a stripe across the page.
.tb-colour {
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 2px;
    pointer-events: none;
}

.tb-title {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin-right: 8px;
    white-space: nowrap;
    overflow: hidden;

    h1, h2 { margin: 0; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
    // The writer's own words, in the story face.
    h1 { font-family: var(--font-story); font-size: 18px; font-weight: 600; color: var(--app-text); }
    h2 { font-size: var(--fs-sm); font-weight: 400; color: var(--app-text-muted); }
}

.tb-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }

// Title and author: the title large and centred with the author under it, as the header always was;
// the bar is as tall as they need and the buttons sit at its right edge, out of the title's way.
.tb--full {
    height: auto;
    padding: 8px 12px 10px;

    .tb-title { flex-direction: column; align-items: center; gap: 2px; margin: 0; padding: 0 56px; }
    h1 { font-size: 28px; line-height: 1.2; }
    h2 { font-size: var(--fs-md); font-style: italic; }
    h2::before { content: '— '; font-style: normal; opacity: 0.6; }
    .tb-mode { margin-top: 4px; }
    .tb-actions { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); }
}

// No title: a slim bar that keeps ⋯ (the title stays in the window's title bar).
.tb--hidden { height: 40px; }

.tb-mode {
    flex-shrink: 0;
    align-self: center;
    padding: 2px 8px;
    border: 1px solid var(--app-border);
    border-radius: 10px;
    font-size: var(--fs-xs);
    color: var(--app-text-muted);
}

.tb-btn { padding: 0 10px; }

// A toggle that is on wears the theme's "tool active" colour, the same one the filter panel uses.
.tb-btn.on {
    color: var(--app-tool-active-color);
    background: color-mix(in srgb, var(--app-tool-active-border) 14%, transparent);
}
.tb-more.on { color: var(--app-text); background: var(--app-hover-bg); }

// Narrow windows keep every control, as icons.
@media (max-width: 860px) {
    .tb-label { display: none; }
    .tb-btn { padding: 0 8px; }
}

.tb-menu { min-width: 270px; }

// A row of the menu: the command, then its pin. The pin is quiet until the row is hovered, and
// stays lit once it is pinned, so the menu also reads as a list of what is on the sidebar.
.tb-row {
    display: flex;
    align-items: center;
    gap: 2px;

    .popmenu-item { flex: 1; min-width: 0; }
    &:hover .tb-pin, .popmenu-item:focus-visible + .tb-pin { opacity: 1; }
}

.tb-pin {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 26px;
    height: 26px;
    padding: 0;
    color: var(--app-text-muted);
    background: none;
    border: 0;
    border-radius: var(--app-radius-sm);
    cursor: pointer;
    opacity: 0.45;
    transition: opacity 0.12s ease, background-color 0.12s ease;

    &:hover, &:focus-visible { outline: none; opacity: 1; color: var(--app-text); background: var(--app-hover-bg); }
    &.on { opacity: 1; color: var(--app-tool-active-color); }
}
</style>
