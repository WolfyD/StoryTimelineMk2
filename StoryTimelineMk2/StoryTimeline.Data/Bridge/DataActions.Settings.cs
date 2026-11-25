using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // Per-timeline filters, the filter presets, and the small key-value settings each page keeps.
    public sealed partial class DataActions
    {
        private void HandleGetFilterRules(BridgeMessage message)
        {
            int timelineId = message.Int("timelineId");
            var rules = new FilterRuleRepo().GetByTimeline(timelineId);
            ReplyToVue(message.MessageId, new { status = "ok", rules });
        }

        private void HandleSaveFilterRule(BridgeMessage message)
        {
            var rule = message.Body<FilterRuleItem>();
            new FilterRuleRepo().Save(rule);
            ReplyOk(message);
        }

        private void HandleDeleteFilterRule(BridgeMessage message)
        {
            string id = message.Str("id");
            new FilterRuleRepo().Delete(id);
            ReplyOk(message);
        }

        private void HandleGetFilterPresets(BridgeMessage message)
        {
            var presets = new FilterPresetRepo().GetAll();
            ReplyToVue(message.MessageId, new { status = "ok", presets });
        }

        private void HandleSaveFilterPreset(BridgeMessage message)
        {
            var preset = message.Body<FilterPresetItem>();
            new FilterPresetRepo().Save(preset);
            ReplyOk(message);
        }

        private void HandleDeleteFilterPreset(BridgeMessage message)
        {
            string id = message.Str("id");
            new FilterPresetRepo().Delete(id);
            ReplyOk(message);
        }

        private void HandleGetMiscSetting(BridgeMessage message)
        {
            string key = message.Str("key");
            int timelineId = message.Payload.TryGetProperty("timelineId", out var tl) ? tl.GetInt32() : 0;
            string value = new MiscSettingsRepo().Get(key, timelineId);
            ReplyToVue(message.MessageId, new { status = "ok", value });
        }

        private void HandleSetMiscSetting(BridgeMessage message)
        {
            string key = message.Str("key");
            string value = message.Str("value");
            int timelineId = message.Payload.TryGetProperty("timelineId", out var tl) ? tl.GetInt32() : 0;
            new MiscSettingsRepo().Set(key, value, timelineId);
            ReplyOk(message);
        }
    }
}
