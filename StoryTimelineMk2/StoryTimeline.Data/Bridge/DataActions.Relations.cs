using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // Relations between characters and the kinds they can be (BL-15 phase 4, BL-17, BL-73).
    public sealed partial class DataActions
    {
        /// <summary>
        /// Both ends of the panel in one reply: the character's relations and the kinds they can be.
        /// The kinds barely change and the list is tiny, so one round trip beats two.
        /// </summary>
        private void HandleGetCharacterRelations(BridgeMessage message)
        {
            string characterId = message.Str("characterId");
            var repo = new CharacterRepo();
            ReplyToVue(message.MessageId, new
            {
                Relations = repo.GetRelationships(characterId),
                Types = repo.GetRelationshipTypes(),
            });
        }

        /// <summary>
        /// BL-73: the whole web in one reply — everyone, every tie, every kind. The relations
        /// window draws all three together, and splitting it would only mean three waits.
        /// </summary>
        private void HandleGetTimelineRelations(BridgeMessage message)
        {
            int timelineId = message.Int("timelineId");
            var repo = new CharacterRepo();
            ReplyToVue(message.MessageId, new
            {
                Characters = repo.GetCharactersByTimeline(timelineId),
                Relations = repo.GetRelationshipsByTimeline(timelineId),
                Types = repo.GetRelationshipTypes(),
            });
        }

        private void HandleSaveCharacterRelation(BridgeMessage message)
        {
            var relation = message.Body<CharacterRepo.CharacterRelationship>();
            if (relation.Character1Id == relation.Character2Id)
                throw new InvalidOperationException("A character cannot be related to themselves.");

            relation.Id = new CharacterRepo().SaveRelationship(relation);
            ReplyToVue(message.MessageId, new { status = "ok", relation });
        }

        private void HandleDeleteCharacterRelation(BridgeMessage message)
        {
            new CharacterRepo().DeleteRelationship(message.Payload.GetProperty("id").GetInt64());
            ReplyOk(message);
        }

        /// <summary>BL-88: the Archive's batch relation — see <see cref="CharacterRepo.BulkRelate"/>.</summary>
        private void HandleBulkRelate(BridgeMessage message)
        {
            var bulk = message.Body<CharacterRepo.BulkRelation>();
            ReplyToVue(message.MessageId, new { status = "ok", affected = new CharacterRepo().BulkRelate(bulk) });
        }

        private void HandleGetRelationshipTypes(BridgeMessage message)
        {
            ReplyToVue(message.MessageId, new CharacterRepo().GetRelationshipTypes());
        }

        private void HandleSaveRelationshipType(BridgeMessage message)
        {
            var type = message.Body<CharacterRepo.RelationshipType>();
            if (string.IsNullOrWhiteSpace(type.Id) || string.IsNullOrWhiteSpace(type.Name))
                throw new InvalidOperationException("A relationship type needs an id and a name.");

            new CharacterRepo().SaveRelationshipType(type);
            ReplyToVue(message.MessageId, new { status = "ok", type });
        }

        private void HandleDeleteRelationshipType(BridgeMessage message)
        {
            new CharacterRepo().DeleteRelationshipType(message.Str("id"));
            ReplyOk(message);
        }
    }
}
