using StoryTimelineMk2.Database;

namespace StoryTimelineMk2.Bridge
{
    // Tags. A rename, merge or delete is pushed as TagsChanged, so every window holding the tag follows.
    public sealed partial class DataActions
    {
        private void HandleSearchTags(BridgeMessage message)
        {
            string query = message.Payload.GetProperty("query").GetString() ?? "";
            var tags = new TagRepo().SearchTags(query);
            ReplyToVue(message.MessageId, tags);
        }

        private void HandleGetTopTags(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            int limit = message.Payload.TryGetProperty("limit", out var l) ? l.GetInt32() : 8;
            ReplyToVue(message.MessageId, new TagRepo().GetTopTags(timelineId, limit));
        }

        private void HandleGetTagList(BridgeMessage message)
        {
            var tags = new TagRepo().GetAllWithUsage().Select(t => new { t.Id, t.Name, t.UsageCount });
            ReplyToVue(message.MessageId, tags);
        }

        private void HandleRenameTag(BridgeMessage message)
        {
            int id = message.Payload.GetProperty("id").GetInt32();
            string name = message.Payload.GetProperty("name").GetString() ?? "";
            string stored = new TagRepo().RenameTag(id, name);
            ReplyToVue(message.MessageId, new { status = "ok" });
            BridgeHub.Broadcast("TagsChanged", new { Id = id, Into = new { TagId = id, TagName = stored } });
        }

        private void HandleMergeTag(BridgeMessage message)
        {
            int fromId = message.Payload.GetProperty("fromId").GetInt32();
            int intoId = message.Payload.GetProperty("intoId").GetInt32();
            string into = new TagRepo().MergeTag(fromId, intoId);
            ReplyToVue(message.MessageId, new { status = "ok" });
            // Every window holding the old tag on an item swaps it for the survivor.
            BridgeHub.Broadcast("TagsChanged", new { Id = fromId, Into = new { TagId = intoId, TagName = into } });
        }

        private void HandleDeleteTag(BridgeMessage message)
        {
            int id = message.Payload.GetProperty("id").GetInt32();
            int unlinked = new TagRepo().DeleteTag(id);
            ReplyToVue(message.MessageId, new { status = "ok", unlinked });
            BridgeHub.Broadcast("TagsChanged", new { Id = id, Into = (object?)null });
        }
    }
}
