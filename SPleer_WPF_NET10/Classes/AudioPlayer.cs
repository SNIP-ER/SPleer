using NAudio.SoundFile;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;
using System.Diagnostics;
using System.IO;

namespace SPleer
{
    public class AudioPlayer
    {
        private const int HistoryLimit = 200;
        private static readonly string[] SoundFileExtensions = { ".ogg", ".flac", ".aiff", ".aif", ".opus" };

        private readonly MusicLibrary _library;
        private readonly LoudnessCache _loudness;
        private readonly SpectrumAnalyzer _spectrum = new();

        // Ресурсы играющего трека
        private IWavePlayer? _output;
        private WaveStream? _reader;
        private VolumeSampleProvider? _gain;       // нормализация
        private VolumeSampleProvider? _userGain;   // громкость пользователя

        // Навигация (везде пути)
        private string? _currentPath;
        private List<string>? _activeOrder;                  // null = порядок библиотеки
        private readonly List<string> _userQueue = new();    // добавленные в очередь вручную
        private readonly List<string> _history = new();      // последний элемент = самый недавний
        private readonly HashSet<string> _played = new();    // сыграно в текущем случайном круге
        private List<string>? _bag;                          // несыгранные треки круга, первый = следующий
        private PlaybackMode _mode = PlaybackMode.Sequential;
        private bool _repeatOne;

        // Звук
        private float _volume = 0.6f;
        private double _targetRmsDb = -16.0;
        private double? _currentRmsDb;
        private bool _normalizationEnabled = true;

        /// <summary>
        /// Трек доиграл до конца сам (не остановлен вручную).
        /// </summary>
        public event Action? TrackEnded;

        /// <summary>
        /// Создаёт экземпляр класса <see cref="AudioPlayer"/>.
        /// </summary>
        /// <param name="library">Библиотека треков.</param>
        /// <param name="loudness">Громкость треков.</param>
        public AudioPlayer(MusicLibrary library, LoudnessCache loudness)
        {
            _library = library;
            _loudness = loudness;
        }


        // --- Состояние ---

        public bool IsPlaying => _output?.PlaybackState == PlaybackState.Playing;
        public double CurrentPosition => _reader?.CurrentTime.TotalSeconds ?? 0;
        public double TotalDuration => _reader?.TotalTime.TotalSeconds ?? 0;
        public string? CurrentTrackPath => _currentPath;
        public int CurrentTrackIndex => _currentPath == null ? -1 : _library.IndexOfPath(_currentPath);

        /// <summary>
        /// Уровни частотных полос; на паузе нули.
        /// </summary>
        public float[] GetSpectrum() => IsPlaying ? _spectrum.GetBands() : new float[SpectrumAnalyzer.BandCount];


        // --- Управление воспроизведением ---

        /// <summary>
        /// Снимает с паузы. Если ничего не загружено, запускает выбранный трек (или первый).
        /// </summary>
        public void Play()
        {
            if (IsPlaying) return;

            if (_output?.PlaybackState == PlaybackState.Paused) _output.Play();
            else PlayByIndex(Math.Max(CurrentTrackIndex, 0));
        }

        /// <summary>
        /// Ставит на паузу.
        /// </summary>
        public void Pause()
        {
            if (IsPlaying) _output!.Pause();
        }

        /// <summary>
        /// Перематывает текущий трек. Позиция ограничивается его длиной.
        /// </summary>
        /// <param name="seconds">Позиция от начала трека в секундах.</param>
        public void Seek(double seconds)
        {
            if (_reader != null)
                _reader.CurrentTime = TimeSpan.FromSeconds(Math.Clamp(seconds, 0, TotalDuration));
        }

        /// <summary>
        /// Запускает трек по номеру в библиотеке. Неверный индекс игнорируется.
        /// </summary>
        /// <param name="index">Индекс трека в библиотеке.</param>
        public void PlayByIndex(int index)
        {
            var tracks = _library.GetAllTracks();
            if (index >= 0 && index < tracks.Count) PlayPath(tracks[index].FilePath);
        }

        /// <summary>
        /// Выбирает трек, не начиная воспроизведение.
        /// </summary>
        public void SelectTrack(int index)
        {
            var tracks = _library.GetAllTracks();
            if (index >= 0 && index < tracks.Count) _currentPath = tracks[index].FilePath;
        }

        /// <summary>
        /// Запуск следующего трека.
        /// </summary>
        public void PlayNext()
        {
            var order = GetOrder();
            if (order.Count == 0) return;

            // сначала ручная очередь, потом автоматический порядок
            string? next = TakeFromUserQueue();
            if (next == null)
            {
                if (_mode == PlaybackMode.Shuffle)
                {
                    next = TakeFromBag(order);
                }
                else
                {
                    int current = _currentPath == null ? -1 : order.IndexOf(_currentPath);
                    next = order[(current + 1) % order.Count];
                }
            }

            PlayPath(next);
        }

