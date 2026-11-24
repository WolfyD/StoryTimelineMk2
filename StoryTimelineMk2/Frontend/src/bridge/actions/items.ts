import type {
	ItemForEdit,
	Tag,
	Calendar,
	CharacterItem,
	MediaItem,
	TimelineItem,
	FilterRule,
	FilterPreset,
	BulkItemEdit,
	HiddenRange,
	TimelineNote,
} from '@/types/models';
import { request, send } from '../transport';

/**
 * Items and what hangs off them: the editor, tags, pictures, notes, hidden ranges, bulk
 * edits, filters and presets, and the year calendar's items.
 */
export const items = {
	// --- EditItem ---

	async GetItemForEdit(timelineId: number, itemId: string | null, typeId: number = 1) {
		return await request<ItemForEdit>('GetItemForEdit', { timelineId, itemId, typeId });
	},

	async SaveItem(
		item: TimelineItem,
		tagNames: string[],
		characterAppearances: {
			CharacterId: string;
			Role: string | null;
			AutoDetected?: boolean;
			MentionedOnly?: boolean;
		}[],
		storyRefs: string[],
		chapterRefs: string[]
	) {
		return await request<{ status: string; itemId: string; message?: string }>('SaveItem', {
			item,
			tagNames,
			characterAppearances,
			storyRefs,
			chapterRefs,
		});
	},

	async SearchTags(query: string) {
		return await request<Tag[]>('SearchTags', { query });
	},

	/** Most-used tags of a timeline, busiest first */
	async GetTopTags(timelineId: number, limit = 8) {
		return await request<Tag[]>('GetTopTags', { timelineId, limit });
	},

	async GetTagList() {
		return await request<{ Id: number; Name: string; UsageCount: number }[]>('GetTagList', {});
	},

	async RenameTag(id: number, name: string) {
		return await request<{ status: string; message?: string }>('RenameTag', { id, name });
	},

	async DeleteTag(id: number) {
		return await request<{ status: string; unlinked?: number; message?: string }>('DeleteTag', { id });
	},

	/** Every item carrying `fromId` carries `intoId` instead, and `fromId` is gone. */
	async MergeTag(fromId: number, intoId: number) {
		return await request<{ status: string }>('MergeTag', { fromId, intoId });
	},

	/** Just the calendar, for windows that need dates but not the whole project. */
	async GetTimelineCalendar(timelineId: number) {
		return await request<Calendar | null>('GetTimelineCalendar', { timelineId });
	},

	async GetTimelineCharacters(timelineId: number) {
		return await request<CharacterItem[]>('GetTimelineCharacters', { timelineId });
	},

	async GetAllPictures() {
		return await request<MediaItem[]>('GetAllPictures', {});
	},

	async LinkImageToItem(pictureId: string, itemId: string) {
		return await request<{ status: string; message?: string }>('LinkImageToItem', { pictureId, itemId });
	},

	async AddImageToItem(itemId: string) {
		return await request<{ status: string; message?: string; Pictures?: MediaItem[] }>('AddImageToItem', { itemId });
	},

	async RemoveImageFromItem(pictureId: string, itemId: string) {
		return await request<{ status: string; message?: string }>('RemoveImageFromItem', { pictureId, itemId });
	},

	async DeleteItem(itemId: string) {
		return await request<{ status: string }>('DeleteItem', { itemId });
	},

	async SaveNote(note: TimelineNote) {
		return await request<{ status: string; noteId: string }>('SaveNote', note);
	},

	async DeleteNote(noteId: string) {
		return await request<{ status: string }>('DeleteNote', { noteId });
	},

	async SaveHiddenRange(timelineId: number, startYear: number, endYear: number, label: string | null = null, id = 0) {
		return await request<{ status: string; range?: HiddenRange }>('SaveHiddenRange', { timelineId, startYear, endYear, label, id });
	},

	async DeleteHiddenRange(id: number) {
		return await request<{ status: string }>('DeleteHiddenRange', { id });
	},

	async ShiftTimelineItems(timelineId: number, delta: number) {
		return await request<{ status: string; affected?: number }>('ShiftTimelineItems', { timelineId, delta });
	},

	/** BL-88: the Archive's bulk edit. Every field left out is left alone; each item then comes
	 *  back as an ItemSaved push. */
	async BulkEditItems(edit: BulkItemEdit) {
		return await request<{ status: string; affected: number }>('BulkEditItems', edit);
	},

	/** Overwrites the LOD visibility mask of every item of the timeline */
	async SetTimelineItemsLodMask(timelineId: number, mask: number) {
		return await request<{ status: string; affected?: number; message?: string }>('SetTimelineItemsLodMask', { timelineId, mask });
	},

	// --- Filter rules ---

	async GetFilterRules(timelineId: number) {
		return await request<{ status: string; rules: FilterRule[] }>('GetFilterRules', { timelineId });
	},

	async SaveFilterRule(rule: FilterRule) {
		return await request<{ status: string }>('SaveFilterRule', rule);
	},

	async DeleteFilterRule(id: string) {
		return await request<{ status: string }>('DeleteFilterRule', { id });
	},

	// --- Filter presets ---

	async GetFilterPresets() {
		return await request<{ status: string; presets: FilterPreset[] }>('GetFilterPresets', {});
	},

	async SaveFilterPreset(preset: FilterPreset) {
		return await request<{ status: string }>('SaveFilterPreset', preset);
	},

	async DeleteFilterPreset(id: string) {
		return await request<{ status: string }>('DeleteFilterPreset', { id });
	},

	OpenAddEditItemWindow(timelineId: number, itemId: string | null) {
		send('OpenAddEditItemWindow', { timelineId, itemId })
	},

	/** `year`: the one in view, which the window opens on; later years follow by SetCalendarYear. */
	async OpenYearCalendarWindow(timelineId: number, calendarId: string, year: number) {
		return await request<{ status: string }>('OpenYearCalendarWindow', { timelineId, calendarId, year });
	},

	async GetItemsForYear(timelineId: number, year: number) {
		return await request<{ status: string; items: TimelineItem[] }>('GetItemsForYear', { timelineId, year });
	},

	SetCalendarYear(year: number) {
		send('SetCalendarYear', { year });
	},
};
