using StoryTimelineMk2.Database;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace StoryTimelineMk2.Bridge
{
    // Characters (BL-15): the sheet, the items Show on timeline owns for them, the portrait, and the
    // character window asking the timeline to show one of their appearances.
    public sealed partial class DataActions
    {
        private void HandleGetTimelineCharacters(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            var characters = new CharacterRepo().GetCharactersByTimeline(timelineId);
            ReplyToVue(message.MessageId, characters);
        }

        /// <summary>
        /// BL-15. The saved character goes back rather than being echoed by the page: a new one's id
        /// is made here, and `Name` is derived from the two halves on the way in.
        /// </summary>
        private void HandleSaveCharacter(BridgeMessage message)
        {
            var character = JsonSerializer.Deserialize<CharacterItem>(message.Payload.GetRawText(), _jsonOpts)
                ?? throw new InvalidOperationException("SaveCharacter received an empty payload.");
            new CharacterRepo().SaveCharacter(character);
            ReplyToVue(message.MessageId, new { status = "ok", character });
        }

        /// <summary>
        /// BL-15. The character and the items <i>Show on timeline</i> owns for them, in one call so
        /// the whole thing is one transaction — see <see cref="CharacterRepo.SaveCharacterFull"/>.
        /// </summary>
        private void HandleSaveCharacterFull(BridgeMessage message)
        {
            var payload = JsonSerializer.Deserialize<SaveCharacterFullPayload>(message.Payload.GetRawText(), _jsonOpts)
                ?? throw new InvalidOperationException("SaveCharacterFull received an empty payload.");
            var character = payload.Character
                ?? throw new InvalidOperationException("SaveCharacterFull received no character.");

            new CharacterRepo().SaveCharacterFull(character, payload.DroppedItemIds, payload.BirthItem, payload.DeathItem);
            ReplyToVue(message.MessageId, new { status = "ok", character });

            // Only once it has committed: the same two broadcasts SaveItem and DeleteItem send, so an
            // open canvas picks up a generated item — or loses one — without a reload.
            foreach (string droppedId in payload.DroppedItemIds)
                BridgeHub.Broadcast("ItemDeleted", new { ItemId = droppedId });
            foreach (string? itemId in new[] { character.BirthItemId, character.DeathItemId })
                if (!string.IsNullOrEmpty(itemId)) BroadcastItemSaved(itemId);
        }

        private sealed class SaveCharacterFullPayload
        {
            [JsonPropertyName("character")]      public CharacterItem? Character      { get; set; }
            /// <summary>Items the character owned and no longer does — unticking the box, or clearing a date.</summary>
            [JsonPropertyName("droppedItemIds")] public List<string>   DroppedItemIds { get; set; } = new();
            [JsonPropertyName("birthItem")]      public TimelineItem?  BirthItem      { get; set; }
            [JsonPropertyName("deathItem")]      public TimelineItem?  DeathItem      { get; set; }
        }

        private void HandleDeleteCharacter(BridgeMessage message)
        {
            string id = message.Payload.GetProperty("id").GetString()!;
            string[] owned = new CharacterRepo().DeleteCharacter(id);

            ReplyToVue(message.MessageId, new { status = "ok" });
            // The timeline drawing them is not the window that deleted them.
            foreach (string itemId in owned) BridgeHub.Broadcast("ItemDeleted", new { ItemId = itemId });
        }

        private void HandleDismissCharacterLink(BridgeMessage message)
        {
            new ItemRepo().DismissCharacterLink(
                message.Payload.GetProperty("itemId").GetString()!,
                message.Payload.GetProperty("characterId").GetString()!);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleGetCharacterAppearances(BridgeMessage message)
        {
            string characterId = message.Payload.GetProperty("characterId").GetString()!;
            ReplyToVue(message.MessageId, new CharacterRepo().GetAppearances(characterId));
        }

        /// <summary>
        /// BL-15. Which character a birth/death item belongs to, so the timeline can offer
        /// <i>Edit character</i> on it. Null for every ordinary item, which is how the caller
        /// decides whether to show the entry at all.
        /// </summary>
        private void HandleGetCharacterIdForItem(BridgeMessage message)
        {
            string itemId = message.Payload.GetProperty("itemId").GetString()!;
            ReplyToVue(message.MessageId, new { characterId = new CharacterRepo().GetCharacterIdByItem(itemId) });
        }

        /// <summary>
        /// BL-15. The character window asks for one of its appearances to be brought into view. The
        /// timeline is another window, so this goes out as a broadcast — whoever is drawing it jumps.
        /// </summary>
        private void HandleFocusTimelineItem(BridgeMessage message)
        {
            BridgeHub.Broadcast("FocusTimelineItem", new
            {
                ItemId = message.Payload.GetProperty("itemId").GetString(),
                AbsoluteStart = message.Payload.GetProperty("absoluteStart").GetDouble(),
            });
            ReplyToVue(message.MessageId, new { status = "ok" });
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
    }
}
