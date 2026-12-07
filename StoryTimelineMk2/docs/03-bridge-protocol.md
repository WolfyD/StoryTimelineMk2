# 03 — Bridge Protocol (Vue ↔ C#)

Every page talks to C# through one JSON message protocol. It has two hosts:

- **Desktop**: WebView2's message channel inside a WinForms window.
- **Browser build (BL-68)**: a WebSocket to `StoryTimeline.Server` on loopback.

The messages are the same in both. The data actions are the same code, `DataActions` in
`StoryTimeline.Data`. Only the pipe differs, and so does what happens to the actions that need a
window, a file dialog or the shell.

```
 page (api.ts BackendAPI)
   │  window.chrome.webview present?            no → WebSocket /bridge  (+ browserHost.ts for host actions)
   ▼ yes
 WebView2 ──► MessageRouter ──┐                       BridgeSession ──┐
                              ▼                                       ▼
                    BridgeDispatcher (one process-wide pump, arrival order)
                              │
                 DataActions.TryHandle ── handled? ── yes → reply through the page's IBridgeChannel
                              │ no
                 host fallback: MessageRouter.RouteMessage (desktop)
                                BridgeSession.NotAvailable  (server: error reply)
```

| Side | File | Role |
|------|------|------|
| Frontend | `Frontend/src/bridge/api.ts` | `BackendAPI`: `send()` (fire-and-forget), `request()` (request/response), `onHostMessage()` (push subscription), and one typed method per action. Picks the transport, matches replies to requests, dispatches pushes, and holds the page's global error nets. |
| Frontend | `Frontend/src/bridge/browserHost.ts` | Browser build only. Runs the host actions inside the page: pop-ups for windows, `<input type=file>` with `/upload` for open dialogs, `/export` with a download for save dialogs. See §7. |
| Shared | `StoryTimeline.Data/Bridge/BridgeMessage.cs` | Incoming DTO: `Action`, `Payload` (`JsonElement`; a missing or `null` payload arrives as `{}`), `MessageId` (`int?`). |
| Shared | `StoryTimeline.Data/Bridge/BridgeDispatcher.cs` | Parses each message and queues it on one static pump for the whole process: one message at a time, in arrival order, across every window. Tries `DataActions.TryHandle`, then the host's fallback. It is the **only** safety net (§9). |
| Shared | `StoryTimeline.Data/Bridge/DataActions.cs`, `DataActions.App.cs` | Every action that needs only the database, the config and the file system (§6). One instance per page. Its host hooks are `OnSettingsApplied`, `OnChromeThemeApplied`, `OnImportMigrationFailed` and the static `SystemPrefersDark`. The desktop sets them; the server leaves them null. |
| Shared | `StoryTimeline.Data/Bridge/IBridgeChannel.cs` | `bool Post(object message)`: one page's outbound pipe. It returns false when the page has gone. |
| Shared | `StoryTimeline.Data/Bridge/BridgeHub.cs` | A weak-reference registry of every open page's channel. `Broadcast(action, payload)` pushes to all of them and drops the dead ones. It returns the number delivered. |
| Desktop | `Bridge/WebViewChannel.cs` | `IBridgeChannel` over `PostWebMessageAsJson`, marshalled to the UI thread. A disposed WebView2 is logged and reported as `false`. |
| Desktop | `Bridge/MessageRouter.cs` | One per window. It subscribes to `WebMessageReceived`, feeds the dispatcher, and is the desktop fallback: `RouteMessage()` handles windows, file dialogs, the shell and window chrome (§7). `SendToVue(action, payload)` pushes to its own page only. |
| Server | `StoryTimeline.Server/BridgeSession.cs` | One per WebSocket. Its `Outbox` channel queues sends because a socket allows one send at a time. Its fallback answers `'X' is not available in the browser build yet.` |

Every window hosts its own WebView2 and its own `MessageRouter`: `f_Main`, `f_Timeline`,
`f_AddEditItem`, `f_Calendar`, `f_YearCalendar`, `f_Characters`, `f_Relations` (twice when the
family tree is open), `f_Map`, `f_MapCast` and `f_Archive`. Every browser tab has its own
`BridgeSession`. Each page is an independent endpoint with its own `messageId` counter.

## 1. Wire format

| Direction | Shape | Notes |
|-----------|-------|-------|
| page → C# | `{ "action": "SaveItem", "payload": {…}, "messageId": 42 }` | `messageId` only on `request()`. It is a per-page counter starting at 1. `action` is matched exactly (case-sensitive). |
| C# → page, reply | `{ "messageId": 42, "payload": {…} }` | No `action`: replies are matched to requests by `messageId` alone. |
| C# → page, push | `{ "action": "ItemSaved", "payload": {…} }` | No `messageId`. |
| C# → page, failed request | `{ "messageId": 42, "payload": { "status": "error", "message": "…", "detail": "<stack>" } }` | `api.ts` turns any reply whose `status` is `"error"` into a rejection. |

A few pushes are written straight to the WebView2 with `PostWebMessageAsString` rather than
going through a channel: `SetTimelineId`, `SetCharactersContext`, `SetRelationsContext`,
`LoadItem` and `ZoomChanged`. `api.ts` parses string and object messages alike.

## 2. Frontend (`api.ts`)

**Transport.** If `window.chrome.webview` exists, the page is in WebView2 and everything goes
through `postMessage`. Otherwise `IS_BROWSER_HOST` is true:

- It opens a WebSocket to `/bridge` on the page's own origin. Anything sent before the socket
  opens is queued.
- Any action that `browserHost.handles()` is run in the page instead of being sent (§7).
- `window` `message` events from the same origin that carry `__storytimeline: true` are treated
  as pushes. That is how pop-ups and their openers push to each other, since one tab's socket
  cannot reach another.

**`request<T>(action, payload)`**:

