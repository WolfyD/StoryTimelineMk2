using System.Text.Json;
using System.Text.Json.Serialization;

namespace StoryTimelineMk2
{
    public class ChromeTheme
    {
        // ── Title bar ────────────────────────────────────────────────────────
        [JsonPropertyName("tbBgFrom")]        public string TbBgFrom        { get; set; } = "#060c19";
        [JsonPropertyName("tbBgTo")]          public string TbBgTo          { get; set; } = "#0a1424";
        [JsonPropertyName("tbBorderColor")]   public string TbBorderColor   { get; set; } = "rgba(79, 70, 229, 0.18)";
        [JsonPropertyName("tbText")]          public string TbText          { get; set; } = "#8ea5c0";
        [JsonPropertyName("tbSub")]           public string TbSub           { get; set; } = "#71849e";
        [JsonPropertyName("tbBtnColor")]      public string TbBtnColor      { get; set; } = "#71849e";
        [JsonPropertyName("tbBtnHoverColor")] public string TbBtnHoverColor { get; set; } = "#8ca5bc";
        [JsonPropertyName("tbBtnHoverBg")]    public string TbBtnHoverBg    { get; set; } = "rgba(255, 255, 255, 0.07)";
        [JsonPropertyName("tbOrb1")]          public string TbOrb1          { get; set; } = "#4338ca";
        [JsonPropertyName("tbOrb2")]          public string TbOrb2          { get; set; } = "#818cf8";

        // ── App shell ────────────────────────────────────────────────────────
        [JsonPropertyName("appBg")]            public string AppBg            { get; set; } = "#0f172a";
        [JsonPropertyName("appSurface")]       public string AppSurface       { get; set; } = "#0c1524";
        [JsonPropertyName("appSurfaceRaised")] public string AppSurfaceRaised { get; set; } = "#141e33";
        [JsonPropertyName("appSurfaceHigh")]   public string AppSurfaceHigh   { get; set; } = "#1e2b44";
        [JsonPropertyName("appBorder")]        public string AppBorder        { get; set; } = "#2d3a56";
        [JsonPropertyName("appText")]          public string AppText          { get; set; } = "#e2e8f0";
        [JsonPropertyName("appTextMuted")]     public string AppTextMuted     { get; set; } = "#94a3b8";
        [JsonPropertyName("appTextDim")]       public string AppTextDim       { get; set; } = "#8090a8";
        [JsonPropertyName("appAccent")]          public string AppAccent          { get; set; } = "#6366f1";
        [JsonPropertyName("appAccentHover")]     public string AppAccentHover     { get; set; } = "#818cf8";
        [JsonPropertyName("appSaveAccent")]      public string AppSaveAccent      { get; set; } = "#446b40";
        [JsonPropertyName("appSaveAccentHover")] public string AppSaveAccentHover { get; set; } = "#52804c";
        [JsonPropertyName("appToolActiveColor")]  public string AppToolActiveColor  { get; set; } = "#86efac";
        [JsonPropertyName("appToolActiveBorder")] public string AppToolActiveBorder { get; set; } = "#4ade80";
        [JsonPropertyName("filterPanelBg")]     public string FilterPanelBg     { get; set; } = "#111a11";
        [JsonPropertyName("filterPanelBorder")] public string FilterPanelBorder { get; set; } = "#2a4a2a";
        [JsonPropertyName("filterChipColor")]   public string FilterChipColor   { get; set; } = "#7a9a7a";
        [JsonPropertyName("filterChipBorder")]  public string FilterChipBorder  { get; set; } = "#3a5a3a";

        // ── Sizes ────────────────────────────────────────────────────────────
        [JsonPropertyName("appRadius")]   public string AppRadius   { get; set; } = "8px";
        [JsonPropertyName("appRadiusSm")] public string AppRadiusSm { get; set; } = "4px";
        [JsonPropertyName("appRadiusLg")] public string AppRadiusLg { get; set; } = "12px";

        // ── Pairing ──────────────────────────────────────────────────────────
        /// <summary>
        /// The layout preset a timeline follows while it is not locked to one of its own (D-47).
        /// Null, or an id whose row is gone, falls back to Dark or Light by <see cref="IsDark"/>.
        /// </summary>
        [JsonPropertyName("layoutPresetId")]
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public string? LayoutPresetId { get; set; }

