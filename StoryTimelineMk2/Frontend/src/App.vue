<script setup lang="ts">
	import ProjectContainer from "./components/ProjectContainer.vue";
	import SplashTitle from "./components/SplashTitle.vue";
	import WindowTitleBar from "./components/WindowTitleBar.vue";
	import { BackendAPI, logError, type BridgeError } from "./bridge/api";
	import { ref, onMounted } from "vue";
	import { PhTrayArrowUp, PhTrayArrowDown, PhFileArrowDown, PhGitDiff, PhPlusCircle, PhPlayCircle, PhCalendarDots, PhCalendarCheck, PhCalendarBlank, PhGear, PhDatabase } from "@phosphor-icons/vue";
	import { useTimelineStore } from '@/stores/timelineStore';
	import AppSettingsModal from './components/AppSettingsModal.vue';
	import NotificationContainer from './components/NotificationContainer.vue';
	import HoverTip from '@/components/HoverTip.vue';
	import AuthorReminderModal from './components/AuthorReminderModal.vue';
	import SelectCalendarModal from './components/SelectCalendarModal.vue';
	import CalendarManagerModal from './components/CalendarManagerModal.vue';
	import DbImportModal from './components/DbImportModal.vue';
	import ConfirmModal from './components/ConfirmModal.vue';
	import ImportTimelineModal from './components/ImportTimelineModal.vue';
	import SessionChangesImportModal from './components/SessionChangesImportModal.vue';
	import type { ImportPreview, TimelineImportPreview, SessionChangePreview } from '@/types/models';
	import { useAppTheme } from '@/utils/useAppTheme';

	const store = useTimelineStore();
	useAppTheme();

	const newProjectOpen = ref<boolean>(false)
	const dbMenuOpen = ref<boolean>(false)
	const showAppSettings = ref(false)
	const showCalendarManager = ref(false)
	const newProjectTitle = ref('')
	const hasCustomCal = ref(false)

	const showAuthorModal = ref(false)
	const showCalendarModal = ref(false)
	const pendingTitle = ref('')
	const pendingAuthor = ref('')
	const pendingCalendarId = ref<string | null>(null)

	const dbImportPreview = ref<ImportPreview | null>(null)
	const timelineImportPreview = ref<TimelineImportPreview | null>(null)
	const sessionImportPreview = ref<SessionChangePreview | null>(null)

	const showExportDb = ref(false)
	const exportDbMedia = ref(false)

	/** The page's notice dialog, shared with the store so its components can raise one too. */
	function notice(title: string, message: string) {
		store.loadNotice = { title, message }
	}
	const why = (e: unknown) => (e instanceof Error ? e.message : String(e))

	// Which timeline the writer was in last, for the mark on its row. Kept per browser profile, like lastAuthor.
	const lastOpened = ref(Number(localStorage.getItem('lastOpenedTimeline')) || 0)
	function openTimeline(id: number) {
		lastOpened.value = id
		localStorage.setItem('lastOpenedTimeline', String(id))
		BackendAPI.OpenTimeline(id)
	}

	async function HandleImportDatabase() {
		try {
			const result = await BackendAPI.BrowseAndPreviewImport()
			if (result?.status === 'ok' && result.preview) {
				dbImportPreview.value = result.preview
			}
		} catch (e) {
			void logError('App: BrowseAndPreviewImport', e)
			notice('That database could not be read', why(e))
		}
	}

	async function executeImport(path: string) {
		try {
			const res = await BackendAPI.ExecuteImportDB(path)
			dbMenuOpen.value = false
			await HandleGetTimelines()
			// A legacy backup can carry rows this schema will not take. The import worked, so this
			// is a notice and not an error — but missing items have to be explained, or they read
			// as a bug in the app instead of the age of the file.
			if (res?.skipped) {
				notice('Import finished, with gaps',
					`${res.skipped} part(s) of that backup could not be imported — it is an older file ` +
					`than this version of Story Timeline expects. Everything else came across.` +
					(res.logPath ? `\n\nWhat was skipped is listed in the error log:\n${res.logPath}` : ''))
			}
		} catch (e) {
			void logError('App: ImportDB', e)
			// reported: the backend already showed its own error-report dialog for this failure
			if (!(e as BridgeError).payload?.reported) {
				notice('Database import failed', why(e))
			}
		} finally {
			dbImportPreview.value = null
		}
	}

	function HandleExportDatabase() {
		exportDbMedia.value = false
		showExportDb.value = true
	}

	async function runExportDatabase() {
		showExportDb.value = false
		try {
			await BackendAPI.ExportFullDB(exportDbMedia.value)
		} catch (e) {
			void logError('App: ExportFullDB', e)
			notice('Database export failed', why(e))
		}
	}

	// The bridge rejects whatever the backend calls an error, so each of these catches: the global net
	// would say it in a bare alert and leave the preview dialog open with nothing behind it.
	const NO_REPLY = 'No response from the backend — check the application log.'

	async function HandleImportTimeline() {
		try {
			const result = await BackendAPI.BrowseAndPreviewTimelineImport()
			if (result?.status === 'ok' && result.preview) {
				timelineImportPreview.value = result.preview
			}
		} catch (e) {
			void logError('App: BrowseAndPreviewTimelineImport', e)
			notice('That timeline file could not be read', why(e))
		}
	}

	async function executeTimelineImport(path: string) {
		try {
			const result = await BackendAPI.ImportTimeline(path)
			if (result?.status !== 'ok') throw new Error(result?.message ?? NO_REPLY)
			await HandleGetTimelines()
		} catch (e) {
			void logError('App: ImportTimeline', e)
			notice('Timeline import failed', why(e))
		} finally {
			timelineImportPreview.value = null
		}
	}

	// BL-33: a co-writer's .stlc file — what a session changed, not a whole timeline.
	async function HandleImportSessionChanges() {
		try {
			const result = await BackendAPI.BrowseAndPreviewSessionChanges()
			if (result?.status === 'ok' && result.preview) {
				sessionImportPreview.value = result.preview
			} else if (result?.status !== 'cancelled') {
				throw new Error(result?.message ?? NO_REPLY)
			}
		} catch (e) {
			void logError('App: BrowseAndPreviewSessionChanges', e)
			notice('Could not read that changes file', why(e))
		}
	}

	async function executeSessionImport(path: string, decisions: Record<string, string>) {
		try {
			const result = await BackendAPI.ApplySessionChanges(path, decisions)
			if (result?.status !== 'ok' || !result.result) throw new Error(result?.message ?? NO_REPLY)
			const { applied, kept, dropped } = result.result
			await HandleGetTimelines()
			notice('Changes applied',
				`Applied ${applied} change(s).` +
					(kept ? `
Kept ${kept} of your own version(s).` : '') +
					(dropped ? `
${dropped} link(s) were dropped — this copy has no matching character, story or chapter.` : ''),
			)
		} catch (e) {
			void logError('App: ApplySessionChanges', e)
			notice('Applying the changes failed', why(e))
		} finally {
			sessionImportPreview.value = null
		}
	}

	function toggleDbMenu() {
		dbMenuOpen.value = !dbMenuOpen.value
	}

	async function HandleToggleNewProject() {
		newProjectOpen.value = !newProjectOpen.value;
	}

	async function HandleStartProject() {
		const title = newProjectTitle.value.trim() || 'New Project'
		pendingTitle.value = title
		pendingAuthor.value = localStorage.getItem('lastAuthor') ?? ''
		pendingCalendarId.value = null

		if (!pendingAuthor.value) {
			showAuthorModal.value = true
		} else if (hasCustomCal.value) {
			showCalendarModal.value = true
		} else {
			await doCreateTimeline()
		}
	}

	function onAuthorResult(author: string) {
		showAuthorModal.value = false
		pendingAuthor.value = author
		if (hasCustomCal.value) {
			showCalendarModal.value = true
		} else {
			doCreateTimeline()
		}
	}

	function onCalendarSelected(calId: string) {
		showCalendarModal.value = false
		pendingCalendarId.value = calId
		doCreateTimeline()
	}

	function onCalendarSkipped() {
		showCalendarModal.value = false
		doCreateTimeline()
	}

	async function doCreateTimeline() {
		// Remembered before the create: the author was asked for, and a failed create must not ask again.
		if (pendingAuthor.value) {
			localStorage.setItem('lastAuthor', pendingAuthor.value)
		}
		let id: number
		try {
			id = await BackendAPI.CreateNewProject(
				pendingTitle.value,
				pendingAuthor.value,
				pendingCalendarId.value ?? undefined
			)
			// -1 is the backend refusing a name already in use. It used to do nothing at all; the bar
			// now stays open with the name in it, ready to be changed.
			if (id < 0) {
				notice('That name is taken', `There is already a timeline called “${pendingTitle.value}”. Give this one another name.`)
				return
			}
		} catch (e) {
			void logError('App: CreateNewProject', e)
			notice('The timeline could not be created', why(e))
			return
		}
		newProjectTitle.value = ''
		hasCustomCal.value = false
		newProjectOpen.value = false
		await HandleGetTimelines()
		// A new timeline is made to be written in, so it opens; its row is there for the way back.
		if (id > 0) openTimeline(id)
	}

	async function HandleGetTimelines() {
		try {
			await store.loadTimelines()
		} catch (e) {
			void logError('App: GetAllTimelines', e)
			notice('The timelines could not be loaded', why(e))
		}
	}

	onMounted(() => {
		HandleGetTimelines();
	})