1. It stores `{action, resolve, reject}` under a new `messageId` and posts.
2. A reply with `status: "error"` rejects with a `BridgeError`: `message`, plus `payload` (the
   stack in `detail`, and flags such as `reported`). Any other reply resolves with the payload.
3. Three cases reject immediately, with no reply needed:
   - nothing could be posted (`[Bridge Offline] …`);
   - the socket closed or failed (`failAll`, which rejects everything still waiting);
   - no reply after 30 s.

**`send(action, payload)`** is fire-and-forget. If it cannot post, it reports the failure
itself, because there is no promise to reject.

**Error nets.** Three things go through `reportError`:

- an `unhandledrejection` that no caller caught;
- `app.config.errorHandler`;
- a `window` `error` event.

`reportError` sends `LogFrontendError`, which writes the stack to app.log and replies with the
log path. Then it shows one `window.alert` naming that log; identical alerts within 5 s are
collapsed. Every entry calls `installErrorReporting(app)`. `logError()` does the logging half
alone, for a page that shows the failure itself.

**Pushes.** `handleIncoming` first applies the store-level ones itself: `InitReload`,
`ItemSaved`, `ItemDeleted`, `StoriesChanged`, `TagsChanged`, `HiddenRangesChanged`,
`NoteSaved`, `NoteDeleted`, `CalendarsChanged` (re-dispatched as a `calendars-changed` window
event) and `AchievementUnlocked`. Then it hands **every** push to the `onHostMessage`
listeners. Pages subscribe there for everything else (§5). Never listen on the pipe directly: a
browser tab has no WebView2.

## 3. Backend dispatch

- `BridgeDispatcher.Enqueue(json)` chains the message onto the static pump. Handlers therefore
  never run concurrently, even across windows. An `async` handler (`CheckForUpdates`) replies
  later, from its own task.
- **One net.** A handler never catches its own failure. The dispatcher catches every throw:
  - It logs it as `Bridge/<action>` with the stack.
  - If the message has a `messageId`, it replies `{ status: "error", message, detail }`.
  - If not, it calls the host's `showError`. That is a "Backend error" box on the desktop and
    stderr on the server.
  - A message it cannot parse is answered the same way when its `messageId` is still legible.
- **Replies and pushes.**
  - `DataActions` replies through the page's channel.
  - `MessageRouter.ReplyToVue` / `SendToVue` go through its `WebViewChannel`.
  - `BridgeHub.Broadcast` reaches every registered page, on both hosts. On the desktop, each
    `MessageRouter` registers its channel when constructed. On the server, each session
    registers its `Outbox` while the socket is open.

### Adding an action

1. **Decide which side it lives on.** If it needs only the database, the config or the file
   system, it is a data action. Otherwise (a window, a dialog, the shell) it is a host action.
2. **A data action:**
   - add a `case` to `DataActions.TryHandle` (`DataActions.cs`), or to `TryHandleAppAction`
     (`DataActions.App.cs`) for app-level ones;
   - write a `Handle…` method that reads `message.Payload` and replies with
     `ReplyToVue(message.MessageId, result)`;
   - do not catch: the dispatcher's net reports the failure (above).

   It then works on both hosts.
3. **A host action** needs two parts:
   - a `case` in `MessageRouter.RouteMessage` for the desktop;
   - an entry in `browserHost.ts` for the browser build.

   Without the second, the server replies "not available in the browser build yet".
4. **A typed method on `BackendAPI`** in `api.ts`, for example
   `async GetMaps(timelineId: number) { return await this.request<MapItem[]>('GetMaps', { timelineId }) }`.
   Payload keys are camelCase (§4).
5. **A row in §6 or §7.**

## 4. Casing

- Page → C# payload keys are **camelCase**.
  - Handlers that read fields with `Payload.GetProperty("…")` are case-sensitive, so the names
    in §6/§7 are exact.
  - Handlers that deserialize the whole payload use `PropertyNameCaseInsensitive = true`, so
    either casing works there. Those are `SaveItem`, `SaveNote`, `SaveCalendar`,
    `SaveLayoutSettings`, the filter saves, `SaveCharacter*`, `SaveStory`/`Book`/`Chapter`,
    `SaveMap`, `SaveLocation`, the `Bulk*` actions, `SaveChromeTheme` and `SaveAppThemes`.
- C# → page uses bare `JsonSerializer`, which keeps C# names.
  - Domain models come back **PascalCase** (`Item`, `Id`, `Name`, `DataRoot`).
  - Anonymous-object envelope fields are lowercase (`status`, `itemId`, `affected`).
  - Some replies mix the two, for example `{ status, Pictures }`.
  - A C# DTO meant to be camelCase on the page needs `[JsonPropertyName]` on every property.

## 5. Pushes (C# → page, unprompted)

`BridgeHub.Broadcast` reaches every page. `SendToVue` reaches one window.

