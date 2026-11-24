using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // App-wide: the app config and themes, notifications, the dev tools' achievements and the update check.
    public sealed partial class DataActions
    {
        private void HandleGetAppConfig(BridgeMessage message)
        {
            var cfg = AppConfig.Instance;
            ReplyToVue(message.MessageId, new
            {
                DataRoot               = cfg.DataRoot,
                DbPath                 = cfg.GetDbPath(),
                MediaFolder            = cfg.GetMediaFolder(),
                BackupsFolder          = cfg.GetBackupsFolder(),
                chromeTheme            = cfg.ChromeTheme,
                themeInitialized       = cfg.ThemeInitialized,
                themes                 = cfg.Themes,
                activeThemeId          = cfg.ActiveThemeId,
                systemPrefersDark      = SystemPrefersDark(),
                performantPanning      = cfg.PerformantPanning,
                showAchievementPopups  = cfg.ShowAchievementPopups,
                achievementSound       = cfg.AchievementSound,
            });
        }

        private void HandleSavePerformantPanning(BridgeMessage message)
        {
            var value = message.Payload.GetProperty("value").GetBoolean();
            AppConfig.Instance.PerformantPanning = value;
            AppConfig.Instance.Save();
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleSaveNotificationSettings(BridgeMessage message)
        {
            if (message.Payload.TryGetProperty("showAchievementPopups", out var sp))
                AppConfig.Instance.ShowAchievementPopups = sp.GetBoolean();
            if (message.Payload.TryGetProperty("achievementSound", out var as_))
                AppConfig.Instance.AchievementSound = as_.GetBoolean();
            AppConfig.Instance.Save();
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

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
    }
}