</script>


<template>
	<div id="center">
		<WindowTitleBar title="Story Timeline" />
		<SplashTitle />
		<ProjectContainer
			:timelines="store.projects"
			:item-counts="store.projectItemCounts"
			:last-opened="lastOpened"
			@refresh="HandleGetTimelines"
			@open="openTimeline"
		/>
		<div id="bottom-menu-container">
			<div id="import-export-container">
				<div id="db-menu-container">
					<div id="db-menu-btn" @click="toggleDbMenu" :data-tip="dbMenuOpen ? 'Close DB menu' : 'Database'">
						<PhDatabase
							class="button-icon"
							:class="{ 'db-active': dbMenuOpen }"
							:size="36"
							color="#79876b"
						/>
					</div>
					<div id="db-menu-panel" :class="{ open: dbMenuOpen }">
						<div v-on:click="HandleImportDatabase()" data-tip="Import / restore database">
							<PhTrayArrowDown class="button-icon" :size="36" color="#79876b" />
							<span class="menu-label">Import Database</span>
						</div>
						<div v-on:click="HandleExportDatabase()" data-tip="Export full database">
							<PhTrayArrowUp class="button-icon" :size="36" color="#79876b" />
							<span class="menu-label">Export Database</span>
						</div>
						<div v-on:click="HandleImportTimeline()" data-tip="Import timeline (.stlm)">
							<PhFileArrowDown class="button-icon" :size="36" color="#79876b" />
							<span class="menu-label">Import Timeline</span>
						</div>
						<div v-on:click="HandleImportSessionChanges()" data-tip="Import session changes (.stlc)">
							<PhGitDiff class="button-icon" :size="36" color="#79876b" />
							<span class="menu-label">Import Changes</span>
						</div>
					</div>
				</div>
				<div @click="showCalendarManager = true" data-tip="Manage Calendars">
					<PhCalendarBlank class="button-icon" :size="36" color="#79876b" />
				</div>
				<div id="app-settings-btn" @click="showAppSettings = true" data-tip="App Settings">
					<PhGear class="button-icon" :size="36" color="#79876b" />
				</div>
			</div>

			<div id="new-project-container" :class="{'open': newProjectOpen}">
				<div v-on:click="HandleToggleNewProject()">
					<PhPlusCircle
						class="button-icon"
						id="new-project-open-button"
						:class="{'open': newProjectOpen}"
						:size="42"
						color="#79876b"
					/>
				</div>

				<!-- inert: when WebView2 gets focus on first show, Chromium focuses the first focusable element
				     (this hidden input) and scrolls the overflow:hidden container, pushing the + button out of view -->
				<div id="new-project-setup" :inert="!newProjectOpen">
					<input id="new-project-title" type="text" placeholder="Project name..." v-model="newProjectTitle" />

					<div id="checkbox-div">
						<input name="CustomCal" id="custom-cal" type="checkbox" v-model="hasCustomCal" aria-label="Has custom calendar" />
						<label class="cal-icon-label" data-tip="Has custom calendar" for="custom-cal">
							<component :is="hasCustomCal ? PhCalendarCheck : PhCalendarDots" :size="24" :weight="hasCustomCal ? 'bold' : 'regular'" />
						</label>
					</div>

					<div id="start-project-button" v-on:click="HandleStartProject()">
						<PhPlayCircle class="button-icon" :size="42" color="#79876b" />
					</div>
				</div>
			</div>
		</div>
	<AppSettingsModal
		v-if="showAppSettings"
		@close="showAppSettings = false"
		@refresh="HandleGetTimelines"
	/>
	<NotificationContainer />
	<AuthorReminderModal v-if="showAuthorModal" @set="onAuthorResult" @skip="onAuthorResult('')" />
	<SelectCalendarModal v-if="showCalendarModal" @selected="onCalendarSelected" @skipped="onCalendarSkipped" />
	<CalendarManagerModal v-if="showCalendarManager" @close="showCalendarManager = false" />
	<DbImportModal
		v-if="dbImportPreview"
		:preview="dbImportPreview"
		@close="dbImportPreview = null"
		@confirm="executeImport"
	/>
	<ImportTimelineModal
		v-if="timelineImportPreview"
		:preview="timelineImportPreview"
		@close="timelineImportPreview = null"
		@confirm="executeTimelineImport"
	/>
	<SessionChangesImportModal
		v-if="sessionImportPreview"
		:preview="sessionImportPreview"
		@close="sessionImportPreview = null"
		@confirm="executeSessionImport"
	/>
	<ConfirmModal
		v-if="showExportDb"
		title="Export Database"
		message="Saves a copy of everything — every project, character, calendar and setting."
		confirm-label="Choose destination & export"
		@cancel="showExportDb = false"
		@confirm="runExportDatabase"
	>
		<label class="export-db-option">
			<input type="checkbox" v-model="exportDbMedia" />
			<span>Include media files
				<span class="hint">(pictures and their thumbnails; a much bigger <code>.stlm</code> file)</span>
			</span>
		</label>
	</ConfirmModal>
	<ConfirmModal
		v-if="store.loadNotice"
		:title="store.loadNotice.title"
		:message="store.loadNotice.message"
		hide-cancel
		@confirm="store.loadNotice = null"
		@cancel="store.loadNotice = null"
	/>
	<div id="db-menu-backdrop" v-if="dbMenuOpen" @click="dbMenuOpen = false"></div>
	<HoverTip />
	</div>
