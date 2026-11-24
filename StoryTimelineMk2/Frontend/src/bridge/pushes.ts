import { useTimelineStore } from '@/stores/timelineStore';
import { onPush, reportError, type BridgeMessage } from './transport';
import { world } from './actions/world';

/**
 * The pushes that are not replies — InitReload, ItemSaved and the host's other notifications —
 * landed where they belong in this window, then handed to whoever subscribed.
 */
const hostListeners = new Set<(message: BridgeMessage) => void>();

/**
 * Subscribes to unprompted pushes, already parsed. Returns the unsubscribe.
 * Use this instead of listening on the pipe directly — a browser tab has no WebView2.
 */
export function onHostMessage(listener: (message: BridgeMessage) => void): () => void {
	hostListeners.add(listener);
	return () => hostListeners.delete(listener);
}

onPush((data) => {
	if (data.action == 'InitReload') {
		const store = useTimelineStore();
		store.loadTimelines();
	} else if (data.action === 'ItemSaved') {
		const store = useTimelineStore();
		store.upsertItem(data.payload.Item, data.payload.Tags, data.payload.Characters, data.payload.StoryRefs, data.payload.HasPicture);
	} else if (data.action === 'ItemDeleted') {
		useTimelineStore().removeItem(data.payload.ItemId);
	} else if (data.action === 'StoriesChanged') {
		// Only a window with story links loaded has titles to fix.
		const store = useTimelineStore();
		if (store.itemStoryMap.size) {
			world.GetAllStories().then(s => store.syncStories(s ?? []), err => reportError('StoriesChanged', err));
		}
	} else if (data.action === 'TagsChanged') {
		useTimelineStore().syncTag(data.payload.Id, data.payload.Into ?? null);
	} else if (data.action === 'HiddenRangesChanged') {
		const store = useTimelineStore();
		if (store.currentProject?.Id === data.payload.TimelineId) store.setHiddenRanges(data.payload.Ranges);
	} else if (data.action === 'NoteSaved') {
		useTimelineStore().syncNote(data.payload);
	} else if (data.action === 'NoteDeleted') {
		useTimelineStore().removeNote(data.payload.NoteId);
	} else if (data.action === 'CalendarsChanged') {
		// Calendar editor window closed — any open calendar list reloads itself.
		window.dispatchEvent(new Event('calendars-changed'));
	} else if (data.action === 'AchievementUnlocked') {
		// Lazy import to avoid circular deps at module load time
		import('@/stores/notificationsStore').then(({ useNotificationsStore }) => {
			useNotificationsStore().push(data.payload);
		});
	}
	for (const listener of hostListeners) listener(data);
	console.log('Unprompted C# Push:', data.action, data.payload);
});
