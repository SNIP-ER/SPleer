using System.IO;
using System.Collections.Concurrent;
using System.Diagnostics;

public class MusicLibrary
{
    private volatile IReadOnlyList<Track> _tracks = Array.Empty<Track>();
    private readonly object _scanLock = new();
    private readonly ConcurrentQueue<(string Old, string New)> _pendingRenames = new();
    private readonly Timer _rescanTimer;
    private int _scanVersion;
    private volatile bool _isScanning;
    private volatile IReadOnlyList<string> _folders;
    private readonly Dictionary<string, FileSystemWatcher> _watchers = new(StringComparer.OrdinalIgnoreCase);
    private static readonly string[] SupportedExtensions =
        { ".mp3", ".wav", ".m4a", ".wma", ".ogg", ".flac", ".aiff", ".aif", ".opus" };

    public bool IsScanning => _isScanning;

    /// <summary>
    /// Событие, вызываемое при изменении состава файлов в папке с музыкой.
    /// </summary>
    public event Action? LibraryChanged;

    /// <summary>
    /// Событие, вызываемое при переименовании файла в папке с музыкой.
    /// Параметры: старый путь, новый путь.
    /// </summary>
    public event Action<string, string>? TrackRenamed;

    /// <summary>
    /// Папки с музыкой в порядке добавления.
    /// </summary>
    public IReadOnlyList<string> Folders => _folders;

