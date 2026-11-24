using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // Layout presets: the look of a timeline's canvas.
    public sealed partial class DataActions
    {
        private void HandleGetLayoutSettingsList(BridgeMessage message)
        {
            var presets = new LayoutSettingsRepo().GetAll()
                .Select(ls => new { ls.Id, ls.Name, IsBuiltin = BuiltinLayoutPresets.IsBuiltin(ls.Id) });
            ReplyToVue(message.MessageId, presets);
        }

        private void HandleGetLayoutSettingsById(BridgeMessage message)
        {
            try
            {
                string id = message.Payload.TryGetProperty("id", out var idEl) ? idEl.GetString() ?? "ls_default" : "ls_default";
                var ls = new LayoutSettingsRepo().GetById(id);
                ReplyToVue(message.MessageId, ls);
            }
            catch (Exception ex)
            {
                // Frontend expects LayoutSettings|null here, so keep the null reply —
                // but never swallow the error silently (project rule).
                Logger.Error("Bridge/GetLayoutSettingsById", ex);
                ReplyToVue(message.MessageId, null);
            }
        }

        /// <summary>
        /// The layout a timeline shows right now, by the same rule GetTimelineData uses: its own
        /// when locked, the app theme's otherwise. The timeline page asks after a theme change
        /// instead of reloading everything (D-47).
        /// </summary>
        private void HandleGetTimelineLayout(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            ReplyToVue(message.MessageId, new TimelineRepo().GetTimelineById(timelineId).LayoutSettings);
        }

        private void HandleCreateLayoutPreset(BridgeMessage message)
        {
            string name      = message.Payload.TryGetProperty("name",      out var np) ? np.GetString() ?? "New Preset" : "New Preset";
            string cloneFrom = message.Payload.TryGetProperty("cloneFrom", out var cp) ? cp.GetString() ?? "ls_default" : "ls_default";

            var repo   = new LayoutSettingsRepo();
            var source = repo.GetById(cloneFrom);
            source.Id   = Guid.NewGuid().ToString();
            source.Name = name;
            repo.SaveLayoutSettings(source);

            ReplyToVue(message.MessageId, new { status = "ok", preset = new { source.Id, source.Name }, layoutSettings = source });
        }

        private void HandleSaveLayoutSettings(BridgeMessage message)
        {
            var ls = JsonSerializer.Deserialize<LayoutSettingsItem>(message.Payload.GetRawText(), _jsonOpts)
                ?? throw new ArgumentException("Invalid payload");
            new LayoutSettingsRepo().SaveLayoutSettings(ls);
            ReplyToVue(message.MessageId, new { status = "ok", layoutSettings = ls });
        }

        private void HandleResetLayoutPreset(BridgeMessage message)
        {
            var id = message.Payload.GetProperty("id").GetString()!;
            DbInitializer.ResetBuiltinPreset(id);
            var fresh = new LayoutSettingsRepo().GetById(id);
            ReplyToVue(message.MessageId, new { status = "ok", layoutSettings = fresh });
        }
    }
}
