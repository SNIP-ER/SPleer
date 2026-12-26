using System.Diagnostics;
using System.IO;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Interop;

namespace SPleer
{
    [ClassInterface(ClassInterfaceType.AutoDual)]
    [ComVisible(true)]
    public class MusicLibraryBridge
    {
        private readonly MusicLibrary _library;
        private readonly AudioPlayer _audioPlayer;
        private readonly LoudnessCache _loudness;
        private readonly PlaylistManager _playlistManager;
        private readonly SettingsManager _settingsManager;
        private readonly Window _window;

        public bool IsScanning() => _library.IsScanning;



        /// <summary>
        /// Создаёт экземпляр класса <see cref="MusicLibraryBridge"/>.
        /// </summary>
        /// <param name="library">Библиотека треков.</param>
        /// <param name="playlists">Плейлисты.</param>
        /// <param name="player">Плеер.</param>
        /// <param name="loudness">Кэш.</param>
        /// <param name="settings">Настройки.</param>
        /// <param name="window">Главное окно приложения (для управления окном из JS).</param>
        public MusicLibraryBridge(
            MusicLibrary library,
            PlaylistManager playlists,
            AudioPlayer player,
            LoudnessCache loudness,
            SettingsManager settings,
            Window window)
        {
            _library = library;
            _playlistManager = playlists;
            _audioPlayer = player;
            _loudness = loudness;
            _settingsManager = settings;
            _window = window;

            var savedMode = _settingsManager.Get("playbackMode");
            if (savedMode != null) _audioPlayer.SetLoudnessMode(savedMode);

            _library.LibraryChanged += () =>
            {
                _audioPlayer.SyncCurrentTrackIndex();
                _ = _loudness.AnalyzeLibraryAsync(_library.GetAllTracks().Select(t => t.FilePath).ToList());

                CallJs("onLibraryChanged()");
            };

            _library.TrackRenamed += (oldPath, newPath) =>
            {
                _playlistManager.RenameTrackPath(oldPath, newPath);
                _audioPlayer.RenameCurrentTrackPath(oldPath, newPath);
            };

            _audioPlayer.TrackEnded += () => OnUi(() =>
            {
                _audioPlayer.PlayNext();
                CallJs($"onTrackAutoChanged({_audioPlayer.GetCurrentTrackIndex()})");
            });
        }


