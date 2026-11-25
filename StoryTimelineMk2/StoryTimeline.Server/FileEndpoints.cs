using System.Text.Json;
using StoryTimelineMk2.Bridge;
using StoryTimelineMk2.Database;

namespace StoryTimelineMk2.Server
{
    /// <summary>
    /// The browser's stand-in for the WinForms file dialogs (BL-68 phase 3). A page cannot hand
    /// the server a path, so it uploads bytes and gets a path back; it cannot write to disk, so
    /// it downloads what the exporters produce. The bridge actions themselves stay path-based.
    /// </summary>
    internal static class FileEndpoints
    {
        /// <summary>
        /// Uploads land here and are read within seconds by the import that follows.
        /// ponytail: wiped at startup rather than tracked — nothing here survives a restart,
        /// and an abandoned upload is a stale temp file, not a leak that grows unbounded.
        /// </summary>
        internal static string UploadRoot => Path.Combine(Path.GetTempPath(), "StoryTimeline", "uploads");

        /// <summary>A full database backup is the largest thing anyone imports.</summary>
        internal const long MaxUploadBytes = 512L * 1024 * 1024;

        private static readonly JsonSerializerOptions _jsonOpts = new() { PropertyNameCaseInsensitive = true };

        internal static void ResetUploadFolder()
        {
            try
            {
                if (Directory.Exists(UploadRoot)) Directory.Delete(UploadRoot, recursive: true);
            }
            catch (Exception ex)
            {
                // Someone else's handle on a stale file is not a reason to refuse to start.
                Logger.Warn("Server/Uploads", $"Could not clear {UploadRoot}: {ex.Message}");
            }
            Directory.CreateDirectory(UploadRoot);
        }

        public static void Map(WebApplication app)
        {
            // Raw body rather than multipart: one file per request, no form limits to tune.
            app.MapPost("/upload", async (HttpContext context) =>
            {
                string name = context.Request.Query["name"].ToString();
                if (string.IsNullOrWhiteSpace(name))
                    return Results.BadRequest("Missing 'name' query parameter.");

                // The name is the user's, so only its extension is trusted enough to keep.
                string extension = Path.GetExtension(FileNames.Safe(name));
                string path = Path.Combine(UploadRoot, Guid.NewGuid().ToString("N") + extension);

                Directory.CreateDirectory(UploadRoot);
                try
                {
                    await using var file = File.Create(path);
                    await context.Request.Body.CopyToAsync(file, context.RequestAborted);
                }
                catch (Exception ex)
                {
                    Logger.Error("Server/Upload", ex);
                    TryDelete(path);
                    return Results.Problem(detail: ex.ToString(), title: $"Upload of '{name}' failed.");
                }

                return Results.Ok(new { path, name = FileNames.Safe(name) });
            });

            // Body is a bridge message ({ action, payload }) so the page sends what it would
            // have sent over the socket; only the reply is a file instead of JSON.
            app.MapPost("/export", async (HttpContext context) =>
            {
                BridgeMessage? request;
                try
                {
                    request = await JsonSerializer.DeserializeAsync<BridgeMessage>(
                        context.Request.Body, _jsonOpts, context.RequestAborted);
                }
                catch (JsonException ex)
                {
                    return Results.BadRequest($"Unreadable export request: {ex.Message}");
                }

                if (string.IsNullOrEmpty(request?.Action))
                    return Results.BadRequest("Missing 'action'.");
                string action = request.Action;

                try
                {
                    // The same exports the desktop writes behind its save dialog (R-D5); here the
                    // file goes to a temp path and back as the download.
                    if (Exports.For(request) is not Export export)
                        return Results.BadRequest($"'{action}' is not an export.");
                    string temp = NewTempFile(Path.GetExtension(export.FileName));
                    try { export.WriteTo(temp); }
                    catch { TryDelete(temp); throw; }
                    return StreamAndDelete(temp, export.ContentType, export.FileName);
                }
                catch (Exception ex)
                {
                    Logger.Error($"Server/Export/{action}", ex);
                    return Results.Problem(detail: ex.ToString(), title: $"{action} failed: {ex.Message}");
                }
            });
        }

        private static IResult StreamAndDelete(string path, string contentType, string fileName)
        {
            // DeleteOnClose: the temp file goes away when the response finishes writing it,
            // whether that is a completed download or a dropped connection.
            var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read,
                bufferSize: 64 * 1024, FileOptions.DeleteOnClose);
            return WithFileNameHeader(Results.File(stream, contentType, fileName), fileName);
        }

        /// <summary>
        /// The page reads the name from here: parsing Content-Disposition in JavaScript is
        /// more work than one header.
        /// </summary>
        private static IResult WithFileNameHeader(IResult result, string fileName)
            => new HeaderResult(result, "X-Export-Filename", Uri.EscapeDataString(fileName));

        private sealed class HeaderResult(IResult inner, string name, string value) : IResult
        {
            public Task ExecuteAsync(HttpContext httpContext)
            {
                httpContext.Response.Headers[name] = value;
                return inner.ExecuteAsync(httpContext);
            }
        }

        private static string NewTempFile(string extension)
        {
            Directory.CreateDirectory(UploadRoot);
            return Path.Combine(UploadRoot, Guid.NewGuid().ToString("N") + extension);
        }

        private static void TryDelete(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); } catch { /* a temp file, not worth a report */ }
        }
    }
}
