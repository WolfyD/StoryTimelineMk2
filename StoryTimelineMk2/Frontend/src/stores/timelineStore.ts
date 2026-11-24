import { defineStore } from 'pinia';
import { ref, computed, watch } from 'vue';
import { type TimelineProject, type TimelineProjectContainer, type TimelineItem, type FullTimelineProject, type TimelineSettings, type LodLevel, type Calendar, type LayoutSettings, type HiddenRange, type TimelineNote, type CharacterItem, type ItemTagLink, type ItemCharacterLink, type ItemStoryRefLink, type FilterRule, type FilterPreset, type FilterState } from '@/types/models';
import { BackendAPI, logError } from '@/bridge/api';
import { buildFormatRegistry, tickDistanceOf, MAX_YEAR, type CalendarFormatConfig, type FormatRegistryType } from '@/utils/timelineLayout';
import { parseCalendarConfig } from '@/utils/calendarDef';
import { applyFilters, buildItemDataMap } from '@/utils/filterMatcher';
import { relationOtherId } from '@/utils/characterRelations';
import { parseRailPins, type RailPins } from '@/utils/railPins';

interface LastDeletedState {
    item: TimelineItem;
    tagNames: string[];
    characterAppearances: { CharacterId: string; Role: string | null }[];
    storyRefs: string[];
    chapterRefs: string[];
}

/** Without the two boundary markers: they are the timeline's ends, not items anyone added. */
export const withoutMarkers = (list: TimelineItem[]) => list.filter(i => i.TypeId !== 8 && i.TypeId !== 9);

// The misc_settings rows the store reads and writes. Per timeline unless marked app-wide (timeline 0).
const REFERENCE_KEY = 'reference_timeline';
const YEAR_OFFSET_KEY = 'year_offset';
const YEAR_OFFSET_ON_KEY = 'year_offset_on';
const PANELS_KEY = 'panels_open';
const VIEW_KEY = 'last_view';   // "centre,lod"
const RAIL_PINS_KEY = 'rail_pins';   // app-wide: what the user pinned to the sidebar, and where
const FILTER_AND_KEY = 'filter_and_mode';
const FILTER_PANEL_KEY = 'filter_panel_open';
const FILTER_DISPLAY_KEY = 'filter_display_mode';   // app-wide
export const ON_SCREEN_CONTROLS_KEY = 'on_screen_controls';   // app-wide
export const LOW_RESOURCE_KEY = 'low_resource_mode';   // app-wide
export const SHOW_FPS_KEY = 'show_fps';   // app-wide