        // --- УПРАВЛЕНИЕ ОКНОМ ---
        /// <summary>
        /// Перетаскивание окна.
        /// </summary>
        /// [DllImport("user32.dll")]
        [DllImport("user32.dll")]
        private static extern int SendMessage(IntPtr hWnd, int Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        public void StartDrag()
        {
            OnUi(() => {
                ReleaseCapture();
                SendMessage(new WindowInteropHelper(_window).Handle, 0xA1, (IntPtr)0x2, IntPtr.Zero); 
            });
        }

        /// <summary>
        /// Запускает изменение размера окна в указанном направлении.
        /// </summary>
        /// <param name="direction">
        /// Направление: "left", "right", "top", "bottom", "topleft", "topright", "bottomleft", "bottomright".
        /// </param>
        public void StartResize(string direction)
        {
            int hitTest = direction switch
            {
                "left" => 1,
                "right" => 2,
                "top" => 3,
                "topleft" => 4,
                "topright" => 5,
                "bottom" => 6,
                "bottomleft" => 7,
                "bottomright" => 8,
                _ => 0
            };
            if (hitTest == 0) return;

            OnUi(() => {
                ReleaseCapture();
                SendMessage(new WindowInteropHelper(_window).Handle, 0x112, (IntPtr)(0xF000 + hitTest), IntPtr.Zero);
            });
        }

        /// <summary>
        /// Свернуть окно.
        /// </summary>
        public void MinimizeWindow()
        {
            _window.WindowState = WindowState.Minimized;
        }

        /// <summary>
        /// Развернуть/восстановить окно.
        /// </summary>
        public void MaximizeRestoreWindow()
        {
            if (_window.WindowState == WindowState.Minimized)
            {
                _window.WindowState = WindowState.Normal;
                return;
            }

            _window.WindowState = _window.WindowState == WindowState.Maximized
                ? WindowState.Normal
                : WindowState.Maximized;
        }

        /// <summary>
        /// Закрыть окно.
        /// </summary>
        public void CloseWindow()
        {
            _window.Close();
        }


        // --- СПИСКИ ТРЕКОВ ---

        /// <summary>
        /// Составление списка треков.
        /// </summary>
        /// <returns>Возвращает список треков в виде JSON-строки.</returns>
        public string GetTracksJson() =>
            Safe(() => JsonSerializer.Serialize(_library.GetAllTracks()), "[]");

        /// <summary>
        /// Возвращает ближайшие треки очереди в виде JSON-строки.
        /// </summary>
        /// <param name="limit">Сколько треков вернуть максимум.</param>
        public string GetQueueJson(int limit) =>
            Safe(() =>
            {
                var byPath = _library.GetAllTracks().ToDictionary(t => t.FilePath);

                var queue = _audioPlayer.GetUpcomingPaths(limit)
                    .Where(byPath.ContainsKey)
                    .Select(p => byPath[p])
                    .ToList();

                return JsonSerializer.Serialize(queue);
            }, "[]");

        /// <summary>
        /// Запустить трек из очереди.
        /// </summary>
        /// <param name="position">Позиция в очереди (0 = следующий трек).</param>
        public void PlayFromQueue(int position) =>
            Safe(() => _audioPlayer.PlayFromQueue(position));

        /// <summary>
        /// Возвращает историю прослушивания (от последнего к первому) в виде JSON-строки.
        /// </summary>
        /// <param name="limit">Сколько треков вернуть максимум.</param>
        public string GetHistoryJson(int limit)
        {
            try
            {
                var all = _library.GetAllTracks();

                var history = _audioPlayer.GetHistoryIndices()
                    .Where(i => i >= 0 && i < all.Count)
                    .Take(limit)
                    .Select(i => all[i])
                    .ToList();

                return JsonSerializer.Serialize(history);
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"Ошибка GetHistoryJson: {ex.Message}");
                return "[]";
            }
        }

        /// <summary>
        /// Запустить трек из истории (запись из истории удаляется).
        /// </summary>
        /// <param name="position">Позиция в истории (0 = самый недавний).</param>
        public void PlayFromHistory(int position)
        {
            try { _audioPlayer.PlayFromHistory(position); }
            catch (Exception ex) { Debug.WriteLine($"Ошибка PlayFromHistory: {ex.Message}"); }
        }


        // --- ВОСПРОИЗВЕДЕНИЕ ---

        /// <summary>
        /// Начать воспроизвдение трека.
        /// </summary>
        /// <param name="filePath">Путь к файлу.</param>
        public void PlayTrack(string filePath) => Safe(() => _audioPlayer.PlayWithNormalization(filePath));

        /// <summary>
        /// Останавить воспроизведение без сброса позиции.
        /// </summary>
        public void PauseTrack() => Safe(_audioPlayer.Pause);

        /// <summary>
        /// Продолжить воспроизведение с текущей позиции.
        /// </summary>
        public void ResumeTrack() => Safe(_audioPlayer.Resume);

        /// <summary>
        /// Определение текущего состояния плеера.
        /// </summary>
        /// <returns>Состояние плеера (1 - играет, 0 - пауза/остановлен).</returns>
        public int GetPlayerState() => _audioPlayer.IsPlaying ? 1 : 0;

        /// <summary>
        /// Уровни частотных полос играющего трека для визуализации.
        /// </summary>
        /// <returns>
        /// JSON-массив из 48 чисел от 0.0 до 1.0, от низких частот к высоким.
        /// На паузе все нули.
        /// </returns>
        public string GetSpectrumJson() => JsonSerializer.Serialize(_audioPlayer.GetSpectrum());

        /// <summary>
        /// Воспроизвести трек по индексу.
        /// </summary>
        /// <param name="index">Индекс трека, целое число.</param>
        public void PlayByIndex(int index)
        {
            try { _audioPlayer.PlayByIndex(index); }
            catch (Exception ex) { Debug.WriteLine($"Ошибка PlayByIndex: {ex.Message}"); }
        }

        /// <summary>
        /// Следующий трек.
        /// </summary>
        public void PlayNext() => Safe(_audioPlayer.PlayNext);

