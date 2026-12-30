using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;

namespace SPleer;

public class WindowsHost(MainWindow window) : IWindowHost
{
    [DllImport("user32.dll")]
    private static extern int SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();

    private void Send(int msg, int wParam)
    {
        ReleaseCapture();
        SendMessage(new WindowInteropHelper(window).Handle, msg, wParam, IntPtr.Zero);
    }

    /// <inheritdoc/>
    public void Post(Action action) => window.Dispatcher.BeginInvoke(action);

    /// <inheritdoc/>
    public void RunScript(string script) =>
        Post(() => MainWindow.WebView?.CoreWebView2?.ExecuteScriptAsync(script));

    /// <inheritdoc/>
    public void StartDrag() => Post(() => Send(0xA1, 0x2));

    /// <inheritdoc/>
    public void StartResize(string direction)
    {
        string[] sides = ["left", "right", "top", "topleft", "topright", "bottom", "bottomleft", "bottomright"];
        int hit = Array.IndexOf(sides, direction) + 1;
        if (hit > 0) Post(() => Send(0x112, 0xF000 + hit));
    }

    /// <inheritdoc/>
    public void Minimize() => window.WindowState = WindowState.Minimized;

    /// <inheritdoc/>
    public void ToggleMaximize() =>
        window.WindowState = window.WindowState == WindowState.Normal
            ? WindowState.Maximized
            : WindowState.Normal;

    /// <inheritdoc/>
    public void Close() => window.Close();

    /// <inheritdoc/>
    public void ApplyZoom(double factor) => window.ApplyZoom(factor);

    /// <inheritdoc/>
    public void SetCloseAction(string value) => window.SetCloseAction(value);

    /// <inheritdoc/>
    public void ApplyTheme(string value) => window.ApplyThemeBackground(value);

    /// <inheritdoc/>
    public void SetTrayStrings(string open, string exit) => window.SetTrayStrings(open, exit);

    /// <inheritdoc/>
    public string? PickImageFile()
    {
        var dialog = new Microsoft.Win32.OpenFileDialog
        {
            Filter = "Image files (*.jpg;*.jpeg;*.png)|*.jpg;*.jpeg;*.png",
            Title = "Select cover image"
        };
        return dialog.ShowDialog(window) == true ? dialog.FileName : null;
    }

    /// <inheritdoc/>
    public string? PickFolder()
    {
        var dialog = new Microsoft.Win32.OpenFolderDialog { Title = "Select music folder" };
        return dialog.ShowDialog(window) == true ? dialog.FolderName : null;
    }
}