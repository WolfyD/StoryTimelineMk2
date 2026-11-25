<script setup lang="ts">
// The timeline canvas's right-click menu: what to add at a moment, or what to do with an item or a
// boundary flag. It only says what was picked; the canvas does it and closes the menu.
import { onMounted, reactive, ref } from 'vue';
import { PhUserCircle, PhUserFocus, PhTreeStructure } from '@phosphor-icons/vue';
import { keepOnScreen } from '@/utils/modal';

export interface ContextMenuState {
    x: number;
    y: number;
    type: 'addItems' | 'item' | 'boundary';
    itemTitle: string;
    itemTypeId: number;
    boundaryLabel: string;
}

const props = defineProps<{
    menu: ContextMenuState;
    readOnly: boolean;
    hasTimelineStart: boolean;
    hasTimelineEnd: boolean;
}>();

const emit = defineEmits<{
    close: [];
    addItem: [typeId: number];
    distance: [which: 'from' | 'to' | 'both'];
    bookmark: [];
    boundary: [typeId: 8 | 9];
    removeBoundary: [];
    edit: [];
    editCharacter: [];
    characterTimeline: [];
    familyTree: [];
    delete: [];
}>();

// Opened at the pointer, then pulled whole into the window as drawn: a character's menu is three
// times the height of a plain item's, and the guessed sizes this replaced let it run off the bottom.
const el = ref<HTMLElement | null>(null);
const at = reactive({ x: props.menu.x, y: props.menu.y });
onMounted(() => keepOnScreen(el.value, at));
</script>

<template>
    <Teleport to="body">
        <!-- Backdrop: catches outside clicks to close menu -->
        <div class="context-menu-backdrop"
             @mousedown.stop="emit('close')"
             @contextmenu.stop.prevent="emit('close')">
        </div>

        <div ref="el"
             class="context-menu"
             :style="{ left: at.x + 'px', top: at.y + 'px' }"
             @click.stop
             @contextmenu.stop.prevent>

            <!-- Right-click on empty canvas: add item types + special submenu -->
            <template v-if="menu.type === 'addItems'">
                <template v-if="!readOnly">
                <button class="menu-item" @click="emit('addItem', 1)">
                    <i class="ri-calendar-event-fill"></i> Event
                </button>
                <button class="menu-item" @click="emit('addItem', 2)">
                    <i class="ri-calendar-2-fill"></i> Period
                </button>
                <button class="menu-item" @click="emit('addItem', 3)">
                    <i class="ri-hourglass-fill"></i> Age
                </button>
                <button class="menu-item" @click="emit('addItem', 4)">
                    <i class="ri-image-fill"></i> Picture
                </button>
                <button class="menu-item" @click="emit('addItem', 5)">
                    <i class="ri-sticky-note-fill"></i> Note
                </button>
                <div class="menu-separator"></div>
                </template>
                <button class="menu-item dist-from" @click="emit('distance', 'from')">
                    <i class="ri-map-pin-2-fill"></i> Distance – From
                </button>
                <button class="menu-item dist-to" @click="emit('distance', 'to')">
                    <i class="ri-map-pin-time-fill"></i> Distance – To
                </button>
                <template v-if="!readOnly">
                <div class="menu-separator"></div>
                <!-- Special flyout submenu -->
                <div class="has-submenu">
                    <div class="menu-item menu-item--special">
                        <i class="ri-magic-line"></i> Special
                        <i class="ri-arrow-right-s-line submenu-arrow"></i>
                    </div>
                    <div class="submenu">
                        <button class="menu-item" @click="emit('bookmark')">
                            <i class="ri-bookmark-fill"></i> Bookmark
                        </button>
                        <button class="menu-item" :class="{ 'menu-item--disabled': hasTimelineStart }" :disabled="hasTimelineStart" @click="emit('boundary', 8)">
                            <i class="fas ri-quill-pen-ai-fill"></i> Timeline Start
                        </button>
                        <button class="menu-item" :class="{ 'menu-item--disabled': hasTimelineEnd }" :disabled="hasTimelineEnd" @click="emit('boundary', 9)">
                            <i class="ri-book-fill"></i> Timeline End
                        </button>
                    </div>
                </div>
                </template>
            </template>

            <!-- Right-click / left-click on boundary flag: remove -->
            <template v-else-if="menu.type === 'boundary'">
                <div class="menu-header">{{ menu.boundaryLabel }}</div>
                <button class="menu-item danger" @click="emit('removeBoundary')">
                    <i class="ri-delete-bin-line"></i> Remove marker
                </button>
            </template>

            <!-- Right-click on item -->
            <template v-else-if="menu.type === 'item'">
                <div class="menu-header" :data-tip="menu.itemTitle">{{ menu.itemTitle }}</div>
                <template v-if="!readOnly">
                <button class="menu-item" @click="emit('edit')">
                    <i class="ri-edit-line"></i> Edit
                </button>
                <button v-if="menu.itemTypeId === 7" class="menu-item" @click="emit('editCharacter')">
                    <PhUserCircle :size="16" /> Edit character
                </button>
                <div class="menu-separator"></div>
                </template>
                <!-- Outside the read-only guard: it only ever opens another read-only window. -->
                <button v-if="menu.itemTypeId === 7" class="menu-item" @click="emit('characterTimeline')">
                    <PhUserFocus :size="16" /> Their timeline
                </button>
                <button v-if="menu.itemTypeId === 7" class="menu-item" @click="emit('familyTree')">
                    <PhTreeStructure :size="16" /> Family tree
                </button>
                <button class="menu-item dist-from" @click="emit('distance', 'from')">
                    <i class="ri-map-pin-2-fill"></i> Distance – From
                </button>
                <button class="menu-item dist-to" @click="emit('distance', 'to')">
                    <i class="ri-map-pin-time-fill"></i> Distance – To
                </button>
                <button v-if="menu.itemTypeId === 2 || menu.itemTypeId === 3" class="menu-item dist-both" @click="emit('distance', 'both')">
                    <i class="ri-ruler-2-line"></i> Calculate Distance
                </button>
                <template v-if="!readOnly">
                <div class="menu-separator"></div>
                <button class="menu-item danger" @click="emit('delete')">
                    <i class="ri-delete-bin-line"></i> Delete
                </button>
                </template>
            </template>

        </div>
    </Teleport>
