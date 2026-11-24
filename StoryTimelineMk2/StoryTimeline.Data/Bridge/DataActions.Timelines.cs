using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // A timeline as a whole: opening it, the landing page's list, create, duplicate, delete, its info,
    // and the per-timeline settings the canvas and its window use.
    public sealed partial class DataActions
    {
        private void HandleGetTimelineData(BridgeMessage message)
        {
            TimelineRepo repo = new TimelineRepo();
            ItemRepo item_repo = new ItemRepo();
            NoteRepo notes_repo = new NoteRepo();
            JsonElement ftd_pl_id = message.Payload.GetProperty("id");
            if (ftd_pl_id.TryGetInt32(out int gtd_timeline_id))
            {
                // BL-33: opening a timeline starts its session. Only the first call of the
                // process takes a baseline, so reloading the page does not reset it.
                SessionChanges.EnsureSnapshot(gtd_timeline_id);

                var timelineObject = new FullTimelineProject()
                {
                    Project = repo.GetTimelineById(gtd_timeline_id),
                    Items = item_repo.GetItemsByTimeline(gtd_timeline_id).ToArray(),
                    Notes = notes_repo.GetTimelineNotes(gtd_timeline_id).ToArray(),
                    HiddenRanges = new HiddenRangeRepo().GetByTimeline(gtd_timeline_id).ToArray(),
                    ItemTags = item_repo.GetAllItemTagsForTimeline(gtd_timeline_id).ToArray(),
                    ItemCharacters = item_repo.GetAllItemCharactersForTimeline(gtd_timeline_id).ToArray(),
                    Characters = new CharacterRepo().GetCharactersByTimeline(gtd_timeline_id).ToArray(),
                    ItemStoryRefs = item_repo.GetAllItemStoryRefsForTimeline(gtd_timeline_id).ToArray(),
                    ItemsWithPictures = item_repo.GetItemsWithPicturesForTimeline(gtd_timeline_id).ToArray(),
                };
                ReplyToVue(message.MessageId, timelineObject);
                return;
            }
            ReplyToVue(message.MessageId, null);
        }

        private void HandleCreateProject(BridgeMessage message)
        {
            TimelineRepo repo = new TimelineRepo();
            JsonElement pl = message.Payload.GetProperty("title");
            var title = pl.GetString();

            string author = "";
            if (message.Payload.TryGetProperty("author", out var authorEl) && authorEl.GetString() is string a)
                author = a;

            string? calendarId = null;
            if (message.Payload.TryGetProperty("calendarId", out var calEl) && calEl.GetString() is string cal)
                calendarId = cal;

            int ret_id = -1;
            if (!string.IsNullOrEmpty(title))
                ret_id = repo.CreateTimeline(title, author, calendarId);
            ReplyToVue(message.MessageId, ret_id);
        }

        private void HandleGetAllTimelines(BridgeMessage message)
        {
            TimelineRepo repo = new TimelineRepo();
            IEnumerable<TimelineInfo> timelines = repo.GetAll();
            ReplyToVue(message.MessageId,
                new { status = "ok", data = timelines, itemCounts = new ItemRepo().CountPerTimeline() });
        }

        private void HandleDeleteTimeline(BridgeMessage message)
        {
            int id = message.Payload.GetProperty("id").GetInt32();
            new TimelineRepo().DeleteTimeline(id);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleDuplicateTimeline(BridgeMessage message)
        {
            int id = message.Payload.GetProperty("id").GetInt32();
            string newTitle = message.Payload.GetProperty("newTitle").GetString() ?? "Duplicate";
            int newId = new TimelineRepo().DuplicateTimeline(id, newTitle);
            ReplyToVue(message.MessageId, new { status = "ok", newId });
        }

        private void HandleSaveTimelineInfo(BridgeMessage message)
        {
            int id          = message.Payload.GetProperty("id").GetInt32();
            string title    = message.Payload.GetProperty("title").GetString() ?? "";
            string author   = message.Payload.GetProperty("author").GetString() ?? "";
            string desc     = message.Payload.GetProperty("description").GetString() ?? "";
            int startYear   = message.Payload.GetProperty("startYear").GetInt32();
            string? color      = message.Payload.TryGetProperty("color", out var cp)  ? cp.GetString()  : null;
            string? calendarId = message.Payload.TryGetProperty("calendarId", out var cal) ? cal.GetString() : null;

            new TimelineRepo().UpdateTimelineInfo(id, title, author, desc, startYear, color, calendarId);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        /// <summary>
        /// The calendar a timeline runs on, LOD profile included. The character window needs it to
        /// show birth and death dates the way the item editor does, without pulling the whole project.
        /// </summary>
        private void HandleGetTimelineCalendar(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            ReplyToVue(message.MessageId, new TimelineRepo().GetTimelineById(timelineId).Calendar);
        }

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

        private void HandleSaveTimelineMinimised(BridgeMessage message)
        {
            var p = message.Payload;
            int timelineId   = p.GetProperty("timelineId").GetInt32();
            bool minimised   = p.GetProperty("minimised").GetBoolean();

            var repo     = new SettingsRepo();
            var settings = repo.GetOrCreateSettings(timelineId);
            settings.TimelineMinimised = minimised;
            repo.SaveSettings(settings);

            ReplyToVue(message.MessageId, new { status = "ok" });
        }
    }
}
