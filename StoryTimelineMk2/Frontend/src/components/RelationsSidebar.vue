<script setup lang="ts">
/**
 * The relations window's sidebar: which view, who to find, each view's own knobs, the legend, the
 * path finder, and the lists of who is selected and who is related to nobody. It holds nothing of
 * its own — every knob is the page's, because the page redraws when one moves.
 */
import type { CharacterItem } from '@/types/models'
import { lifespan } from '@/utils/characterItems'
import { categoryColor } from '@/utils/relationsGraph'
import type { ChordBy, ChordRow } from '@/utils/relationsChord'
import {
    PhTreeStructure, PhMagnifyingGlass, PhPushPinSlash, PhPath, PhCalendarBlank, PhArrowsOut,
    PhCirclesThree, PhGridFour, PhRainbow, PhArrowsInLineHorizontal, PhArrowsOutLineHorizontal,
    PhUsersThree, PhChartDonut, PhLineSegments, PhFrameCorners, PhRows, PhFootprints,
} from '@phosphor-icons/vue'

export type Mode = 'clusters' | 'matrix' | 'tree' | 'arc' | 'sociogram' | 'chord' | 'chain'

/** What each view is for, in the sidebar, because none of them explain themselves. */
const MODE_HINTS: Record<Mode, string> = {
    clusters: 'Everyone loose, pulled together by their ties, with the knots shoved apart instead'
        + ' of settling on top of one another — each blob is a set of people who mostly know each'
        + ' other, named after whoever in it has the most ties. Drag someone and they stay put.',
    matrix: 'Everyone down the side and across the top, with a square where two of them are'
        + ' related — brighter the closer they are, grouped by faction so each house is a block on'
        + ' the diagonal. Click a square, or a name down the side and one across the top, to ask'
        + ' how those two are related.',
    tree: 'Ancestors above, descendants below, one row per generation. Everything else between'
        + ' two people on the chart is overlaid as a curve — jagged where it is hostile. A man is'
        + ' a square, a woman a circle, anyone else a diamond; a cross means they are dead.',
    arc: 'The whole cast on one line by birth year, oldest on the left. Family arcs over the'
        + ' line, everything else under it. Anyone with no birth year waits past the dashed'
        + ' fence at the end.',
    sociogram: 'One box per faction, in a ring. The ties that leave a box are drawn bold and the'
        + ' ones inside it faint, so what you see is where the loyalties cross. Anyone with no'
        + ' faction rings the outside.',
    chord: 'Groups round a circle, each as wide as it has ties, joined by ribbons as thick as the'
        + ' number that cross between them. A ribbon looping back on its own arc is a group'
        + ' keeping to itself. Click an arc or a ribbon to see who it is made of.',
    chain: 'The shortest way from one person to another, laid out left to right with the tie that'
        + ' makes each step written over it. Round everyone on the way is a ring of small circles:'
        + ' who else they are directly related to, up to five by their initials, and a count of'
        + ' the rest. Drag anyone out of the way.',
}

export interface SelectedTie { id: number; otherId: string; other: string; label: string; color: string }

const mode = defineModel<Mode>('mode', { required: true })
const search = defineModel<string>('search', { required: true })
const chordBy = defineModel<ChordBy>('chordBy', { required: true })
const arcSpread = defineModel<number>('arcSpread', { required: true })
const arcRows = defineModel<boolean>('arcRows', { required: true })
const knotRoom = defineModel<number>('knotRoom', { required: true })
const haloOn = defineModel<boolean>('haloOn', { required: true })
const chainWrap = defineModel<boolean>('chainWrap', { required: true })
const crossFade = defineModel<number>('crossFade', { required: true })
const yearOn = defineModel<boolean>('yearOn', { required: true })
const year = defineModel<number>('year', { required: true })
const pathFrom = defineModel<string>('pathFrom', { required: true })
const pathTo = defineModel<string>('pathTo', { required: true })
const showPath = defineModel<boolean>('showPath', { required: true })

