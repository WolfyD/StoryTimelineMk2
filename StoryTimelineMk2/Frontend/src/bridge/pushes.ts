import { onPush, type BridgeMessage } from './transport';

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

/**
 * The timeline store's share of the pushes. The store sets it as it loads, so the bridge never
 * imports a store and the store → api → pushes → store loop is gone (Dup-14). It runs before the
 * page listeners, as the store branches always did, so they see the store already updated.
 */
let storePush: (message: BridgeMessage) => void = () => {};
export function onStorePush(handler: (message: BridgeMessage) => void) {
	storePush = handler;
}

onPush((data) => {
	storePush(data);
	if (data.action === 'CalendarsChanged') {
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
