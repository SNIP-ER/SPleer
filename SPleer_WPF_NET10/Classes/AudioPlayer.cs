using NAudio.SoundFile;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;
using System.IO;
using System.Diagnostics;

namespace SPleer
{
    public class AudioPlayer
    {
        // Максимальное колчиество треков в истории
        private const int HistoryLimit = 200;

        // Спектр для визуализации
        private readonly SpectrumAnalyzer _spectrum = new();

        // Устройство вывода
        private IWavePlayer? outputDevice;
        // Читатель аудиофайла
        private WaveStream? audioFile;
        private VolumeSampleProvider? volumeProvider;
        // Нормализация
        private VolumeSampleProvider? gainProvider;
        private LoudnessCache? _loudness;
        // Режим «Нормально»
        private double _targetRmsDb = -16.0;
        private double? _currentRmsDb;
        // Ссылка на библиотеку треков
        private MusicLibrary? _musicLibrary;
        // История треков
        private List<int> _history = new();
        // Треки, проигранные в текущем круге случайного режима (пути файлов)
        private readonly HashSet<string> _played = new();
        // Непроигранные треки текущего круга в случайном порядке. Первый = следующий.
        private List<string>? _bag;
        // Треки, добавленные в очередь вручную (пути)
        private readonly List<string> _userQueue = new();
        // Явный порядок путей
        private List<string>? _activeOrder = null;
        // Текущий режим воспроизведения
        private PlaybackMode _currentMode = PlaybackMode.Sequential;
        // Путь к текущему файлу
        private string? currentFilePath;
        private string? _currentTrackPath = null;
        // Громкость, установленная пользователем
        private float _userVolume = 0.6f;
        private float _normalizedVolume = 1.0f;
        // Индекс текущего трека
        private int _currentTrackIndex = -1;
        // Флаг для кнопки repeat
        private bool _isRepeatOne = false;
        // Флаг для включения/выключения нормализации громкости
        private bool _normalizationEnabled = true;

        public bool IsPlaying => outputDevice?.PlaybackState == PlaybackState.Playing;
        // Текущая позиция в секундах
        public double CurrentPosition => audioFile?.CurrentTime.TotalSeconds ?? 0;
        // Длительность трека в секундах
        public double TotalDuration => audioFile?.TotalTime.TotalSeconds ?? 0;
        public WaveStream? AudioFile => audioFile;
        // Уровни частотных полос; на паузе нули
        public float[] GetSpectrum() => IsPlaying ? _spectrum.GetBands() : new float[SpectrumAnalyzer.BandCount];

        /// <summary>Трек доиграл до конца сам (не остановлен вручную).</summary>
        public event Action? TrackEnded;
        /// <summary>Начал играть другой трек. Параметр: индекс в библиотеке.</summary>
        public event Action<int>? TrackChanged;

        private static readonly string[] SoundFileExtensions = { ".ogg", ".flac", ".aiff", ".aif", ".opus" };


        // --- Воспроизведение ---

        /// <summary>
        /// Включает или выключает автоматическую нормализацию громкости при воспроизведении.
        /// </summary>
        /// <param name="enabled">true — нормализация включена.</param>
        public void SetNormalizationEnabled(bool enabled)
        {
            _normalizationEnabled = enabled;
            RecalcGain();
        }