defineProps<{
    /** Search hits, at most eight. */
    matches: CharacterItem[]
    hasFactions: boolean
    /** Empty when nothing on the chord circle is picked. */
    chordPickLabel: string
    chordRows: ChordRow[]
    /** The years the cast spans, or null when nobody is dated. */
    range: { min: number; max: number } | null
    categories: string[]
    /** The genogram's legend lists what to show; every other view's lists what to hide. */
    treeShown: string[]
    hiddenCategories: string[]
    /** The whole cast by name, for the path finder. */
    sorted: CharacterItem[]
    pathText: string
    selected: CharacterItem | null
    selectedTies: SelectedTie[]
    loners: CharacterItem[]
}>()

const emit = defineEmits<{
    focus: [id: string]
    toggleCategory: [category: string]
    resetView: []
    unpinAll: []
}>()
</script>

<template>
    <aside class="rel-side">
        <!-- ── Mode ──────────────────────────────────────────── -->
        <div class="rel-modes">
            <button :class="{ 'is-on': mode === 'clusters' }" @click="mode = 'clusters'">
                <PhCirclesThree :size="15" /> Knots
            </button>
            <button :class="{ 'is-on': mode === 'matrix' }" @click="mode = 'matrix'">
                <PhGridFour :size="15" /> Matrix
            </button>
            <button :class="{ 'is-on': mode === 'tree' }" @click="mode = 'tree'">
                <PhTreeStructure :size="15" /> Genogram
            </button>
            <button :class="{ 'is-on': mode === 'arc' }" @click="mode = 'arc'">
                <PhRainbow :size="15" /> Arc
            </button>
            <button :class="{ 'is-on': mode === 'sociogram' }" @click="mode = 'sociogram'">
                <PhUsersThree :size="15" /> Sociogram
            </button>
            <button :class="{ 'is-on': mode === 'chord' }" @click="mode = 'chord'">
                <PhChartDonut :size="15" /> Chord
            </button>
            <button :class="{ 'is-on': mode === 'chain' }" @click="mode = 'chain'">
                <PhPath :size="15" /> Chain
            </button>
        </div>
        <p class="rel-hint rel-modehint">{{ MODE_HINTS[mode] }}</p>

        <!-- ── Search ────────────────────────────────────────── -->
        <label class="rel-search">
            <PhMagnifyingGlass :size="14" />
            <input v-model="search" type="text" placeholder="Find someone…" />
        </label>
        <ul v-if="matches.length" class="rel-hits">
            <li v-for="c in matches" :key="c.Id" @click="emit('focus', c.Id)">
                <span class="rel-dot" :style="{ background: c.Color || '#6366f1' }" />
                {{ c.Name }} <em>{{ lifespan(c) }}</em>
            </li>
        </ul>

        <!-- ── Nobody has a faction ──────────────────────────── -->
        <p v-if="mode === 'sociogram' && !hasFactions" class="rel-hint">
            Nobody has a faction yet, so there is one ring and no boxes. Set
            <b>Faction</b> on a character and they get a box to stand in.
        </p>

        <!-- ── What goes round the circle ────────────────────── -->
        <section v-if="mode === 'chord'" class="rel-block">
            <h3><PhChartDonut :size="14" /> Round the circle</h3>
            <div class="rel-modes">
                <button :class="{ 'is-on': chordBy === 'faction' }" @click="chordBy = 'faction'">
                    Factions
                </button>
                <button :class="{ 'is-on': chordBy === 'kind' }" @click="chordBy = 'kind'">
                    Kinds
                </button>
            </div>
            <p class="rel-hint">
                {{ chordBy === 'faction'
                    ? 'One arc per faction, as wide as it has ties. A ribbon is the'
                        + ' relations running between two of them; a loop back onto an arc'
                        + ' is the ones that stay at home.'
                    : 'One arc per kind of relation. A ribbon is the characters who have'
                        + ' both kinds — who your family is also your enemy — and a loop is'
                        + ' the ones who only ever have that one.' }}
            </p>
            <p v-if="chordBy === 'faction' && !hasFactions" class="rel-hint">
                Nobody has a faction yet, so there is one arc and nothing to cross between.
                Set <b>Faction</b> on a character to give the circle something to draw.
            </p>
        </section>

        <!-- ── What was clicked on the circle ────────────────── -->
        <section v-if="mode === 'chord' && chordPickLabel" class="rel-block rel-block--grow rel-block--chord">
            <h3>{{ chordPickLabel }}</h3>
            <p v-if="!chordRows.length" class="rel-hint">Nothing in it.</p>
            <ul v-else class="rel-ties">
                <li v-for="row in chordRows.slice(0, 120)" :key="row.key" @click="emit('focus', row.id)">
                    <span class="rel-dot" :style="{ background: row.color }" />
                    <span class="rel-tie-text">{{ row.text }}</span>
                    <em>{{ row.sub }}</em>
                </li>
            </ul>
            <p v-if="chordRows.length > 120" class="rel-hint">
                …and {{ chordRows.length - 120 }} more.
            </p>
        </section>

        <!-- ── Spread ────────────────────────────────────────── -->
        <section v-if="mode === 'arc'" class="rel-block">
            <label class="rel-check">
                <PhArrowsInLineHorizontal :size="14" /> Spread <b>{{ arcSpread }}</b>
            </label>
            <input v-model.number="arcSpread" class="rel-range" type="range" min="0" max="100" />
            <p class="rel-hint">
                Left: everyone the same distance apart, oldest first. Right: true to the
                year, so a quiet century is as wide as it really was.
            </p>
            <label class="rel-check">
                <input v-model="arcRows" type="checkbox" />
                <PhRows :size="14" />
                Rows by generation
            </label>
            <p class="rel-hint">
                Anyone whose parents are not in the cast on the top row, their children on
                the next one down, and so on. Birth order still runs left to right.
            </p>
        </section>

        <!-- ── Knot distance ─────────────────────────────────── -->
        <section v-if="mode === 'clusters'" class="rel-block">
            <label class="rel-check">
                <PhArrowsOutLineHorizontal :size="14" /> Knot distance <b>{{ knotRoom }}</b>
            </label>
            <input v-model.number="knotRoom" class="rel-range" type="range" min="0" max="100" />
            <p class="rel-hint">
                How hard the knots push each other away. The knots themselves stay the
                size they are: it is the ties <em>between</em> them that give. Right for
                daylight between them, at the cost of a smaller picture — the view zooms
                out to keep it all on screen.
            </p>
        </section>

        <!-- ── Crossing ties ─────────────────────────────────── -->
        <section v-if="mode === 'chain'" class="rel-block">
            <label class="rel-check">
                <input v-model="haloOn" type="checkbox" />
                <PhCirclesThree :size="14" />
                Side circles
            </label>
            <p class="rel-hint">
                Who else each person on the route is directly related to, by their
                initials. Turn them off for the route on its own. Drag anyone to tidy
                the picture up; a ring follows whoever it belongs to.
            </p>
            <button class="rel-btn" @click="chainWrap = !chainWrap">
                <component :is="chainWrap ? PhArrowsOutLineHorizontal : PhFrameCorners" :size="14" />
                {{ chainWrap ? 'Straighten the chain out' : 'Fit the chain on screen' }}
            </button>
            <p class="rel-hint">
                A long route folds into rows that read back and forth like lines of
                writing, sized to the window, instead of one line running off both edges
                of it.
            </p>
        </section>

        <section v-if="mode === 'sociogram'" class="rel-block">
            <label class="rel-check">
                <PhLineSegments :size="14" /> Crossing ties <b>{{ crossFade }}</b>
            </label>
            <input v-model.number="crossFade" class="rel-range" type="range" min="0" max="100" />
            <p class="rel-hint">
                How strongly the ties that leave a box are drawn. Turn it down when
                the middle of the ring fills in and you want to see the boxes.
                Whoever is selected keeps their own threads either way.
            </p>
        </section>

        <!-- ── Year scrubber ─────────────────────────────────── -->
        <section v-if="range" class="rel-block">
            <label class="rel-check">
                <input v-model="yearOn" type="checkbox" />
                <PhCalendarBlank :size="14" />
                As of year <b v-if="yearOn">{{ year }}</b>
            </label>
            <input
                v-model.number="year"
                class="rel-range"
                type="range"
                :min="range.min"
                :max="range.max"
                :disabled="!yearOn"
            />
            <p class="rel-hint">
                {{ mode === 'tree'
                    ? 'Only the ties that held that year, and a cross on whoever had died by it.'
                    : 'Only the ties that held that year, with the unborn faded out and the dead half-lit.' }}
            </p>
        </section>

        <!-- ── Legend ────────────────────────────────────────── -->
        <section v-if="categories.length" class="rel-block">
            <h3>Kinds</h3>
            <label v-for="cat in categories" :key="cat" class="rel-check">
                <input
                    type="checkbox"
                    :checked="mode === 'tree' ? treeShown.includes(cat) : !hiddenCategories.includes(cat)"
                    @change="emit('toggleCategory', cat)"
                />
                <span class="rel-dot" :style="{ background: categoryColor(cat) }" />
                {{ cat }}
            </label>
            <!-- The genogram is drawn from descent and marriage; hiding `family` would
                 leave no chart to hide anything on, so it only takes the overlay away. -->
            <p v-if="mode === 'tree'" class="rel-hint">
                Off by default here — tick a kind to lay those ties over the chart.
                The tree itself is always drawn.
            </p>
        </section>

        <!-- ── How are they related ──────────────────────────── -->
        <section class="rel-block">
            <h3><PhPath :size="14" /> How are they related?</h3>
            <select v-model="pathFrom" class="rel-select">
                <option value="">Someone…</option>
                <option v-for="c in sorted" :key="c.Id" :value="c.Id">{{ c.Name }}</option>
            </select>
            <select v-model="pathTo" class="rel-select">
                <option value="">…and someone else</option>
                <option v-for="c in sorted" :key="c.Id" :value="c.Id">{{ c.Name }}</option>
            </select>
            <p v-if="pathText" class="rel-path">{{ pathText }}</p>
            <label v-if="mode === 'matrix' || mode === 'tree'" class="rel-check">
                <input v-model="showPath" type="checkbox" />
                <PhFootprints :size="14" />
                Show the route on the {{ mode === 'tree' ? 'chart' : 'grid' }}
            </label>
            <p v-if="mode === 'matrix'" class="rel-hint">
                Rings the square where each step of the route meets, numbered in order, and
                turns the corner on the square of whoever the two steps have in common.
            </p>
            <p v-if="mode === 'tree'" class="rel-hint">
                Numbers everyone along the route and lights the chart's own lines between
                them. Only when both ends are on the chart in front of you — a genogram is
                one family around one root, not the whole cast.
            </p>
        </section>

        <!-- ── The selected character's ties ─────────────────── -->
        <section v-if="selected" class="rel-block rel-block--grow">
            <h3>{{ selected.Name }}</h3>
            <p v-if="!selectedTies.length" class="rel-hint">No relations recorded.</p>
            <ul v-else class="rel-ties">
                <li v-for="tie in selectedTies" :key="tie.id" @click="emit('focus', tie.otherId)">
                    <span class="rel-dot" :style="{ background: tie.color }" />
                    <span class="rel-tie-text">{{ tie.label }} <b>{{ tie.other }}</b></span>
                </li>
            </ul>
        </section>

        <!-- ── Nobody's business ─────────────────────────────── -->
        <section v-if="loners.length" class="rel-block">
            <h3>Not related to anyone</h3>
            <ul class="rel-hits rel-hits--flat">
                <li v-for="c in loners" :key="c.Id" @click="emit('focus', c.Id)">
                    <span class="rel-dot" :style="{ background: c.Color || '#6366f1' }" />
                    {{ c.Name }}
                </li>
            </ul>
        </section>

        <div class="rel-tools">
            <button class="rel-btn" data-tip="Reset the zoom and the pan" @click="emit('resetView')">
                <PhArrowsOut :size="14" /> Reset view
            </button>
            <button v-if="mode === 'clusters'" class="rel-btn" data-tip="Let the layout loose again" @click="emit('unpinAll')">
                <PhPushPinSlash :size="14" /> Unpin all
            </button>
        </div>
    </aside>
