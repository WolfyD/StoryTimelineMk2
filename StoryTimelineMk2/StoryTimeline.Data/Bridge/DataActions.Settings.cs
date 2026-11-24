using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // Per-timeline filters, the filter presets, and the small key-value settings each page keeps.
    public sealed partial class DataActions
    {
        private void HandleGetFilterRules(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            var rules = new FilterRuleRepo().GetByTimeline(timelineId);
            ReplyToVue(message.MessageId, new { status = "ok", rules });
        }

        private void HandleSaveFilterRule(BridgeMessage message)
        {
            var rule = JsonSerializer.Deserialize<FilterRuleItem>(message.Payload.GetRawText(), _jsonOpts);
            new FilterRuleRepo().Save(rule!);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleDeleteFilterRule(BridgeMessage message)
        {
            string? id = message.Payload.GetProperty("id").GetString();
            new FilterRuleRepo().Delete(id!);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleGetFilterPresets(BridgeMessage message)
        {
            var presets = new FilterPresetRepo().GetAll();
            ReplyToVue(message.MessageId, new { status = "ok", presets });
        }

        private void HandleSaveFilterPreset(BridgeMessage message)
        {
            var preset = JsonSerializer.Deserialize<FilterPresetItem>(message.Payload.GetRawText(), _jsonOpts);
            new FilterPresetRepo().Save(preset!);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleDeleteFilterPreset(BridgeMessage message)
        {
            string? id = message.Payload.GetProperty("id").GetString();
            new FilterPresetRepo().Delete(id!);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleGetMiscSetting(BridgeMessage message)
        {
            string? key = message.Payload.GetProperty("key").GetString();
            int timelineId = message.Payload.TryGetProperty("timelineId", out var tl) ? tl.GetInt32() : 0;
            string value = new MiscSettingsRepo().Get(key!, timelineId);
            ReplyToVue(message.MessageId, new { status = "ok", value });
        }

        private void HandleSetMiscSetting(BridgeMessage message)
        {
            string? key = message.Payload.GetProperty("key").GetString();
            string? value = message.Payload.GetProperty("value").GetString();
            int timelineId = message.Payload.TryGetProperty("timelineId", out var tl) ? tl.GetInt32() : 0;
            new MiscSettingsRepo().Set(key!, value!, timelineId);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }
    }
}
