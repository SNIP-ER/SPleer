using System.Text.Json;
using Photino.NET;

namespace SPleer;

/// <inheritdoc/>
public class LinuxHost(PhotinoWindow window) : IWindowHost
{
    public void Post(Action action) => window.Dispatcher.BeginInvoke(action);

    public void RunScript(string script) =>
        Post(() => window.SendWebMessage(JsonSerializer.Serialize(new { script })));

    // Используется системная рамка; в Hyprland окно двигает композитор
    public void StartDrag() { }
    public void StartResize(string direction) { }

    public void Minimize() => window.SetMinimized(true);
    public void ToggleMaximize() =>
        window.SetMaximized(window.WindowState != PhotinoWindowState.Maximized);
    public void Close() => window.Close();
    public void ApplyZoom(double factor) => window.SetZoom((int)Math.Round(factor * 100));

    // фон рисует сама страница (пока без трея)
    public void SetCloseAction(string value) { }
    public void ApplyTheme(string value) { }
    public void SetTrayStrings(string open, string exit) { }

    public string? PickImageFile() =>
        window.ShowOpenFile("Select cover image",
            filters: [("Images", ["*.jpg", "*.jpeg", "*.png"])]).FirstOrDefault();

    public string? PickFolder() =>
        window.ShowOpenFolder("Select music folder").FirstOrDefault();
}