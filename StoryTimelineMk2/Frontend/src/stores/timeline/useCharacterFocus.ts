import { ref, type Ref } from 'vue';
import type { TimelineItem, CharacterItem, ItemCharacterLink } from '@/types/models';
import { BackendAPI, logError } from '@/bridge/api';
import { relationOtherId } from '@/utils/characterRelations';

/**
 * The timeline store's slice for an appearances window (BL-15 phase 3): one character's timeline,
 * family included (BL-17). Called inside the store's setup and spread into it.
 */
export function useCharacterFocus({ itemCharacterMap, allTimelineCharacters, loadNotice }: {
	itemCharacterMap: Ref<Map<string, ItemCharacterLink[]>>;
	allTimelineCharacters: Ref<CharacterItem[]>;
	loadNotice: Ref<{ title: string; message: string } | null>;
}) {
	// BL-15 phase 3: an appearances window. The id is set from the URL before the load, the
	// character itself comes out of the load — session-only, never written back.
	const characterFocusId = ref<string | null>(null);
	const characterFocus = ref<CharacterItem | null>(null);
	// BL-17: the birth and death items of everyone the focus is related to — a life reads better
	// with the family in it. Filled from the relations once, at load, and read by belongsToFocus.
	const focusKinItemIds = ref<Set<string>>(new Set());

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

	return { characterFocusId, characterFocus, focusKinItemIds, belongsToFocus, loadKinItemIds };
}