        // ── Fonts (D-52) ─────────────────────────────────────────────────────
        // Two CSS font stacks: the whole UI's and the title bar's. Absent means the stylesheet's own.
        [JsonPropertyName("appFont")]
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public string? AppFont { get; set; }

        [JsonPropertyName("tbFont")]
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public string? TbFont { get; set; }

        public bool IsDark()
        {
            var bg = AppBg.TrimStart('#');
            if (bg.Length >= 2 && int.TryParse(bg[..2], System.Globalization.NumberStyles.HexNumber, null, out int r))
                return r < 128;
            return true;
        }

        /// <summary>
        /// The first presets' hint text and title-bar buttons read at 2.3–2.8 : 1 against their own
        /// background, so the help the app offered was the hardest text on screen to read. A saved
        /// theme that still carries one of those exact values gets the readable one; a colour the
        /// user picked is left alone.
        /// </summary>
        public void RetireUnreadableGreys()
        {
            static string Swap(string c, string old, string now) =>
                string.Equals(c, old, StringComparison.OrdinalIgnoreCase) ? now : c;
            TbSub      = Swap(TbSub,      "#3d5166", "#71849e");
            TbBtnColor = Swap(Swap(TbBtnColor, "#3d5166", "#71849e"), "#9585c4", "#7565ad");
            AppTextDim = Swap(Swap(AppTextDim, "#4a6080", "#8090a8"), "#8b7ab8", "#6b5c9c");
        }

        public static ChromeTheme DarkDefault() => new ChromeTheme();

        public static ChromeTheme LightDefault() => new ChromeTheme
        {
            TbBgFrom        = "#f0ecfb",
            TbBgTo          = "#e8e2f5",
            TbBorderColor   = "rgba(120, 100, 190, 0.22)",
            TbText          = "#2d2060",
            TbSub           = "#7a6aac",
            TbBtnColor      = "#7565ad",
            TbBtnHoverColor = "#2d2060",
            TbBtnHoverBg    = "rgba(99, 102, 241, 0.1)",
            TbOrb1          = "#4338ca",
            TbOrb2          = "#818cf8",
            AppBg           = "#f0edf9",
            AppSurface      = "#f9f7fe",
            AppSurfaceRaised = "#f4f1fb",
            AppSurfaceHigh  = "#e8e4f5",
            AppBorder       = "#c8baec",
            AppText         = "#1e1640",
            AppTextMuted    = "#5b4d8a",
            AppTextDim      = "#6b5c9c",
            AppAccent       = "#6366f1",
            AppAccentHover  = "#4f46e5",
            AppSaveAccent      = "#3a7a36",
            AppSaveAccentHover = "#4a9445",
            AppToolActiveColor  = "#166534",
            AppToolActiveBorder = "#16a34a",
            FilterPanelBg     = "#e8f5e8",
            FilterPanelBorder = "#a8d5a8",
            FilterChipColor   = "#2d6b2d",
            FilterChipBorder  = "#7ab87a",
            AppRadius       = "8px",
            AppRadiusSm     = "4px",
            AppRadiusLg     = "12px",
        };
    }

    /// <summary>A theme the user made and named; its values are a whole <see cref="ChromeTheme"/>.</summary>
    public sealed class SavedAppTheme
    {
        [JsonPropertyName("id")]    public string Id { get; set; } = "";
        [JsonPropertyName("name")]  public string Name { get; set; } = "";
        [JsonPropertyName("theme")] public ChromeTheme Theme { get; set; } = new();
    }

    public class AppConfig
    {
        /// <summary>
        /// Set by the host at startup so a config read failure still reaches the user — this
        /// assembly has no UI of its own. Project rule: errors are logged *and* shown, never swallowed.
        /// </summary>
        public static Action<string, Exception>? OnLoadError;

        /// <summary>
        /// A data root set by environment: the E2E launcher, the video rig, a sandbox. It keeps its
        /// settings and its log with it. A config.json shared with the real app let an isolated run
        /// write its defaults over the user's settings — the update check alone saves on startup.
        /// </summary>
        public static readonly string? IsolatedRoot =
            Environment.GetEnvironmentVariable("STORYTIMELINE_DATA_ROOT") is { Length: > 0 } root ? root : null;

        private static readonly string _configDir = IsolatedRoot ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "StoryTimelineMk2");

        private static string _configPath = Path.Combine(_configDir, "config.json");

        /// <summary>Settable only so tests can keep away from the user's real config.json.</summary>
        internal static string ConfigPath { get => _configPath; set => _configPath = value; }