| Push | Sent by | To | Payload | Who acts on it |
|------|---------|----|---------|----------------|
| `InitReload` | `f_Timeline` on close | landing page only | none | `timelineStore.loadTimelines()` |
| `SetTimelineId` | `f_Timeline.Load`, into a pre-warmed page | that timeline | `{ id, readOnly, characterId }` | `TimelineApp` loads the timeline |
| `SetCharactersContext` / `SetRelationsContext` | `f_Characters` / `f_Relations` load, into a pre-warmed page | that window | `{ timelineId, characterId }` | `CharactersApp` / `RelationsApp` |
| `LoadItem` | `f_AddEditItem.ReopenWithParams`, when the hidden editor is reused | the item editor | `{ timelineId, itemId, typeId, year, granularity }` | `EditItem` reloads |
| `ItemSaved` | `BroadcastItemSaved`, from `SaveItem`, `SaveCharacterFull`, `BulkEditItems`, `BulkEditMedia`, `DeletePicture` (only these five) | all | `{ Item, Tags, Characters, StoryRefs, HasPicture }` | `timelineStore.upsertItem` |
| `ItemDeleted` | `DeleteItem`, `DeleteCharacter`, `SaveCharacterFull` (dropped items) | all | `{ ItemId }` | `timelineStore.removeItem` |
| `TagsChanged` | `RenameTag`, `MergeTag`, `DeleteTag` | all | `{ Id, Into: { TagId, TagName } \| null }`, saying what tag `Id` became | `timelineStore.syncTag`; the Archive reloads tags |
| `StoriesChanged` | every story, book and chapter write | all | `{}` | `api.ts` refetches `GetAllStories` into `syncStories` when the store has story links; the Archive and item editor reload |
| `NoteSaved` / `NoteDeleted` | `SaveNote` / `DeleteNote` | all | the `NoteItem` / `{ NoteId }` | `timelineStore.syncNote` / `removeNote` |
| `HiddenRangesChanged` | `SaveHiddenRange`, `DeleteHiddenRange` | all | `{ TimelineId, Ranges }` (the whole list) | `timelineStore.setHiddenRanges` when it is the store's timeline |
| `ChromeThemeChanged` | `SaveChromeTheme` | all | the `ChromeTheme` | every page recolours; a theme-following timeline refetches `GetTimelineLayout` (D-47) |
| `CalendarsChanged` | `OpenCalendarEditorWindow`, when the editor closes | the opener | `{}` | re-dispatched as the `calendars-changed` window event; calendar lists reload |
| `AchievementUnlocked` | `StatsService` | all | the achievement | `notificationsStore.push` |
| `FocusCharacter` | `OpenCharactersWindow` / `OpenRelationsWindow` when that window is already open | all | `{ CharacterId }` | that window selects the character |
| `SetTreeRoot` | `OpenFamilyTreeWindow` when the tree is already open | the tree window | `{ CharacterId }` | `RelationsApp` (`only=tree`) re-roots |
| `ShowMap` | `OpenMapWindow` when the map is already open | all | `{ MapId, LocationId, CharacterId }` | `MapApp` goes there |
| `WindowOpened` / `WindowClosed` | `Announce`, for the sidebar windows (characters, relations, map, archive) | all | `{ Window }` (`characters`, `relations`, `map`, `archive`) | the timeline lights its sidebar button |
| `FocusTimelineItem` | `FocusTimelineItem` (data action) | all | `{ ItemId, AbsoluteStart }` | the timeline jumps to it |
| `MapCast` | `MapCast` (data action) | all | whatever the sender put in, untouched (`utils/mapCast.ts`) | the map ↔ cast window conversation |
| `MapCastClosed` | `OpenMapCastWindow`, when the cast window closes | the map | `{}` | the map stops sending |
| `YearCalendarClosed` | `OpenYearCalendarWindow`, when it closes | the opener | `{}` | the timeline un-lights its button |
| `SetCalendarYear` | `SetCalendarYear`, forwarded by `f_YearCalendar.SetYear` | the year calendar | `{ year }` | `YearCalendarApp` shows that year |
| `CloseRequested` | `f_AddEditItem` / `f_Archive` `OnFormClosing` (title bar X, Alt+F4, sidebar toggle) | that window | `{}` | the page runs its dirty / trash check and answers with `WindowClose` |
| `TopMostChanged` | every form's `PropagateTopMost` | that window | `{ isTopmost }` | the title bar's pin button |
| `ZoomChanged` | `f_Timeline.OnZoomFactorChanged`, after persisting | that timeline | `{ useCustomScaling, customScale }` | `TimelineApp` copies both into `store.settings` |
| `UpdateAvailable` | `f_Timeline`, after the background update check | that timeline | `{ version, url }` | the update banner |

## 6. Data actions (`DataActions`, both hosts)

Legend:

- **req**: `request()`.
- **f&f**: `send()`.
- The `BackendAPI` method has the action's name unless the Notes column says otherwise.
- The handler is `Handle<Action>`.
- Any throw becomes an error reply (§3), so "throws" below means "the promise rejects with that
  message".

### 6.1 Timelines (landing page)

| Action | Dir | Payload | Response | Notes |
|--------|-----|---------|----------|-------|
| `GetAllTimelines` | req | `{ args: [] }` (ignored) | `{ status, data: TimelineInfo[], itemCounts }` | `itemCounts` is item count per timeline id. |
| `CreateProject` | req | `{ title, author, calendarId }` | `number`: the new id, or `-1` | Method `CreateNewProject`. A bare number. `-1` is an empty title; a taken title also fails. |
| `GetTimelineData` | req | `{ id }` | `FullTimelineProject` (`Project`, `Items`, `Notes`, `HiddenRanges`, `ItemTags`, `ItemCharacters`, `Characters`, `ItemStoryRefs`, `ItemsWithPictures`), or `null` if `id` is not an int | Method `LoadTimelineData`. Also `SessionChanges.EnsureSnapshot` (BL-33: the first open of the process takes the session baseline). |
| `DeleteTimeline` | req | `{ id }` | `{ status }` | |
| `DuplicateTimeline` | req | `{ id, newTitle }` | `{ status, newId }` | `newTitle` null becomes `"Duplicate"`. |
| `SaveTimelineInfo` | req | `{ id, title, author, description, startYear, color?, calendarId? }` | `{ status }` | |
| `ShiftTimelineItems` | req | `{ timelineId, delta }` | `{ status, affected }` | `delta == 0` returns `affected: 0` without writing. |
| `SetTimelineItemsLodMask` | req | `{ timelineId, mask }` | `{ status, affected }` | One `UPDATE` of every item's `lod_visibility_mask`; the caller reloads. |
| `BulkEditItems` | req | `{ ids, importance?, color?, lodMask?, addTag?, removeTagId?, addStoryId?, removeStoryId? }` | `{ status, affected }` | BL-88, the Archive. See `ItemRepo.BulkEdit`: one transaction, and a field left out is left alone. `color: ""` clears it; types 7–9 keep their colour. Importance outside 1–10 throws. Broadcasts `ItemSaved` per id. |
| `ImportTimeline` | req | `{ path }` | `{ status }` | A `.stlm` through `TimelineExporter.ImportFromZip`. On the desktop the path comes from `BrowseAndPreviewTimelineImport`; in the browser, from `/upload`. |
| `PreviewTimelineImport` | req | `{ path }` | `{ status, preview }` | What a `.stlm` would bring in. Browser half of `BrowseAndPreviewTimelineImport`. |
| `PreviewImportDb` | req | `{ path }` | `{ status, preview }` | The same for a whole database (`.sqlite`/`.db`/`.sql`/`.stlm`). |
| `ExecuteImportDB` | req | `{ path }` | `{ status, skipped, logPath }` | A `MigrationException` calls `OnImportMigrationFailed` (the desktop shows its report window) and replies with an error carrying `reported: true`, so the page does not alert a second time. |