        /// <summary>
        /// Начало воспроизведения.
        /// </summary>
        /// <remarks>
        /// Суть:
        /// Находится самый громкий пик в файле, и громкость подгоняется так,
        /// чтобы этот пик был на уровне 80% от технического максимума формата файла.
        /// </remarks>
        public void PlayWithNormalization(string filePath)
        {
            // Освобождение текущих ресурсов
            if (outputDevice != null)
            {
                outputDevice.PlaybackStopped -= OnPlaybackStopped;
                outputDevice.Stop();
                outputDevice.Dispose();
                outputDevice = null;
            }

            if (audioFile != null)
            {
                audioFile.Dispose();
                audioFile = null;
            }

            currentFilePath = null;

            if (!File.Exists(filePath))
            {
                Debug.WriteLine($"Файл не найден! Путь: {filePath}");
                return;
            }

            try
            {
                audioFile = CreateReader(filePath);
                _currentRmsDb = _loudness?.GetOrAnalyze(filePath);
                _normalizedVolume = CalcGain();

                // Цепочка: файл → под формат устройства → нормализация → лимитер → громкость пользователя
                ISampleProvider source = audioFile.ToSampleProvider();
                gainProvider = new VolumeSampleProvider(source) { Volume = _normalizedVolume };
                var limiter = new LimiterSampleProvider(gainProvider);
                var spectrum = new SpectrumSampleProvider(limiter, _spectrum);
                volumeProvider = new VolumeSampleProvider(spectrum) { Volume = _userVolume };

                outputDevice = CreateOutputDevice(volumeProvider);
                outputDevice.PlaybackStopped += OnPlaybackStopped;
                outputDevice.Play();
                currentFilePath = filePath;
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"Ошибка воспроизведения: {ex.Message}");
            }
        }

        /// <summary>
        /// Создаёт подходящий для формата файла аудио-ридер. Для .ogg используется VorbisWaveReader,
        /// для остальных поддерживаемых форматов — AudioFileReader.
        /// </summary>
        /// <param name="filePath">Путь к аудиофайлу.</param>
        /// <returns>Готовый к воспроизведению WaveStream.</returns>
        public static WaveStream CreateReader(string filePath)
        {
            string ext = Path.GetExtension(filePath).ToLowerInvariant();

            if (SoundFileExtensions.Contains(ext))
            {
                return new SoundFileReader(filePath);
            }

            return new AudioFileReader(filePath);
        }

        /// <summary>
        /// Остановка воспроизведения без сброса позиции.
        /// </summary>
        public void Pause()
        {
            if (outputDevice?.PlaybackState == PlaybackState.Playing)
            {
                outputDevice.Pause();
            }
        }

        /// <summary>
        /// Продолжение воспроизведения с текущей позиции.
        /// </summary>
        public void Resume()
        {
            if (outputDevice?.PlaybackState == PlaybackState.Paused)
            {
                outputDevice.Play();
            }
        }

        /// <summary>
        /// Остановка воспроизведения и сброс позиции.
        /// </summary>
        public void Stop()
        {
            if (outputDevice != null)
            {
                outputDevice.PlaybackStopped -= OnPlaybackStopped;
                outputDevice.Stop();
                outputDevice.Dispose();
                outputDevice = null;
            }

            if (audioFile != null)
            {
                audioFile.Dispose();
                audioFile = null;
            }

            currentFilePath = null;
        }

        /// <summary>
        /// Обработчик остановки трека.
        /// </summary>
        private void OnPlaybackStopped(object? sender, StoppedEventArgs e)
        {
            if (e.Exception != null)
            {
                Debug.WriteLine($"Ошибка воспроизведения: {e.Exception.Message}");
                return;
            }
            TrackEnded?.Invoke();
        }


        // --- Громкость ---

        /// <summary>
        /// Получение громкости от 0.0 до 1.0
        /// </summary>
        public float Volume
        {
            get => _userVolume;
            set => _userVolume = Math.Clamp(value, 0.0f, 1.0f);
        }

        /// <summary>
        /// Устанвока громкости воспроизведения.
        /// </summary>
        /// <param name="volume">Число от 0.0 до 1.0 .</param>
        public void SetVolume(float volume)
        {
            // Ограничение диапазона от 0.0 до 1.0
            Volume = volume;
            ApplyUserVolume();
        }

        /// <summary>
        /// Применить пользовательскую громкость к текущему треку
        /// </summary>
        public void ApplyUserVolume()
        {
            if (volumeProvider != null)
                volumeProvider.Volume = _userVolume;
        }


        // --- Нормализация, режимы громкости, вывод ---

        /// <summary>
        /// Передаёт плееру кэш громкости треков, из которого берутся данные для нормализации.
        /// </summary>
        /// <param name="cache">Кэш с заранее посчитанной громкостью треков.</param>
        public void SetLoudnessCache(LoudnessCache cache) => _loudness = cache;

