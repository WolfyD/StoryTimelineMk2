using StoryTimelineMk2.Database;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // Calendars, with their LOD profiles.
    public sealed partial class DataActions
    {
        private void HandleGetCalendarList(BridgeMessage message)
        {
            var repo = new CalendarRepo();
            var usage = repo.GetUsageCounts();
            var calendars = repo.GetAll()
                .Select(c => new { c.Id, c.Name, UsageCount = usage.GetValueOrDefault(c.Id) });
            ReplyToVue(message.MessageId, calendars);
        }

        private void HandleGetCalendarById(BridgeMessage message)
        {
            string? id = message.Payload.GetProperty("id").GetString();
            var cal = new CalendarRepo().GetCalendarById(id!);
            ReplyToVue(message.MessageId, cal);
        }

        private void HandleSaveCalendar(BridgeMessage message)
        {
            var cal = JsonSerializer.Deserialize<CalendarItem>(message.Payload.GetRawText(), _jsonOpts)
                ?? throw new ArgumentException("Invalid payload");
            new CalendarRepo().SaveCalendarWithLod(cal);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleDeleteCalendar(BridgeMessage message)
        {
            string? id = message.Payload.GetProperty("id").GetString();
            int reassigned = new CalendarRepo().DeleteCalendar(id!);
            ReplyToVue(message.MessageId, new { status = "ok", reassigned });
        }

        private void HandleImportCalendarFile(BridgeMessage message)
        {
            var (cal, nameCollision) = CalendarExporter.Import(RequiredPath(message));
            ReplyToVue(message.MessageId, new { status = "ok", calendarId = cal.Id, name = cal.Name, nameCollision });
        }
    }
}
