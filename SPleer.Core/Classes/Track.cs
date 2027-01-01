public class Track
{
    private static int _nextId = 1;

    public int Id { get; }
    public string FilePath { get; }
    // Папка библиотеки, из которой добавлен трек
    public string Folder { get; init; } = string.Empty;
    public string? CoverPath { get; }
    public string Title { get; }
    public string Artist { get; }
    public string Album { get; }
    public bool HasLyrics { get; }
    public TimeSpan Duration { get; }
    // Копия файла, который уже есть в библиотеке
    public bool IsDuplicate { get; set; }

    // Свойство для получения пути файла, не хранявшееся в памяти
    public string DurationFormatted => Duration.ToString(Duration.TotalHours >= 1 ? @"h\:mm\:ss" : @"mm\:ss");
    public double DurationSeconds => Duration.TotalSeconds;


    /// <summary>
    /// Создаёт экземпляр класса <see cref="Track"/>.
    /// </summary>
    /// <param name="filePath">Путь файла.</param>
    /// <param name="coverPath">Путь обложки.</param>
    /// <param name="title">Название песни.</param>
    /// <param name="artist">Автор(ы) песни.</param>
    /// <param name="album">Альбом трека.</param>
    /// <param name="duration">Продолжительность песни.</param>
    /// <param name="hasLyrics">Есть ли у трека текст.</param>
    public Track(string filePath, string? coverPath, string title, string artist, string album, TimeSpan duration, bool hasLyrics)
    {
        Id = _nextId++;
        FilePath = filePath;
        CoverPath = coverPath;
        Title = title;
        Artist = artist;
        Album = album;
        Duration = duration;
        HasLyrics = hasLyrics;
    }
}