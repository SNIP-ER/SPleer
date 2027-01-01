using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

/// <summary>
/// Строка текста песни.
/// </summary>
/// <param name="Time">Время начала в секундах (0 у текста без таймкодов).</param>
/// <param name="Text">Текст строки; пустой означает паузу или разрыв куплета.</param>
public record LyricLine(double Time, string Text);

/// <summary>
/// Разобранный текст песни.
/// </summary>
/// <param name="IsSynced">Есть ли таймкоды.</param>
/// <param name="Lines">Строки в порядке показа.</param>
public record Lyrics(bool IsSynced, List<LyricLine> Lines);

/// <summary>
/// Чтение и разбор текстов песен.
/// </summary>
public static class LyricsReader
{
    private static readonly Regex TimeTag = new(@"\G\s*\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]", RegexOptions.Compiled);
    private static readonly Regex WordTag = new(@"<\d{1,3}:\d{2}(?:\.\d{1,3})?>", RegexOptions.Compiled);
    private static readonly Regex MetaTag = new(@"^\[(ar|ti|al|au|by|re|ve|length|tool|offset):(.*)\]$",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    /// <summary>
    /// Подключает кодировку Windows-1251.
    /// </summary>
    static LyricsReader() => Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);

    /// <summary>
    /// Загружает текст: сначала из .lrc, затем из тега.
    /// </summary>
    /// <param name="audioPath">Путь к аудиофайлу.</param>
    /// <returns>Текст или null, если его нет.</returns>
    public static Lyrics? Load(string audioPath)
    {
        // сначала .lrc, если он пустой или битый, то тег
        return TryLoad(() => ReadLrc(audioPath)) ?? TryLoad(() =>
        {
            using var file = TagLib.File.Create(audioPath);
            return file.Tag.Lyrics;
        });
    }

    /// <summary>
    /// Читает и разбирает источник, не выпуская исключения наружу.
    /// </summary>
    /// <param name="read">Функция, возвращающая сырой текст.</param>
    /// <returns>Текст или null при ошибке и пустом источнике.</returns>
    private static Lyrics? TryLoad(Func<string?> read)
    {
        try { return Parse(read()); }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"Не удалось прочитать текст: {ex.Message}");
            return null;
        }
    }

    /// <summary>
    /// Читает .lrc с тем же именем: UTF-8, иначе Windows-1251.
    /// </summary>
    /// <param name="audioPath">Путь к аудиофайлу.</param>
    /// <returns>Содержимое файла или null, если его нет.</returns>
    private static string? ReadLrc(string audioPath)
    {
        string name = Path.GetFileNameWithoutExtension(audioPath);
        string? path = Directory.EnumerateFiles(Path.GetDirectoryName(audioPath)!)
            .FirstOrDefault(f => Path.GetExtension(f).Equals(".lrc", StringComparison.OrdinalIgnoreCase)
                && Path.GetFileNameWithoutExtension(f).Equals(name, StringComparison.OrdinalIgnoreCase));
        if (path == null) return null;

        try { return File.ReadAllText(path, new UTF8Encoding(false, true)); }
        catch (DecoderFallbackException) { return File.ReadAllText(path, Encoding.GetEncoding(1251)); }
    }

    /// <summary>
    /// Разбирает LRC или обычный текст.
    /// </summary>
    /// <param name="raw">Сырой текст.</param>
    /// <returns>Разобранный текст или null, если он пустой.</returns>
    public static Lyrics? Parse(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;

        var synced = new List<LyricLine>();
        var plain = new List<string>();
        double offset = 0;

        foreach (string source in raw.ReplaceLineEndings("\n").Split('\n'))
        {
            string line = source.Trim();
            var meta = MetaTag.Match(line);
            if (meta.Success)
            {
                if (meta.Groups[1].Value.Equals("offset", StringComparison.OrdinalIgnoreCase)
                    && int.TryParse(meta.Groups[2].Value, out int ms))
                    offset = ms / 1000.0;
                continue;
            }

            var times = new List<double>();
            int end = 0;
            for (var m = TimeTag.Match(line); m.Success; m = m.NextMatch())
            {
                double fraction = double.Parse("0." + m.Groups[3].Value.PadRight(1, '0'), CultureInfo.InvariantCulture);
                times.Add(int.Parse(m.Groups[1].Value) * 60 + int.Parse(m.Groups[2].Value) + fraction);
                end = m.Index + m.Length;
            }

            string text = WordTag.Replace(line[end..], "").Trim();
            if (times.Count == 0) plain.Add(text);
            else synced.AddRange(times.Select(t => new LyricLine(t, text)));
        }

        if (synced.Count > 0)
            return new Lyrics(true, synced
                .Select(l => l with { Time = Math.Max(0, l.Time - offset) })
                .OrderBy(l => l.Time).ToList());

        string joined = string.Join("\n", plain).Trim();
        return joined.Length == 0 ? null
            : new Lyrics(false, joined.Split('\n').Select(t => new LyricLine(0, t)).ToList());
    }
}