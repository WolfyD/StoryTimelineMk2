<script setup lang="ts">
/**
 * The map's clock, along the bottom of the stage: the ages still running, who is shown, the date box,
 * and the strip itself — step, play, drag, a date range, the camera and the cast window. The clock's
 * state is `useMapClock`'s, handed in whole; what belongs to the page — the dock's width, the cast,
 * flying with them — comes back up as events.
 */
import { computed } from 'vue'
import TimeTrack from '@/components/TimeTrack.vue'
import { plural } from '@/utils/plural'
import { stepTo } from '@/utils/mapTime'
import type { useMapClock } from '@/composables/useMapClock'
import {
    PhHourglassMedium, PhUsers, PhX, PhSkipBack, PhSkipForward, PhPlay, PhPause,
    PhArrowsHorizontal, PhVideoCamera,
} from '@phosphor-icons/vue'

const p = defineProps<{
    clock: ReturnType<typeof useMapClock>
    span: { min: number; max: number }
    beats: number[]
    /** The ages, reigns and wars in force at the clock's date. */
    ages: string[]
    /** How many of the cast are on the map, when not all of them. */
    shown: { count: number; of: number } | null
    /** What is happening on the map in front of the reader. */
    here: string[]
    autoFollow: boolean
}>()
const emit = defineEmits<{
    resize: [e: PointerEvent]
    hold: [held: boolean]
    toggleAutoFollow: []
    openCast: []
    showAll: []
}>()

const {
    now, playing, speed, SPEEDS, rangeOn, rangeFrom, window0, calendarCfg, dateOf, dateSizers, oneDay,
    step, startPlay, pausePlay, toggleRange, dateEdit, dateEditDays, openDateEdit, yearInput, applyDate,
} = p.clock

/** How many of them the strip names before it gives up and counts the rest. */
const AGES_SHOWN = 3
const ageNames = computed(() => p.ages.slice(0, AGES_SHOWN))
const agesMore = computed(() => Math.max(0, p.ages.length - AGES_SHOWN))
</script>

