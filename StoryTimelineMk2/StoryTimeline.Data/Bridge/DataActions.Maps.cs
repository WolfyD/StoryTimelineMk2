using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // Maps and their places (BL-16), and the map and its cast window talking. Setting a map's image
    // reuses the picture library (GetAllPictures), so there is no upload action of its own.
    public sealed partial class DataActions
    {
        /// <summary>Every map in the timeline with its pins attached — the whole tree in one call.</summary>
        private void HandleGetMaps(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            ReplyToVue(message.MessageId, new MapRepo().GetMaps(timelineId));
        }

        /// <summary>
        /// One map, with its capped drawing copies built and waited for. GetMaps deliberately does not
        /// block on that work, so the screen asks here for the map it is about to draw.
        /// </summary>
        private void HandleEnsureMapViews(BridgeMessage message)
        {
            string mapId = message.Payload.GetProperty("mapId").GetString()!;
            var map = new MapRepo().GetMap(mapId)
                ?? throw new InvalidOperationException($"There is no map with id '{mapId}'.");
            ReplyToVue(message.MessageId, map);
        }

        /// <summary>The saved map goes back, because a new one's id is made in the repo.</summary>
        private void HandleSaveMap(BridgeMessage message)
        {
            var map = JsonSerializer.Deserialize<MapItem>(message.Payload.GetRawText(), _jsonOpts)
                ?? throw new InvalidOperationException("SaveMap received an empty payload.");
            new MapRepo().SaveMap(map);
            ReplyToVue(message.MessageId, new { status = "ok", map });
        }

        private void HandleDeleteMap(BridgeMessage message)
        {
            string mapId = message.Payload.GetProperty("mapId").GetString()
                ?? throw new InvalidOperationException("DeleteMap received no mapId.");
            new MapRepo().DeleteMap(mapId);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleSaveLocation(BridgeMessage message)
        {
            var location = JsonSerializer.Deserialize<LocationItem>(message.Payload.GetRawText(), _jsonOpts)
                ?? throw new InvalidOperationException("SaveLocation received an empty payload.");
            new MapRepo().SaveLocation(location);
            ReplyToVue(message.MessageId, new { status = "ok", location });
        }

        private void HandleDeleteLocation(BridgeMessage message)
        {
            string locationId = message.Payload.GetProperty("locationId").GetString()
                ?? throw new InvalidOperationException("DeleteLocation received no locationId.");
            new MapRepo().DeleteLocation(locationId);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        /// <summary>BL-88: see <see cref="MapRepo.BulkEdit"/>. No push: the map window listens for none, and shows it when next opened.</summary>
        private void HandleBulkEditPlaces(BridgeMessage message)
        {
            var edit = JsonSerializer.Deserialize<MapRepo.BulkPlaceEdit>(message.Payload.GetRawText(), _jsonOpts)
                ?? throw new InvalidOperationException("BulkEditPlaces received an empty payload.");
            ReplyToVue(message.MessageId, new { status = "ok", affected = new MapRepo().BulkEdit(edit) });
        }

        /// <summary>What happened at this place — the pin's detail panel.</summary>
        private void HandleGetLocationItems(BridgeMessage message)
        {
            string locationId = message.Payload.GetProperty("locationId").GetString()
                ?? throw new InvalidOperationException("GetLocationItems received no locationId.");
            ReplyToVue(message.MessageId, new MapRepo().GetLocationItems(locationId).ToList());
        }

        /// <summary>
        /// Everything that happened somewhere, with whoever was there — the year scrubber and the paths
        /// it moves people along. The whole timeline in one call: the year reads the same on every map.
        /// </summary>
        private void HandleGetMapEvents(BridgeMessage message)
        {
            int timelineId = message.Payload.GetProperty("timelineId").GetInt32();
            ReplyToVue(message.MessageId, new MapRepo().GetMapEvents(timelineId));
        }

        /// <summary>
        /// BL-16: the map and its cast window, which may be on different screens, talking. Passed on
        /// untouched — what is in it is theirs (see mapCast.ts); the host only carries it.
        /// </summary>
        private void HandleMapCast(BridgeMessage message)
        {
            BridgeHub.Broadcast("MapCast", message.Payload);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        /// <summary>The browser half of <c>SetMapPicture</c> (BL-16), paired the same way as the portrait.</summary>
        private void HandleSetMapPictureFromPath(BridgeMessage message)
        {
            string mapId = message.Payload.GetProperty("mapId").GetString()!;
            ReplyToVue(message.MessageId, new { status = "ok", Map = ImportMapPicture(mapId, RequiredPath(message)) });
        }

        /// <summary>
        /// Copies the file into the media folder and points the map at it. The map is looked up
        /// first, so a bad id imports nothing. Returns the saved map with its drawable views built,
        /// so the canvas can just draw.
        /// </summary>
        internal static MapItem ImportMapPicture(string mapId, string filePath)
        {
            var maps = new MapRepo();
            var map = maps.GetMap(mapId, ensureViews: false)
                ?? throw new InvalidOperationException($"There is no map with id '{mapId}'.");
            map.PictureId = new MediaRepo().ImportAndSaveMedia(filePath, Path.GetFileNameWithoutExtension(filePath), "").Id;
            maps.SaveMap(map);
            return maps.GetMap(mapId)!;
        }
    }
}
