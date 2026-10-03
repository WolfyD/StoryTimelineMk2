using Microsoft.Data.Sqlite;
using Dapper;
using StoryTimelineMk2.Database.Migrations;

namespace StoryTimelineMk2.Database
{
    internal class DbInitializer
    {
        public static string GetConnectionString()
        {
            string dataRoot = AppConfig.Instance.DataRoot;
            Directory.CreateDirectory(dataRoot);
            return AppConfig.Instance.GetConnectionString();
        }

        /// <summary>Brings the live timeline.sqlite up to the current schema, snapshotting it first if it is out of date.</summary>
        public static void Initialize()
        {
            Directory.CreateDirectory(AppConfig.Instance.DataRoot);
            Initialize(AppConfig.Instance.GetDbPath(), backupFirst: true);
        }

        /// <summary>
        /// Creates or migrates the database at <paramref name="dbPath"/> (see <see cref="MainDbMigrations"/>).
        /// With <paramref name="backupFirst"/>, an existing database that needs migrating is copied to the
        /// backups folder and the copy verified before any step runs. Every failure — including a file
        /// written by a newer app version — is a <see cref="MigrationException"/> describing what happened.
        /// </summary>
        public static void Initialize(string dbPath, bool backupFirst, string dbLabel = "timeline")
        {
            using var db = new SqliteConnection($"Data Source={dbPath}");
            db.Open();
            SchemaMigrator.Migrate(db, dbPath, MainDbMigrations.Steps, dbLabel, backupFirst);
        }

        /// <summary>
        /// Puts a built-in preset back to its shipped values (<see cref="BuiltinLayoutPresets"/>). An
        /// update in place, never delete-and-insert: timelines reference these ids. Any other id is ignored.
        /// </summary>
        public static void ResetBuiltinPreset(string id)
        {
            if (!BuiltinLayoutPresets.IsBuiltin(id)) return;
            new LayoutSettingsRepo().SaveLayoutSettings(BuiltinLayoutPresets.Build(id));
        }
    }
}