        /// <summary>
        /// Предыдущий трек.
        /// </summary>
        public void PlayPrevious() => Safe(_audioPlayer.PlayPrevious);

        /// <summary>
        /// Запуск первого, если ничего не выбрано.
        /// </summary>
        public void PlayFirstIfNotPlaying()
        {
            try { _audioPlayer.PlayFirstIfNotPlaying(); }
            catch (Exception ex) { Debug.WriteLine($"Ошибка PlayFirstIfNotPlaying: {ex.Message}"); }
        }

        /// <summary>
        /// Включает или выключает нормализацию громкости.
        /// </summary>
        /// <param name="enabled">true — включить.</param>
        public void SetNormalizationEnabled(bool enabled) => _audioPlayer.SetNormalizationEnabled(enabled);

        /// <summary>
        /// Возвращает путь к файлу текущего воспроизводимого трека.
        /// </summary>
        /// <returns>Путь к файлу или null, если ничего не играет.</returns>
        public string? GetCurrentTrackPath() => _audioPlayer.GetCurrentTrackPath();

        /// <summary>
        /// Устанавливает индекс текущего трека в аудиоплеере.
        /// </summary>
        /// <param name="index">Индекс трека.</param>
        public void SetCurrentTrackIndex(int index) => _audioPlayer.SetCurrentTrackIndex(index);

        /// <summary>
        /// Задаёт активный порядок треков для навигации (сортировка, поиск или плейлист).
        /// </summary>
        /// <param name="json">JSON-строка с массивом путей к файлам треков.</param>
        public void SetActiveOrderJson(string? json)
        {
            var orderedPaths = string.IsNullOrEmpty(json)
                ? null
                : JsonSerializer.Deserialize<List<string>>(json);
            _audioPlayer.SetActiveOrder(orderedPaths);
        }

        /// <summary>
        /// Добавить трек в очередь (он сыграет раньше автоматической очереди).
        /// </summary>
        /// <param name="path">Путь к файлу трека.</param>
        public void AddToQueue(string path) =>
            Safe(() => _audioPlayer.AddToQueue(path));


        // --- ГРОМКОСТЬ ---

        /// <summary>
        /// Устанавить громкость.
        /// </summary>
        /// <param name="volume">Число от 0.0 до 1.0 .</param>
        public void SetVolume(float volume)
        {
            try { _audioPlayer.SetVolume(volume); }
            catch (Exception ex) { Debug.WriteLine($"Ошибка SetVolume: {ex.Message}"); }
        }

        /// <summary>
        /// Узнать уровень громкости.
        /// </summary>
        /// <returns>Число от 0.0 до 1.0 .</returns>
        public float GetVolume() => _audioPlayer.Volume;


        // --- ПРОГРЕСС И ПЕРЕМОТКА ---

        /// <summary>
        /// Определить текущую позицию воспроизведения.
        /// </summary>
        /// <returns>Текущая позиция воспроизведения в секундах.</returns>
        public double GetCurrentPosition() => _audioPlayer.CurrentPosition;

        /// <summary>
        /// Узнать продолжительность трека для ползунка.
        /// </summary>
        /// <returns>Полная длительность трека в секундах.</returns>
        public double GetTotalDuration() => _audioPlayer.TotalDuration;

        /// <summary>
        /// Перемотка трека на указанную позицию.
        /// </summary>
        /// <param name="seconds">Секунда на которую нужно перемотать.</param>
        public void SeekTo(double seconds)
        {
            if (_audioPlayer.AudioFile != null)
            {
                _audioPlayer.AudioFile.CurrentTime = TimeSpan.FromSeconds(seconds);
            }
        }


        // --- РЕЖИМЫ ---

        /// <summary>
        /// Установить режим.
        /// </summary>
        /// <param name="mode">"sequential" или "shuffle".</param>
        public void SetMode(string mode)
        {
            try { _audioPlayer.SetMode(mode == "shuffle" ? PlaybackMode.Shuffle : PlaybackMode.Sequential); }
            catch (Exception ex) { Debug.WriteLine($"Ошибка SetMode: {ex.Message}"); }
        }

