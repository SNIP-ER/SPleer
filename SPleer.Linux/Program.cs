using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Photino.NET;

namespace SPleer;

/// <summary>
/// Точка входа Linux-версии: окно, файлы интерфейса и связь с JS.
/// </summary>
internal static class Program
{
    private static readonly string Root = Path.Combine(AppContext.BaseDirectory, "www");

    private static readonly JsonSerializerOptions Json = new()
    {
        NumberHandling = JsonNumberHandling.AllowReadingFromString
    };

    private static int Main()
    {
        AppPaths.Init();

        var app = new PhotinoApplication();
        var window = new PhotinoWindow();

        var settings = new SettingsManager();
        var library = new MusicLibrary(settings.GetMusicFolders());
        var audio = new LinuxAudio();
        var loudness = new LoudnessCache(audio.CreateReader);
        var player = new AudioPlayer(library, loudness, audio);
        var playlists = new PlaylistManager(library);
        var bridge = new MusicLibraryBridge(
            library, playlists, player, loudness, settings, new LinuxHost(window));

        var scanStarted = false;

        window.SetTitle("SPleer")
            .SetSize(900, 600)
            .Center()
            .RegisterCustomSchemeHandler("app", Serve)
            .RegisterWebMessageReceivedHandler((_, e) =>
            {
                // сканируем, когда страница уже загрузилась и может принимать события
                if (!scanStarted)
                {
                    scanStarted = true;
                    _ = library.StartScanAsync();
                }
                window.SendWebMessage(Invoke(bridge, e.Message));
            })
            .Load(new Uri("app://localhost/index.html"));

        var code = app.Run(window);
        bridge.CleanupOrphanedCovers();
        return code;
    }

    /// <summary>
    /// Вызывает метод моста по запросу из JS и возвращает ответ в JSON.
    /// </summary>
    private static string Invoke(MusicLibraryBridge bridge, string message)
    {
        using var doc = JsonDocument.Parse(message);
        var id = doc.RootElement.GetProperty("id").GetInt32();
        var name = doc.RootElement.GetProperty("method").GetString()!;
        var args = doc.RootElement.GetProperty("args");
        object? result = null;

        try
        {
            var method = typeof(MusicLibraryBridge).GetMethod(name,
                BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly)!;
            var values = method.GetParameters()
                .Select((p, i) => i < args.GetArrayLength()
                    ? args[i].Deserialize(p.ParameterType, Json)
                    : p.DefaultValue)
                .ToArray();
            result = method.Invoke(bridge, values);
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"{name}: {ex.InnerException?.Message ?? ex.Message}");
        }

        return JsonSerializer.Serialize(new { id, result });
    }

    /// <summary>
    /// Отдаёт странице файлы интерфейса и обложки по схеме app://.
    /// </summary>
    private static Stream Serve(object? sender, string scheme, string url, out string? contentType)
    {
        var name = Uri.UnescapeDataString(new Uri(url).AbsolutePath).TrimStart('/');
        var file = name.StartsWith("covers/")
            ? Path.Combine(AppPaths.CoversFolder, Path.GetFileName(name))
            : Path.Combine(Root, name);

        contentType = Path.GetExtension(name).ToLowerInvariant() switch
        {
            ".html" => "text/html",
            ".css" => "text/css",
            ".js" => "text/javascript",
            ".json" => "application/json",
            ".svg" => "image/svg+xml",
            ".ttf" => "font/ttf",
            ".png" => "image/png",
            ".jpg" or ".jpeg" => "image/jpeg",
            _ => "application/octet-stream"
        };

        if (name == "index.html")
        {
            // bridge.js подставляется только в Linux, общий index.html не меняется
            var js = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "bridge.js"));
            var html = File.ReadAllText(file).Replace("<head>", $"<head><script>{js}</script>");
            return new MemoryStream(Encoding.UTF8.GetBytes(html));
        }

        return File.Exists(file) ? File.OpenRead(file) : new MemoryStream();
    }
}