        private static AppConfig? _instance;
        private static readonly object _lock = new();

        [JsonPropertyName("dataRoot")]
        public string DataRoot { get; set; } = DefaultDataRoot;

        [JsonPropertyName("chromeTheme")]
        public ChromeTheme ChromeTheme { get; set; } = new ChromeTheme();

        [JsonPropertyName("themeInitialized")]
        public bool ThemeInitialized { get; set; } = false;

        [JsonPropertyName("performantPanning")]
        public bool PerformantPanning { get; set; } = true;

        [JsonPropertyName("backupInterval")]
        public string BackupInterval { get; set; } = "never"; // "never" | "daily" | "weekly"

        [JsonPropertyName("lastAutoBackupAt")]
        public DateTime? LastAutoBackupAt { get; set; } = null;

        [JsonPropertyName("showAchievementPopups")]
        public bool ShowAchievementPopups { get; set; } = true;

        [JsonPropertyName("achievementSound")]
        public bool AchievementSound { get; set; } = true;

        [JsonPropertyName("autoCheckUpdates")]
        public bool AutoCheckUpdates { get; set; } = true;

        [JsonPropertyName("lastUpdateCheck")]
        public DateTime? LastUpdateCheck { get; set; } = null;

        [JsonPropertyName("skippedVersion")]
        public string? SkippedVersion { get; set; } = null;

        /// <summary>
        /// BL-16: where the map's cast window was last left, as x, y, width, height. Per machine
        /// rather than per timeline: it is about which screen is where, not about the story.
        /// </summary>
        [JsonPropertyName("mapCastBounds")]
        public int[]? MapCastBounds { get; set; } = null;

        /// <summary>The themes the user made and named (D-49). The built-ins live in the frontend.</summary>
        [JsonPropertyName("themes")]
        public List<SavedAppTheme> Themes { get; set; } = new();

        /// <summary>
        /// Which theme <see cref="ChromeTheme"/> was saved from: a built-in's id or one of
        /// <see cref="Themes"/>. Null when nothing is known, as in a config from before D-49.
        /// </summary>
        [JsonPropertyName("activeThemeId")]
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
        public string? ActiveThemeId { get; set; }

        public static string DefaultDataRoot => Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "StoryTimelineMk2_Data");

        public static AppConfig Instance
        {
            get
            {
                if (_instance == null)
                    lock (_lock)
                        _instance ??= Load();
                return _instance;
            }
        }

        private static AppConfig Load()
        {
            var cfg = new AppConfig();
            try
            {
                if (File.Exists(_configPath))
                {
                    var read = JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(_configPath));
                    if (read != null && !string.IsNullOrWhiteSpace(read.DataRoot))
                        cfg = read;
                }
            }
            catch (Exception ex)
            {
                // A corrupt config.json silently falling back to the default data root
                // makes the user's timelines "disappear" (the app opens a different,
                // empty database). Surface it loudly instead.
                Logger.Error("AppConfig.Load", ex);
                OnLoadError?.Invoke(
                    $"The settings file could not be read — falling back to the default data folder.\n\n" +
                    $"If your timelines appear to be missing, your data is still at its previous " +
                    $"location; fix or delete this file and restart:\n{_configPath}\n\nError: {ex.Message}", ex);
            }
            // An isolated root wins over whatever its own config.json says.
            if (IsolatedRoot != null) cfg.DataRoot = IsolatedRoot;
            cfg.ChromeTheme.RetireUnreadableGreys();
            return cfg;
        }

        /// <summary>
        /// Written beside the file and moved over it, so a crash mid-write leaves the old config whole
        /// rather than a torn one that sends the app to the default data folder. Locked because the
        /// update checker saves from its own thread.
        /// </summary>
        public void Save()
        {
            lock (_lock)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(_configPath)!);
                string temp = _configPath + ".tmp";
                File.WriteAllText(temp, JsonSerializer.Serialize(this,
                    new JsonSerializerOptions { WriteIndented = true }));
                File.Move(temp, _configPath, overwrite: true);
            }
        }

        public string GetDbPath() => Path.Combine(DataRoot, "timeline.sqlite");
        public string GetMediaFolder() => Path.Combine(DataRoot, "Media");
        public string GetBackupsFolder() => Path.Combine(DataRoot, "backups");
        public string GetConnectionString() => $"Data Source={GetDbPath()}";
    }
}