        /// <summary>
        /// Получить текущий режим.
        /// </summary>
        /// <returns>Текущий режим, строка.</returns>
        public string GetMode() => _audioPlayer.GetMode().ToString().ToLower();

        /// <summary>
        /// Получение индекса текущего трека.
        /// </summary>
        /// <returns>Индекс - целое число.</returns>
        public int GetCurrentTrackIndex() => _audioPlayer.GetCurrentTrackIndex();

        /// <summary>
        /// Переключает режим повтора одного трека через аудиоплеер.
        /// </summary>
        public void ToggleRepeatOne()
        {
            try { _audioPlayer.ToggleRepeatOne(); }
            catch (Exception ex) { Debug.WriteLine($"Ошибка ToggleRepeatOne: {ex.Message}"); }
        }


        // --- ПЛЕЙЛИСТЫ ---

        /// <summary>
        /// Возвращает список плейлистов в формате JSON.
        /// </summary>
        public string GetPlaylistsJson()
        {
            var playlists = _playlistManager.GetAllPlaylistsWithActiveCount();
            return JsonSerializer.Serialize(playlists);
        }

        /// <summary>
        /// Возвращает JSON-строку со списком треков указанного плейлиста.
        /// </summary>
        /// <param name="playlistId">ID плейлиста.</param>
        /// <returns>JSON-строка с треками или "[]", если плейлист не найден.</returns>
        public string GetPlaylistTracksJson(int playlistId)
        {
            var playlist = _playlistManager.GetPlaylistById(playlistId);
            if (playlist == null) return "[]";
            var allTracks = _library.GetAllTracks();
            var tracks = playlist.TrackPaths
                .Select(path => allTracks.FirstOrDefault(t => t.FilePath == path))
                .Where(t => t != null)
                .ToList();
            return JsonSerializer.Serialize(tracks);
        }

        /// <summary>
        /// Создание плейлиста.
        /// </summary>
        /// <param name="name">Название плейлиста.</param>
        public void CreatePlaylist(string name) => _playlistManager.CreatePlaylist(name);

        /// <summary>
        /// Удаление плейлиста.
        /// </summary>
        /// <param name="id">Номер плейлиста.</param>
        public void DeletePlaylist(int id) => _playlistManager.DeletePlaylist(id);

        /// <summary>
        /// Изменение названия плейлиста.
        /// </summary>
        /// <param name="id">ID плейлиста.</param>
        /// <param name="newName">Новое название плейлиста.</param>
        public void RenamePlaylist(int id, string newName) =>
            _playlistManager.RenamePlaylist(id, newName);

        /// <summary>
        /// Добавление трека в плейлист.
        /// </summary>
        /// <param name="playlistId">Номер плейлиста.</param>
        /// <param name="trackPath">Путь трека.</param>
        public void AddTrackToPlaylist(int playlistId, string trackPath) =>
            _playlistManager.AddTrackToPlaylist(playlistId, trackPath);

        /// <summary>
        /// Удаление трека из плейлиста.
        /// </summary>
        /// <param name="playlistId">Номер плейлиста.</param>
        /// <param name="trackPath">Путь трека.</param>
        public void RemoveTrackFromPlaylist(int playlistId, string trackPath) =>
            _playlistManager.RemoveTrackFromPlaylist(playlistId, trackPath);

        /// <summary>
        /// Проверяет, добавлен ли трек в указанный плейлист.
        /// </summary>
        /// <param name="playlistId">ID плейлиста.</param>
        /// <param name="trackPath">Путь к файлу трека.</param>
        /// <returns>true, если трек уже в плейлисте.</returns>
        public bool IsTrackInPlaylist(int playlistId, string trackPath) =>
            _playlistManager.IsTrackInPlaylist(playlistId, trackPath);

        /// <summary>
        /// Возвращает путь к обложке первого трека в плейлисте.
        /// </summary>
        /// <param name="playlistId">ID плейлиста.</param>
        /// <returns>Путь к обложке или null, если треков нет.</returns>
        public string? GetFirstTrackCoverPath(int playlistId) =>
            _playlistManager.GetFirstTrackCoverPath(playlistId);

