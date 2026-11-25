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
            int timelineId = message.Int("timelineId");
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
            int id = message.Int("id");
            string name = message.Payload.GetProperty("name").GetString() ?? "";
            string stored = new TagRepo().RenameTag(id, name);
            ReplyOk(message);
            BridgeHub.Broadcast("TagsChanged", new { Id = id, Into = new { TagId = id, TagName = stored } });
        }

        private void HandleMergeTag(BridgeMessage message)
        {
            int fromId = message.Int("fromId");
            int intoId = message.Int("intoId");
            string into = new TagRepo().MergeTag(fromId, intoId);
            ReplyOk(message);
            // Every window holding the old tag on an item swaps it for the survivor.
            BridgeHub.Broadcast("TagsChanged", new { Id = fromId, Into = new { TagId = intoId, TagName = into } });
        }

        private void HandleDeleteTag(BridgeMessage message)
        {
            int id = message.Int("id");
            int unlinked = new TagRepo().DeleteTag(id);
            ReplyToVue(message.MessageId, new { status = "ok", unlinked });
            BridgeHub.Broadcast("TagsChanged", new { Id = id, Into = (object?)null });
        }
    }
}
