import type {
	FullTimelineProject,
	TimelineProjectContainer,
	LayoutSettings,
	ImportPreview,
	BackupSettings,
	TimelineImportPreview,
	SessionHistory,
	SessionChangeSummary,
	SessionChangePreview,
	SessionApplyResult,
} from '@/types/models';
import { request, send } from '../transport';

/**
 * Timelines and their settings: the landing page's list, import and export, backups, a
 * timeline's own settings and layouts, and the session changes (BL-33).
 */
export const timelines = {
	// --- Timeline list ---

	async BrowseAndPreviewImport() {
		return await request<{ status: string; preview?: ImportPreview }>('BrowseAndPreviewImport', {});
	},

	async ExecuteImportDB(path: string) {
		// `skipped` counts what a legacy backup could not bring across; `logPath` is where the
		// detail went. Both are absent on a v2 backup, which is all-or-nothing.
		return await request<{
			status: string;
			message?: string;
			reported?: boolean;
			skipped?: number;
			logPath?: string;
		}>('ExecuteImportDB', { path });
	},

	async ExportFullDB(includeMedia: boolean) {
		return await request<{ status: string; message?: string; path?: string }>('ExportFullDB', { includeMedia });
	},

	async GetBackupSettings() {
		return await request<BackupSettings>('GetBackupSettings', {});
	},

	async SaveBackupSettings(interval: string) {
		return await request<{ status: string }>('SaveBackupSettings', { interval });
	},

	OpenBackupsFolder() {
		send('OpenBackupsFolder', {});
	},

	async BrowseAndPreviewTimelineImport() {
		return await request<{ status: string; preview?: TimelineImportPreview }>('BrowseAndPreviewTimelineImport', {});
	},

	async ImportTimeline(path: string) {
		return await request<{ status: string; message?: string }>('ImportTimeline', { path });
	},

	async GetAllTimelines() {
		return await request<TimelineProjectContainer>('GetAllTimelines', { args: [] });
	},

	async CreateNewProject(title: string, author?: string, calendarId?: string) {
		return await request<number>('CreateProject', { title, author: author ?? '', calendarId: calendarId ?? null });
	},

	async OpenTimeline(id: number) {
		send('OpenTimeline', { id });
	},

	/**
	 * BL-15 phase 3: the appearances window — the BL-66 read-only timeline narrowed to one
	 * character, so a writer can read their life without the rest of the world in the way.
	 */
	OpenCharacterTimeline(timelineId: number, characterId: string) {
		send('OpenTimeline', { id: timelineId, readOnly: true, characterId });
	},

	async LoadTimelineData(id: number) {
		return await request<FullTimelineProject>('GetTimelineData', { id });
	},

	async GetLayoutSettingsList() {
		return await request<{ Id: string; Name: string; IsBuiltin?: boolean }[]>('GetLayoutSettingsList', {});
	},

	async DeleteTimeline(id: number) {
		return await request<{ status: string }>('DeleteTimeline', { id });
	},

	async DuplicateTimeline(id: number, newTitle: string) {
		return await request<{ status: string; newId?: number }>('DuplicateTimeline', { id, newTitle });
	},

	async SaveTimelineInfo(id: number, title: string, author: string, description: string, startYear: number, color: string | null, calendarId?: string) {
		return await request<{ status: string }>('SaveTimelineInfo', { id, title, author, description, startYear, color, calendarId });
	},

	/** `characterId` exports that character's timeline alone — sent by the appearances window. */
	async ExportTimeline(id: number, includeIds: boolean, includeMedia = false, characterId?: string) {
		return await request<{ status: string; path?: string }>('ExportTimeline', { id, includeIds, includeMedia, characterId });
	},

	// ── BL-33: session changes ───────────────────────────────────────────────

	/** Every day this timeline was worked on, and where the last export stopped. */
	async GetSessionHistory(timelineId: number) {
		return await request<{ status: string; history?: SessionHistory }>('GetSessionHistory', { timelineId });
	},

	/** How much the given days changed, for the export tab. Nothing is written. */
	async GetSessionChanges(timelineId: number, days?: string[]) {
		return await request<{ status: string; summary?: SessionChangeSummary }>('GetSessionChanges', {
			timelineId,
			days,
		});
	},

	async ExportSessionChanges(timelineId: number, days?: string[]) {
		return await request<{ status: string; path?: string; message?: string }>('ExportSessionChanges', {
			timelineId,
			days,
		});
	},

	/** Picks a .stlc file and reports what applying it would do — collisions included. */
	async BrowseAndPreviewSessionChanges() {
		return await request<{ status: string; preview?: SessionChangePreview; message?: string }>(
			'BrowseAndPreviewSessionChanges',
			{},
		);
	},

	/** BL-88: deletes the sealed days that changed nothing. */
	async PruneSessionDays(timelineId: number) {
		return await request<{ status: string; pruned: number }>('PruneSessionDays', { timelineId });
	},

	/** BL-88: folds neighbouring sealed days into one; replies with the new history. */
	async MergeSessionDays(timelineId: number, days: string[]) {
		return await request<{ status: string; history: SessionHistory }>('MergeSessionDays', { timelineId, days });
	},

	/** `decisions` names only the items to keep as they are: `{ itemId: 'local' }`. */
	async ApplySessionChanges(path: string, decisions: Record<string, string>) {
		return await request<{ status: string; result?: SessionApplyResult; message?: string }>('ApplySessionChanges', {
			path,
			decisions,
		});
	},

	async SaveSettings(payload: {
		timelineId: number;
		pixelsPerSubtick: number;
		showGuides: boolean;
		displayRadius: number;
		isFullscreen: boolean;
		useCustomScaling: boolean;
		customScale: number;
		layoutPresetId: string;
		panSpeedMultiplier: number;
		panDeadzone: number;
		keyboardPanSpeed: number;
		defaultItemColor: string;
		headerMode: number;
	}) {
		return await request<{ status: string }>('SaveSettings', payload);
	},

	async ResetLayoutPreset(id: string) {
		return await request<{ status: string; layoutSettings?: LayoutSettings }>('ResetLayoutPreset', { id });
	},

	async GetLayoutSettingsById(id: string) {
		return await request<LayoutSettings>('GetLayoutSettingsById', { id });
	},

	/** The layout a timeline shows now: its own when locked to one, the app theme's otherwise. */
	async GetTimelineLayout(timelineId: number) {
		return await request<LayoutSettings | null>('GetTimelineLayout', { timelineId });
	},

	async CreateLayoutPreset(name: string, cloneFrom = 'ls_default') {
		return await request<{ status: string; preset?: { Id: string; Name: string }; layoutSettings?: LayoutSettings }>('CreateLayoutPreset', { name, cloneFrom });
	},

	async SaveLayoutSettings(ls: LayoutSettings) {
		return await request<{ status: string; layoutSettings?: LayoutSettings }>('SaveLayoutSettings', ls);
	},
};