### 6.2 Items, tags, notes, hidden ranges

| Action | Dir | Payload | Response | Notes |
|--------|-----|---------|----------|-------|
| `GetItemForEdit` | req | `{ timelineId, itemId, typeId }` | `{ Item, Tags, Characters, Dismissals, StoryRefs, ChapterRefs, Calendar, Pictures }` | With no `itemId` it returns a fresh item carrying the timeline's `DefaultItemColor` and its `default_lod_mask` misc setting (255 when unset). An unknown `itemId` returns an error reply, `Item X no longer exists.` |
| `SaveItem` | req | `{ item, tagNames, characterAppearances: { CharacterId, Role }[], storyRefs, chapterRefs }` | `{ status, itemId }` | `ItemRepo.SaveItemFull` in one transaction, then broadcasts `ItemSaved`. |
| `DeleteItem` | req | `{ itemId }` | `{ status }` | Broadcasts `ItemDeleted`. |
| `GetItemsForYear` | req | `{ timelineId, year }` | `{ status, items }` | The year calendar. |
| `SearchTags` | req | `{ query }` | `Tag[]` | |
| `GetTopTags` | req | `{ timelineId, limit = 8 }` | `Tag[]` | |
| `GetTagList` | req | `{}` | `{ Id, Name, UsageCount }[]` | |
| `RenameTag` | req | `{ id, name }` | `{ status }` | Lower-cased and trimmed. A collision or an empty name throws. |
| `MergeTag` | req | `{ fromId, intoId }` | `{ status }` | Items carrying `fromId` carry `intoId` instead, and `fromId` is deleted. |
| `DeleteTag` | req | `{ id }` | `{ status, unlinked }` | The three tag writes each broadcast `TagsChanged`. |
| `SaveNote` | req | the `TimelineNote` itself | `{ status, noteId }` | Broadcasts `NoteSaved`. |
| `DeleteNote` | req | `{ noteId }` | `{ status }` | Broadcasts `NoteDeleted`. |
| `SaveHiddenRange` | req | `{ timelineId, startYear, endYear, label?, id = 0 }` | `{ status, range }` | `id` 0 inserts. Broadcasts `HiddenRangesChanged`. |
| `DeleteHiddenRange` | req | `{ id }` | `{ status }` | Broadcasts `HiddenRangesChanged`. |

### 6.3 Characters and relations (BL-15, BL-17, BL-73)

| Action | Dir | Payload | Response | Notes |
|--------|-----|---------|----------|-------|
| `GetTimelineCharacters` | req | `{ timelineId }` | `CharacterItem[]` | |
| `GetTimelineCalendar` | req | `{ timelineId }` | `Calendar` | The timeline's calendar with its LOD profile, so the characters window formats dates without loading the whole project. |
| `SaveCharacter` | req | the `CharacterItem` itself | `{ status, character }` | The reply carries the made id and the derived `Name`. |
| `SaveCharacterFull` | req | `{ character, droppedItemIds, birthItem?, deathItem? }` | `{ status, character }` | The character plus the birth/death items *Show on timeline* owns, in one transaction. After the commit it broadcasts `ItemDeleted` per dropped id and `ItemSaved` for the birth/death items. |
| `DeleteCharacter` | req | `{ id }` | `{ status }` | Broadcasts `ItemDeleted` for every item they owned. |
| `DismissCharacterLink` | req | `{ itemId, characterId }` | `{ status }` | Stops the auto-link suggesting that character for that item. |
| `GetCharacterAppearances` | req | `{ characterId }` | `CharacterAppearance[]` | |
| `GetCharacterIdForItem` | req | `{ itemId }` | `{ characterId \| null }` | Whether an item is someone's birth or death, so the canvas offers *Edit character*. |
| `FocusTimelineItem` | req | `{ itemId, absoluteStart }` | `{ status }` | Broadcasts `FocusTimelineItem`: the timeline is another window. |
| `GetCharacterRelations` | req | `{ characterId }` | `{ Relations, Types }` | |
| `GetTimelineRelations` | req | `{ timelineId }` | `{ Characters, Relations, Types }` | The relations window's whole web. |
| `SaveCharacterRelation` | req | the `CharacterRelationship` itself | `{ status, relation }` | A self-relation throws. |
| `DeleteCharacterRelation` | req | `{ id }` (int64) | `{ status }` | |
| `BulkRelate` | req | `{ ids, otherId, relationshipType, tickedFirst, relationshipModifier, relationshipDegree, replace, timelineId }` | `{ status, affected }` | The Archive's Characters tab. Relates each of `ids` to `otherId`, undated. An existing tie keeps its dates and notes. `replace` first drops each one's ties of that kind, at that end. No broadcast. |
| `GetRelationshipTypes` | req | `{}` | `RelationshipType[]` | |
| `SaveRelationshipType` | req | the `RelationshipType` itself | `{ status, type }` | Needs both an id and a name. |
| `DeleteRelationshipType` | req | `{ id }` | `{ status }` | |

