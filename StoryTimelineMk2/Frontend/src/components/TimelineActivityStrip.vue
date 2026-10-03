<script setup lang="ts">
// The sidebar: Timeline and Filter at its head, Help and Settings at its foot, and between them
// whatever the user pinned from the ⋯ menu, in their order, against the top or the bottom. Every
// button says what it is under its icon; a row of bare glyphs had to be hovered one by one. Like the
// toolbar it only asks (`run`); the page carries the command out.
import { computed } from 'vue'
import { PhBookOpen, PhFunnel, PhGear, PhInfo, PhKeyboard, PhQuestion, PhRuler } from '@phosphor-icons/vue'
import { useTimelineStore } from '@/stores/timelineStore'
import { keyHint } from '@/utils/shortcuts'
import { useMenu } from '@/utils/modal'
import { commandById, commandShown, type TimelineCommand } from '@/utils/timelineCommands'

const props = defineProps<{
    /** What is up or on, window, dialog or panel, as the host and the page name it: 'characters', 'settings', 'filter', … */
    openTools: ReadonlySet<string>
}>()
const emit = defineEmits<{ run: [id: string] }>()
const store = useTimelineStore()

const hint = (id: string) => keyHint('timeline', id)
const tip = (label: string, id: string) => hint(id) ? `${label} (${hint(id)})` : label

// A rule set to include or exclude hides items even while the panel is shut; the count says so.
const activeRules = computed(() => store.filterRules.filter(r => r.State !== 'neutral').length)
const filterOn = computed(() => props.openTools.has('filter'))

// The pins, top group then bottom, with `null` for the stretch between them. A pin this window may
// not use (an edit in a reference window) is left out rather than shown dead.
const shown = (ids: string[]) => ids.map(id => commandById.get(id)).filter((c): c is TimelineCommand => !!c && commandShown(c, store))
const rail = computed<(TimelineCommand | null)[]>(() => [...shown(store.railPins.top), null, ...shown(store.railPins.bottom)])

const lit = (c: TimelineCommand) => c.toggle && props.openTools.has(c.id)
function tipFor(c: TimelineCommand) {
    if (c.group === 'windows') return lit(c) ? `${c.label} is open — click to close it` : `Open ${c.label.toLowerCase()} in its own window`
    return tip(c.menuLabel.replace(/…$/, ''), c.id)
}

const helpRows = [
    { id: 'help',      icon: PhBookOpen, label: 'Help' },
    { id: 'shortcuts', icon: PhKeyboard, label: 'Keyboard shortcuts' },
    { id: 'about',     icon: PhInfo,     label: 'About Story Timeline' },
]
// Beside the button, bottom edges level, so it opens up into the window instead of off its foot.
const { open: helpOpen, at: helpAt, trigger: helpBtn, menu: helpMenu, hide: hideHelp, toggle: toggleHelp, onKeydown: onHelpKey }
    = useMenu((r, m) => ({ x: r.right + 4, y: r.bottom - m.offsetHeight }))

function pick(id: string) {
    hideHelp(true)
    emit('run', id)
}
</script>

