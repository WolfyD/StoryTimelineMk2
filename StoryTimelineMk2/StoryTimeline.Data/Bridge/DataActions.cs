using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    /// <summary>
    /// The half of the bridge that only touches the data layer: every action a host can answer
    /// without a window, a file dialog or a shell. Both the WinForms host and the local server
    /// (BL-68) dispatch into this, so nothing here may reference WinForms.
    /// Replies go out through an <see cref="IBridgeChannel"/> rather than a WebView2 directly.
    /// <para>
    /// Handlers do not catch. Both hosts wrap the dispatch in a safety net that logs the stack
    /// and replies <c>{ status: "error", message, detail }</c>, which the page shows; a catch
    /// here could only say less. The exceptions are the handlers whose reply shape differs by
    /// contract — <see cref="HandleGetLayoutSettingsById"/> answers null — or that run async.
    /// </para>
    /// </summary>
    public sealed partial class DataActions
    {
        private static readonly JsonSerializerOptions _jsonOpts = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };
        internal static JsonSerializerOptions JsonOpts => _jsonOpts;

        /// <summary>
        /// Set by the host: does the OS report a dark theme preference? Reported to the page by
        /// GetAppConfig so a first run can pick a matching theme. Reading it is platform-specific
        /// (the registry on Windows), so the host supplies it. Defaults to dark when unknown,
        /// matching the behaviour before the split.
        /// </summary>
        public static Func<bool> SystemPrefersDark { get; set; } = () => true;

        /// <summary>
        /// Set by the host: a timeline's settings were just saved, apply them to its window
        /// (fullscreen state, zoom factor). The browser host leaves it null and handles both
        /// in the page. Not static — the WinForms host needs the form the message came from.
        /// </summary>
        public Action<SettingsItem>? OnSettingsApplied { get; set; }

        /// <summary>Set by the host: the window chrome colors changed and should be repainted.</summary>
        public Action? OnChromeThemeApplied { get; set; }

        /// <summary>
        /// Set by the host: a database import failed at the migration stage, so nothing was
        /// merged. WinForms shows a copyable report; the browser falls back to the error reply.
        /// </summary>
        public Action<Exception>? OnImportMigrationFailed { get; set; }

        private readonly IBridgeChannel _channel;

        public DataActions(IBridgeChannel channel) => _channel = channel;

        /// <summary>
        /// Runs <paramref name="message"/> if it names a data action.
        /// </summary>
        /// <returns>false when the action belongs to the host, so the caller can try its own switch.</returns>
        public bool TryHandle(BridgeMessage message)
        {
            switch (message.Action)
            {
                // The page's own errors, written to app.log with the stack the backend logs.
                case "LogFrontendError":              HandleLogFrontendError(message); break;
                // DataActions.Timelines.cs
                case "GetTimelineData":               HandleGetTimelineData(message); break;
                case "CreateProject":                 HandleCreateProject(message); break;
                case "GetAllTimelines":               HandleGetAllTimelines(message); break;
                case "GetTimelineCalendar":           HandleGetTimelineCalendar(message); break;
                case "DeleteTimeline":                HandleDeleteTimeline(message); break;
                case "DuplicateTimeline":             HandleDuplicateTimeline(message); break;
                case "SaveTimelineInfo":              HandleSaveTimelineInfo(message); break;
                case "SaveTimelineMinimised":         HandleSaveTimelineMinimised(message); break;
                case "SaveSettings":                  HandleSaveSettings(message); break;
                case "ToggleFullscreen":              HandleToggleFullscreen(message); break;
                case "ToggleCustomScaling":           HandleToggleCustomScaling(message); break;
                // DataActions.Sessions.cs
                case "GetSessionChanges":             HandleGetSessionChanges(message); break;
                case "GetSessionHistory":             HandleGetSessionHistory(message); break;
                case "PreviewSessionChanges":         HandlePreviewSessionChanges(message); break;
                case "ApplySessionChanges":           HandleApplySessionChanges(message); break;
                case "PruneSessionDays":              HandlePruneSessionDays(message); break;
                case "MergeSessionDays":              HandleMergeSessionDays(message); break;
                // DataActions.Items.cs
                case "GetItemForEdit":                HandleGetItemForEdit(message); break;
                case "GetItemsForYear":               HandleGetItemsForYear(message); break;
                case "DeleteItem":                    HandleDeleteItem(message); break;
                case "SaveNote":                      HandleSaveNote(message); break;
                case "DeleteNote":                    HandleDeleteNote(message); break;
                case "SaveHiddenRange":               HandleSaveHiddenRange(message); break;
                case "DeleteHiddenRange":             HandleDeleteHiddenRange(message); break;
                case "ShiftTimelineItems":            HandleShiftTimelineItems(message); break;
                case "SetTimelineItemsLodMask":       HandleSetTimelineItemsLodMask(message); break;
                case "BulkEditItems":                 HandleBulkEditItems(message); break;
                case "SaveItem":                      HandleSaveItem(message); break;
                // DataActions.Tags.cs
                case "SearchTags":                    HandleSearchTags(message); break;
                case "GetTopTags":                    HandleGetTopTags(message); break;
                case "GetTagList":                    HandleGetTagList(message); break;
                case "RenameTag":                     HandleRenameTag(message); break;
                case "DeleteTag":                     HandleDeleteTag(message); break;
                case "MergeTag":                      HandleMergeTag(message); break;
                // DataActions.Characters.cs
                case "GetTimelineCharacters":         HandleGetTimelineCharacters(message); break;
                case "SaveCharacter":                 HandleSaveCharacter(message); break;
                case "SaveCharacterFull":             HandleSaveCharacterFull(message); break;
                case "DeleteCharacter":               HandleDeleteCharacter(message); break;
                case "GetCharacterAppearances":       HandleGetCharacterAppearances(message); break;
                case "FocusTimelineItem":             HandleFocusTimelineItem(message); break;
                case "DismissCharacterLink":          HandleDismissCharacterLink(message); break;
                case "GetCharacterIdForItem":         HandleGetCharacterIdForItem(message); break;
                case "SetCharacterPortraitFromPath":  HandleSetCharacterPortraitFromPath(message); break;
                // DataActions.Relations.cs
                case "GetCharacterRelations":         HandleGetCharacterRelations(message); break;
                case "GetTimelineRelations":          HandleGetTimelineRelations(message); break;
                case "SaveCharacterRelation":         HandleSaveCharacterRelation(message); break;
                case "DeleteCharacterRelation":       HandleDeleteCharacterRelation(message); break;
                case "BulkRelate":                    HandleBulkRelate(message); break;
                case "GetRelationshipTypes":          HandleGetRelationshipTypes(message); break;
                case "SaveRelationshipType":          HandleSaveRelationshipType(message); break;
                case "DeleteRelationshipType":        HandleDeleteRelationshipType(message); break;
                // DataActions.Stories.cs
                case "GetAllStories":                 HandleGetAllStories(message); break;
                case "SearchBooks":                   HandleSearchBooks(message); break;
                case "GetBookChapters":               HandleGetBookChapters(message); break;
                case "GetArchiveStories":             HandleGetArchiveStories(message); break;
                case "SaveStory":                     HandleSaveStory(message); break;
                case "DeleteStory":                   HandleDeleteStory(message); break;
                case "GetArchiveBooks":               HandleGetArchiveBooks(message); break;
                case "SaveBook":                      HandleSaveBook(message); break;
                case "SaveChapter":                   HandleSaveChapter(message); break;
                case "DeleteBook":                    HandleDeleteBook(message); break;
                case "DeleteChapter":                 HandleDeleteChapter(message); break;
                // DataActions.Media.cs
                case "GetArchiveMedia":               HandleGetArchiveMedia(message); break;
                case "SavePictureInfo":               HandleSavePictureInfo(message); break;
                case "DeletePicture":                 HandleDeletePicture(message); break;
                case "BulkEditMedia":                 HandleBulkEditMedia(message); break;
                case "RemoveImageFromItem":           HandleRemoveImageFromItem(message); break;
                case "GetAllPictures":                HandleGetAllPictures(message); break;
                case "LinkImageToItem":               HandleLinkImageToItem(message); break;
                case "AddImagesToItem":               HandleAddImagesToItem(message); break;
                // DataActions.Layout.cs
                case "GetLayoutSettingsList":         HandleGetLayoutSettingsList(message); break;
                case "GetLayoutSettingsById":         HandleGetLayoutSettingsById(message); break;
                case "GetTimelineLayout":             HandleGetTimelineLayout(message); break;
                case "CreateLayoutPreset":            HandleCreateLayoutPreset(message); break;
                case "SaveLayoutSettings":            HandleSaveLayoutSettings(message); break;
                case "ResetLayoutPreset":             HandleResetLayoutPreset(message); break;
                // DataActions.Calendars.cs
                case "GetCalendarList":               HandleGetCalendarList(message); break;
                case "GetCalendarById":               HandleGetCalendarById(message); break;
                case "SaveCalendar":                  HandleSaveCalendar(message); break;
                case "DeleteCalendar":                HandleDeleteCalendar(message); break;
                case "ImportCalendarFile":            HandleImportCalendarFile(message); break;
                // DataActions.Settings.cs
                case "GetFilterRules":                HandleGetFilterRules(message); break;
                case "SaveFilterRule":                HandleSaveFilterRule(message); break;
                case "DeleteFilterRule":              HandleDeleteFilterRule(message); break;
                case "GetFilterPresets":              HandleGetFilterPresets(message); break;
                case "SaveFilterPreset":              HandleSaveFilterPreset(message); break;
                case "DeleteFilterPreset":            HandleDeleteFilterPreset(message); break;
                case "GetMiscSetting":                HandleGetMiscSetting(message); break;
                case "SetMiscSetting":                HandleSetMiscSetting(message); break;
                // DataActions.App.cs
                case "GetAppConfig":                  HandleGetAppConfig(message); break;
                case "SavePerformantPanning":         HandleSavePerformantPanning(message); break;
                case "SaveNotificationSettings":      HandleSaveNotificationSettings(message); break;
                case "SaveChromeTheme":               HandleSaveChromeTheme(message); break;
                case "SaveAppThemes":                 HandleSaveAppThemes(message); break;
                case "TriggerTestAchievement":        HandleTriggerTestAchievement(message); break;
                case "TriggerRandomAchievement":      HandleTriggerRandom(message, "achievement"); break;
                case "TriggerRandomMilestone":        HandleTriggerRandom(message, "milestone"); break;
                case "ListAchievementKeys":           HandleListAchievementKeys(message); break;
                case "CheckForUpdates":               HandleCheckForUpdates(message); break;
                case "SkipVersion":                   HandleSkipVersion(message); break;
                // DataActions.DataFolder.cs
                case "SetDataRoot":                   HandleSetDataRoot(message); break;
                case "MoveDataFolder":                HandleMoveDataFolder(message); break;
                case "CreateBackup":                  HandleCreateBackup(message); break;
                case "GetBackupSettings":             HandleGetBackupSettings(message); break;
                case "SaveBackupSettings":            HandleSaveBackupSettings(message); break;
                case "ImportTimeline":                HandleImportTimeline(message); break;
                case "ExecuteImportDB":               HandleExecuteImportDB(message); break;
                case "PreviewImportDb":               HandlePreviewImportDb(message); break;
                case "PreviewTimelineImport":         HandlePreviewTimelineImport(message); break;
                // DataActions.Maps.cs
                case "MapCast":                       HandleMapCast(message); break;
                case "GetMaps":                       HandleGetMaps(message); break;
                case "EnsureMapViews":                HandleEnsureMapViews(message); break;
                case "SaveMap":                       HandleSaveMap(message); break;
                case "DeleteMap":                     HandleDeleteMap(message); break;
                case "SaveLocation":                  HandleSaveLocation(message); break;
                case "DeleteLocation":                HandleDeleteLocation(message); break;
                case "BulkEditPlaces":                HandleBulkEditPlaces(message); break;
                case "GetLocationItems":              HandleGetLocationItems(message); break;
                case "GetMapEvents":                  HandleGetMapEvents(message); break;
                case "SetMapPictureFromPath":         HandleSetMapPictureFromPath(message); break;
                default: return false;
            }
            return true;
        }

        /// <summary>Same shape the page has always received: <c>{ messageId, payload }</c>.</summary>
        private void ReplyToVue(int? messageId, object? payload)
            => _channel.Post(new { messageId, payload });

        /// <summary>
        /// Writes a frontend error to app.log with its stack, and replies with the log path so the
        /// page can tell the user where the detail went. Deliberately never throws: this is the
        /// handler failures are reported *through*, so it must not become a failure itself.
        /// </summary>
        private void HandleLogFrontendError(BridgeMessage message)
        {
            string Text(string name) =>
                message.Payload.TryGetProperty(name, out var el) && el.ValueKind == JsonValueKind.String
                    ? el.GetString() ?? "" : "";

            string context = Text("context");
            string detail  = Text("stack");
            if (detail.Length == 0) detail = Text("message");

            Logger.Error($"Frontend/{(context.Length == 0 ? "window" : context)}", detail);
            ReplyToVue(message.MessageId, new { status = "ok", logPath = Logger.LogPath });
        }

        private void ReplyOk(BridgeMessage message) => ReplyToVue(message.MessageId, new { status = "ok" });

        private static string RequiredPath(BridgeMessage message)
        {
            var path = message.Payload.TryGetProperty("path", out var p) ? p.GetString() : null;
            if (string.IsNullOrWhiteSpace(path)) throw new ArgumentException("Missing path parameter.");
            if (!File.Exists(path)) throw new FileNotFoundException($"File not found: {path}", path);
            return path;
        }
    }

    /// <summary>
    /// The payload parts a handler cannot do without. A missing or mistyped one fails with the action
    /// and the key named, where a bare <c>GetProperty</c> said only "The given key was not present in
    /// the dictionary." The tests' <c>BridgeSource.RequiredKeys</c> reads these calls by name.
    /// </summary>
    internal static class PayloadReads
    {
        public static int Int(this BridgeMessage message, string key) =>
            Required(message, key, JsonValueKind.Number, "a number").GetInt32();

        public static string Str(this BridgeMessage message, string key) =>
            Required(message, key, JsonValueKind.String, "text").GetString()!;

        /// <summary>The whole payload as <typeparamref name="T"/>.</summary>
        public static T Body<T>(this BridgeMessage message) where T : class =>
            (message.Payload.ValueKind == JsonValueKind.Object
                ? JsonSerializer.Deserialize<T>(message.Payload.GetRawText(), DataActions.JsonOpts) : null)
            ?? throw new ArgumentException($"{message.Action} received an empty payload.");

        private static JsonElement Required(BridgeMessage message, string key, JsonValueKind kind, string what)
        {
            if (message.Payload.ValueKind != JsonValueKind.Object || !message.Payload.TryGetProperty(key, out var el))
                throw new ArgumentException($"{message.Action} needs '{key}', and it was not sent.");
            if (el.ValueKind != kind)
                throw new ArgumentException($"{message.Action} needs '{key}' as {what}, and got {el.ValueKind}.");
            return el;
        }
    }
}