### 6.4 Stories, books and media (item editor, Archive)

Every story, book or chapter write broadcasts `StoriesChanged`.

| Action | Dir | Payload | Response | Notes |
|--------|-----|---------|----------|-------|
| `GetAllStories` | req | `{}` | `Story[]` | All of them, every timeline. |
| `SearchBooks` | req | `{ query }` | `Book[]` | |
| `GetBookChapters` | req | `{ bookId }` | `Chapter[]` | |
| `GetArchiveStories` | req | `{ timelineId }` | `Story[]` with `NextStoryId`, `Characters`, `LocationIds`, `BookIds`, `ChapterIds`, `OtherTimelineRefs` | All stories; the page picks which to list. |
| `SaveStory` | req | `{ story, timelineId? }` | `{ status, story }` | `Id: ''` creates. Setting `PreviousStoryId` unlinks that story's other follower. With `timelineId`, links and `NextStoryId` are written too; without it, only the row. |
| `DeleteStory` | req | `{ id }` | `{ status }` | Applies to every timeline. |
| `GetArchiveBooks` | req | `{ timelineId }` | `Book[]` with `Chapters[].ItemIds`, `OtherTimelineRefs` | |
| `SaveBook` / `SaveChapter` | req | the `Book` / `Chapter` itself | `{ status, book }` / `{ status, chapter }` | `Id: ''` creates. |
| `DeleteBook` / `DeleteChapter` | req | `{ id }` | `{ status }` | A book takes its chapters and their item links with it. |
| `GetArchiveMedia` | req | `{ timelineId }` | `MediaItem[]` with `Uses[]` (`Kind` item/map/portrait, `Id`, `Name`, `TypeId`, `Here`) | This timeline's pictures and the unused ones. |
| `GetAllPictures` | req | `{}` | `MediaItem[]` | |
| `LinkImageToItem` | req | `{ pictureId, itemId }` | `{ status }` | |
| `RemoveImageFromItem` | req | `{ pictureId, itemId }` | `{ status }` | Unlinks, and deletes the picture if nothing else uses it. |
| `AddImagesToItem` | req | `{ itemId, paths[] }` | `{ status, Pictures }` | Imports each file into the media folder and links it. The browser half of `AddImageToItem` (§7). It does not broadcast; the editor adds the pictures from the reply. |
| `SavePictureInfo` | req | `{ id, title, description }` | `{ status }` | |
| `DeletePicture` | req | `{ id, timelineId }` | `{ status }` | Removes the picture from every timeline: items, maps and portraits lose it. Broadcasts `ItemSaved` for this timeline's items that showed it. |
| `BulkEditMedia` | req | `{ ids, attachTo?, detachFrom? }` | `{ status, affected }` | `attachTo` is an item id. `detachFrom` is a timeline id; type-7 items are exempt. Broadcasts `ItemSaved` per changed item. |
| `SetCharacterPortraitFromPath` | req | `{ characterId, path }` | `{ status, Picture }` | The path-taking half of `SetCharacterPortrait` (§7). `DataActions.ImportPortrait` also deletes the portrait it replaced. |

### 6.5 Maps (BL-16)

| Action | Dir | Payload | Response | Notes |
|--------|-----|---------|----------|-------|
| `GetMaps` | req | `{ timelineId }` | `MapItem[]` with their locations | The whole tree in one call. It does not wait for the drawing copies. |
| `EnsureMapViews` | req | `{ mapId }` | `MapItem` | Builds the capped drawing copies (views) of the map about to be drawn and waits for them. An unknown id throws. |
| `SaveMap` | req | the `MapItem` itself | `{ status, map }` | The reply carries the made id. |
| `DeleteMap` | req | `{ mapId }` | `{ status }` | |
| `SetMapPictureFromPath` | req | `{ mapId, path }` | `{ status, Map }` | The path half of `SetMapPicture` (§7). It looks the map up first, so a bad id leaves no orphan picture. |
| `SaveLocation` | req | the `LocationItem` itself | `{ status, location }` | |
| `DeleteLocation` | req | `{ locationId }` | `{ status }` | |
| `BulkEditPlaces` | req | `{ ids, mapIds?, color?, resetLook?, moveTo? }` | `{ status, affected }` | The Archive's Places tab. `moveTo` moves places to another map at the same x/y fraction. For a top-level map it gives the map a door there instead. One transaction, refused whole if something would end up under a map inside itself. No broadcast. |
| `GetLocationItems` | req | `{ locationId }` | `TimelineItem[]` | The pin's detail panel. |
| `GetMapEvents` | req | `{ timelineId }` | `MapEvent[]` | Everything that happened somewhere, with who was there. This drives the year scrubber and the paths. |
| `MapCast` | req | a `CastMessage` | `{ status }` | Relayed untouched as the `MapCast` broadcast. |

### 6.6 Calendars, layout presets, filters, timeline settings

