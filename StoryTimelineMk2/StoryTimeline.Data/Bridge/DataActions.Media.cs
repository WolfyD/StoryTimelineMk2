using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // Pictures: the library, an item's pictures, and the Archive's Media tab (BL-88).
    public sealed partial class DataActions
    {
        private void HandleGetArchiveMedia(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            ReplyToVue(message.MessageId, new MediaRepo().GetArchiveMedia(timelineId));
        }

        private void HandleSavePictureInfo(BridgeMessage message)
        {
            string id = message.Payload.GetProperty("id").GetString()
                ?? throw new InvalidOperationException("SavePictureInfo received no id.");
            new MediaRepo().SavePictureInfo(id,
                message.Payload.GetProperty("title").GetString(),
                message.Payload.GetProperty("description").GetString());
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        /// <summary>
        /// The picture and every use of it. The open timeline's items that showed it are pushed again
        /// so the canvas and the side panel drop it. ponytail: an open map or character window keeps
        /// showing it until reopened; add a PicturesChanged push if that ever matters.
        /// </summary>
        private void HandleDeletePicture(BridgeMessage message)
        {
            string id = message.Payload.GetProperty("id").GetString()
                ?? throw new InvalidOperationException("DeletePicture received no id.");
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            var repo = new MediaRepo();
            var shown = repo.ShownItemsUsing(id, timelineId);
            repo.DeleteMedia(id);
            ReplyToVue(message.MessageId, new { status = "ok" });
            foreach (string itemId in shown) BroadcastItemSaved(itemId);
        }

        /// <summary>BL-88: the items it changed are pushed again, so the canvas and the side panel follow.</summary>
        private void HandleBulkEditMedia(BridgeMessage message)
        {
            var edit = JsonSerializer.Deserialize<MediaRepo.BulkMediaEdit>(message.Payload.GetRawText(), _jsonOpts)
                ?? throw new InvalidOperationException("BulkEditMedia received an empty payload.");
            var touched = new MediaRepo().BulkEdit(edit);
            ReplyToVue(message.MessageId, new { status = "ok", affected = touched.Count });
            foreach (string itemId in touched) BroadcastItemSaved(itemId);
        }

        private void HandleRemoveImageFromItem(BridgeMessage message)
        {
            var pictureId = message.Payload.GetProperty("pictureId").GetString()!;
            var itemId    = message.Payload.GetProperty("itemId").GetString()!;
            new MediaRepo().UnlinkAndPruneImage(pictureId, itemId);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleGetAllPictures(BridgeMessage message)
        {
            ReplyToVue(message.MessageId, new MediaRepo().GetAllMedia().ToList());
        }

        private void HandleLinkImageToItem(BridgeMessage message)
        {
            var pictureId = message.Payload.GetProperty("pictureId").GetString()!;
            var itemId    = message.Payload.GetProperty("itemId").GetString()!;
            new MediaRepo().LinkPictureToItem(pictureId, itemId);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleAddImagesToItem(BridgeMessage message)
        {
            var itemId = message.Payload.GetProperty("itemId").GetString()!;
            var paths = message.Payload.GetProperty("paths").EnumerateArray().Select(e => e.GetString()!);
            ReplyToVue(message.MessageId, new { status = "ok", Pictures = AddImagesToItem(itemId, paths) });
        }

        /// <summary>
        /// Imports each file and attaches it to the item. The desktop's <c>AddImageToItem</c> calls
        /// this after its dialog, and the browser build after an upload.
        /// </summary>
        internal static List<MediaItem> AddImagesToItem(string itemId, IEnumerable<string> paths)
        {
            var mediaRepo = new MediaRepo();
            var pictures = new List<MediaItem>();
            foreach (var filePath in paths)
            {
                if (!File.Exists(filePath)) throw new FileNotFoundException($"File not found: {filePath}", filePath);
                var picture = mediaRepo.ImportAndSaveMedia(filePath, Path.GetFileNameWithoutExtension(filePath), "");
                mediaRepo.LinkPictureToItem(picture.Id, itemId);
                pictures.Add(picture);
            }
            return pictures;
        }
    }
}
