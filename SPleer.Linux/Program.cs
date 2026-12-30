using System.Text;
using Photino.NET;

var root = Path.Combine(AppContext.BaseDirectory, "www");
var app = new PhotinoApplication();
var window = new PhotinoWindow();

window.SetTitle("SPleer")
    .SetSize(900, 600)
    .Center()
    .RegisterCustomSchemeHandler("app", Serve)
    .RegisterWebMessageReceivedHandler((_, e) => window.SendWebMessage(e.Message))
    .Load(new Uri("app://localhost/index.html"));

return app.Run(window);

Stream Serve(object? sender, string scheme, string url, out string? contentType)
{
    var name = Uri.UnescapeDataString(new Uri(url).AbsolutePath).TrimStart('/');
    var file = Path.Combine(root, name);
    contentType = Path.GetExtension(name) switch
    {
        ".html" => "text/html", ".css" => "text/css", ".js" => "text/javascript",
        ".json" => "application/json", ".svg" => "image/svg+xml",
        ".ttf" => "font/ttf", _ => "application/octet-stream"
    };

    if (name == "index.html")
    {
        var stub = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "stub.js"));
        var html = File.ReadAllText(file).Replace("<head>", $"<head><script>{stub}</script>");
        return new MemoryStream(Encoding.UTF8.GetBytes(html));
    }
    return File.Exists(file) ? File.OpenRead(file) : new MemoryStream();
}