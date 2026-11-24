// Type-only: `installErrorReporting` needs the App shape, and importing Vue for real here would
// pull the runtime into the transport.
import type { App } from 'vue';
import * as browserHost from './browserHost';

export interface BridgeMessage {
	action: string;
	payload?: any;
	messageId?: number;
}

/** What the backend sends when a handler fails: `message` plus whatever that action adds. */
export interface BridgeErrorPayload {
	status?: string;
	message?: string;
	detail?: string;          // the C# stack trace
	[key: string]: unknown;
}

/** What `request()` rejects with — the payload is kept for callers that need its extra fields. */
export interface BridgeError extends Error {
	/**
	 * Always true. The net at the bottom of this block keys on this rather than on `payload`,
	 * which only a backend *reply* carries: a timeout, a dropped connection and an offline send
	 * have no payload to check, and those are exactly the failures where nothing can be saved.
	 */
	bridge: true;
	payload?: BridgeErrorPayload;
}

/** The one place a bridge failure becomes an Error, so none of them can go unmarked. */
function bridgeError(message: string, payload?: BridgeErrorPayload): BridgeError {
	const err = new Error(message) as BridgeError;
	err.bridge = true;
	if (payload) err.payload = payload;
	return err;
}

// `failAll` rejects every in-flight request at once, so one dropped socket can mean six
// identical alerts — worse than the silence it replaces. ponytail: dedupe on the message text
// for 5s; per-action suppression if a real case ever needs two different alerts that fast.
let lastAlert = { message: '', at: 0 };

/** Where the backend said it wrote the detail. Filled by the first report that got through. */
let logPath: string | null = null;

/**
 * Tells the user once, and tells them the log exists — most people never find out there is one
 * until someone asks them for it.
 *
 * ponytail: window.alert, not ConfirmModal. This is the net that has to work when the page's own
 * UI is the thing that broke, and a modal needs a mounted component and a store to render. Every
 * *other* alert in the app should be a modal; these ones stay crude on purpose.
 */
function alertFailure(message: string) {
	if (message === lastAlert.message && Date.now() - lastAlert.at < 5000) return;
	lastAlert.message = message;
	window.alert(
		`Something went wrong:\n\n${message}\n\n` +
			(logPath
				? `The full details were written to the error log:\n${logPath}`
				: 'The full details could not be written to the error log — Story Timeline is not responding.'),
	);
	// Stamped after the alert returns: one that sat open for a minute must not re-fire on close.
	lastAlert.at = Date.now();
}

/**
 * The page's half of the project rule, and a deliberate mirror of what `MessageRouter.Dispatch`
 * does on the backend: write the full stack to app.log, then tell the user. Every global net
 * below funnels through here, so there is one place to change how a frontend failure is handled.
 *
 * The log round trip is awaited rather than fired off, so the alert can name the file the detail
 * actually went to — and so the detail is on disk before the user is invited to go looking.
 */
export async function reportError(context: string, error: unknown): Promise<void> {
	alertFailure(await logError(context, error));
}

/**
 * The log half of `reportError`, for a page that catches a failure and shows it itself — a banner,
 * a line in a dialog — so the alert would say it twice. Resolves to the message, never rejects.
 */
export async function logError(context: string, error: unknown): Promise<string> {
	const err = error instanceof Error ? error : undefined;
	const message = err?.message ?? String(error ?? 'Unknown error');
	console.error(`[${context}]`, error);

	try {
		const res = await sendRequest<{ logPath?: string }>('LogFrontendError', {
			context,
			message,
			stack: err?.stack ?? message,
		});
		if (res?.logPath) logPath = res.logPath;
	} catch {
		// Swallowed on purpose, and this is the one catch in the file that must stay silent:
		// letting it reject would land straight back in the net below and report the failure
		// to report, forever. `alertFailure` says so in its message instead.
	}

	return message;
}

/** One request waiting for its reply. A reply names no action, so the request keeps it. */
interface PendingRequest {
	action: string;
	resolve: (data: any) => void;
	reject: (reason: Error) => void;
}

const pending = new Map<number, PendingRequest>();
let messageCounter = 0;

// --- Transport -------------------------------------------------------------
// Two pipes, one protocol. WebView2 on Windows; a WebSocket to the local server in a
// browser (BL-68). Same JSON both ways, so everything below this block is unaware.