        /// <summary>
        /// Открывает системный диалог выбора файла для обложки плейлиста.
        /// </summary>
        /// <returns>Полный путь к выбранному файлу изображения или null,
        /// если пользователь отменил выбор.</returns>
        public string? PickCoverImage()
        {
            string? result = null;

            _window.Dispatcher.Invoke(() =>
            {
                var dialog = new Microsoft.Win32.OpenFileDialog
                {
                    Filter = "Image files (*.jpg;*.jpeg;*.png)|*.jpg;*.jpeg;*.png",
                    Title = "Select cover image"
                };

                result = dialog.ShowDialog() == true ? dialog.FileName : null;
            });

            return result;
        }

        /// <summary>
        /// Устанавливает обложку плейлиста, копируя изображение в папку Covers.
        /// </summary>
        /// <param name="id">ID плейлиста.</param>
        /// <param name="sourcePath">Путь к исходному файлу изображения на диске пользователя.</param>
        public void SetPlaylistCover(int id, string sourcePath) =>
            _playlistManager.SetPlaylistCover(id, sourcePath);

        /// <summary>
        /// Удаление обложки плейлиста.
        /// </summary>
        /// <param name="id">ID плейлиста.</param>
        public void RemovePlaylistCover(int id)
        {
            try { _playlistManager.RemovePlaylistCover(id); }
            catch (Exception ex) { Debug.WriteLine($"Ошибка RemovePlaylistCover: {ex.Message}"); }
        }

        /// <summary>
        /// Удаляет неиспользуемые файлы обложек.
        /// Вызывается при закрытии приложения.
        /// </summary>
        public void CleanupOrphanedCovers()
        {
            try { _playlistManager.CleanupOrphanedCovers(); }
            catch (Exception ex) { Debug.WriteLine($"Ошибка CleanupOrphanedCovers: {ex.Message}"); }
        }

        /// <summary>
        /// Проверяет существование файла по указанному пути.
        /// </summary>
        /// <param name="path">Путь к файлу.</param>
        /// <returns>true, если файл существует.</returns>
        public bool FileExists(string path)
        {
            var full = ResolveCover(path);
            return full != null && File.Exists(full);
        }

        /// <summary>
        /// Возвращает время последнего изменения файла в виде Unix-таймстампа (миллисекунды).
        /// Используется для сброса кэша картинок в браузере при изменении файла.
        /// </summary>
        /// <param name="path">Путь к файлу.</param>
        /// <returns>Unix-таймстамп в миллисекундах или 0, если файл не найден.</returns>
        public long GetFileLastModified(string path)
        {
            var full = ResolveCover(path);
            if (full == null || !File.Exists(full)) return 0;

            return new DateTimeOffset(File.GetLastWriteTimeUtc(full)).ToUnixTimeMilliseconds();
        }


        // --- НАСТРОЙКИ ---

        /// <summary>
        /// Режим громкости: "loud", "normal", "quiet".
        /// </summary>
        /// <param name="mode">Выбранный режим.</param>
        public void SetLoudnessMode(string mode)
        {
            try
            {
                _audioPlayer.SetLoudnessMode(mode);
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"Ошибка SetLoudnessMode: {ex.Message}");
            }
        }

        /// <summary>
        /// Устанавливает масштаб интерфейса.
        /// </summary>
        /// <param name="factor">Коэффициент масштаба: 0.7 - 1.3 (1.0 = 100%).</param>
        public void SetZoom(double factor)
        {
            factor = Math.Clamp(factor, 0.7, 1.3);
            OnUi(() => (_window as MainWindow)?.ApplyZoom(factor));
        }

        /// <summary>
        /// Возвращает все сохранённые настройки приложения в виде JSON.
        /// </summary>
        /// <returns>JSON-объект вида "ключ": "значение" со всеми настройками.</returns>
        public string GetSettingsJson() =>
            JsonSerializer.Serialize(_settingsManager.GetAll());

        /// <summary>
        /// Сохраняет значение настройки.
        /// </summary>
        /// <param name="key">Ключ настройки.</param>
        /// <param name="value">Новое значение настройки.</param>
        public void SetSetting(string key, string value)
        {
            _settingsManager.Set(key, value);

            if (key == "close_btn")
            {
                _window.Dispatcher.BeginInvoke(new Action(() =>
                {
                    if (_window is MainWindow main) main.SetCloseAction(value);
                }));
            }

            if (key == "theme")
            {
                OnUi(() => (_window as MainWindow)?.ApplyThemeBackground(value));
            }
        }