        /// <summary>
        /// Трек доиграл сам: повторяет его при включённом repeat, иначе играет следующий.
        /// </summary>
        public void PlayAfterTrackEnd()
        {
            if (_repeatOne && _currentPath != null && Exists(_currentPath)) Start(_currentPath);
            else PlayNext();
        }

        /// <summary>
        /// Запуск предыдущего трека.
        /// </summary>
        public void PlayPrevious()
        {
            var order = GetOrder();
            if (order.Count == 0) return;

            string? previous = null;
            while (previous == null && _history.Count > 0)
            {
                if (Exists(_history[^1])) previous = _history[^1];
                _history.RemoveAt(_history.Count - 1);
            }

            if (previous == null)
            {
                int current = _currentPath == null ? -1 : order.IndexOf(_currentPath);
                previous = order[current <= 0 ? order.Count - 1 : current - 1];
                if (!Exists(previous)) return;
            }

            PutBackToBag(_currentPath);
            Start(previous);   // мимо PlayPath: уход "назад" не пишется в историю
        }


        // --- Очередь и история ---

        /// <summary>
        /// Добавить трек в очередь.
        /// </summary>
        /// <param name="path">Путь трека.</param>
        public void AddToQueue(string path)
        {
            if (Exists(path)) _userQueue.Add(path);
        }

        /// <summary>
        /// Ближайшие треки в порядке воспроизведения (без извлечения из мешка).
        /// </summary>
        public List<string> GetUpcomingPaths(int limit)
        {
            var result = _userQueue.Where(Exists).Take(limit).ToList();

            var order = GetOrder();
            int left = limit - result.Count;
            if (left <= 0 || order.Count == 0) return result;

            if (_mode == PlaybackMode.Shuffle)
            {
                EnsureBag(order);
                result.AddRange(_bag!.Where(p => !_userQueue.Contains(p)).Take(left));
            }
            else
            {
                int current = _currentPath == null ? -1 : order.IndexOf(_currentPath);

                // текущий трек в хвост не включается (кроме случая, когда он один в списке)
                int count = Math.Min(left, Math.Max(order.Count - 1, 1));
                for (int k = 1; k <= count; k++)
                    result.Add(order[(current + k) % order.Count]);
            }

            return result;
        }

        /// <summary>
        /// Запуск трека из очереди.
        /// </summary>
        /// <param name="position">Позиция в очереди (0 = следующий трек).</param>
        public void PlayFromQueue(int position)
        {
            if (position < 0) return;

            var upcoming = GetUpcomingPaths(position + 1);
            if (position >= upcoming.Count) return;

            if (position < _userQueue.Count(Exists)) _userQueue.Remove(upcoming[position]);
            PlayPath(upcoming[position]);
        }

        /// <summary>
        /// История от недавних к старым, без удалённых файлов.
        /// </summary>
        public List<string> GetHistoryPaths() =>
            _history.AsEnumerable().Reverse().Where(Exists).ToList();

        /// <summary>
        /// Запуск трека из истории.
        /// </summary>
        /// <param name="position">Позиция в истории (0 = самый недавний).</param>
        public void PlayFromHistory(int position)
        {
            var visible = GetHistoryPaths();
            if (position < 0 || position >= visible.Count) return;

            string path = visible[position];
            _history.RemoveAt(_history.LastIndexOf(path));
            PlayPath(path);
        }


        // --- Порядок и режимы ---

        /// <summary>
        /// Порядок для "следующий"/"предыдущий" (плейлист, поиск, сортировка).
        /// </summary>
        /// <param name="orderedPaths">Список порядка.</param>
        public void SetActiveOrder(List<string>? orderedPaths)
        {
            _activeOrder = orderedPaths;

            // новый случайный круг
            _played.Clear();
            if (_currentPath != null) _played.Add(_currentPath);
            _bag = null;
        }

        /// <summary>
        /// Установка режима воспроизведения.
        /// </summary>
        /// <param name="mode">Режим воспроизведения.</param>
        public void SetMode(PlaybackMode mode)
        {
            _mode = mode;
            _bag = null;
        }

        /// <summary>
        /// Включить/выключить повтор трека.
        /// </summary>
        public void ToggleRepeatOne() => _repeatOne = !_repeatOne;