        /// <summary>
        /// Вычисляет множитель усиления для текущего трека, чтобы его громкость
        /// приблизилась к целевой (зависит от выбранного режима громкости).
        /// Усиление ограничено диапазоном от -12 до +9 дБ.
        /// </summary>
        /// <returns>
        /// Линейный множитель громкости. Равен 1, если нормализация выключена
        /// или громкость текущего трека неизвестна.
        /// </returns>
        private float CalcGain()
        {
            if (!_normalizationEnabled || _currentRmsDb == null) return 1f;
            double db = Math.Clamp(_targetRmsDb - _currentRmsDb.Value, -12.0, 9.0);

            return (float)Math.Pow(10, db / 20.0);
        }

        /// <summary>
        /// Пересчитывает усиление нормализации и сразу применяет его к играющему треку.
        /// Вызывается при смене режима громкости или включении/выключении нормализации.
        /// </summary>
        private void RecalcGain()
        {
            _normalizedVolume = CalcGain();
            if (gainProvider != null) gainProvider.Volume = _normalizedVolume;
        }

        /// <summary>
        /// Устанавливает режим громкости, то есть целевой уровень, к которому подтягиваются все треки.
        /// Изменение применяется сразу, в том числе к играющему треку.
        /// </summary>
        /// <param name="mode">
        /// Режим: "loud" (громко), "normal" (нормально) или "quiet" (тихо). Регистр не учитывается.
        /// Любое другое значение трактуется как "normal".
        /// </param>
        public void SetLoudnessMode(string mode)
        {
            _targetRmsDb = mode.ToLowerInvariant() switch
            {
                "loud" => -12.0,
                "quiet" => -20.0,
                _ => -16.0
            };

            RecalcGain();
        }