const webview = window.chrome?.webview;
/** True in the browser build, where the page — not a WinForms form — owns the window. */
export const IS_BROWSER_HOST = !webview;
let socket: WebSocket | null = null;
let socketQueue: string[] = [];
let socketClosed = false;

if (!webview) {
	openSocket();
	// Anything the WinForms host would have done — windows, dialogs, the shell — is handled
	// in the page instead. `direct` keeps the shim's own calls from routing back into it.
	browserHost.useBackend((action, payload) => sendRequest(action, payload, true));
	// Pop-ups and openers push through here; the socket cannot reach another tab.
	window.addEventListener('message', (event) => {
		if (event.origin !== location.origin) return;
		if (event.data?.__storytimeline) handleIncoming(event.data);
	});
}

function openSocket() {
	// Same origin as the page: the server serves both, so there is no port to configure.
	const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
	const ws = new WebSocket(`${scheme}://${location.host}/bridge`);
	socket = ws;

	ws.addEventListener('open', () => {
		for (const message of socketQueue) ws.send(message);
		socketQueue = [];
	});
	ws.addEventListener('message', (event) => {
		try {
			handleIncoming(JSON.parse(event.data));
		} catch (err) {
			void reportError(
				'bridge',
				new Error(`Story Timeline sent a message this page could not read: ${(err as Error).message}`),
			);
		}
	});
	// ponytail: no reconnect. The server is this page's own process — if it goes, the page
	// is stale anyway and a reload is the honest fix. Add reconnect when it proves annoying.
	ws.addEventListener('close', () => failAll('The connection to Story Timeline closed. Reload the page.'));
	ws.addEventListener('error', () => failAll('The connection to Story Timeline failed. Reload the page.'));
}

/** No reply is ever coming: reject now rather than let every caller wait out its 30s. */
function failAll(message: string) {
	socketClosed = true;
	socketQueue = [];
	const waiting = [...pending.values()];
	pending.clear();
	for (const request of waiting) request.reject(bridgeError(message));
}

/** False when the message could not be handed over — the caller must fail loudly. */
function post(message: BridgeMessage, direct = false): boolean {
	if (webview) {
		webview.postMessage(message);
		return true;
	}
	if (!direct && browserHost.handles(message.action)) {
		runInBrowser(message);
		return true;
	}
	if (socketClosed || !socket) return false;
	const json = JSON.stringify(message);
	// Sends during CONNECTING would throw; the open handler drains this.
	if (socket.readyState === WebSocket.OPEN) socket.send(json);
	else socketQueue.push(json);
	return true;
}

/** Runs a host action in the page and answers it exactly as the backend would have. */
function runInBrowser(message: BridgeMessage) {
	browserHost.run(message.action, message.payload ?? {}).then(
		(payload) => {
			if (message.messageId) handleIncoming({ action: message.action, payload, messageId: message.messageId });
		},
		(err: Error) => {
			// Logged and shown like any other failure. A caller that awaits it and lets it go
			// reaches the rejection net too; the dedupe in alertFailure keeps that to one alert.
			void reportError(`Browser Host: ${message.action}`, err);
			if (message.messageId) pending.get(message.messageId)?.reject(err);
		}
	);
}

/**
 * Actions that wait on a file or folder dialog: the native one on Windows, the page's picker or
 * download in the browser. The user may keep it open as long as they like, so these get no
 * timeout. A timed-out export still wrote its file and then reported failure.
 * ponytail: a handler that crashes before replying hangs its caller; the crash itself is reported.
 */
const WAITS_ON_THE_USER = new Set([
	'AddImageToItem', 'SetCharacterPortrait', 'SetMapPicture',
	'ExportTimeline', 'ExportSessionChanges', 'ExportCalendar', 'ExportFullDB',
	'ImportCalendar', 'BrowseAndPreviewImport', 'BrowseAndPreviewTimelineImport',
	'BrowseAndPreviewSessionChanges', 'BrowseDataFolder',
]);

