<template>
	<div id="project-container">
		<label v-if="all.length > SEARCH_FROM" id="project-search">
			<PhMagnifyingGlass :size="20" />
			<input
				v-model="query"
				type="search"
				placeholder="Search timelines…"
				aria-label="Search timelines"
				@keydown.enter="openTop"
			/>
		</label>
		<div id="project-list">
			<template v-for="tl in shown" :key="tl.Id">
				<div @click="emit('open', tl.Id)" v-if="tl" class="project-timeline-row-container" :data-tip="countTip(tl.Id)">
					<span class="timeline-color-dot" :style="{ background: tl.Color ?? '#55555566' }"></span>
					<div class="project-timeline-row">{{ tl.Title }}</div>
					<span v-if="tl.Id === lastOpened && all.length > 1" class="last-opened-mark">last opened</span>

					<div class="row-action-buttons" @click.stop :class="{ 'visible': openMenuId === tl.Id }">
						<div class="row-action-button ellipsis-button" @click.stop="toggleButtonsVisible(tl.Id)">
							<PhDotsThreeCircle class="button-icon toggle-icon" :size="26" />
						</div>

						<div class="hidden-buttons-group" v-show="openMenuId === tl.Id">
							<div class="row-action-button" data-tip="Edit" @click.stop="openEdit(tl)">
								<PhPencilSimple class="button-icon" :size="24" />
							</div>
							<div class="row-action-button" data-tip="Export" @click.stop="openExport(tl)">
								<PhDatabase class="button-icon" :size="24" />
							</div>
							<div class="row-action-button" data-tip="Duplicate" @click.stop="openDuplicate(tl)">
								<PhCopySimple class="button-icon" :size="24" />
							</div>
							<div class="row-action-button" data-tip="Delete" @click.stop="openDelete(tl)">
								<PhTrashSimple class="button-icon button-icon--danger" :size="24" />
							</div>
						</div>
					</div>
				</div>
			</template>
			<div v-if="query && !shown.length" class="no-match">No timeline matches “{{ query.trim() }}”.</div>
		</div>
	</div>

	<!-- Modals -->
	<ConfirmDeleteModal
		v-if="deleteTarget"
		:title="deleteTarget.Title"
		@close="deleteTarget = null"
		@confirm="confirmDelete"
	/>
	<DuplicateTimelineModal
		v-if="duplicateTarget"
		:original-title="duplicateTarget.Title"
		:taken="titles"
		@close="duplicateTarget = null"
		@confirm="confirmDuplicate"
	/>
	<ExportTimelineModal
		v-if="exportTarget"
		:title="exportTarget.Title"
		@close="exportTarget = null"
		@confirm="confirmExport"
	/>
	<EditTimelineModal
		v-if="editTarget"
		:timeline="editTarget"
		:taken="titles"
		@close="editTarget = null"
		@saved="onEdited"
	/>
</template>

<script setup lang="ts">
import type { TimelineProject } from '@/types/models'
import { BackendAPI, logError } from '@/bridge/api'
import { computed, ref } from 'vue'
import { PhPencilSimple, PhDatabase, PhCopySimple, PhTrashSimple, PhDotsThreeCircle, PhMagnifyingGlass } from '@phosphor-icons/vue'
import { useTimelineStore } from '@/stores/timelineStore'
import { plural } from '@/utils/plural'
import ConfirmDeleteModal from './ConfirmDeleteModal.vue'
import DuplicateTimelineModal from './DuplicateTimelineModal.vue'
import ExportTimelineModal from './ExportTimelineModal.vue'
import EditTimelineModal from './EditTimelineModal.vue'

const props = defineProps<{
	timelines: TimelineProject[] | null
	/** Items per timeline id; a timeline with none is absent. Null until the list has loaded. */
	itemCounts?: Record<number, number> | null
	/** The timeline the writer was in last — its row carries a small mark. */
	lastOpened?: number
}>()
const emit = defineEmits<{ refresh: []; open: [id: number] }>()
const store = useTimelineStore()

const all = computed(() => props.timelines ?? [])

// A name already in the list is refused in the dialog: the database would refuse it with a raw
// SQLite message, or not at all on create.
const titles = computed(() => all.value.map(t => t.Title))

// ── Search ──────────────────────────────────────────────────
// A short list is read at a glance; the box only earns its row past this many timelines.
const SEARCH_FROM = 5
const query = ref('')
const shown = computed(() => {
	const q = query.value.trim().toLocaleLowerCase()
	if (!q) return all.value
	return all.value.filter(t => [t.Title, t.Author, t.Description].some(s => s?.toLocaleLowerCase().includes(q)))
})

/** Enter in the search box opens the top match — type a few letters, Enter, and you are in. */
function openTop() {
	const top = shown.value[0]
	if (query.value.trim() && top) emit('open', top.Id)
}

/** The row's tooltip: how much is in the timeline. Nothing until the counts have arrived. */
function countTip(id: number) {
	if (!props.itemCounts) return undefined
	const n = props.itemCounts[id] ?? 0
	return n ? plural(n, 'item') : 'No items yet'
}

/** A failed row action goes to the page's notice, logged — never a stuck dialog. */
async function run(what: string, action: () => Promise<unknown>) {
	try {
		await action()
	} catch (e) {
		store.loadNotice = { title: `The timeline could not be ${what}`, message: await logError(`ProjectContainer: ${what}`, e) }
	}
}

const openMenuId = ref<number | null>(null)

function toggleButtonsVisible(id: number) {
	openMenuId.value = openMenuId.value === id ? null : id
}