<template>
    <!--
        What the reader would have to already know to make sense of what they are
        watching: the ages, reigns and wars still running. Named rather than drawn — a
        wash of colour over the ground an age covers would claim a border the story
        never drew, and most of these have no edge on any map at all.
    -->
    <div v-if="ages.length" class="age-strip" :data-tip="ages.join('\n')">
        <PhHourglassMedium :size="12" />
        <span class="age-names">{{ ageNames.join(' · ') }}</span>
        <span v-if="agesMore" class="age-more">+{{ agesMore }}</span>
    </div>

    <!-- A thinned cast says so, and how to undo it: "only their journey" left no other sign. -->
    <button
        v-if="shown"
        class="age-strip shown-chip"
        data-tip="Put everyone back on the map"
        @click="emit('showAll')"
    >
        <PhUsers :size="12" />
        Showing {{ shown.count }} of {{ shown.of }} · <b>Show all</b>
    </button>

    <!-- A date typed rather than dragged to, in the timeline's own calendar. -->
    <div
        v-if="dateEdit"
        class="date-edit"
        @keydown.enter.prevent="applyDate"
        @keydown.esc.prevent="dateEdit = null"
    >
        <span class="range-tag">{{ !rangeOn ? 'Go to' : dateEdit.which === 'from' ? 'From' : 'To' }}</span>
        <input
            v-model.number="dateEdit.day"
            class="strip-num day"
            type="number"
            min="1"
            :max="dateEditDays"
            aria-label="Day"
        />
        <select
            v-if="calendarCfg.months.length"
            v-model.number="dateEdit.month"
            class="strip-unit month"
            aria-label="Month"
        >
            <option v-for="(m, i) in calendarCfg.months" :key="i" :value="i">{{ m.name }}</option>
        </select>
        <input ref="yearInput" v-model.number="dateEdit.year" class="strip-num" type="number" aria-label="Year" />
        <button class="tool" @click="applyDate">Go</button>
        <button class="nav" aria-label="Cancel" data-tip="Cancel" @click="dateEdit = null"><PhX :size="12" /></button>
    </div>

    <div class="time-strip">
        <div class="dock-grip" data-tip="Drag to make the clock wider or narrower" @pointerdown="e => emit('resize', e)" />
        <!--
            One date: step, play, or drag. A window: the stepper and player go, because
            everything between the two handles is already on the map at once, and the
            dates at either end say what it covers.
        -->
        <span v-if="!rangeOn" class="time-lead">
            <button
                class="nav"
                :disabled="stepTo(beats, now, -1) === null"
                aria-label="Back to the previous thing that happened (←)"
                data-tip="Back to the previous thing that happened (←)"
                @click="step(-1)"
            >
                <PhSkipBack :size="13" weight="fill" />
            </button>
            <button
                class="nav"
                :aria-label="playing ? 'Pause (Space)' : 'Play: walk from one happening to the next (Space)'"
                :data-tip="playing ? 'Pause (Space)' : 'Play: walk from one happening to the next (Space)'"
                @click="playing ? pausePlay() : startPlay()"
            >
                <PhPause v-if="playing" :size="13" weight="fill" />
                <PhPlay v-else :size="13" weight="fill" />
            </button>
            <button
                class="nav"
                :disabled="stepTo(beats, now, 1) === null"
                aria-label="On to the next thing that happens (→)"
                data-tip="On to the next thing that happens (→)"
                @click="step(1)"
            >
                <PhSkipForward :size="13" weight="fill" />
            </button>
        </span>
        <button
            class="strip-value date-btn"
            :data-tip="rangeOn ? 'Type where the date range starts' : 'Type a date to go to'"
            @click="openDateEdit(rangeOn ? 'from' : 'at')"
        >
            <span>{{ dateOf(rangeOn ? window0 : now) }}</span>
            <span v-for="s in dateSizers" :key="s" class="sizer" aria-hidden="true">{{ s }}</span>
        </button>
        <!-- Dragging it while it plays is a fight, so the drag wins and play stops. -->
        <TimeTrack
            v-model:at="now"
            :from="rangeOn ? rangeFrom : null"
            :min="span.min"
            :max="span.max"
            :ticks="beats"
            :step="oneDay"
            :label="dateOf"
            @update:from="v => (rangeFrom = v)"
            @grab="pausePlay"
            @hold="h => emit('hold', h)"
        />
        <button
            v-if="rangeOn"
            class="strip-value date-btn"
            data-tip="Type where the date range ends"
            @click="openDateEdit('at')"
        >
            <span>{{ dateOf(now) }}</span>
            <span v-for="s in dateSizers" :key="s" class="sizer" aria-hidden="true">{{ s }}</span>
        </button>
        <span class="time-tail">
            <select
                v-if="!rangeOn"
                v-model.number="speed"
                class="strip-unit"
                aria-label="How fast play walks: at 1× each step to the next happening takes half a second"
                data-tip="How fast play walks: at 1× each step to the next happening takes half a second"
            >
                <option v-for="s in SPEEDS" :key="s.v" :value="s.v">{{ s.name }}</option>
            </select>
            <!-- One date, or everything between two of them. -->
            <button
                class="nav"
                :class="{ on: rangeOn }"
                :aria-label="rangeOn
                    ? 'Back to one date at a time'
                    : 'Open a date range: every path between the two dates, drawn at once'"
                :data-tip="rangeOn
                    ? 'Back to one date at a time'
                    : 'Open a date range: every path between the two dates, drawn at once'"
                @click="toggleRange"
            >
                <PhArrowsHorizontal :size="13" weight="bold" />
            </button>
            <!-- Hand the view over to the cast, or take it back. A camera, not Fit's crosshair. -->
            <button
                class="nav"
                :class="{ on: autoFollow }"
                :aria-label="autoFollow
                    ? 'Stop flying with them: the map stays where you put it'
                    : 'Fly with the people on the map: into the closest map that holds all of them, and back out when they part'"
                :data-tip="autoFollow
                    ? 'Stop flying with them: the map stays where you put it'
                    : 'Fly with the people on the map: into the closest map that holds all of them, and back out when they part'"
                @click="emit('toggleAutoFollow')"
            >
                <PhVideoCamera :size="13" />
            </button>
            <!-- The cast lives in its own window; this brings it back if it was closed. -->
            <button
                class="nav"
                aria-label="Who is where: the cast, in its own window"
                data-tip="Who is where: the cast, in its own window"
                @click="emit('openCast')"
            >
                <PhUsers :size="13" />
            </button>
            <!-- An empty range is worth saying; an instant between two happenings is just the clock. -->
            <span class="time-count" :data-tip="here.join('\n')">
                <span>{{ here.length ? plural(here.length, 'event') : rangeOn ? 'nothing here' : '' }}</span>
                <span class="sizer" aria-hidden="true">nothing here</span>
                <span class="sizer" aria-hidden="true">88 events</span>
            </span>
        </span>
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/mapStrip';