</template>

<style scoped lang="scss">
@use '@/styles/relationsShared';

.rel-side {
    flex: 0 0 260px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border-right: 1px solid var(--app-border, #2d3a56);
    background: var(--app-surface, #0c1524);
    overflow-y: auto;
}

.rel-modes {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;

    button {
        display: inline-flex;
        align-items: center;
        justify-content: flex-start;
        gap: 5px;
        padding: 5px 6px;
        border: 1px solid var(--app-border, #2d3a56);
        border-radius: var(--app-radius-sm, 4px);
        background: transparent;
        color: var(--app-text-muted, #94a3b8);
        font: inherit;
        font-size: 0.74rem;
        cursor: pointer;

        &.is-on {
            color: var(--app-text, #e2e8f0);
            border-color: var(--app-accent, #6366f1);
            background: color-mix(in srgb, var(--app-accent, #6366f1) 18%, transparent);
        }
    }
}

.rel-modehint {
    margin: 0;
}

.rel-search {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 7px;
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: var(--app-radius-sm, 4px);
    color: var(--app-text-dim, #64748b);

    input {
        flex: 1;
        min-width: 0;
        border: none;
        background: transparent;
        color: var(--app-text, #e2e8f0);
        font: inherit;
        font-size: 0.78rem;
        outline: none;
    }
}

.rel-hits,
.rel-ties {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin: 0;
    padding: 0;
    list-style: none;

    li {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 3px 5px;
        border-radius: var(--app-radius-sm, 4px);
        cursor: pointer;
        font-size: 0.76rem;

        &:hover { background: var(--app-surface-high, #1e2b44); }

        em {
            margin-left: auto;
            font-style: normal;
            font-size: 0.68rem;
            color: var(--app-text-dim, #64748b);
        }
    }
}

.rel-block--grow {
    // A column flex item shrinks below its own content and then paints over the blocks under it,
    // which is what the tie list was doing to the year slider. These are the only blocks that run
    // to a hundred rows, so they are the only ones that have to say so: keep the height, and
    // scroll the rows rather than the whole sidebar.
    flex-shrink: 0;

    .rel-ties {
        max-height: 38vh;
        overflow-y: auto;
    }
}

.rel-tie-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;

    b { font-weight: 500; }
}

.rel-block {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding-top: 9px;
    border-top: 1px solid var(--app-border, #2d3a56);

    h3 {
        display: flex;
        align-items: center;
        gap: 5px;
        margin: 0;
        font-size: 0.7rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--app-text-dim, #64748b);
    }

    &--grow { min-height: 0; }
}

.rel-range { width: 100%; accent-color: var(--app-accent, #6366f1); }

.rel-select {
    border: 1px solid var(--app-border, #2d3a56);
    border-radius: var(--app-radius-sm, 4px);
    background: var(--app-bg, #0f172a);
    color: var(--app-text, #e2e8f0);
    font: inherit;
    font-size: 0.76rem;
    padding: 3px 5px;
    outline: none;

    &:focus { border-color: var(--app-accent, #6366f1); }
}

.rel-path {
    margin: 0;
    font-size: 0.75rem;
    line-height: 1.45;
    color: var(--app-text-muted, #94a3b8);
}

.rel-dot {
    flex: 0 0 auto;
    width: 9px;
    height: 9px;
    border-radius: 50%;
}

.rel-tools {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: auto;
    padding-top: 9px;
    border-top: 1px solid var(--app-border, #2d3a56);
}
</style>