        /// <summary>
        /// Обновляет все сохранённые пути после переименования файла.
        /// </summary>
        /// <param name="oldPath">Старый путь.</param>
        /// <param name="newPath">Новый путь.</param>
        public void RenameTrackPath(string oldPath, string newPath)
        {
            Replace(_userQueue);
            Replace(_history);

            if (_activeOrder != null) Replace(_activeOrder);
            if (_bag != null) Replace(_bag);
            if (_played.Remove(oldPath)) _played.Add(newPath);
            if (_currentPath == oldPath) _currentPath = newPath;

            void Replace(List<string> list)
            {
                for (int i = 0; i < list.Count; i++)
                    if (list[i] == oldPath) list[i] = newPath;
            }
        }


        // --- Громкость ---

        /// <summary>
        /// Громкость пользователя от 0.0 до 1.0.
        /// </summary>
        public void SetVolume(float volume)
        {
            _volume = Math.Clamp(volume, 0f, 1f);
            if (_userGain != null) _userGain.Volume = _volume;
        }

        /// <summary>
        /// Включение/выключение нормализации треков.
        /// </summary>
        /// <param name="enabled">Вкл или выкл нормализацию.</param>
        public void SetNormalizationEnabled(bool enabled)
        {
            _normalizationEnabled = enabled;
            ApplyGain();
        }

        /// <summary>
        /// Установка громкости.
        /// </summary>
        /// <param name="mode">"loud", "quiet", иначе "normal". Регистр не учитывается.</param>
        public void SetLoudnessMode(string mode)
        {
            _targetRmsDb = mode.ToLowerInvariant() switch
            {
                "loud" => -12.0,
                "quiet" => -20.0,
                _ => -16.0
            };
            ApplyGain();
        }

        /// <summary>
        /// Множитель нормализации, ограничен диапазоном от -12 до +9 дБ.
        /// </summary>
        private float CalcGain()
        {
            if (!_normalizationEnabled || _currentRmsDb == null) return 1f;

            double db = Math.Clamp(_targetRmsDb - _currentRmsDb.Value, -12.0, 9.0);
            return (float)Math.Pow(10, db / 20.0);
        }

        /// <summary>
        /// Применяет усиление нормализации к загруженному треку.
        /// </summary>
        private void ApplyGain()
        {
            if (_gain != null) _gain.Volume = CalcGain();
        }


        // --- Внутреннее: треки и мешок ---

        /// <summary>
        /// Проверяет, есть ли трек в библиотеке.
        /// </summary>
        /// <param name="path">Путь к файлу трека.</param>
        /// <returns>true, если трек найден.</returns>
        private bool Exists(string path) => _library.IndexOfPath(path) != -1;

        /// <summary>
        /// Порядок переключения треков: из запущенного списка или всей библиотеки.
        /// </summary>
        /// <returns>Пути только существующих треков.</returns>
        private List<string> GetOrder()
        {
            var tracks = _library.GetAllTracks();
            var library = tracks.Where(t => !t.IsDuplicate).Select(t => t.FilePath).ToList();
            if (_activeOrder == null) return library;

            var existing = tracks.Select(t => t.FilePath).ToHashSet();
            var order = _activeOrder.Where(existing.Contains).ToList();
            return order.Count > 0 ? order : library;
        }

        /// <summary>
        /// Играет трек и запоминает предыдущий в истории.
        /// </summary>
        private void PlayPath(string path)
        {
            if (!Exists(path)) return;

            if (_currentPath != null && _currentPath != path)
            {
                _history.Add(_currentPath);
                if (_history.Count > HistoryLimit) _history.RemoveAt(0);
            }

            Start(path);
        }

        /// <summary>
        /// Делает трек текущим и начинает воспроизведение. Историю не меняет.
        /// </summary>
        /// <param name="path">Путь к файлу трека.</param>
        private void Start(string path)
        {
            _currentPath = path;
            _played.Add(path);
            Load(path);
        }

        /// <summary>
        /// Извлекает следующий трек из ручной очереди, пропуская отсутствующие.
        /// </summary>
        /// <returns>Путь к треку или null, если очередь пуста.</returns>
        private string? TakeFromUserQueue()
        {
            while (_userQueue.Count > 0)
            {
                string path = _userQueue[0];
                _userQueue.RemoveAt(0);
                if (Exists(path)) return path;
            }
            return null;
        }

        /// <summary>
        /// Чистит мешок от лишнего, а если он опустел, собирает заново.
        /// </summary>
        /// <param name="order">Мешок с треками.</param>
        private void EnsureBag(List<string> order)
        {
            var orderSet = order.ToHashSet();
            _bag?.RemoveAll(p => _played.Contains(p) || !orderSet.Contains(p));
            if (_bag is { Count: > 0 }) return;

            var pool = order.Where(p => !_played.Contains(p)).ToList();

            bool newCircle = pool.Count == 0;
            if (newCircle)
            {
                _played.Clear();
                pool = order.ToList();
            }

            Shuffle(pool);

            // новый круг не должен начинаться с только что сыгранного трека
            if (newCircle && pool.Count > 1 && pool[0] == _currentPath)
            {
                int j = Random.Shared.Next(1, pool.Count);
                (pool[0], pool[j]) = (pool[j], pool[0]);
            }

            _bag = pool;
        }

