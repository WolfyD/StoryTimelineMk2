using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // BL-33, the session changes, and the Archive's Sessions list (BL-88). The baseline these diff
    // against is taken when a timeline opens, in HandleGetTimelineData.
    public sealed partial class DataActions
    {
        /// <summary>Optional <c>days</c>: the <c>yyyy-MM-dd</c> days to total up. Without it,
        /// today alone.</summary>
        private void HandleGetSessionChanges(BridgeMessage message)
        {
            int id = message.Payload.GetProperty("timelineId").GetInt32();
            ReplyToVue(message.MessageId, new
            {
                status  = "ok",
                summary = SessionChanges.Summarise(id, SessionChanges.DaysFrom(message.Payload)),
            });
        }

        /// <summary>Every day this timeline was worked on, plus where the last export stopped —
        /// what the export screen offers as a range.</summary>
        private void HandleGetSessionHistory(BridgeMessage message)
        {
            int id = message.Payload.GetProperty("timelineId").GetInt32();
            ReplyToVue(message.MessageId, new { status = "ok", history = SessionChanges.History(id) });
        }

        private void HandlePruneSessionDays(BridgeMessage message)
        {
            int id = message.Payload.GetProperty("timelineId").GetInt32();
            ReplyToVue(message.MessageId, new { status = "ok", pruned = SessionChanges.PruneEmptyDays(id) });
        }

        /// <summary><c>days</c>: the neighbouring sealed days to fold into one.</summary>
        private void HandleMergeSessionDays(BridgeMessage message)
        {
            int id = message.Payload.GetProperty("timelineId").GetInt32();
            SessionChanges.MergeDays(id, SessionChanges.DaysFrom(message.Payload) ?? new List<string>());
            ReplyToVue(message.MessageId, new { status = "ok", history = SessionChanges.History(id) });
        }

        private void HandlePreviewSessionChanges(BridgeMessage message)
            => ReplyToVue(message.MessageId,
                new { status = "ok", preview = SessionChanges.Preview(RequiredPath(message)) });

        /// <summary>
        /// <c>decisions</c> is <c>{ itemId: "local" }</c> for the rows the user chose to keep as
        /// they are. Everything unnamed takes the incoming version — BL-33's last-write-wins default.
        /// </summary>
        private void HandleApplySessionChanges(BridgeMessage message)
        {
            var decisions = new Dictionary<string, string>();
            if (message.Payload.TryGetProperty("decisions", out var el) && el.ValueKind == JsonValueKind.Object)
                foreach (var pick in el.EnumerateObject())
                    decisions[pick.Name] = pick.Value.GetString() ?? "incoming";

            ReplyToVue(message.MessageId,
                new { status = "ok", result = SessionChanges.Apply(RequiredPath(message), decisions) });
        }
    }
}
