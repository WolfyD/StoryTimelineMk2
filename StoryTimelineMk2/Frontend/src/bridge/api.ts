// The one object every page talks to the backend through. The pipe and its error nets live in
// transport.ts, the pushes in pushes.ts, the wrappers by what they touch in actions/; this file
// only puts them back together, so the pages and the tests that mock it still see one object.
import { send, request } from './transport';
import { onHostMessage } from './pushes';
import { timelines } from './actions/timelines';
import { items } from './actions/items';
import { world } from './actions/world';
import { app } from './actions/app';

export {
	logError,
	installErrorReporting,
	IS_BROWSER_HOST,
	type BridgeMessage,
	type BridgeErrorPayload,
	type BridgeError,
} from './transport';

export const BackendAPI = { send, request, onHostMessage, ...timelines, ...items, ...world, ...app };