        /// <summary>
        /// Взятие следубщего трека из мешка.
        /// </summary>
        /// <param name="order">Мешок с треками.</param>
        /// <returns>Путь трека.</returns>
        private string TakeFromBag(List<string> order)
        {
            EnsureBag(order);

            string next = _bag![0];
            _bag.RemoveAt(0);
            return next;
        }

        /// <summary>
        /// Возвращает трек, с которого ушли "назад", в начало мешка.
        /// </summary>
        /// <param name="path">Путь трека.</param>
        private void PutBackToBag(string? path)
        {
            if (path == null || _mode != PlaybackMode.Shuffle) return;

            _played.Remove(path);
            (_bag ??= new()).Insert(0, path);
        }

        /// <summary>
        /// Перемешивание Фишера-Йетса.
        /// </summary>
        /// <param name="list">Список треков.</param>
        private static void Shuffle(List<string> list)
        {
            for (int i = list.Count - 1; i > 0; i--)
            {
                int j = Random.Shared.Next(i + 1);
                (list[i], list[j]) = (list[j], list[i]);
            }
        }


        // --- Внутреннее: аудио ---

        /// <summary>
        /// Открывает аудиофайл подходящим декодером: ogg, flac, aiff и opus читает
        /// SoundFileReader (библиотека sndfile.dll), остальные форматы AudioFileReader.
        /// </summary>
        /// <param name="filePath">Путь к аудиофайлу.</param>
        /// <returns>Поток декодированного звука.</returns>
        public static WaveStream CreateReader(string filePath) =>
            SoundFileExtensions.Contains(Path.GetExtension(filePath).ToLowerInvariant())
                ? new SoundFileReader(filePath)
                : new AudioFileReader(filePath);

        /// <summary>
        /// Загружает трек, строит цепочку обработки звука и начинает воспроизведение.
        /// </summary>
        /// <param name="path">Путь к файлу трека.</param>
        private void Load(string path)
        {
            Release();

            if (!File.Exists(path))
            {
                Debug.WriteLine($"Файл не найден: {path}");
                return;
            }

            try
            {
                _reader = CreateReader(path);
                _currentRmsDb = _loudness.TryGet(path, out double rmsDb) ? rmsDb : null;

                // файл → нормализация → лимитер → спектр → громкость пользователя
                _gain = new VolumeSampleProvider(_reader.ToSampleProvider()) { Volume = CalcGain() };
                var limiter = new LimiterSampleProvider(_gain);
                var spectrum = new SpectrumSampleProvider(limiter, _spectrum);
                _userGain = new VolumeSampleProvider(spectrum) { Volume = _volume };

                _output = CreateOutputDevice(_userGain);
                _output.PlaybackStopped += OnPlaybackStopped;
                _output.Play();

                if (_currentRmsDb == null) _ = AnalyzeCurrentAsync(path);
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"Ошибка воспроизведения: {ex.Message}");
                Release();
            }
        }

        /// <summary>
        /// Считает громкость в фоне и применяет её, если трек всё ещё играет.
        /// </summary>
        /// <param name="path">Путь к анализируемому треку.</param>
        private async Task AnalyzeCurrentAsync(string path)
        {
            double? rmsDb = await Task.Run(() => _loudness.GetOrAnalyze(path));
            if (_currentPath != path) return;

            _currentRmsDb = rmsDb;
            ApplyGain();
        }

        /// <summary>
        /// Освобождает устройство вывода и файл текущего трека.
        /// </summary>
        private void Release()
        {
            if (_output != null)
            {
                _output.PlaybackStopped -= OnPlaybackStopped;
                _output.Stop();
                _output.Dispose();
                _output = null;
            }

            _reader?.Dispose();
            _reader = null;
            _gain = null;
            _userGain = null;
        }

        /// <summary>
        /// Создаёт устройство вывода: WASAPI, при ошибке запасной WaveOut.
        /// </summary>
        /// <param name="provider">Цепочка обработки звука.</param>
        /// <returns>Инициализированное устройство, воспроизведение ещё не запущено.</returns>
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

        /// <summary>
        /// Вызывается, когда трек доиграл или вывод прервался из-за ошибки.
        /// </summary>
        /// <param name="sender">Устройство вывода.</param>
        /// <param name="e">Содержит ошибку, если остановка аварийная.</param>
        private void OnPlaybackStopped(object? sender, StoppedEventArgs e)
        {
            if (e.Exception != null) Debug.WriteLine($"Ошибка воспроизведения: {e.Exception.Message}");
            else TrackEnded?.Invoke();
        }
    }
}