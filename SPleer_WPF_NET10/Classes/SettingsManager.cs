using System.IO;

public class SettingsManager
{
    private Dictionary<string, string> _settings = new();
    private readonly string _filePath;

    public SettingsManager()
    {
        _filePath = AppPaths.SettingsFile;
        Load();
    }

    /// <summary>
    /// Загружает настройки из файла Settings.json. Если файл отсутствует или пуст,
    /// создаётся пустой набор настроек.
    /// </summary>
    private void Load()
    {
        try
        {
            if (File.Exists(_filePath))
                _settings = System.Text.Json.JsonSerializer
                    .Deserialize<Dictionary<string, string>>(File.ReadAllText(_filePath)) ?? new();
        }
        catch (Exception ex)
        {
            // повреждённый файл не мешает запуску
            System.Diagnostics.Debug.WriteLine($"Ошибка загрузки настроек: {ex.Message}");
        }
    }

    /// <summary>
    /// Сохранение настроек.
    /// </summary>
    private void Save()
    {
        var json = System.Text.Json.JsonSerializer.Serialize(_settings);
        File.WriteAllText(_filePath, json);
    }

    /// <summary>
    /// Применить изменение значений.
    /// </summary>
    /// <param name="key">Ключ параметра.</param>
    /// <param name="value">Новое значение.</param>
    public void Set(string key, string value)
    {
        _settings[key] = value;
        Save();
    }

    /// <summary>
    /// Возвращает значение настройки по ключу.
    /// </summary>
    /// <param name="key">Ключ настройки.</param>
    /// <returns>Значение настройки или null, если такого ключа нет.</returns>
    public string? Get(string key) => _settings.TryGetValue(key, out var value) ? value : null;

    /// <summary>
    /// Возвращает все сохранённые настройки.
    /// </summary>
    /// <returns>Набор настроек вида "ключ": "значение" только для чтения.</returns>
    public IReadOnlyDictionary<string, string> GetAll() => _settings;

    /// <summary>
    /// Получение папок с музыкой.
    /// </summary>
    /// <returns>Список с папками.</returns>
    public List<string> GetMusicFolders()
    {
        var json = Get("musicFolders");
        if (json != null)
        {
            try { return System.Text.Json.JsonSerializer.Deserialize<List<string>>(json) ?? new(); }
            catch (System.Text.Json.JsonException) { }
        }

        // перенос старой настройки или папка по умолчанию
        return new List<string> { Get("musicFolder") ?? AppPaths.DefaultMusicFolder };
    }

    /// <summary>
    /// Установка папок с музыкой.
    /// </summary>
    /// <param name="folders">Папки с музыкой.</param>
    public void SetMusicFolders(IReadOnlyList<string> folders) =>
        Set("musicFolders", System.Text.Json.JsonSerializer.Serialize(folders));
}