        /// <summary>
        /// Создаёт и инициализирует устройство вывода звука (WASAPI, при ошибке — запасной WaveOut).
        /// Воспроизведение не запускается, для этого нужно вызвать Play у результата.
        /// </summary>
        /// <param name="provider">Цепочка обработки звука, которую нужно воспроизвести.</param>
        /// <returns>Инициализированное устройство вывода, готовое к воспроизведению.</returns>
        private static IWavePlayer CreateOutputDevice(ISampleProvider provider)
        {
            try
            {
                var player = new WasapiPlayerBuilder().Build();
                player.Init(provider.ToWaveProvider());

                return player;
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"WASAPI недоступен, используем WaveOut: {ex.Message}");

                var waveOut = new WaveOut();
                waveOut.Init(provider);

                return waveOut;
            }
        }


        // --- Навигация по трекам ---

        /// <summary>
        /// Установить ссылку на MusicLibrary.
        /// </summary>
        /// <param name="library"></param>
        public void SetMusicLibrary(MusicLibrary library)
        {
            _musicLibrary = library;
        }

        /// <summary>
        /// Начинает новый круг: забывает проигранные треки (кроме текущего) и сбрасывает мешок.
        /// </summary>
        private void ResetCircle()
        {
            _played.Clear();

            if (_currentTrackPath != null)
            {
                _played.Add(_currentTrackPath);
            }

            _bag = null;
        }

        /// <summary>
        /// Перемешивание списка (Фишер-Йетс).
        /// </summary>
        private static void Shuffle(List<string> list)
        {
            for (int i = list.Count - 1; i > 0; i--)
            {
                int j = Random.Shared.Next(i + 1);
                (list[i], list[j]) = (list[j], list[i]);
            }
        }

        /// <summary>
        /// Гарантирует, что в мешке есть треки: чистит его от лишнего, а если он пуст, собирает заново.
        /// </summary>
        private void EnsureBag(List<string> orderPaths)
        {
            var orderSet = orderPaths.ToHashSet();

            // Очистка
            _bag?.RemoveAll(p => _played.Contains(p) || !orderSet.Contains(p));
            if (_bag is { Count: > 0 }) return;

            var pool = orderPaths.Where(p => !_played.Contains(p)).ToList();

            bool newCircle = pool.Count == 0;
            if (newCircle)
            {
                // Все прослушаны: новый круг, в него входят все треки
                _played.Clear();
                pool = orderPaths.ToList();
            }

            Shuffle(pool);

            if (newCircle && pool.Count > 1 && pool[0] == _currentTrackPath)
            {
                int j = Random.Shared.Next(1, pool.Count);
                (pool[0], pool[j]) = (pool[j], pool[0]);
            }

            _bag = pool;
        }

        /// <summary>
        /// Берёт следующий трек из мешка.
        /// </summary>
        private string TakeFromBag(List<string> orderPaths)
        {
            EnsureBag(orderPaths);

            if (_bag!.Count == 0) return orderPaths[0];

            string next = _bag[0];
            _bag.RemoveAt(0);

            return next;
        }

        /// <summary>
        /// Возвращает трек, с которого ушли кнопкой "Назад", в начало мешка,
        /// чтобы "Следующий" вернул его обратно, а не выбрал случайный.
        /// </summary>
        private void PutBackToBag(string? path)
        {
            if (path == null || _currentMode != PlaybackMode.Shuffle) return;

            _played.Remove(path);
            _bag ??= new List<string>();
            _bag.Insert(0, path);
        }

        /// <summary>
        /// Добавляет трек в очередь вручную. Такие треки играют раньше автоматической очереди.
        /// </summary>
        public void AddToQueue(string path)
        {
            if (_musicLibrary == null || _musicLibrary.IndexOfPath(path) == -1) return;
            _userQueue.Add(path);
        }

        /// <summary>
        /// Берёт следующий трек из ручной очереди, пропуская файлы, которых уже нет в библиотеке.
        /// </summary>
        private string? TakeFromUserQueue()
        {
            while (_userQueue.Count > 0)
            {
                string path = _userQueue[0];
                _userQueue.RemoveAt(0);

                if (_musicLibrary!.IndexOfPath(path) != -1) return path;
            }
            return null;
        }

        /// <summary>
        /// Пути ближайших треков в том порядке, в котором они будут играть (без извлечения из мешка).
        /// </summary>
        /// <param name="limit">Сколько треков вернуть максимум.</param>
        public List<string> GetUpcomingPaths(int limit)
        {
            var result = new List<string>();
            if (_musicLibrary == null || limit <= 0) return result;

            // Сначала очередь, добавленная вручную
            result.AddRange(_userQueue.Take(limit));
            int left = limit - result.Count;
            if (left <= 0) return result;

            var allTracks = _musicLibrary.GetAllTracks();
            if (allTracks.Count == 0) return result;

            List<string> orderPaths = _activeOrder ?? allTracks.Select(t => t.FilePath).ToList();
            if (orderPaths.Count == 0) return result;

            if (_currentMode == PlaybackMode.Shuffle)
            {
                EnsureBag(orderPaths);
                // трек, уже стоящий в ручной очереди
                result.AddRange(_bag!.Where(p => !_userQueue.Contains(p)).Take(left));
            }
            else
            {
                int current = _currentTrackPath != null ? orderPaths.IndexOf(_currentTrackPath) : -1;

                // текущий трек в хвост не включается (кроме случая, когда он один в списке)
                int count = Math.Min(left, Math.Max(orderPaths.Count - 1, 1));
                for (int k = 1; k <= count; k++)
                {
                    result.Add(orderPaths[(current + k) % orderPaths.Count]);
                }
            }

            return result;
        }

        /// <summary>
        /// Запускает трек из очереди по его позиции в списке ближайших треков.
        /// </summary>
        /// <param name="position">Позиция в очереди (0 = следующий трек).</param>
        public void PlayFromQueue(int position)
        {
            if (_musicLibrary == null || position < 0) return;

            var upcoming = GetUpcomingPaths(position + 1);
            if (position >= upcoming.Count) return;

            int index = _musicLibrary.IndexOfPath(upcoming[position]);
            if (index == -1) return;

            if (position < _userQueue.Count) _userQueue.RemoveAt(position);

            PlayByIndex(index);
        }

        /// <summary>
        /// Воспроизвести трек по индексу в списке.
        /// </summary>
        /// <param name="index">Индекс трека, целое число.</param>
        public void PlayByIndex(int index)
        {
            var tracks = _musicLibrary.GetAllTracks();
            if (tracks.Count == 0 || index < 0 || index >= tracks.Count) return;

            if (_currentTrackIndex >= 0 && _currentTrackIndex != index)
            {
                PushHistory(_currentTrackIndex);
            }

            _currentTrackIndex = index;
            _currentTrackPath = tracks[index].FilePath;
            _played.Add(_currentTrackPath);
            PlayWithNormalization(tracks[index].FilePath);
            TrackChanged?.Invoke(index);
        }

        /// <summary>
        /// Выбор следующего трека, в зависимости от режима
        /// </summary>
        public void PlayNext()
        {
            if (_musicLibrary == null) return;

            var allTracks = _musicLibrary.GetAllTracks();
            if (allTracks.Count == 0) return;

            // порядок для навигации: явный (сортировка/поиск/плейлист) или порядок библиотеки
            List<string> orderPaths = _activeOrder ?? allTracks.Select(t => t.FilePath).ToList();
            if (orderPaths.Count == 0) return;

            string? currentPath = _currentTrackIndex >= 0 ? allTracks[_currentTrackIndex].FilePath : null;

            // повтор трека
            if (_isRepeatOne && currentPath != null && orderPaths.Contains(currentPath))
            {
                PlayByIndex(_currentTrackIndex);
                return;
            }

            // сначала то, что поставили в очередь вручную
            string? nextPath = TakeFromUserQueue();

            if (nextPath == null)
            {
                if (_currentMode == PlaybackMode.Shuffle)
                {
                    nextPath = TakeFromBag(orderPaths);
                }
                else
                {
                    int currentOrderIndex = currentPath != null ? orderPaths.IndexOf(currentPath) : -1;
                    int nextOrderIndex = (currentOrderIndex + 1) % orderPaths.Count;
                    nextPath = orderPaths[nextOrderIndex];
                }
            }

            int nextLibraryIndex = _musicLibrary.IndexOfPath(nextPath);
            if (nextLibraryIndex == -1) return;

            PlayByIndex(nextLibraryIndex);
        }

        /// <summary>
        /// Предыдущий трек
        /// </summary>
        public void PlayPrevious()
        {
            if (_musicLibrary == null) return;

            var allTracks = _musicLibrary.GetAllTracks();
            if (allTracks.Count == 0) return;

            // Трек, с которого уходим
            string? leavingPath = _currentTrackIndex >= 0 && _currentTrackIndex < allTracks.Count
                ? allTracks[_currentTrackIndex].FilePath
                : null;

            while (_history.Count > 0)
            {
                int prevIndex = _history[^1];
                _history.RemoveAt(_history.Count - 1);

                if (prevIndex < 0 || prevIndex >= allTracks.Count) continue;   // индекс устарел

                PutBackToBag(leavingPath);
                _currentTrackIndex = prevIndex;
                _currentTrackPath = allTracks[prevIndex].FilePath;
                PlayWithNormalization(_currentTrackPath);

                return;
            }

            List<string> orderPaths = _activeOrder ?? allTracks.Select(t => t.FilePath).ToList();
            if (orderPaths.Count == 0) return;

            string? currentPath = _currentTrackIndex >= 0 ? allTracks[_currentTrackIndex].FilePath : null;
            int currentOrderIndex = currentPath != null ? orderPaths.IndexOf(currentPath) : 0;
            int prevOrderIndex = currentOrderIndex <= 0 ? orderPaths.Count - 1 : currentOrderIndex - 1;

            int prevLibraryIndex = _musicLibrary.IndexOfPath(orderPaths[prevOrderIndex]);
            if (prevLibraryIndex == -1) return;

            PutBackToBag(leavingPath);
            _currentTrackIndex = prevLibraryIndex;
            _currentTrackPath = allTracks[prevLibraryIndex].FilePath;
            PlayWithNormalization(_currentTrackPath);
        }

        /// <summary>
        /// Добавляет трек в историю, ограничивая её размер.
        /// </summary>
        private void PushHistory(int index)
        {
            _history.Add(index);
            if (_history.Count > HistoryLimit)
            {
                _history.RemoveAt(0);
            }
        }

        /// <summary>
        /// Индексы треков из истории. Первый элемент = самый недавний.
        /// </summary>
        public int[] GetHistoryIndices() => _history.AsEnumerable().Reverse().ToArray();

        /// <summary>
        /// Запускает трек из истории и убирает эту запись из истории.
        /// </summary>
        /// <param name="position">Позиция в истории (0 = самый недавний).</param>
        public void PlayFromHistory(int position)
        {
            if (_musicLibrary == null) return;

            int i = _history.Count - 1 - position;
            if (i < 0 || i >= _history.Count) return;

            int index = _history[i];
            _history.RemoveAt(i);

            PlayByIndex(index);
        }

        /// <summary>
        /// Запуск первого трека, если ничего не выбрано.
        /// </summary>
        public void PlayFirstIfNotPlaying()
        {
            if (_currentTrackIndex < 0)
            {
                PlayByIndex(0);
            }
        }

        /// <summary>
        /// Задаёт явный порядок треков для навигации "следующий"/"предыдущий".
        /// Используется для плейлистов, результатов поиска и сортированного отображения.
        /// Если null — навигация идёт по порядку самой библиотеки.
        /// </summary>
        public void SetActiveOrder(List<string>? orderedPaths)
        {
            _activeOrder = orderedPaths;
            ResetCircle();
        }


        // --- Режим/повтор ---

        /// <summary>
        /// Установить режим воспроизведения.
        /// </summary>
        /// <param name="mode">Выбранный режим воспроизведения.</param>
        public void SetMode(PlaybackMode mode)
        {
            _currentMode = mode;
            _bag = null;
        }

        /// <summary>
        /// Получить текущий режим.
        /// </summary>
        /// <returns>Текущий режим воспроизведения, тип - PlaybackMode.</returns>
        public PlaybackMode GetMode()
        {
            return _currentMode;
        }

        /// <summary>
        /// Переключает режим повтора одного трека.
        /// </summary>
        public void ToggleRepeatOne()
        {
            _isRepeatOne = !_isRepeatOne;
        }

        /// <summary>
        /// Возвращает, включён ли режим повтора одного трека.
        /// </summary>
        /// <returns>true, если повтор одного трека активен.</returns>
        public bool IsRepeatOn()
        {
            return _isRepeatOne;
        }


        // --- Состояние текущего трека ---

        /// <summary>
        /// Получение индекса текущего трека.
        /// </summary>
        /// <returns>Индекс - целое число.</returns>
        public int GetCurrentTrackIndex()
        {
            return _currentTrackIndex;
        }

        /// <summary>
        /// Возвращает путь к файлу текущего воспроизводимого трека.
        /// </summary>
        /// <returns>Путь к файлу или null.</returns>
        public string? GetCurrentTrackPath()
        {
            return _currentTrackPath;
        }

        /// <summary>
        /// Выбирает трек, не начиная воспроизведение.
        /// </summary>
        /// <param name="index">Индекс трека в библиотеке.</param>
        public void SetCurrentTrackIndex(int index)
        {
            var tracks = _musicLibrary?.GetAllTracks();
            if (tracks == null || index < 0 || index >= tracks.Count) return;

            _currentTrackIndex = index;
            _currentTrackPath = tracks[index].FilePath;
        }

        /// <summary>
        /// Пересчет _currentTrackIndex.
        /// </summary>
        public void SyncCurrentTrackIndex()
        {
            if (_currentTrackPath == null || _musicLibrary == null) return;
            _currentTrackIndex = _musicLibrary.IndexOfPath(_currentTrackPath);
        }

        /// <summary>
        /// Обновляет путь текущего трека после переименования файла на диске, если играл именно он.
        /// </summary>
        /// <param name="oldPath">Старый путь файла.</param>
        /// <param name="newPath">Новый путь файла.</param>
        public void RenameCurrentTrackPath(string oldPath, string newPath)
        {
            for (int i = 0; i < _userQueue.Count; i++)
            {
                if (_userQueue[i] == oldPath) _userQueue[i] = newPath;
            }

            if (_played.Remove(oldPath)) _played.Add(newPath);

            if (_currentTrackPath == oldPath)
            {
                _currentTrackPath = newPath;
                SyncCurrentTrackIndex();
            }
        }
    }
}