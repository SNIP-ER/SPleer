using System.IO;

public static class AppPaths
{
    public static readonly string DataFolder = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "SPleer");

    public static string CoversFolder => Path.Combine(DataFolder, "Covers");
    public static string SettingsFile => Path.Combine(DataFolder, "Settings.json");
    public static string PlaylistsFile => Path.Combine(DataFolder, "Playlists.json");
    public static string LoudnessFile => Path.Combine(DataFolder, "Loudness.json");

    public static string DefaultMusicFolder
    {
        get
        {
            // если у пользователя уже есть старая папка Music рядом с exe
            string legacy = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Music");
            return Directory.Exists(legacy)
                ? legacy
                : Environment.GetFolderPath(Environment.SpecialFolder.MyMusic);
        }
    }

    /// <summary>
    /// Создаёт папку данных и один раз переносит старые файлы из папки программы.
    /// </summary>
    public static void Init()
    {
        Directory.CreateDirectory(DataFolder);

        string old = AppDomain.CurrentDomain.BaseDirectory;
        foreach (var name in new[] { "Settings.json", "Playlists.json", "Loudness.json" })
        {
            string from = Path.Combine(old, name), to = Path.Combine(DataFolder, name);

            if (File.Exists(from) && !File.Exists(to))
                try { File.Copy(from, to); } catch { }
        }

        string oldCovers = Path.Combine(old, "Covers");
        if (Directory.Exists(oldCovers) && !Directory.Exists(CoversFolder))
        {
            Directory.CreateDirectory(CoversFolder);
            foreach (var f in Directory.GetFiles(oldCovers))
                try { File.Copy(f, Path.Combine(CoversFolder, Path.GetFileName(f))); } catch { }
        }

        Directory.CreateDirectory(CoversFolder);
    }
}