// ── Modal targets ───────────────────────────────────────────
const deleteTarget    = ref<TimelineProject | null>(null)
const duplicateTarget = ref<TimelineProject | null>(null)
const exportTarget    = ref<TimelineProject | null>(null)
const editTarget      = ref<TimelineProject | null>(null)

function openDelete(tl: TimelineProject)    { openMenuId.value = null; deleteTarget.value = tl }
function openDuplicate(tl: TimelineProject) { openMenuId.value = null; duplicateTarget.value = tl }
function openExport(tl: TimelineProject)    { openMenuId.value = null; exportTarget.value = tl }
function openEdit(tl: TimelineProject)      { openMenuId.value = null; editTarget.value = tl }

// ── Action handlers ─────────────────────────────────────────
async function confirmDelete() {
	const tl = deleteTarget.value
	if (!tl) return
	deleteTarget.value = null
	await run('deleted', () => BackendAPI.DeleteTimeline(tl.Id))
	emit('refresh')
}

async function confirmDuplicate(newTitle: string) {
	const tl = duplicateTarget.value
	if (!tl) return
	duplicateTarget.value = null
	await run('duplicated', () => BackendAPI.DuplicateTimeline(tl.Id, newTitle))
	emit('refresh')
}

async function confirmExport(includeIds: boolean, includeMedia: boolean) {
	const tl = exportTarget.value
	if (!tl) return
	exportTarget.value = null
	await run('exported', () => BackendAPI.ExportTimeline(tl.Id, includeIds, includeMedia))
}

async function onEdited() {
	editTarget.value = null
	emit('refresh')
}
</script>

<style scoped lang="scss">
@import url('https://fonts.googleapis.com/css2?family=Gelasio:ital,wght@0,400..700;1,400..700&display=swap');

* {
	user-select: none;
	-webkit-user-drag: none;
}

#project-container {
	display: flex;
	flex-direction: column;
	position: relative;
	height: calc(100% - 260px);
	min-height: 200px;
	/* Clips the rows to the rounded corners; the list inside does the scrolling. */
	overflow: hidden;
	width: 80vw;
	border: 1px solid #444;
	border-radius: 10px;
	background-color: #55555533;
	font-family: "gelasio";
	font-size: 1.5rem;
	transition-duration: 3s;
	transition-property: box-shadow;
}

#project-container:hover {
	box-shadow: 0 0 300px #2217bb22;
}

/* The rows scroll inside the box; they used to run out of it and under the bottom menu. The search
   row sits above this, so it stays put while they scroll. */
#project-list {
	flex: 1;
	min-height: 0;
	overflow-y: auto;
}

#project-search {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 10px 15px;
	border-bottom: 1px solid #444;
	color: #79876b;
	transition: border-color 0.2s ease;

	/* The field has no box of its own, so the row's rule is what shows it has the keyboard. */
	&:focus-within {
		border-bottom-color: #79876b;
	}

	input {
		flex: 1;
		min-width: 0;
		padding: 0;
		border: none;
		outline: none;
		background: transparent;
		color: var(--app-text);
		font: inherit;
		font-size: 0.8em;
		user-select: text;
		-webkit-user-select: text;
	}
}

.no-match {
	padding: 15px;
	font-size: 0.8em;
	font-style: italic;
	color: var(--app-text-dim);
}

.last-opened-mark {
	flex-shrink: 0;
	font-size: 0.55em;
	font-style: italic;
	white-space: nowrap;
	color: var(--app-text-dim);
}

.project-timeline-row-container {
	position: relative;
	display: flex;
	flex-direction: row;
	align-items: center;
	padding: 15px 195px 15px 15px;
	gap: 12px;
	transition-duration: .4s;
}

.timeline-color-dot {
	flex-shrink: 0;
	width: 10px;
	height: 10px;
	border-radius: 50%;
	opacity: 0.85;
}

.project-timeline-row-container:hover {
	background-color: #5277fb22;
	color: #ba45a4ee;
	cursor: pointer;
	transition-duration: .4s;
}

.row-action-buttons {
	position: absolute;
	right: 15px;
	top: 50%;
	transform: translateY(-50%);
	display: flex;
	flex-direction: row;
	align-items: center;
	justify-content: flex-end;
	overflow: hidden;

	width: 34px;
	height: 34px;
	padding: 2px;
	border-radius: 20px;

	transition: width 0.4s cubic-bezier(0.25, 1, 0.5, 1), background-color 0.2s;
}

.row-action-buttons.visible {
	width: 140px;
	background-color: rgba(121, 135, 107, 0.1);
}

.ellipsis-button {
	order: 2;
	z-index: 10;
	flex-shrink: 0;
}

.hidden-buttons-group {
	display: flex;
	flex-direction: row;
	align-items: center;
	order: 1;
	gap: 4px;

	opacity: 0;
	transform: translateX(15px);
	transition: opacity 0.15s ease 0s, transform 0.2s ease 0s;
}

.row-action-buttons.visible .hidden-buttons-group {
	opacity: 1;
	transform: translateX(0);
	transition: opacity 0.25s ease 0.1s, transform 0.25s ease 0.1s;
}

.row-action-button {
	display: flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
}

.button-icon {
	fill: #79876b;
	color: #79876b;
	padding: 4px;
	border-radius: 20px;
	transition: all 0.2s ease;

	&:hover {
		background-color: rgba(121, 135, 107, 0.2);
		border-radius: 20px;
		color: #ba45a4;
		fill: #ba45a4;
	}

	&.button-icon--danger:hover {
		color: #f87171;
		fill: #f87171;
		background-color: rgba(239, 68, 68, 0.15);
	}
}

.row-action-buttons.visible .toggle-icon {
	transform: rotate(90deg);
	color: #ba45a4;
}
</style>
