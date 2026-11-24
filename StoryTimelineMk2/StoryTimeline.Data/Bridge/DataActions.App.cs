using StoryTimelineMk2.Database;
using StoryTimelineMk2.Database.Migrations;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace StoryTimelineMk2.Bridge
{
    /// <summary>
    /// App-level actions that used to live in the WinForms router (BL-68 phase 3). Each one
    /// either needed no window at all, or needed one only for the last step — those keep the
    /// data half here and hand the window part back through a hook the host sets.
    /// </summary>
    public sealed partial class DataActions
    {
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

        /// <returns>true when the action was handled here.</returns>
        private bool TryHandleAppAction(BridgeMessage message)
        {
            switch (message.Action)
            {
                case "SaveItem":                 HandleSaveItem(message); break;
                case "SaveSettings":             HandleSaveSettings(message); break;
                case "ToggleFullscreen":         HandleToggleFullscreen(message); break;
                case "ToggleCustomScaling":      HandleToggleCustomScaling(message); break;
                case "SaveChromeTheme":          HandleSaveChromeTheme(message); break;
                case "SaveAppThemes":            HandleSaveAppThemes(message); break;
                case "TriggerTestAchievement":   HandleTriggerTestAchievement(message); break;
                case "TriggerRandomAchievement": HandleTriggerRandom(message, "achievement"); break;
                case "TriggerRandomMilestone":   HandleTriggerRandom(message, "milestone"); break;
                case "ListAchievementKeys":      HandleListAchievementKeys(message); break;
                case "CheckForUpdates":          HandleCheckForUpdates(message); break;
                case "SkipVersion":              HandleSkipVersion(message); break;
                case "ExecuteImportDB":          HandleExecuteImportDB(message); break;
                // Dialog-free halves of the file actions: the host picks the file, this reads it.
                case "PreviewImportDb":          HandlePreviewImportDb(message); break;
                case "PreviewTimelineImport":    HandlePreviewTimelineImport(message); break;
                case "ImportCalendarFile":       HandleImportCalendarFile(message); break;
                case "AddImagesToItem":          HandleAddImagesToItem(message); break;
                case "SetCharacterPortraitFromPath": HandleSetCharacterPortraitFromPath(message); break;
                case "SetMapPictureFromPath":    HandleSetMapPictureFromPath(message); break;
                default: return false;
            }
            return true;
        }

        // ── Items ──────────────────────────────────────────────────────────────

        private void HandleSaveItem(BridgeMessage message)
        {
            var payload = JsonSerializer.Deserialize<SaveItemPayload>(message.Payload.GetRawText(), _jsonOpts);
            var item = JsonSerializer.Deserialize<TimelineItem>(payload!.Item.GetRawText(), _jsonOpts);

            var itemRepo = new ItemRepo();
            string savedId = itemRepo.SaveItemFull(item!, payload.TagNames, payload.CharacterAppearances,
                payload.StoryRefs, payload.ChapterRefs);

            ReplyToVue(message.MessageId, new { status = "ok", itemId = savedId });
            BroadcastItemSaved(savedId);
        }

        /// <summary>
        /// Pushes a saved item to every open page so canvases update without a full reload. The edit
        /// screen is a separate window (WinForms) or tab (browser), so a broadcast is the only route
        /// that reaches the timeline in both hosts. Called after the write has committed.
        /// </summary>
        internal static void BroadcastItemSaved(string itemId)
        {
            var itemRepo = new ItemRepo();
            var savedItem = itemRepo.GetItemById(itemId);
            // Deleted by another window between the commit and here: there is nothing to upsert,
            // and the ItemDeleted push already told every page.
            if (savedItem is null) return;
            // A birth or death item whose character has Show on timeline off: kept, but every read
            // leaves it out, so a page that has it drawn must drop it. An ItemSaved put it back.
            if (itemRepo.IsHiddenCharacterItem(itemId))
            {
                BridgeHub.Broadcast("ItemDeleted", new { ItemId = itemId });
                return;
            }
            var links = itemRepo.GetItemLinksById(itemId);
            BridgeHub.Broadcast("ItemSaved", new
            {
                Item = savedItem,
                Tags = links.Tags,
                Characters = links.Characters,
                StoryRefs = links.StoryRefs,
                HasPicture = links.HasPicture,
            });
        }

        private sealed class SaveItemPayload
        {
            [JsonPropertyName("item")]
            public JsonElement Item { get; set; }

            [JsonPropertyName("tagNames")]
            public List<string> TagNames { get; set; } = null!;

            [JsonPropertyName("characterAppearances")]
            public List<ItemRepo.CharacterAppearanceInput> CharacterAppearances { get; set; } = null!;

            [JsonPropertyName("storyRefs")]
            public List<string> StoryRefs { get; set; } = null!;

            [JsonPropertyName("chapterRefs")]
            public List<string> ChapterRefs { get; set; } = null!;
        }

        // ── Timeline settings ──────────────────────────────────────────────────

        private void HandleSaveSettings(BridgeMessage message)
        {
            var p = message.Payload;
            int timelineId = p.GetProperty("timelineId").GetInt32();

            string layoutPresetId = "ls_default";
            if (p.TryGetProperty("layoutPresetId", out var lpEl) && lpEl.GetString() is string lp)
                layoutPresetId = lp;

            var settingsRepo = new SettingsRepo();
            var settings = settingsRepo.GetOrCreateSettings(timelineId);
            if (p.TryGetProperty("pixelsPerSubtick",   out var e3)) settings.PixelsPerSubtick   = e3.GetInt32();
            if (p.TryGetProperty("showGuides",         out var e4)) settings.ShowGuides         = e4.GetBoolean();
            if (p.TryGetProperty("displayRadius",      out var e5)) settings.DisplayRadius      = e5.GetInt32();
            if (p.TryGetProperty("isFullscreen",       out var e6)) settings.IsFullscreen       = e6.GetBoolean();
            if (p.TryGetProperty("useCustomScaling",   out var e7)) settings.UseCustomScaling   = e7.GetBoolean();
            if (p.TryGetProperty("customScale",        out var e8)) settings.CustomScale        = e8.GetSingle();
            if (p.TryGetProperty("panSpeedMultiplier", out var e9)) settings.PanSpeedMultiplier = e9.GetSingle();
            if (p.TryGetProperty("panDeadzone",        out var ea)) settings.PanDeadzone        = ea.GetInt32();
            if (p.TryGetProperty("keyboardPanSpeed",   out var ed)) settings.KeyboardPanSpeed   = ed.GetSingle();
            if (p.TryGetProperty("defaultItemColor",   out var eb)) settings.DefaultItemColor   = eb.GetString() ?? "#000000";
            if (p.TryGetProperty("headerMode",         out var ec)) settings.HeaderMode         = ec.GetInt32();

            settingsRepo.SaveSettings(settings);
            new TimelineRepo().SetLayoutPreset(timelineId, layoutPresetId);

            OnSettingsApplied?.Invoke(settings);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        // Both arrive fire-and-forget (BackendAPI.send), so there is no reply to give; the host
        // applies the flipped setting to its window through OnSettingsApplied.
        private void HandleToggleFullscreen(BridgeMessage message)
            => ToggleSetting(message, s => s.IsFullscreen = !s.IsFullscreen);

        private void HandleToggleCustomScaling(BridgeMessage message)
            => ToggleSetting(message, s => s.UseCustomScaling = !s.UseCustomScaling);

        private void ToggleSetting(BridgeMessage message, Action<SettingsItem> flip)
        {
            int timelineId = message.Payload.TryGetProperty("timelineId", out var tlEl) ? tlEl.GetInt32() : 0;
            if (timelineId == 0) return;

            var settingsRepo = new SettingsRepo();
            var settings = settingsRepo.GetOrCreateSettings(timelineId);
            flip(settings);
            settingsRepo.SaveSettings(settings);
            OnSettingsApplied?.Invoke(settings);
        }

        // ── App config ─────────────────────────────────────────────────────────

        private void HandleSaveChromeTheme(BridgeMessage message)
        {
            var theme = JsonSerializer.Deserialize<ChromeTheme>(message.Payload.GetRawText(), _jsonOpts);
            if (theme == null)
            {
                ReplyToVue(message.MessageId, new { status = "error", message = "Invalid theme payload" });
                return;
            }
            AppConfig.Instance.ChromeTheme = theme;
            AppConfig.Instance.ThemeInitialized = true;
            AppConfig.Instance.Save();
            OnChromeThemeApplied?.Invoke();
            // Every open page recolours itself from this, and a timeline that follows the theme
            // refetches its layout (D-47). The forms are the host's, through the hook above.
            BridgeHub.Broadcast("ChromeThemeChanged", theme);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        /// <summary>
        /// The user's own themes and which theme the applied one came from (D-49), replaced whole:
        /// the dialog owns the list. `themes` is required, so an empty payload fails before the write.
        /// </summary>
        private void HandleSaveAppThemes(BridgeMessage message)
        {
            var themes = JsonSerializer.Deserialize<List<SavedAppTheme>>(
                message.Payload.GetProperty("themes").GetRawText(), _jsonOpts) ?? new();
            if (themes.Any(t => string.IsNullOrWhiteSpace(t.Id) || string.IsNullOrWhiteSpace(t.Name)))
            {
                ReplyToVue(message.MessageId, new { status = "error", message = "Every theme needs an id and a name" });
                return;
            }
            var cfg = AppConfig.Instance;
            cfg.Themes = themes;
            cfg.ActiveThemeId = message.Payload.TryGetProperty("activeThemeId", out var active)
                && active.ValueKind == JsonValueKind.String ? active.GetString() : null;
            cfg.Save();
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        // ── Achievements (dev tools) ───────────────────────────────────────────

        private void HandleTriggerTestAchievement(BridgeMessage message)
        {
            StatsService.TriggerTestAchievement(message.Payload.GetProperty("key").GetString() ?? "");
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleTriggerRandom(BridgeMessage message, string tier)
        {
            StatsService.TriggerRandom(tier);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleListAchievementKeys(BridgeMessage message)
            => ReplyToVue(message.MessageId, StatsService.GetAllKeysSummary().ToList());

        // ── Update checker ─────────────────────────────────────────────────────

        private void HandleCheckForUpdates(BridgeMessage message)
        {
            _ = Task.Run(async () =>
            {
                try
                {
                    var info = await UpdateChecker.CheckAsync(forceCheck: true);
                    ReplyToVue(message.MessageId, info == null
                        ? new { status = "ok", updateAvailable = false }
                        : (object)new
                        {
                            status          = "ok",
                            updateAvailable = true,
                            version         = info.Version,
                            url             = info.Url,
                            notes           = info.Notes,
                        });
                }
                catch (Exception ex)
                {
                    Logger.Error("CheckForUpdates", ex);
                    ReplyToVue(message.MessageId, new { status = "error", message = ex.Message, detail = ex.ToString() });
                }
            });
        }

        private void HandleSkipVersion(BridgeMessage message)
        {
            UpdateChecker.SkipVersion(message.Payload.GetProperty("version").GetString()!);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        // ── File actions, minus the file picking ───────────────────────────────

        private void HandleExecuteImportDB(BridgeMessage message)
        {
            try
            {
                // A legacy backup can lose rows the current schema will not accept. The import
                // still succeeded, so this is not an error — but the user has to be told, or the
                // missing items look like a bug in the app rather than the age of the file.
                int skipped = DatabaseImporter.Import(RequiredPath(message));
                ReplyToVue(message.MessageId, new { status = "ok", skipped, logPath = Logger.LogPath });
            }
            catch (MigrationException ex)
            {
                // The backup could not be brought to the current schema; nothing was merged.
                Logger.Error("ExecuteImportDB", ex);
                OnImportMigrationFailed?.Invoke(ex);
                ReplyToVue(message.MessageId, new
                {
                    status = "error",
                    message = ex.Message,
                    detail = ex.ToString(),
                    reported = OnImportMigrationFailed != null,
                });
            }
        }

        private void HandlePreviewImportDb(BridgeMessage message)
        {
            var preview = DatabaseImporter.GetImportPreview(RequiredPath(message));
            ReplyToVue(message.MessageId, new { status = "ok", preview });
        }

        private void HandlePreviewTimelineImport(BridgeMessage message)
        {
            var preview = TimelineExporter.GetZipPreview(RequiredPath(message));
            ReplyToVue(message.MessageId, new { status = "ok", preview });
        }

        private void HandleImportCalendarFile(BridgeMessage message)
        {
            var (cal, nameCollision) = CalendarExporter.Import(RequiredPath(message));
            ReplyToVue(message.MessageId, new { status = "ok", calendarId = cal.Id, name = cal.Name, nameCollision });
        }

        private void HandleAddImagesToItem(BridgeMessage message)
        {
            var itemId = message.Payload.GetProperty("itemId").GetString()!;
            var paths = message.Payload.GetProperty("paths").EnumerateArray().Select(e => e.GetString()!);
            ReplyToVue(message.MessageId, new { status = "ok", Pictures = AddImagesToItem(itemId, paths) });
        }

        /// <summary>
        /// Imports each file and attaches it to the item. The desktop's <c>AddImageToItem</c> calls
        /// this after its dialog, and the browser build after an upload.
        /// </summary>
        internal static List<MediaItem> AddImagesToItem(string itemId, IEnumerable<string> paths)
        {
            var mediaRepo = new MediaRepo();
            var pictures = new List<MediaItem>();
            foreach (var filePath in paths)
            {
                if (!File.Exists(filePath)) throw new FileNotFoundException($"File not found: {filePath}", filePath);
                var picture = mediaRepo.ImportAndSaveMedia(filePath, Path.GetFileNameWithoutExtension(filePath), "");
                mediaRepo.LinkPictureToItem(picture.Id, itemId);
                pictures.Add(picture);
            }
            return pictures;
        }

        /// <summary>
        /// The browser half of <c>SetCharacterPortrait</c> (BL-15): the page uploads the file first,
        /// so this one gets a path instead of opening a dialog. The desktop's handler in
        /// MessageRouter opens the dialog and then calls the same <see cref="ImportPortrait"/>.
        /// </summary>
        private void HandleSetCharacterPortraitFromPath(BridgeMessage message)
        {
            string characterId = message.Payload.GetProperty("characterId").GetString()!;
            ReplyToVue(message.MessageId, new { status = "ok", Picture = ImportPortrait(characterId, RequiredPath(message)) });
        }

        /// <summary>
        /// Copies the file into the media folder and makes it the character's portrait. The
        /// portrait it replaced, if any, is deleted with its file.
        /// </summary>
        internal static MediaItem ImportPortrait(string characterId, string filePath)
        {
            var mediaRepo = new MediaRepo();
            var picture = mediaRepo.ImportAndSaveMedia(filePath, Path.GetFileNameWithoutExtension(filePath), "");
            string? replaced = new CharacterRepo().SetPortrait(characterId, picture.Id);
            if (replaced != null) mediaRepo.DeleteIfUnused(replaced);   // another character, an item or a map may still show it
            return picture;
        }

        /// <summary>The browser half of <c>SetMapPicture</c> (BL-16), paired the same way as the portrait.</summary>
        private void HandleSetMapPictureFromPath(BridgeMessage message)
        {
            string mapId = message.Payload.GetProperty("mapId").GetString()!;
            ReplyToVue(message.MessageId, new { status = "ok", Map = ImportMapPicture(mapId, RequiredPath(message)) });
        }

        /// <summary>
        /// Copies the file into the media folder and points the map at it. The map is looked up
        /// first, so a bad id imports nothing. Returns the saved map with its drawable views built,
        /// so the canvas can just draw.
        /// </summary>
        internal static MapItem ImportMapPicture(string mapId, string filePath)
        {
            var maps = new MapRepo();
            var map = maps.GetMap(mapId, ensureViews: false)
                ?? throw new InvalidOperationException($"There is no map with id '{mapId}'.");
            map.PictureId = new MediaRepo().ImportAndSaveMedia(filePath, Path.GetFileNameWithoutExtension(filePath), "").Id;
            maps.SaveMap(map);
            return maps.GetMap(mapId)!;
        }

        private static string RequiredPath(BridgeMessage message)
        {
            var path = message.Payload.TryGetProperty("path", out var p) ? p.GetString() : null;
            if (string.IsNullOrWhiteSpace(path)) throw new ArgumentException("Missing path parameter.");
            if (!File.Exists(path)) throw new FileNotFoundException($"File not found: {path}", path);
            return path;
        }
    }
}