    /// <summary>
    /// Создаёт экземпляр класса <see cref="MusicLibrary"/>.
    /// </summary>
    /// <param name="folders"></param>
    public MusicLibrary(IEnumerable<string> folders)
    {
        _rescanTimer = new Timer(_ => _ = StartScanAsync());
        _folders = folders
            .Select(NormalizeFolder)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    /// <summary>
    /// Приводит путь к единому виду, чтобы одну и ту же папку нельзя было добавить дважды.
    /// </summary>
    /// <param name="path">Путь к папке.</param>
    /// <returns>Полный путь без разделителя на конце (кроме корня диска).</returns>
    private static string NormalizeFolder(string path) =>
        Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));

    /// <summary>
    /// Сканирует папку в фоне. По завершении вызывает LibraryChanged.
    /// Если во время скана стартовал новый, результат старого отбрасывается.
    /// </summary>
    public Task StartScanAsync()
    {
        int version;
        IReadOnlyList<string> folders;
        lock (_scanLock)
        {
            version = ++_scanVersion;
            _isScanning = true;
            folders = _folders;
        }

        return Task.Run(() =>
        {
            List<Track>? result = null;
            try
            {
                result = ScanFolders(folders, version);
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"Ошибка сканирования: {ex.Message}");
            }

            lock (_scanLock)
            {
                // уже идёт более новый скан
                if (version != _scanVersion) return;

                if (result != null)
                {
                    _tracks = result;
                    UpdateWatchers(folders);
                }
                _isScanning = false;
            }

            while (_pendingRenames.TryDequeue(out var rename))
            {
                TrackRenamed?.Invoke(rename.Old, rename.New);
            }

            LibraryChanged?.Invoke();
        });
    }

    /// <summary>
    /// Добавление папки с музыкой.
    /// </summary>
    /// <param name="path">Путь папки.</param>
    /// <returns>true - успешно, иначе false.</returns>
    public bool AddFolder(string path)
    {
        string folder = NormalizeFolder(path);
        lock (_scanLock)
        {
            if (_folders.Contains(folder, StringComparer.OrdinalIgnoreCase)) return false;
            _folders = _folders.Append(folder).ToList();
        }
        _ = StartScanAsync();
        return true;
    }

    /// <summary>
    /// Удаленеи папки с музыкой.
    /// </summary>
    /// <param name="path">Путь папки.</param>
    /// <returns>true - успешно, иначе false.</returns>
    public bool RemoveFolder(string path)
    {
        lock (_scanLock)
        {
            var rest = _folders
                .Where(f => !string.Equals(f, path, StringComparison.OrdinalIgnoreCase))
                .ToList();
            if (rest.Count == _folders.Count) return false;
            _folders = rest;
        }
        _ = StartScanAsync();
        return true;
    }

    /// <summary>
    /// Приводит отслеживание изменений в соответствие со списком папок:
    /// отключает лишние и недоступные, подключает новые.
    /// </summary>
    /// <param name="folders">Папки библиотеки.</param>
    private void UpdateWatchers(IReadOnlyList<string> folders)
    {
        // убираем лишние и недоступные
        foreach (var folder in _watchers.Keys.ToList())
        {
            if (folders.Contains(folder, StringComparer.OrdinalIgnoreCase) && Directory.Exists(folder)) continue;

            _watchers[folder].Dispose();
            _watchers.Remove(folder);
        }

        foreach (var folder in folders)
        {
            if (_watchers.ContainsKey(folder) || !Directory.Exists(folder)) continue;

            try
            {
                var watcher = new FileSystemWatcher(folder)
                {
                    NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite
                };
                foreach (var ext in SupportedExtensions)
                {
                    watcher.Filters.Add($"*{ext}");
                }

                watcher.Changed += OnFolderChanged;
                watcher.Created += OnFolderChanged;
                watcher.Deleted += OnFolderChanged;
                watcher.Renamed += OnFileRenamed;
                watcher.EnableRaisingEvents = true;

                _watchers[folder] = watcher;
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"Не удалось отслеживать {folder}: {ex.Message}");
            }
        }
    }

    /// <summary>
    /// Сканирует все папки. Ошибка в одной папке не мешает прочитать остальные.
    /// </summary>
    /// <param name="folders">Папки библиотеки.</param>
    /// <param name="version">Номер версии скана.</param>
    /// <returns>Найденные треки или null, если запущен более новый скан.</returns>
    private List<Track>? ScanFolders(IReadOnlyList<string> folders, int version)
    {
        var result = new List<Track>();

        foreach (string folder in folders)
        {
            try
            {
                if (!ScanFolder(folder, version, result)) return null;
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"Пропущена папка {folder}: {ex.Message}");
            }
        }

        return result;
    }

    /// <summary>
    /// Откладывает пересканирование, пока изменения в папке не прекратятся.
    /// </summary>
    private void ScheduleRescan() => _rescanTimer.Change(500, Timeout.Infinite);

    private void OnFolderChanged(object sender, FileSystemEventArgs e) => ScheduleRescan();

    private void OnFileRenamed(object sender, RenamedEventArgs e)
    {
        _pendingRenames.Enqueue((e.OldFullPath, e.FullPath));
        ScheduleRescan();
    }

    /// <summary>
    /// Читает теги и обложки файлов из папки и формирует список треков.
    /// </summary>
    /// <param name="folder">Папка с музыкой.</param>
    /// <param name="version">
    /// Номер версии скана, присвоенный при запуске. Если во время работы счётчик
    /// <c>_scanVersion</c> изменился (то есть стартовал более новый скан), метод прекращает работу.
    /// </param>
    /// <param name="result">Список, в который добавляются треки.</param>
    /// <returns>false, если запущен более новый скан, иначе true.</returns>
    private bool ScanFolder(string folder, int version, List<Track> result)
    {
        if (!Directory.Exists(folder))
        {
            if (!Directory.Exists(folder)) return true;
        }

        string[] files = Directory.GetFiles(folder, ".")
            .Where(f => SupportedExtensions.Contains(Path.GetExtension(f), StringComparer.OrdinalIgnoreCase))
            .ToArray();

        foreach (string file in files)
        {
            // Запущен более новый скан, выходим раньше
            if (version != Volatile.Read(ref _scanVersion)) return false;

            try
            {
                using var tagFile = TagLib.File.Create(file);
                string tagTitle = tagFile.Tag.Title;
                string tagArtist = tagFile.Tag.FirstPerformer;
                string tagAlbum = tagFile.Tag.Album;
                string? lyrics = string.IsNullOrWhiteSpace(tagFile.Tag.Lyrics) ? null : tagFile.Tag.Lyrics;

                string title;
                string artist;
                string album;
                string coverPath = null;

                if (!string.IsNullOrEmpty(tagTitle))
                {
                    title = tagTitle;
                }
                else
                {
                    title = Path.GetFileNameWithoutExtension(file);
                }

                if (!string.IsNullOrEmpty(tagArtist))
                {
                    artist = tagArtist;
                }
                else
                {
                    artist = "Неизвестный исполнитель";
                }

                if (!string.IsNullOrEmpty(tagAlbum))
                {
                    album = tagAlbum;
                }
                else
                {
                    album = string.Empty;
                }

                // Извлечение обложки
                if (tagFile.Tag.Pictures.Length > 0)
                {
                    var picture = tagFile.Tag.Pictures[0];

                    // Создаybt папки Covers, если её нет
                    string coversFolder = AppPaths.CoversFolder;
                    if (!Directory.Exists(coversFolder))
                        Directory.CreateDirectory(coversFolder);

                    // Уникальное имя файла на основе названия трека
                    string safeFileName = string.Join("_", title.Split(Path.GetInvalidFileNameChars()));
                    string extension = picture.MimeType switch
                    {
                        "image/jpeg" => ".jpg",
                        "image/png" => ".png",
                        _ => ".jpg"
                    };

                    string absolutePath = Path.Combine(coversFolder, safeFileName + extension);

                    if (!File.Exists(absolutePath))
                    {
                        File.WriteAllBytes(absolutePath, picture.Data.Data);
                    }

                    coverPath = "Covers/" + safeFileName + extension;
                }

                result.Add(new Track(file, coverPath, title, artist, album,
                    tagFile.Properties.Duration, lyrics)
                { Folder = folder });
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"Пропущен файл {file}: {ex.Message}");
            }
        }

        return true;
    }

    /// <summary>
    /// Сканирование папки на файлы.
    /// </summary>
    /// <returns>Список найденных файлов.</returns>
    public IReadOnlyList<Track> GetAllTracks()
    {
        return _tracks;
    }

    /// <summary>
    /// Поиск индекса без копирования.
    /// </summary>
    /// <param name="path">Путь.</param>
    /// <returns>Индекс трека.</returns>
    public int IndexOfPath(string path)
    {
        var tracks = _tracks;
        for (int i = 0; i < tracks.Count; i++)
            if (tracks[i].FilePath == path) return i;
        return -1;
    }
}