</template>

<style scoped lang="scss">
.context-menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-menu-backdrop);
}

.context-menu {
    position: fixed;
    z-index: var(--z-menu);
    min-width: 190px;
    background-color: #1e293b;
    border: 1px solid #334155;
    border-radius: 8px;
    box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.5), 0 4px 6px -4px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    padding: 6px 0;
    font-family: sans-serif;
    color: #f8fafc;

    .menu-header {
        padding: 8px 12px;
        font-size: 0.85rem;
        font-weight: 600;
        color: var(--app-text-muted, #94a3b8);
        border-bottom: 1px solid #334155;
        margin-bottom: 4px;
    }

    .menu-separator {
        height: 1px;
        background-color: #334155;
        margin: 4px 0;
    }

    .menu-item {
        background: none;
        border: none;
        color: #f8fafc;
        text-align: left;
        padding: 8px 12px;
        font-size: 0.9rem;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        transition: background-color 0.1s ease;

        &:hover {
            background-color: #334155;
        }

        &.danger {
            color: #ef4444;
            &:hover { background-color: rgba(239, 68, 68, 0.1); }
        }

        &.dist-from {
            color: #34d399;
            &:hover { background-color: rgba(52, 211, 153, 0.1); }
        }
        &.dist-to {
            color: #60a5fa;
            &:hover { background-color: rgba(96, 165, 250, 0.1); }
        }
        &.dist-both {
            color: #a78bfa;
            &:hover { background-color: rgba(167, 139, 250, 0.1); }
        }

        &.menu-item--disabled {
            opacity: 0.4;
            cursor: not-allowed;
            &:hover { background-color: transparent; }
        }
    }

    /* Flyout submenu */
    .has-submenu {
        position: relative;

        .menu-item--special {
            color: #a78bfa;
            border-top: 1px solid #334155;
            margin-top: 2px;

            i:first-child { color: #a78bfa; }

            .submenu-arrow {
                margin-left: auto;
                font-size: 1.1em;
                transition: transform 0.15s;
            }
        }

        &:hover .menu-item--special {
            background-color: #2d1f6e;
            color: #c4b5fd;
            i:first-child { color: #c4b5fd; }
        }

        .submenu {
            display: none;
            position: absolute;
            left: 100%;
            top: -6px;
            min-width: 190px;
            background-color: #1e293b;
            border: 1px solid #334155;
            border-radius: 8px;
            box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.5);
            flex-direction: column;
            padding: 6px 0;
            z-index: var(--z-menu-sub);
        }

        &:hover .submenu {
            display: flex;
        }
    }
}
</style>