export function sendRequest<T>(action: string, payload: unknown = null, direct = false): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const id = ++messageCounter;
		// Safety net: if the backend never replies (handler crash before the
		// centralized catch, dropped message), reject after 30s instead of
		// leaving the caller awaiting forever.
		const timeout = WAITS_ON_THE_USER.has(action) ? undefined : setTimeout(() => {
			if (pending.delete(id)) {
				console.error(`[Bridge Timeout] No reply for '${action}' after 30s`);
				reject(bridgeError(`Bridge timeout: no reply for '${action}' after 30s`));
			}
		}, 30_000);
		pending.set(id, {
			action,
			resolve: (data) => {
				clearTimeout(timeout);
				pending.delete(id);
				resolve(data);
			},
			reject: (reason) => {
				clearTimeout(timeout);
				pending.delete(id);
				console.error(`[Bridge] '${action}' failed: ${reason.message}`);
				reject(reason);
			},
		});
		if (!post({ action, payload, messageId: id }, direct)) {
			pending.get(id)!.reject(bridgeError(`[Bridge Offline] Cannot request '${action}': no connection to the backend`));
		}
	});
}

// BL-18 (FC-C1): a caller that catches its own bridge error handles it however it likes. One
// that does not used to leave the failure in the console, which is not "shown to the user" —
// so the last uncaught one lands here. This used to report only failures stamped `bridge`,
// which meant a rejected promise from anywhere else in the page was silent; now every uncaught
// rejection is logged and shown, bridge or not. The browser host raises its own alert for the
// ones it makes, and the 5s dedupe below collapses the pair when one reaches both.
window.addEventListener('unhandledrejection', (event) => {
	const err = event.reason as BridgeError | undefined;
	event.preventDefault();
	void reportError(err?.bridge ? 'bridge' : 'unhandledrejection', event.reason);
});

/**
 * Registers the page's global error nets, the frontend counterpart to the try/catch wrapped
 * around every backend action in `MessageRouter.Dispatch`. Each HTML entry point is its own Vue
 * app with its own handler, so every entry calls this — alongside `installDevHelpers()`.
 */
export function installErrorReporting(app: App): void {
	// Anything a render, a watcher or a lifecycle hook throws. Vue swallows these by default.
	app.config.errorHandler = (err, _instance, info) => {
		void reportError(`vue: ${info}`, err);
	};
	window.addEventListener('error', (event) => {
		// Failed <img>/<script> loads fire here too and carry no Error; they are not crashes.
		if (!event.error) return;
		void reportError('window', event.error);
	});
}

/** Fire and forget. Nothing to reject, so a send that cannot go is reported here instead. */
export function send(action: string, payload: unknown = null) {
	if (!post({ action, payload })) {
		// No messageId means no promise, so there is nothing to reject and the net above
		// never sees this one. Report it here instead of leaving it in the console.
		void reportError(
			'bridge',
			new Error(`Cannot do '${action}': no connection to Story Timeline. Reload the page.`),
		);
	}
}

/** Request-response: resolves with the reply's payload, rejects with a `BridgeError`. */
export function request<T>(action: string, payload: unknown = null): Promise<T> {
	return sendRequest<T>(action, payload);
}

/** What a message that is not a reply goes to. `pushes.ts` sets it as it loads. */
let pushHandler: (message: BridgeMessage) => void = () => {};
export function onPush(handler: (message: BridgeMessage) => void) {
	pushHandler = handler;
}

// Replies and unprompted pushes from C#, whichever pipe they arrived on.
function handleIncoming(data: BridgeMessage) {
	const request = data.messageId ? pending.get(data.messageId) : undefined;
	if (request) {
		// BL-18 (FC-C1): the backend answers a failure with `{ status: 'error', message, detail }`.
		// That used to resolve, so every caller had to remember to look — and most did not. It
		// rejects here instead, once, and a caller that wants the message catches it.
		const failed = data.payload as BridgeErrorPayload | null;
		if (failed?.status === 'error') {
			// `payload` carries `detail` (the stack) and per-action flags such as `reported`. A
			// reply has no action of its own, so a message-less one is named after the request.
			request.reject(bridgeError(failed.message ?? `'${request.action}' failed`, failed));
		} else {
			request.resolve(data.payload);
		}
	} else if (data.action) {
		pushHandler(data);
	}
}

if (webview) {
	webview.addEventListener('message', (event) => {
		// PostWebMessageAsJson delivers an object, PostWebMessageAsString a string.
		try {
			handleIncoming(typeof event.data === 'string' ? JSON.parse(event.data) : event.data);
		} catch (err) {
			// Whatever this reply belonged to is now waiting out its 30s timeout, so say so
			// now rather than let the page look merely slow.
			void reportError(
				'bridge',
				new Error(`Story Timeline sent a message this window could not read: ${(err as Error).message}`),
			);
		}
	});
}
