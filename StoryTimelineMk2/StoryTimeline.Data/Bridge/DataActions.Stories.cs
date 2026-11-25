using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // Stories, books and chapters: the item editor's pickers and the Archive's Stories and Books tabs
    // (BL-88). Every write broadcasts StoriesChanged.
    public sealed partial class DataActions
    {
        private void HandleGetAllStories(BridgeMessage message)
        {
            var stories = new StoryRepo().GetAllStories();
            ReplyToVue(message.MessageId, stories);
        }

        private void HandleSearchBooks(BridgeMessage message)
        {
            string query = message.Payload.GetProperty("query").GetString() ?? "";
            var books = new BookRepo().SearchBooks(query);
            ReplyToVue(message.MessageId, books);
        }

        private void HandleGetBookChapters(BridgeMessage message)
        {
            string bookId = message.Str("bookId");
            var chapters = new BookRepo().GetChaptersForBook(bookId);
            ReplyToVue(message.MessageId, chapters);
        }

        private void HandleGetArchiveStories(BridgeMessage message)
        {
            int timelineId = message.Int("timelineId");
            ReplyToVue(message.MessageId, new StoryRepo().GetArchiveStories(timelineId));
        }

        /// <summary>
        /// The saved story goes back, because a new one's id is made in the repo. Everyone else hears
        /// StoriesChanged: the item editor's story picker, and the canvas's story titles.
        /// </summary>
        private void HandleSaveStory(BridgeMessage message)
        {
            var payload = message.Body<SaveStoryPayload>();
            var story = payload.Story ?? throw new InvalidOperationException("SaveStory received no story.");
            new StoryRepo().SaveStory(story, payload.TimelineId);
            ReplyToVue(message.MessageId, new { status = "ok", story });
            BridgeHub.Broadcast("StoriesChanged", new { });
        }

        private sealed class SaveStoryPayload
        {
            public StoryItem? Story { get; set; }
            /// <summary>Null saves only the story row, leaving its links alone.</summary>
            public int? TimelineId { get; set; }
        }

        private void HandleDeleteStory(BridgeMessage message)
        {
            string id = message.Str("id");
            new StoryRepo().DeleteStory(id);
            ReplyOk(message);
            BridgeHub.Broadcast("StoriesChanged", new { });
        }

        private void HandleGetArchiveBooks(BridgeMessage message)
        {
            int timelineId = message.Int("timelineId");
            ReplyToVue(message.MessageId, new BookRepo().GetArchiveBooks(timelineId));
        }

        private void HandleSaveBook(BridgeMessage message)
        {
            var book = message.Body<BookItem>();
            new BookRepo().SaveBook(book);
            ReplyToVue(message.MessageId, new { status = "ok", book });
            BridgeHub.Broadcast("StoriesChanged", new { });
        }

        private void HandleSaveChapter(BridgeMessage message)
        {
            var chapter = message.Body<ChapterItem>();
            new BookRepo().SaveChapter(chapter);
            ReplyToVue(message.MessageId, new { status = "ok", chapter });
            BridgeHub.Broadcast("StoriesChanged", new { });
        }

        private void HandleDeleteBook(BridgeMessage message)
        {
            string id = message.Str("id");
            new BookRepo().DeleteBook(id);
            ReplyOk(message);
            BridgeHub.Broadcast("StoriesChanged", new { });
        }

        private void HandleDeleteChapter(BridgeMessage message)
        {
            string id = message.Str("id");
            new BookRepo().DeleteChapter(id);
            ReplyOk(message);
            BridgeHub.Broadcast("StoriesChanged", new { });
        }
    }
}