// The dock's column turns its gap off for the hand and each thing in it back on; these are this
// component's own roots, which the page's scoped `> *` cannot see.
.age-strip, .date-edit, .time-strip { pointer-events: auto; }

// Not a pin, because an age has no one place: naming it is the whole of how it is shown.
.age-strip {
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    padding: 2px 9px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, #94a3b8 35%, transparent);
    background: color-mix(in srgb, var(--app-surface, #0c1524) 90%, transparent);
    color: var(--app-text-muted, #94a3b8);
    font-size: 0.7rem;
    letter-spacing: 0.02em;
    // Quieter than the clock under it on purpose: it is the standing state of the world, not the thing
    // the reader is moving.
    opacity: 0.85;
}

.age-names {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.age-more { color: #fbbf24; }

.time-strip, .date-edit {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    border-radius: 999px;
    border: 1px solid var(--app-border, #2d3a56);
    background: color-mix(in srgb, var(--app-surface, #0c1524) 94%, transparent);
    box-shadow: 0 1px 4px rgb(0 0 0 / 55%);
    color: var(--app-text-muted, #94a3b8);
    font-size: 0.74rem;
}

.time-strip {
    position: relative;
    width: 100%;
    // All controls: a drag that strays off the track should not come back as a selection to drag.
    user-select: none;

    .strip-unit { width: 48px; }
}

// The strip's right end, where the pill rounds off: wide enough to find, with nothing in it to hit instead.
.dock-grip {
    position: absolute;
    top: 0;
    bottom: 0;
    right: -3px;
    width: 9px;
    cursor: ew-resize;
    touch-action: none;

    // A grip that cannot be seen is one nobody finds: a notch, brighter while the strip is under the hand.
    &::after {
        content: '';
        position: absolute;
        top: 50%;
        left: 0;
        width: 2px;
        height: 12px;
        margin-top: -6px;
        border-radius: 1px;
        background: var(--app-border, #2d3a56);
    }

    .time-strip:hover > &::after { background: var(--app-text-muted, #94a3b8); }
}

// Which of the people are on the map, when not all of them: the ages' chip, as a button.
.shown-chip {
    font: inherit;
    font-size: 0.7rem;
    cursor: pointer;

    b { color: var(--app-accent-hover, #818cf8); font-weight: 600; }
    &:hover { color: var(--app-text, #e2e8f0); opacity: 1; }
}

.date-edit {
    gap: 5px;

    .day { width: 46px; }
    .month { width: auto; }
}

// The date is a button: clicking it is how a date gets typed rather than dragged to.
.date-btn {
    padding: 1px 4px;
    border: 1px solid transparent;
    border-radius: var(--app-radius-sm, 4px);
    background: none;
    color: var(--app-text, #e2e8f0);
    font: inherit;
    font-weight: 700;
    white-space: nowrap;
    cursor: text;

    &:hover { border-color: var(--app-border, #2d3a56); }
}

.time-lead, .time-tail { display: flex; align-items: center; gap: 8px; }
.time-lead { gap: 3px; }

.range-tag { letter-spacing: 0.04em; text-transform: uppercase; font-size: 0.64rem; }

// Amber, like the rings it is counting.
.time-count { color: #fbbf24; white-space: nowrap; }

// The date and the count change as the clock moves; each is as wide as the widest it can read, so the
// track between them holds still. The unseen widest readings share one grid cell with the real one.
.date-btn, .time-count {
    display: inline-grid;
    justify-items: center;
    font-variant-numeric: tabular-nums;

    > * { grid-area: 1 / 1; }
    > .sizer { visibility: hidden; }
}
</style>
