using System.Diagnostics;
using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Net.Http.Json;
using System.Text.Json;
using Dapper;
using Microsoft.AspNetCore.Builder;
using Microsoft.Data.Sqlite;
using StoryTimelineMk2.Bridge;
using StoryTimelineMk2.Server;
using StoryTimelineMk2.Tests.Database;

namespace StoryTimelineMk2.Tests.Web;

/// <summary>
/// The browser build end to end: a real Kestrel on a real socket, a real WebSocket client, and
/// the same DataActions the WinForms host uses. If this passes, a page can talk to the server.
/// </summary>
[Collection("Database")]
public class BridgeServerTests
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(10);

    [Fact]
    public async Task DataActionsAnswerOverTheSocket()
    {
        await using var server = await TestServer.StartAsync();
        using var page = await server.ConnectAsync();

        await page.SendAsync("CreateProject", new { title = "Browser build", author = "Tester" }, 1);
        JsonElement created = await page.ReceiveAsync();
        Assert.Equal(1, created.GetProperty("messageId").GetInt32());
        Assert.True(created.GetProperty("payload").GetInt32() > 0);

        await page.SendAsync("GetAllTimelines", new { args = Array.Empty<string>() }, 2);
        JsonElement all = await page.ReceiveAsync();
        Assert.Equal(2, all.GetProperty("messageId").GetInt32());
        Assert.Contains("Browser build", all.GetRawText());
    }

    [Fact]
    public async Task HostActionsComeBackAsAnErrorRatherThanSilence()
    {
        await using var server = await TestServer.StartAsync();
        using var page = await server.ConnectAsync();

        // Windows and dialogs are still WinForms-only (BL-68 phase 3). The page's promise must
        // be rejected, not left to time out after 30s.
        await page.SendAsync("OpenAddEditItemWindow", new { timelineId = 1 }, 9);

        JsonElement reply = await page.ReceiveAsync();
        Assert.Equal(9, reply.GetProperty("messageId").GetInt32());
        Assert.Equal("error", reply.GetProperty("payload").GetProperty("status").GetString());
        Assert.Contains("OpenAddEditItemWindow", reply.GetProperty("payload").GetProperty("message").GetString());
    }

    [Fact]
    public async Task AFailedActionReportsTheFailureWithItsStackTrace()
    {
        await using var server = await TestServer.StartAsync();
        using var page = await server.ConnectAsync();

        // No 'key' property: the handler throws, and the page still has to hear about it.
        await page.SendAsync("GetMiscSetting", new { }, 4);

        JsonElement reply = await page.ReceiveAsync();
        Assert.Equal("error", reply.GetProperty("payload").GetProperty("status").GetString());
        // Both halves: the message is what the page shows, the detail is what the log gets. This
        // handler used to catch for itself and send the detail alone, and the page said
        // "'undefined' failed".
        Assert.NotEmpty(reply.GetProperty("payload").GetProperty("message").GetString()!);
        Assert.NotEmpty(reply.GetProperty("payload").GetProperty("detail").GetString()!);
    }

    [Fact]
    public async Task AMessageTheServerCannotReadIsAnsweredWhenItsIdIsLegible()
    {
        await using var server = await TestServer.StartAsync();
        using var page = await server.ConnectAsync();

        // A number where the action name belongs. The page used to wait out its 30s timeout.
        await page.SendRawAsync("""{"action":5,"payload":{},"messageId":11}""");

        JsonElement reply = await page.ReceiveAsync();
        Assert.Equal(11, reply.GetProperty("messageId").GetInt32());
        Assert.Equal("error", reply.GetProperty("payload").GetProperty("status").GetString());
    }

    [Fact]
    public async Task AnOversizeMessageClosesTheSocketAndIsLogged()
    {
        await using var server = await TestServer.StartAsync();
        using var page = await server.ConnectAsync();
        long before = File.Exists(Logger.LogPath) ? new FileInfo(Logger.LogPath).Length : 0;

        await page.SendRawAsync(new string('x', BridgeSession.MaxMessageBytes + 1));

        // It used to escape RunAsync: Kestrel aborted the socket and our log never heard of it.
        Assert.Equal(WebSocketCloseStatus.MessageTooBig, await page.ReceiveCloseAsync());
        using var fs = new FileStream(Logger.LogPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        fs.Seek(before, SeekOrigin.Begin);
        Assert.Contains("ERROR [Bridge/Receive]", new StreamReader(fs).ReadToEnd());
    }

    [Fact]
    public async Task AnOpenPageReceivesBroadcasts()
    {
        await using var server = await TestServer.StartAsync();
        using var page = await server.ConnectAsync();

        // Round-trip one request first: that proves the session (and its channel) is registered.
        await page.SendAsync("GetAllTimelines", new { args = Array.Empty<string>() }, 1);
        await page.ReceiveAsync();

        Assert.Equal(1, BridgeHub.Broadcast("AchievementUnlocked", new { key = "first_timeline" }));

        JsonElement push = await page.ReceiveAsync();
        Assert.Equal("AchievementUnlocked", push.GetProperty("action").GetString());
        Assert.Equal("first_timeline", push.GetProperty("payload").GetProperty("key").GetString());
    }

    [Fact]
    public async Task AnOpenPageDoesNotHoldUpShutdown()
    {
        var server = await TestServer.StartAsync();
        // Deliberately left open: this is a user who hits Ctrl+C with a tab still on screen.
        using var page = await server.ConnectAsync();
        await page.SendAsync("GetAllTimelines", new { args = Array.Empty<string>() }, 1);
        await page.ReceiveAsync();

        var elapsed = Stopwatch.StartNew();
        await server.DisposeAsync();
        elapsed.Stop();

        // Before the linked ApplicationStopping token, the socket kept the request in flight and
        // this took the host's full 30s shutdown timeout — Ctrl+C looked dead.
        Assert.True(elapsed.Elapsed < TimeSpan.FromSeconds(5),
            $"shutdown with an open page took {elapsed.ElapsedMilliseconds} ms");
    }

    [Fact]
    public async Task TheSpaAndTheMediaFolderAreServed()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        Assert.Contains("story timeline test spa", await http.GetStringAsync("/"));
        Assert.Contains("story timeline test spa", await http.GetStringAsync("/index.html"));
        // https://media.app/<path> in WebView2; /media/<path> here. See utils/mediaUrl.ts.
        Assert.Equal("pixels", await http.GetStringAsync("/media/pic.bin"));
    }

    [Fact]
    public async Task TheBridgeEndpointRefusesPlainHttp()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        HttpResponseMessage response = await http.GetAsync("/bridge");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    // ── Other websites stay out ─────────────────────────────────────────────────

    [Fact]
    public async Task ASocketOpenedByAnotherWebsiteIsRefused()
    {
        await using var server = await TestServer.StartAsync();

        // Browsers let any page open a socket to 127.0.0.1; only the Origin header gives it away.
        await Assert.ThrowsAsync<WebSocketException>(() => server.ConnectAsync("https://evil.example"));
    }

    [Fact]
    public async Task APageServedFromThisMachineConnectsFromAnyPort()
    {
        await using var server = await TestServer.StartAsync();

        // The Vite dev server proxies the bridge, so the page's origin is its port, not ours.
        using var page = await server.ConnectAsync("http://localhost:5180");
        await page.SendAsync("GetAllTimelines", new { args = Array.Empty<string>() }, 1);
        Assert.Equal(1, (await page.ReceiveAsync()).GetProperty("messageId").GetInt32());
    }

    [Fact]
    public async Task AnUploadPostedByAnotherWebsiteIsRefused()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        // A plain POST needs no CORS preflight, so the browser would have sent it as it is.
        var request = new HttpRequestMessage(HttpMethod.Post, "/upload?name=x.sqlite")
        {
            Content = new ByteArrayContent("bytes"u8.ToArray()),
        };
        request.Headers.Add("Origin", "https://evil.example");

        Assert.Equal(HttpStatusCode.Forbidden, (await http.SendAsync(request)).StatusCode);
    }

    [Fact]
    public async Task ARequestForAnotherHostNameIsRefused()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        // DNS rebinding: evil.example now resolves to 127.0.0.1, and its page is same-origin
        // with itself, so it sends no Origin. Only the Host header names the site.
        var request = new HttpRequestMessage(HttpMethod.Get, "/media/pic.bin");
        request.Headers.Host = "evil.example";

        Assert.Equal(HttpStatusCode.Forbidden, (await http.SendAsync(request)).StatusCode);
    }

    // ── The browser's file dialogs (BL-68 phase 3) ─────────────────────────────

    [Fact]
    public async Task AnUploadComesBackAsAPathTheImportActionsCanRead()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        var response = await http.PostAsync("/upload?name=my%20backup.sqlite",
            new ByteArrayContent("a database"u8.ToArray()));
        response.EnsureSuccessStatusCode();

        JsonElement body = JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement;
        string path = body.GetProperty("path").GetString()!;

        // The page never sees a real path, so this one has to be readable by the import action.
        Assert.Equal("a database", File.ReadAllText(path));
        Assert.Equal(".sqlite", Path.GetExtension(path));
        // The user's name is kept only for display; the file on disk gets a fresh one.
        Assert.Equal("my backup.sqlite", body.GetProperty("name").GetString());
        Assert.NotEqual("my backup.sqlite", Path.GetFileName(path));
    }

    [Fact]
    public async Task AnUploadWithoutANameIsRefused()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        var response = await http.PostAsync("/upload", new ByteArrayContent("bytes"u8.ToArray()));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task AnExportComesBackAsAFileTheBrowserCanSave()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        var response = await http.PostAsJsonAsync("/export", new { action = "ExportFullDB", payload = new { } });
        response.EnsureSuccessStatusCode();

        // The page reads the file name from this header rather than parsing Content-Disposition.
        string name = Uri.UnescapeDataString(response.Headers.GetValues("X-Export-Filename").Single());
        Assert.EndsWith(".sqlite", name);
        Assert.StartsWith("SQLite format 3", Encoding.UTF8.GetString(await response.Content.ReadAsByteArrayAsync())[..15]);
    }

    [Fact]
    public async Task AnExportHoldsRowsStillInTheWriteAheadLog()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        // A write the main file does not have yet: WAL on, no checkpoint, the connection held open.
        // A plain copy of the file exports the database without it.
        using var writer = new SqliteConnection($"Data Source={AppConfig.Instance.GetDbPath()};Pooling=False");
        writer.Open();
        writer.Execute("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;");
        writer.Execute("CREATE TABLE wal_probe (x INTEGER); INSERT INTO wal_probe VALUES (42);");

        var response = await http.PostAsJsonAsync("/export", new { action = "ExportFullDB", payload = new { } });
        response.EnsureSuccessStatusCode();

        string copy = Path.Combine(Path.GetTempPath(), $"stl_export_{Guid.NewGuid():N}.sqlite");
        await File.WriteAllBytesAsync(copy, await response.Content.ReadAsByteArrayAsync());
        try
        {
            using var read = new SqliteConnection($"Data Source={copy};Mode=ReadOnly;Pooling=False");
            read.Open();
            Assert.Equal(1, read.ExecuteScalar<int>("SELECT COUNT(*) FROM sqlite_master WHERE name = 'wal_probe'"));
            Assert.Equal(42, read.ExecuteScalar<int>("SELECT x FROM wal_probe"));
        }
        finally { File.Delete(copy); }
    }

    [Fact]
    public async Task OnlyTheExportActionsAreAcceptedAtTheExportEndpoint()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        // A data action would leak whatever it returns as a download; the endpoint is not a bridge.
        var response = await http.PostAsJsonAsync("/export", new { action = "GetAllTimelines", payload = new { } });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("GetAllTimelines", await response.Content.ReadAsStringAsync());
    }

    /// <summary>Posts what browserHost's download() posts; returns the name the page saves under and the bytes.</summary>
    private static async Task<(string Name, byte[] Body)> ExportAsync(HttpClient http, string action, object payload)
    {
        var response = await http.PostAsJsonAsync("/export", new { action, payload });
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
        return (Uri.UnescapeDataString(response.Headers.GetValues("X-Export-Filename").Single()),
                await response.Content.ReadAsByteArrayAsync());
    }

    private static List<string> ZipEntries(byte[] zip)
    {
        using var archive = new System.IO.Compression.ZipArchive(new MemoryStream(zip));
        return archive.Entries.Select(e => e.FullName).ToList();
    }

    /// <summary>The exports' temp files go when the response is written, not at the next restart.</summary>
    private static void AssertNoTempLeft(string extension) => Assert.True(
        SpinWait.SpinUntil(() => Directory.GetFiles(FileEndpoints.UploadRoot, "*" + extension).Length == 0, Timeout),
        $"a {extension} export was left in {FileEndpoints.UploadRoot}");

    [Fact]
    public async Task ATimelineExportIsAnArchiveNamedAfterTheWholeTitle()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };
        // A title is not a path: everything before a ':' or a '/' used to be dropped from the name.
        int id = new StoryTimelineMk2.Database.TimelineRepo().CreateTimeline("Book 1: Origins/Part 2");
        using (var db = new SqliteConnection(AppConfig.Instance.GetConnectionString()))
            db.Execute("INSERT INTO characters (id, name, timeline_id) VALUES ('ch-ada', 'Ada', @id)", new { id });

        var (name, body) = await ExportAsync(http, "ExportTimeline", new { id, includeIds = true, includeMedia = false });

        Assert.StartsWith("Book 1", name);
        Assert.EndsWith("Part 2.stlm", name);
        Assert.Contains("timeline.json", ZipEntries(body));
        AssertNoTempLeft(".stlm");

        // From an appearances window: one character's timeline, named for both.
        (name, body) = await ExportAsync(http, "ExportTimeline", new { id, characterId = "ch-ada" });
        Assert.EndsWith("Part 2 - Ada.stlm", name);
        Assert.Contains("timeline.json", ZipEntries(body));
    }

    [Fact]
    public async Task ASessionChangesExportIsTheDaysChangesNamedForTheTimelineAndDate()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };
        int id = new StoryTimelineMk2.Database.TimelineRepo().CreateTimeline("Saga");

        var (name, body) = await ExportAsync(http, "ExportSessionChanges", new { timelineId = id, days = Array.Empty<string>() });

        Assert.Equal($"Saga - {DateTime.Now:yyyy-MM-dd}.stlc", name);
        Assert.Equal(JsonValueKind.Object, JsonDocument.Parse(body).RootElement.ValueKind);
        AssertNoTempLeft(".stlc");
    }

    [Fact]
    public async Task AFullExportWithMediaIsAnArchiveOfTheDatabaseAndTheMediaFolder()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        var (name, body) = await ExportAsync(http, "ExportFullDB", new { includeMedia = true });

        Assert.EndsWith(".stlm", name);
        var entries = ZipEntries(body);
        Assert.Contains(StoryTimelineMk2.Database.BackupService.ArchiveDbEntry, entries);
        Assert.Contains(StoryTimelineMk2.Database.BackupService.MediaEntryPrefix + "pic.bin", entries);
        AssertNoTempLeft(".stlm");
    }

    [Fact]
    public async Task ACalendarExportsFromTheStoreOrFromTheEditorsUnsavedState()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        // The manager: { id }.
        var (name, body) = await ExportAsync(http, "ExportCalendar", new { id = "cal_default_gregorian" });
        Assert.EndsWith(".json", name);
        Assert.Equal(StoryTimelineMk2.Database.CalendarExporter.Format, JsonDocument.Parse(body).RootElement.GetProperty("format").GetString());

        // The editor: { calendar }, in CalendarApp's buildPayload() shape, saved or not.
        var calendar = new
        {
            Id = "unsaved", Name = "Moon/Sun",
            YearDefinition = """{"months":[{"name":"Frost","days":30}]}""",
            LodProfile = new { Name = "Moon LOD", Profile = """[{"formatKey":"YEARS"}]""" },
        };
        (name, body) = await ExportAsync(http, "ExportCalendar", new { calendar });
        var doc = JsonDocument.Parse(body).RootElement;
        Assert.StartsWith("Moon", name);
        Assert.EndsWith("Sun.json", name);
        Assert.Equal("Moon/Sun", doc.GetProperty("name").GetString());
        Assert.Equal("Frost", doc.GetProperty("yearDefinition").GetProperty("months")[0].GetProperty("name").GetString());
        Assert.Equal("YEARS", doc.GetProperty("lodProfile").GetProperty("profile")[0].GetProperty("formatKey").GetString());
    }

    [Theory]
    [InlineData("{ not json", "Unreadable export request")]
    [InlineData("""{ "payload": {} }""", "Missing 'action'")]
    public async Task AnExportRequestThePageCouldNotHaveSentIsRefused(string body, string expected)
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };

        var response = await http.PostAsync("/export", new StringContent(body, Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains(expected, await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task AnExportThatFailsSaysWhatFailed_AndLogsIt()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };
        string logBefore = File.Exists(Logger.LogPath) ? File.ReadAllText(Logger.LogPath) : "";

        // A timeline deleted in another tab between the click and the export.
        var response = await http.PostAsJsonAsync("/export", new { action = "ExportTimeline", payload = new { id = 98765 } });

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        string problem = await response.Content.ReadAsStringAsync();
        Assert.Contains("ExportTimeline failed", problem);
        Assert.Contains("   at ", problem);                    // the stack trace, for the error report
        Assert.Contains("ERROR [Server/Export/ExportTimeline]", File.ReadAllText(Logger.LogPath)[logBefore.Length..]);
    }

    /// <summary>
    /// Sends until the server is writing the upload to disk, then fails as a dropped connection would.
    /// Failing any sooner races the reset against bytes still in flight, and Windows drops those.
    /// </summary>
    private sealed class BrokenUpload : Stream
    {
        public override int Read(byte[] buffer, int offset, int count)
        {
            if (Directory.GetFiles(FileEndpoints.UploadRoot, "*.cutoff").Length > 0)
                throw new IOException("the network went away");
            Thread.Sleep(10);
            return count;
        }
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    [Fact]
    public async Task AnUploadCutOffHalfwayLeavesNoHalfFileBehind_AndIsLogged()
    {
        await using var server = await TestServer.StartAsync();
        using var http = new HttpClient { BaseAddress = new Uri(server.Url) };
        string logBefore = File.Exists(Logger.LogPath) ? File.ReadAllText(Logger.LogPath) : "";

        await Assert.ThrowsAnyAsync<Exception>(() => http.PostAsync("/upload?name=big.cutoff", new StreamContent(new BrokenUpload())));

        // Wait on the file, not the log: polling app.log held it open while the server appended,
        // and the logger drops a line it cannot write. The error is logged before the delete.
        Assert.True(SpinWait.SpinUntil(() => Directory.GetFiles(FileEndpoints.UploadRoot, "*.cutoff").Length == 0, Timeout),
            "the half-written upload was left behind");
        Assert.Contains("ERROR [Server/Upload]", File.ReadAllText(Logger.LogPath)[logBefore.Length..]);
    }

    [Fact]
    public void AnUploadFolderThatCannotBeClearedDoesNotStopTheServerStarting()
    {
        Directory.CreateDirectory(FileEndpoints.UploadRoot);
        string held = Path.Combine(FileEndpoints.UploadRoot, "held.sqlite");
        string logBefore = File.Exists(Logger.LogPath) ? File.ReadAllText(Logger.LogPath) : "";
        using (new FileStream(held, FileMode.Create, FileAccess.ReadWrite, FileShare.None))
        {
            if (!OperatingSystem.IsWindows()) return;   // only Windows refuses to delete an open file

            FileEndpoints.ResetUploadFolder();

            Assert.True(Directory.Exists(FileEndpoints.UploadRoot));
            Assert.Contains("WARN  [Server/Uploads] Could not clear", File.ReadAllText(Logger.LogPath)[logBefore.Length..]);
        }
        FileEndpoints.ResetUploadFolder();
        Assert.False(File.Exists(held));
    }

    /// <summary>A real server on a free loopback port, with a temp SPA and media folder.</summary>
    private sealed class TestServer : IAsyncDisposable
    {
        private readonly WebApplication _app;
        private readonly DbTestContext _db;

        public string Url { get; }

        private TestServer(WebApplication app, DbTestContext db, string url)
        {
            _app = app;
            _db = db;
            Url = url;
        }

        public static async Task<TestServer> StartAsync()
        {
            var db = new DbTestContext();

            string spa = Path.Combine(db.TempDir, "spa");
            Directory.CreateDirectory(spa);
            File.WriteAllText(Path.Combine(spa, "index.html"), "<!doctype html>story timeline test spa");

            string media = AppConfig.Instance.GetMediaFolder();
            Directory.CreateDirectory(media);
            File.WriteAllText(Path.Combine(media, "pic.bin"), "pixels");

            // Port 0: the OS picks a free one, so parallel runs and a running app can't collide.
            var app = ServerApp.Build(ServerOptions.Parse(["--port", "0", "--spa", spa]), db.TempDir);
            await app.StartAsync();

            return new TestServer(app, db, app.Urls.First());
        }

        public async Task<Page> ConnectAsync(string? origin = null)
        {
            var socket = new ClientWebSocket();
            if (origin != null) socket.Options.SetRequestHeader("Origin", origin);
            var uri = new Uri(Url.Replace("http://", "ws://") + "/bridge");
            using var cts = new CancellationTokenSource(Timeout);
            await socket.ConnectAsync(uri, cts.Token);
            return new Page(socket);
        }

        public async ValueTask DisposeAsync()
        {
            await _app.StopAsync();
            await _app.DisposeAsync();
            _db.Dispose();
        }
    }

    /// <summary>Stands in for an open browser tab.</summary>
    private sealed class Page : IDisposable
    {
        private readonly ClientWebSocket _socket;

        public Page(ClientWebSocket socket) => _socket = socket;

        public Task SendAsync(string action, object payload, int messageId)
            => SendRawAsync(JsonSerializer.Serialize(new { action, payload, messageId }));

        public async Task SendRawAsync(string json)
        {
            using var cts = new CancellationTokenSource(Timeout);
            await _socket.SendAsync(Encoding.UTF8.GetBytes(json), WebSocketMessageType.Text, true, cts.Token);
        }

        public async Task<JsonElement> ReceiveAsync()
        {
            var buffer = new byte[64 * 1024];
            using var cts = new CancellationTokenSource(Timeout);
            var received = new MemoryStream();
            while (true)
            {
                WebSocketReceiveResult result = await _socket.ReceiveAsync(buffer, cts.Token);
                received.Write(buffer, 0, result.Count);
                if (result.EndOfMessage) break;
            }
            return JsonSerializer.Deserialize<JsonElement>(
                Encoding.UTF8.GetString(received.GetBuffer(), 0, (int)received.Length));
        }

        /// <summary>Reads until the server closes; the status it closed with.</summary>
        public async Task<WebSocketCloseStatus?> ReceiveCloseAsync()
        {
            var buffer = new byte[1024];
            using var cts = new CancellationTokenSource(Timeout);
            while (true)
            {
                WebSocketReceiveResult result = await _socket.ReceiveAsync(buffer, cts.Token);
                if (result.MessageType == WebSocketMessageType.Close) return result.CloseStatus;
            }
        }

        public void Dispose() => _socket.Dispose();
    }
}