| Action | Dir | Payload | Response | Notes |
|--------|-----|---------|----------|-------|
| `GetCalendarList` | req | `{}` | `{ Id, Name, UsageCount }[]` | |
| `GetCalendarById` | req | `{ id }` | `Calendar` | An unknown id throws. |
| `SaveCalendar` | req | the calendar itself | `{ status }` | `SaveCalendarWithLod`. |
| `DeleteCalendar` | req | `{ id }` | `{ status, reassigned }` | Timelines using it fall back to Gregorian. The default calendar cannot be deleted. |
| `ImportCalendarFile` | req | `{ path }` | `{ status, calendarId, name, nameCollision }` | The path half of `ImportCalendar` (§7). `CalendarExporter.Import` validates the file and saves a new calendar under new ids. |
| `GetLayoutSettingsList` | req | `{}` | `{ Id, Name, IsBuiltin }[]` | |
| `GetLayoutSettingsById` | req | `{ id = "ls_default" }` | `LayoutSettings` \| `null` | The one handler that catches its own failure: it logs and replies `null`. |
| `GetTimelineLayout` | req | `{ timelineId }` | `LayoutSettings` | What the timeline shows now: its own preset when locked, the app theme's otherwise (D-47). |
| `CreateLayoutPreset` | req | `{ name, cloneFrom = "ls_default" }` | `{ status, preset: { Id, Name }, layoutSettings }` | A clone with a new GUID. |
| `SaveLayoutSettings` | req | the `LayoutSettings` itself | `{ status, layoutSettings }` | |
| `ResetLayoutPreset` | req | `{ id }` | `{ status, layoutSettings }` | `DbInitializer.ResetBuiltinPreset`, then re-read. |
| `GetFilterRules` | req | `{ timelineId }` | `{ status, rules }` | |
| `SaveFilterRule` / `DeleteFilterRule` | req | the rule / `{ id }` | `{ status }` | |
| `GetFilterPresets` | req | `{}` | `{ status, presets }` | Global, not per timeline. |
| `SaveFilterPreset` / `DeleteFilterPreset` | req | the preset / `{ id }` | `{ status }` | |
| `SaveSettings` | req | `{ timelineId, layoutPresetId?, pixelsPerSubtick?, showGuides?, displayRadius?, isFullscreen?, useCustomScaling?, customScale?, panSpeedMultiplier?, panDeadzone?, keyboardPanSpeed?, defaultItemColor?, headerMode? }` | `{ status }` | Merged into the stored settings. Also sets the layout preset (`ls_default` when absent!). Then `OnSettingsApplied`: the desktop applies fullscreen and zoom to the window. |
| `ToggleFullscreen` / `ToggleCustomScaling` | f&f | `{ timelineId }` | none | Flips and persists the setting, then `OnSettingsApplied`. A no-op when `timelineId` is 0. |
| `SaveTimelineMinimised` | req | `{ timelineId, minimised }` | `{ status }` | |
| `GetMiscSetting` | req | `{ key, timelineId = 0 }` | `{ status, value }` | `timelineId` 0 is app-global. |
| `SetMiscSetting` | req | `{ key, value, timelineId = 0 }` | `{ status }` | |

### 6.7 App config, data folder, backups, themes

| Action | Dir | Payload | Response | Notes |
|--------|-----|---------|----------|-------|
| `GetAppConfig` | req | `{}` | `{ DataRoot, DbPath, MediaFolder, BackupsFolder, chromeTheme, themeInitialized, themes, activeThemeId, systemPrefersDark, performantPanning, showAchievementPopups, achievementSound }` | `systemPrefersDark` comes from the host hook: the registry on Windows, `false` on the server. |
| `SetDataRoot` | req | `{ path }` | `{ status, path, isNewDb }` | Points the config at the folder and re-initialises. It copies nothing. |
| `MoveDataFolder` | req | `{ path, overwrite? }` | `{ status: "ok", path }` \| `{ status: "exists" }` | `VACUUM INTO` the new folder, plus a copy of `Media/`. A folder at or inside the current root is refused. An existing `timeline.sqlite` there answers `exists`, and the page asks before resending with `overwrite`. |
| `CreateBackup` | req | `{ includeMedia }` | `{ status, path }` | `BackupService.CreateBackup` into the backups folder, then `PruneOldBackups`. No dialog. |
| `GetBackupSettings` | req | `{}` | `{ interval, lastAutoBackupAt, backupsFolder, recentBackups }` | |
| `SaveBackupSettings` | req | `{ interval }` | `{ status }` | |
| `SavePerformantPanning` | req | `{ value }` | `{ status }` | |
| `SaveNotificationSettings` | req | `{ showAchievementPopups?, achievementSound? }` | `{ status }` | |
| `SaveChromeTheme` | req | the `ChromeTheme` itself | `{ status }` | Saves it, calls `OnChromeThemeApplied` (the desktop recolours its forms) and broadcasts `ChromeThemeChanged`. |
| `SaveAppThemes` | req | `{ themes, activeThemeId }` | `{ status }` | Replaces the list whole (D-49). Every theme needs an id and a name. |
| `CheckForUpdates` | req | `{}` | `{ status, updateAvailable, version, url, notes }` | Runs on its own task, so the pump is not held. |
| `SkipVersion` | req | `{ version }` | `{ status }` | |
| `TriggerTestAchievement` / `TriggerRandomAchievement` / `TriggerRandomMilestone` / `ListAchievementKeys` | req | `{ key }` / `{}` | `{ status }` / `{ key, title, tier }[]` | Dev tools. |
| `LogFrontendError` | req | `{ context, message, stack }` | `{ status, logPath }` | Never throws. It is the channel failures are reported through. |

### 6.8 Work history (BL-33)

| Action | Dir | Payload | Response | Notes |
|--------|-----|---------|----------|-------|
| `GetSessionHistory` | req | `{ timelineId }` | `{ status, history: { timelineTitle, lastExportedAt, lastExportDay, emptyDays, days[] } }` | The days that changed something plus today, newest first. |
| `GetSessionChanges` | req | `{ timelineId, days? }` | `{ status, summary }` | Without `days`, today only. |
| `PruneSessionDays` | req | `{ timelineId }` | `{ status, pruned }` | Drops sealed days that changed nothing. |
| `MergeSessionDays` | req | `{ timelineId, days }` | `{ status, history }` | Folds neighbouring sealed days into one. Throws for today, for gaps, or across the last export. |
| `PreviewSessionChanges` | req | `{ path }` | `{ status, preview }` | Reads a `.stlc` file. The path half of `BrowseAndPreviewSessionChanges`. |
| `ApplySessionChanges` | req | `{ path, decisions: { itemId: "local" } }` | `{ status, result }` | Unnamed rows take the incoming version (last write wins). |

