using StoryTimelineMk2.Database;
using StoryTimelineMk2.Database.Migrations;
using System.Text.Json;

namespace StoryTimelineMk2.Bridge
{
    // The data folder, backups and imports. The file actions here are the dialog-free halves: the
    // host picks the file, this reads it.
    public sealed partial class DataActions
    {
        private void HandleSetDataRoot(BridgeMessage message)
        {
            string newPath = RequestedDataRoot(message);
            Directory.CreateDirectory(newPath);
            string dbPath = Path.Combine(newPath, "timeline.sqlite");
            bool isNewDb = !File.Exists(dbPath);
            AppConfig.Instance.DataRoot = newPath;
            AppConfig.Instance.Save();
            DbInitializer.Initialize();
            ReplyToVue(message.MessageId, new { status = "ok", path = newPath, isNewDb });
        }

        private void HandleMoveDataFolder(BridgeMessage message)
        {
            string newPath = RequestedDataRoot(message);
            bool overwrite = message.Payload.TryGetProperty("overwrite", out var ow) && ow.ValueKind == JsonValueKind.True;

            // Neither answer is an error to log. A folder under the current one would copy Media
            // into itself until the path ran out of room, so that is refused. A folder that already
            // holds a database is the writer's call, not ours: "exists" makes the settings window
            // ask, and it sends the request again with overwrite once they have said yes.
            if (IsSameOrInside(newPath, AppConfig.Instance.DataRoot))
            {
                ReplyToVue(message.MessageId, new { status = "error",
                    message = "That folder is the current data folder or lies inside it. Choose one outside it." });
                return;
            }
            if (!overwrite && File.Exists(Path.Combine(newPath, "timeline.sqlite")))
            {
                ReplyToVue(message.MessageId, new { status = "exists" });
                return;
            }

            Directory.CreateDirectory(newPath);

            string oldDb    = AppConfig.Instance.GetDbPath();
            string oldMedia = AppConfig.Instance.GetMediaFolder();

            if (File.Exists(oldDb))
                new ItemRepo().VacuumInto(Path.Combine(newPath, "timeline.sqlite"));

            if (Directory.Exists(oldMedia))
                CopyDirectory(oldMedia, Path.Combine(newPath, "Media"));

            AppConfig.Instance.DataRoot = newPath;
            AppConfig.Instance.Save();
            DbInitializer.Initialize();
            ReplyToVue(message.MessageId, new { status = "ok", path = newPath });
        }

        private static string RequestedDataRoot(BridgeMessage message)
        {
            string? path = message.Payload.GetProperty("path").GetString()?.Trim();
            if (string.IsNullOrEmpty(path)) throw new ArgumentException("Invalid path.");
            return path;
        }

        /// <summary>Whether <paramref name="path"/> is <paramref name="root"/> or lies under it, however either is spelled.</summary>
        private static bool IsSameOrInside(string path, string root)
        {
            string a = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
            string b = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root));
            // Case-insensitive on every platform: right for Windows and macOS, and on Linux the
            // only cost is refusing a folder that differs from the data folder by case alone.
            return a.Equals(b, StringComparison.OrdinalIgnoreCase)
                || a.StartsWith(b + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
        }

        private static void CopyDirectory(string src, string dst)
        {
            Directory.CreateDirectory(dst);
            foreach (var file in Directory.GetFiles(src))
                File.Copy(file, Path.Combine(dst, Path.GetFileName(file)), overwrite: true);
            foreach (var dir in Directory.GetDirectories(src))
                CopyDirectory(dir, Path.Combine(dst, Path.GetFileName(dir)));
        }

        private void HandleCreateBackup(BridgeMessage message)
        {
            bool includeMedia = message.Payload.TryGetProperty("includeMedia", out var im) && im.GetBoolean();
            string path = BackupService.CreateBackup(includeMedia);
            BackupService.PruneOldBackups();
            ReplyToVue(message.MessageId, new { status = "ok", path });
        }

        private void HandleGetBackupSettings(BridgeMessage message)
        {
            var cfg    = AppConfig.Instance;
            var recent = BackupService.GetRecentBackups();
            ReplyToVue(message.MessageId, new
            {
                interval         = cfg.BackupInterval,
                lastAutoBackupAt = cfg.LastAutoBackupAt?.ToString("O"),
                backupsFolder    = cfg.GetBackupsFolder(),
                recentBackups    = recent,
            });
        }

        private void HandleSaveBackupSettings(BridgeMessage message)
        {
            string interval = message.Payload.GetProperty("interval").GetString() ?? "never";
            AppConfig.Instance.BackupInterval = interval;
            AppConfig.Instance.Save();
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleImportTimeline(BridgeMessage message)
        {
            string path = message.Payload.GetProperty("path").GetString()
                ?? throw new Exception("Missing path parameter.");
            TimelineExporter.ImportFromZip(path);
            ReplyToVue(message.MessageId, new { status = "ok" });
        }

        private void HandleExecuteImportDB(BridgeMessage message)
        {
            try
            {
                // A legacy backup can lose rows the current schema will not accept. The import
                // still succeeded, so this is not an error — but the user has to be told, or the
                // missing items look like a bug in the app rather than the age of the file.
                int skipped = DatabaseImporter.Import(RequiredPath(message));
                ReplyToVue(message.MessageId, new { status = "ok", skipped, logPath = Logger.LogPath });
            }
            catch (MigrationException ex)
            {
                // The backup could not be brought to the current schema; nothing was merged.
                Logger.Error("ExecuteImportDB", ex);
                OnImportMigrationFailed?.Invoke(ex);
                ReplyToVue(message.MessageId, new
                {
                    status = "error",
                    message = ex.Message,
                    detail = ex.ToString(),
                    reported = OnImportMigrationFailed != null,
                });
            }
        }

        private void HandlePreviewImportDb(BridgeMessage message)
        {
            var preview = DatabaseImporter.GetImportPreview(RequiredPath(message));
            ReplyToVue(message.MessageId, new { status = "ok", preview });
        }

        private void HandlePreviewTimelineImport(BridgeMessage message)
        {
            var preview = TimelineExporter.GetZipPreview(RequiredPath(message));
            ReplyToVue(message.MessageId, new { status = "ok", preview });
        }
    }
}