<template>
    <!-- A right-click anywhere on the sidebar is the short way to arranging it; ⋯ has the long way. -->
    <nav class="activity-strip" aria-label="Project" @contextmenu.prevent="emit('run', 'sidebar')">
        <div class="strip-btn strip-btn--nav-timeline strip-btn--active" aria-current="page">
            <PhRuler :size="20" weight="duotone" />
            <span>Timeline</span>
        </div>

        <button
            class="strip-btn strip-btn--filter" :class="{ 'strip-btn--tool-active': filterOn, 'has-count': activeRules }" type="button"
            :aria-pressed="filterOn"
            :aria-label="activeRules ? `Filter, ${activeRules} active` : 'Filter'"
            :data-tip="tip(activeRules ? `Filter — ${activeRules} active` : 'Filter', 'filter')"
            @click="emit('run', 'filter')"
        >
            <PhFunnel :size="20" :weight="filterOn || activeRules ? 'fill' : 'regular'" />
            <span>Filter</span>
            <span v-if="activeRules" class="strip-count">{{ activeRules }}</span>
        </button>

        <template v-for="c in rail" :key="c?.id ?? 'gap'">
            <div v-if="!c" class="strip-spacer" />
            <button
                v-else
                class="strip-btn" :class="[`strip-btn--nav-${c.id}`, { 'strip-btn--tool-active': lit(c) }]" type="button"
                :aria-pressed="c.toggle ? lit(c) : undefined"
                :data-tip="tipFor(c)"
                @click="emit('run', c.id)"
            >
                <component :is="c.icon" :size="20" :weight="lit(c) ? 'fill' : 'regular'" />
                <span>{{ c.label }}</span>
            </button>
        </template>

        <button
            ref="helpBtn" class="strip-btn strip-btn--about" :class="{ 'strip-btn--tool-active': openTools.has('help'), on: helpOpen }" type="button"
            aria-haspopup="menu" :aria-expanded="helpOpen"
            @click="toggleHelp"
        >
            <PhQuestion :size="20" :weight="helpOpen || openTools.has('help') ? 'fill' : 'regular'" />
            <span>Help</span>
        </button>
        <button
            v-if="!store.readOnly" class="strip-btn strip-btn--settings" :class="{ 'strip-btn--tool-active': openTools.has('settings') }" type="button"
            :data-tip="tip('Timeline settings', 'settings')"
            @click="emit('run', 'settings')"
        >
            <PhGear :size="20" :weight="openTools.has('settings') ? 'fill' : 'regular'" />
            <span>Settings</span>
        </button>

        <Teleport to="body">
            <div
                v-if="helpOpen" ref="helpMenu" class="popmenu help-flyout" role="menu" aria-label="Help"
                :style="{ left: helpAt.x + 'px', top: helpAt.y + 'px' }"
                @keydown="onHelpKey"
            >
                <button
                    v-for="r in helpRows" :key="r.id"
                    class="popmenu-item flyout-item" :data-cmd="r.id" type="button" role="menuitem" tabindex="-1"
                    @click="pick(r.id)"
                >
                    <component :is="r.icon" :size="15" />
                    <span>{{ r.label }}</span>
                    <span class="kbd">{{ hint(r.id) }}</span>
                </button>
            </div>
        </Teleport>
    </nav>
</template>

<style scoped lang="scss">
.activity-strip {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 76px;
    height: 100%;
    padding: 8px 0;
    background: var(--app-surface);
    border-right: 1px solid var(--app-border);
    user-select: none;
}

.strip-spacer { flex: 1; }

.strip-btn {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 56px;
    margin: 0 6px;
    padding: 0;
    font: inherit;
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--app-text-muted);
    background: none;
    border: 0;
    border-radius: var(--app-radius);
    cursor: pointer;
    transition: color 0.12s ease, background-color 0.12s ease;

    &:hover, &.on { color: var(--app-text); background: var(--app-hover-bg); }

    // Where you are: an accent bar against the window edge, the way a tab marks the open page.
    &--active {
        color: var(--app-text);
        background: color-mix(in srgb, var(--app-accent) 16%, transparent);
        cursor: default;

        &:hover { background: color-mix(in srgb, var(--app-accent) 16%, transparent); }
        &::before {
            content: '';
            position: absolute;
            left: -6px;
            top: 14px;
            bottom: 14px;
            width: 3px;
            border-radius: 0 3px 3px 0;
            background: var(--app-accent);
        }
    }

    // Open in a window of its own, or on (this dialog is up, the panel is out): the "on" colour, and a dot like a dock's.
    &--tool-active {
        color: var(--app-tool-active-color);

        &::after {
            content: '';
            position: absolute;
            top: 9px;
            right: 12px;
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: var(--app-tool-active-border);
        }
    }

    // The count of rules hiding items takes the dot's corner.
    &.has-count::after { display: none; }
}

.strip-count {
    position: absolute;
    top: 6px;
    right: 8px;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 8px;
    font-size: 10px;
    font-weight: 700;
    line-height: 16px;
    text-align: center;
    color: var(--app-bg);
    background: var(--app-tool-active-border);
}

.help-flyout { min-width: 240px; }
</style>