## 7. Host actions (`MessageRouter.RouteMessage`, desktop)

These need a window, a dialog or the shell, so the server cannot run them. In the browser build,
`browserHost.ts` intercepts each of them in the page before it reaches the socket. Any that
slipped through would get `'X' is not available in the browser build yet.`

### 7.1 Windows

On the desktop, every side window is a static singleton on `MessageRouter`.

- **`toggle: true`** (sent by the timeline's sidebar) closes the window when it is already open.
  That is `ClosedByToggle`.
- **`Announce`** broadcasts `WindowOpened`/`WindowClosed` so the sidebar button lights up.
- **`NotifyTimelineClosing`** closes them all when the timeline closes.
- **In the browser**, each window is a named pop-up, and opening it again navigates or focuses
  it. Only the opener hears `WindowOpened`/`WindowClosed`, through `pushToSelf`.

| Action | Dir | Payload | Response | Desktop | Browser |
|--------|-----|---------|----------|---------|---------|
| `OpenTimeline` | f&f | `{ id, readOnly?, characterId? }` | none | `f_Timeline.TakePrewarmed()`, and the landing page hides. `readOnly` (BL-66) opens a second, reference window. With `characterId` it shows one character's appearances (method `OpenCharacterTimeline`). | Navigates this tab. A read-only open uses the `storytimeline-reference` pop-up. |
| `OpenAddEditItemWindow` | f&f | `{ timelineId, itemId?, typeId = 1, year?, granularity? }` | none | `f_AddEditItem.GetOrCreate`, then `ReopenWithParams`. The editor is hidden and reused rather than closed, owned by the root owner, and brought forward if already visible (BL-87). Uses `Show()`, never `ShowDialog()`. | `editItem.html` pop-up |
| `OpenCalendarEditorWindow` | f&f | `{ calendarId? }` | none | `f_Calendar`. It pushes `CalendarsChanged` to the opener when it closes. | pop-up, with the same push on close |
| `OpenYearCalendarWindow` | req | `{ timelineId, calendarId, year }` | `{ status: "opened" \| "closed" }` | Toggles. Opens on `year`, the one in view; `SetCalendarYear` moves it after. It pushes `YearCalendarClosed` on close. | pop-up, toggles |
| `SetCalendarYear` | f&f | `{ year }` | none | Forwarded to the open year calendar as a push. | `postMessage` to the pop-up |
| `OpenCharactersWindow` | req | `{ timelineId, characterId?, toggle? }` | `{ status }` | If already open: `FocusCharacter` broadcast. | pop-up; the character rides the query string |
| `OpenRelationsWindow` | req | `{ timelineId, characterId?, toggle? }` | `{ status }` | Same as characters. | pop-up |
| `OpenFamilyTreeWindow` | req | `{ timelineId, characterId }` | `{ status }` | A second `f_Relations` with `TreeOnly` (`only=tree`), 960×700, not pre-warmed. If already open: `SetTreeRoot`. | `storytimeline-family-tree` pop-up |
| `OpenMapWindow` | req | `{ timelineId, mapId?, locationId?, characterId?, toggle? }` | `{ status }` | `f_Map`, pre-warmed. If already open: `ShowMap` broadcast. | pop-up |
| `OpenMapCastWindow` | req | `{ timelineId, activate = true }` | `{ status }` | `f_MapCast`, owned by the map window. `activate: false` shows it without taking focus. Remembers its bounds (`AppConfig.MapCastBounds`). Pushes `MapCastClosed` on close. | pop-up; bounds in `localStorage`. Asks for window-management permission to place it on another screen. A blocked auto-open replies `{ status: "blocked" }`. |
| `CloseMapCastWindow` | req | `{}` | `{ status }` | | closes the pop-up |
| `OpenArchiveWindow` | req | `{ timelineId, toggle? }` | `{ status }` | `f_Archive`, owned by the timeline. A toggle closes it through `CloseRequested`, so the page can deal with its trash. | pop-up. Never re-navigated, which would empty its trash: a toggle posts `CloseRequested`. |

### 7.2 Window chrome

| Action | Dir | Payload | Response | Desktop | Browser |
|--------|-----|---------|----------|---------|---------|
| `WindowMinimize` | f&f | `{}` | none | minimize | no-op |
| `WindowMaximizeRestore` | f&f | `{}` | none | `BorderlessFormBase` manual maximize to the current screen | toggles fullscreen |
| `WindowGetMaximized` | req | `{}` | `{ isMaximized }` | | `document.fullscreenElement` |
| `WindowClose` | f&f | `{}` | none | `CloseFromPage()` on a `WebViewForm`, else `Close()`. The item editor and the Archive override it to skip `CloseRequested`, because the page has already done its check. | closes the pop-up, or returns to `index.html` |
| `WindowStartDrag` | f&f | `{}` | none | `StartWindowDrag()` | no-op |
| `WindowGetTopMost` | req | `{}` | `{ isTopmost }` | | `false` |
| `WindowSetTopMost` | f&f | `{ topmost }` | none | Applied to the root owner, then `PropagateTopMostTree`. Every form pushes `TopMostChanged`. | no-op |

### 7.3 File dialogs and the shell

Each open dialog has a data-action half that takes a path (§6). The browser host picks the file,
`POST`s it to `/upload`, and calls that half with the returned path. Each save dialog becomes a
`POST /export` and a browser download.

| Action | Dir | Payload | Response | Desktop | Browser |
|--------|-----|---------|----------|---------|---------|
| `AddImageToItem` | req | `{ itemId }` | `{ status, Pictures }` \| `{ status: "cancelled" }` | multi-select dialog; it imports and links them itself, with the same `MediaRepo` calls as `AddImagesToItem` | pick (multiple) and upload, then `AddImagesToItem` |
| `SetCharacterPortrait` | req | `{ characterId }` | `{ status, Picture }` \| cancelled | dialog, then `ImportPortrait` | upload, then `SetCharacterPortraitFromPath` |
| `SetMapPicture` | req | `{ mapId }` | `{ status, Map }` \| cancelled | dialog, then `ImportMapPicture` | upload, then `SetMapPictureFromPath` |
| `ImportCalendar` | req | `{}` | as `ImportCalendarFile` \| cancelled | dialog | upload, then `ImportCalendarFile` |
| `BrowseAndPreviewImport` | req | `{}` | `{ status, preview }` \| cancelled | dialog, then preview | upload, then `PreviewImportDb` |
| `BrowseAndPreviewTimelineImport` | req | `{}` | `{ status, preview }` \| cancelled | dialog | upload, then `PreviewTimelineImport` |
| `BrowseAndPreviewSessionChanges` | req | `{}` | `{ status, preview }` \| cancelled | dialog | upload, then `PreviewSessionChanges` |
| `ExportTimeline` | req | `{ id, includeIds, includeMedia?, characterId? }` | `{ status, path }` \| cancelled | save dialog; a `.stlm` via `TimelineExporter.ExportToZip` | `/export` |
| `ExportSessionChanges` | req | `{ timelineId, days? }` | `{ status, path }` \| cancelled | save dialog; a `.stlc` | `/export` |
| `ExportFullDB` | req | `{ includeMedia }` | `{ status, path }` \| cancelled | a `.stlm` (`BackupService.WriteArchive`) with media, a `.sqlite` copy without | `/export` |
| `ExportCalendar` | req | `{ id }` \| `{ calendar }` | `{ status, path }` \| cancelled | save dialog; `CalendarExporter.ToJson`. `{ calendar }` exports the editor's unsaved state. | `/export` |
| `BrowseDataFolder` | req | `{}` | `{ path \| null }` | folder dialog | alert: desktop only (set `STORYTIMELINE_DATA_ROOT` instead) |
| `OpenDataFolder` / `OpenBackupsFolder` | f&f | `{}` | none | Explorer | alert showing the path |
| `OpenExternalUrl` | f&f | `{ url }` | none | default browser; http/https only | `window.open(…, 'noopener')` |
| `GetSystemFonts` | req | `{}` | `string[]` | installed families | `queryLocalFonts()` where granted, otherwise a per-OS web-safe list |

Any other action gets `Unknown action: X`.

## 8. The browser server (`StoryTimeline.Server`)

ASP.NET Core on Kestrel. Run it with `StoryTimeline.Server [--port N] [--spa <folder>]`.

- **Port.** Default `5123`, bound to `127.0.0.1` only.
- **SPA folder.** `wwwroot` next to the executable by default. When running from `bin/`, pass
  `--spa` with the path to `Frontend/dist`.
- **Data root.** `STORYTIMELINE_DATA_ROOT` overrides it (`AppConfig`).
- **Startup.** `DbInitializer.Initialize()` must succeed, otherwise exit 1. The stats database
  is non-fatal.

| Route | What |
|-------|------|
| `/` (static) | the built SPA, with default files |
| `/media/<path>` | the media folder. In WebView2 this is `https://media.app/<path>`; see `utils/mediaUrl.ts`. Unknown file types are served. |
| `/bridge` | WebSocket, one `BridgeSession` per page. Messages are capped at 8 MB. Closes on `ApplicationStopping` too, so Ctrl+C is immediate. |
| `POST /upload?name=<file>` | Raw body, up to 512 MB. Saved under `%TEMP%/StoryTimeline/uploads/<guid><ext>` (only the extension is kept). Returns `{ path, name }`. The folder is wiped at startup. |
| `POST /export` | Body `{ action, payload }`, one of `ExportTimeline`, `ExportSessionChanges`, `ExportFullDB`, `ExportCalendar`. Streams the file, deleting temp files on close. The name is in `X-Export-Filename`, URI-encoded. |

**Security.** Loopback binding keeps other machines out, but not other websites open in the same
browser, and not a DNS name rebound to 127.0.0.1. Every request is therefore checked: the
`Host` must be loopback, and the `Origin` must be absent or loopback. Anything else gets 403 and
a `Server/Refused` warning in the log. The bridge has no login of its own.

## 9. Quirks

- **Every request is answered.** On failure, the reply is `{ status: "error", message, detail }`
  and the promise rejects (§3). The 30 s timeout is the last resort.
- **No uniform envelope.** `CreateProject` returns a bare number. `GetLayoutSettingsById`
  returns `null` on failure. Many reads return bare arrays or models.
- **The pump is process-wide.** A slow handler holds up every window. Long work belongs in
  `Task.Run`, replying when done, as `CheckForUpdates` does.
- **Desktop dialogs hold the reply.** The promise stays pending until the dialog closes. The
  30 s timeout can fire on a dialog left open, and the late reply is then dropped.
- **`SaveSettings` resets the layout preset** to `ls_default` when `layoutPresetId` is left out.
- **`GetAllTimelines` sends a vestigial `{ args: [] }`.**
- **Fire-and-forget failures have no reply.** They reach the user through `showError` only, and
  on the server that means the terminal.
- **Browser pushes between windows are partial.** A pop-up hears `BridgeHub` broadcasts through
  its own socket. The host-side pushes that browserHost fakes (`WindowOpened`/`Closed`,
  `CalendarsChanged`, `YearCalendarClosed`, `MapCastClosed`) reach only the opener.
