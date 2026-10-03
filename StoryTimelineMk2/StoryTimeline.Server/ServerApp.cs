using System.Net;
using Microsoft.Extensions.FileProviders;

namespace StoryTimelineMk2.Server
{
    /// <summary>
    /// The whole web host: the built SPA, the media folder, and the /bridge socket that carries
    /// the same messages WebView2 carries on Windows.
    /// </summary>
    internal static class ServerApp
    {
        /// <summary>
        /// Builds the host without starting it, so tests can bind port 0 and read back the port.
        /// </summary>
        /// <exception cref="DirectoryNotFoundException">The SPA has not been built.</exception>
        public static WebApplication Build(ServerOptions options, string baseDirectory)
        {
            string spaRoot = options.ResolveSpaRoot(baseDirectory);

            var builder = WebApplication.CreateBuilder();
            // Loopback only: nothing off this machine can reach the bridge, so the bridge needs
            // no login of its own. The guard below keeps out the websites open on this machine.
            builder.WebHost.ConfigureKestrel(k =>
            {
                k.Listen(IPAddress.Loopback, options.Port);
                // Uploads are whole databases, not form fields; the 30 MB default refuses them.
                k.Limits.MaxRequestBodySize = FileEndpoints.MaxUploadBytes;
            });
            builder.Logging.ClearProviders();

            var app = builder.Build();
            // Loopback does not keep out other websites: any page open in the browser may open a
            // socket to 127.0.0.1 or post to it, and a DNS name rebound to 127.0.0.1 reaches every
            // endpoint. Only pages this machine serves get through.
            app.Use(async (context, next) =>
            {
                string origin = context.Request.Headers.Origin.ToString();
                if (IsLoopback(context.Request.Host.Host) && (origin.Length == 0 || IsLoopbackOrigin(origin)))
                {
                    await next(context);
                    return;
                }
                Logger.Warn("Server/Refused",
                    $"{context.Request.Path} from origin '{origin}', host '{context.Request.Host}'");
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
            });
            app.UseWebSockets();
            FileEndpoints.ResetUploadFolder();

            var spaFiles = new PhysicalFileProvider(spaRoot);
            app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = spaFiles });
            app.UseStaticFiles(new StaticFileOptions { FileProvider = spaFiles });

            // https://media.app/<path> in the WebView2 host is /media/<path> here; see
            // Frontend/src/utils/mediaUrl.ts. Unknown types are served because users drop in
            // whatever their image editor produced.
            string mediaRoot = AppConfig.Instance.GetMediaFolder();
            Directory.CreateDirectory(mediaRoot);
            app.UseStaticFiles(new StaticFileOptions
            {
                FileProvider = new PhysicalFileProvider(mediaRoot),
                RequestPath = "/media",
                ServeUnknownFileTypes = true,
            });

            app.Map("/bridge", async (HttpContext context, IHostApplicationLifetime lifetime) =>
            {
                if (!context.WebSockets.IsWebSocketRequest)
                {
                    context.Response.StatusCode = StatusCodes.Status400BadRequest;
                    await context.Response.WriteAsync("The bridge speaks WebSocket only.");
                    return;
                }

                using var socket = await context.WebSockets.AcceptWebSocketAsync();

                // ApplicationStopping as well as RequestAborted: a socket is an in-flight request
                // that ends only when the page closes it, and RequestAborted never fires on
                // shutdown. Without this, Ctrl+C waits out the host's 30s shutdown timeout for
                // every open tab, which reads as "Ctrl+C does nothing".
                using var stopping = CancellationTokenSource.CreateLinkedTokenSource(
                    context.RequestAborted, lifetime.ApplicationStopping);

                await BridgeSession.RunAsync(socket, stopping.Token);
            });

            // The browser's stand-in for the file dialogs: /upload in, /export out.
            FileEndpoints.Map(app);

            return app;
        }

        // Any port: the Vite dev server proxies the bridge from its own.
        private static bool IsLoopback(string host) =>
            host.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
            (IPAddress.TryParse(host.Trim('[', ']'), out var ip) && IPAddress.IsLoopback(ip));

        // "null", sent by file:// pages and sandboxed frames, is not a URI and is refused with the rest.
        private static bool IsLoopbackOrigin(string origin) =>
            Uri.TryCreate(origin, UriKind.Absolute, out var uri) && IsLoopback(uri.Host);
    }
}
