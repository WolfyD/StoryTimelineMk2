using StoryTimelineMk2.Database;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace StoryTimelineMk2.Bridge
{
    // Items, their notes and the hidden year ranges. Every write is pushed to the other windows once it
    // has committed (ItemSaved, ItemDeleted, NoteSaved, NoteDeleted, HiddenRangesChanged).
    public sealed partial class DataActions
    {
        private void HandleGetItemForEdit(BridgeMessage message)
        {
            string? itemId = null;
            if (message.Payload.TryGetProperty("itemId", out var idProp))
                itemId = idProp.GetString();

            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            int typeId = 1;
            if (message.Payload.TryGetProperty("typeId", out var tProp) && tProp.TryGetInt32(out int ty))
                typeId = ty;

            var itemRepo = new ItemRepo();
            var timelineRepo = new TimelineRepo();

            TimelineItem item;
            if (!string.IsNullOrEmpty(itemId))
            {
                item = itemRepo.GetItemById(itemId);
                if (item == null)
                {
                    Logger.Warn("Bridge/GetItemForEdit", $"Item not found: {itemId}");
                    ReplyToVue(message.MessageId, new { status = "error", message = $"Item {itemId} no longer exists." });
                    return;
                }
            }
            else
            {
                item = new TimelineItem
                {
                    TimelineId = timelineId,
                    TypeId = typeId,
                    Color = new SettingsRepo().GetOrCreateSettings(timelineId).DefaultItemColor,
                    // Per-timeline preference written by Timeline Settings (frontend timelinePrefs.ts); 255 = every LOD
                    LodVisibilityMask = int.TryParse(new MiscSettingsRepo().Get("default_lod_mask", timelineId), out int mask) ? mask : 255,
                };
            }

            var timeline = timelineRepo.GetTimelineById(timelineId);

            ReplyToVue(message.MessageId, new
            {
                Item = item,
                Tags = itemRepo.GetItemTags(item.Id),
                Characters = itemRepo.GetItemCharacterAppearances(item.Id),
                Dismissals = string.IsNullOrEmpty(itemId)
                    ? new List<string>()
                    : itemRepo.GetDismissedCharacters(item.Id).ToList(),
                StoryRefs = itemRepo.GetItemStoryRefs(item.Id),
                ChapterRefs = itemRepo.GetItemChapterRefs(item.Id),
                Calendar = timeline.Calendar,
                Pictures = string.IsNullOrEmpty(itemId)
                    ? new List<MediaItem>()
                    : new MediaRepo().GetItemPictures(item.Id).ToList(),
            });
        }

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

        private void HandleDeleteItem(BridgeMessage message)
        {
            string? itemId = message.Payload.GetProperty("itemId").GetString();
            new ItemRepo().DeleteItem(itemId!);
            ReplyToVue(message.MessageId, new { status = "ok" });

            // Same reason as the ItemSaved broadcast: whoever deleted it is usually not the window
            // drawing it. Without this, unticking "Show on timeline" leaves a ghost until reload.
            BridgeHub.Broadcast("ItemDeleted", new { ItemId = itemId });
        }

        private void HandleGetItemsForYear(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            int year       = message.Payload.GetProperty("year").GetInt32();

            var items = new ItemRepo().GetItemsByYear(timelineId, year);
            ReplyToVue(message.MessageId, new { status = "ok", items });
        }

        private void HandleShiftTimelineItems(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            int delta      = message.Payload.GetProperty("delta").GetInt32();
            if (delta == 0) { ReplyToVue(message.MessageId, new { status = "ok", affected = 0 }); return; }
            int affected = new ItemRepo().ShiftItems(timelineId, delta);
            ReplyToVue(message.MessageId, new { status = "ok", affected });
        }

        private void HandleSetTimelineItemsLodMask(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            int mask       = message.Payload.GetProperty("mask").GetInt32();
            int affected = new ItemRepo().SetLodMask(timelineId, mask);
            ReplyToVue(message.MessageId, new { status = "ok", affected });
        }

        /// <summary>BL-88: the Archive's bulk edit — see <see cref="ItemRepo.BulkEdit"/>. Each item is
        /// broadcast as a save once the batch has committed, so every canvas redraws it.</summary>
        private void HandleBulkEditItems(BridgeMessage message)
        {
            var edit = JsonSerializer.Deserialize<ItemRepo.BulkItemEdit>(message.Payload.GetRawText(), _jsonOpts)
                ?? throw new InvalidOperationException("BulkEditItems received an empty payload.");
            int affected = new ItemRepo().BulkEdit(edit);
            ReplyToVue(message.MessageId, new { status = "ok", affected });
            // ponytail: one ItemSaved per item, four reads each; a batch push if a thousand-item edit lags.
            foreach (string id in edit.Ids) BroadcastItemSaved(id);
        }

        private void HandleSaveNote(BridgeMessage message)
        {
            var note = JsonSerializer.Deserialize<NoteItem>(message.Payload.GetRawText(), _jsonOpts)
                ?? throw new ArgumentException("SaveNote: invalid payload");
            note.Id = new NoteRepo().SaveNote(note);
            ReplyToVue(message.MessageId, new { status = "ok", noteId = note.Id });
            // The Archive edits notes too; the timeline's Notes panel follows without a reload.
            BridgeHub.Broadcast("NoteSaved", note);
        }

        private void HandleDeleteNote(BridgeMessage message)
        {
            string noteId = message.Payload.GetProperty("noteId").GetString()!;
            new NoteRepo().DeleteNote(noteId);
            ReplyToVue(message.MessageId, new { status = "ok" });
            BridgeHub.Broadcast("NoteDeleted", new { NoteId = noteId });
        }

        private void HandleSaveHiddenRange(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            int startYear  = message.Payload.GetProperty("startYear").GetInt32();
            int endYear    = message.Payload.GetProperty("endYear").GetInt32();
            string? label  = message.Payload.TryGetProperty("label", out var lp) ? lp.GetString() : null;
            int id = 0;
            if (message.Payload.TryGetProperty("id", out var idProp) && idProp.TryGetInt32(out int existingId))
                id = existingId;

            var item = new HiddenRangeItem { Id = id, TimelineId = timelineId, StartYear = startYear, EndYear = endYear, Label = label };
            int savedId = new HiddenRangeRepo().Save(item);
            item.Id = savedId;
            ReplyToVue(message.MessageId, new { status = "ok", range = item });
            BroadcastHiddenRanges(timelineId);
        }

        private void HandleDeleteHiddenRange(BridgeMessage message)
        {
            int id = message.Payload.GetProperty("id").GetInt32();
            int? timelineId = new HiddenRangeRepo().Delete(id);
            ReplyToVue(message.MessageId, new { status = "ok" });
            if (timelineId is int tl) BroadcastHiddenRanges(tl);
        }

        /// <summary>BL-88: the Archive restores a range while the timeline's Hide years dialog may be
        /// open, so every page holding this timeline takes the new list.</summary>
        private static void BroadcastHiddenRanges(int timelineId)
            => BridgeHub.Broadcast("HiddenRangesChanged", new
            {
                TimelineId = timelineId,
                Ranges     = new HiddenRangeRepo().GetByTimeline(timelineId).ToList(),
            });
    }
}