        /// <summary>
        /// Принимает из JS переведённые подписи пунктов меню трея.
        /// </summary>
        public void SetTrayStrings(string open, string exit)
        {
            _window.Dispatcher.BeginInvoke(new Action(() =>
            {
                if (_window is MainWindow main) main.SetTrayStrings(open, exit);
            }));
        }

        /// <summary>
        /// Открывает системный диалог выбора папки.
        /// </summary>
        /// <returns>Выбранный путь к папке, или null, если пользователь отменил выбор.</returns>
        public string? PickFolder()
        {
            string? result = null;

            _window.Dispatcher.Invoke(() =>
            {
                var dialog = new Microsoft.Win32.OpenFolderDialog { 
                    Title = "Select music folder" 
                };

                result = dialog.ShowDialog() == true ? dialog.FolderName : null;
            });

            return result;
        }

        /// <summary>
        /// Получение путей папок с музыкой из JSON.
        /// </summary>
        /// <returns>Строка с путями.</returns>
        public string GetFoldersJson() =>
            Safe(() => JsonSerializer.Serialize(_library.Folders.Select(path => new
            {
                Path = path,
                Name = Path.GetFileName(path) is { Length: > 0 } name ? name : path,
                Available = Directory.Exists(path)
            })), "[]");

        /// <summary>
        /// Добавление папки с музыкой.
        /// </summary>
        /// <param name="path">Путь к папке с музыкой.</param>
        /// <returns>true - удачно, иначе false.</returns>
        public bool AddMusicFolder(string path) => Safe(() =>
        {
            if (!_library.AddFolder(path)) return false;

            _settingsManager.SetMusicFolders(_library.Folders);
            return true;
        }, false);

        /// <summary>
        /// Удаление папки с музыкой.
        /// </summary>
        /// <param name="path">Путь к папке с музыкой.</param>
        /// <returns>true - удачно, иначе false.</returns>
        public bool RemoveMusicFolder(string path) => Safe(() =>
        {
            if (!_library.RemoveFolder(path)) return false;

            _settingsManager.SetMusicFolders(_library.Folders);
            return true;
        }, false);


        // --- Утилиты ---
        /// <summary>
        /// Превращает "Covers/x.jpg" в полный путь, только если он лежит внутри папки обложек.
        /// </summary>
        /// <param name="path">Текущий путь для превращения.</param>
        /// <returns>Полученный полный путь.</returns>
        private static string? ResolveCover(string path)
        {
            if (string.IsNullOrWhiteSpace(path)) return null;

            string full = Path.GetFullPath(Path.Combine(AppPaths.DataFolder, path));
            string covers = Path.GetFullPath(AppPaths.CoversFolder)
                                .TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;

            return full.StartsWith(covers, StringComparison.OrdinalIgnoreCase) ? full : null;
        }

        /// <summary>
        /// Выполняет действие, ошибку пишет в Debug вместе с именем вызвавшего метода.
        /// </summary>
        private static void Safe(Action action, [CallerMemberName] string name = "")
        {
            try { action(); }
            catch (Exception ex) { Debug.WriteLine($"Ошибка {name}: {ex.Message}"); }
        }

        /// <summary>
        /// Выполняет действие, ошибку пишет в Debug вместе с именем вызвавшего метода.
        /// При ошибке возвращает запасное значение.
        /// </summary>
        private static T Safe<T>(Func<T> func, T fallback, [CallerMemberName] string name = "")
        {
            try { return func(); }
            catch (Exception ex)
            {
                Debug.WriteLine($"Ошибка {name}: {ex.Message}");
                return fallback;
            }
        }

        /// <summary>
        /// Выполняет действие в потоке интерфейса, не дожидаясь окончания.
        /// </summary>
        private void OnUi(Action action) => _window.Dispatcher.BeginInvoke(action);

        /// <summary>
        /// Вызывает JS-код на странице.
        /// </summary>
        private void CallJs(string script) =>
            OnUi(() => MainWindow.WebView?.CoreWebView2?.ExecuteScriptAsync(script));
    }
}