export const useTimelineStore = defineStore('timeline', () => {
	// ==========================================
	// 1. State (The raw data)
	// ==========================================
	const projects = ref<TimelineProject[]>([]);
	/** Items per timeline for the project list; null until the backend has said. */
	const projectItemCounts = ref<Record<number, number> | null>(null);
	const items = ref<TimelineItem[]>([]);
	const currentNowYear = ref<number>(0); // The center of the screen
	const zoomLevel = ref<number>(1.0);
	const isLoading = ref<boolean>(true);
	const title = ref<string>('Loading...');
	const author = ref<string>('Loading...');
	const currentProject = ref<TimelineProject>({} as TimelineProject);
	const settings = ref<TimelineSettings>();
	const layoutSettings = ref<LayoutSettings>();
	const fps = ref<number>(0);
	const visibleItems = ref<number>(0);
	const currentLodIndex = ref<number>(3);
	const currentLodTitle = ref<string>('Year');
	const lodProfile = ref<LodLevel[]>([]);
	const calendar = ref<Calendar>();
	const hiddenRanges = ref<HiddenRange[]>([]);
	const notes = ref<TimelineNote[]>([]);
	const lastDeleted = ref<LastDeletedState | null>(null);

	// Filter state
	const allTimelineTags = ref<{ TagId: number; TagName: string }[]>([]);
	const allTimelineCharacters = ref<CharacterItem[]>([]);
	const allTimelineStories = ref<{ StoryId: string; StoryTitle: string }[]>([]);
	const allTimelineColors = ref<string[]>([]);
	const itemTagMap = ref<Map<string, ItemTagLink[]>>(new Map());
	const itemCharacterMap = ref<Map<string, ItemCharacterLink[]>>(new Map());
	const itemStoryMap = ref<Map<string, ItemStoryRefLink[]>>(new Map());
	const itemPictureSet = ref<Set<string>>(new Set());
	const filterRules = ref<FilterRule[]>([]);
	const filterAndMode = ref<boolean>(false);
	const filterDisplayMode = ref<'hidden' | 'dimmed'>('hidden');
	const filterPanelOpen = ref<boolean>(false);
	const filterPresets = ref<FilterPreset[]>([]);
	const centerAbsoluteTime = ref<number>(0); // fractional center position (e.g. 1495.8), unlike currentNowYear which is floored
	const distanceFrom = ref<number | null>(null);
	const distanceTo = ref<number | null>(null);
	const notesDistanceTab = ref<'notes' | 'distance'>('notes');
	const showMeasureInTimeline = ref<boolean>(localStorage.getItem('showMeasureInTimeline') !== 'false');
	const viewportWidthPx = ref<number>(0); // pixel width of the main timeline canvas, used by minimap
	const pulseItemId = ref<string | null>(null);
	const performantPanning = ref<boolean>(true);
	// App-wide, not per timeline: both live in the misc-settings table under timeline 0.
	const onScreenControls = ref<boolean>(false);
	const lowResourceMode = ref<boolean>(false);
	const showFps = ref<boolean>(false);
	// The gallery, notes and contents band above the canvas. Per timeline: a picture-heavy story
	// wants it, a bare chronology does not.
	const panelsOpen = ref<boolean>(true);
	// BL-15 phase 3: an appearances window. The id is set from the URL before the load, the
	// character itself comes out of the load — session-only, never written back.
	const characterFocusId = ref<string | null>(null);
	const characterFocus = ref<CharacterItem | null>(null);
	// BL-17: the birth and death items of everyone the focus is related to — a life reads better
	// with the family in it. Filled from the relations once, at load, and read by belongsToFocus.
	const focusKinItemIds = ref<Set<string>>(new Set());
	/** Something the user has to hear about — mostly a failure the window lives with. TimelineApp and
	 *  App show it in ConfirmModal, so any component on those pages can raise one instead of alert(). */
	const loadNotice = ref<{ title: string; message: string } | null>(null);

	/** Boundary markers carry the timeline's extent, so they belong to every character. */
	function belongsToFocus(item: TimelineItem, charLinks?: ItemCharacterLink[]): boolean {
		const c = characterFocus.value;
		if (!c) return true;
		if (item.TypeId >= 8 || item.Id === c.BirthItemId || item.Id === c.DeathItemId) return true;
		if (focusKinItemIds.value.has(item.Id)) return true;
		return (charLinks ?? itemCharacterMap.value.get(item.Id) ?? []).some(l => l.CharacterId === c.Id);
	}

	/**
	 * Who counts as family: relations, not surnames — an in-law shares no name and belongs, a
	 * namesake who is nobody's relative does not. Only the two generated items can be shown, so a
	 * relative with <em>Show on timeline</em> off stays absent, same as they are everywhere else.
	 */
	async function loadKinItemIds(focus: CharacterItem): Promise<Set<string>> {
		const ids = new Set<string>();
		try {
			const res = await BackendAPI.GetCharacterRelations(focus.Id);
			const kin = new Set((res?.Relations ?? []).map(r => relationOtherId(r, focus.Id)));
			for (const c of allTimelineCharacters.value) {
				if (!kin.has(c.Id)) continue;
				if (c.BirthItemId) ids.add(c.BirthItemId);
				if (c.DeathItemId) ids.add(c.DeathItemId);
			}
		} catch (ex) {
			// The window still works without the family, so this must not take the whole load down.
			void logError('timelineStore: Could not load the relations for the character window', ex);
			const why = ex instanceof Error ? ex.message : String(ex);
			loadNotice.value = {
				title: `${focus.Name}'s family could not be loaded`,
				message: `Only their own items are shown.\n\n${why}`,
			};
		}
		return ids;
	}

	const readOnly = ref<boolean>(false); // BL-66: reference window — view only, no edit affordances
	// BL-66 step 2: another timeline drawn underneath this one. Which one, and the `shift` in years,
	// are remembered per timeline in misc settings; the items themselves are re-fetched each time.
	const reference = ref<{ project: TimelineProject; items: TimelineItem[]; shift: number } | null>(null);
	const referenceError = ref<string | null>(null);   // surfaced by ReferenceTimelineModal
	// BL-41: a second year numbering for the ruler — native years below the axis, these above — so an
	// in-world era can be read against a real-world one. Set in the reference modal beside the
	// reference timeline's own shift, which is the same idea applied to another timeline's items.
	// Display only. The switch is its own flag rather than "offset 0 means off", so unticking it
	// keeps the number you worked out and ticking it back needs no retyping.
	const yearOffsetOn = ref<boolean>(false);
	const yearOffset = ref<number>(0);
	let _undoTimer: ReturnType<typeof setTimeout> | null = null;
	let _pulseTimer: ReturnType<typeof setTimeout> | null = null;
	//const konvaItems = ref<KonvaGroupObject[]>([]);

	const ItemTypes = [
		"Event",
		"Period",
		"Age",
		"Picture",
		"Note",
		"Bookmark",
		"Character",
		"Timeline_start",
		"Timeline_end"
	]

	// ==========================================
	// 2. Getters (Computed derived data)
	// ==========================================
	// Useful for the Konva layout algorithm to split items based on the NOW line
	const pastItems = computed(() => items.value.filter(i => i.Year < currentNowYear.value));
	const futureItems = computed(() => items.value.filter(i => i.Year >= currentNowYear.value));

	const _filterResults = computed(() => {
		const dataMap = buildItemDataMap(
			items.value,
			itemTagMap.value,
			itemCharacterMap.value,
			itemStoryMap.value,
			itemPictureSet.value,
		);
		return applyFilters(items.value, filterRules.value, filterAndMode.value, dataMap);
	});

	const filteredItems = computed(() => _filterResults.value.visible);
	const dimmableItems = computed(() =>
		filterDisplayMode.value === 'dimmed' ? _filterResults.value.dimmed : []
	);

	// ==========================================
	// 3. Actions (Functions to mutate the state)
	// ==========================================
	function loadItems(newItems: TimelineItem[]) {
		items.value = newItems;
	}

	async function loadTimelines() {
		const response = await BackendAPI.request<TimelineProjectContainer | null>("GetAllTimelines", { args: [] });
		projects.value = response?.data ?? [];
		projectItemCounts.value = response?.itemCounts ?? null;
	}

	let _loadSeq = 0;

	async function loadReference(id: number, shift = 0) {
		const response: FullTimelineProject = await BackendAPI.LoadTimelineData(id);
		if (!response?.Project) throw new Error((response as any)?.message ?? `Timeline ${id} returned no data`);
		reference.value = {
			project: response.Project,
			items: withoutMarkers(response.Items ?? []),   // boundaries are the active timeline's business
			shift,
		};
		referenceError.value = null;
	}

	function clearReference() { reference.value = null; referenceError.value = null; }

	const railPins = ref<RailPins>(parseRailPins(null));   // the defaults until the saved row is read

	// A timeline opens where it was left. Not written from a reference or character window: those
	// look at someone else's timeline, or at one life in it.
	let _viewTimer: ReturnType<typeof setTimeout> | null = null;
	let _savedView = '';
	watch([centerAbsoluteTime, currentLodIndex], () => {
		const tlId = currentProject.value?.Id;
		if (!tlId || isLoading.value || readOnly.value || characterFocusId.value) return;
		if (_viewTimer) clearTimeout(_viewTimer);
		_viewTimer = setTimeout(() => {
			const view = `${centerAbsoluteTime.value},${currentLodIndex.value}`;
			if (view === _savedView) return;
			_savedView = view;
			void BackendAPI.SetMiscSetting(VIEW_KEY, view, tlId);
		}, 1000);
	});

	/**
	 * Where a window opens: where this timeline was left, else its first look. A character window
	 * always takes the first look: the saved view is the whole timeline's.
	 */
	function openView(saved: string | null | undefined) {
		const [c, l] = (saved && !characterFocus.value ? saved.split(',') : []).map(Number);
		// A centre past MAX_YEAR was saved by a window that then froze drawing it (the ruler's
		// year-by-year walk stops advancing out there). Such a view is dropped whole, zoom included.
		const first = Number.isFinite(c) && Math.abs(c!) <= MAX_YEAR ? null : firstLook();
		const lod = (first ? first.lod : lodProfile.value.find(x => x.index === l))
			?? lodProfile.value.find(x => x.formatKey.toLowerCase().includes('year'));
		if (lod) {
			currentLodIndex.value = lod.index;
			currentLodTitle.value = lod.formatKey;
		}
		centerAbsoluteTime.value = first ? first.centre : c!;
		_savedView = saved ?? '';
	}

	// ponytail: eight is a guess at "a screenful". Tune it here if a first look feels empty or crowded.
	const SCREENFUL = 8;

	/**
	 * A timeline nobody has moved around in yet: its middle event, at the closest zoom (a year or
	 * wider) that has a screenful of events around it. Ages and periods are left out — the first item
	 * used to be an age, and the window opened on its bar and nothing else.
	 */
	function firstLook(): { centre: number; lod?: LodLevel } {
		const all = withoutMarkers(items.value);
		const events = all.filter(i => i.TypeId !== 2 && i.TypeId !== 3);
		const pool = events.length ? events : all;
		const starts = pool.map(i => i.AbsoluteStart).sort((a, b) => a - b);
		// 0 lets the canvas fall back to the timeline's start year, as it did before any of this.
		const centre = starts.length ? starts[starts.length >> 1]! : 0;
		const want = Math.min(SCREENFUL, pool.length);
		const width = viewportWidthPx.value || window.innerWidth;   // the canvas may not be measured yet
		const base = layoutSettings.value?.TimelineTickDistance || 100;
		const wide = lodProfile.value.filter(lv => lv.stepFraction >= 1).sort((a, b) => a.stepFraction - b.stepFraction);
		const lod = !want ? undefined : wide.find(lv => {
			const half = width / tickDistanceOf(lodProfile.value, lv.index, base) * lv.stepFraction / 2;
			return pool.filter(i => Math.abs(i.AbsoluteStart - centre) <= half
				&& ((i.LodVisibilityMask ?? 255) & (1 << lv.index))).length >= want;
		}) ?? wide.at(-1);
		return { centre, lod };
	}

	// BL-41: same deal as the reference watcher below — the modal edits the state and this writes it,
	// so there is no Save button to coordinate and no second copy of the value to keep in step. Both
	// rows go on either change: two writes on a change to one of them is cheaper than reasoning about
	// which, and they are idempotent.
	watch([yearOffsetOn, yearOffset], () => {
		const tlId = currentProject.value?.Id;
		if (!tlId) return;
		void BackendAPI.SetMiscSetting(YEAR_OFFSET_ON_KEY, yearOffsetOn.value ? '1' : '0', tlId);
		void BackendAPI.SetMiscSetting(YEAR_OFFSET_KEY, String(Math.trunc(yearOffset.value) || 0), tlId);
	});

	// One watcher instead of a save call at each mutation site: picking a reference, removing it and
	// nudging the shift all land here. The writes are idempotent, so a restore re-writing what it
	// just read costs nothing.
	watch(() => [reference.value?.project.Id, reference.value?.shift], () => {
		const tlId = currentProject.value?.Id;
		if (!tlId) return;
		const r = reference.value;
		void BackendAPI.SetMiscSetting(REFERENCE_KEY, r ? JSON.stringify({ id: r.project.Id, shift: r.shift }) : '', tlId);
	});

	// Restores whatever was drawn underneath this timeline last time. A reference that will not load
	// (deleted, renumbered) is dropped rather than retried, and the reason shows in the reference modal.
	async function restoreReference(raw: string | null | undefined, seq: number) {
		let saved: { id?: number; shift?: number } | null = null;
		if (raw) { try { saved = JSON.parse(raw); } catch { saved = null; } }
		if (!saved?.id) { if (reference.value) clearReference(); return; }
		try {
			await loadReference(saved.id, saved.shift ?? 0);
		} catch (err) {
			void logError('timelineStore: restoring reference timeline failed', err);
			if (seq !== _loadSeq) return;
			clearReference();
			referenceError.value = `The timeline drawn underneath could not be loaded and was removed: ${(err as Error).message}`;
			// The modal is where that line lives, and nobody opens it to find out why a reference vanished.
			loadNotice.value = { title: 'Reference timeline removed', message: referenceError.value };
		}
	}

	async function loadTimelineData (id:number) {
		const seq = ++_loadSeq;
		try {
			// 1. Fire the request across the bridge to C#
			const response:FullTimelineProject = await BackendAPI.LoadTimelineData(id);
			if (!response || seq !== _loadSeq) return;

			// 2. Populate the state with the C# response
			title.value = response.Project.Title;
			author.value = response.Project.Author;
			items.value = response.Items;
			settings.value = response.Project.Settings;
			layoutSettings.value = response.Project.LayoutSettings;
			currentProject.value = response.Project;
			calendar.value = response.Project.Calendar;
			hiddenRanges.value = (response.HiddenRanges ?? []).sort((a, b) => a.StartYear - b.StartYear);
			notes.value = (response.Notes ?? []).sort((a, b) => a.AbsoluteTime - b.AbsoluteTime);

			// Build filter data structures
			const tagLinks = response.ItemTags ?? [];
			const charLinks = response.ItemCharacters ?? [];
			const storyLinks = response.ItemStoryRefs ?? [];
			const tagMapNew = new Map<string, ItemTagLink[]>();
			const charMapNew = new Map<string, ItemCharacterLink[]>();
			const storyMapNew = new Map<string, ItemStoryRefLink[]>();
			for (const t of tagLinks) {
				const arr = tagMapNew.get(t.ItemId) ?? [];
				arr.push(t);
				tagMapNew.set(t.ItemId, arr);
			}
			for (const c of charLinks) {
				const arr = charMapNew.get(c.ItemId) ?? [];
				arr.push(c);
				charMapNew.set(c.ItemId, arr);
			}
			for (const s of storyLinks) {
				const arr = storyMapNew.get(s.ItemId) ?? [];
				arr.push(s);
				storyMapNew.set(s.ItemId, arr);
			}
			itemTagMap.value = tagMapNew;
			itemCharacterMap.value = charMapNew;
			itemStoryMap.value = storyMapNew;
			itemPictureSet.value = new Set(response.ItemsWithPictures ?? []);

			const seenTags = new Map<number, string>();
			for (const t of tagLinks) seenTags.set(t.TagId, t.TagName);
			allTimelineTags.value = [...seenTags.entries()].map(([TagId, TagName]) => ({ TagId, TagName })).sort((a, b) => a.TagName.localeCompare(b.TagName));
			allTimelineCharacters.value = (response.Characters ?? []).sort((a, b) => a.Name.localeCompare(b.Name));

			// BL-15 phase 3: narrow the items, not the filter, so the minimap, the notes panel and
			// the export see the character's timeline too — not just the canvas.
			characterFocus.value = characterFocusId.value
				? allTimelineCharacters.value.find(c => c.Id === characterFocusId.value) ?? null
				: null;
			focusKinItemIds.value = characterFocus.value
				? await loadKinItemIds(characterFocus.value)
				: new Set();
			if (characterFocus.value) items.value = items.value.filter(i => belongsToFocus(i));

			const seenStories = new Map<string, string>();
			for (const s of storyLinks) seenStories.set(s.StoryId, s.StoryTitle);
			allTimelineStories.value = [...seenStories.entries()].map(([StoryId, StoryTitle]) => ({ StoryId, StoryTitle })).sort((a, b) => a.StoryTitle.localeCompare(b.StoryTitle));

			const seenColors = new Set<string>();
			for (const item of response.Items ?? []) {
				if (item.Color) seenColors.add(item.Color.toLowerCase().slice(0, 7));
			}
			allTimelineColors.value = [...seenColors].sort();

			// Load filter rules and misc settings for this timeline
			const tlId = response.Project.Id;
			const [rulesResult, andModeResult, panelOpenResult, displayModeResult, oscResult, lowResResult, refResult, eraResult, eraOnResult, panelsResult, fpsResult, viewResult, pinsResult] = await Promise.all([
				BackendAPI.GetFilterRules(tlId),
				BackendAPI.GetMiscSetting(FILTER_AND_KEY, tlId),
				BackendAPI.GetMiscSetting(FILTER_PANEL_KEY, tlId),
				BackendAPI.GetMiscSetting(FILTER_DISPLAY_KEY, 0),
				BackendAPI.GetMiscSetting(ON_SCREEN_CONTROLS_KEY, 0),
				BackendAPI.GetMiscSetting(LOW_RESOURCE_KEY, 0),
				BackendAPI.GetMiscSetting(REFERENCE_KEY, tlId),
				BackendAPI.GetMiscSetting(YEAR_OFFSET_KEY, tlId),
				BackendAPI.GetMiscSetting(YEAR_OFFSET_ON_KEY, tlId),
				BackendAPI.GetMiscSetting(PANELS_KEY, tlId),
				BackendAPI.GetMiscSetting(SHOW_FPS_KEY, 0),
				BackendAPI.GetMiscSetting(VIEW_KEY, tlId),
				BackendAPI.GetMiscSetting(RAIL_PINS_KEY, 0),
			]);
			if (seq !== _loadSeq) return;
			filterRules.value = rulesResult?.rules ?? [];
			filterAndMode.value = andModeResult?.value === '1';
			filterPanelOpen.value = panelOpenResult?.value === '1';
			filterDisplayMode.value = displayModeResult?.value === 'dimmed' ? 'dimmed' : 'hidden';
			onScreenControls.value = oscResult?.value === '1';
			lowResourceMode.value = lowResResult?.value === '1';
			panelsOpen.value = panelsResult?.value !== '0';
			showFps.value = fpsResult?.value === '1';
			railPins.value = parseRailPins(pinsResult?.value);
			// Free text in a misc_settings row: anything but a whole number means no second numbering.
			const savedOffset = Number(eraResult?.value);
			yearOffset.value = Number.isInteger(savedOffset) ? savedOffset : 0;
			// No switch row means a timeline set up before the switch existed: a non-zero offset was on
			// by definition back then, so honour it rather than quietly dropping the second row.
			yearOffsetOn.value = eraOnResult?.value ? eraOnResult.value === '1' : yearOffset.value !== 0;
			void restoreReference(refResult?.value, seq);   // a second full fetch — never block the timeline on it
			const _lp = response.Project.Calendar.LodProfile.Profile;
			if(_lp){
				lodProfile.value = JSON.parse(_lp.toString());
				// A reload (after a shift, closing Tags…) keeps the zoom you are at. It used to drop you
				// back to the year level every time.
				if (isLoading.value || !lodProfile.value.some(l => l.index === currentLodIndex.value)) openView(viewResult?.value);
			}
		} catch (error) {
			// The window has nothing to show without this, so it cannot be a console line: it used to end
			// as an empty canvas that looked like an empty timeline.
			void logError('timelineStore: Bridge Error loading timeline', error);
			const why = error instanceof Error ? error.message : String(error);
			loadNotice.value = { title: 'This timeline could not be loaded', message: `The window is empty.\n\n${why}` };
		} finally {
			isLoading.value = false;
		}
	}

	function addItem(item: TimelineItem) {
		items.value.push(item);
	}

	/** BL-88: a story renamed or deleted in the Archive — new titles, and a deleted one's links gone. */
	function syncStories(stories: { Id: string; Title: string }[]) {
		const titles = new Map(stories.map(s => [s.Id, s.Title]));
		const next = new Map<string, ItemStoryRefLink[]>();
		for (const [itemId, links] of itemStoryMap.value) {
			next.set(itemId, links.filter(l => titles.has(l.StoryId)).map(l => ({ ...l, StoryTitle: titles.get(l.StoryId)! })));
		}
		itemStoryMap.value = next;
		allTimelineStories.value = allTimelineStories.value
			.filter(s => titles.has(s.StoryId))
			.map(s => ({ ...s, StoryTitle: titles.get(s.StoryId)! }))
			.sort((a, b) => a.StoryTitle.localeCompare(b.StoryTitle));
	}

	/**
	 * BL-88: a tag renamed, merged or deleted in the Archive. `into` is the tag it became (itself with
	 * a new name, or the one it merged into); null means deleted.
	 */
	function syncTag(id: number, into: { TagId: number; TagName: string } | null) {
		const retag = <T extends { TagId: number; TagName: string }>(list: T[]): T[] => {
			// A list that already carries the survivor just loses the old tag — never two of the same.
			const merged = into !== null && into.TagId !== id && list.some(t => t.TagId === into.TagId);
			return list.flatMap(t => t.TagId !== id ? [t] : into && !merged ? [{ ...t, ...into }] : []);
		};
		const next = new Map<string, ItemTagLink[]>();
		for (const [itemId, links] of itemTagMap.value) next.set(itemId, retag(links));
		itemTagMap.value = next;
		allTimelineTags.value = retag(allTimelineTags.value).sort((a, b) => a.TagName.localeCompare(b.TagName));
	}

	/** BL-88: a note saved in another window (the Archive) — this timeline's only. */
	function syncNote(note: TimelineNote) {
		if (note.TimelineId !== currentProject.value?.Id) return;
		if (notes.value.some(n => n.Id === note.Id)) updateNote(note);
		else addNote(note);
	}

	function upsertItem(
		item: TimelineItem,
		tagLinks?: ItemTagLink[],
		charLinks?: ItemCharacterLink[],
		storyLinks?: ItemStoryRefLink[],
		hasPicture?: boolean,
	) {
		// An edit in the main window reaches every open window; an appearances window must not
		// collect the items of characters it is not about.
		if (!belongsToFocus(item, charLinks)) return

		const idx = items.value.findIndex(i => i.Id === item.Id)
		if (idx >= 0) {
			items.value[idx] = item
		} else {
			items.value.push(item)
			items.value.sort((a, b) => a.AbsoluteStart - b.AbsoluteStart)
		}

		if (tagLinks !== undefined) {
			const next = new Map(itemTagMap.value)
			next.set(item.Id, tagLinks)
			itemTagMap.value = next
			// Merge any newly-created tags into the filter dropdown list
			const knownIds = new Set(allTimelineTags.value.map(t => t.TagId))
			const fresh = tagLinks.filter(t => !knownIds.has(t.TagId)).map(t => ({ TagId: t.TagId, TagName: t.TagName }))
			if (fresh.length) {
				allTimelineTags.value = [...allTimelineTags.value, ...fresh].sort((a, b) => a.TagName.localeCompare(b.TagName))
			}
		}

		if (charLinks !== undefined) {
			const next = new Map(itemCharacterMap.value)
			next.set(item.Id, charLinks)
			itemCharacterMap.value = next
		}

		if (storyLinks !== undefined) {
			const next = new Map(itemStoryMap.value)
			next.set(item.Id, storyLinks)
			itemStoryMap.value = next
		}

		if (hasPicture !== undefined) {
			const next = new Set(itemPictureSet.value)
			if (hasPicture) next.add(item.Id)
			else next.delete(item.Id)
			itemPictureSet.value = next
		}

		if (item.Color) {
			const color = item.Color.toLowerCase().slice(0, 7)
			if (!allTimelineColors.value.includes(color)) {
				allTimelineColors.value = [...allTimelineColors.value, color].sort()
			}
		}
	}

	function removeItem(id: string) {
		items.value = items.value.filter(i => i.Id !== id);
	}

	function setFpsDisplay(_fps:number) {
		fps.value = _fps;
	}

	function setNowYear(year: number) {
		currentNowYear.value = year;
	}

	function setVisibleItems(count: number) {
		visibleItems.value = count;
	}

	function setDistanceFrom(value: number | null) {
		distanceFrom.value = value;
	}

	function setDistanceTo(value: number | null) {
		distanceTo.value = value;
	}

	function setNotesDistanceTab(tab: 'notes' | 'distance') {
		notesDistanceTab.value = tab;
	}

	function setShowMeasureInTimeline(val: boolean) {
		showMeasureInTimeline.value = val;
		localStorage.setItem('showMeasureInTimeline', String(val));
	}

	function setHiddenRanges(ranges: HiddenRange[]) {
		hiddenRanges.value = ranges;
	}

	function setLayoutSettings(ls: LayoutSettings) {
		layoutSettings.value = ls;
	}

	function setCenterAbsoluteTime(t: number) {
		centerAbsoluteTime.value = t;
	}

	function setViewportWidth(w: number) {
		viewportWidthPx.value = w;
	}

	function addNote(note: TimelineNote) {
		notes.value.push(note);
		notes.value.sort((a, b) => a.AbsoluteTime - b.AbsoluteTime);
	}

	function updateNote(note: TimelineNote) {
		const idx = notes.value.findIndex(n => n.Id === note.Id);
		if (idx !== -1) notes.value[idx] = note;
	}

	function removeNote(noteId: string) {
		notes.value = notes.value.filter(n => n.Id !== noteId);
	}

	function setLastDeleted(data: LastDeletedState) {
		if (_undoTimer) clearTimeout(_undoTimer);
		lastDeleted.value = data;
		_undoTimer = setTimeout(() => { lastDeleted.value = null; _undoTimer = null; }, 30000);
	}

	function clearLastDeleted() {
		if (_undoTimer) { clearTimeout(_undoTimer); _undoTimer = null; }
		lastDeleted.value = null;
	}

	function setPerformantPanning(value: boolean) {
		performantPanning.value = value;
	}

	async function setOnScreenControls(value: boolean) {
		onScreenControls.value = value;
		await BackendAPI.SetMiscSetting(ON_SCREEN_CONTROLS_KEY, value ? '1' : '0', 0);
	}

	async function setLowResourceMode(value: boolean) {
		lowResourceMode.value = value;
		await BackendAPI.SetMiscSetting(LOW_RESOURCE_KEY, value ? '1' : '0', 0);
	}

	async function setShowFps(value: boolean) {
		showFps.value = value;
		await BackendAPI.SetMiscSetting(SHOW_FPS_KEY, value ? '1' : '0', 0);
	}

	async function setPanelsOpen(open: boolean) {
		panelsOpen.value = open;
		if (!readOnly.value) await BackendAPI.SetMiscSetting(PANELS_KEY, open ? '1' : '0', currentProject.value?.Id ?? 0);
	}

	/** The sidebar's pins, saved app-wide — a reference window may change them too, they are not its timeline's. */
	async function setRailPins(pins: RailPins) {
		railPins.value = pins;
		await BackendAPI.SetMiscSetting(RAIL_PINS_KEY, JSON.stringify(pins), 0);
	}

	async function setFilterRuleState(id: string, state: FilterState) {
		const idx = filterRules.value.findIndex(r => r.Id === id);
		if (idx < 0) return;
		const updated: FilterRule = { ...filterRules.value[idx]!, State: state };
		filterRules.value = filterRules.value.map(r => r.Id === id ? updated : r);
		await BackendAPI.SaveFilterRule(updated);
	}

	async function upsertFilterRule(rule: FilterRule) {
		const idx = filterRules.value.findIndex(r => r.Id === rule.Id);
		if (idx >= 0) {
			filterRules.value = filterRules.value.map(r => r.Id === rule.Id ? rule : r);
		} else {
			filterRules.value = [...filterRules.value, rule].sort((a, b) => a.SortOrder - b.SortOrder);
		}
		await BackendAPI.SaveFilterRule(rule);
	}

	async function deleteFilterRule(id: string) {
		filterRules.value = filterRules.value.filter(r => r.Id !== id);
		await BackendAPI.DeleteFilterRule(id);
	}

	async function setFilterAndMode(mode: boolean) {
		filterAndMode.value = mode;
		await BackendAPI.SetMiscSetting(FILTER_AND_KEY, mode ? '1' : '0', currentProject.value?.Id ?? 0);
	}

	async function setFilterDisplayMode(mode: 'hidden' | 'dimmed') {
		filterDisplayMode.value = mode;
		await BackendAPI.SetMiscSetting(FILTER_DISPLAY_KEY, mode, 0);
	}

	async function setFilterPanelOpen(open: boolean) {
		filterPanelOpen.value = open;
		await BackendAPI.SetMiscSetting(FILTER_PANEL_KEY, open ? '1' : '0', currentProject.value?.Id ?? 0);
	}

	async function loadFilterPresets() {
		const result = await BackendAPI.GetFilterPresets();
		filterPresets.value = result?.presets ?? [];
	}

	async function saveFilterPreset(name: string) {
		const preset: FilterPreset = {
			Id: crypto.randomUUID(),
			Name: name,
			RulesJson: JSON.stringify(filterRules.value.map(r => ({ ...r, TimelineId: 0 }))),
			AndMode: filterAndMode.value ? 1 : 0,
		};
		await BackendAPI.SaveFilterPreset(preset);
		filterPresets.value = [...filterPresets.value, preset];
	}

	async function loadFilterPreset(presetId: string) {
		const preset = filterPresets.value.find(p => p.Id === presetId);
		if (!preset) return;
		const tlId = currentProject.value?.Id ?? 0;
		let rules: FilterRule[] = [];
		try {
			rules = (JSON.parse(preset.RulesJson) as FilterRule[]).map((r, i) => ({
				...r,
				Id: crypto.randomUUID(),
				TimelineId: tlId,
				SortOrder: i,
			}));
		} catch (ex) {
			// A preset whose rules will not parse cannot be applied, and clicking it used to do nothing at all.
			void logError(`timelineStore: filter preset rules could not be read (${preset.Id})`, ex);
			loadNotice.value = { title: 'Filter preset not applied', message: `The filter preset "${preset.Name}" could not be read.` };
			return;
		}
		const oldRules = filterRules.value;
		const andMode = preset.AndMode === 1;
		// Persist to DB before updating in-memory state so a failure leaves the store consistent.
		// Write the new rules first, then drop the old ones: deleting first meant a failure in the
		// middle left the timeline with no filters at all — the old set gone, the new set never
		// written. The new rules carry fresh ids, so both sets coexist for the moment in between.
		await Promise.all([
			...rules.map(r => BackendAPI.SaveFilterRule(r)),
			BackendAPI.SetMiscSetting(FILTER_AND_KEY, andMode ? '1' : '0', tlId),
		]);
		await Promise.all(oldRules.map(r => BackendAPI.DeleteFilterRule(r.Id)));
		filterRules.value = rules;
		filterAndMode.value = andMode;
	}

	async function deleteFilterPreset(id: string) {
		filterPresets.value = filterPresets.value.filter(p => p.Id !== id);
		await BackendAPI.DeleteFilterPreset(id);
	}

	async function clearAllFilters() {
		filterRules.value = filterRules.value.map(r => ({ ...r, State: 'neutral' as FilterState }));
		// Awaited like every other writer in here. It used to fire off one unawaited save per
		// rule, so a backend that refused them said nothing and the panel looked cleared until
		// the next reload put the filters back.
		await Promise.all(filterRules.value.map(r => BackendAPI.SaveFilterRule(r)));
	}


	function pulseItem(id: string) {
		if (_pulseTimer) clearTimeout(_pulseTimer)
		pulseItemId.value = id
		_pulseTimer = setTimeout(() => { pulseItemId.value = null }, 1400)
	}

	function lodZoomIn(){
		if(!lodProfile.value?.length) return;
		const sorted = [...lodProfile.value].sort((a, b) => a.index - b.index);
		const pos = sorted.findIndex(l => l.index === currentLodIndex.value);
		if (pos < sorted.length - 1) {
			const next = sorted[pos + 1]!;
			currentLodIndex.value = next.index;
			currentLodTitle.value = next.formatKey;
		}
	};

	function lodZoomOut(){
		if(!lodProfile.value?.length) return;
		const sorted = [...lodProfile.value].sort((a, b) => a.index - b.index);
		const pos = sorted.findIndex(l => l.index === currentLodIndex.value);
		if (pos > 0) {
			const prev = sorted[pos - 1]!;
			currentLodIndex.value = prev.index;
			currentLodTitle.value = prev.formatKey;
		}
	};

	/**
	 * BL-80: pixels per tick at the rung on screen now. The canvas tweens its own copy over a LOD
	 * change; everything else — the panels, the minimap — renders on demand and wants the settled
	 * value.
	 */
	const tickDistance = computed(() =>
		tickDistanceOf(lodProfile.value, currentLodIndex.value, layoutSettings.value?.TimelineTickDistance || 100));

	// Parse the loaded calendar's YearDefinition into a format config
	const calendarConfig = computed((): CalendarFormatConfig =>
		parseCalendarConfig(calendar.value?.YearDefinition))

	const activeFormatRegistry = computed((): FormatRegistryType => buildFormatRegistry(calendarConfig.value))

	// Expose everything so Vue components can use them
	return {
		// variables
		items, currentNowYear, centerAbsoluteTime, viewportWidthPx, zoomLevel, settings, layoutSettings, fps, visibleItems, lodProfile, currentLodIndex, tickDistance,
		pastItems, futureItems, filteredItems, dimmableItems, projects, projectItemCounts, isLoading, title, author, currentProject, calendar, currentLodTitle, hiddenRanges,
		notes, lastDeleted, distanceFrom, distanceTo, notesDistanceTab, showMeasureInTimeline, activeFormatRegistry, calendarConfig,
		allTimelineTags, allTimelineCharacters, allTimelineStories, allTimelineColors,
		itemTagMap, itemCharacterMap, itemStoryMap, itemPictureSet,
		filterRules, filterAndMode, filterDisplayMode, filterPanelOpen, filterPresets,
		pulseItemId, performantPanning, onScreenControls, lowResourceMode, showFps, panelsOpen, railPins, readOnly, reference, referenceError,
		yearOffsetOn, yearOffset,
		characterFocusId, characterFocus, focusKinItemIds, loadNotice,

		// functions
		loadItems, addItem, upsertItem, removeItem, syncStories, syncTag, syncNote, setNowYear, setVisibleItems, setCenterAbsoluteTime, setViewportWidth, loadTimelines, loadTimelineData, loadReference, clearReference, setFpsDisplay, lodZoomIn, lodZoomOut,
		setDistanceFrom, setDistanceTo, setNotesDistanceTab, setShowMeasureInTimeline, setHiddenRanges, setLayoutSettings,
		pulseItem,
		addNote, updateNote, removeNote,
		setLastDeleted, clearLastDeleted, setPerformantPanning, setOnScreenControls, setLowResourceMode, setShowFps, setPanelsOpen, setRailPins,
		setFilterRuleState, upsertFilterRule, deleteFilterRule, clearAllFilters,
		setFilterAndMode, setFilterDisplayMode, setFilterPanelOpen,
		loadFilterPresets, saveFilterPreset, loadFilterPreset, deleteFilterPreset,

		// constants
		ItemTypes
	};
});
