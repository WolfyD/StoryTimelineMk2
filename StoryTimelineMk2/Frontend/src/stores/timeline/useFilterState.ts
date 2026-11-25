import { ref, computed, type Ref } from 'vue';
import type { TimelineItem, TimelineProject, ItemTagLink, ItemCharacterLink, ItemStoryRefLink, FilterRule, FilterPreset, FilterState } from '@/types/models';
import { BackendAPI, logError } from '@/bridge/api';
import { applyFilters, buildItemDataMap } from '@/utils/filterMatcher';

export const FILTER_AND_KEY = 'filter_and_mode';
export const FILTER_PANEL_KEY = 'filter_panel_open';
export const FILTER_DISPLAY_KEY = 'filter_display_mode';   // app-wide

/**
 * The filter panel's slice of the timeline store: the rules, and-mode, display mode, presets and
 * what they leave visible. Called inside the store's setup and spread into it, so
 * `useTimelineStore()` keeps its shape. The link maps stay in the store: loading and
 * `upsertItem` write them, this only reads them.
 */
export function useFilterState({ items, itemTagMap, itemCharacterMap, itemStoryMap, itemPictureSet, currentProject, loadNotice }: {
	items: Ref<TimelineItem[]>;
	itemTagMap: Ref<Map<string, ItemTagLink[]>>;
	itemCharacterMap: Ref<Map<string, ItemCharacterLink[]>>;
	itemStoryMap: Ref<Map<string, ItemStoryRefLink[]>>;
	itemPictureSet: Ref<Set<string>>;
	currentProject: Ref<TimelineProject>;
	loadNotice: Ref<{ title: string; message: string } | null>;
}) {
	const filterRules = ref<FilterRule[]>([]);
	const filterAndMode = ref<boolean>(false);
	const filterDisplayMode = ref<'hidden' | 'dimmed'>('hidden');
	const filterPanelOpen = ref<boolean>(false);
	const filterPresets = ref<FilterPreset[]>([]);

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

	return {
		filterRules, filterAndMode, filterDisplayMode, filterPanelOpen, filterPresets, filteredItems, dimmableItems,
		setFilterRuleState, upsertFilterRule, deleteFilterRule, clearAllFilters, setFilterAndMode, setFilterDisplayMode, setFilterPanelOpen,
		loadFilterPresets, saveFilterPreset, loadFilterPreset, deleteFilterPreset,
	};
}
