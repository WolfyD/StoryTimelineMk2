import { ref, watch, type Ref } from 'vue';
import type { TimelineProject, TimelineItem, FullTimelineProject } from '@/types/models';
import { BackendAPI, logError } from '@/bridge/api';
import { withoutMarkers } from './markers';

export const REFERENCE_KEY = 'reference_timeline';

/**
 * BL-66: another timeline drawn underneath this one, the timeline store's slice for it. Called
 * inside the store's setup and spread into it. `loadSeq` is the store's load counter: a restore
 * that fails after the user has moved on to another timeline says nothing.
 */
export function useReference({ currentProject, loadNotice, loadSeq }: {
	currentProject: Ref<TimelineProject>;
	loadNotice: Ref<{ title: string; message: string } | null>;
	loadSeq: () => number;
}) {
	// BL-66 step 2: another timeline drawn underneath this one. Which one, and the `shift` in years,
	// are remembered per timeline in misc settings; the items themselves are re-fetched each time.
	const reference = ref<{ project: TimelineProject; items: TimelineItem[]; shift: number } | null>(null);
	const referenceError = ref<string | null>(null);   // surfaced by ReferenceTimelineModal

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
			if (seq !== loadSeq()) return;
			clearReference();
			referenceError.value = `The timeline drawn underneath could not be loaded and was removed: ${(err as Error).message}`;
			// The modal is where that line lives, and nobody opens it to find out why a reference vanished.
			loadNotice.value = { title: 'Reference timeline removed', message: referenceError.value };
		}
	}

	return { reference, referenceError, loadReference, clearReference, restoreReference };
}