</template>

<style scoped lang="scss">

	/* Slot content inside ConfirmModal — it carries this file's scope id, so it is styled here.
	   Padding picks up where .confirm-msg leaves off so the checkbox lines up under the message. */
	.export-db-option {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 0 20px 16px;
		cursor: pointer;
		font-size: 0.82rem;
		line-height: 1.45;
		color: var(--app-text, #e2e8f0);

		input[type="checkbox"] {
			width: 15px;
			height: 15px;
			margin-top: 2px;
			cursor: pointer;
			accent-color: var(--app-accent, #3b6ec4);
		}

		.hint {
			color: var(--app-text-dim, #4a6080);
		}
	}

	#center {
		display: flex;
		position: relative;
		flex-direction: column;
		justify-self: stretch;
		align-items: center;
		width: 100%;
		height: 100vh;
	}

	#bottom-menu-container {
		position: relative; /* Changed from inherit for stability */
		display: flex;
		flex-direction: row;
		justify-content: space-between;
		align-items: center;
		width: 100%;
		margin-top: 22px;
	}

	#import-export-container {
		display: flex;
		gap: 12px;
		margin-left: 20px;
		align-items: center;
	}

	#db-menu-container {
		display: flex;
		align-items: center;
		position: relative;
		z-index: 11;
	}

	#db-menu-panel {
		display: flex;
		gap: 12px;
		max-width: 0;
		overflow: hidden;
		transition: max-width 0.35s cubic-bezier(0.25, 1, 0.5, 1), margin-left 0.35s ease;
		margin-left: 0;

		> div {
			display: flex;
			flex-direction: column;
			align-items: center;
			gap: 2px;
			opacity: 0;
			transform: translateX(-6px);
			transition: opacity 0.2s ease, transform 0.2s ease;
			pointer-events: none;
		}
	}

	#db-menu-panel.open {
		max-width: 400px;
		margin-left: 12px;

		> div {
			opacity: 1;
			transform: translateX(0);
			pointer-events: auto;
			transition-delay: 0.15s;
		}
	}

	.menu-label {
		font-size: 9px;
		color: #79876b;
		white-space: nowrap;
		user-select: none;
	}

	#db-menu-backdrop {
		position: fixed;
		inset: 0;
		z-index: 10;
		background: transparent;
		cursor: default;
	}

	.db-active {
		filter: brightness(1.4);
	}

	/* Base interactive button styling for all of them */
	.button-icon {
		cursor: pointer;
		transition: transform 0.2s ease, filter 0.2s ease;
	}
	.button-icon:hover {
		filter: brightness(1.1);
		transform: scale(1.05); /* Subtle pop on hover */
		fill: #762f69 !important;
	}

	/* The expanding container */
	#new-project-container {
		display: flex;
		align-items: center;
		margin-right: 20px;
		width: 42px;
		height: 48px;
		overflow: hidden;
		/* This cubic-bezier gives it a sleek, snappy "whip" motion */
		transition: width 0.45s cubic-bezier(0.25, 1, 0.5, 1);
	}

	#new-project-container.open {
		width: 480px; /* Adjusted slightly so it matches standard flex content */
	}

	/* FIXING THE "UNDER THE RUG" SLIDE:
	We wrap the form and fade it in *only* when open, preventing text-squeezing */
	#new-project-setup {
		display: flex;
		align-items: center;
		gap: 15px;
		margin-left: 15px;
		opacity: 0;
		transform: translateX(10px);
		transition: opacity 0.2s ease, transform 0.3s ease;
		pointer-events: none; /* Block clicks while hidden */
	}

	#new-project-container.open #new-project-setup {
		opacity: 1;
		transform: translateX(0);
		pointer-events: auto;
		/* Delay the form fade slightly until the bar is wide enough */
		transition-delay: 0.15s;
	}

	#new-project-setup input[type="text"] {
		font-size: 1.2em; /* 2em was massive, making it hard to fit everything */
		padding: 6px 10px;
		border: 1px solid #ccc;
		border-radius: 6px;
		outline: none;
		flex-grow: 1;
	}

	/* THE PLUS TO X BUTTON */
	#new-project-open-button {
		cursor: pointer;
		transition: transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1); /* Bouncy rotation */
	}

	#new-project-open-button.open {
		transform: rotate(45deg);
	}

	/* THE WIGGLE: When it's an X (open), hovering shakes it gently */
	#new-project-open-button.open:hover {
		animation: gentle-wiggle 0.3s ease-in-out infinite alternate;
	}

	@keyframes gentle-wiggle {
		0% { transform: rotate(41deg); }
		100% { transform: rotate(49deg); }
	}

	/* CLEAN CALENDAR CHECKBOX STYLING */
	#checkbox-div {
		display: flex;
		align-items: center;
		position: relative;
	}

	/* Hide the ugly native checkbox completely */
	#custom-cal {
		position: absolute;
		opacity: 0;
		cursor: pointer;
		height: 0;
		width: 0;
	}

	/* Use the label as the button wrapper */
	.cal-icon-label {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 6px;
		border-radius: 6px;
		cursor: pointer;
		/* The same surface as the name box beside it, so the pair follows the theme together. */
		background: var(--app-field-bg);
		color: #79876b;
		transition: all 0.2s ease;
		border: 1px solid #ccc;
	}

	/* Hover state for the fake checkbox button */
	.cal-icon-label:hover {
		background: var(--app-hover-bg);
		box-shadow: 0 0 0 4px rgba(121, 135, 107, 0.15);
	}

	/* Active/Checked State: When the checkbox is checked, light up the label! */
	#custom-cal:checked + .cal-icon-label {
		background: #79876b;
		color: #ffffff;
		border-color: #637056;
	}
</style>
