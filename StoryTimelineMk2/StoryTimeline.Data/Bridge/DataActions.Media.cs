using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // Pictures: the library, an item's pictures, and the Archive's Media tab (BL-88).
    public sealed partial class DataActions
    {
        private void HandleGetArchiveMedia(BridgeMessage message)
        {
            int timelineId = message.Int("timelineId");
            ReplyToVue(message.MessageId, new MediaRepo().GetArchiveMedia(timelineId));
        }

        private void HandleSavePictureInfo(BridgeMessage message)
        {
            string id = message.Str("id");
            new MediaRepo().SavePictureInfo(id,
                message.Payload.GetProperty("title").GetString(),
                message.Payload.GetProperty("description").GetString());
            ReplyOk(message);
        }

        /// <summary>
        /// The picture and every use of it. The open timeline's items that showed it are pushed again
        /// so the canvas and the side panel drop it. ponytail: an open map or character window keeps
        /// showing it until reopened; add a PicturesChanged push if that ever matters.
        /// </summary>
        private void HandleDeletePicture(BridgeMessage message)
        {
            string id = message.Str("id");
            int timelineId = message.Int("timelineId");
            var repo = new MediaRepo();
            var shown = repo.ShownItemsUsing(id, timelineId);
            repo.DeleteMedia(id);
            ReplyOk(message);
            foreach (string itemId in shown) BroadcastItemSaved(itemId);
        }

        /// <summary>BL-88: the items it changed are pushed again, so the canvas and the side panel follow.</summary>
        private void HandleBulkEditMedia(BridgeMessage message)
        {
            var edit = message.Body<MediaRepo.BulkMediaEdit>();
            var touched = new MediaRepo().BulkEdit(edit);
            ReplyToVue(message.MessageId, new { status = "ok", affected = touched.Count });
            foreach (string itemId in touched) BroadcastItemSaved(itemId);
        }

        private void HandleRemoveImageFromItem(BridgeMessage message)
        {
            var pictureId = message.Str("pictureId");
            var itemId    = message.Str("itemId");
            new MediaRepo().UnlinkAndPruneImage(pictureId, itemId);
            ReplyOk(message);
        }

        private void HandleGetAllPictures(BridgeMessage message)
        {
            ReplyToVue(message.MessageId, new MediaRepo().GetAllMedia().ToList());
        }

        private void HandleLinkImageToItem(BridgeMessage message)
        {
            var pictureId = message.Str("pictureId");
            var itemId    = message.Str("itemId");
            new MediaRepo().LinkPictureToItem(pictureId, itemId);
            ReplyOk(message);
        }

        private void HandleAddImagesToItem(BridgeMessage message)
        {
            var itemId = message.Str("itemId");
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
