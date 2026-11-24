import type {
	Calendar,
	ChromeTheme,
	SavedAppTheme,
} from '@/types/models';
import { request, send } from '../transport';

/**
 * App-wide: fonts, calendars, app config and themes, the data folder, backups made by hand,
 * notifications and achievements, misc settings, the window chrome and updates.
 */
export const app = {
	async GetSystemFonts() {
		return await request<string[]>('GetSystemFonts', {});
	},

	async GetCalendarList() {
		return await request<{ Id: string; Name: string; UsageCount: number }[]>('GetCalendarList', {});
	},

	async GetCalendarById(id: string) {
		return await request<Calendar>('GetCalendarById', { id });
	},

	async SaveCalendar(calendar: object) {
		return await request<{ status: string; message?: string }>('SaveCalendar', calendar);
	},

	async DeleteCalendar(id: string) {
		return await request<{ status: string; reassigned?: number; message?: string }>('DeleteCalendar', { id });
	},

	/** Native save dialog. `{ id }` exports a stored calendar, `{ calendar }` the editor's unsaved state. */
	async ExportCalendar(payload: { id: string } | { calendar: object }) {
		return await request<{ status: string; path?: string; message?: string }>('ExportCalendar', payload);
	},

	/** Native open dialog; always creates a new calendar. */
	async ImportCalendar() {
		return await request<{ status: string; calendarId?: string; name?: string; nameCollision?: boolean; message?: string }>('ImportCalendar', {});
	},

	async GetAppConfig() {
		return await request<{ DataRoot: string; DbPath: string; MediaFolder: string; chromeTheme: ChromeTheme; themeInitialized: boolean; systemPrefersDark: boolean; performantPanning: boolean; showAchievementPopups: boolean; achievementSound: boolean; themes?: SavedAppTheme[]; activeThemeId?: string | null }>('GetAppConfig', {});
	},

	async SaveChromeTheme(theme: ChromeTheme) {
		return await request<{ status: string }>('SaveChromeTheme', theme);
	},

	/** The user's own themes and which theme the applied one came from (D-49), replaced whole. */
	async SaveAppThemes(themes: SavedAppTheme[], activeThemeId: string | null) {
		return await request<{ status: string }>('SaveAppThemes', { themes, activeThemeId });
	},

	async SavePerformantPanning(value: boolean) {
		return await request<{ status: string }>('SavePerformantPanning', { value });
	},

	async SaveTimelineMinimised(timelineId: number, minimised: boolean) {
		return await request<{ status: string }>('SaveTimelineMinimised', { timelineId, minimised });
	},

	async BrowseDataFolder() {
		return await request<{ path: string | null }>('BrowseDataFolder', {});
	},

	async SetDataRoot(path: string) {
		return await request<{ status: string; message?: string; path?: string }>('SetDataRoot', { path });
	},

	/** Replies `exists` when the folder already holds a database; ask, then call again with `overwrite`. */
	async MoveDataFolder(path: string, overwrite = false) {
		return await request<{ status: string; message?: string; path?: string }>('MoveDataFolder', { path, overwrite });
	},

	OpenDataFolder() {
		send('OpenDataFolder', {});
	},

	async CreateBackup(includeMedia: boolean) {
		return await request<{ status: string; message?: string; path?: string }>('CreateBackup', { includeMedia });
	},

	// --- Notification settings (read back through GetAppConfig) ---

	async SaveNotificationSettings(showAchievementPopups: boolean, achievementSound: boolean) {
		return await request<{ status: string }>('SaveNotificationSettings', { showAchievementPopups, achievementSound })
	},

	// --- Achievement dev tools ---

	async TriggerTestAchievement(key: string) {
		return await request<{ status: string }>('TriggerTestAchievement', { key })
	},

	async TriggerRandomAchievement() {
		return await request<{ status: string }>('TriggerRandomAchievement', {})
	},

	async TriggerRandomMilestone() {
		return await request<{ status: string }>('TriggerRandomMilestone', {})
	},

	async ListAchievementKeys() {
		return await request<{ key: string; title: string; tier: string }[]>('ListAchievementKeys', {})
	},

	// --- Misc settings ---

	async GetMiscSetting(key: string, timelineId = 0) {
		return await request<{ status: string; value: string | null }>('GetMiscSetting', { key, timelineId });
	},

	async SetMiscSetting(key: string, value: string, timelineId = 0) {
		return await request<{ status: string }>('SetMiscSetting', { key, value, timelineId });
	},

	// Window chrome (borderless) — fire-and-forget, no response needed
	WindowMinimize()        { send('WindowMinimize', {}) },
	WindowMaximizeRestore() { send('WindowMaximizeRestore', {}) },
	WindowClose()           { send('WindowClose', {}) },
	WindowStartDrag()       { send('WindowStartDrag', {}) },

	async WindowGetMaximized() {
		return await request<{ isMaximized: boolean }>('WindowGetMaximized', {});
	},
	async WindowGetTopMost() {
		return await request<{ isTopmost: boolean }>('WindowGetTopMost', {});
	},
	WindowSetTopMost(topmost: boolean) { send('WindowSetTopMost', { topmost }) },

	async CheckForUpdates() {
		return await request<{
			status: string;
			updateAvailable: boolean;
			version?: string;
			url?: string;
			notes?: string;
		}>('CheckForUpdates', {});
	},
	async SkipVersion(version: string) {
		return await request<{ status: string }>('SkipVersion', { version });
	},
	OpenExternalUrl(url: string) { send('OpenExternalUrl', { url }) },
};
